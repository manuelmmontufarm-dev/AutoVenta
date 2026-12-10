/**
 * QUÉ LLANTA NOMBRA EL SEGUIMIENTO Y QUÉ DIJO EL CLIENTE DE ELLA (Sprint 3,
 * auditoría 9-dic-2026, familia «Seguimiento automático que no lee el chat»).
 *
 *   · 3810 / 3225: el cliente eligió la WINRUN R330 (botón «2») y el seguimiento
 *     le «recordó la que le recomendé: KENDA KR20» a $84.99.
 *   · 3038: «La verdad ninguna gracias» y al otro día la Falken de $809.60.
 *   · 2022 / 2052: «Muy caro» y otra vez «¿Se la separo?» con el mismo precio.
 *
 * Puro: lee lo que el CLIENTE escribió o tocó (botón, número, marca, precio, el
 * sí a una oferta) y los hechos guardados al enviar; nunca el texto del bot. Lo junta
 * `services/followUps.ts` (`llantaDelSeguimiento`) y lo escribe
 * `domain/followUpMessages.ts`.
 */
import { esObjecionDePrecio } from "./objecionDePrecio.js";
import { loQueEscribioElCliente } from "./medioDelCliente.js";
import { loQueEligio, type Escalones, type OpcionListada } from "./eleccionDelCliente.js";
import { posicionElegida } from "./listaDeOpciones.js";
import type { OpcionDeVitrina } from "./eleccionDeVitrina.js";
import { aceptaLaOferta, ofertaVigente, type FilaDelHilo } from "./ofertaVigente.js";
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

/**
 * LA QUE ELIGIÓ EL CLIENTE, leída del hilo del ciclo con los dueños únicos del
 * Sprint 2 — nunca con lecturas propias ni del texto del bot:
 *   · `loQueEligio` (`domain/eleccionDelCliente.ts`): posición («la 2», que es
 *     también lo que deja el botón), marca o modelo, y el precio que la lista
 *     mostró («2 necesito de 110.40», 3225), contra `metadata.lista` de la lámina.
 *   · La oferta de UNA llanta guardada al enviar (`metadata.oferta`,
 *     `ofertaVigente`) que el cliente aceptó (`aceptaLaOferta`): Mundillantas
 *     281, «¿Le cotizo la TOWNHALL TH-93?» → «Si» → «Cuánto salen».
 * Mira los mensajes del cliente desde `desde` (lo posterior a la lámina), del
 * más nuevo al más viejo; el primero que señala una llanta manda.
 */
export function laElegidaEnElHilo(input: {
  /** Las filas del ciclo, de la más vieja a la más nueva. */
  hilo: readonly FilaDelHilo[];
  /** Índice de la primera fila posterior a la lámina (0 si no hubo lámina). */
  desde: number;
  vitrina: readonly OpcionDeVitrina[];
  escalones: Escalones | null;
  lista: readonly OpcionListada[] | null;
}): string | null {
  const { hilo, desde, vitrina, escalones, lista } = input;
  for (let i = hilo.length - 1; i >= Math.max(0, desde); i--) {
    const fila = hilo[i];
    if (fila.role !== "user") continue;
    const texto = loQueEscribioElCliente(typeof fila.content === "string" ? fila.content : "");
    if (!texto) continue;
    const salientes: string[] = [];
    for (let j = i - 1; j >= 0 && salientes.length < 3; j--) {
      const previa = hilo[j];
      if (previa.role === "assistant" && previa.type !== "note" && typeof previa.content === "string") salientes.unshift(previa.content);
    }
    const anterior = salientes.length ? salientes.join("\n") : null;
    const eligio = vitrina.length ? loQueEligio(texto, anterior, null, vitrina, escalones, 0, null, lista) : null;
    if (eligio && "codigo" in eligio) return eligio.codigo;
    const leida = ofertaVigente(hilo.slice(0, i + 1));
    if (leida.fuente === "hecho" && leida.oferta?.codigo && aceptaLaOferta(leida, texto)) return leida.oferta.codigo;
  }
  return null;
}
