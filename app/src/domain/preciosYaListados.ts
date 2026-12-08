/**
 * LOS PRECIOS DE LA LISTA NO SE DICTAN DOS VECES.
 *
 * Producción Depot, 8-dic-2026 (conv 57556, 225/55R19 para un CX-5). El
 * cliente mandó dos mensajes seguidos —la medida y «Precio y qué incluye»—.
 * El primer turno mandó la lámina y la lista escrita:
 *
 *   1 · KENDA KR605 — $162.71 c/u · 4 = $650.84
 *   2 · FALKEN ZIEX CT60 A/S — $205.43 c/u · 4 = $821.72
 *   3 · FALKEN AZENIS FK520L — $214.76 c/u · 4 = $859.04
 *
 * y 17 segundos después el segundo turno contestó «precio» OTRA VEZ, en prosa:
 *
 *   «Precio por llanta con IVA: Kenda KR605 $162.71 (4 = $650.84), Falken
 *    Ziex CT60 A/S $205.43 (4 = $821.72) y Falken Azenis FK520L $214.76 …»
 *
 * Manuel: «esto está repetitivo». El candado de calcos (`calcoReciente.ts`)
 * no lo vio porque compara bloques y líneas idénticas, y esto es la misma
 * lista reescrita con otras palabras.
 *
 * La regla: una FRASE que nombra precios de DOS o más opciones de una lista que
 * el cliente acaba de recibir, y no trae ningún otro monto, es la lista otra
 * vez y sale. El resto del turno (lo que incluye, la pregunta) se queda. Una
 * frase sobre UNA opción («la 2 está en $205.43») contesta algo y no se toca.
 */

/** Una línea de la lista escrita: «1 · …», «*2.* …» o con viñeta, con un precio. */
const LINEA_DE_LISTA = /^\s*(?:\*?\d+\s*[·.)-]|[•▪-])\s*\S/;

const MONTO = /\$\s*(\d[\d.,]*\d|\d)/g;

/** «$1,045.40», «$1.045,40», «$162.71», «$650» → centavos. */
export function centavosDe(crudo: string): number | null {
  const decimal = crudo.match(/[.,](\d{2})$/);
  const entero = (decimal ? crudo.slice(0, -3) : crudo).replace(/[.,]/g, "");
  if (!/^\d+$/.test(entero)) return null;
  return Number(entero) * 100 + (decimal ? Number(decimal[1]) : 0);
}

function montos(texto: string): number[] {
  return [...texto.matchAll(MONTO)].map((m) => centavosDe(m[1])).filter((c): c is number => c !== null && c > 0);
}

/**
 * Qué línea de lista trae cada monto, de lo que YA salió. Solo cuentan las
 * líneas con forma de lista y con precio: un «Total $650.84» suelto no es la lista.
 */
function montosDeLasListas(salientes: readonly string[]): Map<number, Set<number>> {
  const deQueLinea = new Map<number, Set<number>>();
  let n = 0;
  for (const mensaje of salientes) {
    for (const linea of mensaje.split("\n")) {
      if (!LINEA_DE_LISTA.test(linea) || !linea.includes("$")) continue;
      n += 1;
      for (const c of montos(linea)) {
        if (!deQueLinea.has(c)) deQueLinea.set(c, new Set());
        deQueLinea.get(c)!.add(n);
      }
    }
  }
  return deQueLinea;
}

/** Palabras que acompañan a un precio sin decir nada nuevo. */
const RELLENO = new Set((
  "la el los las lo un una unos unas de del en y o e a al por para con sin su sus le les se es son está esta están estan "
  + "queda quedan sale salen cuesta cuestan vale valen tiene tienen hay ahi ahí aquí aqui como cada c u cu juego juegos "
  + "llanta llantas unidad unidades precio precios valor valores total totales iva incluido incluida ya final finales "
  + "opción opcion opciones número numero nro las4 4 uno dos tres primera segunda tercera 1 2 3 marca modelo medida "
  + "con-iva desde hasta entre según segun le-paso pasé pase paso que mismo mismos misma mismas va van respectivamente aprox"
).split(" "));

/** ¿La frase (o línea) solo dicta precios de la lista, sin agregar nada? */
function soloDictaPrecios(unidad: string, nombres: ReadonlySet<string>): boolean {
  const palabras = unidad
    .replace(MONTO, " ")
    .toLowerCase()
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .split(/[^a-z0-9/]+/)
    .filter(Boolean);
  const nuevas = palabras.filter((w) => !RELLENO.has(w) && !nombres.has(w) && !/\d/.test(w));
  return nuevas.length === 0;
}

