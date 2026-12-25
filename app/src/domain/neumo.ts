/**
 * NEUMO · las reglas del organismo que mejora el bot solo (25-dic-2026).
 *
 * Funciones puras: quién recibe qué, cuándo una prueba termina y qué puede
 * decir un texto nuevo. Van en código y no en el prompt de Neumo porque son lo
 * que impide que se engañe o que le prometa algo falso a un cliente. El modelo
 * propone; esto decide. Guía: docs/neumo/README.md.
 */
import { createHash } from "node:crypto";
import { comparar, hayQueFrenar, type Conteo } from "./laboratorio.js";

/** De cada 100 clientes, los que nunca reciben nada de Neumo: contra ellos se mide si de verdad mejoró. */
export const TESTIGO_PERMANENTE = 10;

const soloDigitos = (telefono: string | null | undefined) => (telefono ?? "").replace(/\D/g, "");

/**
 * 0 a 99, estable para un teléfono y una semilla. Con la prueba como semilla,
 * dos pruebas a la vez reparten sin parecerse entre sí ni a la paridad del
 * último dígito, y cada una puede usar todos los chats.
 */
export function grupo(telefono: string | null | undefined, semilla: string): number | null {
  const d = soloDigitos(telefono);
  if (!d) return null;
  return createHash("sha256").update(`${semilla}:${d}`).digest().readUInt32BE(0) % 100;
}

export function esTestigo(telefono: string | null | undefined): boolean {
  const g = grupo(telefono, "neumo:testigo");
  // Sin teléfono no se sabe quién es: recibe lo de siempre.
  return g === null || g < TESTIGO_PERMANENTE;
}

/** Mitad y mitad entre los que no son testigo. */
export function brazoDe(telefono: string | null | undefined, pruebaId: string): "nuevo" | "control" | null {
  if (esTestigo(telefono)) return null;
  return grupo(telefono, pruebaId)! < 50 ? "nuevo" : "control";
}

/**
 * Dos miradas y nada más: a la mitad y al final (O'Brien-Fleming, 5 % en
 * total). Mirar todos los días con la vara de 1,96 encuentra ganadores que no
 * existen; esto deja terminar antes una prueba buena sin ese engaño.
 */
export const Z_A_LA_MITAD = 2.797;
export const Z_AL_FINAL = 1.977;

export type Desenlace = "sigue" | "gana_nuevo" | "gana_control" | "sin_diferencia" | "frenada";

export function desenlace(
  p: { porBrazo: number; vencida: boolean; yaMiroLaMitad: boolean }, nuevo: Conteo, control: Conteo,
): { que: Desenlace; miroLaMitad: boolean; z: number } {
  const { z } = comparar(nuevo, control);
  const n = Math.min(nuevo.n, control.n);
  const fin = (que: Desenlace, miroLaMitad = p.yaMiroLaMitad) => ({ que, miroLaMitad, z });
  if (hayQueFrenar(nuevo, control)) return fin("frenada");
  if (n >= p.porBrazo) return fin(z >= Z_AL_FINAL ? "gana_nuevo" : z <= -Z_AL_FINAL ? "gana_control" : "sin_diferencia");
  if (p.vencida) return fin("sin_diferencia");
  if (!p.yaMiroLaMitad && n >= p.porBrazo / 2) {
    if (z >= Z_A_LA_MITAD) return fin("gana_nuevo", true);
    // A mitad de camino y por debajo del control: seguir solo gasta chats que otra idea puede usar.
    if (z < 0) return fin("sin_diferencia", true);
    return fin("sigue", true);
  }
  return fin("sigue");
}

// ───────────────────────── Lo que Neumo puede tocar ─────────────────────────

export type PalancaId = "pedido_medida" | "invitacion" | "motivo_dia" | "hora_seguimiento" | "texto_seguimiento" | "indicacion";
/**
 * El número que decide cada prueba:
 *  - `cotiza`: pidió cotización en las 48 h siguientes;
 *  - `visita`: dio día de visita en las 72 h siguientes (de lo medido, lo que más se parece a comprar);
 *  - `sin_error`: la revisión del chat, que no sabe a qué grupo pertenece, no encontró un error grave.
 */
export type Medida = "cotiza" | "visita" | "sin_error";
export const HORAS_PARA_CONTAR: Record<Medida, number> = { cotiza: 48, visita: 72, sin_error: 24 };
/** Texto, minutos, o las indicaciones que ya se quedaron. `null` es «lo de siempre». */
export type Valor = string | number | null;

export interface Palanca {
  id: PalancaId;
  nombre: string;
  cuando: string;
  mide: Medida;
  /** Lo que recibe el modelo que diseña: qué es, qué no puede cambiar. */
  guia: string;
  deSiempre: string;
  maximo: number;
  marcadores: readonly string[];
  puedeIrVacio?: boolean;
}

