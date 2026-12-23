/**
 * ¿La medida de trabajo la dio el CLIENTE, o la dedujo el bot?
 *
 * `tire_size` se escribe por tres puertas: lo que el cliente escribió (o lo
 * que se leyó de su foto, que entra como texto), un link que resumió una
 * medida, y `buscar_llanta` cuando el modelo busca una medida. Esa tercera
 * puerta es la que no distingue «el cliente dijo 225/70R16» de «el bot dedujo
 * 225/70R16 de un Suzuki SZ 2016» — y sobre esa deducción se firmó una
 * cotización (producción, 1-sep-2026, conv 13862).
 *
 * La regla es determinística y no necesita columna nueva: la medida está
 * confirmada si aparece, tal cual, en algún mensaje del cliente. Sirve para lo
 * escrito, para la foto («[El cliente mandó una foto. Se lee: 225/70R16…]») y
 * para el cliente que vuelve y cuya medida quedó en una visita anterior.
 */
import { anchoYAro } from "./anchoYAro.js";
import { medidasEnTexto, medidasPermitidas } from "./medidaPedida.js";
import { ARO_SUELTO, extractFlotationSizes, extractTireSizes, flotacionIncompleta, leerAro, medidaIncompleta } from "./tireSize.js";

// Puntos, comas y asteriscos también se pelan: «205 x55. X16» (Competimotor
// 3810, 9-dic) es 205/55R16 escrita a mano.
// El medio de un aro de camión se conserva: sin él, «215/75R17.5» pelado contiene
// a «215/75R17» y la medida cortada pasaba por confirmada (Competimotor 4843).
const pelar = (texto: string) => texto.toLowerCase()
  .replace(/(1[79]|2[24])[.,]5(?!\d)/g, "½$1")
  .replace(/[\s\-/x×r.,*]/g, "");

export function medidaConfirmadaPorCliente(
  tireSize: string | null | undefined,
  textosDelCliente: readonly (string | null | undefined)[],
): boolean {
  if (!tireSize) return false;
  const objetivo = new Set(medidasEnTexto(tireSize));
  const crudo = pelar(tireSize);
  for (const texto of textosDelCliente) {
    if (!texto) continue;
    if (objetivo.size && medidasEnTexto(texto).some((m) => objetivo.has(m))) return true;
    // Formatos que el extractor no lee (205R16C, medidas con errores de
    // tipeo): se compara pelado, sin espacios ni separadores.
    if (crudo.length >= 6 && pelar(texto).includes(crudo)) return true;
  }
  return false;
}

/**
 * CONTRA QUÉ MEDIDA SE SELLA LA TARJETA — o null si no hay contra qué.
 *
 * No es lo mismo que `medidasPermitidas`. Aquélla contesta «¿se le puede
 * cotizar esto sin sorprenderlo?» y por eso incluye la medida de trabajo, que
 * es como queda registrado que el cliente aceptó una equivalencia. El sello de
 * la pieza contesta otra cosa: «¿ESTA es la medida que él pidió?», y ahí la
 * medida de trabajo no sirve, porque `tire_size` también se llena con lo que
 * el bot DEDUJO de su vehículo o de su aro.
 *
 * Conv 18821, 10-sep-2026: el cliente pidió 32x10.50R15 en M/T, la ficha quedó
 * con 215/75R15 deducida, y la lámina salió marcando esa medida como «MEDIDA
 * EXACTA». Sobre esa lámina se firmó la cotización de $726.83 y el cliente
 * tuvo que contestar «Pero en la medida que le envié». Conv 18504: una Toyota
 * Hilux con 205/55R16 deducida, la misma marca verde.
 *
 * Cuando no se sabe, se devuelve null y la tarjeta no se marca: el poster ya
 * sabe quedarse callado (`medidaExacta: null`). Callar es la única respuesta
 * honesta mientras el cliente no haya dicho su medida.
 */
export function medidaParaElSello(
  textosDelCliente: readonly (string | null | undefined)[],
  tireSize?: string | null,
): string | null {
  const textos = textosDelCliente.filter((t): t is string => Boolean(t));
  const escritas = medidasPermitidas(textos);
  if (escritas.length) return escritas[0];
  // Formatos que el extractor no parsea pero el cliente sí escribió
  // («205R16C»): el comparador pelado de abajo sí los ve.
  if (tireSize && medidaConfirmadaPorCliente(tireSize, textos)) return tireSize;
  return null;
}

