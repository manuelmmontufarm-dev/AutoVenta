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

export const LINEA_DE_CHINAS_NUEVAS =
  "Unas chinas nuevas pueden costar la mitad; lo que cambia es el respaldo: pregunte qué garantía tienen, quién se las instala y a quién le reclama si salen con falla.";

export const HECHO_CHINAS_NUEVAS =
  "EL CLIENTE COMPARA CON LLANTAS CHINAS NUEVAS (escribió «chinas» o «xinas»): NO dijo que fueran usadas. PROHIBIDO decir que son usadas, de segunda mano, que no se sabe su historial o que están gastadas. El precio se defiende con lo que incluye la compra acá: garantía, seguro, instalación y a quién reclamar.";

/** Las frases que afirman «usadas» salen; la comparación honesta queda en su lugar. */
export function sinInventarUsadas(texto: string): { texto: string; quitadas: string[] } {
  const quitadas: string[] = [];
  const AFIRMA = /\b(?:usad[ao]s?|segunda\s+mano|reencauchad[ao]s?|medio\s+uso|gastad[ao]s?)\b|\bhistorial\b/;
  const lineas = texto.split("\n").map((linea) =>
    linea.split(/(?<=[.!?…])\s+/).filter((frase) => {
      if (!AFIRMA.test(normal(frase))) return true;
      quitadas.push(frase.trim());
      return false;
    }).join(" "));
  if (!quitadas.length) return { texto, quitadas };
  const resto = lineas.join("\n").replace(/\n{3,}/g, "\n\n").replace(/^(?:\s*-{3,}\s*\n)+/, "").trim();
  return { texto: [LINEA_DE_CHINAS_NUEVAS, resto].filter(Boolean).join("\n\n"), quitadas };
}
