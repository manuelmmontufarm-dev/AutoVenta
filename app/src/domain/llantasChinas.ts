/**
 * «UNAS XINAS A MITAD» SON CHINAS NUEVAS, NO USADAS.
 *
 * Pruebas del 23-dic-2026: «xq cuesta tanto si en facebook me venden unas xinas a
 * mitad» → «Las de Facebook son usadas, y no se sabe su historial…». El cliente
 * nunca dijo usadas: el bot no leyó la palabra y se la inventó, y con eso le
 * discutía otra cosa. La defensa del precio se conserva; la invención no.
 */
const normal = (t: string | null | undefined): string =>
  (t ?? "").toLowerCase().normalize("NFD").replace(/\p{M}/gu, "");

/** «xinas», «shinas», «chinitas»: como se escribe. */
export const enChino = (texto: string): string => texto.replace(/\b(?:x|sh)in(a|as|o|os|itas?|itos?)\b/gi, "chin$1");

export const nombraChinas = (texto: string | null | undefined): boolean =>
  /\bchin(?:a|as|o|os|itas?|itos?)\b/.test(enChino(normal(texto)));

const USADAS = /\b(?:usad[ao]s?|segunda\s+mano|segundo\s+uso|medio\s+uso|semi\s?nuev[ao]s?|reencauchad[ao]s?|de\s+uso|gastad[ao]s?)\b/;

export const dijoUsadas = (textos: readonly (string | null | undefined)[]): boolean =>
  textos.some((t) => USADAS.test(normal(t)));

export const HECHO_CHINAS_NUEVAS =
  "EL CLIENTE COMPARA CON LLANTAS CHINAS NUEVAS (escribió «chinas» o «xinas»): NO dijo que fueran usadas. PROHIBIDO decir que son usadas, de segunda mano, que no se sabe su historial o que están gastadas. El precio se defiende con lo que incluye la compra acá: garantía, seguro, instalación y a quién reclamar.";
