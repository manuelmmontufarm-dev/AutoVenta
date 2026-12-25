import type { Etapa, Ticket } from "../data/types";

/**
 * EL TABLERO DEL PIPELINE, SIN REACT (checklist v3, R-07 y R-09).
 *
 * En qué columna cae cada tarjeta y qué deja pasar cada filtro. Es puro para
 * poder probarlo desde `app/test` (el panel no tiene suite propia).
 *
 * «Escogió sucursal» NO es una etapa de la base: es una columna que se calcula
 * acá. El bot, el clasificador y «Mover de etapa» siguen con las cinco etapas
 * de siempre.
 */

export const ESCOGIO_SUCURSAL = "escogio_sucursal";
export type Columna = Etapa | typeof ESCOGIO_SUCURSAL;

/** Las seis columnas del tablero, de izquierda a derecha. */
export const COLUMNAS: Columna[] = [
  "nuevo",
  "medida_confirmada",
  "seleccionando",
  "cotizacion_enviada",
  ESCOGIO_SUCURSAL,
  "seguimiento_venta",
];

export const META_ESCOGIO_SUCURSAL = {
  nombre: "Escogió sucursal",
  corto: "Sucursal",
  descripcion: "Ya eligió a qué local va, pero todavía no dijo qué día",
};

/** El grupo de quienes están en la columna sin un local reconocible. */
export const SIN_SUCURSAL = "Sin sucursal";

export interface LocalDelTablero { nombre: string; nombreCorto: string }

const plano = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/**
 * A qué local del negocio va el cliente, con el nombre corto del panel. El dato
 * guardado es texto libre («Depot Tire Cumbayá», «cumbaya»): se empareja sin
 * tildes ni mayúsculas. Con un solo local no hay nada que elegir: es ese.
 */
export function localDelTicket(ticket: Pick<Ticket, "localCercano">, locales: readonly LocalDelTablero[]): string | null {
  if (locales.length === 1) return locales[0].nombreCorto;
  const dicho = plano(ticket.localCercano ?? "");
  if (!dicho) return null;
  for (const l of locales) {
    const nombres = [plano(l.nombre), plano(l.nombreCorto)].filter(Boolean);
    if (nombres.some((n) => n === dicho || dicho.includes(n) || n.includes(dicho))) return l.nombreCorto;
  }
  return null;
}

/**
 * La columna de una tarjeta.
 *
 * - «Seguimiento hasta venta» solo con día Y sucursal confirmados.
 * - «Escogió sucursal»: está en seguimiento sin día, o tiene la cotización y ya
 *   eligió local pero no dijo cuándo va.
 * - Lo demás, su etapa.
 */
export function columnaDe(ticket: Pick<Ticket, "etapa" | "visitDate" | "localCercano">, locales: readonly LocalDelTablero[]): Columna {
  const hayQueElegir = locales.length > 1;
  const local = localDelTicket(ticket, locales);
  if (ticket.etapa === "seguimiento_venta") {
    return ticket.visitDate && (local || !hayQueElegir) ? "seguimiento_venta" : ESCOGIO_SUCURSAL;
  }
  if (ticket.etapa === "cotizacion_enviada" && hayQueElegir && local && !ticket.visitDate) return ESCOGIO_SUCURSAL;
  return ticket.etapa;
}

/** La etapa REAL que se guarda al soltar una tarjeta en una columna. */
export function etapaAlSoltar(columna: Columna): Etapa {
  return columna === ESCOGIO_SUCURSAL ? "seguimiento_venta" : columna;
}

/** Los de «Escogió sucursal» partidos por local, en el orden de los locales del negocio. */
export function partirPorLocal<T extends Pick<Ticket, "localCercano">>(tickets: readonly T[], locales: readonly LocalDelTablero[]): Array<{ local: string; tickets: T[] }> {
  const grupos = new Map<string, T[]>(locales.map((l) => [l.nombreCorto, []]));
  const sueltos: T[] = [];
  for (const t of tickets) {
    const local = localDelTicket(t, locales);
    (local ? grupos.get(local)! : sueltos).push(t);
  }
  const partes = [...grupos].map(([local, lista]) => ({ local, tickets: lista }));
  if (sueltos.length > 0) partes.push({ local: SIN_SUCURSAL, tickets: sueltos });
  return partes;
}

