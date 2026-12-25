import { PREGUNTA_DE_MEDIDA } from "./neumo.js";
import { textoDeNeumo, textosEnUso } from "./neumoPlan.js";
import { MARCAS_DE_LLANTA_CONOCIDAS } from "./marcasDeLlanta.js";
import { FIRMA_DEL_SALUDO } from "./saludo.js";
import { cabeceraDelSaludo } from "./saludoDelDia.js";
import { MENSAJE_DE_REINICIO } from "./reinicio.js";
import { politica } from "../negocio/politica.js";
import { extractFlotationSizes, extractTireSizes, formatTireSize, medidaCanonica } from "./tireSize.js";
/**
 * ¿El mensaje de entrada es solo un saludo, sin un dato con el que trabajar?
 *
 * Hasta el 31-ago esto era una LISTA CERRADA de frases exactas: entraban «hola»
 * y «buenos dias» por separado, pero no «hola buenos dias», que es como saluda
 * media Quito. Medido en producción ese mismo día (conv 3, ciclos 36-38):
 * «hola» recibió la bienvenida, y «Hola, buenos días» y «hola buenos dias»
 * recibieron la guía de medidas sin una palabra de presentación.
 *
 * Ahora se razona en vez de listar: se le quita al texto el saludo y la
 * cortesía, y lo que sobra decide. Si no sobra nada —o sobra solo un pedido
 * genérico de precios o información— es un saludo y le toca la bienvenida. Si
 * sobra cualquier dato con el que se pueda vender (una medida, un aro, un año,
 * una marca, un vehículo), manda el agente, que sabe aprovecharlo.
 */

/** Sin tildes, sin puntuación, en minúsculas y con los espacios normalizados. */
function normalizar(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/\s+/g, " ");
}

/**
 * Las formas de saludar que llegan de verdad, incluidas las alargadas
 * («holaaa») y las del anuncio de Meta. Se quitan del ARRANQUE, tantas veces
 * como haga falta: «hola buenos dias» son dos saludos pegados.
 */
const SALUDOS = [
  "hola+", "holi+", "buenas", "buenos dias", "buen dia", "buenas tardes",
  "buenas noches", "buenas tardes noches", "que tal", "que mas", "saludos",
  "mucho gusto", "un gusto", "buen dia tenga", "hey", "hi", "hello",
  "muy buenos dias", "muy buenas tardes", "muy buenas noches", "muy buenas",
];

/** Cortesía y relleno que no aporta ningún dato: «disculpe», «por favor». */
const RELLENO = [
  "disculpe", "disculpa", "perdon", "por favor", "porfa", "gracias",
  "como esta", "como estan", "como le va", "que tal esta",
  "senor", "senorita", "senora", "amigo", "estimado", "estimados",
  "buenas nuevamente", "de nuevo", "una consulta", "consulta",
  "una pregunta", "pregunta", "quisiera", "quiero", "necesito", "busco",
  "me gustaria", "podria", "puede", "me puede", "ayuda", "ayudame",
  "me ayuda", "informacion", "mas informacion", "info", "mas info",
];

const alternativa = (frases: readonly string[]) =>
  frases.slice().sort((a, b) => b.length - a.length).join("|");

const SALUDO_AL_ARRANQUE = new RegExp(`^(?:${alternativa(SALUDOS)})\\b\\s*`);
const RELLENO_AL_ARRANQUE = new RegExp(`^(?:${alternativa(RELLENO)})\\b\\s*`);

/**
 * Lo que queda del mensaje después de quitarle saludos y cortesía por delante.
 * Devuelve `null` si el texto NO empieza con un saludo: «tengo una Hilux» no es
 * un saludo aunque después no traiga medida, y ahí el agente hace mejor trabajo.
 */
function loQueSobraTrasElSaludo(text: string): string | null {
  let resto = normalizar(text);
  if (!SALUDO_AL_ARRANQUE.test(resto)) return null;
  let antes = "";
  while (resto !== antes) {
    antes = resto;
    resto = resto.replace(SALUDO_AL_ARRANQUE, "").replace(RELLENO_AL_ARRANQUE, "");
  }
  return resto;
}

/**
 * Marcas del catálogo: nombrarlas es un dato de venta, no un saludo. «Hola,
 * ¿precio de la Kenda?» tiene que llegarle al agente para que la busque.
 */
const MARCAS = MARCAS_DE_LLANTA_CONOCIDAS;

/**
 * Palabras que describen el vehículo o el uso: también son un dato. El agente
 * puede recomendar por vehículo sin que el cliente sepa su medida.
 */
