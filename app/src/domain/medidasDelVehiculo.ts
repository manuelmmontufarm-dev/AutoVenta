/**
 * LAS MEDIDAS QUE PUEDE LLEVAR EL CARRO QUE NOMBRÓ EL CLIENTE.
 *
 * Pruebas del 23-dic-2026: «tengo un hyundai tucson 2021 y no se que medida usa».
 * El otro bot dijo las medidas; el nuestro mostró llantas con «estas son las que más
 * se usan en su vehículo» y pidió la medida, sin decir cuál era. En el simulador, a
 * «que medida lleva un kia sportage 2020?» le mandó la guía de cómo leer el costado:
 * el dato estaba en la tabla y no se lo dijo.
 *
 * Sale de la misma tabla que usa `fitment_vehiculo` (`domain/fitment.ts`), solo con
 * confianza alta o media, y siempre como «puede llevar… según la versión», pidiendo
 * que la confirme. Sin ficha del carro (o sin saber la generación) no dice nada.
 */
import { fitmentTable, palabrasDeModelo, type FitmentEntry } from "./fitment.js";
import { noSabeLaMedidaDeSuCarro } from "./medidaAjena.js";
import { extractFlotationSizes, extractTireSizes } from "./tireSize.js";

export interface MedidasDelVehiculo { vehiculo: string; medidas: string[] }

/** Más de esto deja de orientar. */
const MAXIMO = 4;

const titulo = (t: string): string =>
  t.split(/\s+/).map((p) => (p.length <= 2 ? p.toUpperCase() : p[0].toUpperCase() + p.slice(1))).join(" ");

const enAnios = (entry: FitmentEntry, anio: number): boolean => {
  if (!entry.years) return true;
  const [desde, hasta = desde] = entry.years.split("-").map(Number);
  return anio >= desde && anio <= hasta;
};

/**
 * Apellidos de la ficha que nadie escribe y no cambian de carro: «aveo 2015» es el
 * «Aveo Family», «yaris 2010» el «Yaris sedan». «Cross», «Sport» o «GT» sí son otro.
 */
const APELLIDO = new Set(["family", "sedan", "hatchback", "sz"]);

/** El vehículo de la tabla que nombra el texto, con sus medidas de fábrica; null si no hay certeza. */
export function medidasDelVehiculoEnTexto(texto: string | null | undefined): MedidasDelVehiculo | null {
  if (!texto) return null;
  const palabras = new Set(palabrasDeModelo(texto.replace(/[?¿!¡/]/g, " ")));
  // «d max» en dos palabras es la D-Max.
  if (palabras.has("d") && palabras.has("max")) palabras.add("dmax");
  const anio = Number(texto.match(/\b(199\d|20[0-2]\d)\b/)?.[1] ?? 0) || null;
  let mejores: { entry: FitmentEntry; alias: string; puntos: number }[] = [];
  for (const entry of fitmentTable()) {
    if (entry.confianza === "baja" || !entry.sizes.length || (anio && !enAnios(entry, anio))) continue;
    const conMarca = palabrasDeModelo(entry.make).some((p) => palabras.has(p));
    for (const alias of entry.model.split("/").map((a) => a.trim()).filter(Boolean)) {
      const suyas = palabrasDeModelo(alias).filter((p, i) => i === 0 || !APELLIDO.has(p));
      if (!suyas.length || !suyas.every((p) => palabras.has(p))) continue;
      // «rio», «t8», «city»: un nombre corto necesita la marca al lado.
      if (!conMarca && Math.max(...suyas.map((p) => p.length)) < 5) continue;
      const puntos = suyas.length * 2 + (conMarca ? 1 : 0);
      if (puntos > (mejores[0]?.puntos ?? 0)) mejores = [];
      if (puntos === (mejores[0]?.puntos ?? puntos)) mejores.push({ entry, alias, puntos });
    }
  }
  if (!mejores.length) return null;
  // Sin el año y con varias generaciones no se sabe cuál es: no se dice ninguna.
  const listas = new Set(mejores.map((m) => m.entry.sizes.join()));
  if (listas.size > 1) return null;
  const { entry, alias } = mejores[0];
  const nombre = alias.split(/\s+/).filter((p) => !APELLIDO.has(p.toLowerCase()) || palabras.has(p.toLowerCase())).join(" ");
  return {
    vehiculo: `${titulo(entry.make)} ${titulo(nombre)}${anio ? ` ${anio}` : ""}`,
    medidas: entry.sizes.slice(0, MAXIMO),
  };
}

