/**
 * LABORATORIO · las cuentas (24-dic-2026). Funciones puras, sin base ni red.
 *
 * Acá se decide si una prueba ganó, perdió o todavía no se sabe. Va en código y
 * no en el prompt de quien analiza para que dos corridas con los mismos datos
 * den el mismo veredicto. La guía está en docs/laboratorio/README.md.
 */

/** z de 95 % a dos colas y de 80 % de potencia: lo de siempre en un A/B. */
const Z95 = 1.96;
const Z80 = 0.8416;
/** Con menos días que esto los límites ±3σ no dicen nada (regla de CLAUDE.md). */
export const PUNTOS_MINIMOS_FASE_I = 20;
/** Con menos chats por brazo ni el freno opina: la aproximación normal no vale. */
export const MINIMO_PARA_FRENAR = 40;

export interface Conteo { n: number; exitos: number }
/** `no_inferior`: el nuevo conviene por otra razón (cuesta menos) y basta con que no venda menos. */
export type TipoDePrueba = "superior" | "no_inferior";
export type Veredicto = "faltan_datos" | "gana_nuevo" | "gana_control" | "no_concluyente";

const tasa = (c: Conteo) => (c.n ? c.exitos / c.n : 0);

/** Nuevo − control, con su intervalo de 95 % y la z de la diferencia. */
export function comparar(nuevo: Conteo, control: Conteo) {
  if (!nuevo.n || !control.n) return { diferencia: 0, desde: -1, hasta: 1, z: 0 };
  const a = tasa(nuevo), b = tasa(control), d = a - b;
  const ee = Math.sqrt((a * (1 - a)) / nuevo.n + (b * (1 - b)) / control.n);
  const junta = (nuevo.exitos + control.exitos) / (nuevo.n + control.n);
  const eeJunta = Math.sqrt(junta * (1 - junta) * (1 / nuevo.n + 1 / control.n));
  return { diferencia: d, desde: d - Z95 * ee, hasta: d + Z95 * ee, z: eeJunta ? d / eeJunta : 0 };
}

/** Chats por brazo para notar una diferencia de `efecto` partiendo de `base` (95 % / 80 %). */
export function chatsPorBrazo(base: number, efecto: number): number {
  const p2 = Math.min(1, Math.max(0, base + efecto));
  return Math.ceil(((Z95 + Z80) ** 2 * (base * (1 - base) + p2 * (1 - p2))) / efecto ** 2);
}

/**
 * El veredicto solo se da al llegar a los chats PLANEADOS en los dos brazos.
 * Mirar todos los días y parar cuando «ya se ve bien» encuentra ganadores que no existen.
 */
export function veredicto(
  prueba: { tipo: TipoDePrueba; margen: number; chatsPorBrazo: number }, nuevo: Conteo, control: Conteo,
): Veredicto {
  if (Math.min(nuevo.n, control.n) < prueba.chatsPorBrazo) return "faltan_datos";
  const { desde, hasta } = comparar(nuevo, control);
  if (desde > (prueba.tipo === "no_inferior" ? -prueba.margen : 0)) return "gana_nuevo";
  if (hasta < 0) return "gana_control";
  return "no_concluyente";
}

/** El freno sí se mira todos los días: por eso pide 3σ y no 2. Solo corta por daño. */
export function hayQueFrenar(nuevo: Conteo, control: Conteo): boolean {
  return Math.min(nuevo.n, control.n) >= MINIMO_PARA_FRENAR && comparar(nuevo, control).z <= -3;
}

export interface Punto { dia: string; n: number; exitos: number }
export interface GraficoP {
  centro: number | null;
  /** Días que faltan para tener fase I. Con más de 0 no hay límites ni señales. */
  faltanDias: number;
  puntos: Array<Punto & { fase: "I" | "II"; tasa: number; inferior: number | null; superior: number | null; fuera: boolean }>;
  senales: string[];
}

/** Gráfico p: los primeros 20 días válidos fijan centro y límites; el resto se juzga contra ellos. */
export function graficoP(puntos: Punto[]): GraficoP {
  const base = puntos.slice(0, PUNTOS_MINIMOS_FASE_I);
  const faltanDias = PUNTOS_MINIMOS_FASE_I - base.length;
  const n = base.reduce((a, p) => a + p.n, 0);
  const centro = faltanDias === 0 && n ? base.reduce((a, p) => a + p.exitos, 0) / n : null;
  const senales: string[] = [];
  let racha = 0, lado = 0;
  const salida = puntos.map((p, i) => {
    const t = tasa(p), fase = i < PUNTOS_MINIMOS_FASE_I ? ("I" as const) : ("II" as const);
    if (centro === null) return { ...p, fase, tasa: t, inferior: null, superior: null, fuera: false };
    const s = 3 * Math.sqrt((centro * (1 - centro)) / Math.max(1, p.n));
    const inferior = Math.max(0, centro - s), superior = Math.min(1, centro + s);
    const fuera = fase === "II" && (t < inferior || t > superior);
    if (fuera) senales.push(`${p.dia}: fuera de límites (${t > superior ? "arriba" : "abajo"})`);
    if (fase === "II") {
      const l = Math.sign(t - centro);
      racha = l !== 0 && l === lado ? racha + 1 : l === 0 ? 0 : 1;
      lado = l;
      if (racha === 8) senales.push(`${p.dia}: 8 días seguidos ${l > 0 ? "arriba" : "abajo"} de la línea`);
    }
    return { ...p, fase, tasa: t, inferior, superior, fuera };
  });
  return { centro, faltanDias, puntos: salida, senales };
}

/**
 * Le quita a un mensaje lo que identifica al cliente antes de que salga del
 * servidor: nombre conocido, teléfonos, cédulas, correos, enlaces y coordenadas.
 * Las medidas (205/55R16) y los precios quedan: sin ellos no se entiende el chat.
 */
export function sinDatosPersonales(texto: string, nombre?: string | null): string {
  let t = texto
    .replace(/https?:\/\/\S+/gi, "[enlace]")
    .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, "[correo]")
    .replace(/-?\d{1,3}\.\d{4,}/g, "[coordenada]")
    .replace(/\+?\d(?:[ .()-]?\d){8,}/g, "[número]");
  for (const parte of (nombre ?? "").split(/[^\p{L}]+/u).filter((x) => x.length >= 3)) {
    t = t.replace(new RegExp(`(?<!\\p{L})${parte}(?!\\p{L})`, "giu"), "[cliente]");
  }
  return t;
}
