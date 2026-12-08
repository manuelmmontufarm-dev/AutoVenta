import { sinFrasesDelTema } from "./respuestaDelTema.js";
import { politica, type PoliticaComercial } from "../negocio/politica.js";

/**
 * LOS DATOS QUE EL CLIENTE PREGUNTA Y EL BOT NO TENÍA.
 *
 * Dos casos de la auditoría del 8 al 11-sep, los dos con la respuesta a la
 * vista y fuera del alcance del bot.
 *
 * PAGOS · conv 17804, tras una cotización de $1.563:
 *
 *   CLIENTE: «Si se realiza el pago con tarjeta cuanto sube el valor disculpe»
 *   BOT: «El valor de la cotización ya está enviado; no puedo confirmar
 *         recargos de tarjeta por este medio.»
 *   ASESOR, 22 min después: «Con pagos con tarjeta no sube el precio. Y puede
 *         diferir a 3 y 6 meses sin intereses»
 *
 * El dato estaba impreso en el pie de la imagen que el bot acababa de mandar,
 * como texto dibujado en el PNG: para él no existía. Ahora vive acá, en el
 * dominio, y de acá lo toman el prompt y la pieza — una sola fuente.
 *
 * LONAS · tres clientes preguntaron de cuántas lonas es una llanta (convs
 * 16974, 18294 y 18880) y las tres veces el bot dijo que no tenía el dato.
 * Estaba en el nombre del producto que él mismo estaba mostrando: «KENDA
 * LT245/75 R16 120Q KR29 10PR TL» — ese «10PR» son diez lonas (ply rating).
 */

/**
 * Las lonas de un producto, leídas de su nombre. `null` cuando el nombre no
 * las dice, que es lo correcto: inventar un número de lonas es prometer una
 * capacidad de carga que la llanta puede no tener.
 *
 * Se exige la forma «NPR» pegada, que es como la escribe el fabricante. Un
 * número suelto del nombre («10.50», «120Q») no son lonas.
 */
export function lonasDelProducto(nombre: string | null | undefined): number | null {
  if (!nombre) return null;
  const m = /\b(\d{1,2})\s?PR\b/i.exec(nombre);
  if (!m) return null;
  const lonas = Number(m[1]);
  // El rango real: de 4 lonas (auto) a 20 (camión pesado).
  return lonas >= 4 && lonas <= 20 ? lonas : null;
}

/**
 * Qué se puede decir sobre el pago, palabra por palabra.
 *
 * Es la misma política que el pie de la pieza imprime desde agosto; acá se
 * escribe una vez para que el bot pueda responderla cuando se la preguntan en
 * texto, sin tener que leer la imagen.
 *
 * Desde el 4-nov-2026 la arma la política comercial del cliente
 * (`negocio/politicas/<id>.ts`): Depot sale con la frase de siempre, palabra
 * por palabra. Sin formas de pago confirmadas devuelve "" — y quien la usa
 * NO promete nada (ver `hayPoliticaDePagos`).
 */
export function politicaDePagos(p: PoliticaComercial = politica): string {
  if (!p.formasDePago.length) return "";
  const partes: string[] = [];
  // «Con tarjeta no es más caro» solo se afirma junto con el diferido sin
  // intereses que el negocio confirmó: sin ese dato, la tarjeta se nombra como
  // una forma de pago más y no se promete nada sobre recargos.
  const tarjetaConCuotas = p.formasDePago.includes("tarjeta") && Boolean(p.cuotasSinIntereses);
  if (tarjetaConCuotas) {
    partes.push(`Con tarjeta *no* es más caro: no sube, es el mismo precio y se puede diferir a ${p.cuotasSinIntereses}.`);
  }
  if (p.descuentoEnEfectivo) partes.push(p.descuentoEnEfectivo);
  else if (p.precioIgualConCualquierPago) partes.push(p.precioIgualConCualquierPago);
  const yaDichas = new Set([
    tarjetaConCuotas ? "tarjeta" : "",
    p.descuentoEnEfectivo || p.precioIgualConCualquierPago ? "efectivo" : "",
    // «En efectivo o por transferencia también es el mismo precio»: la nombra.
    !p.descuentoEnEfectivo && p.precioIgualConCualquierPago ? "transferencia" : "",
  ]);
  const resto = p.formasDePago.filter((forma) => !yaDichas.has(forma));
  if (resto.length) partes.push(`${partes.length ? "También se acepta" : "Se acepta"} ${enLista(resto)}.`);
  return partes.join(" ");
}