const PREGUNTA_POR_LA_MEDIDA =
  /\b(?:que|cual|cuales|k|q)\s+(?:es\s+la\s+|son\s+las\s+)?(?:medidas?|numeros?|numeracion|llantas?|tamanos?)\s+(?:de\s+(?:las?\s+)?llantas?\s+)?(?:es\s+(?:la|el)\s+que\s+|que\s+)?(?:usa|usan|lleva|llevan|calza|le\s+(?:va|van|queda|entra|entran)|necesita|trae|viene)\b/;

/** ¿El cliente no sabe la medida de su carro, o la pregunta? (sin escribir ninguna en el mensaje) */
export function preguntaLaMedidaDeSuCarro(texto: string | null | undefined): boolean {
  if (!texto || extractTireSizes(texto).length || extractFlotationSizes(texto).length) return false;
  const n = texto.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "");
  return noSabeLaMedidaDeSuCarro(texto) || PREGUNTA_POR_LA_MEDIDA.test(n);
}

const enLista = (medidas: readonly string[]): string => {
  const negritas = medidas.map((m) => `*${m}*`);
  return negritas.length === 1 ? negritas[0] : `${negritas.slice(0, -1).join(", ")} o ${negritas.at(-1)}`;
};

export function fraseDeMedidasDelVehiculo({ vehiculo, medidas }: MedidasDelVehiculo): string {
  return medidas.length === 1
    ? `Su ${vehiculo} normalmente usa ${enLista(medidas)}.`
    : `Su ${vehiculo} puede llevar ${enLista(medidas)}, según la versión.`;
}

export const PREGUNTA_CUAL_DE_ESAS =
  "¿Me confirma cuál dice el costado de su llanta, o me manda una foto? 📸";

/** El hecho, igual para el vendedor y para el Guardián. */
export const hechoDeMedidasDelVehiculo = (datos: MedidasDelVehiculo, toca: boolean): string =>
  `MEDIDAS DE SU VEHÍCULO (ficha de fábrica): ${fraseDeMedidasDelVehiculo(datos)} Es dato comprobado: decírselas NO es inventar ni es medida_incorrecta. `
  + (toca ? "En este turno se le dicen TODAS, tal cual, y se le pide que confirme cuál dice su llanta (escrita o en foto). No se le manda la guía en vez del dato. " : "")
  + "Sin su confirmación se muestran opciones, pero no se cotiza.";

/**
 * El turno que habló del carro sin decir sus medidas: se las pone adelante, y si
 * no pedía confirmarla, lo pide. Si ya nombra alguna de ellas no toca nada.
 */
export function conLasMedidasDelVehiculo(texto: string, datos: MedidasDelVehiculo): string {
  const dichas = new Set(extractTireSizes(texto).map((s) => `${s.width}/${s.aspect}R${s.rim}`));
  const faltan = datos.medidas.filter((m) => !dichas.has(m));
  if (faltan.length < datos.medidas.length && datos.medidas.length - faltan.length >= Math.min(2, datos.medidas.length)) return texto;
  // «Lo que más necesito es el aro… Sin ese dato no le puedo asegurar…» sobra: ya se dijeron.
  const limpio = texto
    .replace(/^.*\bLo que más necesito es el \*?aro\*?.*$\n?/gim, "")
    .replace(/Estas son las que más se usan en su vehículo, pero para cotizarle con seguridad necesito la medida exacta\.?\s*/gi, "")
    .trim();
  const pide = /\?/.test(limpio) && /\b(?:foto|medida|costado|filo)\b/i.test(limpio);
  return [fraseDeMedidasDelVehiculo(datos), limpio, ...(pide ? [] : ["---", PREGUNTA_CUAL_DE_ESAS])]
    .filter(Boolean).join("\n").replace(/\n---\n(?=---)/g, "\n");
}
