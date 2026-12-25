import { z } from "zod";
import { sql } from "../db/client.js";
import { localPorNombre, negocio } from "../negocio/index.js";
import { asesoresActivos } from "./advisorNotifications.js";
import { asesoresDelLocal, getAsesoresPorLocal } from "./asesoresPorLocal.js";
import { relojDeGuayaquil } from "./avisoDeLaManana.js";
import { enviarPushAAsesores } from "./avisosEnLaApp.js";
import { candadoPeriodico } from "./dailyReportDelivery.js";

/**
 * EL RESUMEN DE LAS 8:30 (checklist v3, R-18, 24-dic-2026).
 *
 * En vez de un aviso por cada cotización y cada cambio, el asesor abre el día
 * con UNA notificación por sucursal: quién viene hoy, quién podría venir
 * (tiene cotización y todavía no dijo el día) y a cuántos de ellos nadie del
 * equipo les ha escrito todavía.
 *
 * Es un aviso nuevo y va SOLO por la app: no reemplaza ni toca el «mensaje de
 * la mañana» (`avisoDeLaManana.ts`, la plantilla con el botón «Listo» que usa
 * Competimotor para abrir la ventana de WhatsApp). Quien no tiene la app lo ve
 * igual al abrir Avisos en el panel.
 */

export const ResumenMananaSchema = z.object({
  activo: z.boolean().default(true),
  /** Hora local de Guayaquil, «HH:MM». */
  hora: z.string().regex(/^\d{2}:\d{2}$/).default("08:30"),
});
export type ResumenManana = z.infer<typeof ResumenMananaSchema>;

const CLAVE_CONFIG = "resumen_manana";
const CLAVE_RESULTADO = "resumen_manana_resultado";
const candado = candadoPeriodico("resumen_manana_ultimo");

/** Cotizaciones de cuántos días atrás cuentan como «podría venir». */
export const DIAS_DE_PODRIA_VENIR = 7;

export async function getResumenManana(): Promise<ResumenManana> {
  const [fila] = await sql<{ value: unknown }[]>`select value from settings where key = ${CLAVE_CONFIG}`;
  const parsed = ResumenMananaSchema.safeParse(fila?.value ?? {});
  return parsed.success ? parsed.data : ResumenMananaSchema.parse({});
}

export async function saveResumenManana(input: unknown): Promise<ResumenManana> {
  const valor = ResumenMananaSchema.parse(input ?? {});
  await sql`
    insert into settings (key, value) values (${CLAVE_CONFIG}, ${sql.json(valor)})
    on conflict (key) do update set value = excluded.value, updated_at = now()
  `;
  return valor;
}

/** Desde la hora configurada hasta el mediodía: a las 4 pm ya no es «la mañana». */
export function tocaResumenManana(cfg: Pick<ResumenManana, "activo" | "hora">, ahora: Date): boolean {
  if (!cfg.activo) return false;
  const [h, m] = cfg.hora.split(":").map(Number);
  const desde = h * 60 + m;
  const { minutos } = relojDeGuayaquil(ahora);
  return minutos >= desde && minutos < Math.max(desde + 60, 12 * 60);
}

/** Un cliente del resumen, ya con lo que el asesor necesita ver. */
export interface ClienteDelResumen {
  conversationId: number;
  cliente: string;
  telefono: string;
  medida: string | null;
  /** Total de la última cotización del ciclo. */
  monto: number | null;
  /** «de 4 a 5 pm», si lo dijo. Solo en los que vienen hoy. */
  hora: string | null;
  /** Mensajes que le escribió una persona del equipo en este ciclo (no el bot). */
  intentos: number;
}

/** Lo que se lee de la base por cada conversación candidata. */
export interface FilaDelResumen extends ClienteDelResumen {
  /** `conversations.nearest_store`, como lo guardó el bot. */
  local: string | null;
  vieneHoy: boolean;
}

export interface ResumenDeSucursal {
  /** `null` solo cuando el negocio no tiene locales en su perfil. */
  local: { slug: string; nombre: string } | null;
  vienenHoy: ClienteDelResumen[];
  podrianVenir: ClienteDelResumen[];
  /** De todos los de arriba, cuántos siguen con 0 intentos de un asesor. */
  sinIntentos: number;
}

