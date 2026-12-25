/**
 * Ventas por asesor: a quién se le cuenta cada venta comprobada, y el detalle
 * con el que se pagan las comisiones (checklist v3, R-28…R-30).
 *
 * De dónde sale: hasta el 24-dic-2026 Métricas partía las ventas en «Bot solo /
 * Bot + asesor / Asesor» contando mensajes, y un asesor que escribía una sola
 * vez quedaba como «Bot solo». Joaquín y Manuel acordaron otro método para la
 * comisión de Depot: **la venta cuenta para el asesor que escribió desde su
 * perfil del panel, aunque haya escrito una sola vez, siempre que la factura
 * traiga el celular del cliente**. Lo escrito desde el celular del local no
 * tiene nombre: se ve como «Celular del local» y no le comisiona a nadie.
 *
 * Qué NO cambia: cuántas ventas hay ni cuánto suman. Eso lo decide el cruce
 * (`ventasConfirmadas.ts`) o el registro (`ventasRegistradasMetricas.ts`);
 * acá solo se reparte lo que ya está comprobado. Las ventas marcadas «ganado»
 * a mano que no tienen factura con el celular salen en el detalle como
 * «Falta / No cuenta», y no suman arriba.
 */
import { sql } from "../db/client.js";
import { negocio } from "../negocio/index.js";
import { resolverPeriodo } from "./periodoMensual.js";
import { CLAVE_ADMIN } from "./accionesDelPanel.js";
import { fuenteDeFacturas } from "./fuentes/index.js";
import { cruceVigente, ultimaSyncFacturas } from "./ventasConfirmadas.js";
import { leerVentasRegistradas } from "./ventasRegistradasMetricas.js";

export const BOT_SOLO = "Bot solo";
export const CELULAR_DEL_LOCAL = "Celular del local";
/** Alguien entró al panel con la clave de administrador, sin usuario: no es un asesor. */
export const CLAVE_DE_ADMINISTRADOR = "Clave de administrador";

/** Quién se lleva la venta. Solo `asesor` comisiona. */
export type QuienVendio = "asesor" | "celular" | "admin" | "bot";
export type QueHizo = "Seguimiento" | "Reactivación" | "Necesita asesor";

/** Con más de esto entre la cotización y el primer mensaje del asesor, es una reactivación. */
const DIAS_DE_REACTIVACION = 30;
const DIA_MS = 86_400_000;

/** Un saliente escrito por una persona (no el bot, no una nota interna). */
export interface MensajeHumano {
  /** ISO. */
  at: string;
  /** `messages.metadata->>'autor'`: el usuario del panel. Sin esto, salió del celular del local. */
  autor: string | null;
  /** Salió como plantilla de WhatsApp: la ventana de 24 h estaba cerrada. */
  plantilla: boolean;
}

export interface HechosDelChat {
  mensajes: MensajeHumano[];
  /** Cuándo el cliente pidió un asesor (alertas `human_requested`), ISO. */
  pidioAsesor: string[];
  /** Cuándo se le mandó cada cotización, ISO. */
  cotizaciones: string[];
}

export const SIN_HECHOS: HechosDelChat = { mensajes: [], pidioAsesor: [], cotizaciones: [] };

/** Lo que hace falta de una venta para repartirla. */
export interface VentaParaRepartir {
  ticketId: number;
  nombre: string | null;
  telefono: string;
  total: number;
  /** "YYYY-MM-DD" de la factura (hora de Guayaquil). */
  dia: string;
  /** Hora de emisión (0–23) si la fuente la trae. */
  hora: number | null;
  /** Números de factura, para que quien paga la comisión la pueda buscar. */
  facturas: string[];
}

/** Un ticket cerrado como ganado a mano, sin factura que lo compruebe. */
export interface GanadoSinComprobar {
  ticketId: number;
  nombre: string | null;
  telefono: string;
  total: number | null;
  /** "YYYY-MM-DD" del cierre. */
  dia: string;
  /** ISO del cierre: lo que el asesor escribió después no cuenta. */
  cerradoAt: string;
}

export interface Atribucion {
  quien: QuienVendio;
  /** El nombre que se muestra: el del asesor, «Celular del local», «Bot solo»… */
  asesor: string;
  /** Qué hizo la persona; `null` cuando la venta es del bot solo. */
  queHizo: QueHizo | null;
}

