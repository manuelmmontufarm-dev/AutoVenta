/**
 * LA MEDIDA DE UNA PREGUNTA ANTERIOR NO ES LA DEL CARRO QUE NOMBRA DESPUÉS.
 *
 * Pruebas del 23-dic-2026 (Depot, simulador), 3 de 3:
 *
 *   «cuantas lonas tiene una 265/70R16 para camioneta y en que se diferencia…»
 *   «tengo un hyundai tucson 2021 y no se que medida usa…»
 *   → «Yo iría por la FALKEN WILDPEAK A/T TRAIL…» y cotización de cuatro
 *     265/70R16 por $905.10, una llanta de camioneta para una Tucson.
 *
 * Todo lo que mira «qué medida escribió el cliente» (la ficha, el candado de la
 * cotización, `fitment_vehiculo`, el Guardián) la encontraba en el primer mensaje
 * y le creía. Pero en el segundo el cliente dijo, con sus palabras, que no sabe
 * la medida de SU carro: desde ahí las de antes dejan de ser suyas.
 *
 * Se decide leyendo SOLO al cliente, y se resuelve tapando la medida en los
 * mensajes viejos (`sinMedidasAjenas`), no borrándolos: el uso, la cantidad y la
 * marca que haya dicho antes siguen valiendo. La pregunta de curiosidad («qué tal
 * es una 31x10.5R15 para lodo?») sí sale entera: su «lodo» era de esa llanta, y al
 * Aveo le contestábamos «de M/T no me queda». Puro: sin base ni catálogo.
 */
import { enmascararMedidas, extractFlotationSizes, extractTireSizes } from "./tireSize.js";
import { mencionaVehiculo } from "./vehiculoEnTexto.js";

const normal = (t: string | null | undefined): string =>
  (t ?? "").toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").replace(/\s+/g, " ").trim();

const traeMedida = (t: string | null | undefined): boolean =>
  Boolean(t) && (extractTireSizes(t!).length > 0 || extractFlotationSizes(t!).length > 0);

const NO_SABE = String.raw`(?:no\s+(?:me\s+)?(?:se|conozco|recuerdo|acuerdo|tengo\s+idea|tengo\s+claro)|ni\s+idea|desconozco|nose)`;
/** «no sé qué medida usa / lleva»: habla del carro, aunque no lo nombre en ese mensaje. */
const NO_SABE_LA_DEL_CARRO = new RegExp(
  String.raw`\b${NO_SABE}\b(?:\s+(?:de|la|cual|es|bien|exactamente|exacto|muy)){0,4}\s+(?:que|cual|la|el)?\s*(?:es\s+la\s+)?(?:medida|numero|llanta|numeracion|tamano)s?\s+(?:de\s+llantas?\s+|es\s+la\s+que\s+|exacta\s+)?(?:que\s+)?(?:usa|usan|lleva|llevan|calza|necesita|le\s+(?:va|queda|entra|pongo)|le\s+corresponde|utiliza|trae)\b`,
);
/** «no sé la medida», «no tengo idea de la medida»: solo con el carro al lado. */
const NO_SABE_LA_MEDIDA = new RegExp(
  String.raw`\b${NO_SABE}\b(?:\s+(?:de|cual|que|es|bien|exactamente|muy)){0,4}\s*(?:la\s+|su\s+)?(?:medida|numeracion|tamano)\b`,
);
/** «no sé si esa medida le queda», «no sé dónde ver la medida»: no niegan la que ya dio. */
const NO_ES_NEGARLA = /\bno\s+se\s+(?:si|donde|como|en\s+que\s+parte)\b/;

/** ¿El cliente dice que no sabe la medida de su carro? (y no la escribe en el mismo mensaje) */
export function noSabeLaMedidaDeSuCarro(texto: string | null | undefined, vecino?: string | null): boolean {
  if (!texto || traeMedida(texto)) return false;
  const n = normal(texto);
  if (NO_ES_NEGARLA.test(n)) return false;
  if (NO_SABE_LA_DEL_CARRO.test(n)) return true;
  if (!NO_SABE_LA_MEDIDA.test(n) && !/\b(?:que|cual)\s+(?:es\s+la\s+)?medida\s+(?:de\s+llantas?\s+)?(?:usa|lleva|le\s+va|necesita)\b/.test(n)) return false;
  return mencionaVehiculo(texto) || (Boolean(vecino) && !traeMedida(vecino) && mencionaVehiculo(vecino!));
}

const PREGUNTA_GENERAL =
  /\bcuantas?\s+lonas\b|\bque\s+tal\s+(?:es|son|sale|salen|le\s+va)\b|\bque\s+(?:significa|quiere\s+decir)\b|\bdiferencia\w*\b|\bpara\s+que\s+(?:sirve|es|son)\b|\bes\s+buena\b|\bque\s+presion\b/;
