/**
 * LA OFERTA DE COTIZAR ES UN HECHO, NO UNA LECTURA DEL HISTORIAL.
 *
 * Regla de Manuel (20-oct, revisión del sprint 1 de la auditoría del 19-oct):
 * nada de «qué le ofreció el bot» se recupera parseando lo que el bot escribió
 * turnos atrás. Ese patrón —releer con regex el texto propio— dio los dos
 * lectores de medida y la poda del Guardián, y se rompe con la próxima
 * reescritura del Guardián o del copy.
 *
 * Ahora la oferta se escribe en el momento en que sale, en `metadata.oferta`
 * del mensaje enviado (`services/ofertaVigente.ts`, las tres puertas que
 * guardan salientes: turno, retomada y seguimiento), y el «sí» la lee de ahí.
 *
 * Este archivo es el DUEÑO ÚNICO:
 *  - el tipo del hecho;
 *  - `ofertaEnElTexto`: el ÚNICO lugar con regex, y corre sobre el texto que se
 *    está ENVIANDO, no sobre el historial. Si una puerta ya sabe qué ofreció
 *    (`declarada`), manda lo declarado mientras el texto final siga ofreciendo;
 *  - `ofertaVigente`: el lector del hilo. La oferta muere con una cotización
 *    enviada, con una negativa del cliente o con más de dos mensajes suyos;
 *    un menú se cierra cuando el cliente ya eligió después de él;
 *  - las lecturas del sí contra el hecho (`aceptaLaOferta`, `consienteEsta`).
 *
 * Puro: se prueba sin base y sin modelo.
 */
import {
  codigoDeLoOfrecido, esMenuDeOpciones, nombraElDiseno, ofreceCotizarEn, palabrasDelAcuse, respondeQueSi, seApartoDeLaOferta,
} from "./ofertaAceptada.js";
import { ofrecioCotizarLaUnica } from "./cotizarLaUnica.js";
import { aceptaElAsesor } from "./pideAsesor.js";
import { politica } from "../negocio/politica.js";
import { eligePosicionDelMenu, pidioPrecioOCotizacion, respuestaDePreferencia } from "./salesIntent.js";

export interface OfertaDeCotizar {
  tipo: "oferta_de_cotizar";
  /** «una»: la oferta nombra UNA llanta («¿Se la cotizo?»). «menu»: pide elegir entre varias. */
  clase: "una" | "menu";
  /** La llanta ofrecida (clase «una»), si se sabe. */
  codigo?: string;
  /** Cuántas opciones tenía el menú (clase «menu»). */
  opciones?: number;
  /** La medida de la llanta ofrecida, si la oferta la nombró («¿Le cotizo la X en MEDIDA?»). */
  medida?: string;
  /** La cantidad que el cliente ya dijo, si la hay. */
  cantidad?: number;
  /** La oferta es la de la ÚNICA opción («Es la única que tengo… ¿Se la cotizo?»). */
  unica?: boolean;
  /**
   * El menú se vuelve a preguntar porque el cliente contestó sin elegir («Ok
   * gracias», «Las 4»): la pregunta que TIENE que salir es «¿Cuál le cotizo…?»
   * (la pone `menu_sin_elegir_pregunta_cual`, después del Guardián).
   */
  sinElegir?: boolean;
}

/** Lo que el detector necesita saber de la última lámina para resolver la llanta nombrada. */
export interface OpcionDeLamina {
  codigo: string;
  marca: string;
  diseno: string;
  medida?: string | null;
}

/**
 * ¿El texto que se está ENVIANDO ofrece cotizar? Devuelve el hecho o null.
 *
 * `declarada` es lo que la puerta que armó la oferta ya sabe (el código de la
 * equivalente, las opciones del menú, la cantidad): manda sobre lo detectado si
 * el texto final sigue ofreciendo lo mismo. Si el Guardián o un candado quitó la
 * oferta, no hay hecho aunque se haya declarado.
 */