/**
 * Reparte las filas por sucursal. Pura.
 *
 *  · una sucursal ve a los clientes que la eligieron;
 *  · el cliente que todavía no eligió sucursal sale en TODAS: es de quien lo
 *    alcance primero, y dejarlo fuera sería que nadie lo llame;
 *  · con un solo local no se parte: todo va a ese.
 */
export function armarResumen(
  filas: readonly FilaDelResumen[],
  locales: ReadonlyArray<{ slug: string; nombre: string; nombreCorto: string }> = negocio.locales,
): ResumenDeSucursal[] {
  const slugDe = (nombre: string | null): string | null => {
    if (!nombre) return null;
    const buscado = nombre.trim().toLowerCase();
    return locales.find((l) => l.nombre.toLowerCase() === buscado || l.nombreCorto.toLowerCase() === buscado || l.slug === buscado)?.slug ?? null;
  };
  const limpio = ({ local: _local, vieneHoy: _vieneHoy, ...c }: FilaDelResumen): ClienteDelResumen => c;
  const armar = (local: ResumenDeSucursal["local"], propias: readonly FilaDelResumen[]): ResumenDeSucursal => {
    const vienenHoy = propias.filter((f) => f.vieneHoy).map(limpio);
    const podrianVenir = propias.filter((f) => !f.vieneHoy).map(limpio);
    return {
      local, vienenHoy, podrianVenir,
      sinIntentos: [...vienenHoy, ...podrianVenir].filter((c) => c.intentos === 0).length,
    };
  };
  if (!locales.length) return [armar(null, filas)];
  return locales.map((l) => armar(
    { slug: l.slug, nombre: l.nombreCorto },
    filas.filter((f) => { const s = slugDe(f.local); return locales.length === 1 || s === null || s === l.slug; }),
  ));
}

const dinero = (n: number): string => `$${Number.isInteger(n) ? n : n.toFixed(2)}`;
const nombreCorto = (c: ClienteDelResumen): string => c.cliente.trim().split(/\s+/).slice(0, 2).join(" ");

/** «Ana Pérez (205/55R16 · $320)»: nombre y lo que se sabe de su llanta. */
function conDatos(c: ClienteDelResumen): string {
  const datos = [c.medida, c.monto != null ? dinero(c.monto) : null, c.hora].filter(Boolean).join(" · ");
  return datos ? `${nombreCorto(c)} (${datos})` : nombreCorto(c);
}

function lista(clientes: readonly ClienteDelResumen[], tope: number, como: (c: ClienteDelResumen) => string): string {
  const visibles = clientes.slice(0, tope).map(como).join(", ");
  return clientes.length > tope ? `${visibles} y ${clientes.length - tope} más` : visibles;
}

/** El texto de la notificación de una sucursal. Pura. */
export function textoDelResumen(r: ResumenDeSucursal): { titulo: string; cuerpo: string } {
  const partes = [
    r.vienenHoy.length
      ? `Vienen hoy ${r.vienenHoy.length}: ${lista(r.vienenHoy, 3, conDatos)}`
      : "Hoy nadie confirmó visita",
    r.podrianVenir.length ? `Podrían venir ${r.podrianVenir.length}: ${lista(r.podrianVenir, 3, nombreCorto)}` : "",
    r.sinIntentos ? `${r.sinIntentos} con 0 intentos` : "",
  ].filter(Boolean);
  return {
    titulo: r.local ? `☀️ Hoy en ${r.local.nombre}` : "☀️ Resumen de hoy",
    cuerpo: partes.join(" · ").slice(0, 300),
  };
}

