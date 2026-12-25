/**
 * La pestaña Reactivación del hub (checklist v3, R-11): clientes de meses
 * anteriores con cotización, local elegido o día confirmado que no compraron.
 * Solo lee; las reglas están en `domain/reactivacion.ts`.
 *
 * «Enviar plantilla» y los cuatro finales no pasan por acá: usan las rutas de
 * siempre (`/conversations/:id/send-retomar` y `/hub/tickets/:id/close`).
 */
import { business } from "../config.js";
import { sql } from "../db/client.js";
import { diaDeGuayaquil } from "../domain/estadisticaVentas.js";
import {
  armarLista, DIAS_CERRADO_RECUPERABLE, fueRecuperada,
  type CandidatoARecuperado, type FilaDeReactivacion, type Reactivacion, type VentaRecuperada,
} from "../domain/reactivacion.js";
import { hayQueElegirLocal } from "../domain/storeSelection.js";
import { LOCAL_ELEGIDO } from "./conversations.js";
import { resolverPeriodo } from "./periodoMensual.js";
import { cruceVigente, ultimaSyncFacturas } from "./ventasConfirmadas.js";

/** La plantilla aprobada que manda el botón «Enviar plantilla» (la misma del chat). */
export const PLANTILLA_DE_REACTIVACION = "retomar_venta_v1";

/** Tope de filas: más que esto no lo trabaja nadie en un mes y la respuesta pesa. */
const MAXIMO = 2000;

/** Con un solo local no hay elección: el local se muestra, pero no cuenta como avance. */
const LOCAL_UNICO: string | null = hayQueElegirLocal ? null : business.stores[0]?.name ?? null;

interface FilaSql {
  id: string; name: string | null; phone: string; tire_size: string | null;
  status: "open" | "closed"; stage: string; closed_at: Date | null; closed_reason: string | null;
  created_at: Date; last_customer_message_at: Date | null; visit_date: Date | null; opted_out_at: Date | null;
  local_elegido: string | null; total: string | null; cotizado_at: Date | null;
  intentos: number; ultimo_asesor: Date | null; ultima_plantilla: Date | null; venta_registrada: boolean;
}

export async function leerReactivacion(
  ahora = new Date(), localUnico: string | null = LOCAL_UNICO,
): Promise<Reactivacion> {
  const periodo = await resolverPeriodoDe(ahora);
  const filas = await sql<FilaSql[]>`
    select c.id, c.name, c.phone, c.tire_size, c.status, c.stage, c.closed_at, c.closed_reason,
      c.created_at, c.last_customer_message_at, c.visit_date, c.opted_out_at,
      case when c.nearest_store is not null and c.location_label like ${LOCAL_ELEGIDO + "%"}
        then c.nearest_store end as local_elegido,
      q.total, q.created_at as cotizado_at,
      coalesce(a.intentos, 0) as intentos, a.ultimo_asesor, a.ultima_plantilla,
      exists (
        select 1 from ventas_registradas v
        where v.conversation_id = c.id and v.cycle = c.current_cycle and v.anulada_at is null
      ) as venta_registrada
    from conversations c
    left join lateral (
      select total, created_at from quotes
      where conversation_id = c.id and cycle = c.current_cycle
      order by created_at desc limit 1
    ) q on true
    left join lateral (
      select count(*)::int as intentos, max(m.created_at) as ultimo_asesor,
        max(m.created_at) filter (where m.metadata->>'plantilla' = ${PLANTILLA_DE_REACTIVACION}) as ultima_plantilla
      from messages m
      where m.conversation_id = c.id and m.cycle = c.current_cycle
        and m.direction = 'outbound' and m.type <> 'note' and m.author_kind is distinct from 'bot'
    ) a on true
    where c.stage <> 'ganado'
      and c.opted_out_at is null
      and (
        c.status = 'open'
        or (c.stage = 'perdido' and c.closed_at > ${ahora}::timestamptz - make_interval(days => ${DIAS_CERRADO_RECUPERABLE}))
      )
      and coalesce(c.last_customer_message_at, c.created_at) < ${periodo.desde}
      and (
        q.total is not null or c.visit_date is not null
        or (c.nearest_store is not null and c.location_label like ${LOCAL_ELEGIDO + "%"})
      )
    order by coalesce(c.last_customer_message_at, c.created_at) desc
    limit ${MAXIMO}
  `;

  const { ventas } = await cruceVigente();
  const diaDeCompra = new Map<number, string>();
  for (const v of ventas) if (!diaDeCompra.has(v.ticketId) || v.dia < diaDeCompra.get(v.ticketId)!) diaDeCompra.set(v.ticketId, v.dia);

  const lista = armarLista(filas.map((f): FilaDeReactivacion => {
    const compra = diaDeCompra.get(Number(f.id));
    // Compró = factura con llantas desde el día de la cotización (o, sin cotización, cualquiera).
    const conFactura = Boolean(compra && (!f.cotizado_at || compra >= diaDeGuayaquil(f.cotizado_at)));
    return {
      ticketId: Number(f.id),
      nombre: f.name,
      telefono: f.phone,
      medida: f.tire_size,
      total: f.total == null ? null : Number(f.total),
      cotizadoEn: f.cotizado_at,
      local: f.local_elegido ?? localUnico,
      eligioLocal: f.local_elegido != null,
      visita: f.visit_date,
      abierto: f.status === "open",
      etapa: f.stage,
      cerradoEn: f.closed_at,
      motivoCierre: f.closed_reason,
      creadoEn: f.created_at,
      ultimoCliente: f.last_customer_message_at,
      intentos: Number(f.intentos),
      ultimoAsesor: f.ultimo_asesor,
      ultimaPlantilla: f.ultima_plantilla,
      bajaEn: f.opted_out_at,
      compro: conFactura || f.venta_registrada,
    };
  }), periodo.desde, ahora);

  return {
    mes: periodo.clave,
    ...lista,
    recuperado: await recuperadoEnElMes(ventas, periodo),
    facturasAlDia: ultimaSyncFacturas() !== null,
  };
}