const VEHICULO_O_USO = [
  "camioneta", "camion", "auto", "carro", "vehiculo", "moto", "furgoneta",
  "montacargas", "tractor", "bus", "buseta", "4x4", "suv", "jeep", "taxi",
  "aro", "rin", "llanta de", "para mi", "tengo un", "tengo una",
];

/** Servicios que no son la venta de llantas: los atiende el agente. */
const OTROS_SERVICIOS = [
  "aceite", "alineacion", "balanceo", "enllantaje", "frenos", "suspension",
  "amortiguador", "bateria", "reencauche", "parche", "pinchazo",
];

/** ¿Sobra algo con lo que ya se pueda vender? */
function traeUnDatoDeVenta(resto: string): boolean {
  // Un número casi siempre es una medida, un aro, un año o un modelo.
  if (/\d/.test(resto)) return true;
  const tiene = (lista: readonly string[]) => lista.some((p) => resto.includes(p));
  return tiene(MARCAS) || tiene(VEHICULO_O_USO) || tiene(OTROS_SERVICIOS);
}

/**
 * Lo que sobra y NO es un dato, pero sí una pregunta comercial genérica: «a
 * cuánto están las llantas», «qué precios manejan». La bienvenida es justo la
 * respuesta correcta —sin medida no hay precio— y así lo dice.
 *
 * Se comprueba palabra por palabra contra este vocabulario en vez de con un
 * patrón: cualquier palabra de fuera (una marca, un vehículo, un modelo) hace
 * que el turno le toque al agente. Es la forma conservadora de equivocarse.
 */
const PALABRAS_SIN_DATO = new Set([
  // Artículos, preposiciones y conectores.
  "de", "del", "sobre", "por", "el", "la", "lo", "los", "las", "un", "una",
  "unos", "unas", "sus", "su", "mi", "me", "y", "o", "en", "para", "con", "a",
  "al", "que", "es", "son", "esta", "estan", "hay", "se", "si", "no", "tambien",
  // La pregunta comercial en sí.
  "precio", "precios", "valor", "valores", "costo", "costos", "tarifa",
  "tarifas", "cotizar", "cotizacion", "cotizaciones", "proforma", "cuanto",
  "cuantos", "cuesta", "cuestan", "vale", "valen", "sale", "salen",
  "tienen", "tiene", "venden", "vende", "manejan", "maneja", "disponible",
  "disponibles", "disponibilidad", "stock", "saber", "ver", "conocer", "tener",
  "dar", "pasar", "mandar", "enviar", "hoy", "ahora",
  // El producto, dicho en genérico.
  "llanta", "llantas", "neumatico", "neumaticos", "rueda", "ruedas",
  "caucho", "cauchos", "juego", "juegos",
]);

const soloPalabrasSinDato = (resto: string) =>
  resto.split(" ").filter(Boolean).every((p) => PALABRAS_SIN_DATO.has(p));

/**
 * Solo toma saludos y el texto genérico de los anuncios de Meta.
 * Si el cliente ya dijo producto, vehículo, medida o pregunta concreta, el
 * agente conserva el turno para poder entenderlo y actuar sobre el catálogo.
 */
export function isGenericFirstContact(text: string): boolean {
  const resto = loQueSobraTrasElSaludo(text);
  if (resto === null) return esPedidoGenericoSinSaludo(text);
  if (!resto) return true;
  if (traeUnDatoDeVenta(resto)) return false;
  return soloPalabrasSinDato(resto);
}

/**
 * El anuncio de Meta manda «quiero más información» sin saludo por delante.
 * Sigue entrando, igual que antes, siempre que no traiga ningún dato.
 */
function esPedidoGenericoSinSaludo(text: string): boolean {
  let resto = normalizar(text);
  if (!RELLENO_AL_ARRANQUE.test(resto)) return false;
  let antes = "";
  while (resto !== antes) {
    antes = resto;
    resto = resto.replace(RELLENO_AL_ARRANQUE, "").replace(SALUDO_AL_ARRANQUE, "");
  }
  if (traeUnDatoDeVenta(resto)) return false;
  return soloPalabrasSinDato(resto);
}

/**
 * EL SALUDO DE PRIMER CONTACTO, EN UN SOLO MENSAJE (checklist v3, R-20).
 *
 * Estable y sin IA. Hasta el 24-dic-2026 eran tres párrafos («¡Hola! 👋 Soy
 * Martín… Le cotizo al instante con stock y precios reales, comparo modelos y
 * le armo su cotización para tienda.» + «Puede mandarme la medida escrita…» +
 * «¿Qué medida usa? Ej: 225/65R17»). En la reunión del 24-dic Manuel y Joaquín
 * lo leyeron como «demasiado bloque, demasiado párrafo». Ahora es una línea:
 * saluda según la hora de Ecuador, dice quién habla y pregunta la medida
 * dejando las otras dos puertas (foto del costado, vehículo) a la vista.
 *
 * El nombre del vendedor y el del negocio salen del perfil (`FIRMA_DEL_SALUDO`);
 * la versión rota con `version` (`domain/saludoDelDia.ts`).
 */
