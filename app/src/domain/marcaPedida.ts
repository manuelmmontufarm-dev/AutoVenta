/**
 * ¿EL CLIENTE NOMBRÓ LA MARCA DE ESTA LLANTA? — DUEÑO ÚNICO de comparar lo que
 * escribe la gente con la marca como viene en el inventario (22-dic-2026).
 *
 * Mundillantas 2356 (21-dic): «En marca kapsen tiene» con 31X10.5R15. La lista
 * de pedido trae esa llanta como «HABILEAD-KAPSEN»: comparada entera, la marca
 * que pidió no existía. Lo mismo «linglong» / «LING LONG», «General Tire
 * Grabber» / «GENERAL» y «khumo» / «KUMHO».
 *
 * «General» suelta es una palabra del español («¿cuánto cuestan en general?»):
 * solo cuenta como marca si no va en una de esas frases. Ver `marcasDeLlanta.ts`.
 *
 * Puro: sin base ni catálogo.
 */
const normalizar = (t: string | null | undefined): string =>
  (t ?? "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
const pegado = (t: string): string => t.replace(/\s+/g, "");

/** Escrituras que la gente (o el Excel) usa para la misma marca. */
const MISMA_MARCA: readonly (readonly string[])[] = [
  ["general", "general tire"],
  ["kumho", "khumo"],
  ["bf goodrich", "bfgoodrich", "goodrich"],
  ["west lake", "westlake"],
  ["ling long", "linglong"],
];

/** Todas las formas en que se puede nombrar la marca de un producto. */
export function nombresDeLaMarca(marca: string): string[] {
  const n = normalizar(marca);
  if (!n) return [];
  // «HABILEAD-KAPSEN» es cualquiera de las dos; «THREE-A» no se parte en «a».
  const partes = marca.split(/\s*[-/]\s*/).map(normalizar);
  const nombres = [n, ...(partes.length > 1 && partes.every((p) => p.length >= 4) ? partes : [])];
  for (const grupo of MISMA_MARCA) if (nombres.some((x) => grupo.includes(x))) nombres.push(...grupo);
  return [...new Set(nombres)];
}

const FRASE_CON_GENERAL =
  /\b(?:en|por\s+lo|de\s+manera|de\s+forma|informacion|info|consulta|pregunta|gerente|administrador|publico|revision|mantenimiento|chequeo)\s+general\b(?!\s+tire)/g;

/** ¿El texto del cliente nombra esta marca del inventario? */
export function nombraLaMarca(texto: string | null | undefined, marca: string): boolean {
  const t = ` ${normalizar(texto).replace(FRASE_CON_GENERAL, " ")} `;
  return nombresDeLaMarca(marca).some((n) => t.includes(` ${n} `));
}

/** ¿Son la misma marca escrita de dos formas? («HABILEAD-KAPSEN» y «kapsen»). */
export function esLaMismaMarca(a: string | null | undefined, b: string | null | undefined): boolean {
  const deB = new Set(nombresDeLaMarca(b ?? "").map(pegado));
  return nombresDeLaMarca(a ?? "").some((n) => deB.has(pegado(n)));
}

/**
 * ¿La llanta es de la marca que pidió? Además de la misma marca escrita de otra
 * forma, vale que una contenga a la otra (como se comparaba antes en los
 * candados de la cotización: «GENERAL» no contenía «GENERAL TIRE»).
 */
export function esDeLaMarcaPedida(marcaDelProducto: string | null | undefined, pedida: string): boolean {
  return (marcaDelProducto ?? "").toUpperCase().includes(pedida.toUpperCase()) || esLaMismaMarca(marcaDelProducto, pedida);
}