/**
 * EL ARO QUE EL CLIENTE ESCRIBIÓ (conv 3, 7-sep-2026). «Necesito rin 14» no
 * es una medida, pero sí es SU dato: las opciones que se le muestran son de
 * ese aro y cada una lleva su medida en la lámina. Si elige una, se cotiza
 * con la medida de esa opción — la regla del 1-sep (conv 13862) era para la
 * medida deducida por el VEHÍCULO, que el cliente nunca vio ni eligió.
 * Devuelve el último aro que escribió, o null.
 */
export function aroDadoPorElCliente(textosDelCliente: readonly (string | null | undefined)[]): number | null {
  let aro: number | null = null;
  for (const texto of textosDelCliente) {
    const leido = aroEnTexto(texto);
    if (leido !== null) aro = leido;
  }
  return aro;
}

const ARO_CON_PALABRA = new RegExp(
  String.raw`\b(?:rin(?:es)?|ron|rim(?:s)?|ring|aro(?:s)?|arillo(?:s)?|llanta(?:s)?\s+de)\s*[.,:]?\s*(?:de\s+|del\s+|numero\s+|n[°º]?\s*)?(${ARO_SUELTO})\b`,
);
const ARO_CON_R = new RegExp(String.raw`\br\s?(${ARO_SUELTO})\b`);
const ARO_EN_PULGADAS = new RegExp(String.raw`(?<![\d.,])(${ARO_SUELTO})\s*(?:pulgadas|pulg\.?|")`);
const ARO_SOLO = new RegExp(String.raw`^(?:el\s+|aro\s+|rin\s+)?(${ARO_SUELTO})\s*$`);

const normalizarAro = (t: string | null | undefined) =>
  (t ?? "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");

/**
 * EL ARO COMO LO ESCRIBE LA GENTE (conv 3, 8-sep-2026): «Una llanta ron 15»
 * no era aro para el código —solo leía rin/aro/ring— y el turno terminó
 * pidiendo la medida completa con la guía, mientras la propia guía decía
 * «usted ya nos dijo aro 15». Entran los errores de tipeo y las formas
 * cortas: ron, rim, ring, arillo, «aro de 15», «r15», «R 15», «15 pulgadas».
 * Una medida completa en el texto gana: eso no es «solo aro».
 *
 * Y «completa» incluye las de PULGADAS y las que están a medias, que es por
 * donde se coló el error más caro de la semana del 8 al 11-sep. El texto
 * «32x10.50 Rin 15» traía una medida entera, pero el descarte de arriba solo
 * miraba la forma métrica: para este detector era «el cliente dio el aro 15»,
 * y con eso arrancó la ruta que muestra opciones del aro y después las cotiza
 * (conv 18821, KENDA KR29 215/75R15 por $726.83). Lo mismo con «MT 30.5 r15»
 * (conv 18677) y con «65 R 17» (conv 17668), donde lo que había era media
 * medida y lo que hacía falta era preguntar la otra mitad.
 *
 * Quién decide qué es una medida es `tireSize.ts`, con sus rangos y sus
 * múltiplos de 5. Aquí solo se le pregunta.
 */
export function aroEnTexto(texto: string | null | undefined): number | null {
  const n = normalizarAro(texto);
  if (/\b\d{3}\s*[\/x-]\s*\d{2}(?!\d)/.test(n)) return null;
  if (extractFlotationSizes(n).length || flotacionIncompleta(n) || medidaIncompleta(n)) return null;
  const m =
    // «Rin. 16» (chat 29900): el punto o la coma tras la palabra no cambian nada.
    n.match(ARO_CON_PALABRA)
    ?? n.match(ARO_CON_R)
    ?? n.match(ARO_EN_PULGADAS);
  return m ? leerAro(m[1]) : null;
}

/**
 * El número seco como respuesta a «¿qué aro?» / «¿qué rin?»: «15» no es
 * cantidad ni menú si lo último que dijimos preguntaba el aro o la medida.
 */
