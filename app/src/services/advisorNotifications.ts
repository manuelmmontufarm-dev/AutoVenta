import { z } from "zod";
import { MARCA_SIN_SONAR, asesoresConApp, enviarPushAAsesores, enviarPushALaHermana, esSoloApp, soloAlHistorial, soloPorLaApp, vaPorLaApp } from "./avisosEnLaApp.js";
import { tel9 } from "./fuentes/contifico.js";
import { config } from "../config.js";
import { sql } from "../db/client.js";
import { localPorNombre, negocio } from "../negocio/index.js";
import { sendAdvisorText } from "../wa/client.js";
import { asesoresDelLocal, getAsesoresPorLocal } from "./asesoresPorLocal.js";
import { MARCA_OMITIDO, MOTIVO_SIN_WHATSAPP, textoLlegaA, viaParaAsesor } from "./frenoDeAvisos.js";
import { emitLiveEvent } from "./liveEvents.js";

/**
 * Todos los avisos que existen, como lista y no como unión suelta: el tipo sale
 * de aquí, así que una prueba puede recorrerlos uno por uno y comprobar que
 * ninguno se quedó sin cabecera ni sin decisión de a quién le llega. Un evento
 * nuevo que se olvide en esos mapas rompe el test, no la producción.
 */
export const EVENTOS_AVISO = [
  "human_requested",
  "quote_created",
  "customer_ready_to_buy",
  "negative_sentiment",
  "customer_opt_out",
  "repetitive_conversation",
  "send_error",
  // Guardián de salida (5-ago): el envío se bloqueó y alguien debe saberlo.
  "guard_bot_atascado",
  "guard_idea_repetida",
  "guard_pide_foto",
  "guard_mensaje_duplicado",
  "guard_saludo_repetido",
  // Corrector de precios (15-ago): una cifra del borrador contradecía la
  // cotización y se corrigió antes de enviarse. Prioridad media — nunca llega
  // por WhatsApp; existe aquí para que el tipo quede declarado con su cabecera.
  "guard_precio_ajustado",
  "guard_stock_recordado",
  // Watchdog (6-ago): el bot quedó apagado y los clientes siguieron escribiendo.
  "bot_apagado_con_clientes",
  // Visitas (7-ago): una fecha que nadie mira no sirve de nada.
  "visita_comprometida",
  "visita_manana",
  // El día mismo (14-ago): la víspera sirve para preparar, hoy para atender.
  "visita_hoy",
  // Escalamientos sin visita (8-ago): el cliente de Yantzaza pidió despacho, el
  // bot le dijo "lo revisamos con un asesor" y ningún asesor se enteró nunca.
  "envio_fuera_de_cobertura",
  "caso_sin_resolver",
  // Ventana de 24 h a punto de cerrarse (14-ago): para Manuel era ruido, para el
  // asesor de local es su trabajo. Ver `recibeEvento`.
  "ventana_por_cerrar",
  // Celebración (8-nov): una factura de Contífico confirmó que un chat que
  // atendió el bot terminó en venta. Es la única buena noticia que el equipo
  // no se enteraba: la venta se cerraba en el local y nadie la ligaba al bot.
  "venta_confirmada",
  // Competimotor (21-nov-2026): el cliente pidió algo sin stock; el vendedor
  // busca cómo conseguirlo (pedirlo, traerlo). Ver services/sinStockAlAsesor.ts.
  "pedido_sin_stock",
  // Checklist v3 (R-16, 24-dic-2026): el cliente le contestó a un asesor que le
  // escribió desde el panel. Va SOLO a ese asesor (`soloA`), no a su nivel.
  "cliente_respondio",
] as const;

export type AdvisorEventType = (typeof EVENTOS_AVISO)[number];

/**
 * El nivel de un asesor es el id de uno de los niveles configurados en Ajustes.
 *
 * Hasta el 24-oct eran dos fijos —`admin` («Todo») y `asesor` («Solo local»)—
 * y Manuel pidió nombres claros y poder crear más. Los dos ids viejos siguen
 * existiendo como Nivel 1 y Nivel 2: nadie que ya estaba dado de alta pierde un
 * aviso. Un id que no existe se trata como el PRIMER nivel: equivocarse hacia
 * «recibe de más» se nota y se corrige; hacia «no recibe nada», no.
 */
export type RolAsesor = string;

/** Forma válida de un id de nivel (lo que se guarda en `advisors.rol`). */
export const ID_NIVEL = /^[a-z0-9][a-z0-9-]{0,31}$/;

/**
 * Categorías de aviso: solo para agrupar en el panel. Desde el 24-oct cada
 * nivel elige aviso por aviso (Manuel: «que haya una opción para todos los
 * tipos de avisos»); la categoría ordena la lista y permite marcar un grupo
 * entero de un clic. Cada evento pertenece a exactamente una categoría — el
 * test recorre la lista y no deja que un evento nuevo se quede sin casilla.
 */
export const CATEGORIAS_AVISO = ["ventas", "visitas", "ventana", "cliente", "bot", "tecnico"] as const;
export type CategoriaAviso = (typeof CATEGORIAS_AVISO)[number];

export const CATEGORIA_DE_EVENTO: Record<AdvisorEventType, CategoriaAviso> = {
  quote_created: "ventas",
  customer_ready_to_buy: "ventas",
  venta_confirmada: "ventas",
  pedido_sin_stock: "ventas",
  visita_comprometida: "visitas",
  visita_manana: "visitas",
  visita_hoy: "visitas",
  ventana_por_cerrar: "ventana",
  human_requested: "cliente",
  cliente_respondio: "cliente",
  negative_sentiment: "cliente",
  customer_opt_out: "cliente",
  repetitive_conversation: "bot",
  guard_bot_atascado: "bot",
  guard_idea_repetida: "bot",
  guard_pide_foto: "bot",
  guard_mensaje_duplicado: "bot",
  guard_saludo_repetido: "bot",
  guard_precio_ajustado: "bot",
  guard_stock_recordado: "bot",
  caso_sin_resolver: "bot",
  envio_fuera_de_cobertura: "bot",
  bot_apagado_con_clientes: "bot",
  send_error: "tecnico",
};

/** Nombre de cada categoría en el panel. */
export const NOMBRE_DE_CATEGORIA: Record<CategoriaAviso, string> = {
  ventas: "Ventas",
  visitas: "Visitas",
  ventana: "Ventana de 24 h",
  cliente: "Cliente",
  bot: "El bot necesita ayuda",
  tecnico: "Fallas técnicas",
};

/**
 * Cómo se llama cada aviso en el panel, en el idioma de quien lo marca. Un
 * evento nuevo sin nombre aquí rompe el test antes de llegar a producción.
 */
export const NOMBRE_DE_EVENTO: Record<AdvisorEventType, string> = {
  quote_created: "Nueva cotización",
  customer_ready_to_buy: "El cliente quiere comprar",
  venta_confirmada: "¡Venta del bot! (celebración cuando llega la factura)",
  pedido_sin_stock: "Pidió algo que no está en stock",
  visita_comprometida: "Confirmó cuándo viene",
  visita_manana: "Viene mañana",
  visita_hoy: "Viene hoy",
  ventana_por_cerrar: "Se va a cerrar la ventana de 24 h para escribirle",
  human_requested: "Pide hablar con un asesor",
  cliente_respondio: "Tu cliente respondió (solo a quien le escribió)",
  negative_sentiment: "Cliente molesto",
  customer_opt_out: "Pidió que no le escriban más",
  repetitive_conversation: "Conversación que se repite",
  guard_bot_atascado: "El bot se trabó",
  guard_idea_repetida: "El bot estaba en bucle",
  guard_pide_foto: "El bot pidió una foto que no hacía falta",
  guard_mensaje_duplicado: "Mensaje duplicado bloqueado",
  guard_saludo_repetido: "Saludo repetido bloqueado",
  guard_precio_ajustado: "Precio corregido antes de enviar",
  guard_stock_recordado: "Aviso de stock agregado",
  caso_sin_resolver: "Caso que el bot no pudo resolver",
  envio_fuera_de_cobertura: "Pidió envío fuera de cobertura",
  bot_apagado_con_clientes: "Bot apagado con clientes esperando",
  send_error: "Error al enviar un mensaje de WhatsApp",
};