/** «efectivo, tarjeta y transferencia». */
function enLista(cosas: readonly string[]): string {
  return cosas.length <= 1 ? (cosas[0] ?? "") : `${cosas.slice(0, -1).join(", ")} y ${cosas[cosas.length - 1]}`;
}

/** ¿El negocio tiene formas de pago confirmadas? Sin ellas no se promete ni se inyecta nada. */
export function hayPoliticaDePagos(p: PoliticaComercial = politica): boolean {
  return p.formasDePago.length > 0;
}

/** ¿El negocio da descuento por pagar en efectivo? Sin él, el candado `sin_descuento_negado` se apaga. */
export function hayDescuentoEnEfectivo(p: PoliticaComercial = politica): boolean {
  return hayPoliticaDePagos(p) && Boolean(p.descuentoEnEfectivo);
}

/**
 * ¿El negocio cobra LO MISMO en efectivo que con tarjeta? (Depot desde el
 * 8-dic-2026.) Con esto, decir que en efectivo hay descuento es lo inventado.
 */
export function hayPrecioIgualConCualquierPago(p: PoliticaComercial = politica): boolean {
  return hayPoliticaDePagos(p) && !p.descuentoEnEfectivo && Boolean(p.precioIgualConCualquierPago);
}

/**
 * ¿El texto ya trae la respuesta COMPLETA sobre el pago, según la política?
 *
 * Para Depot son las dos mitades de Manuel (12-sep 21:37): con tarjeta no sube
 * (o el diferido), y en efectivo hay descuento. Un negocio sin cuotas o sin
 * descuento no exige esas mitades; sin ninguna de las dos, basta con que el
 * texto nombre alguna de sus formas de pago.
 */
export function respondeElPagoCompleto(texto: string, p: PoliticaComercial = politica): boolean {
  const conCuotas = p.formasDePago.includes("tarjeta") && Boolean(p.cuotasSinIntereses);
  // Mismo precio con cualquier pago (Depot, 8-dic): la otra mitad es decir que
  // en efectivo es el MISMO precio, que es justo lo que `niegaDescuentoEnEfectivo` lee.
  if (hayPrecioIgualConCualquierPago(p)) {
    return (!conCuotas || respondeElPago(texto)) && niegaDescuentoEnEfectivo(texto);
  }
  if (!conCuotas && !p.descuentoEnEfectivo) {
    const n = texto.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
    return p.formasDePago.some((forma) => n.includes(forma.normalize("NFD").replace(/[̀-ͯ]/g, "")));
  }
  return (!conCuotas || respondeElPago(texto)) && (!p.descuentoEnEfectivo || mencionaDescuentoEnEfectivo(texto));
}

