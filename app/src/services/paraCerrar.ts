/**
 * La pestaña Para cerrar del hub: lee de la base a quién le aplican las reglas
 * de `domain/paraCerrar.ts` y guarda lo que el asesor decide (✕, posponer,
 * sacar del archivo).
 */
import { sql } from "../db/client.js";
import {
  clasificar, DIAS_CALLADO_FRIO, DIAS_FECHA_FRIA, ESTADISTICA_POR_DEFECTO, leFaltaLlanta,
  type Estadistica, type FilaParaCerrar, type ParaCerrar,
} from "../domain/paraCerrar.js";
import { diaDeGuayaquil } from "../domain/estadisticaVentas.js";
import { medirCurva, type Observacion } from "../domain/llegada.js";
import { LOCAL_ELEGIDO } from "./conversations.js";
import { business } from "../config.js";
import { hayQueElegirLocal } from "../domain/storeSelection.js";
import { cruceVigente, ultimaSyncFacturas } from "./ventasConfirmadas.js";
import { atiendeUnaPersona } from "./hubData.js";

/** Más atrás que esto el archivo ya no sirve para nada y la consulta crece sin límite. */
const ARCHIVO_DIAS = 90;
const ARCHIVO_MAX = 200;

/**
 * Con un solo local no hay nada que elegir (Competimotor, 20-nov): el bot manda
 * el mapa y pregunta el día, sin guardar nunca `nearest_store` ni «Local
 * elegido». Exigir eso dejaba la pestaña vacía para siempre —Erick Acosta dijo
 * «voy el sábado» con cotización y no salía—. En ese caso basta la cotización,
 * y el local es el único que hay; es la misma regla que usa `tools.ts`.
 */
export const LOCAL_UNICO: string | null = hayQueElegirLocal ? null : business.stores[0]?.name ?? null;

interface FilaSql {
  id: string; name: string | null; phone: string; tire_size: string | null;
  // Cotizaciones del bot: {quantity, brand, design}; las viejas del hub: {cantidad, descripcion}.
  // Sin cotización (dio día y no eligió llanta) las tres vienen en null.
  items: Array<{ quantity?: number; brand?: string; design?: string; cantidad?: number; descripcion?: string }> | null; total: string | null;
  cotizado_at: Date | null; inicio_del_ciclo: Date | null; created_at: Date;
  nearest_store: string | null; visit_date: Date | null; visit_time_label: string | null;
  customer_commitment: string | null; last_customer_message_at: Date | null;
  ultimo_asesor: Date | null; asesor_antes_del_cliente: boolean;
  cerrar_descartado_at: Date | null; cerrar_pospuesto_hasta: Date | null;
  cerrar_pospuesto_en: Date | null; cerrar_revivido_at: Date | null;
  assigned_to: "bot" | "human";
  bot_paused_until: Date | null; bot_paused_reason: string | null;
  autor_ultimo_saliente: string | null; ultimo_saliente_humano_en: Date | null;
}

/* ── La curva de llegada, medida con las ventas reales ──────────────────────
   Se rehace cuando baja una tanda nueva de facturas o cada 30 min (los días
   que pasan también cambian la curva: alguien más llegó a «3 días sin venir»). */

const REHACER_MS = 30 * 60_000;
let estadisticaGuardada: { at: number; sync: number | null; est: Estadistica } | null = null;

