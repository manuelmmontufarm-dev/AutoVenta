/**
 * Adapter de WhatsApp Cloud API.
 *
 * ENTRANTE (webhook): whatsapp-api-js (Secreto31126, MIT) valida la firma y el
 * challenge. La instancia se construye con initWa() al arrancar, ya con el
 * canal resuelto desde DB/entorno (ver services/channel.ts).
 *
 * SALIENTE (enviar texto/PDF/imagen): Graph API directa con el token resuelto
 * en cada llamada. Así el dueño puede pegar un token nuevo en Ajustes → Canal
 * y surte efecto sin reiniciar. Reintenta errores transitorios; no reintenta
 * los permanentes (ventana de 24 h cerrada, token inválido).
 */
import { WhatsAppAPI } from "whatsapp-api-js/middleware/express";
import { config } from "../config.js";
import { getChannelConfig, type ChannelConfig } from "../services/channel.js";
import { assertConversationOutbound } from "../services/whatsappPolicy.js";
import type { OutboundActor } from "../domain/whatsappPolicy.js";
import { conPresentacion } from "../domain/saludo.js";
import { yaHabiaEscritoAntes } from "../domain/firstContact.js";
import { esClienteQueVuelve } from "../domain/clienteQueVuelve.js";
import { ultimoSalienteDeOtroCiclo } from "../services/conversations.js";
import { sql } from "../db/client.js";
import { registrarEnviado } from "./outboundRegistry.js";

const GRAPH = config.whatsapp.graphBaseUrl;
// Si alguien apunta el bot a un host que no es Meta, tiene que verse en el log
// de arranque: es la diferencia entre una prueba de carga y no enviar nada.
if (!GRAPH.startsWith("https://graph.facebook.com")) {
  console.warn(`⚠️ Graph API apuntando a ${GRAPH} — NO es Meta. Solo debe pasar en pruebas.`);
}

let waInstance: WhatsAppAPI | null = null;
let messageHandler: WhatsAppAPI["on"]["message"];
let statusHandler: WhatsAppAPI["on"]["status"];
// Llamadas entrantes al número del bot (checklist v3, R-26). Ver `wa/llamadas.ts`.
let callHandlers: WhatsAppAPI["on"]["call"] = {};

/**
 * Envía texto al cliente con el gate de política de conversación (ventana 24h,
 * opt-out, etc.), sobre la Graph API (canal resuelto en runtime).
 */
export async function sendCustomerText(
  conversationId: number,
  to: string,
  body: string,
  actor: "bot" | "owner" | "worker" | "handoff_notice" = "bot",
): Promise<string | undefined> {
  await assertConversationOutbound({ conversationId, contentType: "text", actor });
  // Lo PRIMERO que el negocio le dice a alguien empieza saludando. El prompt ya
  // lo pedía, pero un prompt es una intención: bastaba que el modelo arrancara
  // directo con la pregunta por el aro para que la primera frase de la llantera
  // fuera un interrogatorio. Solo toca el primer texto de la conversación, y
  // solo si de verdad falta. El dueño escribiendo a mano nunca se toca.
  const texto = actor === "owner" ? body : await conSaludoSiEsElPrimerTexto(conversationId, body);
  return sendText(to, texto);
}

/**
 * Antepone el saludo si este es el primer texto que sale hacia el cliente.
 *
 * Se mira solo el historial de TEXTO: si una pieza salió antes (la guía de la
 * medida, por ejemplo), el saludo igual le toca al primer mensaje escrito, que
 * es donde el cliente lo lee. Ante cualquier error de base se devuelve el texto
 * tal cual — un saludo no vale romper un envío.
 */
