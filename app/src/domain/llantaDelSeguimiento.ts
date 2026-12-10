/**
 * QUÉ LLANTA NOMBRA EL SEGUIMIENTO Y QUÉ DIJO EL CLIENTE DE ELLA (Sprint 3,
 * auditoría 9-dic-2026, familia «Seguimiento automático que no lee el chat»).
 *
 *   · 3810 / 3225: el cliente eligió la WINRUN R330 (botón «2») y el seguimiento
 *     le «recordó la que le recomendé: KENDA KR20» a $84.99.
 *   · 3038: «La verdad ninguna gracias» y al otro día la Falken de $809.60.
 *   · 2022 / 2052: «Muy caro» y otra vez «¿Se la separo?» con el mismo precio.
 *
 * Puro: lee lo que el CLIENTE escribió o tocó (botón, número, marca, precio) y
 * lo que la lámina GUARDÓ; nunca el texto del bot. Lo junta
 * `services/followUps.ts` (`llantaDelSeguimiento`) y lo escribe
 * `domain/followUpMessages.ts`.
 */
import { esObjecionDePrecio } from "./objecionDePrecio.js";
import { loQueEscribioElCliente } from "./medioDelCliente.js";
import { posicionElegida, type LineaDeLista } from "./listaDeOpciones.js";
import { mantieneLaVenta } from "./sinSeguimiento.js";

/** De dónde sale la llanta que nombra el seguimiento: en este orden manda. */
export type OrigenDeLaLlanta = "cotizada" | "elegida" | "recomendada";

/** Lo último que el cliente dijo de lo que vio. */
export type ObjecionALaLlanta = "precio" | "rechazo";

const normal = (t: string) => t.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");

/**
 * «Ninguna», «no me sirve», «no gracias», «otra marca»: no quiere ESO que vio.
 * Una pregunta en el mismo mensaje no lo deshace («No me sirve, ¿tiene otra?»
 * sigue siendo que esa no): el seguimiento no puede recordársela igual.
 */
export function rechazaLaLlanta(texto: string | null | undefined): boolean {
  const n = normal(loQueEscribioElCliente(texto)).trim();
  if (!n) return false;
  return /\bningun[oa]s?\b/.test(n)
    || /\bno\s+(?:me\s+)?(?:sirve|sirven|interesa|interesan|gusta|gustan|convence|convencen|conviene)\b/.test(n)
    || /\bno\s+gracias\b/.test(n)
    || /^(?:no|nop|nel|mejor\s+no)[\s.,!]*$/.test(n)
    || /\b(?:otra|otras)\s+marcas?\b/.test(n);
}

/** ¿El mensaje ELIGE o PIDE algo (sigue la venta)? Corta la búsqueda de una objeción más vieja. */
function eligeOPide(texto: string): boolean {
  return posicionElegida(texto) !== null || mantieneLaVenta(texto);
}

/**
 * Lo último que el cliente dijo de lo que tiene a la vista, o null. Recibe sus
 * mensajes POSTERIORES a la lámina o la cotización, del más nuevo al más viejo.
 * Un acuse, una reacción o un sticker no cambian nada y se saltan; un mensaje
 * que elige o pide algo después de la objeción la deja atrás.
 */
export function objecionALaLlanta(respuestasDelMasNuevo: readonly (string | null | undefined)[]): ObjecionALaLlanta | null {
  for (const crudo of respuestasDelMasNuevo) {
    const texto = loQueEscribioElCliente(crudo);
    if (!texto) continue;
    if (esObjecionDePrecio(texto)) return "precio";
    if (rechazaLaLlanta(texto)) return "rechazo";
    if (eligeOPide(texto)) return null;
  }
  return null;
}

/** «opcion:2:c1» (el id del botón que tocó) → 2. */
export function posicionDelBoton(botonId: string | null | undefined): number | null {
  const m = /^opcion:(\d+)\b/.exec(botonId ?? "");
  return m ? Number(m[1]) : null;
}

/**
 * «2 necesito de 110.40» (3225): el cliente nombra la opción por SU precio. El
 * número tiene que coincidir al centavo con un precio por llanta (tarjeta o
 * efectivo) o un total de UNA sola línea de la lista que vio.
 */
export function posicionPorPrecio(texto: string | null | undefined, lista: readonly LineaDeLista[]): number | null {
  const escrito = loQueEscribioElCliente(texto);
  const numeros = [...escrito.matchAll(/\$?\s*(\d{2,4}(?:[.,]\d{1,2})?)/g)]
    .map((m) => Number(m[1].replace(",", ".")))
    .filter((v) => Number.isFinite(v) && v >= 20);
  if (!numeros.length) return null;
  const iguales = (a: number, b: number | null | undefined) => b !== null && b !== undefined && Math.abs(a - b) < 0.005;
  const coinciden = lista.filter((l) => numeros.some((v) =>
    iguales(v, l.precio) || iguales(v, l.total) || iguales(v, l.efectivo ?? null) || iguales(v, l.totalEfectivo ?? null)));
  return coinciden.length === 1 ? coinciden[0].n : null;
}
