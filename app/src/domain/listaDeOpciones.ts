/**
 * LA LISTA ESCRITA DE LAS OPCIONES, CON PRECIO.
 *
 * Familia: «el cliente vio la imagen de opciones y nunca vio un precio escrito;
 * el bot y sus seguimientos siguen preguntando qué prioriza». Unos 25 chats en
 * una semana (caso +593 99 571 0785, D-Max 255/70R16): el cliente escribió
 * «¿qué precio tiene?», llegó la lámina con tres tarjetas y el menú
 * «1) Costo 2) Equilibrio 3) Premium», y de ahí en adelante ni el turno ni los
 * seguimientos automáticos le dijeron un número: le repitieron «¿qué prioriza:
 * duración, comodidad o precio?». Preguntar el criterio a quien pidió el precio
 * es devolverle su pregunta.
 *
 * La lista y la pregunta viven AQUÍ, en una sola fuente pura, y de aquí las
 * leen los tres que las necesitan: el texto que acompaña la lámina
 * (`buildCierreOpciones`), los seguimientos (`followUpMessages`) y los hechos
 * del guardián — que si no ven estas cifras, las borra.
 *
 * El orden es de MENOR a MAYOR precio a propósito: así «la 1 / la 2 / la 3» que
 * escribe el cliente coincide con Costo / Equilibrio / Premium, que es lo que
 * `respuestaDePreferencia` ya entiende por «1», «2» y «3».
 */
import { opcionEnDigitos } from "./opcionEnLetras.js";
import { cuentaConRotulo, type SegundaLlanta } from "./promocionDeTemporada.js";
import { politica } from "../negocio/politica.js";

export interface OpcionConPrecio {
  /** «KENDA KR20» — marca y modelo, tal como sale en la lámina. */
  nombre: string;
  /** Precio unitario con IVA, el mismo que imprime la lámina y firma la cotización. */
  precio: number;
  /** Para deduplicar (tres escalones con el mismo código son una sola opción). */
  codigo?: string | null;
  /**
   * Black Friday: el juego con las pares al −60 %, hecho por `segundaLlantaDe`
   * con la MISMA cantidad de la lista. Con ella, el total es el de la promo.
   */
  segundaLlanta?: SegundaLlanta | null;
  /**
   * Sprint 2 (Competimotor, `politica.ventaConDosPrecios`): el precio por llanta
   * en efectivo o transferencia (Precio C, nunca más caro que `precio`). Null o
   * ausente: la línea sale como siempre, con un solo precio (Depot).
   */
  efectivo?: number | null;
  /** «Black Friday hasta el sábado 5-dic» si la llanta está en una promoción vigente de la tabla `promociones`. */
  promocion?: string | null;
  /**
   * La medida de la tarjeta («185/55R15»). Solo se escribe en la línea cuando
   * dos opciones comparten nombre (chat 3640: dos WINRUN R330 de aro 15).
   */
  medida?: string | null;
}

export interface LineaDeLista {
  n: number;
  codigo?: string | null;
  nombre: string;
  precio: number;
  total: number;
  segundaLlanta?: SegundaLlanta | null;
  /** Sprint 2: efectivo o transferencia por llanta y por la cantidad (ver `OpcionConPrecio.efectivo`). */
  efectivo?: number | null;
  totalEfectivo?: number | null;
  promocion?: string | null;
  medida?: string | null;
}

const dinero = (v: number) => `$${v.toFixed(2)}`;

/**
 * Hasta 3 opciones la lista va NUMERADA y se elige con «la 1, la 2 o la 3»: el
 * número es el escalón (Costo / Equilibrio / Premium) y toda la lectura de la
 * respuesta (`posicionElegida`, `escalonContestado`, `opcionPorPosicion`) está
 * hecha para eso. Con MÁS de 3 (Competimotor: Falken + Winrun + Kenda + la de
 * mayor inventario, o «qué más tiene») la lista va con VIÑETAS y la pregunta es
 * «¿Cuál le cotizo?»: un «4» pelado sería ambiguo con 4 llantas, y el cliente
 * contesta con la marca, que `eleccionDeLaVitrina` ya entiende.
 */
export const MAX_NUMERADA = 3;
const centavos = (v: number) => Math.round(v * 100) / 100;

/**
 * Las opciones ordenadas de menor a mayor precio y con el total del juego.
 * `null` si no hay dos o tres opciones con precio: con una sola no hay nada
 * que elegir (esa ruta es otra) y sin precio no hay lista que valga.
 */