/**
 * Una línea de QUÉ ES cada aviso, para quien marca las casillas en Ajustes
 * (Manuel, 19-nov-2026: «ver cada tipo de mensaje que mandamos… con una línea
 * de qué es»). Un evento nuevo sin su línea rompe el test.
 */
export const DESCRIPCION_DE_EVENTO: Record<AdvisorEventType, string> = {
  quote_created: "El bot le mandó una cotización a un cliente: llega el total y el chat.",
  customer_ready_to_buy: "El cliente dijo que quiere comprar o pagar: hay que atenderlo ya.",
  venta_confirmada: "Llegó la factura de una venta que empezó en un chat del bot.",
  pedido_sin_stock: "El cliente pidió una medida, tipo o marca sin stock: va qué pidió y qué opciones vio, para conseguírsela.",
  visita_comprometida: "El cliente dijo qué día va a pasar por el local.",
  visita_manana: "Recordatorio la víspera: un cliente dijo que viene mañana.",
  visita_hoy: "Recordatorio el mismo día: un cliente dijo que viene hoy.",
  ventana_por_cerrar: "Un cliente está por quedar fuera de las 24 h en que WhatsApp deja escribirle gratis.",
  human_requested: "El cliente pidió hablar con una persona.",
  cliente_respondio: "Un cliente le contestó al asesor que le escribió desde el panel: le llega solo a ese asesor.",
  negative_sentiment: "El cliente se mostró molesto o se quejó.",
  customer_opt_out: "El cliente pidió que no le escriban más.",
  repetitive_conversation: "El chat da vueltas sobre lo mismo y no avanza.",
  guard_bot_atascado: "El bot no supo qué contestar y se frenó el mensaje.",
  guard_idea_repetida: "El bot iba a repetir lo mismo otra vez y se frenó.",
  guard_pide_foto: "El bot iba a pedir una foto que no hacía falta y se frenó.",
  guard_mensaje_duplicado: "El bot iba a mandar dos veces el mismo mensaje y se frenó.",
  guard_saludo_repetido: "El bot iba a volver a saludar en medio del chat y se frenó.",
  guard_precio_ajustado: "Un precio del mensaje no cuadraba con la cotización y se corrigió antes de salir.",
  guard_stock_recordado: "Se agregó al mensaje cuántas llantas hay de verdad.",
  caso_sin_resolver: "El bot no pudo resolver lo que pidió el cliente y lo deja a una persona.",
  envio_fuera_de_cobertura: "El cliente pidió envío o atención fuera de la zona que se atiende.",
  bot_apagado_con_clientes: "El bot está apagado y hay clientes escribiendo sin respuesta.",
  send_error: "Un mensaje de WhatsApp no se pudo enviar (falla de Meta o del número).",
};

/**
 * Avisos que no son de una conversación: salen a todo un nivel de una vez. Antes
 * iban fijos a `admin`; ahora también se eligen por nivel, como los demás.
 *
 * `ventana_del_asesor` (19-nov-2026): «a un asesor se le cierra la ventana de
 * 24 h y va a dejar de recibir avisos». Salía por el canal de
 * `bot_prendido_apagado`, sin casilla propia; ahora la tiene.
 */
export const AVISOS_GENERALES = ["reporte_diario", "bot_prendido_apagado", "ventana_del_asesor"] as const;
export type AvisoGeneral = (typeof AVISOS_GENERALES)[number];
export const NOMBRE_DE_AVISO_GENERAL: Record<AvisoGeneral, string> = {
  reporte_diario: "Reporte diario de las 20:00",
  bot_prendido_apagado: "Alguien prendió o apagó el bot",
  ventana_del_asesor: "Un asesor va a dejar de recibir avisos",
};
export const DESCRIPCION_DE_AVISO_GENERAL: Record<AvisoGeneral, string> = {
  reporte_diario: "El resumen del día: chats, cotizaciones, visitas y ventas.",
  bot_prendido_apagado: "Alguien prendió o apagó el bot desde el panel, y quién fue.",
  ventana_del_asesor: "A un asesor se le cierra la ventana de 24 h de WhatsApp: tiene que escribirle al bot para seguir recibiendo avisos.",
};

/**
 * Un aviso general NUEVO entra igual que el canal por donde salía antes, en los
 * niveles guardados antes de que existiera: así nadie deja de recibir lo que
 * recibía (Depot, 19-nov). Desde que alguien guarda los niveles en Ajustes,
 * manda lo guardado.
 */
const GENERAL_QUE_HEREDA: Partial<Record<AvisoGeneral, AvisoGeneral>> = {
  ventana_del_asesor: "bot_prendido_apagado",
};

/**
 * Lo que el panel muestra: CADA aviso suelto, en el orden de sus grupos, con su
 * nombre y su línea de qué es. `id` = `evento:<x>` o `general:<x>`.
 */
export function catalogoDeAvisos(): {
  avisos: Array<{ id: string; tipo: "evento" | "general"; clave: string; nombre: string; descripcion: string; grupo: string }>;
} {
  const eventos = CATEGORIAS_AVISO.flatMap((c) =>
    EVENTOS_AVISO.filter((e) => CATEGORIA_DE_EVENTO[e] === c).map((e) => ({
      id: `evento:${e}`, tipo: "evento" as const, clave: e, nombre: NOMBRE_DE_EVENTO[e],
      descripcion: DESCRIPCION_DE_EVENTO[e], grupo: NOMBRE_DE_CATEGORIA[c],
    })));
  const generales = AVISOS_GENERALES.map((g) => ({
    id: `general:${g}`, tipo: "general" as const, clave: g, nombre: NOMBRE_DE_AVISO_GENERAL[g],
    descripcion: DESCRIPCION_DE_AVISO_GENERAL[g], grupo: "Avisos generales (no son de un chat)",
  }));
  return { avisos: [...eventos, ...generales] };
}

/** Un nivel de aviso: su nombre, qué avisos de chat recibe y qué avisos generales. */
export interface NivelAviso {
  id: string;
  nombre: string;
  eventos: AdvisorEventType[];
  generales: AvisoGeneral[];
  /**
   * Los avisos que existían cuando alguien guardó este nivel en Ajustes. Sirve
   * para distinguir «lo desmarcó» de «todavía no existía»: ver
   * `EVENTOS_ENCENDIDOS_AL_LLEGAR`. Lo pone `saveNivelesAviso`, no el panel.
   */
  vistos?: AdvisorEventType[];
  /** Lo mismo para los avisos generales: los que existían al guardar. */
  generalesVistos?: AvisoGeneral[];
}

/**
 * Avisos nuevos que entran ENCENDIDOS en los niveles ya guardados.
 *
 * Sin esto, un aviso agregado después de que Depot guardó sus niveles no le
 * llega a nadie: la lista guardada no lo nombra. La celebración de una venta
 * del bot la pidió Manuel para todos (8-nov), así que entra marcada en cada
 * nivel hasta que alguien la desmarque y guarde — desde ahí manda lo guardado.
 */
// `pedido_sin_stock` (21-nov-2026): solo lo dispara un negocio con
// `politica.nuncaDecirNoHay` (Competimotor), y allá lo pidieron para el vendedor.
// `cliente_respondio` (checklist v3, R-16): le llega solo al asesor que escribió,
// así que entra prendido en todos los niveles; quien no lo quiera lo desmarca.
export const EVENTOS_ENCENDIDOS_AL_LLEGAR: readonly AdvisorEventType[] = ["venta_confirmada", "pedido_sin_stock", "cliente_respondio"];