/** El mes de `ahora` en Guayaquil (en producción, el mes en curso). */
async function resolverPeriodoDe(ahora: Date) {
  return resolverPeriodo(diaDeGuayaquil(ahora).slice(0, 7));
}

/**
 * «Recuperado en el mes»: las ventas del cruce facturadas este mes cuyo ticket
 * pasó por Reactivación (ver `fueRecuperada`).
 */
async function recuperadoEnElMes(
  ventas: Awaited<ReturnType<typeof cruceVigente>>["ventas"],
  periodo: { clave: string; desde: Date },
): Promise<Reactivacion["recuperado"]> {
  const delMes = ventas.filter((v) => v.dia.startsWith(periodo.clave));
  if (delMes.length === 0) return { monto: 0, ventas: 0, detalle: [] };
  const ids = [...new Set(delMes.map((v) => v.ticketId))];
  const filas = await sql<{
    id: string; created_at: Date; primera_cotizacion: Date | null; local_o_fecha: boolean;
    primer_cliente: Date | null; primer_asesor: Date | null;
  }[]>`
    select c.id, c.created_at,
      (select min(q.created_at) from quotes q where q.conversation_id = c.id) as primera_cotizacion,
      (c.visit_date is not null
        or (c.nearest_store is not null and c.location_label like ${LOCAL_ELEGIDO + "%"})) as local_o_fecha,
      (select min(m.created_at) from messages m
        where m.conversation_id = c.id and m.direction = 'inbound' and m.created_at >= ${periodo.desde}) as primer_cliente,
      (select min(m.created_at) from messages m
        where m.conversation_id = c.id and m.direction = 'outbound' and m.type <> 'note'
          and m.author_kind is distinct from 'bot' and m.created_at >= ${periodo.desde}) as primer_asesor
    from conversations c
    where c.id = any(${ids}::bigint[])
  `;
  const candidatos = new Map<number, CandidatoARecuperado>(filas.map((f) => [Number(f.id), {
    ticketId: Number(f.id), creadoEn: f.created_at, primeraCotizacion: f.primera_cotizacion,
    localOFecha: f.local_o_fecha, primerClienteDelMes: f.primer_cliente, primerAsesorDelMes: f.primer_asesor,
  }]));
  const detalle: VentaRecuperada[] = delMes
    .filter((v) => {
      const c = candidatos.get(v.ticketId);
      return c != null && fueRecuperada(c, v.dia, periodo.desde, diaDeGuayaquil);
    })
    .map((v) => ({ ticketId: v.ticketId, nombre: v.nombre, telefono: v.telefono, total: v.total, dia: v.dia }))
    .sort((a, b) => b.dia.localeCompare(a.dia));
  return {
    monto: Math.round(detalle.reduce((suma, v) => suma + v.total, 0) * 100) / 100,
    ventas: detalle.length,
    detalle,
  };
}
