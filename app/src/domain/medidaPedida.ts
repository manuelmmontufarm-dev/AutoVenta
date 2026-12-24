/**
 * ¿La llanta que se va a cotizar es de la medida que pidió el cliente?
 *
 * Nace del chat 5499 (13-ago-2026). El cliente escribió «265/70/16», el bot le
 * mostró bien esa medida, y cuando pidió «menor precio dispone» el modelo buscó
 * por ARO —no por medida— y presentó tres llantas de tres medidas distintas
 * (215/60R16, 245/70R16, 225/70R16), ninguna la suya. Cotizó la 225/70R16 en
 * $499,04 y, cuando el cliente dijo «Esa medida», le contestó que sí, que esa
 * misma medida estaba cotizada. La llanta correcta costaba $145,47 c/u contra
 * $124,76: **$82,84 menos en el juego**, con el número de cotización en la mano
 * del cliente para exigirlo en el local.
 *
 * Por eso esto es un CANDADO y no una línea de prompt: cotizar es firmar un
 * precio. La medida que se firma tiene que ser una que el cliente haya pedido.
 *
 * Vive aquí, puro y sin base ni catálogo, para poder probarlo sin levantar nada
 * — mismo criterio que opcionesCandados y aros.
 */
import { sinMedidasAjenas } from "./medidaAjena.js";
import { extractFlotationSizes, extractTireSizes, medidasCanonicas } from "./tireSize.js";

/**
 * Toda medida que aparezca en un texto, canónica. Es `medidasCanonicas` —el
 * mismo lector que llena la ficha—: hasta el 20-oct esto armaba su propia
 * lista y dejaba afuera la convencional de camión.
 */
export function medidasEnTexto(texto: string): string[] {
  return medidasCanonicas(texto);
}

/**
 * El aro de una medida ya canónica (la de trabajo, guardada en `tire_size`).
 *
 * Responde una sola pregunta: ¿la medida que la conversación viene arrastrando
 * es del aro que el cliente acaba de pedir? Métrica («235/75R15» → 15) y
 * flotación («33X12.5R20» → 20) se leen igual. Null si el texto no trae una
 * medida legible — sin aro no se decide nada, y en la duda no se borra nada.
 */
export function aroDeLaMedida(medida: string | null | undefined): number | null {
  if (!medida) return null;
  return extractTireSizes(medida)[0]?.rim ?? extractFlotationSizes(medida)[0]?.rim ?? null;
}

/**
 * Las medidas que el cliente nombró, más la que la conversación tiene
 * confirmada. Es el conjunto de lo que se le puede cotizar sin sorprenderlo.
 *
 * `confirmada` entra porque es como se registra que el cliente ACEPTÓ una
 * equivalencia: cuando en su medida no hay stock, el agente le ofrece otra, el
 * cliente dice que sí y el agente la busca — y buscarla la deja como medida de
 * trabajo de la conversación. Ese camino sigue abierto; el que se cierra es el
 * de cotizar una medida que nadie nombró nunca.
 */
export function medidasPermitidas(
  textosDelCliente: readonly string[],
  confirmada?: string | null,
): string[] {
  const todas = new Set<string>();
  for (const texto of textosDelCliente) for (const m of medidasEnTexto(texto)) todas.add(m);
  if (confirmada) for (const m of medidasEnTexto(confirmada)) todas.add(m);
  return [...todas];
}

/**
 * El silencio que separa una compra de la siguiente.
 *
 * `medidasPermitidas` no tiene noción del tiempo: junta TODO lo que el cliente
 * haya nombrado alguna vez. Eso alcanzaba mientras un ciclo durara una tarde,
 * pero el ciclo solo rota cuando la conversación se CIERRA, y una que nadie
 * cierra vive semanas. El 26-ago (conv 4732, Andrés Tamayo) eso invirtió el
 * candado: el cliente había pedido 265/65R17 para una Dongfeng el 13-ago y
 * volvió 13 días después por una 235/70R15 de otro carro. Con las dos medidas
 * «pedidas» a la vez, el candado BLOQUEÓ la equivalente correcta (235/75R15) y
 * 75 minutos más tarde DEJÓ PASAR la de hace 13 días: se firmó y se envió una
 * cotización de 265/65R17 a alguien que estaba comprando 235/70R15.
 *
 * Doce horas es el corte porque separa dos visitas sin partir una: quien
 * escribe de noche y confirma en la mañana sigue en la misma compra, y de todos
 * modos la medida de trabajo viaja aparte en `tire_size`, que no caduca.
 */
export const HORAS_QUE_CIERRAN_LA_VISITA = 12;

