/**
 * Envía la foto propia de UNA llanta como imagen suelta (chat 2979, 10-dic-2026).
 * Ver domain/fotoDelProducto.ts. Usa el mismo `sendImage` de las piezas y deja
 * la fila guardada con `piece: "product_photo"` y el código: es el hecho de que
 * la foto salió.
 */
import { catalogPhoto } from "../render/assets.js";
import { sendImage } from "../wa/client.js";
import { appendMessage } from "./conversations.js";
import { findByCode } from "./catalog.js";
import { fotoPropiaDe, nombreParaLaFoto } from "../domain/fotoDelProducto.js";

export interface FotoCargada {
  bytes: Buffer;
  mime: "image/png" | "image/jpeg";
}

/** La foto propia del producto ya leída (PNG o JPEG), o null si no hay una que se pueda mandar. */
export async function cargarFotoPropia(producto: { imageUrl?: string | null; imageSource?: string | null }): Promise<FotoCargada | null> {
  const url = fotoPropiaDe(producto);
  if (!url) return null;
  const foto = await catalogPhoto(url).catch(() => null);
  const m = foto ? /^data:(image\/(?:png|jpeg));base64,(.+)$/.exec(foto.dataUri) : null;
  if (!m) return null;
  return { bytes: Buffer.from(m[2], "base64"), mime: m[1] as FotoCargada["mime"] };
}

/** Manda la foto de la llanta `codigo`. true si salió. */
export async function enviarFotoDelProducto(conversationId: number, to: string, codigo: string): Promise<boolean> {
  const producto = findByCode(codigo);
  if (!producto) return false;
  const foto = await cargarFotoPropia(producto);
  if (!foto) return false;
  const nombre = nombreParaLaFoto(producto);
  const pie = `*${nombre}*`;
  const filename = `Foto-${codigo}.${foto.mime === "image/png" ? "png" : "jpg"}`;
  try {
    const providerId = await sendImage(conversationId, to, foto.bytes, pie, filename, "bot", foto.mime);
    await appendMessage(conversationId, "assistant", `Foto: ${nombre}`, providerId, {
      type: "image",
      authorKind: "bot",
      status: "sent",
      metadata: { piece: "product_photo", code: codigo, filename, oferta: null },
    });
    console.log(`📷 Foto de ${codigo} (${nombre}) enviada en la conv ${conversationId}.`);
    return true;
  } catch (error) {
    console.error(`❌ La foto de ${codigo} no salió en la conv ${conversationId}:`, error);
    return false;
  }
}