/**
 * «NECESITA ASESOR» (checklist v3, R-15): los avisos que significan «hay un
 * cliente esperando a una persona». Son los cuatro motivos con que el bot pasa
 * un chat a un asesor (`tools.ts`). Para estos, cuando un asesor entra al chat
 * el aviso se retira del resto, y si nadie entra en 10 min suena una vez más.
 */
export const EVENTOS_NECESITA_ASESOR: readonly AdvisorEventType[] = [
  "human_requested", "customer_ready_to_buy", "caso_sin_resolver", "envio_fuera_de_cobertura",
];
/** Cuánto se espera a que alguien entre al chat antes de sonar otra vez. */
export const REAVISO_MS = 10 * 60 * 1000;
/** Pasado esto ya no se insiste: un re-aviso de hace una hora es ruido. */
export const REAVISO_TOPE_MS = 60 * 60 * 1000;
/** Con lo que termina la clave del re-aviso: `<clave del aviso>:otra-vez`. */
export const SUFIJO_REAVISO = ":otra-vez";

/** Agrega a cada nivel los avisos nuevos que su dueño todavía no vio. Pura. */
export function completarEventosNuevos(niveles: NivelAviso[]): NivelAviso[] {
  return niveles.map((n) => {
    const vistos = n.vistos ?? [];
    const faltan = EVENTOS_ENCENDIDOS_AL_LLEGAR.filter((e) => !vistos.includes(e) && !n.eventos.includes(e));
    const generalesVistos = n.generalesVistos ?? [];
    const heredados = (Object.entries(GENERAL_QUE_HEREDA) as Array<[AvisoGeneral, AvisoGeneral]>)
      .filter(([nuevo, viejo]) => !generalesVistos.includes(nuevo) && !n.generales.includes(nuevo) && n.generales.includes(viejo))
      .map(([nuevo]) => nuevo);
    if (!faltan.length && !heredados.length) return n;
    return { ...n, eventos: [...n.eventos, ...faltan], generales: [...n.generales, ...heredados] };
  });
}

const eventosDe = (cats: readonly CategoriaAviso[]) =>
  EVENTOS_AVISO.filter((e) => cats.includes(CATEGORIA_DE_EVENTO[e]));

/**
 * El punto de partida (y el respaldo si la base calla). Sale de la reunión con
 * Andrés del 19-ago:
 *  · la ventana de 24 h no la recibe NADIE por defecto — eran demasiados avisos.
 *  · el Nivel 2 (el del local) recibe ventas y visitas: lo que acciona en mostrador.
 *  · el reporte diario va solo al Nivel 1 (pedido de la reunión del 14-ago).
 */
export const NIVELES_DEFECTO: NivelAviso[] = [
  { id: "admin", nombre: "Nivel 1", eventos: eventosDe(["ventas", "visitas", "cliente", "bot", "tecnico"]), generales: [...AVISOS_GENERALES] },
  { id: "asesor", nombre: "Nivel 2", eventos: [...eventosDe(["ventas", "visitas"]), "cliente_respondio"], generales: [] },
];

const NivelSchema = z.object({
  id: z.string().regex(ID_NIVEL, "Id de nivel inválido"),
  nombre: z.string().trim().min(1, "El nivel necesita un nombre").max(40),
  eventos: z.array(z.enum(EVENTOS_AVISO)).default([]),
  generales: z.array(z.enum(AVISOS_GENERALES)).default([]),
  vistos: z.array(z.enum(EVENTOS_AVISO)).optional(),
  generalesVistos: z.array(z.enum(AVISOS_GENERALES)).optional(),
});
const NivelesSchema = z.array(NivelSchema).min(1, "Tiene que quedar al menos un nivel").max(12)
  .refine((ns) => new Set(ns.map((n) => n.id)).size === ns.length, "Dos niveles con el mismo id");
/** Solo para pruebas: leer niveles guardados como los lee el servidor. */
export const NivelesSchemaParaPruebas = NivelesSchema;

/** La matriz vieja (categorías por `admin`/`asesor`), para leer lo que Andrés ya había marcado. */
const MatrizViejaSchema = z.object({
  admin: z.array(z.enum(CATEGORIAS_AVISO)).default([]),
  asesor: z.array(z.enum(CATEGORIAS_AVISO)).default([]),
});

/** Convierte la matriz por categorías del 19-ago en niveles, sin perder lo marcado. */
export function nivelesDesdeMatrizVieja(vieja: unknown): NivelAviso[] | null {
  const parsed = MatrizViejaSchema.safeParse(vieja);
  if (!parsed.success) return null;
  return [
    { id: "admin", nombre: "Nivel 1", eventos: eventosDe(parsed.data.admin), generales: [...AVISOS_GENERALES] },
    { id: "asesor", nombre: "Nivel 2", eventos: eventosDe(parsed.data.asesor), generales: [] },
  ];
}

const NIVELES_TTL_MS = 30_000;
let nivelesCache: { value: NivelAviso[]; at: number } | null = null;

/** Los niveles vigentes. Con cache corto: se consulta en cada aviso del worker. */
export async function getNivelesAviso(): Promise<NivelAviso[]> {
  if (nivelesCache && Date.now() - nivelesCache.at < NIVELES_TTL_MS) return nivelesCache.value;
  let value: NivelAviso[] = NIVELES_DEFECTO;
  try {
    const filas = await sql<{ key: string; value: unknown }[]>`
      select key, value from settings where key in ('aviso_niveles', 'aviso_matrix')
    `;
    const nuevos = filas.find((f) => f.key === "aviso_niveles");
    const viejos = filas.find((f) => f.key === "aviso_matrix");
    const parsed = nuevos ? NivelesSchema.safeParse(nuevos.value) : null;
    if (parsed?.success) value = completarEventosNuevos(parsed.data);
    else if (viejos) value = completarEventosNuevos(nivelesDesdeMatrizVieja(viejos.value) ?? NIVELES_DEFECTO);
  } catch (error) {
    console.error("⚠️ No se pudieron leer los niveles de aviso:", error instanceof Error ? error.message : error);
  }
  nivelesCache = { value, at: Date.now() };
  return value;
}

/**
 * Guarda los niveles. No deja borrar un nivel que todavía tiene asesores: se
 * quedarían recibiendo como Nivel 1 sin que nadie lo decidiera.
 */
export async function saveNivelesAviso(input: unknown): Promise<NivelAviso[]> {
  // Quien guarda vio todos los avisos que hay hoy: lo que dejó sin marcar
  // queda apagado, también los que `completarEventosNuevos` había prendido.
  const value = NivelesSchema.parse(input).map((n) => ({ ...n, vistos: [...EVENTOS_AVISO], generalesVistos: [...AVISOS_GENERALES] }));
  const ids = value.map((n) => n.id);
  const huerfanos = await sql<{ nombre: string; rol: string }[]>`
    select nombre, rol from advisors where not (rol = any(${ids}::text[]))
  `;
  if (huerfanos.length) {
    throw new Error(`No se puede borrar un nivel con gente asignada: ${huerfanos.map((h) => h.nombre).join(", ")}. Cámbialos de nivel primero.`);
  }
  await sql`
    insert into settings (key, value) values ('aviso_niveles', ${sql.json(value)})
    on conflict (key) do update set value = excluded.value, updated_at = now()
  `;
  nivelesCache = { value, at: Date.now() };
  return value;
}

/** Solo para pruebas: fuerza a releer los niveles de la base. */
export function olvidarNivelesAviso(): void {
  nivelesCache = null;
}

/** El nivel de un asesor; si su id ya no existe, el primero (recibe de más, no de menos). */
export function nivelDe(rol: RolAsesor, niveles: NivelAviso[] = NIVELES_DEFECTO): NivelAviso {
  return niveles.find((n) => n.id === rol) ?? niveles[0];
}