async function conSaludoSiEsElPrimerTexto(conversationId: number, body: string): Promise<string> {
  try {
    const [previo] = await sql<{ id: number }[]>`
      select id from messages
      where conversation_id = ${conversationId}
        and direction = 'outbound'
        and type = 'text'
        -- Solo del CICLO vigente (31-ago): tras un reinicio —manual o por las
        -- 15 h de inactividad— la conversación empieza otra vez, y con ella la
        -- presentación. Sin este filtro, el saliente de un ciclo viejo hacía
        -- que el chat reabierto arrancara sin presentarse (producción, conv 3
        -- ciclos 36 y 37: «Hola, buenos días» recibió la guía de medidas).
        and cycle = (select current_cycle from conversations where id = ${conversationId})
      limit 1
    `;
    if (previo) return body;
    // EL CLIENTE QUE VUELVE (CM31, simulador Competimotor 18-nov): un ciclo
    // nuevo dentro de la MISMA visita —«ya compré» y minutos después un pedido
    // nuevo— no es una conversación nueva: no se le presenta el negocio otra
    // vez. Tras el /restart o el silencio largo, sí (regla de arriba).
    // Y quien ya había escrito antes, aunque no sea la misma visita, tampoco
    // (checklist v3, R-21): la única excepción es el /restart.
    const deOtroCiclo = await ultimoSalienteDeOtroCiclo(conversationId);
    if (esClienteQueVuelve(deOtroCiclo) || yaHabiaEscritoAntes(deOtroCiclo)) return body;
    const [conv] = await sql<{ name: string | null }[]>`
      select name from conversations where id = ${conversationId}
    `;
    // Al abrirse la conversación va la presentación completa, no un «hola»
    // pelado: decisión de Manuel del 31-ago. Si el turno ya trae la medida, la
    // presentación encabeza y debajo sigue la cotización.
    return conPresentacion(body, conv?.name ?? null);
  } catch {
    return body;
  }
}

/**
 * Alerta operativa al asesor configurado. Es un destinatario distinto del
 * cliente, por eso no reutiliza la ventana de la conversación comercial.
 */
/**
 * Aviso a un asesor. Sin `telefono` va al asesor del canal, que es el
 * comportamiento de siempre; con teléfono va a ese, para poder avisar a varios.
 */
export async function sendAdvisorText(
  body: string,
  telefono?: string,
): Promise<string | undefined> {
  const destino = telefono?.trim() || (await getChannelConfig()).sellerPhone;
  if (!destino) return undefined;
  return sendText(destino, body);
}

/**
 * Registra los handlers del webhook UNA vez (index.ts). Se re-aplican solos
 * cada vez que la instancia se reconstruye (p. ej. token pegado desde el panel).
 */
export function setWaHandlers(handlers: {
  message?: WhatsAppAPI["on"]["message"];
  status?: WhatsAppAPI["on"]["status"];
  call?: WhatsAppAPI["on"]["call"];
}): void {
  messageHandler = handlers.message;
  statusHandler = handlers.status;
  callHandlers = handlers.call ?? {};
  if (waInstance) {
    waInstance.on.message = messageHandler;
    waInstance.on.status = statusHandler;
    waInstance.on.call = callHandlers;
  }
}

/**
 * (Re)construye la instancia del webhook desde el canal efectivo (DB > entorno).
 * Sin credenciales completas devuelve null: el bot arranca igual y el webhook
 * queda inactivo hasta que se guarde el canal desde el panel (reloadWa).
 */
export async function initWa(): Promise<WhatsAppAPI | null> {
  const ch = await getChannelConfig();
  if (!ch.token || !ch.appSecret || !ch.verifyToken) {
    waInstance = null;
    return null;
  }
  waInstance = new WhatsAppAPI({
    token: ch.token,
    appSecret: ch.appSecret,
    webhookVerifyToken: ch.verifyToken,
  });
  waInstance.on.message = messageHandler;
  waInstance.on.status = statusHandler;
  waInstance.on.call = callHandlers;
  return waInstance;
}

/**
 * Reconstruye el webhook tras guardar el canal (PUT /api/channel): el token
 * nuevo entra en caliente, sin redeploy. Devuelve si quedó activo.
 */
export async function reloadWa(): Promise<boolean> {
  return (await initWa()) !== null;
}