export async function estadisticaDeLlegada(
  ahora = new Date(), localUnico: string | null = LOCAL_UNICO,
): Promise<Estadistica> {
  const sync = ultimaSyncFacturas()?.getTime() ?? null;
  // Sin facturas bajadas todavía (recién arrancó) no hay nada que medir.
  if (sync === null) return ESTADISTICA_POR_DEFECTO;
  if (estadisticaGuardada && estadisticaGuardada.sync === sync && ahora.getTime() - estadisticaGuardada.at < REHACER_MS) {
    return estadisticaGuardada.est;
  }
  const { ventas } = await cruceVigente();
  const compra = new Map<number, string>();
  for (const v of ventas) if (!compra.has(v.ticketId) || v.dia < compra.get(v.ticketId)!) compra.set(v.ticketId, v.dia);
  const hoy = diaDeGuayaquil(ahora);

  // Reloj «fecha»: todos los que alguna vez dijeron un día (abiertos o cerrados).
  const conFecha = await sql<{ id: string; visit_date: Date }[]>`
    select id, visit_date from conversations where visit_date is not null
  `;
  const fecha: Observacion[] = conFecha.map((c) => ({ inicio: diaDeGuayaquil(c.visit_date), compra: compra.get(Number(c.id)) ?? null }));

  // Reloj «silencio»: los que eligieron local, desde su último mensaje antes de comprar.
  const conLocal = await sql<{ id: string; mensajes: Date[] | null }[]>`
    select c.id, (
      select array_agg(m.created_at order by m.created_at) from messages m
      where m.conversation_id = c.id and m.role = 'user'
    ) as mensajes
    from conversations c
    where (${localUnico}::text is not null or c.location_label like ${LOCAL_ELEGIDO + "%"})
      and exists (select 1 from quotes q where q.conversation_id = c.id)
  `;
  const silencio: Observacion[] = [];
  for (const c of conLocal) {
    const dias = (c.mensajes ?? []).map(diaDeGuayaquil);
    const diaCompra = compra.get(Number(c.id)) ?? null;
    const previos = diaCompra ? dias.filter((d) => d <= diaCompra) : dias;
    const inicio = previos[previos.length - 1];
    if (inicio) silencio.push({ inicio, compra: diaCompra });
  }

  const est: Estadistica = {
    fecha: medirCurva(fecha, hoy, DIAS_FECHA_FRIA),
    silencio: medirCurva(silencio, hoy, DIAS_CALLADO_FRIO),
    calculada: ahora.toISOString(),
    ultimaFactura: new Date(sync).toISOString(),
  };
  estadisticaGuardada = { at: ahora.getTime(), sync, est };
  return est;
}

/**
 * Quién entra: (a) cotización de esta visita y local elegido —con un solo local
 * basta la cotización—, o (b) día confirmado (`visit_date`), aunque no haya
 * cotización, medida ni local (checklist v3, R-12). Los de (b) sin cotización
 * salen con `faltaLlanta` y total 0. La curva de llegada (`estadisticaDeLlegada`)
 * tiene sus propias consultas y no cambia de población.
 */
