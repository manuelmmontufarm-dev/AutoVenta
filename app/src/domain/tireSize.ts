/**
 * Parser de medidas de llanta.
 *
 * No existe librería npm para esto (investigado jul-2026); implementación
 * propia inspirada en el diseño de Gan4x4/tyresize (PHP) y los regex
 * tolerantes de ricilandolt/tires_tgcode — solo ideas, no código (sin licencia).
 *
 * Acepta lo que la gente escribe por WhatsApp:
 *   "185/65R14"  "185/65 R14"  "185 65 14"  "185-65-14"  "185/65-14"
 *   "185 R14"    "185R14"      "LT265/70R17"  "P205/55ZR16"
 *   "265/70/16"  ← la forma con TRES barras, la más común en Ecuador
 *   "265/70 Rin17"  "265/70 rin 17"  "265 aro 16"  ← «rin» y «aro» en Ecuador
 */

export interface TireSize {
  /** Ancho de sección en mm (ej. 185). */
  width: number;
  /** Perfil / relación de aspecto en % (ej. 65). Null en medidas tipo "185 R14". */
  aspect: number | null;
  /** Diámetro del aro en pulgadas (ej. 14). */
  rim: number;
}

// Rangos reales del mercado — todo lo que caiga fuera se descarta para no
// confundir números de teléfono, precios o fechas con medidas.
const WIDTH_MIN = 125;
const WIDTH_MAX = 445;
const ASPECT_MIN = 25;
const ASPECT_MAX = 90;
const RIM_MIN = 10;
const RIM_MAX = 24.5;

/**
 * EL ARO DE CAMIÓN TERMINA EN MEDIO: 17.5, 19.5, 22.5 y 24.5 (22-dic-2026).
 *
 * Todos los patrones leían el aro como dos cifras, así que «215/75R17.5» quedaba
 * en 215/75R17 —una llanta que no existe para ese camión— y con esa medida se
 * buscó, se ofrecieron equivalentes de aro 17 y se escribieron los seguimientos
 * (Competimotor 4843; Mundillantas 1581 y 1756, «275 80R22.5»). Es la única
 * definición: quien busque un aro en un texto la importa, no la reescribe.
 *
 * Con coma puede ser una cantidad («225/65R17,5 llantas»): ahí el aro es 17.
 */
const ARO_CON_MEDIO = String.raw`(?:1[79]|2[24])(?:\.5(?!\d)|,5(?!\d|\s*(?:llant|unid|neum|cauch)))`;
const MEDIO_RE = new RegExp(String.raw`(?<!\d)${ARO_CON_MEDIO}`, "g");
/** «275 80R22.5» → «275 80R22»: para quien lee cantidades y vería un 5 suelto. */
export const sinElMedioDelAro = (texto: string): string => texto.replace(MEDIO_RE, (aro) => aro.slice(0, 2));
/** El aro dentro de una medida: con medio, o dos cifras cualesquiera (el rango lo valida quien lee). */
const ARO = String.raw`(?:${ARO_CON_MEDIO}|\d{2})`;
/** El aro suelto en un texto, ya acotado a los que existen (12 a 24.5). */
export const ARO_SUELTO = String.raw`(?:${ARO_CON_MEDIO}|1[2-9]|2[0-4])`;
/** «17,5» → 17.5. */
export const leerAro = (texto: string): number => Number(texto.replace(",", "."));
/** ¿Es un aro de camión (terminado en medio)? */
export const esAroDeCamion = (aro: number): boolean => !Number.isInteger(aro);
/** El aro escrito en una etiqueta de medida («275/80R22.5» → «22.5»), para mostrarlo. */
export const aroDeLaEtiqueta = (etiqueta: string | null | undefined): string | null =>
  etiqueta?.match(/R(\d{2}(?:\.5)?)/i)?.[1] ?? null;

// (?<!\d) evita partir números largos ("0991855514" no debe dar 185/55R14... sí
// podría — por eso además validamos rangos y múltiplos de 5 en width/aspect).
// Grupos: 1=prefijo LT/P, 2=ancho, 3=perfil (opcional), 4=aro.
//
// El separador del ARO acepta tres cosas que antes no:
//  · la BARRA — «265/70/16», la forma en que más gente escribe la medida aquí;
//  · «RIN» y «ARO» — «265/70 Rin17», «265 aro 16», como se dice en Ecuador.
// Las tres se vieron en chats reales del 11 y 13-ago, y en los tres casos la
// medida del cliente no se guardó como hecho de la conversación. Los rangos y
// el múltiplo de 5 siguen filtrando lo que no es una medida: una fecha como
// «05/08/16» no pasa porque el ancho pide 3 dígitos.
// El separador es UNO O MÁS caracteres y admite la coma, el paréntesis y la
// equis: la gente escribe «175//70 R13», «235,75r15», «235)75/15» y
// «315x75R16» (los cuatro, chats del 9 y 10-sep-2026). Y detrás de la R del
// aro puede venir otra barra —«215/65R/16»— porque se escribe de memoria y el
// dedo repite el separador.
//
// Y la familia 3 de la auditoría del 19-oct: «255 / 45 R.20» (el punto tras
// la R), «205_45_16» y «205 _ 55 rin _ 17» (guion bajo), «195:55;15» (dos
// puntos y punto y coma), «225*70*16» (asterisco) y «235 × 75 rn 15» («rn»
// por rin). Ninguna se leía: la ficha la llenaba la herramienta con lo que
// entendió el modelo, y el bot creía que la medida la había deducido él y se
// la volvía a pedir al cliente (chats 27418, 25063, 28149, 27920, 28076, 27352).
//
// La equis también antes del aro: «205 x55. X16» y «205x55x16» (Competimotor,
// chat 3810, 9-dic-2026). La medida no se leía, y después de que el cliente
// eligió «la 2» el bot le volvió a pedir que confirmara la medida.
const TIRE_RE = new RegExp(
  String.raw`(?<!\d)(LT|P)?\s*(\d{3})(?:\s*[/.,\-\s)x×_:;*]+\s*(\d{2}))?\s*(?:Z?R\s*[/\-.]?\s*|(?:RIN|ARO|RON|RIM|RN)[\s_.,:]*|[-.,/\s)_:;*x×]+\s*(?:Z?R|RIN|ARO|RON|RIM|RN)?[\s_.,:]*[/\-]?\s*)(${ARO})(?!\d)`,
  "gi",
);