const LA_QUIERE =
  /\b(?:necesito|nesesito|quiero|quisiera|busco|deme|dame|cotiz\w*|proforma|precio\w*|cuanto\s+(?:cuesta|vale|sale|esta)|a\s+como|mi\s+(?:carro|auto|camioneta|llanta|medida|vehiculo)|la\s+medida\s+es|uso|usa|tengo|tngo|ando|me\s+conviene|me\s+recomienda|disponible|stock|hay)\b/;

/** «¿cuántas lonas tiene una 265/70R16…?»: curiosidad sobre una medida, no su pedido. */
export function esPreguntaGeneralDeMedida(texto: string | null | undefined): boolean {
  if (!traeMedida(texto)) return false;
  const n = normal(texto);
  return PREGUNTA_GENERAL.test(n) && !LA_QUIERE.test(n);
}

interface ConTexto { content?: string | null; direction?: string | null }

/**
 * Desde qué posición (lista del más nuevo al más viejo) las medidas escritas ya
 * no son del cliente; -1 si todas lo son. Los salientes no cuentan.
 */
export function desdeDondeEsAjena(nuevoAViejo: readonly ConTexto[]): number {
  for (let i = 0; i < nuevoAViejo.length; i++) {
    const m = nuevoAViejo[i];
    if (m.direction === "outbound" || !m.content) continue;
    const anteriores = nuevoAViejo.slice(i + 1).filter((x) => x.direction !== "outbound");
    if (!anteriores.some((x) => traeMedida(x.content))) return -1;
    const vecinos = [nuevoAViejo[i - 1], nuevoAViejo[i + 1]].filter((x) => x && x.direction !== "outbound").map((x) => x!.content);
    if (vecinos.length ? vecinos.some((v) => noSabeLaMedidaDeSuCarro(m.content, v)) : noSabeLaMedidaDeSuCarro(m.content)) return i + 1;
    // Nombra su carro sin medida, y todas las de antes eran de preguntas generales.
    if (!traeMedida(m.content) && mencionaVehiculo(m.content)
      && anteriores.filter((x) => traeMedida(x.content)).every((x) => esPreguntaGeneralDeMedida(x.content))) return i + 1;
  }
  return -1;
}

/**
 * Los mismos mensajes, con las medidas que ya no son del cliente tapadas en el
 * texto y vacías en el hecho `medida_escrita`. Si no hay ninguna ajena devuelve
 * la lista tal cual (los mismos objetos).
 */
export function sinMedidasAjenas<T>(nuevoAViejo: readonly T[]): T[] {
  const desde = desdeDondeEsAjena(nuevoAViejo as readonly ConTexto[]);
  if (desde < 0) return [...nuevoAViejo];
  return nuevoAViejo.map((m, i) => {
    const fila = m as ConTexto & { metadata?: unknown };
    if (i < desde || fila.direction === "outbound" || !traeMedida(fila.content)) return m;
    return {
      ...m,
      content: esPreguntaGeneralDeMedida(fila.content) ? "" : enmascararMedidas(fila.content!),
      ...(fila.metadata && typeof fila.metadata === "object" ? { metadata: { ...fila.metadata, medida_escrita: [] } } : {}),
    };
  });
}

/** Las medidas que dejaron de ser suyas, para decírselo al vendedor y al Guardián. */
export function medidasAjenas(nuevoAViejo: readonly ConTexto[], leer: (t: string) => string[]): string[] {
  const desde = desdeDondeEsAjena(nuevoAViejo);
  if (desde < 0) return [];
  const medidas = (lista: readonly ConTexto[]): string[] =>
    lista.filter((m) => m.direction !== "outbound" && m.content).flatMap((m) => leer(m.content!));
  // La que vuelve a escribir después ya es suya otra vez.
  const suyas = new Set(medidas(nuevoAViejo.slice(0, desde)));
  return [...new Set(medidas(nuevoAViejo.slice(desde)))].filter((m) => !suyas.has(m));
}

/** El hecho, igual para el vendedor y para el Guardián. */
export const hechoDeMedidaAjena = (ajenas: readonly string[]): string =>
  `LA ${ajenas.join(" / ")} NO ES LA MEDIDA DE SU CARRO: el cliente la nombró en una pregunta anterior y después dijo que no sabe qué medida usa su vehículo. `
  + "No se recomienda, no se muestra ni se cotiza para ese carro. Lo que toca son las medidas que usa su vehículo, y pedirle que confirme la suya.";