/** Instancia actual del webhook, o null si el canal aún no está configurado. */
export function getWa(): WhatsAppAPI | null {
  return waInstance;
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

interface MetaError {
  message?: string;
  code?: number;
}

/** Traduce el error de Meta a algo accionable en español. */
function translateMetaError(error: MetaError | undefined, what: string): string {
  const msg = error?.message ?? "";
  if (error?.code === 131047 || /re-?engagement|24 hour/i.test(msg)) {
    return `No se pudo enviar ${what}: la ventana de 24 h está cerrada. El cliente tiene que escribir primero.`;
  }
  if (error?.code === 190 || /expired|invalid.*token/i.test(msg)) {
    return `No se pudo enviar ${what}: el token de WhatsApp expiró o es inválido. Actualízalo en Ajustes → Canal.`;
  }
  return `WhatsApp rechazó ${what}: ${msg || "error desconocido"}`;
}

function isPermanent(status: number, code?: number): boolean {
  // Ventana cerrada / token inválido / mal request: reintentar no ayuda.
  return code === 131047 || code === 190 || status === 400 || status === 401 || status === 403;
}

interface GraphSend {
  path: string;
  body: unknown;
}

/** POST a la Graph API con reintentos para errores transitorios (5xx / red). */
async function graphSend(
  what: string,
  build: (ch: ChannelConfig) => GraphSend,
): Promise<string | undefined> {
  const ch = await getChannelConfig();
  if (!ch.token || !ch.phoneId) {
    throw new Error(
      "Canal de WhatsApp sin configurar: pon el token y el Phone ID en Ajustes → Canal.",
    );
  }
  const { path, body } = build(ch);
  let lastError: unknown;
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    let response: Response;
    try {
      response = await fetch(`${GRAPH}/${path}`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${ch.token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(body),
      });
    } catch (networkError) {
      lastError = networkError;
      await sleep(attempt * 400);
      continue;
    }
    const data = (await response.json().catch(() => ({}))) as {
      messages?: { id?: string }[];
      error?: MetaError;
    };
    if (response.ok) {
      // El eco de este mismo mensaje va a volver por el webhook: se registra
      // ya para no confundirlo con un asesor escribiendo desde WhatsApp.
      registrarEnviado(data.messages?.[0]?.id);
      return data.messages?.[0]?.id;
    }
    if (isPermanent(response.status, data.error?.code)) {
      throw new Error(translateMetaError(data.error, what));
    }
    lastError = new Error(translateMetaError(data.error, what));
    await sleep(attempt * 400);
  }
  throw lastError instanceof Error ? lastError : new Error(String(lastError));
}

/**
 * Manda un mensaje con botones de respuesta (hasta 3), con el mismo gate de
 * política que el texto.
 *
 * El CUERPO que se envía es el mismo texto que se guarda en `messages`: los
 * detectores del dominio (`preguntamosElLocal`, `preguntamosElDia`) leen los
 * últimos salientes para entender la respuesta del cliente, y si aquí saliera
 * un texto distinto del que se persiste, el bot dejaría de reconocer lo que él
 * mismo preguntó.
 *
 * No lleva el saludo de `sendCustomerText`: un mensaje con botones nunca es el
 * primer texto de una conversación — siempre cierra un turno que ya venía.
 */
export async function sendCustomerButtons(
  conversationId: number,
  to: string,
  cuerpo: string,
  botones: readonly { id: string; titulo: string }[],
  actor: "bot" | "owner" | "worker" = "bot",
): Promise<string | undefined> {
  await assertConversationOutbound({ conversationId, contentType: "text", actor });
  return graphSend("el mensaje con botones", (ch) => ({
    path: `${ch.phoneId}/messages`,
    body: {
      messaging_product: "whatsapp",
      to,
      type: "interactive",
      interactive: {
        type: "button",
        body: { text: cuerpo },
        action: {
          buttons: botones.slice(0, 3).map((b) => ({
            type: "reply",
            reply: { id: b.id, title: b.titulo },
          })),
        },
      },
    },
  }));
}

export async function sendText(to: string, body: string): Promise<string | undefined> {
  return graphSend("el mensaje", (ch) => ({
    path: `${ch.phoneId}/messages`,
    body: { messaging_product: "whatsapp", to, type: "text", text: { body } },
  }));
}

/** Marca leído + "escribiendo…". Best-effort: nunca bloquea la respuesta. */
export async function showTyping(messageId: string): Promise<void> {
  const ch = await getChannelConfig();
  if (!ch.token || !ch.phoneId) return;
  await fetch(`${GRAPH}/${ch.phoneId}/messages`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${ch.token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      messaging_product: "whatsapp",
      status: "read",
      message_id: messageId,
      typing_indicator: { type: "text" },
    }),
  }).catch(() => {});
}

/**
 * Sube media a Meta y devuelve el media_id. Reintenta 1 vez: el upload es el
 * paso más frágil de la Graph API y su fallo dejaba al cliente sin cotización.
 */