/**
 * Regla de enrutamiento, pura para poder probarla evento por evento: un nivel
 * recibe un evento si lo tiene marcado.
 */
export function recibeEvento(
  rol: RolAsesor,
  evento: AdvisorEventType,
  niveles: NivelAviso[] = NIVELES_DEFECTO,
): boolean {
  return nivelDe(rol, niveles).eventos.includes(evento);
}

/** Si al nivel le llega un aviso general (reporte diario, bot prendido/apagado). */
export function recibeGeneral(rol: RolAsesor, aviso: AvisoGeneral, niveles: NivelAviso[] = NIVELES_DEFECTO): boolean {
  return nivelDe(rol, niveles).generales.includes(aviso);
}

/**
 * Cabecera por tipo de aviso.
 *
 * Antes todos empezaban con `🚨` y en el celular se veían idénticos: el asesor
 * tenía que abrir el mensaje para saber si era una venta o una traza del bot.
 * La primera línea es ahora la que decide si lo lee ahora o después.
 *
 * `bot_apagado_con_clientes` y `customer_opt_out` llevan cabecera propia aunque
 * la tabla del sprint los agrupara: un apagón con clientes esperando no es «el
 * bot necesita ayuda», y un opt-out no es un cliente molesto — es una orden de
 * no volver a escribirle, y confundirlas cuesta una multa de Meta.
 */
const CABECERAS: Record<AdvisorEventType, string> = {
  // Venta
  quote_created: "💰 *NUEVA COTIZACIÓN*",
  customer_ready_to_buy: "💰 *QUIERE COMPRAR*",
  venta_confirmada: "🎉 *¡VENTA DEL BOT!*",
  pedido_sin_stock: "🔎 *PIDIÓ ALGO SIN STOCK*",
  // Visita
  visita_comprometida: "📅 *CONFIRMÓ VISITA*",
  visita_manana: "⏰ *VIENE MAÑANA*",
  visita_hoy: "🎯 *VIENE HOY*",
  // Ventana
  ventana_por_cerrar: "⏳ *VENTANA POR CERRAR*",
  // Cliente
  human_requested: "🙋 *PIDE ASESOR*",
  cliente_respondio: "💬 *TU CLIENTE RESPONDIÓ*",
  negative_sentiment: "😠 *CLIENTE MOLESTO*",
  customer_opt_out: "🚫 *PIDIÓ QUE NO LE ESCRIBAN MÁS*",
  // Bot
  repetitive_conversation: "🤖 *EL BOT NECESITA AYUDA*",
  guard_bot_atascado: "🤖 *EL BOT NECESITA AYUDA*",
  guard_idea_repetida: "🔁 *EL BOT ESTABA EN BUCLE*",
  guard_pide_foto: "🤖 *EL BOT NECESITA AYUDA*",
  guard_mensaje_duplicado: "🤖 *EL BOT NECESITA AYUDA*",
  guard_saludo_repetido: "🤖 *EL BOT NECESITA AYUDA*",
  guard_precio_ajustado: "🤖 *EL BOT NECESITA AYUDA*",
  guard_stock_recordado: "🤖 *EL BOT NECESITA AYUDA*",
  caso_sin_resolver: "🤖 *EL BOT NECESITA AYUDA*",
  envio_fuera_de_cobertura: "🤖 *EL BOT NECESITA AYUDA*",
  bot_apagado_con_clientes: "🔴 *BOT APAGADO CON CLIENTES ESPERANDO*",
  // Técnico
  send_error: "⚙️ *FALLA TÉCNICA*",
};

export function cabeceraDeEvento(evento: AdvisorEventType): string {
  return CABECERAS[evento] ?? "🚨 *AVISO DEL BOT*";
}

export interface AdvisorNotificationInput {
  conversationId: number;
  cycle: number;
  eventType: AdvisorEventType;
  dedupeKey: string;
  title: string;
  reason: string;
  action: string;
  details?: string[];
  /**
   * Teléfonos de los ÚNICOS asesores a los que les toca (R-16: «tu cliente
   * respondió» va solo a quien le escribió; el re-aviso de los 10 min, a los
   * mismos del primero). Sin esto, decide el nivel y la sucursal.
   */
  soloA?: string[];
  /**
   * No recurrir a la plantilla de respaldo si la ventana de WhatsApp del asesor
   * está cerrada (el re-aviso: insistirle a Meta es lo que se quiere evitar).
   */
  sinPlantilla?: boolean;
}

/** Lo que dice la notificación de la app: el hecho, el dato que decide y de quién se trata. */
export function cuerpoDelPush(input: Pick<AdvisorNotificationInput, "title" | "details">, cliente: string): string {
  const limpio = (t: string) => t.replace(/\*/g, "").replace(/^[^\p{L}\p{N}$]+/u, "").trim();
  return [input.title, ...(input.details ?? []).map(limpio), cliente].filter(Boolean).join(" · ").slice(0, 180);
}

/**
 * El mensaje que ve el asesor en el celular.
 *
 * Orden pensado para leerse sin abrir nada: qué clase de aviso es, qué pasó, el
 * dato que decide (medida, monto, local) y recién después de quién se trata. Los
 * detalles van en una sola línea separados por «·» porque en WhatsApp cada línea
 * suelta empuja el link fuera de la vista previa de la notificación.
 */
export function buildAdvisorMessage(input: AdvisorNotificationInput & {
  customer: string;
  phone: string;
}): string {
  const link = `${config.hub.publicUrl}/#/ticket/${input.conversationId}`;
  const detalles = (input.details ?? []).filter(Boolean).join(" · ");
  return [
    cabeceraDeEvento(input.eventType),
    input.title,
    detalles,
    `👤 ${input.customer}`,
    `📱 ${input.phone}`,
    `💬 ${input.reason}`,
    `👉 ${input.action}`,
    `🔗 ${link}`,
  ].filter(Boolean).join("\n");
}

/** Hora corta de Guayaquil: el asesor lee esto en el celular, no un ISO. */
function horaEcuador(fecha: Date): string {
  return new Intl.DateTimeFormat("es-EC", {
    day: "numeric", month: "short", hour: "2-digit", minute: "2-digit",
    hour12: false, timeZone: "America/Guayaquil",
  }).format(fecha);
}

/** «8 h 12 min», «12 min», «menos de 1 min». Redondear a horas se queda corto. */
function duracion(desde: Date, hasta: Date): string {
  const minutos = Math.max(0, Math.floor((hasta.getTime() - desde.getTime()) / 60_000));
  if (minutos < 1) return "menos de 1 min";
  const horas = Math.floor(minutos / 60);
  const resto = minutos % 60;
  if (!horas) return `${minutos} min`;
  return resto ? `${horas} h ${resto} min` : `${horas} h`;
}

/**
 * Texto del aviso cuando alguien mueve el interruptor global desde el panel.
 *
 * Pura a propósito: el mensaje es lo único que el asesor va a ver y tiene que
 * poder probarse con una hora fija, sin DB ni reloj. El 6-ago el bot pasó 8
 * horas apagado sin que nadie se enterara, así que el texto se lee de un
 * vistazo: qué pasó, qué implica y desde cuándo.
 */
export function mensajeCambioDeBot(input: {
  activo: boolean;
  motivo: string;
  apagadoAt: string | null;
  ahora?: Date;
}): string {
  const ahora = input.ahora ?? new Date();
  const motivo = input.motivo.trim();
  const lineas = input.activo
    ? [
        "🟢 *Bot ENCENDIDO*",
        "✅ Vuelve a contestar a los clientes y a mandar seguimientos.",
      ]
    : [
        "🔴 *Bot APAGADO*",
        "⚠️ Los clientes que escriban NO reciben respuesta hasta que alguien conteste a mano.",
      ];
  lineas.push(motivo ? `📝 Motivo: ${motivo}` : "📝 Sin motivo anotado");
  // Solo al encender: cuánto duró el apagón es el dato que faltó el 6-ago.
  if (input.activo && input.apagadoAt) {
    const desde = new Date(input.apagadoAt);
    if (!Number.isNaN(desde.getTime())) {
      lineas.push(`⏱️ Estuvo apagado ${duracion(desde, ahora)}`);
    }
  }
  lineas.push(`🕒 ${horaEcuador(ahora)}`);
  return lineas.join("\n");
}

