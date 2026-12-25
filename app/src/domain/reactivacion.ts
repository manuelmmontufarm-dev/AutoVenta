/**
 * REACTIVACIÓN Y LO QUE EL TABLERO DICE DE CADA TICKET (checklist v3, R-06…R-11).
 *
 * Reglas puras: sin base ni reloj propio, para poder probar quién entra, quién
 * no y cuánto suma. Las consultas viven en `services/reactivacion.ts` y en
 * `services/hubData.ts`.
 *
 * Reactivación = clientes de MESES ANTERIORES que llegaron lejos (cotización,
 * local elegido o día confirmado) y no compraron. El tablero del mes en curso
 * ya no los muestra: su último mensaje es de otro mes.
 */

/** Más atrás que esto un cierre sin venta ya no se ofrece para recuperar. */
export const DIAS_CERRADO_RECUPERABLE = 90;

/** Así empiezan las notas de los cierres hechos desde la pestaña: ya tienen respuesta, no vuelven a la lista. */
export const NOTA_REACTIVACION = "Reactivación:";

/** Los cuatro finales de la pestaña y cómo se guardan con la ruta de cerrar ticket de siempre. */
export const FINALES_DE_REACTIVACION = {
  compro: { etiqueta: "Compró", cierre: "ganado", nota: `${NOTA_REACTIVACION} compró` },
  otro_lado: { etiqueta: "Compró en otro lado", cierre: "perdido", nota: `${NOTA_REACTIVACION} compró en otro lado` },
  no_interesa: { etiqueta: "No le interesa", cierre: "perdido", nota: `${NOTA_REACTIVACION} no le interesa` },
  numero_equivocado: { etiqueta: "Número equivocado", cierre: "perdido", nota: `${NOTA_REACTIVACION} número equivocado` },
} as const;

export type FinalDeReactivacion = keyof typeof FINALES_DE_REACTIVACION;

/** Hasta dónde llegó el cliente antes de callarse: lo más avanzado gana. */
export type AvanceDeReactivacion = "fecha" | "local" | "cotizacion";

export interface FilaDeReactivacion {
  ticketId: number;
  nombre: string | null;
  telefono: string;
  medida: string | null;
  /** Total de la cotización vigente del ciclo; null si nunca se cotizó. */
  total: number | null;
  cotizadoEn: Date | null;
  /** Local que el cliente ELIGIÓ (no una recomendación). Con un solo local, ese. */
  local: string | null;
  /** True si lo eligió él; con un solo local no hay nada que elegir y no cuenta como avance. */
  eligioLocal: boolean;
  visita: Date | null;
  abierto: boolean;
  etapa: string;
  cerradoEn: Date | null;
  motivoCierre: string | null;
  creadoEn: Date;
  ultimoCliente: Date | null;
  /** Salientes del ciclo que no son del bot ni notas: lo que escribió una persona. */
  intentos: number;
  ultimoAsesor: Date | null;
  /** Última vez que salió `retomar_venta_v1` en este ciclo. */
  ultimaPlantilla: Date | null;
  bajaEn: Date | null;
  /** Tiene factura en el cruce (del día de la cotización en adelante) o una venta registrada. */
  compro: boolean;
}

/** Lo último que se supo del cliente: su último mensaje, o cuándo se creó el chat. */
const ultimaSenal = (f: Pick<FilaDeReactivacion, "ultimoCliente" | "creadoEn">) => f.ultimoCliente ?? f.creadoEn;

export function avanceDe(f: Pick<FilaDeReactivacion, "visita" | "eligioLocal" | "total">): AvanceDeReactivacion | null {
  if (f.visita) return "fecha";
  if (f.eligioLocal) return "local";
  if (f.total != null) return "cotizacion";
  return null;
}

/**
 * ¿Este cliente va en la pestaña Reactivación?
 * `inicioDelMes` es la medianoche del día 1 del mes en curso en Guayaquil.
 */
export function entraEnReactivacion(f: FilaDeReactivacion, inicioDelMes: Date, ahora: Date): boolean {
  if (f.compro || f.bajaEn) return false;
  if (avanceDe(f) === null) return false;
  // Del mes en curso es trabajo vivo: está en el tablero.
  if (ultimaSenal(f).getTime() >= inicioDelMes.getTime()) return false;
  if (f.abierto) return true;
  if (f.etapa !== "perdido" || !f.cerradoEn) return false;
  if ((f.motivoCierre ?? "").startsWith(NOTA_REACTIVACION)) return false;
  return ahora.getTime() - f.cerradoEn.getTime() <= DIAS_CERRADO_RECUPERABLE * 86_400_000;
}

export interface ClienteDeReactivacion {
  ticketId: number;
  nombre: string | null;
  telefono: string;
  medida: string | null;
  total: number | null;
  cotizadoEn: string | null;
  local: string | null;
  visita: string | null;
  avance: AvanceDeReactivacion;
  abierto: boolean;
  /** La fecha por la que se ordena y se filtra: cuándo se supo de él por última vez. */
  ultimaSenal: string;
  intentos: number;
  ultimaPlantilla: string | null;
}

export interface VentaRecuperada {
  ticketId: number;
  nombre: string | null;
  telefono: string;
  total: number;
  dia: string;
}