async function uploadMedia(buf: Buffer, mime: string, filename: string): Promise<string> {
  const ch = await getChannelConfig();
  if (!ch.token || !ch.phoneId) {
    throw new Error(
      "Canal de WhatsApp sin configurar: pon el token y el Phone ID en Ajustes → Canal.",
    );
  }
  let lastError: unknown;
  for (let attempt = 1; attempt <= 2; attempt += 1) {
    try {
      const form = new FormData();
      form.append("messaging_product", "whatsapp");
      form.append("file", new Blob([new Uint8Array(buf)], { type: mime }), filename);
      const response = await fetch(`${GRAPH}/${ch.phoneId}/media`, {
        method: "POST",
        headers: { Authorization: `Bearer ${ch.token}` },
        body: form,
      });
      const data = (await response.json().catch(() => ({}))) as {
        id?: string;
        error?: MetaError;
      };
      if (response.ok && data.id) return data.id;
      lastError = new Error(data.error?.message ?? `Upload sin media_id (${response.status})`);
    } catch (err) {
      lastError = err;
    }
  }
  throw lastError instanceof Error ? lastError : new Error(String(lastError));
}

/**
 * Tope de lo que se baja a memoria. Meta acepta hasta 16 MB en audio y video,
 * pero de aquí solo salen fotos y notas de voz a la API de OpenAI: 8 MB cubre
 * de sobra el caso real y acota el pico de memoria.
 */
const TOPE_MEDIA_BYTES = 8 * 1024 * 1024;

/**
 * Baja media entrante (foto del cliente) de la Graph API: primero el metadato
 * del media_id (que trae una URL firmada de vida corta) y luego los bytes.
 *
 * Nunca lanza: una foto ilegible no puede tumbar el webhook — el llamador
 * responde igual pidiendo la medida por escrito.
 */
export async function downloadMedia(
  mediaId: string,
): Promise<{ bytes: Buffer; mimeType: string } | null> {
  try {
    const ch = await getChannelConfig();
    if (!ch.token) {
      console.warn("⚠️ downloadMedia sin token de canal");
      return null;
    }
    const auth = { Authorization: `Bearer ${ch.token}` };
    const metaResponse = await fetch(`${GRAPH}/${mediaId}`, {
      headers: auth,
      signal: AbortSignal.timeout(15000),
    });
    if (!metaResponse.ok) {
      console.warn(`⚠️ downloadMedia: metadato ${mediaId} respondió ${metaResponse.status}`);
      return null;
    }
    const meta = (await metaResponse.json().catch(() => ({}))) as {
      url?: string;
      mime_type?: string;
    };
    if (!meta.url) {
      console.warn(`⚠️ downloadMedia: metadato ${mediaId} sin url`);
      return null;
    }
    // La URL firmada también exige el Bearer: sin él Meta devuelve 401.
    const fileResponse = await fetch(meta.url, {
      headers: auth,
      signal: AbortSignal.timeout(15000),
    });
    if (!fileResponse.ok) {
      console.warn(`⚠️ downloadMedia: bytes de ${mediaId} respondieron ${fileResponse.status}`);
      return null;
    }
    // Tope explícito (16-ago). `arrayBuffer()` a pelo materializaba en RAM lo
    // que sirviera la URL firmada, y de ahí el buffer se convierte a base64
    // (+33%) y el SDK lo serializa a JSON: tres copias vivas por archivo, sin
    // semáforo que limite cuántas ocurren a la vez. En la instancia chica de
    // Railway, un par de medios pesados en paralelo es un pico que mata el
    // proceso. El tope se mira ANTES de bajar el cuerpo.
    const declarado = Number(fileResponse.headers.get("content-length"));
    if (Number.isFinite(declarado) && declarado > TOPE_MEDIA_BYTES) {
      await fileResponse.body?.cancel().catch(() => {});
      console.warn(`⚠️ downloadMedia: ${mediaId} declara ${declarado} B, sobre el tope de ${TOPE_MEDIA_BYTES} B`);
      return null;
    }
    const bytes = Buffer.from(await fileResponse.arrayBuffer());
    if (!bytes.length) {
      console.warn(`⚠️ downloadMedia: ${mediaId} vino vacío`);
      return null;
    }
    if (bytes.byteLength > TOPE_MEDIA_BYTES) {
      console.warn(`⚠️ downloadMedia: ${mediaId} pesa ${bytes.byteLength} B, sobre el tope; se descarta`);
      return null;
    }
    return { bytes, mimeType: meta.mime_type ?? "image/jpeg" };
  } catch (error) {
    console.warn(
      `⚠️ downloadMedia falló para ${mediaId}:`,
      error instanceof Error ? error.message : error,
    );
    return null;
  }
}

