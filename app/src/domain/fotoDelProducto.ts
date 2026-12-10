/**
 * LA FOTO DE LA LLANTA QUE ACEPTÓ (Competimotor, chat 2979, decisión de Manuel
 * del 10-dic-2026). «Si y foto de la llanta» a «¿Se la cotizo?»: se cotiza la
 * llanta del HECHO de la oferta y, además, sale la foto real de esa llanta como
 * imagen suelta. Antes el bot contestaba «la imagen de opciones es la foto».
 *
 * Solo la foto PROPIA del modelo: la de reserva («Foto referencial», que
 * `fotoDeReserva` pone a los modelos sin foto) no es una foto de esa llanta y no
 * se manda. Sin foto propia, el texto lo dice en una frase.
 *
 * El hecho viaja en la huella del turno (`HERRAMIENTA_FOTO`) para que el
 * Guardián sepa qué pasó (domain/preguntaDirecta.ts) y en la fila de la imagen
 * (`piece: "product_photo"`, `code`).
 */
import { ETIQUETA_FOTO_REFERENCIAL } from "./catalogMedia.js";

export const HERRAMIENTA_FOTO = "foto_del_producto";

export interface FotoDelProducto {
  codigo: string;
  /** «MARCA DISEÑO MEDIDA», el pie de la foto. */
  nombre: string;
  estado: "se_envia" | "sin_foto_propia";
}

/** La URL de la foto propia del modelo, o null (sin foto o solo la de reserva). */
export function fotoPropiaDe(producto: { imageUrl?: string | null; imageSource?: string | null }): string | null {
  if (!producto.imageUrl) return null;
  if (producto.imageSource === ETIQUETA_FOTO_REFERENCIAL) return null;
  return producto.imageUrl;
}

export function nombreParaLaFoto(producto: { brand?: string | null; design?: string | null; sizeLabel?: string | null }): string {
  return [producto.brand, producto.design, producto.sizeLabel].filter(Boolean).join(" ").trim();
}

/** La línea que acompaña a la cotización: anuncia la foto o dice que no hay. */
export function lineaDeLaFoto(foto: FotoDelProducto): string {
  return foto.estado === "se_envia"
    ? `Le mando la foto de la *${foto.nombre}* 👇`
    : `De la *${foto.nombre}* no tengo una foto real a mano; si la necesita, un asesor se la puede tomar en el local.`;
}

export function huellaDeLaFoto(foto: FotoDelProducto): { herramienta: string; argumentos: string; resultado: string } {
  return {
    herramienta: HERRAMIENTA_FOTO,
    argumentos: JSON.stringify({ code: foto.codigo }),
    resultado: JSON.stringify({ estado: foto.estado, nombre: foto.nombre }),
  };
}

/** Lo que la huella del turno dice de la foto, o null si el turno no trató ninguna. */
export function fotoEnLaHuella(
  huella: readonly { herramienta: string; argumentos: string; resultado: string }[],
): FotoDelProducto | null {
  const h = [...huella].reverse().find((x) => x.herramienta === HERRAMIENTA_FOTO);
  if (!h) return null;
  try {
    const { code } = JSON.parse(h.argumentos) as { code?: string };
    const { estado, nombre } = JSON.parse(h.resultado) as { estado?: FotoDelProducto["estado"]; nombre?: string };
    if (!code || (estado !== "se_envia" && estado !== "sin_foto_propia")) return null;
    return { codigo: code, nombre: nombre ?? "", estado };
  } catch {
    return null;
  }
}