export interface FilaDeComision {
  ticketId: number;
  cliente: string;
  telefono: string;
  /** La venta está comprobada: la factura trae el celular del chat (o está registrada con su número de factura). */
  celularEnFactura: boolean;
  queHizo: QueHizo | null;
  asesor: string;
  quien: QuienVendio;
  /** Monto con IVA; `null` si el ganado a mano no tenía monto. */
  venta: number | null;
  dia: string;
  facturas: string[];
  cuenta: boolean;
  /** Por qué no cuenta, en una frase. Vacío cuando cuenta. */
  motivo: string;
}

export interface RepartoPorAsesor {
  nombre: string;
  quien: QuienVendio;
  ventas: number;
  monto: number;
}

export interface VentasPorAsesor {
  disponible: boolean;
  /** De dónde salen las ventas: facturas cruzadas por celular, o registradas con número de factura. */
  fuente: "facturas" | "registro";
  periodo: { clave: string; todos: boolean };
  /** Las mismas ventas comprobadas de arriba de Métricas: no cambia el total, solo el reparto. */
  total: { ventas: number; monto: number };
  porAsesor: RepartoPorAsesor[];
  /** Ganados a mano sin factura con el celular: se listan, no suman. */
  sinComprobar: { ventas: number; monto: number };
  detalle: FilaDeComision[];
  /** El negocio paga comisiones: sin esto el panel no muestra la tabla de comisiones ni deja descargarla. */
  conComisiones: boolean;
}

const plata = (n: number) => Math.round(n * 100) / 100;
const sinNombre = (autor: string | null) => !autor || !autor.trim();
const esAdmin = (autor: string | null) => (autor ?? "").trim().toLowerCase() === CLAVE_ADMIN;

/**
 * Hasta cuándo un mensaje es «antes de la factura». La factura trae el día y,
 * a veces, la hora de emisión: se da la hora entera (lo escrito a las 15:40
 * para una factura de las 15 h cuenta); sin hora, el día entero. Guayaquil no
 * cambia de hora: siempre −05:00.
 */
export function limiteDeLaFactura(dia: string, hora: number | null): number {
  const hh = hora == null ? 23 : Math.min(23, Math.max(0, Math.trunc(hora)));
  return Date.parse(`${dia}T${String(hh).padStart(2, "0")}:59:59.999-05:00`);
}

/**
 * A quién se le cuenta UNA venta. Reglas (plan v3, sprint 7):
 *  - nadie escribió antes de la factura → «Bot solo»;
 *  - el asesor de la venta es el ÚLTIMO que escribió desde su perfil del panel
 *    antes de la factura, aunque haya sido un solo mensaje (R-29);
 *  - si solo se escribió desde el celular del local → «Celular del local»;
 *  - qué hizo: «Necesita asesor» si el cliente lo había pedido antes de su
 *    primer mensaje; «Reactivación» si escribió con plantilla (ventana cerrada)
 *    o más de 30 días después de la cotización; si no, «Seguimiento».
 */
export function atribuir(hasta: number, hechos: HechosDelChat): Atribucion {
  const previos = hechos.mensajes
    .filter((m) => Date.parse(m.at) <= hasta)
    .sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  if (!previos.length) return { quien: "bot", asesor: BOT_SOLO, queHizo: null };

  const conNombre = previos.filter((m) => !sinNombre(m.autor) && !esAdmin(m.autor));
  let quien: QuienVendio;
  let asesor: string;
  let suyos: MensajeHumano[];
  if (conNombre.length) {
    quien = "asesor";
    asesor = conNombre[conNombre.length - 1].autor!.trim();
    suyos = conNombre.filter((m) => m.autor!.trim() === asesor);
  } else if (previos.some((m) => sinNombre(m.autor))) {
    quien = "celular";
    asesor = CELULAR_DEL_LOCAL;
    suyos = previos.filter((m) => sinNombre(m.autor));
  } else {
    quien = "admin";
    asesor = CLAVE_DE_ADMINISTRADOR;
    suyos = previos;
  }

  const primero = Date.parse(suyos[0].at);
  let queHizo: QueHizo = "Seguimiento";
  if (hechos.pidioAsesor.some((p) => Date.parse(p) < primero)) {
    queHizo = "Necesita asesor";
  } else {
    const cotizacionesAntes = hechos.cotizaciones.map((c) => Date.parse(c)).filter((c) => c <= primero);
    const ultimaCotizacion = cotizacionesAntes.length ? Math.max(...cotizacionesAntes) : null;
    const tarde = ultimaCotizacion != null && primero - ultimaCotizacion > DIAS_DE_REACTIVACION * DIA_MS;
    if (suyos.some((m) => m.plantilla) || tarde) queHizo = "Reactivación";
  }
  return { quien, asesor, queHizo };
}