/** Sube un PDF a Meta y lo envía como documento. */
export async function sendPdf(
  conversationId: number,
  to: string,
  pdf: Buffer,
  filename: string,
  caption?: string,
  // El asesor también manda cotizaciones desde el chat del panel (22-nov): va como `owner`.
  actor: "bot" | "owner" = "bot",
): Promise<string | undefined> {
  await assertConversationOutbound({ conversationId, contentType: "pdf", actor });
  const mediaId = await uploadMedia(pdf, "application/pdf", filename);
  return graphSend("el PDF", (ch) => ({
    path: `${ch.phoneId}/messages`,
    body: {
      messaging_product: "whatsapp",
      to,
      type: "document",
      document: { id: mediaId, caption, filename },
    },
  }));
}

/**
 * Manda un PDF a un asesor.
 *
 * Va aparte de `sendPdf` porque ese exige un `conversationId` y pasa por
 * `assertConversationOutbound`: la política de la ventana de 24 h y el opt-out
 * protegen al CLIENTE, y el asesor no es un cliente — su chat es interno y no
 * tiene ciclo comercial al que colgarse. Colar el reporte del día por ahí
 * obligaría a inventar una conversación falsa sólo para pasar el guardia.
 */
export async function sendAdvisorPdf(input: {
  to: string;
  pdf: Buffer;
  filename: string;
  caption?: string;
}): Promise<string | undefined> {
  const mediaId = await uploadMedia(input.pdf, "application/pdf", input.filename);
  return graphSend("el PDF al asesor", (ch) => ({
    path: `${ch.phoneId}/messages`,
    body: {
      messaging_product: "whatsapp",
      to: input.to,
      type: "document",
      document: { id: mediaId, caption: input.caption, filename: input.filename },
    },
  }));
}

/** Sube una imagen PNG a Meta y la envía. */
export async function sendImage(
  conversationId: number,
  to: string,
  png: Buffer,
  caption?: string,
  filename = "cotizacion.png",
  // El ticket del cupón también sale desde el seguimiento, que habla como
  // `worker`: misma política que el texto de ese seguimiento.
  actor: "bot" | "owner" | "worker" = "bot",
  // Las piezas del bot son PNG; la foto que adjunta un asesor desde el panel es JPEG.
  mime: "image/png" | "image/jpeg" = "image/png",
): Promise<string | undefined> {
  await assertConversationOutbound({ conversationId, contentType: "image", actor });
  const mediaId = await uploadMedia(png, mime, filename);
  return graphSend("la imagen", (ch) => ({
    path: `${ch.phoneId}/messages`,
    body: {
      messaging_product: "whatsapp",
      to,
      type: "image",
      image: { id: mediaId, caption },
    },
  }));
}

/**
 * Envía una plantilla aprobada (para seguimientos fuera de la ventana de 24h),
 * vía Graph API. `biz_opaque_callback_data` correlaciona el intento en el status.
 */
export async function sendApprovedTemplate(input: {
  conversationId: number;
  to: string;
  templateName: string;
  language: string;
  variables: string[];
  /** Intento de seguimiento al que pertenece (para correlacionar el status). */
  attemptId?: number;
  /** Correlación propia cuando no es un seguimiento (p. ej. `recordatorio_visita:12`). */
  callbackData?: string;
  /**
   * Quién manda. El default sigue siendo `worker`, pero la campaña autorizada
   * por un asesor tiene que llegar como `authorized_campaign` (16-ago).
   *
   * `processFollowUpJob` ya autorizaba el job con ese actor, que es justo el
   * que la política deja pasar aunque la conversación esté en manos humanas.
   * Pero aquí se revalidaba a pelo como `worker`, y ese sí choca contra
   * `pause_on_human_control`. Como el paso previo (`advisor_review`) es
   * precisamente el que pone `assigned_to='human'`, la segunda compuerta
   * anulaba a la primera: el asesor autorizaba la campaña desde Oportunidades
   * y no salía nunca.
   */
  actor?: OutboundActor;
}): Promise<string | undefined> {
  await assertConversationOutbound({
    conversationId: input.conversationId,
    contentType: "template",
    actor: input.actor ?? "worker",
  });
  return graphSend("la plantilla", (ch) => ({
    path: `${ch.phoneId}/messages`,
    body: {
      messaging_product: "whatsapp",
      to: input.to,
      type: "template",
      biz_opaque_callback_data: input.callbackData ?? `followup_attempt:${input.attemptId}`,
      template: {
        name: input.templateName,
        language: { code: input.language },
        components: input.variables.length
          ? [
              {
                type: "body",
                parameters: input.variables.map((text) => ({ type: "text", text })),
              },
            ]
          : [],
      },
    },
  }));
}