/** Las conversaciones abiertas que entran al resumen de hoy. */
export async function leerFilasDelResumen(ahora: Date = new Date()): Promise<FilaDelResumen[]> {
  const { dia } = relojDeGuayaquil(ahora);
  const filas = await sql<{
    id: number; name: string | null; phone: string; tire_size: string | null; nearest_store: string | null;
    visit_time_label: string | null; viene_hoy: boolean; total: string | number | null; intentos: number;
  }[]>`
    select c.id, c.name, c.phone, c.tire_size, c.nearest_store, c.visit_time_label,
      (c.visit_date is not null
        and to_char(c.visit_date at time zone 'America/Guayaquil', 'YYYY-MM-DD') = ${dia}) as viene_hoy,
      q.total,
      (select count(*)::int from messages m
        where m.conversation_id = c.id and m.cycle = c.current_cycle and m.direction = 'outbound'
          and m.author_kind is distinct from 'bot' and m.type <> 'note') as intentos
    from conversations c
    left join lateral (
      select total, created_at from quotes
      where conversation_id = c.id and cycle = c.current_cycle
      order by created_at desc limit 1
    ) q on true
    where c.status = 'open'
      and (
        (c.visit_date is not null
          and to_char(c.visit_date at time zone 'America/Guayaquil', 'YYYY-MM-DD') = ${dia})
        or (c.visit_date is null and q.created_at > ${ahora}::timestamptz - make_interval(days => ${DIAS_DE_PODRIA_VENIR}))
      )
    order by c.visit_date nulls last, q.total desc nulls last, c.id
    limit 400
  `;
  return filas.map((f) => ({
    conversationId: Number(f.id),
    cliente: f.name?.trim() || f.phone,
    telefono: f.phone,
    medida: f.tire_size,
    monto: f.total == null ? null : Number(f.total),
    hora: f.viene_hoy ? f.visit_time_label : null,
    intentos: Number(f.intentos) || 0,
    local: localPorNombre(negocio, f.nearest_store)?.slug ?? f.nearest_store,
    vieneHoy: f.viene_hoy === true,
  }));
}

/** El resumen de hoy, por sucursal, como lo muestra el panel. */
export async function leerResumenDeLaManana(ahora: Date = new Date()): Promise<ResumenDeSucursal[]> {
  return armarResumen(await leerFilasDelResumen(ahora));
}

export interface ResultadoResumenManana {
  dia: string;
  enviadoEn: string;
  manual: boolean;
  sucursales: Array<{ local: string | null; vienenHoy: number; podrianVenir: number; sinIntentos: number; asesores: number; telefonosAvisados: number }>;
}

export async function ultimoResultadoResumenManana(): Promise<ResultadoResumenManana | null> {
  const [fila] = await sql<{ value: unknown }[]>`select value from settings where key = ${CLAVE_RESULTADO}`;
  return (fila?.value as ResultadoResumenManana | undefined) ?? null;
}

/**
 * Manda el resumen, una vez por día y una notificación por sucursal, a los
 * asesores de esa sucursal (`asesores_por_local`; sin asignación, a todos).
 * Una sucursal sin nadie que venga ni que pueda venir no manda nada.
 * `forzar` se salta la hora y el candado (para probarlo desde el panel).
 */
export async function enviarResumenDeLaManana(
  opciones: { ahora?: Date; forzar?: boolean } = {},
): Promise<ResultadoResumenManana | null> {
  const ahora = opciones.ahora ?? new Date();
  const { dia } = relojDeGuayaquil(ahora);
  if (!opciones.forzar) {
    const cfg = await getResumenManana();
    if (!tocaResumenManana(cfg, ahora)) return null;
    if (!(await candado.reclamar(dia))) return null;
  }
  const resumen = await leerResumenDeLaManana(ahora);
  const asesores = await asesoresActivos();
  const asignaciones = await getAsesoresPorLocal();
  const sucursales: ResultadoResumenManana["sucursales"] = [];
  for (const r of resumen) {
    const destinatarios = asesoresDelLocal(asesores, asignaciones, r.local?.slug ?? null);
    let telefonosAvisados = 0;
    if (r.vienenHoy.length || r.podrianVenir.length) {
      telefonosAvisados = await enviarPushAAsesores(destinatarios.map((a) => a.telefono), {
        ...textoDelResumen(r),
        ruta: "#/avisos",
        etiqueta: `resumen-${dia}-${r.local?.slug ?? "todo"}`,
      });
    }
    sucursales.push({
      local: r.local?.nombre ?? null, vienenHoy: r.vienenHoy.length, podrianVenir: r.podrianVenir.length,
      sinIntentos: r.sinIntentos, asesores: destinatarios.length, telefonosAvisados,
    });
  }
  const resultado: ResultadoResumenManana = { dia, enviadoEn: ahora.toISOString(), manual: Boolean(opciones.forzar), sucursales };
  await sql`
    insert into settings (key, value) values (${CLAVE_RESULTADO}, ${sql.json(resultado as never)})
    on conflict (key) do update set value = excluded.value, updated_at = now()
  `;
  return resultado;
}