export function ofertaEnElTexto(
  texto: string | null | undefined,
  lamina: readonly OpcionDeLamina[],
  declarada?: OfertaDeCotizar | null,
  /** Marca y diseño de la llanta declarada, si no está en la lámina (la puerta la busca por código). */
  llantaDeclarada?: { marca: string; diseno: string } | null,
): OfertaDeCotizar | null {
  if (!texto?.trim()) return null;
  let detectada: OfertaDeCotizar | null = null;
  if (esMenuDeOpciones(texto)) {
    const distintas = new Set(lamina.map((o) => o.codigo)).size;
    const opciones = /\bla\s+3\b/i.test(texto) ? 3 : distintas >= 3 && !/\bla\s+1\s+o\s+la\s+2\b/i.test(texto) ? 3 : 2;
    detectada = { tipo: "oferta_de_cotizar", clase: "menu", opciones };
  } else if (ofreceCotizarEn(texto)) {
    const codigo = codigoDeLaPregunta(texto, lamina);
    const medida = codigo ? lamina.find((o) => o.codigo === codigo)?.medida ?? undefined : undefined;
    detectada = {
      tipo: "oferta_de_cotizar",
      clase: "una",
      ...(codigo ? { codigo } : {}),
      ...(medida ? { medida } : {}),
      ...(ofrecioCotizarLaUnica(texto) ? { unica: true } : {}),
    };
  }
  if (!detectada) return null;
  // «¿LE COTIZO 8 LLANTAS KENDA KR29…?» (Competimotor, chat 2605, 9-dic-2026): la
  // cantidad que la oferta nombra es parte del hecho. Sin ella el «sí» cotizaba
  // la cantidad de antes y, al corregir el cliente, el bot cambiaba de llanta.
  if (detectada.clase === "una") {
    const cantidad = cantidadNombradaEnLaOferta(texto);
    if (cantidad) detectada = { ...detectada, cantidad };
  }
  if (declarada && declarada.clase === detectada.clase) {
    const definida = Object.fromEntries(Object.entries(declarada).filter(([, v]) => v !== undefined)) as OfertaDeCotizar;
    // LO DECLARADO NO MANDA SOBRE LA LLANTA QUE EL TEXTO NOMBRA (Competimotor,
    // chats 3274 y 2683, 9-dic-2026). La herramienta declaró la Townhall (o la
    // Maxxis) y el texto que salió ofreció «la WANDA WR9001 AT» (o «la *XBRI
    // FORZA HT2*»): se guardaba el código de la declarada y el «sí» cotizaba una
    // llanta que el cliente nunca vio ofrecida. Si la pregunta de cotizar nombra
    // otra llanta, se queda lo que el texto resolvió (o nada, y la puerta lo busca
    // en el catálogo de la medida).
    if (definida.codigo && (ofreceDosLlantas(texto) || nombraOtraLlanta(texto, definida.codigo, lamina, llantaDeclarada))) {
      const { codigo: _c, medida: _m, ...resto } = definida;
      return { ...detectada, ...resto, ...(detectada.cantidad ? { cantidad: detectada.cantidad } : {}) };
    }
    return { ...detectada, ...definida, ...(detectada.cantidad && !definida.cantidad ? { cantidad: detectada.cantidad } : {}) };
  }
  return detectada;
}

/**
 * El verbo de la pregunta, con sus dos escrituras: «le cotizo» y «quiere que le
 * COTICE» (Mundillantas, chat 2256, 21-dic-2026). Con solo la zeta, «¿Quiere que
 * le cotice la Maxxis MAZ1?» era una pregunta sin nombre: se leía todo el turno,
 * se guardaba la KENDA KR20 que también mencionaba y el «Si» cotizaba esa.
 */
const COTIZAR = /cot[ií][zc]/i;

const NUMEROS_EN_LETRAS: Record<string, number> = { una: 1, uno: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, ocho: 8 };

/** «¿Le cotizo 8 llantas…?», «¿le cotizo las cuatro llantas…?»: la cantidad que nombra la pregunta. */
function cantidadNombradaEnLaOferta(texto: string): number | undefined {
  const m = /cot[ií][zc]\w*\s+(?:las\s+|unas\s+)?(\d{1,2}|una|uno|dos|tres|cuatro|cinco|seis|ocho)\s+llantas?\b/i.exec(texto);
  if (!m) return undefined;
  const n = /^\d+$/.test(m[1]) ? Number(m[1]) : NUMEROS_EN_LETRAS[m[1].toLowerCase()];
  return n && n >= 1 && n <= 12 ? n : undefined;
}