/**
 * Aviso a TODOS los asesores sin conversación de por medio.
 *
 * `notifyAdvisor` no sirve para esto: exige un `conversationId` que exista, y
 * apagar el bot es un evento global. Tampoco se registra en
 * `advisor_notifications` ni en `bot_alerts` porque en ambas
 * `conversation_id` es `not null references conversations(id)`: no hay fila
 * legítima a la que colgar el evento e inventar una conversación falsa
 * ensuciaría el hub. Queda el `console.log` como rastro; si algún día hace
 * falta auditoría, toca una migración que permita eventos sin conversación.
 *
 * NUNCA lanza: quien la llama está apagando el bot, y un WhatsApp caído no
 * puede impedir un apagado de emergencia.
 */
export async function avisarAsesoresGlobal(texto: string, general: AvisoGeneral = "bot_prendido_apagado"): Promise<{
  enviados: number;
  error?: string;
}> {
  try {
    // Solo los niveles que lo tienen marcado (por defecto, el Nivel 1): encender
    // o apagar el bot es una decisión de quien dirige, no del mostrador.
    const destinatarios = await asesoresActivos({ general });
    if (!destinatarios.length) {
      console.log("📣 Aviso global sin destino: no hay asesores activos configurados");
      return { enviados: 0, error: "No hay asesores activos configurados" };
    }
    let enviados = 0;
    let ultimoError: string | undefined;
    const solo = await soloPorLaApp();
    // Cada asesor se cobra aparte, como en notifyAdvisor: que a uno le falle no
    // puede dejar sin aviso a los demás.
    for (const destino of destinatarios) {
      if (esSoloApp(solo, destino.telefono)) {
        const [titulo, ...resto] = texto.split("\n");
        const salio = await enviarPushAAsesores([destino.telefono], {
          titulo: titulo.replace(/\*/g, "").trim() || "AutoVenta",
          cuerpo: resto.join(" · ").replace(/\*/g, "").slice(0, 180),
          ruta: "#/",
          etiqueta: `global-${general}-${Date.now()}`,
        });
        if (salio > 0) { enviados += 1; continue; }
      }
      // Con la ventana de 24 h cerrada Meta lo rechaza seguro (131047): no se
      // manda. Ver frenoDeAvisos.ts.
      if (!(await textoLlegaA(destino.telefono))) {
        ultimoError = "ventana de 24 h cerrada; no se envió";
        console.log(`📵 Aviso global no enviado a ${destino.nombre}: su ventana de WhatsApp está cerrada`);
        continue;
      }
      try {
        await sendAdvisorText(texto, destino.telefono);
        enviados += 1;
      } catch (error) {
        ultimoError = error instanceof Error ? error.message : String(error);
        console.error(`⚠️ Aviso global no salió para ${destino.nombre}:`, ultimoError);
      }
    }
    console.log(`📣 Aviso global enviado a ${enviados}/${destinatarios.length} asesores`);
    return enviados ? { enviados } : { enviados, error: ultimoError };
  } catch (error) {
    const razon = error instanceof Error ? error.message : String(error);
    console.error("⚠️ Aviso global falló por completo:", razon);
    return { enviados: 0, error: razon };
  }
}

/**
 * Envía una sola vez por evento lógico. Si Meta falla, el error queda visible
 * en Alertas del bot y un segundo procesamiento puede reintentar hasta 3 veces.
 */
export interface Asesor {
  /**
   * El id de la fila de `advisors`, para cruzarlo con `asesores_por_local`
   * (R-34). Opcional: el respaldo del entorno no tiene fila y no se filtra.
   */
  id?: number;
  nombre: string;
  telefono: string;
  rol: RolAsesor;
}

/**
 * Asesores que reciben los avisos, en orden de prioridad.
 *
 * `filtro.evento` deja solo a quienes ese aviso les corresponde según su nivel;
 * `filtro.general` deja solo a los niveles que reciben ese aviso general.
 *
 * Si la tabla no se puede leer (por ejemplo antes de que corra la migración),
 * cae al asesor del entorno: un aviso que no sale es una venta que nadie
 * atiende, y ese respaldo ya funcionaba. Ese respaldo entra como `admin`, que es
 * el nivel que lo recibía todo antes de que existieran los roles.
 */
export async function asesoresActivos(
  filtro: { evento?: AdvisorEventType; general?: AvisoGeneral } = {},
): Promise<Asesor[]> {
  // Los niveles editables deciden qué recibe cada uno; si la base no contesta,
  // getNivelesAviso ya devolvió el defecto y el aviso sale igual.
  const niveles = filtro.evento || filtro.general ? await getNivelesAviso() : NIVELES_DEFECTO;
  const aplicar = (lista: Asesor[]) => lista.filter((a) =>
    (!filtro.general || recibeGeneral(a.rol, filtro.general, niveles)) &&
    (!filtro.evento || recibeEvento(a.rol, filtro.evento, niveles)));
  try {
    const filas = await sql<{ id: number; nombre: string; telefono: string; rol: string }[]>`
      select id, nombre, telefono, rol from advisors
      where active and telefono <> '' order by prioridad, id
    `;
    // Un rol desconocido en la base se trata como `admin`: es el valor por
    // defecto de la columna y equivocarse hacia «recibe de más» se nota y se
    // corrige; hacia «no recibe nada», no.
    if (filas.length) {
      return aplicar(filas.map((f) => ({
        id: Number(f.id), nombre: f.nombre, telefono: f.telefono,
        rol: f.rol || "admin",
      })));
    }
  } catch (error) {
    console.error("⚠️ No se pudo leer la tabla de asesores:", error);
  }
  const respaldo = config.whatsapp.sellerPhone;
  if (!respaldo) return [];
  return aplicar([{ nombre: config.whatsapp.sellerName, telefono: respaldo, rol: "admin" }]);
}