export function armarLista(
  opciones: readonly OpcionConPrecio[],
  cantidad: number,
  /**
   * Cuántas opciones caben en la lista. 3 es la escalera de siempre (Depot); un
   * cliente con `politica.recomendacionPorMarca` (Competimotor) manda las de su
   * lámina, hasta 6. Con más de 3 la lista va con viñetas y sin número (ver
   * `MAX_NUMERADA`).
   */
  maximo = MAX_NUMERADA,
): LineaDeLista[] | null {
  const vistos = new Set<string>();
  const unicas = opciones.filter((o) => {
    const llave = (o.codigo ?? o.nombre).toLowerCase();
    if (vistos.has(llave)) return false;
    vistos.add(llave);
    return true;
  });
  if (unicas.length < 2 || unicas.length > maximo) return null;
  if (unicas.some((o) => !Number.isFinite(o.precio) || o.precio <= 0)) return null;
  const c = Number.isInteger(cantidad) && cantidad >= 1 ? cantidad : 4;
  // NUNCA DOS CON EL MISMO NOMBRE VISIBLE SIN SU MEDIDA (chat 3640, 8-dic, «185/15»):
  // dos WINRUN R330 de 185/55R15 y 185/60R15 salían como dos líneas iguales, y
  // `estructurarTurno` borraba la segunda por «misma idea». La medida las separa.
  const repetidos = new Set(
    unicas.map((o) => o.nombre.trim().toUpperCase()).filter((n, i, todos) => todos.indexOf(n) !== i),
  );
  const nombreVisible = (o: OpcionConPrecio) => {
    const nombre = o.nombre.trim();
    const medida = o.medida?.trim();
    return repetidos.has(nombre.toUpperCase()) && medida && !nombre.toUpperCase().includes(medida.toUpperCase())
      ? `${nombre} ${medida}`
      : nombre;
  };
  return [...unicas]
    .sort((a, b) => a.precio - b.precio)
    .map((o, i) => ({
      n: i + 1,
      codigo: o.codigo ?? null,
      nombre: nombreVisible(o),
      precio: centavos(o.precio),
      total: o.segundaLlanta ? o.segundaLlanta.totalConIva : centavos(o.precio * c),
      ...(o.segundaLlanta ? { segundaLlanta: o.segundaLlanta } : {}),
      // El efectivo solo con un precio por llanta (sin la cuenta de la 2.ª llanta)
      // y nunca más caro que con tarjeta: si no, la línea queda con un precio.
      ...(!o.segundaLlanta && Number.isFinite(o.efectivo) && o.efectivo! > 0
        ? { efectivo: centavos(Math.min(o.efectivo!, o.precio)), totalEfectivo: centavos(Math.min(o.efectivo!, o.precio) * c) }
        : {}),
      ...(o.promocion ? { promocion: o.promocion } : {}),
      ...(o.medida ? { medida: o.medida } : {}),
    }));
}

/**
 * Las opciones de la LÁMINA en el orden de la lista escrita: de menor a mayor
 * precio, con el mismo orden estable que `armarLista`. Así la tarjeta de arriba
 * es «la 1» del texto (Manuel, 17-nov: la imagen iba de la más cara a la más
 * barata y el texto al revés).
 */
export function ordenDeLaLista<T extends { minimumPriceWithTax?: number | null }>(productos: readonly T[]): T[] {
  return [...productos].sort((a, b) => (a.minimumPriceWithTax ?? 0) - (b.minimumPriceWithTax ?? 0));
}

/**
 * `1 · KENDA KR20 — $80.50 c/u · 4 = $322.00`; con Black Friday, la cuenta de
 * la lámina: `1 · KENDA KR601 — 2 × $181.69 + 2 × $72.68 = $508.74 (−60 % en la 2.ª llanta)`.
 */
export function lineaDeLista(l: LineaDeLista, cantidad: number, numerada = true): string {
  const cabeza = numerada ? `${l.n} ·` : "•";
  if (l.efectivo != null && l.totalEfectivo != null && !l.segundaLlanta) return lineaConDosPrecios(l, cantidad, cabeza);
  if (l.segundaLlanta) {
    return `${cabeza} ${l.nombre} — ${cuentaConRotulo(cantidad, l.segundaLlanta)}`;
  }
  return `${cabeza} ${l.nombre} — ${dinero(l.precio)} c/u · ${cantidad} = ${dinero(l.total)}`;
}

