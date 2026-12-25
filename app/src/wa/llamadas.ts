/**
 * LLAMADA ENTRANTE AL NÚMERO DEL BOT → SE CONTESTA POR CHAT (checklist v3, R-26).
 *
 * Reunión Manuel–Joaquín del 24-dic-2026: hay clientes que LLAMAN al WhatsApp
 * del negocio. Ese número lo atiende el bot y nadie contesta la llamada: el
 * cliente oye el tono, cuelga y no sabe que por escrito sí lo atienden.
 *
 * `whatsapp-api-js` despacha el campo `calls` del webhook (`on.call.connect` al
 * entrar la llamada y `on.call.terminate` al cortarse) y hasta hoy nadie lo
 * escuchaba. Acá se contesta con UN mensaje de texto:
 *
 *   «Le atiendo por aquí, por chat 🙂 … Si prefiere llamar, este es el número
 *    de <sucursal>: <teléfono>.»
 *
 * Reglas (decididas en el plan):
 *  · una respuesta por llamada: `connect` y `terminate` de la misma llamada
 *    cuentan una sola vez;
 *  · máximo una cada 30 minutos por cliente, aunque llame cinco veces;
 *  · con el teléfono de la sucursal que el cliente eligió, o los de todas; el
 *    teléfono sale del perfil (`locales[].telefono`). Un local sin teléfono no
 *    se nombra, y si ninguno lo tiene el mensaje ofrece al asesor en vez de
 *    inventar un número;
 *  · la llamada no se acepta ni se rechaza: no hay nadie para hablar y
 *    rechazarla es otra llamada a Meta que no hace falta;
 *  · solo llamadas que inició el CLIENTE, y solo si el bot está prendido. Si el
 *    chat es de un asesor o la ventana no deja escribir, el envío lo frena la
 *    política de siempre (`sendCustomerText`) y no sale nada.
 *
 * OJO: Meta manda este evento solo si el número tiene las llamadas de la API
 * activadas y la app está suscrita al campo `calls`. Si no lo manda, esto no
 * corre nunca y no rompe nada: queda listo.
 */
import { sql } from "../db/client.js";
import { negocio } from "../negocio/index.js";
import { isBotActive } from "../services/botPower.js";
import { appendMessage, getOrCreateConversation } from "../services/conversations.js";
import { sendCustomerText } from "./client.js";

/** Minutos que tienen que pasar para volver a contestarle una llamada al mismo cliente. */
export const MINUTOS_ENTRE_RESPUESTAS = 30;

/** La marca con la que se guarda la respuesta: es el HECHO que frena la siguiente. */
export const PIEZA_DE_RESPUESTA_A_LLAMADA = "respuesta_a_llamada";

export interface LocalConTelefono {
  nombre: string;
  nombreCorto?: string;
  telefono?: string | null;
}

/** Puro: ¿ya pasó el tiempo para contestar otra llamada de este cliente? */
export function puedeResponderLaLlamada(ultimaRespuesta: Date | null | undefined, ahora: Date): boolean {
  if (!ultimaRespuesta) return true;
  return ahora.getTime() - ultimaRespuesta.getTime() >= MINUTOS_ENTRE_RESPUESTAS * 60_000;
}

const mismoLocal = (local: LocalConTelefono, elegido: string) => {
  const buscado = elegido.trim().toLowerCase();
  return local.nombre.toLowerCase() === buscado || (local.nombreCorto ?? "").toLowerCase() === buscado;
};

/**
 * Puro: el texto con el que se contesta la llamada. Con local elegido y
 * teléfono, el de ese local; si no, los de todos los que lo tengan; sin ningún
 * teléfono cargado en el perfil, se ofrece al asesor.
 */