export async function notifyAdvisor(input: AdvisorNotificationInput): Promise<{
  sent: boolean;
  skipped: boolean;
  error?: string;
}> {
  const [conversation] = await sql<{ name: string | null; phone: string; nearest_store: string | null }[]>`
    select name, phone, nearest_store from conversations where id=${input.conversationId}
  `;
  if (!conversation) return { sent: false, skipped: true, error: "Conversación no encontrada" };
  const message = buildAdvisorMessage({
    ...input,
    customer: conversation.name ?? conversation.phone,
    phone: conversation.phone,
  });

  // Un aviso por asesor a quien le toca ESTE evento. Antes salía a uno solo,
  // fijado por entorno; después a todos; ahora depende del rol — y, si la
  // conversación ya tiene local elegido, de la asignación por local (R-34).
  // Sin local todavía (el primer aviso de cotización suele llegar antes de
  // elegirlo) o sin asignación, va a todos, como hoy en Depot.
  const localElegido = localPorNombre(negocio, conversation.nearest_store);
  const delNivel = await asesoresActivos({ evento: input.eventType });
  const llaves = input.soloA ? new Set(input.soloA.map((t) => tel9(t)).filter(Boolean)) : null;
  const destinatarios = llaves
    ? delNivel.filter((a) => llaves.has(tel9(a.telefono)))
    : asesoresDelLocal(delNivel, await getAsesoresPorLocal(), localElegido?.slug ?? null);
  if (!destinatarios.length) {
    return { sent: false, skipped: true, error: "Ningún asesor activo recibe este tipo de aviso" };
  }

  // SIN SONAR (R-19): cotización enviada ya no avisa una por una. Queda en el
  // historial de Avisos, a nombre de quien la habría recibido, y no sale ni
  // WhatsApp ni notificación. La venta confirmada sí suena (ver avisosEnLaApp).
  if (soloAlHistorial(input.eventType)) {
    const guardadas = await sql<{ id: number }[]>`
      insert into advisor_notifications (
        conversation_id, cycle, event_type, dedupe_key, recipient_name,
        recipient_phone, message, status, channel, sent_at, error
      )
      select
        ${input.conversationId}, ${input.cycle}, ${input.eventType}, ${input.dedupeKey},
        d.nombre, d.telefono, ${message}, 'sent', 'app', now(), ${`${MARCA_SIN_SONAR}: queda en el historial de Avisos`}
      from (values ${sql(destinatarios.map((a) => [a.nombre, a.telefono]))}) as d(nombre, telefono)
      on conflict (dedupe_key, recipient_phone) do nothing
      returning id
    `;
    if (guardadas.length) emitLiveEvent("sync", input.conversationId);
    return { sent: guardadas.length > 0, skipped: guardadas.length === 0 };
  }
  const creadas = await sql<{ id: number; recipient_phone: string; recipient_name: string }[]>`
    insert into advisor_notifications (
      conversation_id, cycle, event_type, dedupe_key, recipient_name,
      recipient_phone, message, status
    )
    select
      ${input.conversationId}, ${input.cycle}, ${input.eventType}, ${input.dedupeKey},
      d.nombre, d.telefono, ${message}, 'queued'
    from (values ${sql(destinatarios.map((a) => [a.nombre, a.telefono]))}) as d(nombre, telefono)
    on conflict (dedupe_key, recipient_phone) do nothing
    returning id, recipient_phone, recipient_name
  `;
  let pendientes: { id: number; recipient_phone: string; recipient_name: string }[] = creadas;

  // LA APP DEL TELÉFONO (22-nov-2026). A quien la tiene activada el aviso le
  // llega por ahí. Si el evento es de los que no piden actuar (cotización
  // enviada, venta confirmada), a ESE asesor ya no se le manda por WhatsApp;
  // los urgentes le salen por los dos lados. Solo con los avisos recién
  // creados: un reintento de WhatsApp no vuelve a sonar en la app.
  let salioPorApp = false;
  // Quien pidió todo por la app (`avisos_solo_app`) no recibe NINGÚN aviso por
  // WhatsApp, ni los urgentes ni los reintentos.
  const solo = await soloPorLaApp();
  if (creadas.length) {
    const conApp = await asesoresConApp();
    const conLaApp = creadas.filter((d) => { const t = tel9(d.recipient_phone); return Boolean(t && conApp.has(t)); });
    if (conLaApp.length) {
      const enviados = await enviarPushAAsesores(conLaApp.map((d) => d.recipient_phone), {
        titulo: cabeceraDeEvento(input.eventType).replace(/\*/g, "").trim(),
        cuerpo: cuerpoDelPush(input, conversation.name ?? conversation.phone),
        ruta: `#/ticket/${input.conversationId}`,
        etiqueta: input.dedupeKey,
      });
      // Solo se le quita el WhatsApp si la app de verdad lo recibió: un push
      // que no salió no puede dejar al asesor sin enterarse.
      const ids = enviados > 0
        ? conLaApp.filter((d) => vaPorLaApp(input.eventType) || esSoloApp(solo, d.recipient_phone)).map((d) => d.id)
        : [];
      if (ids.length) {
        await sql`
          update advisor_notifications set channel='app', status='sent', sent_at=now(), updated_at=now()
          where id = any(${ids})
        `;
        pendientes = creadas.filter((d) => !ids.includes(d.id));
        salioPorApp = true;
        emitLiveEvent("sync", input.conversationId);
        if (!pendientes.length) return { sent: true, skipped: false };
      }
    }
  }

  // UNA SOLA APP PARA LAS DOS MARCAS (5-dic-2026). A quien no tiene la app en
  // ESTE panel se le pasa el aviso a la app del panel de la otra marca, si la
  // tiene allá. Desde el checklist v3 (R-14) tener la app allá cuenta igual que
  // tenerla acá: si el aviso de verdad le salió por allá, no va por WhatsApp.
  if (creadas.length) {
    const conApp = await asesoresConApp();
    const sinAppAqui = pendientes.filter((d) => { const t = tel9(d.recipient_phone); return Boolean(t && !conApp.has(t)); });
    if (sinAppAqui.length) {
      const hermana = await enviarPushALaHermana({ telefonos: sinAppAqui.map((d) => d.recipient_phone) }, {
        titulo: cabeceraDeEvento(input.eventType).replace(/\*/g, "").trim(),
        cuerpo: cuerpoDelPush(input, conversation.name ?? conversation.phone),
        ruta: `#/ticket/${input.conversationId}`,
        etiqueta: input.dedupeKey,
      });
      if (hermana.telefonos.length) {
        const llegaron = new Set(hermana.telefonos);
        const ids = sinAppAqui
          .filter((d) => { const t = tel9(d.recipient_phone); return Boolean(t && llegaron.has(t)); })
          .map((d) => d.id);
        if (ids.length) {
          await sql`
            update advisor_notifications set channel='app', status='sent', sent_at=now(), updated_at=now()
            where id = any(${ids})
          `;
          pendientes = pendientes.filter((d) => !ids.includes(d.id));
        }
        salioPorApp = true;
        emitLiveEvent("sync", input.conversationId);
        if (!pendientes.length) return { sent: true, skipped: false };
      }
    }
  }

  if (!pendientes.length) {
    // Reintento de las que fallaron antes, una por asesor.
    pendientes = await sql<{ id: number; recipient_phone: string; recipient_name: string }[]>`
      update advisor_notifications set status='queued', updated_at=now()
      where dedupe_key=${input.dedupeKey} and status='failed' and attempt_count < 3
        -- Lo que Meta rechazó (o lo que ni se mandó por el freno) no se
        -- reintenta: insistir es justo lo que Meta cuenta como abuso. Solo se
        -- reintenta un fallo nuestro (red, base, token).
        and (error is null or (
          error not like 'Meta %' and error not like ${`${MARCA_OMITIDO}%`}
          and error not like '%ventana de 24 h%'
        ))
      returning id, recipient_phone, recipient_name
    `;
    pendientes = pendientes.filter((d) => !esSoloApp(solo, d.recipient_phone));
  }
  if (!pendientes.length) return { sent: false, skipped: true };

  // Cada asesor se cobra aparte: que a uno le falle no puede dejar sin aviso a
  // los demás. Basta con que salga uno para considerarlo entregado.
  let algunoSalio = false;
  let ultimoError: string | undefined;
  for (const destino of pendientes) {
  try {
    // Antes de tocar a Meta: ¿este número puede recibir un texto ahora? Si su
    // ventana está cerrada va directo la plantilla; si Meta ya le frenó la
    // plantilla, no se manda nada (ver frenoDeAvisos.ts).
    let decision = await viaParaAsesor(destino.recipient_phone);
    if (decision.via === "plantilla" && input.sinPlantilla) {
      decision = { via: "omitir", motivo: "ventana de 24 h cerrada; el re-aviso no usa la plantilla de respaldo" };
    }
    if (decision.via === "plantilla") {
      const { MARCA_PLANTILLA, avisoEnUnaLinea, getConfigAvisoPorPlantilla } = await import("./avisoPorPlantilla.js");
      const cfg = await getConfigAvisoPorPlantilla();
      if (!cfg.activo) {
        decision = { via: "omitir", motivo: "ventana de 24 h cerrada y la plantilla de respaldo está apagada" };
      } else {
        const { sendAdvisorTemplate } = await import("../wa/client.js");
        const { primerNombre } = await import("./avisoDeLaManana.js");
        const wamid = await sendAdvisorTemplate({
          to: destino.recipient_phone,
          templateName: cfg.plantilla,
          language: cfg.idioma,
          variables: [primerNombre(destino.recipient_name), avisoEnUnaLinea(message)],
        });
        await sql`
          update advisor_notifications set status='sent', attempt_count=attempt_count+1,
            provider_message_id=${wamid ?? null}, sent_at=now(), delivered_at=null, updated_at=now(),
            error=${`Ventana cerrada · ${MARCA_PLANTILLA}`}
          where id=${destino.id}
        `;
        algunoSalio = true;
        continue;
      }
    }
    if (decision.via === "omitir") {
      const motivo = `${MARCA_OMITIDO}: ${decision.motivo}`;
      ultimoError = motivo;
      await sql`
        update advisor_notifications set status='failed', error=${motivo}, updated_at=now()
        where id=${destino.id}
      `;
      // Una alerta por número, no una por aviso (misma clave que el rechazo de Meta).
      await sql`
        insert into bot_alerts (
          conversation_id, cycle, type, priority, summary, exact_reason,
          suggested_action, dedupe_key
        ) values (
          ${input.conversationId}, ${input.cycle}, 'advisor_notification_undelivered', 'high',
          ${`${destino.recipient_name} no está recibiendo los avisos del bot`},
          ${`${decision.motivo}. Número configurado: +${destino.recipient_phone}.`},
          ${decision.motivo === MOTIVO_SIN_WHATSAPP
            ? "Pídele que instale la app y active las notificaciones (Avisos → Activar notificaciones), o vuelve a prender los avisos por WhatsApp en Ajustes → Avisos."
            : "Pídele que escriba cualquier mensaje al número del bot, o que active los avisos en la app del teléfono."},
          ${`asesor_no_entregable:${destino.recipient_phone}`}
        ) on conflict do nothing
      `;
      console.log(`📵 Aviso a ${destino.recipient_name} no enviado por WhatsApp: ${decision.motivo}`);
      continue;
    }
    const providerId = await sendAdvisorText(message, destino.recipient_phone);
    await sql`
      update advisor_notifications set status='sent', attempt_count=attempt_count+1,
        provider_message_id=${providerId ?? null}, error=null, sent_at=now(), updated_at=now()
      where id=${destino.id}
    `;
    algunoSalio = true;
    continue;
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    ultimoError = reason;
    await sql.begin(async (tx) => {
      await tx`
        update advisor_notifications set status='failed', attempt_count=attempt_count+1,
          error=${reason.slice(0, 1000)}, updated_at=now() where id=${destino.id}
      `;
      await tx`
        insert into bot_alerts (
          conversation_id, cycle, type, priority, summary, exact_reason,
          suggested_action, dedupe_key
        ) values (
          ${input.conversationId}, ${input.cycle}, 'advisor_notification_failed', 'high',
          'No se pudo avisar al asesor por WhatsApp', ${reason.slice(0, 500)},
          'Manuel debe abrir el ticket desde el Hub; verificar su ventana o una plantilla aprobada para alertas.',
          ${`${input.dedupeKey}:delivery_failed`}
        ) on conflict do nothing
      `;
    });
    emitLiveEvent("alert", input.conversationId, {
      icon: "⚠️",
      title: "Aviso al asesor bloqueado",
      body: `${conversation.name ?? conversation.phone} · revisa Alertas del bot`,
    });
    console.error(`⚠️ No se pudo notificar a ${destino.recipient_name}:`, reason);
  }
  }

  if (algunoSalio) {
    await sql`
      update bot_alerts set status='resolved', resolved_at=now()
      where dedupe_key=${`${input.dedupeKey}:delivery_failed`}
        and status in ('open','snoozed')
    `;
    emitLiveEvent("sync", input.conversationId);
    return { sent: true, skipped: false };
  }
  // Si a alguien le llegó por la app, el aviso salió aunque el WhatsApp de otro fallara.
  if (salioPorApp) return { sent: true, skipped: false };
  return { sent: false, skipped: false, error: ultimoError };
}