/** La última línea del texto que ofrece cotizar («¿Le cotizo la *XBRI FORZA HT2*?»). */
function lineaDeLaPregunta(texto: string): string {
  const lineas = texto.split(/\n/).filter((l) => COTIZAR.test(l));
  return lineas[lineas.length - 1] ?? "";
}

/**
 * «¿Le cotizo la DURUN RT02 o prefiere la KENDA KR608?» (Competimotor, chat
 * 2391, 9-dic-2026): la pregunta nombra DOS llantas. Un «sí» no dice cuál, así
 * que el hecho no guarda ningún código (antes se guardaba la segunda y el «Si»
 * cotizó la Kenda).
 */
export function ofreceDosLlantas(texto: string): boolean {
  const pregunta = lineaDeLaPregunta(texto ?? "");
  const desde = pregunta.search(COTIZAR);
  return desde >= 0 && /\bo\s+(?:prefiere|mejor|quiere|la|el|las|los)\b/i.test(pregunta.slice(desde));
}

/**
 * EL TEXTO QUE NOMBRA LA LLANTA OFRECIDA: la pregunta de cotizar, si nombra una
 * llanta; si no («¿Se la cotizo?»), todo el turno. Competimotor, chat 2683
 * (9-dic-2026): el turno hablaba de la MAXXIS que el cliente rechazó y cerraba
 * con «¿Le cotizo la *XBRI FORZA HT2*?»; leyendo todo el turno, el hecho guardó
 * la Maxxis. La usa también la puerta que busca la llanta en el catálogo.
 */
export function textoDeLaOferta(texto: string | null | undefined): string {
  const t = texto ?? "";
  return nombreEnLaPregunta(t).length ? lineaDeLaPregunta(t) : t;
}

/**
 * «¿Se la cotizo?» sin nombre, en un turno que nombra OTRA llanta de la medida
 * además de la resuelta (la lámina solo conoce las tres que mostró): no se sabe
 * cuál ofrece y el hecho no elige por el cliente.
 */
export function elTurnoNombraOtra(texto: string, codigo: string, deLaMedida: readonly OpcionDeLamina[]): boolean {
  if (nombreEnLaPregunta(texto).length) return false;
  const resuelta = deLaMedida.find((o) => o.codigo === codigo);
  if (!resuelta) return false;
  // «WILDPEAK A/T TRAIL» también dice «WILDPEAK A/T»: una parte de su nombre no es otra llanta.
  return deLaMedida.some((o) => !nombraElDiseno(resuelta.diseno, o.diseno) && nombraElDiseno(texto, o.diseno));
}

function codigoDeLaPregunta(texto: string, lamina: readonly OpcionDeLamina[]): string | null {
  if (ofreceDosLlantas(texto)) return null;
  const nombre = nombreEnLaPregunta(texto);
  if (!nombre.length) return codigoDeLoOfrecido(texto, lamina);
  const enLaPregunta = codigoDeLoOfrecido(lineaDeLaPregunta(texto), lamina);
  if (enLaPregunta) return enLaPregunta;
  // La pregunta nombra solo la marca («¿Le cotizo la Falken?»): vale lo que
  // resuelve el turno si es de esa marca.
  const enElTurno = codigoDeLoOfrecido(texto, lamina);
  const suya = enElTurno ? lamina.find((o) => o.codigo === enElTurno) : undefined;
  return suya && nombre.includes(suya.marca.toUpperCase()) ? enElTurno : null;
}

const PALABRAS_QUE_NO_SON_LLANTA = new Set([
  "le", "la", "las", "lo", "se", "me", "el", "los", "una", "un", "en", "de", "con", "para", "y", "o",
  "llanta", "llantas", "aro", "medida", "cotizo", "cotice", "que", "vea", "total", "precio", "juego",
]);