/** ¿El cliente está preguntando cómo puede pagar? */
export function preguntaPorElPago(texto: string | null | undefined): boolean {
  const n = (texto ?? "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
  if (!n.trim()) return false;
  return /\btarjeta\b|\bdiferi\w*\b|\bcuotas?\b|\bmeses sin inter\w*\b|\brecargo\b|\bcredito\b|\bdebito\b|\bcomo (?:puedo )?pag\w*\b|\bformas? de pago\b|\befectivo\b|\btransferencia\b/.test(n);
}

/**
 * ¿El texto YA contiene la respuesta sobre el pago?
 *
 * Se pregunta por la respuesta y no por la evasiva, a propósito. La primera
 * versión de este candado buscaba cómo se escapaba el modelo («no puedo
 * confirmar», «lo valida el asesor») y el modelo cambiaba la redacción en cada
 * corrida: «El valor de la cotización ya está enviado; no puedo confirmar
 * recargos por este medio» (conv 17804), «las condiciones exactas se las
 * confirma el asesor», «se las confirma el asesor en el local». Perseguir
 * frases es un juego que se pierde.
 *
 * El hecho, en cambio, es uno solo: con tarjeta el precio es el mismo y hay
 * diferido sin intereses. O está dicho, o no está.
 */
export function respondeElPago(texto: string): boolean {
  const n = texto.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  const mismoPrecio = /\bno sube\b|\bmismo precio\b|\bprecio es el mismo\b|\bes el mismo precio\b|\bsin recargo\b|\bno hay recargo\b|\bno tiene recargo\b/.test(n);
  const diferido = /\bsin inter[ée]s\w*\b|\bsin intereses\b|\b3 y 6 meses\b/.test(n);
  return mismoPrecio || diferido;
}

/**
 * ¿El texto dice que en efectivo hay descuento? La otra mitad de la respuesta
 * desde el 12-sep: quien pregunta si la tarjeta sube tiene que enterarse de que
 * el efectivo baja.
 */
export function mencionaDescuentoEnEfectivo(texto: string): boolean {
  const n = texto.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  return /\befectivo\b|\bcash\b/.test(n) && /\bdescuento\b/.test(n);
}

/**
 * ¿La frase NIEGA el descuento en efectivo?
 *
 * La política dice lo contrario (en efectivo SÍ hay descuento, que se confirma
 * en el local), y en 6 chats de la semana del 21-sep el modelo lo negó a veces:
 * «el precio es el mismo en efectivo, tarjeta o transferencia», «no hay
 * descuento adicional por pago en efectivo». El prompt ya lo dice y el modelo
 * lo contradice al azar: por eso es un candado (`sin_descuento_negado`).
 *
 * Se decide por FRASE y hace falta que la frase hable del efectivo (efectivo,
 * cash, contado): «con tarjeta el precio es el mismo» es verdad y no se toca.
 * Se normaliza sin tildes ni mayúsculas, porque el texto viene del modelo y
 * cambia de redacción en cada corrida. Una frase que afirma («sí hay
 * descuento») no es negación aunque diga «el mismo precio» de la tarjeta.
 */
export function niegaDescuentoEnEfectivo(texto: string | null | undefined): boolean {
  const n = (texto ?? "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
  if (!/\b(?:efectivo|cash|contado)\b/.test(n)) return false;
  // Afirma el descuento («sí hay descuento», «hay un descuento»): no lo niega.
  if (/(?<!\bno )(?<!\bni )(?<!\btampoco )\bhay (?:un |algun |el )?(?:descuentos?|rebajas?)\b/.test(n)) return false;
  const negacionDelDescuento =
    /\b(?:no (?:hay|existe|existen|tenemos|manejamos|aplicamos|aplica|damos|ofrecemos|hacemos|contamos con|se (?:maneja|hace|aplica|ofrece|da))|sin|ningun|tampoco hay)\b[^.!?]{0,40}\b(?:descuentos?|rebajas?|promocion(?:es)?)\b/.test(n)
    || /\b(?:descuentos?|rebajas?)\b[^.!?]{0,40}\bno (?:aplica|existe|hay|se maneja|se hace)\b/.test(n);
  const mismoPrecio =
    /\b(?:mismo|igual) (?:precio|valor|costo)\b|\b(?:precio|valor|costo)s? (?:es |son |queda |quedan |sigue |siguen |se mantiene |se mantienen )?(?:el |los )?(?:mismos?|igual(?:es)?)\b|\bno (?:cambia|cambian|varia|varian|baja|bajan) (?:el |los )?(?:precio|valor|costo)s?\b|\b(?:precio|valor|costo)s? no (?:cambia|cambian|varia|varian|baja|bajan)\b|\bse mantiene el (?:precio|valor)\b/.test(n);
  return negacionDelDescuento || mismoPrecio;
}

/**
 * ¿La frase AFIRMA que pagando en efectivo hay un descuento aparte?
 *
 * Es lo contrario de `niegaDescuentoEnEfectivo` y sirve al negocio que cobra lo
 * mismo con cualquier pago (Depot desde el 8-dic-2026): «en efectivo sí hay un
 * descuento, que se lo confirman en el local» era la política de antes y el
 * modelo (o el Guardián, o un seguimiento viejo) la puede seguir repitiendo.
 * No cuenta la frase que dice que el descuento es PARA TODOS («el 25 % de
 * descuento es para todos, pague en efectivo o con tarjeta»): eso es verdad.
 */
export function afirmaDescuentoEnEfectivo(texto: string | null | undefined): boolean {
  const n = sinTildes(texto ?? "");
  if (!/\b(?:efectivo|cash|contado)\b/.test(n)) return false;
  if (!/\bdescuent\w*\b|\brebaj\w*\b|\bmas barat\w*\b/.test(n)) return false;
  if (niegaDescuentoEnEfectivo(texto)) return false;
  return !/\bpara todos\b|\bpague como pague\b|\bcualquier (?:forma|medio)\b|\bsea cual sea\b|\bpague (?:en efectivo|con tarjeta) o\b/.test(n);
}

/** Quita del borrador las frases que afirman un descuento por pagar en efectivo. */
export function sinDescuentoAfirmado(texto: string): { texto: string; quitadas: string[] } {
  return sinFrasesDelTema(texto, afirmaDescuentoEnEfectivo);
}

/**
 * Quita del borrador las frases que niegan el descuento en efectivo. Devuelve
 * el texto limpio y cuántas quitó; el resto del turno queda tal cual.
 */
export function sinDescuentoNegado(texto: string): { texto: string; quitadas: string[] } {
  return sinFrasesDelTema(texto, niegaDescuentoEnEfectivo);
}


/**
 * LAS FRASES DE PAGO QUE NO DAN LA RESPUESTA SE QUITAN.
 *
 * Producción, 12-sep-2026 17:32 (conv 3). El candado ponía la política cuando
 * faltaba, pero dejaba lo que el Guardián había escrito, y el cliente leyó las
 * dos cosas en el mismo turno:
 *
 *   «Con tarjeta el precio es el mismo: no sube y no hay recargo…»
 *   «Sobre el pago con tarjeta, no le puedo confirmar un recargo desde aquí…»
 *
 * Se decide por tema y por frase: una frase que habla de pago y no trae la
 * respuesta (ni es la política) sale. El resto del turno queda igual.
 */
export function sinPagoSinRespuesta(texto: string, opciones: { estricto?: boolean } = {}): string {
  const frase = politicaDePagos();
  // Estricto: la política va a entrar entera, así que ninguna otra frase de
  // pago se queda, ni siquiera una correcta (se leería repetida).
  return sinFrasesDelTema(texto, (f) =>
    preguntaPorElPago(f) && !frase.includes(f) && (Boolean(opciones.estricto) || !respondeElPago(f))).texto;
}

/**
 * LO QUE EL NEGOCIO NO CONFIRMÓ LO CONFIRMA UN ASESOR.
 *
 * Producción Competimotor, 17-nov-2026 21:25 (conv 40), tras cotizar 4 Falken:
 *
 *   CLIENTE: «en efectivo cuánto sale?»
 *   BOT: «Se acepta efectivo, transferencia y tarjeta de crédito.»
 *   CLIENTE: «y si pago en efectivo hay descuento?»
 *   BOT: «Se acepta efectivo, transferencia y tarjeta de crédito. …»
 *
 * Mundillantas no dijo si hay descuento por efectivo (`descuentoEnEfectivo`
 * en null). El prompt ya manda al asesor lo que no está en la política, pero
 * `el_pago_se_responde` borraba esa frase (no traía «no sube» ni «sin
 * intereses») y ponía las formas de pago, que no contestan nada. Manuel: lo
 * que es propio de la empresa y no está especificado, que lo confirme un asesor.
 */
export const DESCUENTO_LO_CONFIRMA_EL_ASESOR =
  "Si hay algún descuento por pagar en efectivo, eso se lo confirma un asesor del local.";

const sinTildes = (t: string) => t.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");

/** ¿El cliente pregunta si en efectivo hay descuento, o cuánto sale en efectivo? */
export function preguntaPorDescuentoEnEfectivo(texto: string | null | undefined): boolean {
  const n = sinTildes(texto ?? "");
  if (!/\b(?:efectivo|cash|contado)\b/.test(n)) return false;
  return /\bdescuentos?\b|\brebajas?\b|\bmas barat\w*\b|\bmenos\b|\bcuanto\b|\bprecio\b|\bvalor\b|\bsale\b|\bqueda\b/.test(n);
}

/**
 * Quita del borrador lo que el bot diría del descuento o del pago sin tenerlo
 * confirmado («no hay descuento», «sí hay descuento», «se acepta…»). Se queda
 * la frase con el precio de la cotización, que es un hecho del catálogo,
 * mientras no hable de descuento ni diga que en efectivo es igual.
 */
export function sinFrasesDeDescuentoSinDato(texto: string): string {
  return sinFrasesDelTema(texto, (f) => {
    const n = sinTildes(f);
    const deDescuento = /\bdescuent\w*\b|\brebaj\w*\b/.test(n);
    if (!deDescuento && /\$\s?\d/.test(f) && !niegaDescuentoEnEfectivo(f)) return false;
    return deDescuento || preguntaPorElPago(f);
  }).texto;
}