/** Recupera solicitudes humanas abiertas creadas antes de un reinicio/deploy. */
export async function notifyPendingHumanRequests(limit = 20): Promise<number> {
  const pending = await sql<{
    conversation_id: number;
    cycle: number;
    exact_reason: string;
  }[]>`
    select a.conversation_id, a.cycle, a.exact_reason
    from bot_alerts a
    join conversations c on c.id=a.conversation_id and c.current_cycle=a.cycle
    where a.type='human_requested' and a.status in ('open','snoozed')
      and c.status='open' and c.assigned_to='human'
      and not exists (
        select 1 from advisor_notifications n
        where n.dedupe_key=(a.conversation_id || ':' || a.cycle || ':human_requested')
          and n.status in ('queued','sent')
      )
    order by a.created_at asc
    limit ${limit}
  `;
  let sent = 0;
  for (const row of pending) {
    const delivery = await notifyAdvisor({
      conversationId: Number(row.conversation_id),
      cycle: row.cycle,
      eventType: "human_requested",
      dedupeKey: `${row.conversation_id}:${row.cycle}:human_requested`,
      title: "Cliente pidió hablar con un asesor",
      reason: `Mensaje del cliente: “${row.exact_reason.slice(0, 300)}”`,
      action: "Abrir el ticket y responder personalmente dentro de la ventana de 24 horas.",
    });
    if (delivery.sent) sent += 1;
  }
  return sent;
}

// ── Checklist v3 (24-dic-2026): retiro, re-aviso y «tu cliente respondió» ────

/**
 * UN ASESOR ENTRÓ AL CHAT (R-15): el «necesita asesor» se retira del resto.
 *
 * Anota en los avisos pendientes de ese chat quién entró —desde ahí ya no hay
 * re-aviso y el historial dice «Lo atiende …»— y a los demás que lo recibieron
 * por la app les reemplaza la notificación (misma etiqueta: no se apila ni
 * vuelve a sonar) por «Ya lo atiende …». A quien entró no se le manda nada.
 *
 * Nunca lanza: se llama al abrir un chat, y abrirlo no puede fallar por esto.
 */
export async function retirarAvisoDeAsesor(input: {
  conversationId: number;
  /** Nombre de quien entró, como se ve en el panel. */
  quien: string;
  /** Su teléfono de asesor, si se sabe: a él no se le avisa que «ya lo atiende» él mismo. */
  telefonoDeQuien?: string | null;
}): Promise<number> {
  try {
    const retirados = await sql<{ dedupe_key: string; recipient_phone: string; channel: string }[]>`
      update advisor_notifications n
      set atendido_por = ${input.quien}, atendido_at = now(), updated_at = now()
      from conversations c
      where c.id = n.conversation_id and n.conversation_id = ${input.conversationId}
        and n.cycle = c.current_cycle
        and n.event_type = any(${[...EVENTOS_NECESITA_ASESOR]}::text[])
        and n.atendido_at is null
        and n.created_at > now() - interval '24 hours'
      returning n.dedupe_key, n.recipient_phone, n.channel
    `;
    if (!retirados.length) return 0;
    const [conversation] = await sql<{ name: string | null; phone: string }[]>`
      select name, phone from conversations where id = ${input.conversationId}
    `;
    const mio = input.telefonoDeQuien ? tel9(input.telefonoDeQuien) : null;
    const porClave = new Map<string, string[]>();
    for (const r of retirados) {
      if (mio && tel9(r.recipient_phone) === mio) continue;
      porClave.set(r.dedupe_key, [...(porClave.get(r.dedupe_key) ?? []), r.recipient_phone]);
    }
    for (const [clave, telefonos] of porClave) {
      await enviarPushAAsesores(telefonos, {
        titulo: `✅ Ya lo atiende ${input.quien}`,
        cuerpo: `${conversation?.name ?? conversation?.phone ?? "El cliente"} · no hace falta que entres`,
        ruta: `#/ticket/${input.conversationId}`,
        etiqueta: clave,
      });
    }
    emitLiveEvent("sync", input.conversationId);
    return retirados.length;
  } catch (error) {
    console.warn("⚠️ No se pudo retirar el aviso del resto:", error instanceof Error ? error.message : error);
    return 0;
  }
}