/** Las palabras con forma de nombre de llanta (mayúscula o letras con números) de la pregunta de cotizar. */
function nombreEnLaPregunta(texto: string): string[] {
  const lineas = texto.split(/\n/).filter((l) => COTIZAR.test(l));
  const linea = lineas[lineas.length - 1];
  if (!linea) return [];
  const desde = linea.search(COTIZAR);
  const pregunta = linea.slice(desde).split("?")[0].replace(/^cot[ií][zc]\w*/i, "");
  return pregunta
    .replace(/\b\d{3}\s*[/x]\s*\d{2}(?:[.,]\d+)?\s*[a-z]*\s*r?\s*\d{2}(?:[.,]5)?\b|\b\d{2}x\d{1,2}[.,]?\d*\s*r?\s*\d{2}\b/gi, " ")
    .replace(/[*_~¿?¡!.,;:()😊]/g, " ")
    .split(/\s+/)
    .filter((p) => p && !PALABRAS_QUE_NO_SON_LLANTA.has(p.toLowerCase()))
    .filter((p) => /^[A-ZÁÉÍÓÚÑ]/.test(p) || (/\d/.test(p) && /[a-z]/i.test(p)))
    .map((p) => p.toUpperCase());
}

/**
 * ¿La pregunta de cotizar nombra una llanta que NO es la declarada? Sin nombre
 * («¿Se la cotizo?») no: manda lo declarado. Con nombre, basta que una palabra
 * sea de la marca o el diseño declarados para que sea ella.
 */
function nombraOtraLlanta(
  texto: string,
  codigoDeclarado: string,
  lamina: readonly OpcionDeLamina[],
  llantaDeclarada?: { marca: string; diseno: string } | null,
): boolean {
  const resuelto = codigoDeLaPregunta(texto, lamina);
  if (resuelto) return resuelto !== codigoDeclarado;
  const declarada = lamina.find((o) => o.codigo === codigoDeclarado) ?? llantaDeclarada;
  if (!declarada) return false;
  const nombre = nombreEnLaPregunta(texto);
  if (!nombre.length) return false;
  const suyas = new Set(`${declarada.marca} ${declarada.diseno}`.toUpperCase().split(/[\s/]+/).filter((p) => p.length >= 2));
  return !nombre.some((p) => suyas.has(p) || [...suyas].some((s) => s.length >= 4 && (p.includes(s) || s.includes(p) && p.length >= 4)));
}

/**
 * En qué bloque del turno va el hecho: el ÚLTIMO que, solo, ofrece cotizar (la
 * pregunta). Si el envío se corta después de él —el cliente escribió de nuevo,
 * Meta rechazó—, la oferta que el cliente SÍ leyó queda guardada; si se corta
 * antes, no hay hecho, porque no la leyó (revisión final, 21-oct). Sin ningún
 * bloque que ofrezca solo (la oferta repartida), va en el último.
 */
export function bloqueDeLaOferta(bloques: readonly string[]): number {
  for (let i = bloques.length - 1; i >= 0; i--) {
    if (ofertaEnElTexto(bloques[i], [])) return i;
  }
  return bloques.length - 1;
}

/** Una fila del hilo, como sale de `messages` (el orden es viejo → nuevo). */
export interface FilaDelHilo {
  role: string;
  content: unknown;
  metadata?: Record<string, unknown> | null;
  /**
   * Quién la escribió. El asesor (ecos de `wa/echoes.ts`, el panel) se guarda
   * con `role='assistant'` y `author_kind='owner'`: el role no alcanza. Sin el
   * campo (filas armadas a mano) se asume el bot.
   */
  author_kind?: string | null;
  /** `note` = nota interna: no le habla al cliente. */
  type?: string | null;
}

export interface OfertaLeida {
  oferta: OfertaDeCotizar | null;
  /**
   * «hecho»: el hilo tiene salientes con el hecho guardado (aunque ninguno vigente).
   * «respaldo»: ninguna fila del tramo trae el hecho —hilo anterior al deploy—;
   * quien llama cae a la lectura vieja del texto y lo deja en el log.
   */
  fuente: "hecho" | "respaldo";
  /** Mensajes del cliente entre la oferta y el turno actual (0 = la oferta fue el último turno del bot). */
  turnosAtras: number;
}

