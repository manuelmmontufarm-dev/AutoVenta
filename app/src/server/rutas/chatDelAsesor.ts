/**
 * EL CHAT DEL ASESOR (checklist v3 de Depot, 24-dic-2026): lo que el asesor
 * manda desde el panel además de texto, fotos y piezas.
 *
 * Hoy: la UBICACIÓN de una sucursal como pin de WhatsApp (R-04). Joaquín:
 * el cliente pregunta «¿dónde quedan?» y el asesor tenía que salir del panel
 * a copiar la dirección. El pin sale con el nombre y la dirección del local,
 * tal como están en el perfil del negocio (`negocio.locales`), y queda en el
 * chat a nombre de quien lo mandó (`metadata.autor`).
 *
 * El envío a la Graph API va acá y no en `wa/client.ts` porque ese archivo es
 * de otro sprint; cuando se integre, `enviarPinDeLocal` puede mudarse allá.
 */
import type express from "express";
import { config } from "../../config.js";
import { sql } from "../../db/client.js";
import { negocio } from "../../negocio/index.js";
import type { Local } from "../../negocio/perfil.js";
import { quienEnElPanel, registrarAccion, fotoDelTicket } from "../../services/accionesDelPanel.js";
import { getChannelConfig } from "../../services/channel.js";
import { appendMessage, pauseBot, setConversationAssignee } from "../../services/conversations.js";
import { emitLiveEvent } from "../../services/liveEvents.js";
import { authorizeConversationOutbound } from "../../services/whatsappPolicy.js";
import { registrarEnviado } from "../../wa/outboundRegistry.js";

const VENTANA_CERRADA = "No se pudo mandar la ubicación porque se cerró la ventana de 24 h. Puede mandarle la plantilla para retomar la venta.";

const plano = (texto: string): string =>
  texto.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]/g, "");

/**
 * El local que pidió el panel: por slug, por nombre o por nombre corto. Con un
 * solo local y sin pedir ninguno, es ese. Nunca adivina entre dos.
 */
export function localPedido(pedido: unknown, locales: readonly Local[] = negocio.locales): Local | null {
  const clave = plano(String(pedido ?? ""));
  if (!clave) return locales.length === 1 ? locales[0] : null;
  return locales.find((l) => [l.slug, l.nombre, l.nombreCorto].some((n) => plano(n) === clave)) ?? null;
}

/** El cuerpo del mensaje `location` de WhatsApp para un local. */
export function pinDeLocal(to: string, local: Pick<Local, "nombre" | "direccion" | "lat" | "lng">) {
  return {
    messaging_product: "whatsapp",
    to,
    type: "location",
    location: { latitude: local.lat, longitude: local.lng, name: local.nombre, address: local.direccion },
  };
}

/** Manda el pin. Un reintento solo si falló la red o Meta contestó 5xx. */
async function enviarPinDeLocal(to: string, local: Local): Promise<string | undefined> {
  const canal = await getChannelConfig();
  if (!canal.token || !canal.phoneId) {
    throw new Error("Canal de WhatsApp sin configurar: pon el token y el Phone ID en Ajustes → Canal.");
  }
  let ultimo = "No se pudo enviar la ubicación";
  for (let intento = 1; intento <= 2; intento += 1) {
    let respuesta: Response;
    try {
      respuesta = await fetch(`${config.whatsapp.graphBaseUrl}/${canal.phoneId}/messages`, {
        method: "POST",
        headers: { Authorization: `Bearer ${canal.token}`, "Content-Type": "application/json" },
        body: JSON.stringify(pinDeLocal(to, local)),
      });
    } catch (error) {
      ultimo = error instanceof Error ? error.message : String(error);
      continue;
    }
    const datos = (await respuesta.json().catch(() => ({}))) as {
      messages?: { id?: string }[];
      error?: { message?: string; code?: number };
    };
    if (respuesta.ok) {
      // El eco de este envío vuelve por el webhook: que no parezca el celular del local.
      registrarEnviado(datos.messages?.[0]?.id);
      return datos.messages?.[0]?.id;
    }
    ultimo = `WhatsApp no aceptó la ubicación: ${datos.error?.message ?? respuesta.status}${datos.error?.code ? ` (${datos.error.code})` : ""}`;
    if (respuesta.status < 500) break;
  }
  throw new Error(ultimo);
}

export function registrarChatDelAsesor(router: express.Router): void {
  router.post("/hub/tickets/:id/ubicacion", async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return res.status(400).json({ ok: false, error: "Conversación inválida" });
    const local = localPedido((req.body as { local?: unknown } | null)?.local);
    if (!local) {
      return res.status(400).json({
        ok: false,
        error: `Elija la sucursal: ${negocio.locales.map((l) => l.nombreCorto || l.nombre).join(" o ")}.`,
      });
    }
    try {
      const [conversacion] = await sql<{ id: number; phone: string }[]>`
        select id, phone from conversations where id = ${id}
      `;
      if (!conversacion) return res.status(404).json({ ok: false, error: "Conversación no encontrada" });
      const decision = await authorizeConversationOutbound({ conversationId: id, contentType: "text", actor: "owner" });
      if (!decision.allowed) {
        return res.status(409).json({
          ok: false,
          error: decision.code === "window_closed" ? VENTANA_CERRADA : `Envío bloqueado por seguridad: ${decision.code}`,
          policyCode: decision.code,
        });
      }
      const autor = quienEnElPanel(req);
      const antes = await fotoDelTicket(id);
      const providerId = await enviarPinDeLocal(conversacion.phone, local);
      await appendMessage(id, "assistant", `📍 ${local.nombre}`, providerId, {
        type: "location",
        authorKind: "owner",
        status: "sent",
        metadata: { autor, local: local.slug, direccion: local.direccion, lat: local.lat, lng: local.lng, origen: "panel" },
      });
      // Como cuando escribe: la conversación pasa a manos del asesor.
      await pauseBot(id, undefined, "persona_escribio");
      await setConversationAssignee(id, "human", "persona_escribio");
      await registrarAccion(id, "mensaje", autor, { adjunto: "ubicacion", local: local.slug }, antes);
      emitLiveEvent("message", id);
      emitLiveEvent("sync", id);
      res.json({ ok: true, id: providerId ?? null, local: local.nombre, direccion: local.direccion });
    } catch (error) {
      console.error("❌ ubicacion:", error);
      res.status(502).json({ ok: false, error: error instanceof Error ? error.message : "No se pudo enviar la ubicación" });
    }
  });
}