export function aroRespondido(texto: string | null | undefined, ultimoMensajeNuestro: string | null | undefined): number | null {
  const directo = aroEnTexto(texto);
  if (directo !== null) return directo;
  const n = normalizarAro(texto).trim();
  const m = n.match(ARO_SOLO);
  if (!m) return null;
  const bot = normalizarAro(ultimoMensajeNuestro);
  const pregunto = /\?/.test(bot) && /\b(?:aro|rin|medida)\b/.test(bot) && !/prioriza|costo|premium|cuantas|cantidad/.test(bot);
  return pregunto ? leerAro(m[1]) : null;
}

/**
 * EL MODELO MANDÓ EL ARO SIN SU MEDIO: buscar 215/75R17 cuando el cliente (o la
 * ficha) dice 215/75R17.5. Devuelve el aro completo; si no hay de qué leerlo, el
 * mismo que llegó. Competimotor 4843, 17-dic-2026.
 */
export function aroConSuMedio(
  medida: { width: number; aspect: number | null; rim: number },
  textos: readonly (string | null | undefined)[],
): number {
  const { width, aspect, rim } = medida;
  const leidas = textos.flatMap((t) => (t ? extractTireSizes(t) : []));
  const misma = (aro: number) => leidas.some((s) => s.width === width && s.aspect === aspect && s.rim === aro);
  return !misma(rim) && misma(rim + 0.5) ? rim + 0.5 : rim;
}

/**
 * ¿LA MEDIDA QUE SE QUIERE BUSCAR LA INVENTÓ EL MODELO?
 *
 * 12-sep-2026 (conv 3, 17:32): el cliente dijo «rin 14» y después «Que opciones
 * tiene y precio del juego». El modelo buscó 185/60R14 —una de las muchas del
 * aro 14— y la lámina salió «Opciones disponibles en 185/60R14», una medida
 * que el cliente nunca dio.
 *
 * Es inventada cuando el cliente dio solo el aro, no escribió ninguna medida
 * completa, la ficha no la tiene y no salió de su vehículo en este turno.
 * Devuelve el aro que sí dio, para reencaminar la búsqueda, o null.
 */
export function medidaNoDada(input: {
  medida: string;
  textos: readonly (string | null | undefined)[];
  medidaDeLaFicha: string | null | undefined;
  huboFitment: boolean;
}): number | null {
  if (input.huboFitment) return null;
  const buscada = new Set(medidasEnTexto(input.medida));
  if (input.medidaDeLaFicha && medidasEnTexto(input.medidaDeLaFicha).some((m) => buscada.has(m))) return null;
  if (medidaConfirmadaPorCliente(input.medida, input.textos)) return null;
  const textos = input.textos.filter((t): t is string => Boolean(t));
  if (textos.some((t) => extractTireSizes(t).length > 0 || extractFlotationSizes(t).length > 0)) return null;
  // «rin 15 235» (el aro primero, demo del 4-nov): `extractTireSizes` no lo
  // lee, pero el cliente SÍ dio ancho y aro — una 235/xxR15 no es inventada.
  const buscadaParseada = [...buscada].map((m) => extractTireSizes(m)[0]).find(Boolean);
  if (
    buscadaParseada &&
    textos.some((t) => {
      const dado = anchoYAro(t);
      return dado !== null && dado.ancho === buscadaParseada.width && dado.aro === buscadaParseada.rim;
    })
  ) {
    return null;
  }
  return aroDadoPorElCliente(textos);
}

/**
 * Las medidas que siguen siendo «su medida» cuando el cliente cambió de aro.
 *
 * 12-sep (conv 3, 17:39): tras «32x10.50 Rin 15» y «33 * 12.5 rin 15» el cliente
 * escribió «me equivoqué: para un nissan Qashqai 2020 rin 17», y la lámina del
 * aro 17 le dijo «en 33X12.5R15 / 32X10.5R15 no me queda disponibilidad
 * exacta». Con un aro vigente, las medidas de otro aro quedan atrás.
 */
export function medidasDelAro(medidas: readonly string[], aro: number | null | undefined): string[] {
  if (!aro) return [...medidas];
  return medidas.filter((m) => (extractTireSizes(m)[0]?.rim ?? extractFlotationSizes(m)[0]?.rim ?? null) === aro);
}