/**
 * La oferta de cotizar vigente en el hilo, leída del HECHO guardado.
 *
 * Los mensajes del cliente del final son el turno que se está evaluando y no
 * cuentan. Hacia atrás: una cotización enviada (la pieza `quote`) mata la
 * oferta; una negativa del cliente también; con más de dos mensajes suyos en el
 * medio, la oferta ya es vieja. Un menú se cierra si el cliente ya eligió
 * después de él («La 2») aunque el bot no haya podido cotizar.
 */
export function ofertaVigente(hilo: readonly FilaDelHilo[]): OfertaLeida {
  let fin = hilo.length - 1;
  while (fin >= 0 && hilo[fin].role === "user") fin--;
  let clientesEnMedio = 0;
  let yaEligio = false;
  let hayHecho = false;
  // Una fila del bot SIN la clave (anterior al deploy) dentro del tramo: si no
  // aparece una oferta guardada, la respuesta la tiene el respaldo. Si no, un
  // hilo abierto el día del deploy —oferta vieja sin hecho, un turno nuevo sin
  // oferta, y el «Si»— perdía la oferta (simulador, 20-oct, chat 27992).
  let filaSinHecho = false;
  const fuenteSinOferta = (): OfertaLeida["fuente"] => (hayHecho && !filaSinHecho ? "hecho" : "respaldo");
  for (let i = fin; i >= 0 && clientesEnMedio <= 2; i--) {
    const fila = hilo[i];
    const texto = typeof fila.content === "string" ? fila.content : "";
    if (fila.role === "user") {
      if (seApartoDeLaOferta(texto)) return { oferta: null, fuente: fuenteSinOferta(), turnosAtras: clientesEnMedio };
      if (respuestaDePreferencia(texto) !== null || eligePosicionDelMenu(texto)) yaEligio = true;
      clientesEnMedio += 1;
      continue;
    }
    if (fila.role !== "assistant") continue;
    // Lo que no escribió el bot —el asesor, el sistema— y las notas internas no
    // son hecho ni «sin hecho»: no cuentan (revisión ronda 2, 20-oct). Si no,
    // un mensaje del asesor volvía «mixto» el hilo y el respaldo leía su texto
    // como si fuera una oferta del bot.
    if ((fila.author_kind && fila.author_kind !== "bot") || fila.type === "note") continue;
    const metadata = fila.metadata ?? {};
    // La cotización enviada es un hecho de la pieza (`piece: "quote"`, que ya
    // guardaban las cotizaciones antes de este cambio), no una lectura del texto.
    if (metadata.piece === "quote") {
      return { oferta: null, fuente: "hecho", turnosAtras: clientesEnMedio };
    }
    // «¿Le agendo una cita?» (2.º seguimiento de Competimotor) es lo último que
    // se le ofreció: el «sí» contesta ESA pregunta, no la oferta de cotizar de
    // antes (F-06 / P2: el «sí» cotizaba antes de preguntar el día).
    if (politica.casosSueltosF06 && metadata.ofrece_cita === true) {
      return { oferta: null, fuente: "hecho", turnosAtras: clientesEnMedio };
    }
    if (!("oferta" in metadata)) {
      // Las piezas (lámina, cotización) nunca llevan la clave: no cuentan.
      if (!("piece" in metadata)) filaSinHecho = true;
      continue;
    }
    hayHecho = true;
    const oferta = metadata.oferta as OfertaDeCotizar | null;
    if (!oferta || oferta.tipo !== "oferta_de_cotizar") continue;
    // El mismo turno que ENTREGÓ la cotización no deja una oferta viva, aunque
    // su cierre suene a oferta: la pieza `quote` de ese turno manda. PERO solo si la
    // cotización es lo más nuevo: si entre ella y la oferta el bot mandó una lámina de
    // opciones (`piece: "options"`), la oferta es posterior y sigue viva. Chat 39601
    // (9-nov): cotización → lámina → «¿Le cotizo la 1, la 2 o la 3?» → «Dos por fa»; la
    // cotización de antes mataba el menú y «Dos» ya no contestaba nada.
    for (let j = i - 1; j >= 0 && hilo[j].role !== "user"; j--) {
      if (hilo[j].role !== "assistant") continue;
      const pieza = (hilo[j].metadata ?? {}).piece;
      if (pieza === "options") break;
      if (pieza === "quote") return { oferta: null, fuente: "hecho", turnosAtras: clientesEnMedio };
    }
    if (oferta.clase === "menu" && yaEligio) return { oferta: null, fuente: "hecho", turnosAtras: clientesEnMedio };
    return { oferta, fuente: "hecho", turnosAtras: clientesEnMedio };
  }
  return { oferta: null, fuente: fuenteSinOferta(), turnosAtras: clientesEnMedio };
}