export interface OpcionesDelSaludo {
  /** «Ahora», para elegir buenos días / tardes / noches. Por defecto, el reloj. */
  ahora?: Date;
  /** Cuál de las versiones sale; cualquier entero (se toma el resto). */
  version?: number;
}

/** «Hola, buenos días 👋 Le saluda Martín, de Depot Tire.»: el saludo sin la pregunta. */
export function cabeceraDePrimerContacto(opciones: OpcionesDelSaludo = {}): string {
  return cabeceraDelSaludo({ ahora: opciones.ahora ?? new Date(), version: opciones.version, firma: FIRMA_DEL_SALUDO });
}

export function firstContactReply(opciones: OpcionesDelSaludo = {}): string {
  // Con la apertura corta el pedido conserva sus dos bloques, debajo del saludo.
  return `${cabeceraDePrimerContacto(opciones)}${politica.aperturaCorta ? "\n\n" : " "}${pedidoDeMedidaDelPrimerContacto()}`;
}

/**
 * La segunda mitad de `firstContactReply`: lo que se pide. Sale sola cuando la
 * presentación ya se mandó aparte (con la promo de temporada detrás, 6-nov), y
 * es también el primer pedido de la apertura corta (`services/aperturaCorta.ts`).
 * Una sola línea a propósito: es UNA pregunta con sus dos salidas.
 *
 * Quien tiene la apertura corta (`politica.aperturaCorta`, Competimotor y
 * Mundillantas) conserva SU pedido: es el texto que se midió en su base (73 %
 * dio medida o foto, auditoría del 26-nov; ver `domain/aperturaCorta.ts`) y el
 * checklist v3 es de Depot. Cambiárselo es decisión de ese cliente.
 */
export function pedidoDeMedidaDelPrimerContacto(): string {
  if (politica.aperturaCorta) return PEDIDO_DE_LA_APERTURA_CORTA;
  return textoDeNeumo("pedido_medida") ?? PEDIDO_DE_SIEMPRE;
}

const PEDIDO_DE_SIEMPRE =
  "¿Qué medida de llanta busca? Si no la sabe, mándeme una foto del costado de la llanta o dígame qué carro tiene y yo le ayudo.";

/** Todas las formas en que hoy sale el pedido: la de siempre y las que Neumo esté usando. */
const pedidosEnUso = (): string[] =>
  (politica.aperturaCorta ? [PEDIDO_DE_LA_APERTURA_CORTA] : [PEDIDO_DE_SIEMPRE, ...textosEnUso("pedido_medida")]);

const PEDIDO_DE_LA_APERTURA_CORTA = [
  "Puede mandarme la medida escrita, una foto del costado de la llanta o decirme su vehículo.",
  "",
  "¿Qué medida usa? Ej: 225/65R17",
].join("\n");

/**
 * El saludo fijo SIN el pedido de medida, para cuando el cliente ya escribió
 * otra cosa mientras el saludo salía (auditoría 9-nov-2026, bloque B: 10 chats
 * a los que el bot les pidió la medida que acababan de mandar).
 *
 * Quita el pedido tal como lo escribe `pedidoDeMedidaDelPrimerContacto` (de ahí
 * sale, para que no se desincronicen) y deja lo demás — la presentación sigue
 * valiendo. Devuelve vacío si el bloque era solo el pedido. Desde el 24-dic el
 * pedido va en la MISMA línea que el saludo, así que se quita el texto, no la
 * línea.
 */