/**
 * NADIE ENTRÓ EN 10 MINUTOS (R-15): el «necesita asesor» suena UNA vez más, a
 * los mismos que recibieron el primero.
 *
 * «Nadie entró» = nadie abrió el chat (`atendido_at`) y no hay ningún mensaje
 * de una persona después del aviso. El re-aviso es otro aviso con la clave
 * `<clave>:otra-vez`: el índice único (clave, teléfono) es lo que garantiza
 * «una sola vez» aunque dos procesos barran a la vez o el servicio se reinicie.
 * Por WhatsApp solo sale como texto con la ventana abierta; nunca como plantilla.
 */
export async function reavisarPedidosSinAtender(ahora: Date = new Date()): Promise<number> {
  const desde = new Date(ahora.getTime() - REAVISO_TOPE_MS);
  const hasta = new Date(ahora.getTime() - REAVISO_MS);
  const pendientes = await sql<{
    dedupe_key: string; conversation_id: number; cycle: number; event_type: AdvisorEventType; telefonos: string[];
  }[]>`
    select n.dedupe_key, n.conversation_id, n.cycle, n.event_type,
      array_agg(distinct n.recipient_phone) as telefonos
    from advisor_notifications n
    join conversations c on c.id = n.conversation_id
    where n.event_type = any(${[...EVENTOS_NECESITA_ASESOR]}::text[])
      and n.dedupe_key not like ${`%${SUFIJO_REAVISO}`}
      and n.atendido_at is null
      and n.created_at <= ${hasta} and n.created_at > ${desde}
      and c.status = 'open' and c.current_cycle = n.cycle
      and not exists (
        select 1 from advisor_notifications r where r.dedupe_key = n.dedupe_key || ${SUFIJO_REAVISO}
      )
      and not exists (
        select 1 from messages m
        where m.conversation_id = n.conversation_id and m.direction = 'outbound'
          and m.created_at > n.created_at
          and m.author_kind is distinct from 'bot' and m.type <> 'note'
      )
    group by n.dedupe_key, n.conversation_id, n.cycle, n.event_type
    order by min(n.created_at)
    limit 30
  `;
  let avisados = 0;
  for (const p of pendientes) {
    const r = await notifyAdvisor({
      conversationId: Number(p.conversation_id),
      cycle: p.cycle,
      eventType: p.event_type,
      dedupeKey: `${p.dedupe_key}${SUFIJO_REAVISO}`,
      title: "Sigue esperando: nadie ha entrado al chat",
      reason: "Pasaron 10 minutos desde el aviso y el cliente sigue sin que una persona le conteste.",
      action: "Abre el chat y contéstale. Cuando alguien entre, este aviso se retira del resto.",
      soloA: p.telefonos,
      sinPlantilla: true,
    }).catch((error) => {
      console.warn("⚠️ El re-aviso no salió:", error instanceof Error ? error.message : error);
      return { sent: false };
    });
    if (r.sent) avisados += 1;
  }
  return avisados;
}

/** Cuánto puede tener el mensaje del cliente para que todavía valga avisar. */
const RESPUESTA_FRESCA_MS = 5 * 60 * 1000;

/**
 * «TU CLIENTE RESPONDIÓ» (R-16): el cliente contestó y lo último que se le
 * había mandado lo escribió un asesor desde el panel. Le llega SOLO a ese
 * asesor; a los demás no les dice nada.
 *
 *  · El autor sale de `messages.metadata.autor` (lo guarda el panel). Lo del
 *    celular del local no trae autor: no se sabe a quién avisar, y no se avisa
 *    a todos por las dudas.
 *  · Varios mensajes seguidos del cliente suenan UNA vez (R-19): la clave del
 *    aviso es el mensaje del asesor al que contestan, no cada mensaje.
 *  · Solo respuestas de los últimos minutos: un reinicio no puede soltar avisos
 *    de conversaciones de ayer.
 *
 * Se llama con cada mensaje que entra (ver `rutas/avisosV3.ts`). Nunca lanza.
 */
export async function avisarClienteRespondio(conversationId: number, ahora: Date = new Date()): Promise<{
  sent: boolean;
  motivo?: string;
}> {
  try {
    const [fila] = await sql<{
      cycle: number; entrante: string; entrante_at: Date;
      saliente_id: number | null; author_kind: string | null; autor: string | null;
    }[]>`
      select c.current_cycle as cycle, u.content as entrante, u.created_at as entrante_at,
        s.id as saliente_id, s.author_kind, s.metadata->>'autor' as autor
      from conversations c
      join lateral (
        select id, content, created_at from messages
        where conversation_id = c.id and direction = 'inbound'
        order by id desc limit 1
      ) u on true
      left join lateral (
        select id, author_kind, metadata from messages
        where conversation_id = c.id and direction = 'outbound' and type <> 'note' and id < u.id
        order by id desc limit 1
      ) s on true
      where c.id = ${conversationId} and c.status = 'open'
    `;
    if (!fila) return { sent: false, motivo: "sin mensaje del cliente" };
    if (ahora.getTime() - fila.entrante_at.getTime() > RESPUESTA_FRESCA_MS) return { sent: false, motivo: "respuesta vieja" };
    if (!fila.saliente_id || !fila.author_kind || fila.author_kind === "bot") return { sent: false, motivo: "lo último lo escribió el bot" };
    const autor = fila.autor?.trim();
    if (!autor || autor === "clave admin") return { sent: false, motivo: "no se sabe qué asesor escribió" };

    const dedupeKey = `${conversationId}:${fila.cycle}:cliente_respondio:${fila.saliente_id}`;
    const [ya] = await sql<{ id: number }[]>`select id from advisor_notifications where dedupe_key = ${dedupeKey} limit 1`;
    if (ya) return { sent: false, motivo: "ya se avisó de esta respuesta" };

    const telefono = await telefonoDelAutor(autor);
    if (!telefono) return { sent: false, motivo: `${autor} no está en la lista de quienes reciben avisos` };

    const r = await notifyAdvisor({
      conversationId,
      cycle: fila.cycle,
      eventType: "cliente_respondio",
      dedupeKey,
      // Lo que escribió va en el título: es lo que se lee en la notificación.
      title: `Escribió: «${fila.entrante.replace(/\s+/g, " ").trim().slice(0, 120)}»`,
      reason: "Te contestó a lo que le escribiste desde el panel.",
      action: "Abre el chat y contéstale.",
      soloA: [telefono],
    });
    return { sent: r.sent, motivo: r.error };
  } catch (error) {
    const motivo = error instanceof Error ? error.message : String(error);
    console.warn("⚠️ «Tu cliente respondió» no salió:", motivo);
    return { sent: false, motivo };
  }
}

/**
 * El teléfono de asesor de quien firma un mensaje del panel: el que eligió al
 * activar las notificaciones o, si no, el asesor que se llama igual.
 */
async function telefonoDelAutor(autor: string): Promise<string | null> {
  const [sub] = await sql<{ advisor_phone: string }[]>`
    select advisor_phone from push_subscriptions
    where lower(user_name) = lower(${autor}) and advisor_phone is not null and advisor_phone <> ''
    order by created_at desc limit 1
  `;
  const activos = await asesoresActivos();
  if (sub) {
    const llave = tel9(sub.advisor_phone);
    const porNumero = activos.find((a) => tel9(a.telefono) === llave);
    if (porNumero) return porNumero.telefono;
  }
  const { elegirAsesorPorNombre } = await import("./ventanaDelAsesor.js");
  return elegirAsesorPorNombre(autor, activos)?.telefono ?? null;
}