/**
 * LOS DOS PRECIOS EN UNA LÍNEA (auditoría 9-dic-2026, Santo Domingo; aprobado
 * por Manuel: «una línea cada una con el precio en efectivo»):
 * `1 · DURUN HG918 — 4 llantas *$257.60* en efectivo o transferencia · $285.20 con tarjeta`
 *
 * Antes eran dos líneas por opción con el c/u entre paréntesis (Sprint 2,
 * 26-nov), y el texto de la lámina promediaba 582 letras contra 225 de Depot;
 * con más de 700 cotizaba el 13 %. El total en efectivo va primero y en negrita
 * porque es con el que cierran los asesores; el de tarjeta, al lado y sin
 * negrita. Sin c/u: el total por la cantidad del cliente es lo que paga (chat
 * 639, «¿dice 436 o cómo es?»), y el c/u lo dice la cotización.
 *
 * Una sola línea además deja de partir la opción en dos frases: la línea 💵 de
 * la 2.ª opción ya no queda huérfana cuando `estructurarTurno` decide que se
 * parece a la de la 1.ª (chat 3640). Con 1 llanta no se dice «1 llanta». Con
 * efectivo = tarjeta (promo más barata que el efectivo), un solo precio.
 */
function lineaConDosPrecios(l: LineaDeLista, cantidad: number, cabeza: string): string {
  const cuantas = cantidad > 1 ? `${cantidad} llantas ` : "";
  const promo = l.promocion ? " 🖤" : "";
  if (l.efectivo === l.precio) return `${cabeza} ${l.nombre}${promo} — ${cuantas}*${dinero(l.total)}*`;
  return `${cabeza} ${l.nombre}${promo} — ${cuantas}*${dinero(l.totalEfectivo!)}* en efectivo o transferencia · ${dinero(l.total)} con tarjeta`;
}

/**
 * ¿Esta línea es una línea de la lista escrita («1 · …», «• …»)? La usa
 * `estructurarTurno`: una línea de lista es un dato con número, no una idea que
 * se pueda repetir, y no se poda nunca por parecerse a otra.
 */
export function esLineaDeLaLista(linea: string): boolean {
  return /^\s*(?:\d+\s*·|•)\s*\S.*\$\d/.test(linea);
}

/**
 * La pregunta que invita, con las mismas posiciones (Sprint 2, Competimotor):
 * «¿Con cuál se queda, la 1 o la 2?». No es «¿Cuál le separo?» a propósito: el
 * bot no puede prometer reservas (playbook), y «separar» es una. La reconocen
 * `esLaListaNumerada` y `traeMarcaDelMenu` (`MARCA_DE_LA_LISTA_QUE_INVITA`).
 */
const preguntaQueInvita = () => politica.ventaConDosPrecios === true;

/** «¿Le cotizo la 1, la 2 o la 3?» — o «la 1 o la 2» con dos; con más de 3, «¿Cuál le cotizo?». */
export function preguntaDeLaLista(cuantas: number): string {
  if (cuantas > MAX_NUMERADA) return preguntaQueInvita() ? "¿Con cuál se queda?" : "¿Cuál le cotizo?";
  const numeros = Array.from({ length: cuantas }, (_, i) => `la ${i + 1}`);
  const cola = numeros.pop();
  const posiciones = `${numeros.length ? `${numeros.join(", ")} o ` : ""}${cola}`;
  return preguntaQueInvita() ? `¿Con cuál se queda, ${posiciones}?` : `¿Le cotizo ${posiciones}?`;
}

/** «🖤 Black Friday hasta el sábado 5-dic», una vez, si alguna opción la lleva. */
function pieDePromocion(lista: readonly LineaDeLista[]): string[] {
  return [...new Set(lista.map((l) => l.promocion).filter((p): p is string => Boolean(p)))].map((p) => `🖤 ${p}`);
}

/**
 * El bloque completo: una línea por opción y UNA pregunta al final. `incluye`
 * (Sprint 2): el bloque *INCLUYE* de la tabla `benefits`, entre la lista y la
 * pregunta. El turno de las opciones YA NO lo pasa (auditoría 9-dic: el INCLUYE
 * va con la cotización); queda para la lista re-armada a pedido.
 */