export function sinElPedidoDeMedida(texto: string): string {
  const lineasDelPedido = lineasDelPedidoDeMedida();
  return pedidosEnUso()
    // El pedido pegado detrás del saludo, en la misma línea (desde el 24-dic)…
    .reduce((resto, pedido) => resto.split(pedido).join(""), texto)
    // …y el pedido de varias líneas, que `prepararSalida` reparte en bloques.
    .split("\n")
    .filter((linea) => !lineasDelPedido.has(linea.trim()))
    .map((linea) => linea.trimEnd())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** ¿Este bloque trae el pedido de medida (entero, o alguna de sus líneas)? */
export function contieneElPedidoDeMedida(texto: string): boolean {
  if (pedidosEnUso().some((pedido) => texto.includes(pedido))) return true;
  // Una variante de Neumo que ya terminó: todas llevan esta pregunta tal cual.
  if (!politica.aperturaCorta && texto.includes(PREGUNTA_DE_MEDIDA)) return true;
  const lineasDelPedido = lineasDelPedidoDeMedida();
  return texto.split("\n").some((linea) => lineasDelPedido.has(linea.trim()));
}

function lineasDelPedidoDeMedida(): Set<string> {
  return new Set(
    pedidosEnUso().flatMap((pedido) => pedido.split("\n")).map((linea) => linea.trim()).filter(Boolean),
  );
}

// ───────────────────────── R-21: el cliente que ya había escrito ─────────────────────────

/**
 * Lo que se le dice a quien ya había hablado con el negocio y vuelve con un
 * «hola»: no se le presenta el negocio otra vez (checklist v3, R-21).
 */
export const SALUDO_CORTO_AL_QUE_VUELVE = "Hola, qué gusto saludarle de nuevo.";
export const SALUDO_AL_QUE_VUELVE = `${SALUDO_CORTO_AL_QUE_VUELVE} ¿Sigue buscando llantas o necesita otra medida?`;

/**
 * ¿Este cliente ya había hablado con el negocio en una conversación anterior?
 *
 * Mira el último saliente de los ciclos ANTERIORES (`ultimoSalienteDeOtroCiclo`),
 * sin el corte de 12 h de `esClienteQueVuelve`: ese decide si el ciclo nuevo es
 * «la misma visita» (y conserva la ficha); esto decide solo si hay que
 * presentarse, y a quien ya nos conoce no se le presenta el negocio ni a la
 * semana. La única excepción es el `/restart`: su aviso ES pedir que todo
 * empiece de cero, también el saludo.
 */
export function yaHabiaEscritoAntes(
  ultimoSalienteDeOtroCiclo: { content: string | null } | null | undefined,
): boolean {
  if (!ultimoSalienteDeOtroCiclo) return false;
  return (ultimoSalienteDeOtroCiclo.content ?? "").trim() !== MENSAJE_DE_REINICIO.trim();
}

// ───────────────────────── R-22: el primer mensaje ya trae la medida ─────────────────────────

/** Palabras del saludo y de la cortesía, sueltas, para leer «lo demás» de un mensaje. */
const PALABRAS_DE_SALUDO_Y_RELLENO = new Set(
  [...SALUDOS, ...RELLENO].flatMap((frase) => frase.replace(/\+/g, "").split(" ")),
);

/** Palabras que acompañan a una medida sin agregarle nada: «la medida», «rin», «aro». */
const PALABRAS_DE_LA_MEDIDA = new Set(["medida", "medidas", "numero", "numeros", "r", "zr", "rin", "aro", "x", "en", "ando", "buscando"]);

const esPalabraSinDato = (palabra: string) =>
  PALABRAS_SIN_DATO.has(palabra) || PALABRAS_DE_SALUDO_Y_RELLENO.has(palabra) || PALABRAS_DE_LA_MEDIDA.has(palabra)
  || /^hola+$|^holi+$/.test(palabra);

/** Una pieza escrita de la medida: «225», «70r16», «225x70x16», «p225», «r16». */
const TROZO_DE_MEDIDA = /^(?:p|lt)?\d+(?:(?:x|r|zr)\d+)*$|^(?:r|zr)\d+$/;

/**
 * ¿El mensaje es SOLO una medida completa (con o sin saludo y con o sin un
 * pedido genérico de precio alrededor)? Devuelve la medida bien escrita
 * («225/70R16») o null.
 *
 * «hola necesito 225/70R16», «buenas tardes precio de llantas 225 70 16»,
 * «2257016» → la medida. Con cualquier otra cosa encima —una cantidad («4
 * llantas 225/70R16»), una marca, el vehículo, dos medidas, una pregunta por la
 * ubicación— devuelve null y el turno le toca al vendedor, que sabe
 * aprovecharla. Es la forma conservadora de equivocarse, la misma de
 * `isGenericFirstContact`.
 */
export function medidaSolaDelPrimerMensaje(texto: string): string | null {
  if (extractFlotationSizes(texto).length) return null;
  const medidas = extractTireSizes(texto);
  if (medidas.length !== 1) return null;
  const [medida] = medidas;
  if (medida.aspect === null || !Number.isInteger(medida.rim)) return null;
  const palabras = normalizar(texto).split(" ").filter(Boolean);
  const conNumero = palabras.filter((p) => /\d/.test(p));
  if (!conNumero.every((p) => TROZO_DE_MEDIDA.test(p))) return null;
  // Los dígitos del mensaje son exactamente los de la medida: un «4» de
  // cantidad, un año o un segundo número lo sacan de esta ruta.
  const digitos = conNumero.join("").replace(/\D/g, "");
  if (digitos !== `${medida.width}${medida.aspect}${medida.rim}`) return null;
  if (!palabras.filter((p) => !/\d/.test(p)).every(esPalabraSinDato)) return null;
  return formatTireSize(medida);
}

/** Lo que encabeza la lámina cuando el primer mensaje ya traía la medida. */
export function introDeOpciones(medida: string): string {
  return `En ${medida} tengo estas opciones:`;
}

/** La ÚNICA pregunta que cierra ese turno. */
export const PREGUNTA_DEL_CARRO = "¿Para qué carro es?";

/** Sin stock en la medida y sin una talla de al lado que le calce: se pregunta el carro. */
export function sinStockPreguntaElCarro(medida: string): string {
  return `En este momento no tengo ${medida}. ¿Qué carro tiene? Le reviso si hay otra medida que le quede bien.`;
}

/**
 * Sin stock en la medida pero con la talla de al lado (R-25): se dice que no
 * hay, cuál es la de al lado y, en una frase, qué cambia. `queCambia` viene de
 * `domain/equivalencia.ts` («es 1 cm más ancha y casi del mismo alto»).
 */
export function sinStockConTallaDeAlLado(medida: string, equivalente: string, queCambia: string): string {
  return `En este momento no tengo ${medida}. La talla de al lado que sí tengo es ${equivalente}: ${queCambia}.`;
}

/** La pregunta que cierra el turno de la talla de al lado. */
export const PREGUNTA_DEL_CARRO_PARA_CONFIRMAR = "¿Para qué carro es? Así le confirmo que le queda bien.";

// ───────────────────────── R-22: la medida incompleta («225 70») ─────────────────────────

/**
 * ¿El mensaje trae media medida métrica —ancho y perfil, sin el aro—? «225 70»,
 * «hola 225/70», «llantas 225x70» → `{ ancho: 225, perfil: 70 }`.
 *
 * Solo cuando no hay NINGUNA medida completa en el mensaje y lo demás no dice
 * nada (saludo, cortesía, «llantas», «precio»). El ancho tiene que parecer un
 * ancho (135 a 355, terminado en 5) y el perfil un perfil (25 a 90, de 5 en 5): un
 * «150 80» de plata no entra. Quien llama decide CUÁNDO vale: solo al abrir la
 * conversación, no como respuesta a «¿qué números van antes del 16?».
 */
export function medidaMetricaIncompleta(texto: string): { ancho: number; perfil: number } | null {
  if (medidaCanonica(texto)) return null;
  const palabras = normalizar(texto).split(" ").filter(Boolean);
  if (!palabras.filter((p) => !/\d/.test(p)).every(esPalabraSinDato)) return null;
  const numeros = palabras.filter((p) => /\d/.test(p)).join(" ");
  const partes = /^(\d{3})\s*x?\s*(\d{2})$/.exec(numeros);
  if (!partes) return null;
  const ancho = Number(partes[1]);
  const perfil = Number(partes[2]);
  if (ancho < 135 || ancho > 355 || ancho % 10 !== 5) return null;
  if (perfil < 25 || perfil > 90 || perfil % 5 !== 0) return null;
  return { ancho, perfil };
}

/**
 * «Me falta un numerito de la medida. ¿Es 225/70R16 o 225/75R16? Si prefiere,
 * mándeme una foto del costado de la llanta.»
 *
 * `candidatas` son las medidas completas que el catálogo sí tiene con ese ancho
 * y ese perfil (las arma `services/primerMensajeConMedida.ts`). Con dos se
 * pregunta cuál; con una, si es esa; sin ninguna, se dice qué número falta.
 */
export function preguntaDeMedidaIncompleta(
  incompleta: { ancho: number; perfil: number },
  candidatas: readonly string[],
): string {
  const foto = "Si prefiere, mándeme una foto del costado de la llanta.";
  const [una, otra] = candidatas;
  if (una && otra) return `Me falta un numerito de la medida. ¿Es ${una} o ${otra}? ${foto}`;
  if (una) return `Me falta un numerito de la medida. ¿Es ${una}? ${foto}`;
  return `Me falta un numerito de la medida: el del aro, el que va después de la R (${incompleta.ancho}/${incompleta.perfil}R__). ¿Me lo dice? ${foto}`;
}