/** Alerta al vendedor. En producción, fuera de la ventana de 24h esto debe ser
 * un template utility aprobado — TODO cuando exista el template. */
export async function notifySeller(summary: string): Promise<void> {
  const ch = await getChannelConfig();
  if (!ch.sellerPhone) return;
  await sendText(ch.sellerPhone, `🔔 *AutoVenta*\n${summary}`);
}

/**
 * Plantilla aprobada a un ASESOR (no a un cliente), fuera de su ventana de 24 h.
 *
 * El aviso de la mañana (19-nov-2026) existe justo para el asesor que no le
 * escribió al bot ayer: a él ningún texto libre le llega (131047). La plantilla
 * sí, y su botón «Listo» cuenta como un mensaje suyo, que reabre la ventana.
 * No pasa por `assertConversationOutbound` porque no hay conversación comercial
 * de por medio: es una notificación interna, como `sendAdvisorText`.
 */
export async function sendAdvisorTemplate(input: {
  to: string;
  templateName: string;
  language: string;
  variables: string[];
}): Promise<string | undefined> {
  // Con la cuenta sin método de pago Meta rechaza TODAS (131042): no se le
  // manda ninguna hasta la próxima prueba. Ver frenoDeAvisos.ts.
  const { plantillasSinPago } = await import("../services/frenoDeAvisos.js");
  const freno = await plantillasSinPago();
  if (freno) throw new Error(freno);
  return graphSend("la plantilla al asesor", (ch) => ({
    path: `${ch.phoneId}/messages`,
    body: {
      messaging_product: "whatsapp",
      to: input.to,
      type: "template",
      template: {
        name: input.templateName,
        language: { code: input.language },
        components: input.variables.length
          ? [{ type: "body", parameters: input.variables.map((text) => ({ type: "text", text })) }]
          : [],
      },
    },
  }));
}

export interface PlantillaEnMeta {
  id: string;
  name: string;
  status: string;
  category: string;
  language: string;
  /** El texto del cuerpo, tal como lo aprobó Meta. */
  texto?: string;
}

let wabaCache: { token: string; id: string } | null = null;

/**
 * La cuenta de WhatsApp (WABA) del token. No se guarda en el canal: se saca de
 * los permisos del propio token, que dicen a qué WABA puede gestionar. Así un
 * cliente nuevo no tiene un dato más que pegar en Ajustes.
 */
async function wabaDelToken(token: string): Promise<string> {
  // La guardada por el alta gana sobre WHATSAPP_WABA_ID: tras reconectar un
  // número, la variable de Railway puede seguir apuntando a la cuenta vieja.
  const { wabaId } = await getChannelConfig();
  if (wabaId) return wabaId;
  if (wabaCache?.token === token) return wabaCache.id;
  const r = await fetch(`${GRAPH}/debug_token?input_token=${encodeURIComponent(token)}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  const data = (await r.json().catch(() => ({}))) as {
    data?: { granular_scopes?: { scope: string; target_ids?: string[] }[] };
    error?: MetaError;
  };
  const id = data.data?.granular_scopes
    ?.find((s) => s.scope === "whatsapp_business_management")?.target_ids?.[0];
  if (!id) {
    throw new Error(
      data.error?.message
        ? `Meta no dejó leer la cuenta de WhatsApp: ${data.error.message}`
        : "El token no tiene permiso para gestionar plantillas (whatsapp_business_management).",
    );
  }
  wabaCache = { token, id };
  return id;
}

/** Las plantillas de la cuenta tal como las ve Meta hoy: estado y categoría. */
export async function listarPlantillasDeMeta(): Promise<PlantillaEnMeta[]> {
  const ch = await getChannelConfig();
  if (!ch.token) throw new Error("Canal de WhatsApp sin token: configúralo en Ajustes → Canal.");
  const waba = await wabaDelToken(ch.token);
  const r = await fetch(
    `${GRAPH}/${waba}/message_templates?fields=id,name,status,category,language,components&limit=200`,
    { headers: { Authorization: `Bearer ${ch.token}` } },
  );
  const data = (await r.json().catch(() => ({}))) as {
    data?: (PlantillaEnMeta & { components?: { type: string; text?: string }[] })[];
    error?: MetaError;
  };
  if (!r.ok) throw new Error(translateMetaError(data.error, "la lista de plantillas"));
  return (data.data ?? []).map(({ components, ...p }) => ({
    ...p,
    texto: components?.find((c) => c.type === "BODY")?.text,
  }));
}