const MOTIVO_POR_QUIEN: Record<Exclude<QuienVendio, "asesor">, string> = {
  bot: "la vendió el bot solo",
  celular: "se escribió desde el celular del local, sin nombre",
  admin: "se escribió con la clave de administrador, sin usuario",
};

const ORDEN: Record<QuienVendio, number> = { asesor: 0, celular: 1, admin: 2, bot: 3 };

/**
 * El reparto entero, sin base: ventas comprobadas y ganados a mano entran;
 * sale el resumen por asesor y el detalle para comisiones. El total es la suma
 * de las ventas comprobadas, ni una más ni una menos.
 */
export function repartir(o: {
  ventas: VentaParaRepartir[];
  ganadosSinComprobar?: GanadoSinComprobar[];
  hechos: Map<number, HechosDelChat>;
  fuente?: "facturas" | "registro";
}): Pick<VentasPorAsesor, "total" | "porAsesor" | "sinComprobar" | "detalle"> {
  const fuente = o.fuente ?? "facturas";
  const detalle: FilaDeComision[] = [];
  const grupos = new Map<string, RepartoPorAsesor>();

  for (const v of o.ventas) {
    const a = atribuir(limiteDeLaFactura(v.dia, v.hora), o.hechos.get(v.ticketId) ?? SIN_HECHOS);
    const clave = `${a.quien}:${a.asesor}`;
    const g = grupos.get(clave) ?? { nombre: a.asesor, quien: a.quien, ventas: 0, monto: 0 };
    g.ventas += 1;
    g.monto += v.total;
    grupos.set(clave, g);
    detalle.push({
      ticketId: v.ticketId,
      cliente: v.nombre?.trim() || "Sin nombre",
      telefono: v.telefono,
      celularEnFactura: true,
      queHizo: a.queHizo,
      asesor: a.asesor,
      quien: a.quien,
      venta: plata(v.total),
      dia: v.dia,
      facturas: v.facturas,
      cuenta: a.quien === "asesor",
      motivo: a.quien === "asesor" ? "" : MOTIVO_POR_QUIEN[a.quien],
    });
  }

  const comprobados = new Set(o.ventas.map((v) => v.ticketId));
  const sinComprobar = { ventas: 0, monto: 0 };
  for (const g of o.ganadosSinComprobar ?? []) {
    if (comprobados.has(g.ticketId)) continue;
    const a = atribuir(Date.parse(g.cerradoAt), o.hechos.get(g.ticketId) ?? SIN_HECHOS);
    sinComprobar.ventas += 1;
    sinComprobar.monto += g.total ?? 0;
    detalle.push({
      ticketId: g.ticketId,
      cliente: g.nombre?.trim() || "Sin nombre",
      telefono: g.telefono,
      celularEnFactura: false,
      queHizo: a.queHizo,
      asesor: a.asesor,
      quien: a.quien,
      venta: g.total == null ? null : plata(g.total),
      dia: g.dia,
      facturas: [],
      cuenta: false,
      motivo: fuente === "registro" ? "falta registrar la factura" : "la factura no trae el celular del cliente",
    });
  }

  detalle.sort((a, b) => (a.dia < b.dia ? 1 : a.dia > b.dia ? -1 : a.ticketId - b.ticketId));
  const porAsesor = [...grupos.values()]
    .map((g) => ({ ...g, monto: plata(g.monto) }))
    .sort((a, b) => ORDEN[a.quien] - ORDEN[b.quien] || b.monto - a.monto || a.nombre.localeCompare(b.nombre, "es"));
  // «Bot solo» sale siempre, aunque esté en cero: es la mitad de la pregunta (R-28).
  if (!porAsesor.some((g) => g.quien === "bot")) porAsesor.push({ nombre: BOT_SOLO, quien: "bot", ventas: 0, monto: 0 });

  return {
    total: { ventas: o.ventas.length, monto: plata(o.ventas.reduce((s, v) => s + v.total, 0)) },
    porAsesor,
    sinComprobar: { ventas: sinComprobar.ventas, monto: plata(sinComprobar.monto) },
    detalle,
  };
}