export function respuestaALaLlamada(locales: readonly LocalConTelefono[], localElegido?: string | null): string {
  const entrada = "Le atiendo por aquí, por chat 🙂 Escríbame qué llanta busca y le ayudo.";
  const conTelefono = locales.filter((l) => (l.telefono ?? "").trim());
  const elegido = localElegido ? conTelefono.find((l) => mismoLocal(l, localElegido)) : undefined;
  const nombre = (l: LocalConTelefono) => l.nombreCorto ?? l.nombre;
  if (elegido) return `${entrada} Si prefiere llamar, este es el número de la sucursal ${nombre(elegido)}: ${elegido.telefono!.trim()}.`;
  if (conTelefono.length === 1) return `${entrada} Si prefiere llamar, este es el número de la sucursal ${nombre(conTelefono[0])}: ${conTelefono[0].telefono!.trim()}.`;
  if (conTelefono.length > 1) {
    return `${entrada} Si prefiere llamar, estos son los números de las sucursales: ${conTelefono.map((l) => `${nombre(l)} ${l.telefono!.trim()}`).join(" · ")}.`;
  }
  return `${entrada} Si prefiere hablar con una persona, escríbame «quiero un asesor» y le aviso enseguida.`;
}

/** Clientes con una respuesta en curso: `connect` y `terminate` llegan casi juntos. */
const enCurso = new Set<string>();

export type ResultadoDeLaLlamada = "respondida" | "ya_respondida" | "bot_apagado" | "no_enviada" | "en_curso";

/**
 * Contesta por chat una llamada entrante. Nunca lanza: una llamada que no se
 * pudo contestar no puede tumbar el webhook.
 */
export async function atenderLlamadaEntrante(input: {
  from: string;
  name?: string;
  callId?: string;
  ahora?: Date;
}): Promise<ResultadoDeLaLlamada> {
  const { from } = input;
  if (enCurso.has(from)) return "en_curso";
  enCurso.add(from);
  try {
    if (!(await isBotActive())) return "bot_apagado";
    // `false`: una llamada sobre una venta cerrada no abre un ciclo nuevo.
    const conversation = await getOrCreateConversation(from, input.name, false);
    const [ultima] = await sql<{ created_at: Date }[]>`
      select created_at from messages
      where conversation_id = ${conversation.id} and direction = 'outbound'
        and metadata->>'piece' = ${PIEZA_DE_RESPUESTA_A_LLAMADA}
      order by created_at desc limit 1
    `;
    if (!puedeResponderLaLlamada(ultima?.created_at, input.ahora ?? new Date())) {
      console.log(`📞 Llamada de la conv ${conversation.id}: ya se le contestó por chat hace menos de ${MINUTOS_ENTRE_RESPUESTAS} min.`);
      return "ya_respondida";
    }
    const [ficha] = await sql<{ nearest_store: string | null }[]>`
      select nearest_store from conversations where id = ${conversation.id}
    `;
    const texto = respuestaALaLlamada(negocio.locales, ficha?.nearest_store);
    let sentId: string | undefined;
    try {
      sentId = await sendCustomerText(conversation.id, from, texto);
    } catch (error) {
      // Ventana cerrada, chat en manos de un asesor, baja: no se le escribe.
      console.log(`📞 Llamada de la conv ${conversation.id}: no se contestó por chat (${error instanceof Error ? error.message : error}).`);
      return "no_enviada";
    }
    await appendMessage(conversation.id, "assistant", texto, sentId, {
      authorKind: "bot", status: "sent",
      metadata: { oferta: null, piece: PIEZA_DE_RESPUESTA_A_LLAMADA, ...(input.callId ? { call_id: input.callId } : {}) },
    });
    console.log(`📞 Llamada entrante en la conv ${conversation.id}: se contestó por chat.`);
    return "respondida";
  } catch (error) {
    console.error(`❌ No se pudo atender la llamada de ${from}:`, error);
    return "no_enviada";
  } finally {
    enCurso.delete(from);
  }
}

interface EventoDeLlamada {
  from: string;
  name?: string;
  call: { id?: string; direction?: string };
}

const atender = async ({ from, name, call }: EventoDeLlamada): Promise<void> => {
  // Las que inició el negocio no son «el cliente llamó».
  if (call.direction && call.direction !== "USER_INITIATED") return;
  await atenderLlamadaEntrante({ from, name, callId: call.id });
};

/**
 * Lo que se registra en `whatsapp-api-js` (`on.call`). Se contesta al ENTRAR
 * la llamada; `terminate` está por si Meta solo avisa el corte (llamada
 * perdida): el candado de los 30 minutos hace que cuenten una sola vez.
 */
export const manejadoresDeLlamada = { connect: atender, terminate: atender };