export function textoDeLaLista(lista: readonly LineaDeLista[], cantidad: number, incluye?: string | null): string {
  return [
    ...lista.map((l) => lineaDeLista(l, cantidad, lista.length <= MAX_NUMERADA)),
    ...pieDePromocion(lista),
    ...(incluye?.trim() ? ["", incluye.trim()] : []),
    "",
    preguntaDeLaLista(lista.length),
  ].join("\n");
}

/** La lista tal como el cliente la vio, desde lo que la pieza dejó guardado. */
export function listaDeLaPieza(
  metadata: { escalones?: unknown; cantidad?: unknown; lista?: unknown } | null | undefined,
): { lista: LineaDeLista[]; cantidad: number } | null {
  type Guardada = {
    codigo?: string; nombre?: string; precio_con_iva?: number; segunda_llanta?: SegundaLlanta | null;
    /** Sprint 2: el efectivo y la promo que el cliente VIO con la lámina (ausentes en Depot). */
    efectivo_con_iva?: number | null; promocion?: string | null;
    /** La medida de la tarjeta: separa dos opciones con el mismo nombre (chat 3640). */
    medida?: string | null;
  };
  const esc = metadata?.escalones as Record<string, Guardada | null> | null | undefined;
  // Con más de 3 opciones (Competimotor) la lámina guarda TODA su lista en
  // `metadata.lista`: los tres escalones solo nombran a tres de ellas.
  const completa = Array.isArray(metadata?.lista) ? (metadata.lista as (Guardada | null)[]) : null;
  if (!esc && !completa) return null;
  // La promo que el cliente VIO (guardada con la lámina), no la de hoy.
  const guardadas = completa ?? ["economica", "equilibrada", "premium"].map((k) => esc![k]);
  const opciones: OpcionConPrecio[] = guardadas
    .filter((o): o is NonNullable<typeof o> => Boolean(o?.nombre) && Number.isFinite(Number(o?.precio_con_iva)))
    .map((o) => ({
      nombre: o.nombre!, precio: Number(o.precio_con_iva), codigo: o.codigo ?? null,
      ...(o.segunda_llanta ? { segundaLlanta: o.segunda_llanta } : {}),
      ...(Number(o.efectivo_con_iva) > 0 ? { efectivo: Number(o.efectivo_con_iva) } : {}),
      ...(o.promocion ? { promocion: o.promocion } : {}),
      ...(o.medida ? { medida: o.medida } : {}),
    }));
  const cantidad = Number.isInteger(metadata?.cantidad) && Number(metadata?.cantidad) >= 1
    ? Number(metadata?.cantidad)
    : 4;
  const lista = armarLista(opciones, cantidad, completa ? Math.max(MAX_NUMERADA, opciones.length) : MAX_NUMERADA);
  return lista ? { lista, cantidad } : null;
}

/**
 * El hecho para el guardián. Sin él, el revisor no encuentra los totales «4 = $X»
 * en ninguna cotización ni en el catálogo y los borra por `precio_incorrecto`, y
 * la pregunta «¿Le cotizo la 1, la 2 o la 3?» le parece un permiso de más.
 */
export function hechoDeLaLista(lista: readonly LineaDeLista[], cantidad: number, vigente = false): string {
  // En un turno normal la lista es la que SALIÓ con la lámina; en un seguimiento es la VIGENTE
  // (precio y promo de hoy sobre las opciones de la lámina): el revisor tiene que saber cuál es.
  const origen = vigente ? "recalculada HOY con el catálogo y la promo de hoy sobre las opciones de la lámina" : "salió con la lámina";
  return `LISTA DE OPCIONES CON PRECIOS EN PANTALLA (fuente determinística, ${origen}): ${
    lista.map((l) => lineaDeLista(l, cantidad, lista.length <= MAX_NUMERADA)).join(" | ")
  }. Cada total es unitario × ${cantidad} (o, con Black Friday, la cuenta de la 2.ª llanta escrita en la línea), ya calculado: son datos duros, el bot PUEDE decirlos y NO se corrigen. `
    + (lista.some((l) => l.efectivo != null)
      ? "Cada opción trae DOS precios del catálogo: con tarjeta (Precio B) y en efectivo o transferencia (Precio C, más bajo). Los dos son datos duros: NO se borran, NO se juntan en uno y NO son un descuento inventado. La línea va así a propósito (una por opción, el total en efectivo primero y sin c/u): NO se parte en dos líneas ni se le agrega el c/u. "
      : "")
    + `Cerrar con «${preguntaDeLaLista(lista.length)}» es la pregunta correcta de ese turno (elegir entre las opciones, NO pedir permiso por la cantidad): `
    + "se conserva y NO es pregunta_de_mas. Lo que sí está prohibido es volver a preguntar qué prioriza el cliente.";
}