/**
 * ¿Dos momentos siguen perteneciendo a la misma visita comercial?
 *
 * Comparte el corte de `mensajesDeLaVisitaActual`; no hay otro reloj escondido
 * para la ficha de la conversación. Una fecha ausente o ilegible no alcanza
 * para conservar datos viejos al abrir un ciclo nuevo. Exactamente 12 horas
 * todavía entran: igual que en la lista de mensajes, el corte ocurre cuando el
 * silencio es MAYOR al límite.
 */
export function esMismaVisitaPorSilencio(
  ultimoMensaje: Date | string | null | undefined,
  ahora: Date = new Date(),
  horasDeCorte: number = HORAS_QUE_CIERRAN_LA_VISITA,
): boolean {
  if (!ultimoMensaje) return false;
  const ultimoMs = new Date(ultimoMensaje).getTime();
  const ahoraMs = ahora.getTime();
  if (!Number.isFinite(ultimoMs) || !Number.isFinite(ahoraMs)) return false;
  return ahoraMs - ultimoMs <= horasDeCorte * 3_600_000;
}

/**
 * Los mensajes de la visita que está pasando AHORA: se recorre del más nuevo al
 * más viejo y se corta en el primer silencio largo. Lo de antes de ese silencio
 * es otra compra y no dice nada sobre esta.
 *
 * Recibe la lista tal como sale de la base (`order by created_at desc`).
 */
export function mensajesDeLaVisitaActual<T extends { created_at: Date | string }>(
  nuevoAViejo: readonly T[],
  horasDeCorte: number = HORAS_QUE_CIERRAN_LA_VISITA,
): T[] {
  const corteMs = horasDeCorte * 3_600_000;
  const dentro: T[] = [];
  let anterior: number | null = null;
  for (const mensaje of nuevoAViejo) {
    const fecha = new Date(mensaje.created_at).getTime();
    // Una fecha ilegible no puede justificar un corte: se conserva el mensaje y
    // se sigue comparando contra el último bueno. Perder contexto por un dato
    // sucio es peor que arrastrar uno de más.
    if (Number.isFinite(fecha)) {
      if (anterior !== null && anterior - fecha > corteMs) break;
      anterior = fecha;
    }
    dentro.push(mensaje);
  }
  // Y la medida de una pregunta anterior no es la del carro del que ahora dice
  // que no sabe la medida (23-dic-2026). Ver `domain/medidaAjena.ts`.
  return sinMedidasAjenas(dentro);
}

/** Normaliza una etiqueta del catálogo («LT265/75R16 123/120S») a «265/75R16». */
function canonica(sizeLabel: string): string | null {
  return medidasEnTexto(sizeLabel)[0] ?? null;
}

/**
 * ¿Se puede cotizar esta medida sin avisar?
 *
 * Sin medidas permitidas (el cliente nunca dijo ninguna: llegó por vehículo o
 * por aro) NO se bloquea nada — no hay contra qué comparar y frenar ahí sería
 * romper ventas legítimas. El candado solo actúa cuando el cliente SÍ pidió una
 * medida concreta y la que se va a firmar es otra.
 */
export function medidaEstaPedida(
  sizeLabel: string | null | undefined,
  permitidas: readonly string[],
): boolean {
  if (!permitidas.length) return true;
  if (!sizeLabel) return false;
  const propia = canonica(sizeLabel);
  if (!propia) return false;
  if (permitidas.some((p) => canonica(p) === propia)) return true;
  // Una permitida SIN perfil («235 rin 15» → 235R15, conv 19354 del 4-nov)
  // pide el ancho y el aro: una 235/75R15 o 235/60R15 ES lo pedido, no «otra
  // medida». Al revés no: quien escribió 235/75R15 pidió ese perfil.
  const mia = extractTireSizes(propia)[0];
  if (!mia || mia.aspect === null) return false;
  return permitidas.some((p) => {
    const suya = extractTireSizes(canonica(p) ?? "")[0];
    return Boolean(suya) && suya.aspect === null && suya.width === mia.width && suya.rim === mia.rim;
  });
}

/**
 * Las medidas de un grupo de productos, sin repetir. Sirve para saber si una
 * pieza de opciones mezcla medidas —lo que pasó en el 5499— y para poder
 * decírselo al cliente en vez de rotular la imagen con una sola.
 */
export function medidasDeProductos(
  productos: readonly { sizeLabel?: string | null }[],
): string[] {
  const out: string[] = [];
  for (const p of productos) {
    const c = p.sizeLabel ? canonica(p.sizeLabel) ?? p.sizeLabel : null;
    if (c && !out.includes(c)) out.push(c);
  }
  return out;
}