/**
 * Un sí que no deja dudas: trae «sí», «dale», «claro», «listo» o el verbo de
 * cotizar. «Ok» o «gracias» solos son acuse de lo último que se dijo, y si
 * entre la oferta y este mensaje hubo otra respuesta del bot, no se puede
 * asumir que contestan la oferta vieja.
 */
export function esSiFuerte(mensajeDelCliente: string): boolean {
  if (!respondeQueSi(mensajeDelCliente)) return false;
  return palabrasDelAcuse(mensajeDelCliente).some((p) =>
    /^(?:si|sip|dale|dele|claro|listo|deuna|hagale|hagalo|hagala|perfecto|obvio|exacto|las|el|esa|ese)$/.test(p) || /^coti[cz]/.test(p));
}

/**
 * ¿El mensaje acepta la oferta de UNA llanta del hecho?
 *
 * Pegado a la oferta (`turnosAtras` 0) vale cualquier sí, también el acuse
 * («Gracias» a «¿Se la cotizo?», conv 11070) y el «Precio por favor» a la
 * única. Con otra respuesta en el medio, solo el sí fuerte.
 */
export function aceptaLaOferta(leida: OfertaLeida, mensajeDelCliente: string): boolean {
  const oferta = leida.oferta;
  if (!oferta || oferta.clase !== "una") return false;
  // «XQ NECESITO LAS 4 LLANTAS» ES COMPRARLA (F-06 / N3, chat 1456; 1258 «Si /
  // Deseó 4»): a la oferta de UNA llanta, pedir la cantidad es aceptarla. Sin
  // esto el cliente recibió cuatro veces «¿Le cotizo…?». Solo Competimotor.
  if (politica.casosSueltosF06 && leida.turnosAtras <= 1 && pideCantidadDeLaOfrecida(mensajeDelCliente)) return true;
  if (leida.turnosAtras === 0) {
    return respondeQueSi(mensajeDelCliente) || siConPrecioOFoto(mensajeDelCliente)
      || (politica.casosSueltosF06 === true && respondeComoPaga(mensajeDelCliente))
      || (Boolean(oferta.unica) && mensajeDelCliente.length <= 60
        && !/\?[^?]*\?|,\s*y\b/.test(mensajeDelCliente) && pidioPrecioOCotizacion(mensajeDelCliente));
  }
  return esSiFuerte(mensajeDelCliente);
}

const normalizarSi = (t: string) => t.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "")
  .replace(/[¿?¡!.,;:]/g, " ").replace(/(\p{L})\1{2,}/gu, "$1").replace(/\bsi+\b/g, "si").replace(/\s+/g, " ").trim();

const PIDE_PRECIO = /^(?:y\s+)?(?:(?:en\s+)?cuanto\s+(?:sale|salen|cuesta|cuestan|esta|estan|seria|serian|me\s+sale|me\s+salen|es)|(?:el\s+|y\s+el\s+)?precio|valor)(?:\s+(?:las?|los?|cada\s+una|por\s+favor|porfa|todo|total))*$/;
const PIDE_FOTO = /^(?:y\s+)?(?:(?:me\s+)?(?:envia|envie|manda|mande|pasa|pase|envias|mandas|regala|regale)\s+)?(?:una\s+|la\s+|unas\s+)?fotos?(?:\s+de\s+(?:la|las|esa|esas)\s+llantas?)?(?:\s+(?:por\s+favor|porfa))?$/;