// ── CSV de «Descargar mes» ───────────────────────────────────────────────────

/**
 * Excel en español de Ecuador separa con punto y coma y usa coma decimal: así
 * el archivo abre en columnas con doble clic, sin importarlo. El BOM es para
 * que los acentos no salgan rotos.
 */
const SEPARADOR = ";";
/** Un valor de texto nunca arranca una fórmula en Excel (un nombre de WhatsApp puede empezar con «=»). */
const celda = (valor: string) => {
  const texto = /^[=+\-@\t\r]/.test(valor) ? `'${valor}` : valor;
  return /[";\n\r]/.test(texto) ? `"${texto.replace(/"/g, '""')}"` : texto;
};
const monto = (n: number | null) => (n == null ? "" : n.toFixed(2).replace(".", ","));

export function csvDeComisiones(detalle: FilaDeComision[], fuente: "facturas" | "registro" = "facturas"): string {
  const cabecera = [
    "Cliente", "Celular", fuente === "registro" ? "Factura registrada" : "Celular en factura", "Qué hizo el asesor",
    "Asesor", "Venta", "Cuenta", "Por qué no cuenta", "Fecha", "Facturas", "Ticket",
  ];
  const filas = detalle.map((f) => [
    celda(f.cliente),
    celda(f.telefono.replace(/\D/g, "")),
    f.celularEnFactura ? "Sí" : "Falta",
    f.queHizo ?? "",
    celda(f.asesor),
    monto(f.venta),
    f.cuenta ? "Cuenta" : "No cuenta",
    celda(f.motivo),
    f.dia,
    celda(f.facturas.join(" / ")),
    String(f.ticketId),
  ].join(SEPARADOR));
  return `\uFEFF${[cabecera.join(SEPARADOR), ...filas].join("\r\n")}\r\n`;
}

/** `comisiones-2026-12.csv`; con todo el histórico, `comisiones-todos.csv`. */
export const nombreDelCsv = (clave: string) => `comisiones-${clave.replace(/[^0-9a-z-]/gi, "") || "mes"}.csv`;

// ── Lectura de la base ───────────────────────────────────────────────────────

async function hechosDe(ids: number[]): Promise<Map<number, HechosDelChat>> {
  const hechos = new Map<number, HechosDelChat>();
  if (!ids.length) return hechos;
  const de = (id: string | number) => {
    const n = Number(id);
    if (!hechos.has(n)) hechos.set(n, { mensajes: [], pidioAsesor: [], cotizaciones: [] });
    return hechos.get(n)!;
  };
  const [mensajes, pedidos, cotizaciones] = await Promise.all([
    // Intentos de una persona (vocabulario del plan): salientes que no son
    // del bot ni una nota interna.
    sql<{ conversation_id: string; created_at: Date; autor: string | null; plantilla: boolean }[]>`
      select m.conversation_id, m.created_at, m.metadata->>'autor' as autor,
        (m.metadata ? 'plantilla' or m.type = 'template') as plantilla
      from messages m
      where m.conversation_id = any(${ids}::bigint[]) and m.role = 'assistant'
        and m.author_kind is distinct from 'bot'
        and coalesce(m.author_kind, '') not in ('system', 'customer')
        and m.type <> 'note'
      order by m.created_at`,
    sql<{ conversation_id: string; created_at: Date }[]>`
      select conversation_id, created_at from bot_alerts
      where conversation_id = any(${ids}::bigint[]) and type = 'human_requested'`,
    sql<{ conversation_id: string; created_at: Date }[]>`
      select conversation_id, created_at from quotes where conversation_id = any(${ids}::bigint[])`,
  ]);
  for (const m of mensajes) de(m.conversation_id).mensajes.push({ at: new Date(m.created_at).toISOString(), autor: m.autor, plantilla: Boolean(m.plantilla) });
  for (const p of pedidos) de(p.conversation_id).pidioAsesor.push(new Date(p.created_at).toISOString());
  for (const c of cotizaciones) de(c.conversation_id).cotizaciones.push(new Date(c.created_at).toISOString());
  return hechos;
}

/** Tickets cerrados como ganados en el período: los que no tengan factura salen como «Falta». */
async function ganadosDelPeriodo(desde: Date, hasta: Date): Promise<GanadoSinComprobar[]> {
  const filas = await sql<{ conversation_id: string; name: string | null; phone: string; total: string | null; dia: string; closed_at: Date }[]>`
    select distinct on (h.conversation_id) h.conversation_id, c.name, c.phone, h.total,
      to_char(h.closed_at at time zone 'America/Guayaquil', 'YYYY-MM-DD') as dia, h.closed_at
    from sales_history h join conversations c on c.id = h.conversation_id
    where h.outcome = 'ganado' and h.closed_at >= ${desde} and h.closed_at < ${hasta}
    order by h.conversation_id, h.closed_at desc`;
  return filas.map((f) => ({
    ticketId: Number(f.conversation_id), nombre: f.name, telefono: f.phone,
    total: f.total == null ? null : Number(f.total), dia: f.dia, cerradoAt: new Date(f.closed_at).toISOString(),
  }));
}

/** Las ventas comprobadas de TODO el histórico, de la fuente que tenga el negocio. */
async function ventasComprobadas(): Promise<{ fuente: "facturas" | "registro"; disponible: boolean; ventas: VentaParaRepartir[] }> {
  if (await fuenteDeFacturas()) {
    if (!ultimaSyncFacturas()) return { fuente: "facturas", disponible: false, ventas: [] };
    const { ventas } = await cruceVigente();
    return {
      fuente: "facturas",
      disponible: true,
      ventas: ventas.map((v) => ({
        ticketId: v.ticketId, nombre: v.nombre, telefono: v.telefono, total: v.total, dia: v.dia, hora: v.hora,
        facturas: v.facturas.map((f) => f.documento),
      })),
    };
  }
  // Sin sistema contable (Competimotor): las registradas con factura y monto.
  const { ventas, detalle } = await leerVentasRegistradas(negocio.iva);
  const porId = new Map(detalle.map((d) => [d.ticketId, d]));
  return {
    fuente: "registro",
    disponible: true,
    ventas: ventas.map((v) => {
      const d = porId.get(v.ticketId);
      return {
        ticketId: v.ticketId, nombre: d?.nombre ?? null, telefono: d?.telefono ?? "", total: v.total, dia: v.dia, hora: v.hora,
        facturas: d?.facturas.map((f) => f.numero) ?? [],
      };
    }),
  };
}

/** ¿Este negocio paga comisión por venta? Lo declara su perfil; hoy, solo Depot. */
export const pagaComisiones = (): boolean => negocio.comisionesPorAsesor === true;

/** Lo que pinta «Ventas por asesor» en Métricas y lo que baja «Descargar mes». */
export async function ventasPorAsesor(mes?: string | null): Promise<VentasPorAsesor> {
  const periodo = await resolverPeriodo(mes);
  const desdeDia = periodo.todos ? "0000-00-00" : `${periodo.clave}-01`;
  const hastaDia = periodo.todos ? "9999-99-99" : `${periodo.clave}-99`;
  const { fuente, disponible, ventas: todas } = await ventasComprobadas();
  const conComisiones = pagaComisiones();
  const cabecera = { fuente, periodo: { clave: periodo.clave, todos: periodo.todos }, conComisiones };
  if (!disponible) {
    return { disponible: false, ...cabecera, total: { ventas: 0, monto: 0 }, porAsesor: [], sinComprobar: { ventas: 0, monto: 0 }, detalle: [] };
  }
  // El mismo recorte que la tarjeta de ventas comprobadas: por día de la factura.
  const ventas = todas.filter((v) => v.dia >= desdeDia && v.dia <= hastaDia);
  // Un ganado a mano cuya factura cayó en OTRO mes no es «Falta»: está comprobado.
  const comprobadosSiempre = new Set(todas.map((v) => v.ticketId));
  const ganados = (await ganadosDelPeriodo(periodo.desde, periodo.hasta)).filter((g) => !comprobadosSiempre.has(g.ticketId));
  const hechos = await hechosDe([...new Set([...ventas.map((v) => v.ticketId), ...ganados.map((g) => g.ticketId)])]);
  return { disponible: true, ...cabecera, ...repartir({ ventas, ganadosSinComprobar: ganados, hechos, fuente }) };
}