/**
 * EL PERFIL PEGADO AL ARO: «245/7516» es 245/75R16 (chat 29418, 17-oct).
 *
 * Solo con barra entre el ancho y el bloque de cuatro cifras: con un espacio,
 * «0998 185 6514» —un teléfono— se leería como 185/65R14.
 */
const PERFIL_PEGADO_AL_ARO_RE = new RegExp(
  String.raw`(?<![\d/])(\d{3})\s*\/\s*(\d{2})(${ARO})(?![\d/])`,
  "g",
);

/**
 * ANCHO Y PERFIL PEGADOS, CON LA R: «23575r15» es 235/75R15.
 *
 * Conv 469 de Competimotor (20-nov-2026, 11:34): «Llantas 23575r15 / Tipo
 * pantaneras». La medida no se leyó, la ficha quedó sin medida y el candado
 * `medidaNoDada` le prohibió al bot buscar 235/75R15 porque «el cliente solo
 * dio el aro»: buscó por aro, no encontró M/T y negó un stock que había.
 *
 * La R (o «rin»/«aro») es el ancla obligatoria: cinco cifras seguidas de otras
 * dos sin ella pueden ser un teléfono o un código.
 */
const ANCHO_Y_PERFIL_PEGADOS_RE = new RegExp(
  String.raw`(?<![\d/.,$])(\d{3})(\d{2})\s*(?:Z?R|RIN|ARO)\s*[/\-]?\s*(${ARO})(?!\d)`,
  "gi",
);

/**
 * TODO PEGADO, SIN UN SOLO SEPARADOR: «2055516 la mas varata q tenga, son 4».
 *
 * Pruebas del 23-dic-2026 contra el bot de otra llantera: el de ellos leyó
 * 205/55R16 y el nuestro no. El modelo la adivinaba, pero la ficha quedaba sin
 * medida y el bot se la volvía a pedir a quien acababa de escribirla.
 *
 * Siete cifras sueltas también son un teléfono fijo de Quito, así que se exige:
 *  · exactamente siete (o «205 5516»), sin otra cifra al lado: ni el celular
 *    «0992055516» ni una cédula contienen una medida;
 *  · ancho, perfil y aro que existan (múltiplos de 5, aro 12 a 24);
 *  · que nada delante diga que es otra cosa («mi teléfono es…», «cotización…», «$»).
 */