/** La pregunta que leen los detectores del bot: ninguna variante puede cambiarla. */
export const PREGUNTA_DE_MEDIDA = "¿Qué medida de llanta busca?";
export const MINUTOS_DE_SEGUIMIENTO = { min: 60, max: 1260 } as const;

export const PALANCAS: readonly Palanca[] = [
  {
    id: "pedido_medida", nombre: "Cómo pide la medida", cuando: "en el saludo, cuando alguien escribe por primera vez", mide: "cotiza",
    guia: `Es la segunda parte del primer mensaje. Tiene que contener «${PREGUNTA_DE_MEDIDA}» tal cual y ofrecer mandar una foto. Lo que va alrededor es lo que se puede cambiar.`,
    deSiempre: "¿Qué medida de llanta busca? Si no la sabe, mándeme una foto del costado de la llanta o dígame qué carro tiene y yo le ayudo.",
    maximo: 240, marcadores: [],
  },
  {
    id: "invitacion", nombre: "La invitación después de cotizar", cuando: "justo después de mandar la cotización, si todavía no eligió local", mide: "visita",
    guia: "Es la frase que va antes de los mapas y de la pregunta «¿a cuál local le queda mejor ir?», que el código pone solo. No hagas preguntas acá. Vacío = sin invitación.",
    deSiempre: "Puede pasar sin compromiso a verlas y probarlas en su vehículo.",
    maximo: 160, marcadores: [], puedeIrVacio: true,
  },
  {
    id: "motivo_dia", nombre: "El motivo para decir qué día viene", cuando: "cuando ya eligió local y falta el día", mide: "visita",
    guia: "Va pegado detrás de «¿Qué día cree que puede pasar por *Local*?», que el código pone solo. Es la razón para contestar. {ahorro} es el descuento que YA tiene su cotización (puede faltar). No hagas otra pregunta. Vacío = solo la pregunta.",
    deSiempre: "Con ese dato le aviso al asesor y le dejan lista su cotización con {ahorro}.",
    maximo: 180, marcadores: ["{ahorro}"], puedeIrVacio: true,
  },
  {
    id: "hora_seguimiento", nombre: "Cuánto espera para volver a escribir", cuando: "cuando cotizó y el cliente se quedó callado", mide: "visita",
    guia: `Minutos desde el último mensaje del bot hasta el primer recordatorio. Entre ${MINUTOS_DE_SEGUIMIENTO.min} y ${MINUTOS_DE_SEGUIMIENTO.max}; siempre cae dentro del horario de atención y de las 24 h de WhatsApp. Nunca agrega mensajes. Si es muy tarde, el segundo recordatorio ya no cabe y sale uno solo: la prueba compara las dos cosas juntas.`,
    deSiempre: "Lo que dice Ajustes → Seguimientos",
    maximo: 0, marcadores: [],
  },
  {
    id: "texto_seguimiento", nombre: "Qué dice al volver a escribir", cuando: "en el primer recordatorio después de cotizar", mide: "visita",
    guia: "El recordatorio completo, un solo mensaje. {medida} se cambia por la medida (o nada). {pregunta_visita} se cambia por la pregunta del local o del día, según lo que falte. Termina en UNA sola pregunta.",
    deSiempre: "Lo redacta la IA cada vez, preguntando qué le pareció la cotización",
    maximo: 260, marcadores: ["{medida}", "{pregunta_visita}"],
  },
  {
    id: "indicacion", nombre: "Una costumbre nueva para el vendedor", cuando: "en cada respuesta que redacta el bot", mide: "sin_error",
    guia: "Una sola instrucción corta para el vendedor que corrija un error de conversación que se repite (no contestar lo que preguntaron, volver a pedir un dato, enredarse). Sobre CÓMO conversar, nunca sobre reglas del negocio. Explica el porqué en la misma frase.",
    deSiempre: "Sin costumbres agregadas",
    maximo: 280, marcadores: [],
  },
];
export const palanca = (id: PalancaId): Palanca => PALANCAS.find((p) => p.id === id)!;
/** Cuántas costumbres aprendidas conviven: más que eso y el vendedor deja de seguirlas. */
export const MAXIMO_DE_INDICACIONES = 3;

/**
 * Las primeras pruebas, escritas a mano con lo que mostraron los datos y el
 * estudio del sector (docs/neumo/README.md). Así arranca sin gastar IA.
 */