/**
 * «Esa son», «Si / Cuánto salen», «Si y foto de la llanta» (Mundillantas 281,
 * Competimotor 2979 y 2391, 9-dic-2026): a la oferta de UNA llanta, un sí con
 * una pregunta del precio o un pedido de foto sigue siendo un sí. Antes el
 * resto del mensaje lo volvía «otra cosa», la cotización se bloqueaba y el
 * Guardián volvía a preguntar «¿Se la cotizo?». Un «pero», otra medida u otra
 * pregunta no entran: eso lo contesta el agente.
 */
export function siConPrecioOFoto(mensajeDelCliente: string): boolean {
  const n = normalizarSi(mensajeDelCliente ?? "");
  if (!n || /\bpero\b|\bno\b/.test(n)) return false;
  if (/^(?:si\s+)?(?:esa|esas|ese|esos)\s+(?:son|es|mismas?|mismos?)(?:\s+(?:por\s+favor|porfa|gracias))?$/.test(n)) return true;
  const m = /^(si|sip|ok|dale|claro|listo|bueno|ya)\b\s*(?:por\s+favor\s*|porfa\s*)?(.*)$/.exec(n);
  if (!m) return false;
  const resto = m[2].replace(/^y\s+/, "").trim();
  if (!resto) return false;
  return PIDE_PRECIO.test(resto) || PIDE_FOTO.test(resto);
}

/**
 * «Efectivo» a «¿Se la cotizo?» (Competimotor, chat 2934, 9-dic-2026): decir cómo
 * va a pagar la llanta ofrecida es comprarla. Antes el bot contestaba los precios
 * por pago de OTRA llanta (la cotizada antes). Solo el medio de pago, nada más.
 */
export function respondeComoPaga(mensajeDelCliente: string): boolean {
  return /^(?:(?:si|ok|dale)\s+)?(?:(?:en|con|por|de)\s+)?(?:efectivo|transferencia|tarjeta|contado)(?:\s+(?:por\s+favor|porfa|gracias))?$/.test(normalizarSi(mensajeDelCliente ?? ""));
}

/** El sí trae además un pedido de foto: lo atiende el agente (autorizado a cotizar) para no perder la foto. */
export function siConPedidoDeFoto(mensajeDelCliente: string): boolean {
  return siConPrecioOFoto(mensajeDelCliente) && /\bfotos?\b/.test(normalizarSi(mensajeDelCliente ?? ""));
}

/**
 * «Necesito las 4», «Deseo 4», «quiero las cuatro», «me llevo 2», «las 4»: el
 * cliente dice cuántas de ESA quiere. Una línea del mensaje basta («Y ese es el
 * precio tope…» + «Xq necesito las 4 llantas»), salvo que esa línea pregunte.
 */
export function pideCantidadDeLaOfrecida(mensajeDelCliente: string): boolean {
  return (mensajeDelCliente ?? "").split(/\n/).some((linea) => {
    const n = linea.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[.,!¡]/g, " ").replace(/\s+/g, " ").trim();
    if (!n || n.includes("?")) return false;
    return /^(?:(?:si|ok|dale|listo|claro|ya)\s+)?(?:(?:x\s*q|porque|por\s+que|pq)\s+)?(?:necesito|quiero|deseo|dame|deme|me\s+llevo|llevo|me\s+da|seria[n]?)\s+(?:las\s+|unas\s+)?(?:[1-8]|dos|tres|cuatro|seis|ocho)(?:\s+llantas?)?(?:\s+(?:de\s+esas?|por\s+favor|porfa|gracias))*$/.test(n)
      || /^(?:si\s+)?las\s+(?:4|cuatro)(?:\s+llantas?)?$/.test(n);
  });
}

/** Opciones del menú abierto según el hecho; 0 si no hay menú vigente. */
export function opcionesDelMenuAbierto(leida: OfertaLeida): number {
  return leida.oferta?.clase === "menu" ? leida.oferta.opciones ?? 3 : 0;
}

/**
 * ¿El sí consiente ESTA llanta? Para la equivalente de otra medida y para el
 * cambio de marca: la oferta vigente tiene que haber nombrado esta llanta (por
 * código, o por la medida si no se resolvió el código) y el cliente decir que sí.
 */
