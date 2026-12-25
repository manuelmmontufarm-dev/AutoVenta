import type { Mensaje } from "./types";

/*
 * El chat del asesor (checklist v3 de Depot, 24-dic-2026).
 *
 * Quién escribió cada mensaje: el servidor lo guarda en `metadata.autor` cuando
 * sale del panel. Lo que se contesta desde el celular del local no lo trae (es
 * un solo número para todos), y con la clave de administración tampoco hay
 * nombre: esos dos quedan como «Asesor» a secas.
 *
 * Las funciones de etiqueta son puras (sin DOM ni React): se prueban desde
 * `app/test/chatDelAsesor.test.ts`.
 */

/** Lo que guarda el servidor cuando la llamada vino con la clave y sin usuario. */
const CLAVE_ADMIN = "clave admin";

/** El nombre de quien escribió el mensaje desde el panel, si se sabe. */
export function autorDelMensaje(msg: Pick<Mensaje, "rol" | "metadata">): string | null {
  if (msg.rol !== "vendedor") return null;
  const autor = (msg.metadata as { autor?: unknown } | undefined)?.autor;
  if (typeof autor !== "string") return null;
  const limpio = autor.trim();
  return limpio && limpio.toLowerCase() !== CLAVE_ADMIN ? limpio : null;
}

/** La firma debajo de la burbuja: el cliente, «Bot», «Asesor Noemi» o «Asesor». */
export function quienEscribio(msg: Pick<Mensaje, "rol" | "metadata">, nombreCliente = "Cliente"): string {
  if (msg.rol === "cliente") return nombreCliente;
  if (msg.rol === "bot") return "Bot";
  const autor = autorDelMensaje(msg);
  return autor ? `Asesor ${autor}` : "Asesor";
}

/**
 * Quién tiene la conversación: el autor del ÚLTIMO mensaje de un asesor. Si ese
 * último salió del celular del local no se sabe quién fue, y no se le pone el
 * nombre de quien escribió antes.
 */
export function ultimoAsesor(mensajes: readonly Pick<Mensaje, "rol" | "metadata">[]): string | null {
  for (let i = mensajes.length - 1; i >= 0; i -= 1) {
    if (mensajes[i].rol === "vendedor") return autorDelMensaje(mensajes[i]);
  }
  return null;
}

/** El lado «humano» del interruptor «Quién contesta». `corto` es para el teléfono. */
export function etiquetaContestan(mensajes: readonly Pick<Mensaje, "rol" | "metadata">[], enPausa: boolean, corto = false): string {
  const asesor = enPausa ? ultimoAsesor(mensajes) : null;
  if (!asesor) return corto ? "Ustedes" : "Contestan ustedes";
  return corto ? asesor.split(/\s+/)[0] : `Contesta ${asesor}`;
}

/** La línea de la hoja de plantilla: a nombre de quién queda. Sin usuario no se dice nada. */
export function aNombreDe(usuario: { nombre?: string | null } | null | undefined): string | null {
  const nombre = usuario?.nombre?.trim();
  return nombre ? `Saldrá a nombre de ${nombre}` : null;
}

/** Manda al cliente el pin de WhatsApp de una sucursal (nombre y dirección). */
export async function enviarUbicacion(ticketId: number, local: string): Promise<{ ok: true; local: string; direccion: string }> {
  // Import perezoso: `realSource` lee `window`, y este módulo también se carga en las pruebas.
  const { authHeaders } = await import("./realSource");
  const r = await fetch(`/api/hub/tickets/${ticketId}/ubicacion`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...authHeaders() },
    body: JSON.stringify({ local }),
  });
  const cuerpo = (await r.json().catch(() => ({}))) as { ok?: boolean; error?: string; local?: string; direccion?: string };
  if (!r.ok || cuerpo.ok === false) throw new Error(cuerpo.error || `Error ${r.status}`);
  return { ok: true, local: cuerpo.local ?? local, direccion: cuerpo.direccion ?? "" };
}