export async function leerParaCerrar(
  ahora = new Date(), localUnico: string | null = LOCAL_UNICO,
): Promise<ParaCerrar> {
  const filas = await sql<FilaSql[]>`
    select c.id, c.name, c.phone, c.tire_size, q.items, q.total, q.created_at as cotizado_at,
      c.created_at,
      (select min(m.created_at) from messages m
        where m.conversation_id = c.id and m.cycle = c.current_cycle) as inicio_del_ciclo,
      coalesce(c.nearest_store, ${localUnico}::text) as nearest_store, c.visit_date, c.visit_time_label, c.customer_commitment,
      c.last_customer_message_at, a.ultimo_asesor,
      exists (
        select 1 from messages m
        where m.conversation_id = c.id and m.cycle = c.current_cycle
          and m.role = 'assistant' and m.author_kind is distinct from 'bot'
          and m.created_at < c.last_customer_message_at
      ) as asesor_antes_del_cliente,
      c.cerrar_descartado_at, c.cerrar_pospuesto_hasta, c.cerrar_pospuesto_en, c.cerrar_revivido_at,
      c.assigned_to, c.bot_paused_until, c.bot_paused_reason,
      turno.autor_ultimo_saliente, turno.ultimo_saliente_humano_en
    from conversations c
    left join lateral (
      select items, total, created_at from quotes
      where conversation_id = c.id and cycle = c.current_cycle
      order by created_at desc limit 1
    ) q on true
    left join lateral (
      select max(m.created_at) as ultimo_asesor from messages m
      where m.conversation_id = c.id and m.cycle = c.current_cycle
        and m.role = 'assistant' and m.author_kind is distinct from 'bot'
    ) a on true
    left join lateral (
      select
        (select author_kind from messages
          where conversation_id = c.id and direction = 'outbound' and type <> 'note'
          order by created_at desc, id desc limit 1) as autor_ultimo_saliente,
        (select max(created_at) from messages
          where conversation_id = c.id and direction = 'outbound' and type <> 'note'
            and author_kind in ('owner', 'advisor')) as ultimo_saliente_humano_en
    ) turno on c.assigned_to = 'human'
    where c.status = 'open'
      and (
        c.visit_date is not null
        or (q.created_at is not null and (
          ${localUnico}::text is not null
          or (c.nearest_store is not null and c.location_label like ${LOCAL_ELEGIDO + "%"})
        ))
      )
      and greatest(c.last_customer_message_at, a.ultimo_asesor, c.cerrar_revivido_at)
          > now() - make_interval(days => ${ARCHIVO_DIAS})
  `;

  // Compró = factura con llantas el día de la cotización o después. Sin
  // cotización se cuenta desde que empezó esta visita (una compra de una visita
  // anterior no saca al cliente que volvió y dio día).
  const { ventas } = await cruceVigente();
  const diaDeCompra = new Map(ventas.map((v) => [v.ticketId, v.dia]));

  const est = await estadisticaDeLlegada(ahora, localUnico);
  const resultado = clasificar(filas.map((f): FilaParaCerrar => {
    const compra = diaDeCompra.get(Number(f.id));
    const llantas = (f.items ?? [])
      .map((i) => `${i.quantity ?? i.cantidad ?? 1}× ${i.brand ? `${i.brand} ${i.design ?? ""}` : i.descripcion ?? ""}`.trim())
      .join(" · ");
    const desde = f.cotizado_at ?? f.inicio_del_ciclo ?? f.created_at;
    return {
      ticketId: Number(f.id),
      nombre: f.name,
      telefono: f.phone,
      medida: f.tire_size,
      llantas,
      total: Number(f.total ?? 0) || 0,
      local: f.nearest_store ?? "",
      visita: f.visit_date,
      visitaHora: f.visit_time_label,
      compromiso: f.customer_commitment,
      ultimoCliente: f.last_customer_message_at,
      ultimoAsesor: f.ultimo_asesor,
      asesorAntesDelCliente: f.asesor_antes_del_cliente,
      descartadoAt: f.cerrar_descartado_at,
      pospuestoHasta: f.cerrar_pospuesto_hasta,
      pospuestoEn: f.cerrar_pospuesto_en,
      revividoAt: f.cerrar_revivido_at,
      compro: Boolean(compra && compra >= diaDeGuayaquil(desde)),
      // La misma regla que el resto del panel: contesta una persona, no el bot.
      atiendeAsesor: atiendeUnaPersona(f, ahora),
      faltaLlanta: leFaltaLlanta({ tieneCotizacion: f.cotizado_at !== null, medida: f.tire_size, llantas }),
    };
  }), ahora, est);
  resultado.archivo = resultado.archivo.slice(0, ARCHIVO_MAX);
  return resultado;
}

export type AccionParaCerrar =
  | { accion: "sacar" }
  | { accion: "devolver" }
  | { accion: "posponer"; hasta: Date }
  | { accion: "no_posponer" }
  | { accion: "revivir" }
  | { accion: "no_revivir" };

/** Lo que decide el asesor. `devolver` y `no_*` son el «Deshacer» del aviso. */
export async function decidirParaCerrar(conversationId: number, a: AccionParaCerrar): Promise<boolean> {
  const filas = await (() => {
    switch (a.accion) {
      case "sacar":
        return sql`update conversations set cerrar_descartado_at = now() where id = ${conversationId} returning id`;
      case "devolver":
        return sql`update conversations set cerrar_descartado_at = null where id = ${conversationId} returning id`;
      case "posponer":
        return sql`update conversations set cerrar_pospuesto_hasta = ${a.hasta}, cerrar_pospuesto_en = now() where id = ${conversationId} returning id`;
      case "no_posponer":
        return sql`update conversations set cerrar_pospuesto_hasta = null, cerrar_pospuesto_en = null where id = ${conversationId} returning id`;
      case "revivir":
        return sql`update conversations set cerrar_revivido_at = now(), cerrar_descartado_at = null where id = ${conversationId} returning id`;
      case "no_revivir":
        return sql`update conversations set cerrar_revivido_at = null where id = ${conversationId} returning id`;
    }
  })();
  return filas.length > 0;
}