export function consienteEsta(
  leida: OfertaLeida,
  producto: { codigo: string; medida?: string | null },
  mensajeDelCliente: string,
): boolean {
  const oferta = leida.oferta;
  if (!oferta || oferta.clase !== "una") return false;
  const pelar = (m: string) => m.toLowerCase().replace(/[\s\-/x×r*]/g, "");
  const esEsta = oferta.codigo
    ? oferta.codigo === producto.codigo
    : Boolean(oferta.medida && producto.medida && pelar(oferta.medida) === pelar(producto.medida));
  return esEsta && aceptaLaOferta(leida, mensajeDelCliente);
}

/** El hecho para el Guardián: lo mismo que leen el agente y los candados. */
export function hechoDeOfertaVigente(leida: OfertaLeida, nombre?: string | null): string | null {
  const oferta = leida.oferta;
  if (!oferta) return null;
  if (oferta.clase === "menu") {
    return `OFERTA VIGENTE (hecho guardado al enviarla): un MENÚ de ${oferta.opciones ?? 3} opciones para que el cliente elija cuál cotizar. Un acuse o una cantidad no eligen ninguna.`;
  }
  const llanta = nombre ? `la *${nombre}*${oferta.medida ? ` en ${oferta.medida}` : ""}` : "UNA llanta";
  return `OFERTA VIGENTE (hecho guardado al enviarla): el bot ofreció cotizar ${llanta}${leida.turnosAtras ? ` (hace ${leida.turnosAtras} mensaje(s) del cliente)` : ""}. Un sí del cliente acepta ESA llanta y nada más.`;
}

/**
 * ¿El texto que SALE ofrece agendar la visita? («¿Le agendo una cita?», 2.º
 * seguimiento de Competimotor). Solo con `politica.casosSueltosF06`.
 */
export function ofreceCita(textoQueSeEnvia: string | null | undefined): boolean {
  if (!politica.casosSueltosF06) return false;
  return /¿\s*le\s+agendo\s+(?:una\s+)?cita\b|¿\s*le\s+separo\s+(?:una\s+)?cita\b|¿\s*agendamos\s+(?:una\s+)?cita\b/i.test(textoQueSeEnvia ?? "");
}

/**
 * ¿El último turno del bot llevó el hecho `ofrece_cita`? `filas` son los
 * mensajes del chat del más nuevo al más viejo (entrantes y del bot): se saltan
 * los entrantes del turno actual y se mira solo el turno del bot anterior.
 * Se lee de la metadata, nunca del texto (F-06, revisión final).
 */
export function turnoDelBotOfrecioCita(filas: readonly { direction: string; cita: boolean | null }[]): boolean {
  let i = 0;
  while (i < filas.length && filas[i].direction === "inbound") i++;
  for (; i < filas.length && filas[i].direction !== "inbound"; i++) if (filas[i].cita) return true;
  return false;
}

/**
 * «SÍ» A «¿LE AGENDO UNA CITA?» (2.º seguimiento de Competimotor): un sí a
 * secas (el mismo lector que `aceptaElAsesor`) al turno que ofreció la cita, sin
 * visita registrada, se contesta con la pregunta del día. «Sí, mañana» no es un
 * sí a secas: lo registra el camino de la visita. Solo con `casosSueltosF06`.
 */
export function aceptaLaCita(
  mensajeDelCliente: string,
  filas: readonly { direction: string; cita: boolean | null }[],
  visitaRegistrada: boolean,
): boolean {
  if (!politica.casosSueltosF06 || visitaRegistrada) return false;
  return aceptaElAsesor(mensajeDelCliente, turnoDelBotOfrecioCita(filas));
}

/**
 * Tras «¿Le agendo una cita?», el mensaje del cliente responde al DÍA: «sí,
 * mañana» registra la visita como si le hubiéramos preguntado el día. Solo
 * con `casosSueltosF06`.
 */
export function respondeALaCita(filas: readonly { direction: string; cita: boolean | null }[]): boolean {
  return politica.casosSueltosF06 === true && turnoDelBotOfrecioCita(filas);
}