/**
 * Quita del texto las frases que repiten en prosa los precios de una lista ya
 * enviada (`salientes`: lo que el bot mandó hace un momento).
 *
 * Se juzgan JUNTAS: el modelo la repite de muchas formas —una frase con los
 * tres precios (57556), viñetas con solo los totales, «La 1 está en $92.59…
 * La 2 está en…» (simulador, 8-dic)—. Una frase o línea es candidata si todos
 * sus montos son de la lista y no agrega nada más que nombres y relleno
 * («la 3 dura más y está en $161.08» se queda: dice algo). Si entre todas las
 * candidatas nombran DOS o más opciones, salen, con la línea que las anunciaba
 * («Los precios son:»). Una sola opción es contestar algo y se queda.
 */
export function sinPreciosYaListados(
  texto: string,
  salientes: readonly string[],
): { texto: string; quitadas: string[] } {
  const enLista = montosDeLasListas(salientes);
  if (!enLista.size) return { texto, quitadas: [] };
  const nombres = new Set(
    salientes.flatMap((m) => m.split("\n"))
      .filter((l) => LINEA_DE_LISTA.test(l) && l.includes("$"))
      .flatMap((l) => l.replace(MONTO, " ").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").split(/[^a-z0-9/]+/))
      .filter((w) => w.length > 1),
  );

  // Bloque → línea → unidades (una línea de lista es UNA unidad; si no, frases).
  type Unidad = { texto: string; montos: number[]; candidata: boolean; anuncio: boolean };
  const bloques = texto.split(/\n\s*-{3,}\s*\n/).map((bloque) =>
    bloque.split("\n").map((linea) => {
      const partes = LINEA_DE_LISTA.test(linea) ? [linea] : linea.split(/(?<=[.!?])\s+/);
      return partes.map((parte): Unidad => {
        const suyos = montos(parte);
        const pregunta = /[¿?]/.test(parte);
        const limpia = !pregunta && soloDictaPrecios(parte, nombres);
        return {
          texto: parte,
          montos: suyos,
          candidata: limpia && suyos.length > 0 && suyos.every((c) => enLista.has(c)),
          anuncio: limpia && suyos.length === 0 && /[:：]\s*\**\s*$/.test(parte),
        };
      });
    }));

  const candidatas = bloques.flat(2).filter((u) => u.candidata);
  const todos = candidatas.flatMap((u) => u.montos);
  if (!candidatas.length || !nombraVariasOpciones(todos, enLista)) return { texto, quitadas: [] };

  const quitadas: string[] = [];
  const salida = bloques.map((lineas) => {
    const vivas: string[] = [];
    lineas.forEach((unidades, i) => {
      const siguienteEsCandidata = (lineas[i + 1] ?? []).some((u) => u.candidata);
      const quedan = unidades.filter((u) => {
        const fuera = u.candidata || (u.anuncio && (siguienteEsCandidata || unidades.some((o) => o.candidata)));
        if (fuera && u.texto.trim()) quitadas.push(u.texto.trim());
        return !fuera;
      });
      let linea = quedan.map((u) => u.texto).join(" ");
      // El anuncio que además dice algo («Los precios ya incluyen IVA y
      // Ecovalor:») se queda, pero sin los dos puntos que ya no anuncian nada.
      if (siguienteEsCandidata && /[:：]\s*\**\s*$/.test(linea) && !/[¿?]/.test(linea)) {
        linea = linea.replace(/\s*[:：](\s*\**)\s*$/, "$1.");
      }
      if (linea.trim() || !unidades.some((u) => u.candidata || u.anuncio)) vivas.push(linea);
    });
    return vivas.join("\n").replace(/\n{3,}/g, "\n\n").trim();
  }).filter(Boolean);
  if (!quitadas.length) return { texto, quitadas };
  return { texto: salida.join("\n---\n"), quitadas };
}

/** ¿Estos montos son todos de la lista y nombran DOS o más opciones distintas? */
function nombraVariasOpciones(suyos: readonly number[], enLista: Map<number, Set<number>>): boolean {
  if (suyos.length < 2 || !suyos.every((c) => enLista.has(c))) return false;
  const opciones = suyos.map((c) => enLista.get(c)!);
  const lineas = new Set(opciones.flatMap((s) => [...s]));
  // Si todos los montos caben en una misma línea, es una sola opción: contestar.
  return ![...lineas].some((l) => opciones.every((s) => s.has(l)));
}

/**
 * «¿Me repite los precios?», «no me llegó», «mándemelas otra vez»: ahí la lista
 * repetida ES la respuesta y no se quita.
 */
export function pideQueSeLaRepitan(texto: string | null | undefined): boolean {
  const n = (texto ?? "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  return /\b(?:repit\w*|repet\w*|de nuevo|otra vez|nuevamente|vuelv\w* a (?:pasar|mandar|enviar|decir|poner)|no (?:me )?(?:llego|llegaron|veo|se ve|aparece|carga|abre))\b/.test(n);
}