export interface Reactivacion {
  /** "YYYY-MM" del mes en curso. */
  mes: string;
  porRecuperar: { monto: number; clientes: number; sinValor: number };
  recuperado: { monto: number; ventas: number; detalle: VentaRecuperada[] };
  clientes: ClienteDeReactivacion[];
  /** False mientras no bajó ninguna tanda de facturas: «Recuperado» todavía no se puede medir. */
  facturasAlDia: boolean;
}

const redondear = (n: number) => Math.round(n * 100) / 100;

/** La lista de la pestaña, del más reciente al más viejo, y lo que suma. */
export function armarLista(filas: FilaDeReactivacion[], inicioDelMes: Date, ahora: Date) {
  const clientes: ClienteDeReactivacion[] = filas
    .filter((f) => entraEnReactivacion(f, inicioDelMes, ahora))
    .map((f) => ({
      ticketId: f.ticketId,
      nombre: f.nombre,
      telefono: f.telefono,
      medida: f.medida,
      total: f.total,
      cotizadoEn: f.cotizadoEn?.toISOString() ?? null,
      local: f.local,
      visita: f.visita?.toISOString() ?? null,
      avance: avanceDe(f)!,
      abierto: f.abierto,
      ultimaSenal: ultimaSenal(f).toISOString(),
      intentos: f.intentos,
      ultimaPlantilla: f.ultimaPlantilla?.toISOString() ?? null,
    }))
    .sort((a, b) => b.ultimaSenal.localeCompare(a.ultimaSenal));
  return {
    clientes,
    porRecuperar: {
      monto: redondear(clientes.reduce((suma, c) => suma + (c.total ?? 0), 0)),
      clientes: clientes.length,
      sinValor: clientes.filter((c) => c.total == null).length,
    },
  };
}

/** Lo que hace falta saber de un ticket con factura este mes para decir si «pasó por Reactivación». */
export interface CandidatoARecuperado {
  ticketId: number;
  creadoEn: Date;
  /** La primera cotización del chat (de cualquier ciclo). */
  primeraCotizacion: Date | null;
  /** Tiene local elegido o día dicho. */
  localOFecha: boolean;
  /** Primer mensaje del cliente en el mes en curso. */
  primerClienteDelMes: Date | null;
  /** Primer mensaje de una persona del negocio (asesor o plantilla) en el mes en curso. */
  primerAsesorDelMes: Date | null;
}

/**
 * ¿La venta se recuperó por Reactivación?
 *
 * Sí cuando el cliente venía de un mes anterior (ya tenía cotización, local o
 * día antes del día 1), este mes una PERSONA le escribió primero —un mensaje o
 * la plantilla— y la factura es de ese día o después. Si el cliente volvió
 * solo, es una venta del tablero, no una recuperada.
 */
export function fueRecuperada(c: CandidatoARecuperado, diaFactura: string, inicioDelMes: Date, diaDe: (d: Date) => string): boolean {
  if (c.creadoEn.getTime() >= inicioDelMes.getTime()) return false;
  const veniaLejos = (c.primeraCotizacion != null && c.primeraCotizacion.getTime() < inicioDelMes.getTime()) || c.localOFecha;
  if (!veniaLejos) return false;
  if (!c.primerAsesorDelMes) return false;
  if (c.primerClienteDelMes && c.primerClienteDelMes.getTime() < c.primerAsesorDelMes.getTime()) return false;
  return diaDe(c.primerAsesorDelMes) <= diaFactura;
}

/* ── Lo que el tablero dice de cada ticket ─────────────────────────────── */

/**
 * Días enteros que el cliente lleva sin contestar. 0 si lo último del chat es
 * suyo (nadie le debe una respuesta a él); null si nunca escribió.
 */
export function diasSinRespuesta(
  f: { ultimoCliente: Date | null; ultimoSaliente: Date | null }, ahora: Date,
): number | null {
  if (!f.ultimoCliente) return null;
  if (!f.ultimoSaliente || f.ultimoSaliente.getTime() <= f.ultimoCliente.getTime()) return 0;
  return Math.max(0, Math.floor((ahora.getTime() - f.ultimoCliente.getTime()) / 86_400_000));
}

/**
 * ¿El cliente está esperando a una persona? Abierto y, o bien pidió un asesor
 * y nadie le escribió después, o bien el chat lo lleva una persona y lo último
 * es del cliente. No lee textos: usa la alerta y los turnos que ya se guardan.
 */
export function necesitaAsesor(f: {
  abierto: boolean;
  /** Cuándo se abrió la alerta `human_requested` de este ciclo que sigue sin resolver. */
  pidioAsesorEn: Date | null;
  /** True si contesta una persona (la misma regla que `atiende` en el panel). */
  atiendeUnaPersona: boolean;
  ultimoCliente: Date | null;
  /** Último saliente del ciclo escrito por una persona. */
  ultimoAsesor: Date | null;
}): boolean {
  if (!f.abierto) return false;
  const despuesDelAsesor = (d: Date | null) => d != null && (!f.ultimoAsesor || d.getTime() > f.ultimoAsesor.getTime());
  if (despuesDelAsesor(f.pidioAsesorEn)) return true;
  return f.atiendeUnaPersona && despuesDelAsesor(f.ultimoCliente);
}