/* ── Filtros ── */

export type FiltroFecha = "todo" | "hoy" | "7" | "15";
export type FiltroMonto = "todos" | "sin" | "hasta200" | "200a500" | "mas500";

export interface Filtros {
  /** Por última actividad del chat. */
  fecha: FiltroFecha;
  monto: FiltroMonto;
  /** Lo que se escriba: «205», «205/55», «2055516». */
  medida: string;
  /** "" = todas; un nombre corto de local; o `SIN_SUCURSAL`. */
  sucursal: string;
  /** Mínimo de días que el cliente lleva sin contestar. 0 = cualquiera. */
  dias: number;
}

export const SIN_FILTROS: Filtros = { fecha: "todo", monto: "todos", medida: "", sucursal: "", dias: 0 };

export const hayFiltros = (f: Filtros) =>
  f.fecha !== "todo" || f.monto !== "todos" || f.medida.trim() !== "" || f.sucursal !== "" || f.dias > 0;

const soloCifras = (s: string) => s.replace(/\D/g, "");

const diaGuayaquil = (ms: number) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "America/Guayaquil", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(ms));

export function pasaFiltros(
  ticket: Pick<Ticket, "ultimaActividad" | "cotizacion" | "medida" | "localCercano" | "diasSinRespuesta">,
  filtros: Filtros, ahora: number, locales: readonly LocalDelTablero[],
): boolean {
  if (filtros.fecha !== "todo") {
    const cuando = Date.parse(ticket.ultimaActividad);
    if (filtros.fecha === "hoy") {
      if (diaGuayaquil(cuando) !== diaGuayaquil(ahora)) return false;
    } else if (ahora - cuando > Number(filtros.fecha) * 86_400_000) return false;
  }
  if (filtros.monto !== "todos") {
    const total = ticket.cotizacion?.total;
    if (filtros.monto === "sin") { if (total != null) return false; }
    else if (total == null) return false;
    else if (filtros.monto === "hasta200" && total > 200) return false;
    else if (filtros.monto === "200a500" && (total <= 200 || total > 500)) return false;
    else if (filtros.monto === "mas500" && total <= 500) return false;
  }
  const buscada = soloCifras(filtros.medida);
  if (buscada && !soloCifras(ticket.medida ?? "").includes(buscada)) return false;
  if (filtros.sucursal) {
    const local = localDelTicket(ticket, locales) ?? SIN_SUCURSAL;
    if (local !== filtros.sucursal) return false;
  }
  if (filtros.dias > 0 && (ticket.diasSinRespuesta ?? 0) < filtros.dias) return false;
  return true;
}

/* ── Reactivación: orden y filtro de la lista ── */

export type OrdenDeReactivacion = "reciente" | "antiguo" | "monto_mayor" | "monto_menor";
/** Hace cuánto se supo del cliente por última vez. */
export type AntiguedadDeReactivacion = "todo" | "hasta30" | "30a60" | "mas60";

export function ordenarReactivacion<T extends { total: number | null; ultimaSenal: string }>(lista: readonly T[], orden: OrdenDeReactivacion): T[] {
  const copia = [...lista];
  switch (orden) {
    case "reciente": return copia.sort((a, b) => b.ultimaSenal.localeCompare(a.ultimaSenal));
    case "antiguo": return copia.sort((a, b) => a.ultimaSenal.localeCompare(b.ultimaSenal));
    // Sin valor va al final en los dos sentidos: no hay monto que comparar.
    case "monto_mayor": return copia.sort((a, b) => (b.total ?? -1) - (a.total ?? -1));
    case "monto_menor": return copia.sort((a, b) => (a.total ?? Infinity) - (b.total ?? Infinity));
  }
}

export function pasaReactivacion(
  c: { total: number | null; ultimaSenal: string }, antiguedad: AntiguedadDeReactivacion, montoMinimo: number, ahora: number,
): boolean {
  if (montoMinimo > 0 && (c.total ?? 0) < montoMinimo) return false;
  if (antiguedad === "todo") return true;
  const dias = (ahora - Date.parse(c.ultimaSenal)) / 86_400_000;
  if (antiguedad === "hasta30") return dias <= 30;
  if (antiguedad === "30a60") return dias > 30 && dias <= 60;
  return dias > 60;
}