export const PRIMERAS_IDEAS: ReadonlyArray<{ palanca: PalancaId; valor: Exclude<Valor, null>; hipotesis: string; porque: string }> = [
  {
    palanca: "invitacion", valor: "",
    hipotesis: "Si después de cotizar solo pregunto a cuál local le queda mejor ir, más gente termina dando día.",
    porque: "Menos texto alrededor de la única pregunta que importa. Era la prueba del cierre corto que ya estaba planeada.",
  },
  {
    palanca: "hora_seguimiento", valor: 1200,
    hipotesis: "Si le escribo una sola vez, casi un día después, en vez de insistir desde las pocas horas, más gente vuelve.",
    porque: "En carritos abandonados, escribir muy pronto bajó las compras y escribir al día siguiente las subió.",
  },
  {
    palanca: "texto_seguimiento", valor: "📄 Su cotización{medida} sigue lista. Puede pasar a verlas sin compromiso: {pregunta_visita} 😊",
    hipotesis: "Si el recordatorio invita a pasar por el local, en vez de preguntar qué le pareció, más gente da día.",
    porque: "Dar el día de visita es lo que mejor separa a los que compran de los que no.",
  },
  {
    palanca: "pedido_medida", valor: `${PREGUNTA_DE_MEDIDA} Está escrita en el costado, por ejemplo 205/55R16. Si prefiere, mándeme una foto y yo la leo, o dígame qué carro tiene.`,
    hipotesis: "Si le enseño dónde está la medida y cómo se ve, más gente llega a la cotización.",
    porque: "El que no sabe qué buscar se queda callado; un ejemplo le quita la duda.",
  },
  {
    palanca: "motivo_dia", valor: "Así el asesor ya sabe que viene y le atiende apenas llegue.",
    hipotesis: "Si la razón para decir el día es que ya lo van a estar esperando, más gente lo dice.",
    porque: "Las cadenas grandes venden la visita con cita, no la llanta suelta. Acá solo digo lo que ya prometemos: que el asesor le atiende al llegar.",
  },
];

/**
 * Lo que ningún texto de Neumo puede decir: precios, promesas y condiciones las
 * decide Manuel. Se compara SIN TILDES: `\b` no reconoce el borde de «últimas».
 * Prefiere rechazar de más: a Neumo le cuesta pensar otra frase, y una promesa
 * falsa le llega a la mitad de los clientes.
 */
const PROHIBIDO: ReadonlyArray<[RegExp, string]> = [
  [/[$%]|\b(?:dolar|por ciento|precio|cost(?:o|os|ar|aria)\b|cuesta|valor\b|barat|economic|ahorr|plata\b|dinero|pag(?:o|os|a|ar|ue|an)\b|cobr|iva\b|rebaj|baja(?:mos|n|r)\b)/i, "habla de plata o porcentajes"],
  [/\b(?:descuent|promo|ofert|regal|gratis|gratuit|obsequi|cupon|sorte|bono|premio|benefici|especial|inclu(?:y|id)|sin cargo|2x1|3x2|4x3|mejor(?:a|an|ar|amos|aran|aremos|arle|en)\b|aprovech)/i, "ofrece un beneficio"],
  [/\b(?:garanti|cuotas?\b|credito|interes(?:es)?\b|tarjeta|transferencia|efectivo|envi(?:o|os|amos|an|ar)\b|domicilio|entreg|devol|cambi(?:o|os|amos)\b|factur|instal|balance|aline|monta(?:je|mos)|revision|certific|original|homolog)/i, "habla de condiciones del negocio"],
  [/\b(?:stock|disponib|ultimas\b|ultimos (?!mensajes)|ultim[oa] (?:llanta|unidad|pieza|juego|dia|oportunidad)|unidades|se agota|agot|quedan|escas|reserv|apart(?:a|e|o)|separ|guard)/i, "habla de existencias"],
  [/\b(?:lunes|martes|miercoles|jueves|viernes|sabado|domingo|feriado|abrimos|cerramos|abierto|cerrado|hoy|manana|esta semana|fin de semana|horario|minutos|horas?\b)/i, "nombra días u horarios"],
  [/\b(?:venc|expir|caduc|termina|solo por|urgen|apur|antes de que|se pierde|no se quede|ya mismo|rapido)/i, "mete apuro"],
  [/\b(?:turnos?\b|filas?\b|sin espera|no (?:tiene que |va a )?esper|prioridad|preferen|asegur|promet|le tenemos|sin falta)/i, "promete una atención que nadie confirmó"],
  [/https?:|www\.|@|\.com\b/i, "lleva un enlace"],
  [/\b(?:tu|tus|te|ti|tienes|quieres|puedes|buscas|mandame|dime|cuentame|contigo|ven|pasa)\b/i, "tutea al cliente"],
  [/---/, "parte el mensaje en bloques"],
];
const sinTildes = (t: string) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
const EMOJIS = /\p{Extended_Pictographic}/gu;