/**
 * Sprint 2 (Competimotor, F-03): el revisor tiene que saber qué opciones están
 * en una promoción vigente y cuáles NO. 1790 («ya queda con el precio
 * promocional vigente de Black Friday» sobre una TOWNHALL 185/65R14) y 463 («ya
 * están con valor promocional») afirmaban una promo que la tabla `promociones`
 * no tiene para esa llanta.
 */
export function hechoDePromocionesEnPantalla(lista: readonly LineaDeLista[]): string {
  const con = lista.filter((l) => l.promocion);
  const sin = lista.filter((l) => !l.promocion);
  return "PROMOCIONES DE LAS OPCIONES EN PANTALLA (fuente determinística: tabla de promociones del negocio): "
    + (con.length ? `${con.map((l) => `${l.nombre} SÍ está en «${l.promocion}»`).join("; ")}. ` : "")
    + (sin.length
      ? `${sin.map((l) => l.nombre).join(", ")} NO ${sin.length === 1 ? "está" : "están"} en ninguna promoción vigente: decir que ${sin.length === 1 ? "tiene" : "tienen"} «precio promocional», «valor promocional», «Black Friday» o «viernes negro» es FALSO (hecho_comercial_inventado, ALTA). Su único precio más bajo es el de efectivo o transferencia (la línea 💵), y decirlo NO es error.`
      : "");
}

/** «2», «la 3», «opción 1»: el número pelado con que se contesta la lista. */
export function posicionElegida(texto: string | null | undefined): number | null {
  // «la dos», «opción tres», «uno»: el que llama ya sabe que hay lista (o lo comprueba aparte).
  const m = opcionEnDigitos(texto ?? "", { menuAbierto: true }).trim().match(/^(?:la\s+|el\s+|opci[oó]n\s+)?([123])\)?\.?$/i);
  return m ? Number(m[1]) : null;
}

export type EscalonElegido = "precio" | "equilibrada" | "premium";

/**
 * DUEÑO ÚNICO de «la posición N de la lista → qué llanta es».
 *
 * Las posiciones son 1..N sobre la lista ordenada por precio, SIN huecos de
 * escalón: con dos opciones la 2 es la premium (antes `agent.ts` la leía como
 * el escalón del medio, que no existe, y `cotizarLoElegido` la corregía aparte).
 * El escalón que devuelve es solo la etiqueta con la que se la nombra al cliente.
 */
export function opcionPorPosicion(
  metadata: { escalones?: unknown; cantidad?: unknown } | null | undefined,
  n: number,
): { codigo: string; nombre: string; precio_con_iva: number; escalon: EscalonElegido; segunda_llanta?: SegundaLlanta | null } | null {
  const pieza = listaDeLaPieza(metadata);
  // Una lista con viñetas (más de 3) no tiene posiciones: se elige por marca.
  if (pieza && pieza.lista.length > MAX_NUMERADA) return null;
  const linea = pieza?.lista.find((l) => l.n === n);
  if (!pieza || !linea?.codigo) return null;
  const escalon: EscalonElegido = n === 1 ? "precio" : n === pieza.lista.length ? "premium" : "equilibrada";
  return { codigo: linea.codigo, nombre: linea.nombre, precio_con_iva: linea.precio, escalon, segunda_llanta: linea.segundaLlanta ?? null };
}

/**
 * La confirmación cuando el cliente eligió por su número de la lista. Dice «La
 * opción 2», no «la opción de equilibrio»: con dos opciones el escalón «premium»
 * o «de equilibrio» sería un rótulo que el cliente nunca vio.
 *
 * `precioDicho` es el precio de la línea ya dicho por `decirPrecioDeLaLinea`
 * (la cuenta con Black Friday, el «c/u» sin ella): este texto no formatea
 * precios por su cuenta.
 */
export function confirmacionDeLaOpcion(posicion: number, nombre: string, precioDicho: string | null | undefined): string {
  const p = precioDicho ? ` — ${precioDicho}` : "";
  return `La opción ${posicion}, *${nombre}*${p}. Le dejo la cotización 👍`;
}
