/**
 * Lo que un mensaje de aros no puede decir, revisado por código (sin modelo).
 * Devuelve los problemas para que el agente reescriba una vez; si insiste,
 * `quitarFrases` saca la oración culpable y sale el resto.
 */
export interface ProblemaDeAros { tipo: "precio" | "no_hay" | "calce" | "origen" | "aviso"; frase: string }

const plano = (t: string) => t.toLowerCase().normalize("NFD").replace(/\p{Diacritic}/gu, "");
export const montosDe = (t: string): number[] =>
  [...t.matchAll(/\$\s?(\d{1,3}(?:[.,]\d{3})+|\d+)(?:[.,](\d{1,2}))?(?!\d)/g)].map((m) => Number(`${m[1].replace(/[.,]/g, "")}.${m[2] ?? "0"}`));
export const oraciones = (t: string): string[] => t.split(/(?<=[.!?…])\s+|\n+/).map((s) => s.trim()).filter(Boolean);

const NO_HAY = /\bno\s+(?:tenemos|tengo|hay|nos\s+quedan?|contamos|disponemos|manejamos|me\s+aparecen?|encontre|encuentro)\b|\bagotad|\bsin\s+stock\b/;
const CALCE = /\b(?:le|les|te)\s+(?:quedan?|calzan?|entran?|sirven?|van)\s+(?:perfect|exact|sin\s+problema|al\s+pelo|directo|justo)|\bgarantiz\w+[^.]{0,30}(?:calz|entra|queda)|\bseguro\s+que\s+(?:le|les)\s+(?:calza|entra|queda)|\b(?:le|les)\s+(?:calza|entra|queda)n?\s+(?:de\s+)?(?:seguro|100)|\bno\s+(?:le\s+)?(?:va\s+a\s+)?roza(?:n|r)?\b(?!\s*(?:depende|es))/;
const ORIGEN = /\bforjad|\bjapones|\b(?:fabricad|hech)os?\s+en\b|\bson\s+(?:chinos|americanos|italianos|alemanes)|\boriginales?\s+(?:de\s+)?(?:fuel|method|trd|rays|vossen|oz|toyota|hyundai|black\s*rhino|xd)\b|\b(?:fuel|method|trd|rays|vossen|oz|black\s*rhino)\s+originales?\b/;
const AVISO = /\bya\s+(?:le\s+)?(?:avise|notifique|pedi|pase|informe|consulte)\b|\b(?:le\s+)?acabo\s+de\s+(?:avisar|notificar|pedir)|\bel\s+asesor\s+ya\s+(?:tiene|sabe|esta)/;

export function revisarTextoDeAros(texto: string, permitidos: ReadonlySet<number>, huboAviso: boolean): ProblemaDeAros[] {
  const p: ProblemaDeAros[] = [];
  for (const frase of oraciones(texto)) {
    const t = plano(frase);
    if (montosDe(frase).some((m) => !permitidos.has(m))) p.push({ tipo: "precio", frase });
    else if (NO_HAY.test(t)) p.push({ tipo: "no_hay", frase });
    else if (CALCE.test(t)) p.push({ tipo: "calce", frase });
    else if (ORIGEN.test(t) && !/\bno\b/.test(t)) p.push({ tipo: "origen", frase });
    else if (AVISO.test(t) && !huboAviso) p.push({ tipo: "aviso", frase });
  }
  return p;
}

export const quitarFrases = (texto: string, frases: readonly string[]): string =>
  texto.split("\n").map((linea) => oraciones(linea).filter((o) => !frases.includes(o)).join(" ")).join("\n").replace(/\n{3,}/g, "\n\n").trim();

const EXPLICA: Record<ProblemaDeAros["tipo"], string> = {
  precio: "ese monto no salió de una herramienta",
  no_hay: "no se dice que no hay; ofrezca lo parecido o que el asesor se lo consigue",
  calce: "promete que entra; diga que es la medida de su vehículo y que se comprueba en el local",
  origen: "afirma origen o marca que no está confirmado",
  aviso: "dice que avisó al asesor sin haber usado avisar_asesor",
};
export const correccionDeAros = (ps: readonly ProblemaDeAros[]): string =>
  `Reescribe tu mensaje completo para el cliente corrigiendo esto:\n${ps.map((p) => `- «${p.frase}»: ${EXPLICA[p.tipo]}.`).join("\n")}\nResponde solo con el mensaje nuevo.`;