/** null si se puede probar; si no, la razón en una frase (vuelve al modelo que diseña). */
export function porQueNoSirve(id: PalancaId, valor: unknown): string | null {
  const p = palanca(id);
  if (id === "hora_seguimiento") {
    return Number.isInteger(valor) && (valor as number) >= MINUTOS_DE_SEGUIMIENTO.min && (valor as number) <= MINUTOS_DE_SEGUIMIENTO.max
      ? null : `tiene que ser un número entero entre ${MINUTOS_DE_SEGUIMIENTO.min} y ${MINUTOS_DE_SEGUIMIENTO.max}`;
  }
  if (typeof valor !== "string") return "tiene que ser un texto";
  const t = valor.trim();
  if (!t) return p.puedeIrVacio ? null : "está vacío";
  if (t.length > p.maximo) return `pasa de ${p.maximo} letras`;
  const usados: string[] = t.match(/\{[^}]*\}/g) ?? [];
  const ajeno = usados.find((m) => !p.marcadores.includes(m));
  if (ajeno) return `usa un marcador que no existe: ${ajeno}`;
  // El ejemplo de medida es lo único con números que puede ir, y solo donde se pide la medida.
  const sinPermitido = t.replace(/\{[^}]*\}/g, "").replace(id === "pedido_medida" ? /\b\d{3}\/\d{2}R\d{2}\b/g : /$^/g, "");
  if (/\d/.test(sinPermitido)) return "lleva números";
  for (const [re, motivo] of PROHIBIDO) {
    // Una indicación le habla al bot, no al cliente: ahí el tuteo es normal.
    if (id === "indicacion" && motivo === "tutea al cliente") continue;
    if (re.test(sinTildes(sinPermitido))) return motivo;
  }
  if ((t.match(EMOJIS) ?? []).length > 2) return "lleva más de dos emojis";
  const preguntas = (t.match(/\?/g) ?? []).length + (t.includes("{pregunta_visita}") ? 1 : 0);
  if (id === "pedido_medida") {
    if (!t.includes(PREGUNTA_DE_MEDIDA)) return `le falta «${PREGUNTA_DE_MEDIDA}»`;
    if (preguntas !== 1) return "hace más de una pregunta";
    if (!/\bfoto\b/i.test(t)) return "no ofrece mandar una foto";
  }
  if ((id === "invitacion" || id === "motivo_dia") && preguntas) return "agrega otra pregunta";
  if (id === "texto_seguimiento" && preguntas !== 1) return "tiene que terminar en una sola pregunta";
  if (id !== "pedido_medida" && id !== "indicacion" && t.includes("\n")) return "tiene más de una línea";
  return null;
}

/** Los marcadores con su dato. Sin el dato se va la frase entera que lo nombra: nunca sale un hueco. */
export function rellenar(texto: string, datos: Record<string, string | null | undefined>): string {
  return texto.split(/(?<=[.!?])\s+/).flatMap((frase) => {
    let salida = frase, falta = false;
    for (const [clave, dato] of Object.entries(datos)) {
      if (!salida.includes(`{${clave}}`)) continue;
      if (dato === null || dato === undefined) falta = true;
      salida = salida.split(`{${clave}}`).join(dato ?? "");
    }
    return falta ? [] : [salida];
  }).join(" ").trim();
}

// ───────────────────────── El tamaño de una prueba ─────────────────────────

/** De la más fina a la más gruesa: 5 puntos de diferencia, 8, 10… */
const EFECTOS = [0.05, 0.06, 0.08, 0.1, 0.12, 0.15, 0.2, 0.25];
export const DIAS_DE_UNA_PRUEBA = 42;
export const MINIMO_POR_BRAZO = 80;

/**
 * La diferencia más chica que se puede notar en seis semanas con los chats que
 * llegan, y cuántos hacen falta. Con poco tráfico se buscan cambios grandes: una
 * prueba para notar 1 punto duraría años y no enseñaría nada.
 */
export function planDePrueba(base: number, chatsPorDia: number, tamano: (base: number, efecto: number) => number) {
  const porBrazoAlDia = Math.max(0.1, chatsPorDia * ((100 - TESTIGO_PERMANENTE) / 200));
  for (const efecto of EFECTOS) {
    const porBrazo = Math.max(MINIMO_POR_BRAZO, tamano(base, efecto));
    const dias = Math.ceil(porBrazo / porBrazoAlDia);
    if (dias <= DIAS_DE_UNA_PRUEBA || efecto === EFECTOS.at(-1)) return { efecto, porBrazo, dias };
  }
  throw new Error("sin efectos que probar");
}