const TODO_PEGADO_RE = /(?<![\d$.,\/#+-])(?<!\d\s)([1-3]\d[05])\s?([2-9][05])(1[2-9]|2[0-4])(?![\d\/-])(?![.,]\d)(?!\s\d{3,})/g;
const NO_ES_MEDIDA_RE =
  /(?:tel[eé]?fono|\btel[eé]?f?\b|celular|\bcel\b|whats\w*|ll[aá]m\w*|\bmarc[aou]\w*\s+al|c[eé]dula|\bruc\b|\bc[oó]d(?:igo)?\b|cotizaci[oó]n|factura|\borden\b|cuenta|\bplaca\b|\bcot-?|(?:mi|el|al)\s+n[uú]mero)[^\n\d]{0,20}$/i;

/** Las medidas escritas con las siete cifras pegadas, con su posición en el texto. */
function medidasPegadas(text: string): { indice: number; largo: number; size: TireSize }[] {
  const salida: { indice: number; largo: number; size: TireSize }[] = [];
  for (const m of text.matchAll(TODO_PEGADO_RE)) {
    const [width, aspect, rim] = [Number(m[1]), Number(m[2]), Number(m[3])];
    const indice = m.index ?? 0;
    if (!isValid(width, aspect, rim) || NO_ES_MEDIDA_RE.test(text.slice(Math.max(0, indice - 40), indice))) continue;
    salida.push({ indice, largo: m[0].length, size: { width, aspect, rim } });
  }
  return salida;
}

/**
 * EL ARO PRIMERO Y SIN PALABRA: «tienen en 15 195 65 o 70» (chat 28854).
 *
 * Aro, ancho de tres cifras y perfil, separados por espacios. Va al final de
 * todo: si cualquier otra forma leyó algo, manda esa. Sin `$`, punto ni coma
 * pegados, para no leer precios.
 */
const ARO_PRIMERO_RE = /(?<![\d.,$])(1[2-9]|2[0-4])\s+(\d{3})\s+(\d{2})(?![\d.,])/g;

/**
 * LA MEDIDA CON PALABRAS EN EL MEDIO: «245/ 70 para camioneta R 16».
 *
 * Conv 18666, 10-sep. El ancho y el perfil van juntos, después el cliente
 * explica para qué la quiere, y al final el aro. `TIRE_RE` exige que entre el
 * perfil y el aro solo haya separadores, así que ese mensaje no traía medida y
 * salió el cierre «necesito la medida exacta» a quien acababa de escribirla.
 *
 * Se exige la R (o «rin»/«aro») delante del aro: sin esa ancla, cualquier par
 * de números con una frase en medio pasaría por medida.
 */
const MEDIDA_CON_PALABRAS_RE = new RegExp(
  String.raw`(?<!\d)(\d{3})\s*[/.,\-\s)]+\s*(\d{2})\s*[^\d]{1,24}?(?:Z?R|RIN|ARO)\s*[/\-]?\s*(${ARO})(?!\d)`,
  "gi",
);

/**
 * EL PERFIL QUE LLEGA DESPUÉS DEL ARO: «225R15/75» es 225/75R15.
 *
 * Conv 17647, 9-sep: «Por favor la 225R15/75 TRINGLER». `TIRE_RE` leyó
 * «225R15» —una medida válida, sin perfil— y el «/75» quedó suelto. El bot
 * dijo que no tenía esa medida y le ofreció la KENDA KR601 225/75R15, que era
 * justo la suya, presentada como «equivalente».
 *
 * Corre ANTES que `TIRE_RE` porque su match es más largo y más específico. El
 * separador se limita a barra o guion: con un espacio, «205R16 65» sería
 * indistinguible de una medida seguida de un número cualquiera.
 */
const PERFIL_DESPUES_DEL_ARO_RE = new RegExp(
  String.raw`(?<!\d)(\d{3})\s*Z?R\s*(${ARO})\s*[/\-]\s*(\d{2})(?!\d)`,
  "gi",
);

function isValid(width: number, aspect: number | null, rim: number): boolean {
  if (width < WIDTH_MIN || width > WIDTH_MAX || width % 5 !== 0) return false;
  if (aspect !== null && (aspect < ASPECT_MIN || aspect > ASPECT_MAX || aspect % 5 !== 0)) {
    return false;
  }
  if (rim < RIM_MIN || rim > RIM_MAX) return false;
  return true;
}

/**
 * UN PRECIO NO ES UNA MEDIDA (chat 26218, 13-oct-2026).
 *
 * «Yo iría por la FALKEN ZIEX CT60 A/S — $245.11 c/u» se leyó como la medida
 * «245R11»: el candado de equivalencias la juzgó «de otro aro», le cambió la
 * frase por «No tengo una que le calce de verdad…» y el cliente recibió en el
 * mismo mensaje una equivalente y la negación de que la hubiera. Una cifra con
 * «$» delante, o con centavos y «c/u», «usd» o «con IVA» detrás, es plata.
 *
 * Se tapa con espacios, igual que `enmascararMedidas`: las posiciones del
 * resto del texto no se mueven.
 */
const PRECIO_RE =
  /\$\s*\d{1,5}(?:[.,]\d{1,2})?|\b\d{1,5}[.,]\d{2}\s*(?:c\/u|usd|d[oó]lares|con\s+iva)/gi;

function sinPrecios(text: string): string {
  return text.replace(PRECIO_RE, (m) => " ".repeat(m.length));
}

/** Extrae TODAS las medidas válidas de un texto libre. */
export function extractTireSizes(textoConPrecios: string): TireSize[] {
  const text = sinPrecios(textoConPrecios);
  const sizes: TireSize[] = [];
  const agregar = (width: number, aspect: number | null, rim: number): void => {
    if (!isValid(width, aspect, rim)) return;
    if (sizes.some((s) => s.width === width && s.aspect === aspect && s.rim === rim)) return;
    sizes.push({ width, aspect, rim });
  };
  // El perfil colgado del final va primero: su match contiene al de TIRE_RE.
  for (const m of text.matchAll(PERFIL_DESPUES_DEL_ARO_RE)) {
    agregar(Number(m[1]), Number(m[3]), leerAro(m[2]));
  }
  if (sizes.length === 0) {
    for (const match of text.matchAll(TIRE_RE)) {
      agregar(
        Number(match[2]),
        match[3] !== undefined ? Number(match[3]) : null,
        leerAro(match[4]),
      );
    }
  }
  if (sizes.length === 0) {
    for (const m of text.matchAll(PERFIL_PEGADO_AL_ARO_RE)) {
      agregar(Number(m[1]), Number(m[2]), leerAro(m[3]));
    }
  }
  if (sizes.length === 0) {
    for (const m of text.matchAll(ANCHO_Y_PERFIL_PEGADOS_RE)) {
      agregar(Number(m[1]), Number(m[2]), leerAro(m[3]));
    }
  }
  if (sizes.length === 0) {
    for (const m of text.matchAll(MEDIDA_CON_PALABRAS_RE)) {
      agregar(Number(m[1]), Number(m[2]), leerAro(m[3]));
    }
  }
  if (sizes.length === 0) {
    const barajada = extractShuffledSize(text);
    if (barajada) sizes.push(barajada);
  }
  if (sizes.length === 0) {
    for (const m of text.matchAll(ARO_PRIMERO_RE)) {
      agregar(Number(m[2]), Number(m[3]), Number(m[1]));
    }
  }
  // Siempre, no solo si nada más leyó: «2 de 205/55r16 y 2 de 2657016».
  for (const { size } of medidasPegadas(text)) agregar(size.width, size.aspect, size.rim);
  return sizes;
}

/**
 * «Rin 14 60 195» — ancho, perfil y aro en cualquier orden, con rin/aro
 * marcando cuál es el aro.
 *
 * Conv valle, 1-sep: «Rin 14 60 195 doble propósito». El regex canónico pide
 * el ancho (3 dígitos) primero, así que devolvía vacío; el bot buscó por aro
 * 14 y cotizó 215/75R14. La palabra rin/aro es el ancla: sin ella no se
 * baraja, para no inventar medidas de un teléfono o una fecha.
 *
 * La «R» sola también ancla, y se acepta pegada a la palabra anterior: conv
 * 17707, 9-sep, «Me interesa llantasR15/275/35». Ahí el aro venía primero y de
 * todo el mensaje solo se leyó «15», con lo que salieron llantas de turismo de
 * una medida que nadie pidió. El ancla suelta no basta por sí sola para
 * inventar nada: hacen falta además un ancho y un perfil válidos en el resto
 * del texto, y uno solo de cada uno.
 */
function extractShuffledSize(text: string): TireSize | null {
  const n = text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
  // «rin,15,75,215» (chat 29259): la coma, el punto o el guion bajo separan
  // la palabra del número igual que un espacio; y «rn15» es rin (chat 27352).
  const rin = n.match(new RegExp(String.raw`\b(?:rin|aro|ron|rim|rn)[\s.,:_]*(${ARO})\b`))
    ?? n.match(new RegExp(String.raw`r\s*(${ARO})(?!\d)`));
  if (!rin) return null;
  const rim = leerAro(rin[1]);
  if (rim < RIM_MIN || rim > RIM_MAX) return null;
  const resto: number[] = [];
  const re = /(?<!\d)(\d{2,3})(?!\d)/g;
  const desde = rin.index ?? 0;
  const hasta = desde + rin[0].length;
  for (const m of n.matchAll(re)) {
    if (m.index >= desde && m.index < hasta) continue;
    resto.push(Number(m[1]));
  }
  const widths = resto.filter((x) => x >= WIDTH_MIN && x <= WIDTH_MAX && x % 5 === 0);
  const aspects = resto.filter((x) => x >= ASPECT_MIN && x <= ASPECT_MAX && x % 5 === 0 && x !== rim);
  if (widths.length !== 1) return null;
  const width = widths[0];
  const perfil = aspects.filter((x) => x !== width);
  if (perfil.length !== 1) return null;
  const aspect = perfil[0];
  if (!isValid(width, aspect, rim)) return null;
  return { width, aspect, rim };
}

/**
 * EL TEXTO CON LAS MEDIDAS TAPADAS, para quien busca otros números en él.
 *
 * Una medida es un número con la misma forma que cualquier otro, y quien lea
 * el texto buscando cantidades la va a contar: «quiero 265/65R17» le daba 265
 * llantas al detector de cantidades grandes (ver `domain/cantidadGrande.ts`).
 * El único que sabe qué es una medida es este archivo —con sus rangos y sus
 * múltiplos de 5—, así que la respuesta se da acá y no se reimplementa afuera.
 *
 * Se tapa con espacios y no se borra: las posiciones del resto del texto no se
 * mueven, y dos palabras que estaban separadas no quedan pegadas.
 */
export function enmascararMedidas(text: string): string {
  const tapar = (dentro: string, re: RegExp, valido: (m: RegExpMatchArray) => boolean): string => {
    let salida = dentro;
    for (const m of dentro.matchAll(re)) {
      if (m.index === undefined || !valido(m)) continue;
      salida =
        salida.slice(0, m.index) + " ".repeat(m[0].length) + salida.slice(m.index + m[0].length);
    }
    return salida;
  };
  // Las flotación PRIMERO: «33 * 12.5 rin 15» contiene un «12.5 rin 15» que la
  // convencional leería como 12.50R15, y taparla después dejaría medio número
  // suelto para el que venga a contar llantas.
  let conPegadas = text;
  for (const { indice, largo } of medidasPegadas(text)) {
    conPegadas = conPegadas.slice(0, indice) + " ".repeat(largo) + conPegadas.slice(indice + largo);
  }
  let limpio = tapar(conPegadas, RIM_FIRST_FLOTATION_RE, (m) => {
    const rim = Number(m[1]);
    const diameter = Number(m[2].replace(",", "."));
    const section = anchoDeFlotacionConDecimal(m[3], m[4]);
    return flotacionValida(diameter, section, rim);
  });
  limpio = tapar(limpio, FLOTATION_TEXT_RE, (m) => {
    const diameter = Number(m[1].replace(",", "."));
    const section = anchoDeFlotacion(m[2] ?? m[3]);
    return flotacionValida(diameter, section, Number(m[4]));
  });
  limpio = tapar(limpio, RIM_LAST_FLOTATION_RE, (m) =>
    flotacionValida(Number(m[1]), anchoDeFlotacionConDecimal(m[2], m[3]), Number(m[4])),
  );
  limpio = tapar(limpio, PERFIL_DESPUES_DEL_ARO_RE, (m) =>
    isValid(Number(m[1]), Number(m[3]), leerAro(m[2])),
  );
  limpio = tapar(limpio, TIRE_RE, (m) =>
    isValid(Number(m[2]), m[3] !== undefined ? Number(m[3]) : null, leerAro(m[4])),
  );
  limpio = tapar(limpio, PERFIL_PEGADO_AL_ARO_RE, (m) =>
    isValid(Number(m[1]), Number(m[2]), leerAro(m[3])),
  );
  limpio = tapar(limpio, MEDIDA_CON_PALABRAS_RE, (m) =>
    isValid(Number(m[1]), Number(m[2]), leerAro(m[3])),
  );
  limpio = tapar(limpio, ARO_PRIMERO_RE, (m) =>
    isValid(Number(m[2]), Number(m[3]), Number(m[1])),
  );
  return tapar(limpio, CONVENTIONAL_RE, (m) => convencionalDe(m) !== null);
}

/** Parsea un texto que debería ser UNA medida. Null si no se reconoce. */
export function parseTireSize(text: string): TireSize | null {
  const sizes = extractTireSizes(text);
  return sizes.length === 1 ? sizes[0] : null;
}

/** Formato canónico: "185/65R14" o "185R14" (sin perfil). */
export function formatTireSize(size: TireSize): string {
  return size.aspect !== null
    ? `${size.width}/${size.aspect}R${size.rim}`
    : `${size.width}R${size.rim}`;
}

/** Igualdad de medidas (el catálogo puede tener perfil null vs explícito). */
export function sameSize(a: TireSize, b: TireSize): boolean {
  return a.width === b.width && a.aspect === b.aspect && a.rim === b.rim;
}

/**
 * Medida de flotación tal como la escribe la gente: "30x9.5r15", "31X10.50R15".
 *
 * Van aparte de las métricas porque no tienen perfil en % — son pulgadas:
 * diámetro exterior × ancho de sección, sobre el aro. Muy usadas en camioneta
 * y 4x4 en Ecuador, y hasta ahora el bot no las reconocía en absoluto.
 */
export interface FlotationSize {
  /** Diámetro exterior en pulgadas (ej. 30). */
  diameter: number;
  /** Ancho de sección en pulgadas (ej. 9.5). */
  section: number;
  /** Aro en pulgadas (ej. 15). */
  rim: number;
}

// El separador admite `*` además de `x`: el catálogo de Depot trae la MISMA
// llanta escrita de las dos formas («30X9.5R15LT» y «30*9.50R15LT»), y con
// solo `x` la variante del asterisco quedaba sin medida — invisible a toda
// búsqueda por medida aunque estuviera en stock (medido 14-ago sobre los 385
// SKUs reales: 6 familias afectadas, incluidas las 35*12.50R17 y R20).
// El ancho acepta hasta 4 dígitos para leer «33X1250R20», que es 33X12.50R20
// escrito sin punto.
// El aro también se dice con palabras —«32x10.50 Rin 15», «33 * 12.5 rin 15»,
// «37 12.50 rin 20»—, igual que en las métricas. Este lector no lo sabía, y
// esa es la causa de la cotización equivocada del 10-sep (conv 18821: la
// 32x10.50R15 salió como KENDA KR29 215/75R15 por $726.83) y del «no me
// aparece stock» de la conv 18535 con seis unidades en bodega.
//
// El diámetro admite un decimal («30.5/10/R15», conv 17707) y el separador con
// el ancho admite la barra. Nada de esto puede morder una medida métrica: el
// diámetro son DOS dígitos y el lookbehind impide empezar en mitad de un
// número, así que «205/55R16» nunca entra por aquí.
//
// Cuando el separador es un espacio o un guion, el ancho tiene que traer
// decimales: «37 12.50 rin 20» es una flotación, pero «195 50 15» es métrica y
// no puede confundirse con una.
//
// Y el aro también puede venir tras una equis: «31x10.50x15» (conv 23250,
// 25-sep, por audio). Sin eso el mensaje no traía medida, el modelo llamó
// `buscar_llanta` como métrica de ancho 0, y la ficha quedó en «0R15» con un
// «no me aparece stock» para una llanta que Depot tenía en tres modelos.
const FLOTATION_TEXT_RE =
  /(?<!\d)(\d{2}(?:[.,]\d)?)\s*(?:[xX*×/]\s*(\d{1,4}(?:[.,]\d{1,2})?)|[-\s]\s*(\d{1,2}[.,]\d{1,2}))\s*(?:Z?R\s*|(?:RIN|ARO|RON|RIM)\s*|[-/\sxX*×]\s*(?:Z?R|RIN|ARO|RON|RIM)?\s*)(\d{2})(?!\d)/gi;

/**
 * Flotación con el decimal escrito como un número más y el aro al final:
 *   «31-10-50- Rin 15», «31 10 50 rin 15», «31x10x50 aro 15».
 *
 * Conv 23250, 25-sep: con «31-10-50- Rin 15 para camino en piedra» el bot
 * mandó la lámina del aro 15 (235/75R15, 30X9.5R15, 215/75R15) y pidió la
 * medida del costado a quien acababa de escribirla.
 *
 * Es la hermana de `RIM_FIRST_FLOTATION_RE` con el aro detrás, y por eso tiene
 * las mismas dos anclas: la palabra rin/aro (nada de R suelta, que con tres
 * números sueltos es demasiado poco) y el decimal limitado a 50 o 5 —todas
 * las flotaciones del mercado van en .50—, para que tres números cualesquiera
 * seguidos de un aro no se vuelvan una medida.
 */
const RIM_LAST_FLOTATION_RE =
  /(?<![\d.,])(\d{2})\s*[-xX*×\s]\s*(\d{1,2})\s*[-xX.,\s]\s*(50|5)(?!\d)[\s\-/]*(?:RIN|ARO|RON|RIM)\s*(\d{2})(?!\d)/gi;

/**
 * Flotación manuscrita con el aro adelante:
 *   «Rin 15 31 x 10.50», «rin 15 la 31x10x50», «Rin 15 31 10 50».
 *
 * `rin/aro` es el ancla obligatoria que permite reconstruir el punto decimal
 * sin confundir «195 50 15» (métrica) con pulgadas.
 */
const RIM_FIRST_FLOTATION_RE =
  /(?<!\d)(?:RIN|ARO|RON|RIM)\s*(\d{2})(?!\d)[^\d]{0,12}?(\d{2}(?:[.,]\d)?)(?!\d)\s*(?:[xX*×/\-]\s*)?(\d{1,2})(?:\s*(?:[.,xX]|\s)\s*(\d{1,2}))?(?!\d)/gi;

/**
 * El decimal separado con una barra o un asterisco: «31/10/50/15» (Mundillantas
 * 2356, 21-dic-2026) y «33×12*50R18» (Competimotor 4657, 14-dic). Solo «50» y
 * con el diámetro y el aro en rango: no hay métrica que empiece en dos dígitos.
 */
const DECIMAL_CON_BARRA_RE =
  /(?<![\d.,/$])(\d{2})\s*[xX*×/]\s*(\d{1,2})\s*[xX*×/]\s*50(?!\d)[\s\-/]*(?:Z?R|RIN|ARO|RON|RIM)?\s*(\d{2})(?![\d/])/gi;

/** «R15 *35*12.50» (Competimotor 4646, 14-dic): el aro adelante con la R sola; exige la equis y el decimal. */
const R_PRIMERO_FLOTATION_RE =
  /(?<![\w/])R\s?(\d{2})(?!\d)[^\d\n]{0,4}(\d{2})\s*[xX*×]\s*(\d{1,2}[.,]\d{1,2})(?!\d)(?!\s*[-/xX*×]?\s*(?:Z?R|RIN|ARO|RON|RIM)\s*\d)/gi;

/** Rangos reales de una flotación; fuera de esto es otro número. */
function flotacionValida(diameter: number, section: number, rim: number): boolean {
  return (
    diameter >= 26 && diameter <= 44
    && section >= 6 && section <= 20
    && rim >= 12 && rim <= 24
  );
}

/** «1250» → 12.5. Sin punto, los dos últimos dígitos son los decimales. */
function anchoDeFlotacion(crudo: string): number {
  const limpio = crudo.replace(",", ".");
  if (limpio.includes(".")) return Number(limpio);
  const entero = Number(limpio);
  return limpio.length >= 3 ? entero / 100 : entero;
}

function anchoDeFlotacionConDecimal(base: string, decimal?: string): number {
  return decimal ? Number(`${base}.${decimal}`) : Number(base.replace(",", "."));
}

/** Extrae medidas de flotación de texto libre. */
export function extractFlotationSizes(text: string): FlotationSize[] {
  const out: FlotationSize[] = [];
  const agregar = (diameter: number, section: number, rim: number): void => {
    if (!flotacionValida(diameter, section, rim)) return;
    if (out.some((s) => s.diameter === diameter && s.section === section && s.rim === rim)) return;
    out.push({ diameter, section, rim });
  };
  for (const m of text.matchAll(RIM_FIRST_FLOTATION_RE)) {
    agregar(
      Number(m[2].replace(",", ".")),
      anchoDeFlotacionConDecimal(m[3], m[4]),
      Number(m[1]),
    );
  }
  for (const m of text.matchAll(FLOTATION_TEXT_RE)) {
    const diameter = Number(m[1].replace(",", "."));
    const section = anchoDeFlotacion(m[2] ?? m[3]);
    const rim = Number(m[4]);
    agregar(diameter, section, rim);
  }
  if (out.length === 0) {
    for (const m of text.matchAll(RIM_LAST_FLOTATION_RE)) {
      agregar(Number(m[1]), anchoDeFlotacionConDecimal(m[2], m[3]), Number(m[4]));
    }
    for (const m of text.matchAll(DECIMAL_CON_BARRA_RE)) agregar(Number(m[1]), Number(`${m[2]}.5`), Number(m[3]));
    for (const m of text.matchAll(R_PRIMERO_FLOTATION_RE)) agregar(Number(m[2]), Number(m[3].replace(",", ".")), Number(m[1]));
  }
  return out;
}

/**
 * TEXTO → MEDIDA CANÓNICA. El único dueño de esa traducción.
 *
 * Métrica primero, después flotación, después la convencional de camión —el
 * mismo orden en que se lee el nombre de un producto del catálogo—, y la
 * etiqueta sale siempre de los mismos tres formateadores. Así «31x10.50x15»
 * que escribe el cliente, «31X10.50R15LT» que trae Contífico y lo que se
 * guarda en `conversations.tire_size` son la MISMA llave: «31X10.5R15».
 *
 * Null si el texto no trae ninguna medida legible.
 */
export function medidaCanonica(text: string): string | null {
  return medidasCanonicas(text)[0] ?? null;
}

/**
 * TODAS las medidas de un texto, con la misma lectura que `medidaCanonica`:
 * métricas y flotación, y la convencional de camión solo si no hubo ninguna
 * de las otras (dentro de «33 12.50 15» hay un «12.50 15» que no es una
 * 12.50R15). Es lo que leen «¿qué medidas escribió el cliente?» y la ficha:
 * un solo lector, para que las dos preguntas no vuelvan a contestar distinto
 * (familia 3, auditoría del 19-oct).
 */
export function medidasCanonicas(text: string): string[] {
  const out = [
    ...extractTireSizes(text).map(formatTireSize),
    ...extractFlotationSizes(text).map(formatFlotationSize),
  ];
  if (!out.length) out.push(...extractConventionalSizes(text).map(formatConventionalSize));
  return out;
}

/**
 * ¿SE PUEDE GUARDAR ESTA ETIQUETA COMO LA MEDIDA DE LA CONVERSACIÓN?
 *
 * Devuelve la etiqueta canonizada, o null si no es una medida. Existe por
 * «0R15» (conv 23250 y 22421): `buscar_llanta` guardaba lo que armaba con los
 * argumentos del modelo —ancho 0, aro 15— sin volver a leerlo, y la ficha
 * quedó con basura que los seguimientos le repetían al cliente («Ya tengo su
 * medida 0R15»). Una medida que no se puede volver a leer no se guarda.
 */
export function medidaGuardable(label: string | null | undefined): string | null {
  if (!label) return null;
  return medidaCanonica(label);
}

/**
 * LA FLOTACIÓN A LA QUE LE FALTA EL ANCHO: «MT 30.5 r15», «llantas 33 rin 15».
 *
 * Conv 18677, 10-sep: «¿Dispone llantas MT 30.5 r15?». El diámetro y el aro
 * están, el ancho no. Hasta hoy ese mensaje no era una medida para nadie, así
 * que el detector de aro se quedaba con el 15 y la ruta del aro mandó una
 * KENDA KR29 215/75R15 —una métrica de 27,7 pulgadas de diámetro— diciendo
 * «es la única que tengo para lo que me pidió».
 *
 * Devolver el pedazo que sí se entendió es lo que permite preguntar bien:
 * «¿es 30x9.50R15 o 30x10.50R15?», en vez de adivinar o de pedir la medida
 * entera otra vez.
 */
export function flotacionIncompleta(text: string): { diameter: number; rim: number } | null {
  if (extractFlotationSizes(text).length) return null;
  const n = text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
  const m = n.match(new RegExp(String.raw`(?<!\d)(\d{2}(?:[.,]\d)?)\s*(?:[-/\s]\s*)?(?:r|rin|aro|ron|rim)\s*(${ARO})(?!\d)`, "i"));
  if (!m) return null;
  // «325/30R21» (simulador mundillantas, 21-nov): el «30 R21» tiene delante un
  // ancho métrico de tres dígitos, así que es el perfil de una métrica, no el
  // diámetro de una flotación a la que le falta el ancho.
  const antes = n.slice(0, m.index).match(/(?<!\d)(\d{3})\s*[/.,\-x×*\s]\s*$/i);
  if (antes && Number(antes[1]) >= WIDTH_MIN && Number(antes[1]) <= WIDTH_MAX) return null;
  const diameter = Number(m[1].replace(",", "."));
  const rim = leerAro(m[2]);
  // Un diámetro entero de dos dígitos puede ser cualquier cosa («son 30 r15»
  // dicho de un precio). Se exige que NO sea también un perfil creíble: por
  // debajo de 26 no hay flotación, y 26–44 está fuera del rango de perfiles.
  if (diameter < 26 || diameter > 44) return null;
  if (rim < RIM_MIN || rim > RIM_MAX) return null;
  return { diameter, rim };
}

/** Dos anchos posibles delante del aro: «200 x 175 R16». */
const DOS_ANCHOS_RE = new RegExp(String.raw`(?<!\d)(\d{3})\s*[x×*\s]\s*(\d{3})\s*(?:z?r|rin|aro)\s*(${ARO})(?!\d)`, "i");
/** Perfil (dos dígitos) + aro, sin ancho delante: «65 R 17». */
const SOLO_PERFIL_RE = new RegExp(String.raw`(?<![\d/])(\d{2})\s*(?:[-/\s]\s*)?(?:z?r|rin|aro)\s*(${ARO})(?!\d)`, "i");
/** La forma de una medida completa, exista o no el perfil: «185/64 R15». */
const CON_FORMA_RE = new RegExp(String.raw`(?<!\d)(\d{3})\s*[/.,\-\s)]+\s*(\d{2})\s*(?:z?r|rin|aro)?\s*[/\-]?\s*(${ARO})(?!\d)`, "i");

/**
 * ¿EL CLIENTE ESTÁ ESCRIBIENDO UNA MEDIDA QUE NO SE PUEDE RESOLVER?
 *
 * Tres formas, las tres de chats de esta semana:
 *  · le falta el ancho — «65 R 17» (conv 17668) o «MT 30.5 r15» (conv 18677);
 *  · el perfil no existe — «185/64 R15» (conv 18468: no hay perfiles 64, y el
 *    bot lo trató como medida real «sin stock»);
 *  · hay dos anchos posibles — «200 x 175 R16» (conv 18204).
 *
 * Los tres casos terminaron igual: el bot afirmó algo sobre una medida que
 * nadie había confirmado. Con esto, quien pregunta puede pedir la aclaración
 * en vez de adivinar.
 */
export function medidaIncompleta(text: string): boolean {
  const n = text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
  // Los dos anchos se miran ANTES de intentar leer la medida: «200 x 175 R16»
  // sí tiene dentro una medida legible (175R16) y quedarse con ella es
  // justamente el error de la conv 18204.
  const dosAnchosAntes = n.match(DOS_ANCHOS_RE);
  if (dosAnchosAntes) {
    const rim = leerAro(dosAnchosAntes[3]);
    const anchos = [Number(dosAnchosAntes[1]), Number(dosAnchosAntes[2])]
      .filter((w) => w >= WIDTH_MIN && w <= WIDTH_MAX);
    if (anchos.length >= 1 && rim >= RIM_MIN && rim <= RIM_MAX) return true;
  }
  if (extractTireSizes(text).length || extractFlotationSizes(text).length) return false;
  if (extractConventionalSizes(text).length) return false;
  if (flotacionIncompleta(text)) return true;
  // Perfil (dos dígitos en rango) + aro, sin ancho delante: «65 R 17».
  const soloPerfil = n.match(SOLO_PERFIL_RE);
  if (soloPerfil) {
    const perfil = Number(soloPerfil[1]);
    const rim = leerAro(soloPerfil[2]);
    if (perfil >= ASPECT_MIN && perfil <= ASPECT_MAX && rim >= RIM_MIN && rim <= RIM_MAX) return true;
  }
  // Ancho + perfil + aro con la forma correcta pero un valor imposible:
  // «185/64 R15». Se mira aparte de `isValid` para distinguir «no es una
  // medida» de «es una medida mal escrita».
  const conForma = n.match(CON_FORMA_RE);
  if (conForma) {
    const [width, aspect, rim] = [Number(conForma[1]), Number(conForma[2]), leerAro(conForma[3])];
    if (
      width >= WIDTH_MIN && width <= WIDTH_MAX
      && rim >= RIM_MIN && rim <= RIM_MAX
      && aspect >= ASPECT_MIN && aspect <= ASPECT_MAX
    ) return true;
  }
  return false;
}

/**
 * Medida CONVENCIONAL de camión liviano: «7.00R15», «6.50R16», «7.50R16».
 *
 * El ancho va en pulgadas con decimales y no hay perfil. Son las KR12 de
 * Kenda que Depot vende para camión: sin este parser quedaban con medida
 * `null` y el bot respondía «no tenemos» a un cliente que preguntaba por algo
 * que está en bodega.
 *
 * El lookbehind evita comerse el ancho de una flotación («30*9.50R15» no es
 * una 9.50R15): quien llama debe probar flotación primero, y este regex
 * además se niega a empezar justo después de una x/asterisco.
 */
export interface ConventionalSize {
  /** Ancho en pulgadas, ej. 7 para 7.00R15. */
  width: number;
  rim: number;
}

// Dos formas: la de siempre, con los dos decimales y aro entero («7.00R15»), y
// la de camión con aro de medio, donde el ancho se escribe como venga («11R22.5»,
// «9.5R17.5», «12-22.5»). La segunda exige la R, el guion o la barra: con «rin»,
// «12 rin 22.5» son doce llantas, no una medida. La barra entró el 22-dic-2026
// («5.50/13 para carga», Competimotor 5308); un precio («$12.50/15») no cuenta.
const CONVENTIONAL_RE = new RegExp(
  String.raw`(?<![\d.,])(?<![xX*×$]\s?)(?:(\d{1,2}[.,]\d{2})\s*(?:Z?R\s*|[-/\s]\s*)(\d{2})(?!\d|[.,]5(?!\d))`
    + String.raw`|(?<!\/\s?)(\d{1,2}(?:[.,]\d{1,2})?)\s*(?:Z?R|[-/])\s*(${ARO_CON_MEDIO}))`,
  "gi",
);

function convencionalDe(m: RegExpMatchArray): ConventionalSize | null {
  const width = Number((m[1] ?? m[3]).replace(",", "."));
  const rim = leerAro(m[2] ?? m[4]);
  if (width < (m[1] ? 5 : 7) || width > 14 || rim < 12 || rim > RIM_MAX) return null;
  return { width, rim };
}

export function extractConventionalSizes(text: string): ConventionalSize[] {
  const out: ConventionalSize[] = [];
  for (const m of text.matchAll(CONVENTIONAL_RE)) {
    const medida = convencionalDe(m);
    if (!medida || out.some((s) => s.width === medida.width && s.rim === medida.rim)) continue;
    out.push(medida);
  }
  return out;
}

/** «7.00R15» — con los dos decimales, como se imprime en el flanco. Con aro de medio, sin ellos: «11R22.5». */
export function formatConventionalSize(size: ConventionalSize): string {
  if (esAroDeCamion(size.rim)) return `${size.width}R${size.rim}`;
  return `${size.width.toFixed(2)}R${size.rim}`;
}

/** Forma canónica, sin ceros de más: 30x9.50 y 30x9.5 dan lo mismo. */
export function formatFlotationSize(size: FlotationSize): string {
  return `${size.diameter}X${size.section}R${size.rim}`;
}

/**
 * QUÉ MITAD DE LA MEDIDA FALTA, dicho para que el cliente lo lea.
 *
 * Auditoría del 8 al 11-sep-2026. Cuando el cliente escribe casi toda la
 * medida, pedirle «la medida» entera le hace repetir lo que acaba de mandar —y
 * peor: el bot, sin nada que buscar, terminaba adivinando. Conv 18677: «MT
 * 30.5 r15» → una KENDA KR29 215/75R15 como «la única que tengo para lo que me
 * pidió». Conv 17668: «65 R 17» → cotización de 4 FALKEN ZE310 215/40R17.
 *
 * Devuelve la frase que nombra lo que falta, o null cuando la medida está
 * completa (no hay nada que pedir) o cuando no hay medida en absoluto (eso se
 * pregunta con la guía de siempre).
 */
/**
 * La media medida «perfil + aro, sin ancho» («75  rin 15», «65 R 17»), leída.
 * Null si el texto trae otra cosa. Mismo patrón que la pregunta de abajo: la
 * misma lectura decide qué se pregunta y qué se puede mostrar (conv 23160).
 */
export function perfilYAroSinAncho(text: string): { perfil: number; aro: number } | null {
  if (!medidaIncompleta(text) || flotacionIncompleta(text)) return null;
  const n = text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
  if (/(?<!\d)\d{3}\s*[x×*\s/.,\-)]/.test(n)) return null;
  const m = n.match(SOLO_PERFIL_RE);
  if (!m) return null;
  const perfil = Number(m[1]);
  const aro = leerAro(m[2]);
  if (perfil % 5 !== 0 || perfil < ASPECT_MIN || perfil > ASPECT_MAX || aro < RIM_MIN || aro > RIM_MAX) return null;
  return { perfil, aro };
}

export function loQueFaltaDeLaMedida(text: string): string | null {
  if (!medidaIncompleta(text)) return null;
  const flot = flotacionIncompleta(text);
  if (flot) {
    return `El cliente dio el diámetro *${flot.diameter}* y el aro *${flot.rim}*, pero falta el ANCHO `
      + `(la cifra del medio: 30x**9.50**R15). Pregúntale solo eso, nombrando lo que ya te dio, `
      + `y ofrécele los anchos que existen en ese diámetro si los tienes.`;
  }
  const n = text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
  const dosAnchos = n.match(DOS_ANCHOS_RE);
  if (dosAnchos) {
    return `El cliente escribió DOS números de ancho posibles (*${dosAnchos[1]}* y *${dosAnchos[2]}*) `
      + `para el aro *${dosAnchos[3]}*. Pregúntale cuál de los dos es el ancho de su llanta; no elijas por él.`;
  }
  const perfilRaro = n.match(CON_FORMA_RE);
  if (perfilRaro && Number(perfilRaro[2]) % 5 !== 0) {
    return `La medida que escribió el cliente trae el perfil *${perfilRaro[2]}*, que no existe en el mercado `
      + `(los perfiles van de 5 en 5). Dile que revise el costado y te confirme ese número; no lo redondees tú `
      + `ni le ofrezcas otra medida como si fuera la suya.`;
  }
  const soloPerfil = n.match(SOLO_PERFIL_RE);
  if (soloPerfil) {
    return `El cliente dio el perfil *${soloPerfil[1]}* y el aro *${soloPerfil[2]}*, pero falta el ANCHO `
      + `(el primer número: **205**/65R16). Pregúntale solo eso, nombrando lo que ya te dio.`;
  }
  return null;
}
