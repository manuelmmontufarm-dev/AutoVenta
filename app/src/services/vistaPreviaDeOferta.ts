/**
 * QUÉ LLANTA SE DIBUJA EN LA VISTA PREVIA, Y CON QUÉ OFERTA (3-dic-2026).
 *
 * Manuel, usando «Oferta y diseño»: «ya está bien, pero no puedo VER lo que
 * estoy armando». Tres cosas no se veían:
 *
 *  1. Una promoción prendida. La vista previa dibujaba siempre una llanta aro
 *     16; el Black Friday de Competimotor va en aros 18 a 20, así que estaba
 *     PRENDIDO y a la derecha no salía. Prender o apagar tampoco movía nada.
 *  2. Una promoción que se está armando. No existía hasta guardarla.
 *  3. «Cómo se dice el descuento» (−25 % o 4x3): solo cambia en llantas con
 *     24–26 % de descuento, y la de muestra podía no ser una de esas.
 *
 * Este módulo elige la llanta de muestra según lo que el negocio está mirando
 * (el «foco») y, si es un borrador, lo monta sobre esa llanta con
 * `aplicarPromociones` — el mismo código que arma el catálogo del bot. Nada de
 * acá dibuja ni calcula precios por su cuenta: la pieza la hace
 * `render/preview.ts` con los renderizadores de siempre.
 *
 * Devuelve además una nota en palabras («está apagada», «con 3 llantas no
 * rebaja», «falta decir cuántas paga»): la imagen sola no explica por qué no
 * se ve lo que uno esperaba.
 *
 * Sin base ni catálogo propios: todo entra por parámetro, para las pruebas.
 */
import type { CatalogItem } from "../domain/catalog.js";
import {
  TIPOS_DE_PROMOCION, aplicarPromociones, efectoDeLaFila, errorDeParametros, esDeTemporada, esDia, esParaTodas, esPorCantidadParaTodas,
  estadoDePromocion, productoParaCantidad, promocionVigente, reglaEnPalabras, unidadConPromocion,
  type FilaDePromocion, type ParametrosDePromocion, type PrecioBase, type Promocion, type TipoDePromocion,
} from "../domain/promociones.js";
import {
  diaEnEcuador, promocionVigente as temporadaVigente, segundaLlantaDe, segundaLlantaDeMuestra,
  type PromocionDeTemporada, type SegundaLlanta,
} from "../domain/promocionDeTemporada.js";
import { parametrosLimpios } from "./promociones.js";

/** Los valores por llanta de un borrador que todavía no tiene Excel. */
export interface EjemploDeBorrador {
  precio?: number;
  porcentaje?: number;
  monto?: number;
  porLlanta?: Array<number | null>;
  juego2?: number | null;
  juego4?: number | null;
}

/** La promoción que se está armando en «Nueva promoción», sin guardar. */
export interface BorradorDePromocion {
  tipo: TipoDePromocion;
  nombre?: string | null;
  textoExtra?: string | null;
  desde?: string | null;
  hasta?: string | null;
  parametros?: ParametrosDePromocion;
  ejemplo?: EjemploDeBorrador;
}

/** Lo que el negocio está mirando en la pantalla. */
export type FocoDeVistaPrevia =
  | { clase: "promocion"; id: number }
  /** `filas`: las del Excel ya subido (el servidor las pone a partir de la llave de la subida). */
  | {
    clase: "borrador"; borrador: BorradorDePromocion; filas?: readonly FilaDePromocion[] | null;
    /** Se está cambiando el Excel de esta promoción guardada: el borrador ocupa su lugar, no compite con ella. */
    reemplaza?: number | null;
  }
  | { clase: "descuento" };

export type EstadoDeLaVista =
  /** Sin nada que destacar: el precio de hoy. */
  | "normal"
  /** La oferta que se mira está dibujada. */
  | "con_oferta"
  | "apagada" | "vencida" | "programada"
  /** Prendida, pero «Quién la ve» la tiene cerrada. */
  | "cerrada"
  /** Ninguna llanta la lleva hoy. */
  | "sin_llantas"
  /** En esta llanta no entra (no baja el precio, otra promo gana…). */
  | "no_entra"
  /** Con esta cantidad no rebaja. */
  | "no_rebaja"
  /** El formulario está a medio llenar. */
  | "incompleta"
  /** No hay inventario: se dibuja una llanta de ejemplo. */
  | "sin_catalogo";

export interface InfoDeVistaPrevia {
  /** «WINRUN R380 225/60R18». */
  llanta: string | null;
  codigo: string | null;
  cantidad: number;
  estado: EstadoDeLaVista;
  /** Una frase corta que se lee sola. */
  titulo: string;
  nota: string | null;
  tono: "bien" | "ojo" | "neutro";
  /** Los valores de ejemplo usados mientras no hay Excel. */
  ejemplo?: EjemploDeBorrador;
  /** A cuántas llantas les toca (promoción guardada o Excel subido). */
  alcance?: { llantas: number; marcas: string[] };
  /** Un regalo no mueve el precio: lo que hay que mirar está abajo, en la lista de lo que incluye. */
  dondeMirar?: "beneficios";
  /**
   * La imagen muestra la promoción funcionando aunque hoy ningún cliente la
   * reciba (apagada, vencida, programada, cerrada, o un borrador al que le
   * falta un dato y se dibuja con uno de ejemplo). `estado` dice por qué no corre.
   */
  enAccion?: boolean;
  /**
   * La cuenta con 1, 2, 3 y 4 llantas: lo que paga el cliente con lo que se
   * dibuja (`total`) y lo que pagaría sin eso (`antes`). Así se lee de un
   * vistazo con cuántas llantas rebaja y cuánto.
   */
  cuentas?: Array<{ cantidad: number; total: number; antes: number }>;
}

export interface EntradaDeMuestra {
  /** El catálogo de hoy, con las promociones vigentes ya aplicadas. */
  items: readonly CatalogItem[];
  /** Los precios de hoy antes de toda promoción. */
  bases: ReadonlyMap<string, PrecioBase>;
  /** Las promociones guardadas, de la más nueva a la más vieja. */
  promos: readonly Promocion[];
  /** La muestra de siempre (aro 16, una marca por fila) o el ejemplo de respaldo. */
  deSiempre: readonly CatalogItem[];
  foco?: FocoDeVistaPrevia | null;
  /** Una llanta puntual (la fila que el negocio tocó en la tabla). */
  codigo?: string | null;
  /** Cuántas llantas lleva la cotización de muestra; sin valor, la elige sola. */
  cantidad?: number | null;
  temporada?: PromocionDeTemporada | null;
  juegoCompleto: number;
  ahora?: Date;
}

export interface MuestraDeVistaPrevia {
  /** La primera es la de la cotización; las tres van en «Opciones». Con el borrador ya montado. */
  productos: CatalogItem[];
  cantidad: number;
  /** La llanta de la cotización con la cantidad en la mano (`productoParaCantidad`). */
  producto: CatalogItem;
  segundaLlanta: SegundaLlanta | null;
  info: InfoDeVistaPrevia;
}

/** El id del borrador dentro de `aplicarPromociones`: ninguna promoción guardada lo tiene. */
export const ID_DEL_BORRADOR = -1;
const CANTIDAD_MAXIMA = 12;

const clave = (codigo: string) => codigo.trim().toLowerCase();
const round2 = (n: number) => Math.round(n * 100) / 100;
const plata = (n: number) => `$${n.toFixed(2)}`;
const llantas = (n: number) => `${n} ${n === 1 ? "llanta" : "llantas"}`;
const nombreDe = (i: CatalogItem) => [i.brand, i.design, i.sizeLabel].filter(Boolean).join(" ").trim() || i.name;
const marcaDe = (i: CatalogItem) => String(i.brand ?? "").trim().toUpperCase();
const MESES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sept", "oct", "nov", "dic"];
const diaCorto = (d: string) => {
  const [, m, dd] = d.split("-").map(Number);
  return `${dd} ${MESES[m - 1]}`;
};

const llevaLaPromo = (i: CatalogItem, id: number): boolean =>
  i.promocionDePrecio?.promocionId === id
  || i.promocionPorCantidad?.promocionId === id
  || Boolean(i.regalosDePromocion?.some((r) => r.promocionId === id));

const conPromoPropia = (i: CatalogItem): boolean =>
  Boolean(i.promocionDePrecio || i.promocionPorCantidad || i.regalosDePromocion?.length);

/** Primero las que tienen el juego completo en stock, después las que tienen algo; el orden de llegada desempata. */
function porStock<T extends CatalogItem>(lista: readonly T[], juego: number): T[] {
  const puntos = (i: CatalogItem) => (i.stock >= juego ? 2 : i.stock > 0 ? 1 : 0);
  return lista
    .map((item, orden) => ({ item, orden }))
    .sort((a, b) => puntos(b.item) - puntos(a.item) || a.orden - b.orden)
    .map((x) => x.item);
}

/** La llanta como estaba antes de toda promoción del panel. */
function sinPromociones(item: CatalogItem, base: PrecioBase | undefined): CatalogItem {
  const { promocionDePrecio: _a, promocionPorCantidad: _b, regalosDePromocion: _c, ...resto } = item;
  void _a; void _b; void _c;
  if (!base) return resto;
  return { ...resto, minimumPriceWithTax: base.hoy, customerPriceWithTax: Math.max(base.lista, base.hoy) };
}

/** Los valores de ejemplo por llanta: lo que escribió el negocio o, si no, uno razonable para esa llanta. */
export function ejemploPara(tipo: TipoDePromocion, base: number, dado: EjemploDeBorrador = {}): EjemploDeBorrador {
  const num = (v: unknown): number | undefined => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : undefined);
  switch (tipo) {
    case "precio_nuevo":
      return { precio: num(dado.precio) ?? Math.max(1, Math.floor(base * 0.85)) };
    case "porcentaje":
      return { porcentaje: num(dado.porcentaje) ?? 15 };
    case "monto":
      return { monto: num(dado.monto) ?? (base > 20 ? 10 : round2(base * 0.1)) };
    case "por_llanta": {
      const dados = Array.isArray(dado.porLlanta) ? [0, 1, 2, 3].map((i) => num(dado.porLlanta![i]) ?? null) : [];
      return { porLlanta: dados.some((p) => p !== null) ? dados : [null, null, null, Math.floor(base / 2)] };
    }
    case "juego": {
      const j2 = num(dado.juego2) ?? null;
      const j4 = num(dado.juego4) ?? null;
      return j2 === null && j4 === null ? { juego2: null, juego4: Math.floor(4 * base * 0.9) } : { juego2: j2, juego4: j4 };
    }
    default:
      return {};
  }
}

/**
 * Los datos del tipo que faltan en el formulario (cuántas lleva y paga, qué
 * llanta, qué regalo), con un ejemplo: la promoción se dibuja desde que se
 * elige el tipo, no recién cuando el formulario está completo (4-dic-2026).
 */
export function parametrosDeEjemplo(tipo: TipoDePromocion): { parametros: ParametrosDePromocion; enPalabras: string } | null {
  switch (tipo) {
    case "nxm": return { parametros: { lleva: 4, paga: 3 }, enPalabras: "un 4x3 (lleva 4, paga 3)" };
    case "enesima": return { parametros: { posicion: 2, porcentaje: 50 }, enPalabras: "la 2.ª llanta a mitad de precio" };
    case "escalonado": return { parametros: { escalones: [{ desde: 4, porcentaje: 10 }] }, enPalabras: "10 % menos desde 4 llantas" };
    case "regalo": return { parametros: { regalo: "Alineación gratis" }, enPalabras: "«Alineación gratis» de regalo" };
    default: return null;
  }
}

/** El ejemplo, dicho en una frase: «Ejemplo con 15 % menos». */
function ejemploEnPalabras(tipo: TipoDePromocion, e: EjemploDeBorrador): string | null {
  switch (tipo) {
    case "precio_nuevo": return typeof e.precio === "number" ? `Ejemplo con precio de promoción ${plata(e.precio)}` : null;
    case "porcentaje": return typeof e.porcentaje === "number" ? `Ejemplo con ${e.porcentaje} % menos` : null;
    case "monto": return typeof e.monto === "number" ? `Ejemplo con ${plata(e.monto)} menos por llanta` : null;
    case "por_llanta": {
      const partes = (e.porLlanta ?? []).map((p, i) => (typeof p === "number" ? `la ${i + 1}.ª ${p <= 0 ? "gratis" : `a ${plata(p)}`}` : null)).filter(Boolean);
      return partes.length ? `Ejemplo con ${partes.join(", ")}` : null;
    }
    case "juego": {
      const partes = [
        typeof e.juego2 === "number" ? `el par a ${plata(e.juego2)}` : null,
        typeof e.juego4 === "number" ? `el juego de 4 a ${plata(e.juego4)}` : null,
      ].filter(Boolean);
      return partes.length ? `Ejemplo con ${partes.join(" y ")}` : null;
    }
    default: return null;
  }
}

/** La cantidad que mejor muestra una promo por cantidad: el juego si rebaja, si no la primera que rebaja. */
function cantidadQueRebaja(item: CatalogItem, juego: number): number | null {
  const promo = item.promocionPorCantidad;
  if (!promo) return null;
  const rebaja = (q: number) => {
    const u = unidadConPromocion(promo.regla, promo.base, q);
    return u !== null && u < item.minimumPriceWithTax;
  };
  if (rebaja(juego)) return juego;
  for (let q = 1; q <= CANTIDAD_MAXIMA; q++) if (rebaja(q)) return q;
  return null;
}

function cantidadValida(v: unknown): number | null {
  const n = Number(v);
  return Number.isInteger(n) && n >= 1 && n <= CANTIDAD_MAXIMA ? n : null;
}

/** La llanta primero, después otras marcas de su misma medida, y lo que falte de la muestra de siempre. */
function conAcompanantes(lider: CatalogItem, items: readonly CatalogItem[], deSiempre: readonly CatalogItem[], juego: number): CatalogItem[] {
  const elegidas = [lider];
  const marcas = new Set([marcaDe(lider)]);
  const sumar = (lista: readonly CatalogItem[]) => {
    for (const i of lista) {
      if (elegidas.length >= 3) return;
      if (clave(i.code) === clave(lider.code) || marcas.has(marcaDe(i)) || !(i.minimumPriceWithTax > 0)) continue;
      marcas.add(marcaDe(i));
      elegidas.push(i);
    }
  };
  if (lider.sizeLabel) sumar(porStock(items.filter((i) => i.sizeLabel === lider.sizeLabel && i.stock > 0), juego));
  sumar(deSiempre);
  return elegidas;
}

const alcanceDe = (lista: readonly CatalogItem[]) => {
  const cuenta = new Map<string, number>();
  for (const i of lista) cuenta.set(marcaDe(i), (cuenta.get(marcaDe(i)) ?? 0) + 1);
  const marcas = [...cuenta.entries()].sort((a, b) => b[1] - a[1]).map(([m]) => m.charAt(0) + m.slice(1).toLowerCase());
  return { llantas: lista.length, marcas: marcas.slice(0, 4) };
};

/** «Va en 27 llantas (Kenda, Falken y Winrun).» */
function alcanceEnPalabras(a: { llantas: number; marcas: string[] }): string {
  const marcas = a.marcas.length > 1 ? `${a.marcas.slice(0, -1).join(", ")} y ${a.marcas[a.marcas.length - 1]}` : a.marcas[0] ?? "";
  return `${llantas(a.llantas)}${marcas ? ` (${marcas})` : ""}`;
}

export function prepararMuestra(e: EntradaDeMuestra): MuestraDeVistaPrevia {
  const ahora = e.ahora ?? new Date();
  const juego = e.juegoCompleto;
  const porCodigo = new Map(e.items.map((i) => [clave(i.code), i]));
  const baseDe = (i: CatalogItem): PrecioBase =>
    e.bases.get(clave(i.code)) ?? { hoy: i.minimumPriceWithTax, lista: Math.max(i.customerPriceWithTax, i.minimumPriceWithTax) };
  const hayTemporada = temporadaVigente(e.temporada, ahora) && Boolean(e.temporada?.segundaLlanta);
  const deTemporada = (i: CatalogItem) => hayTemporada && e.temporada!.segundaLlanta!.marcas.includes(marcaDe(i));
  const pedida = e.codigo ? porCodigo.get(clave(e.codigo)) ?? null : null;
  const cantidadPedida = cantidadValida(e.cantidad);
  const sinCatalogo = e.items.length === 0;
  /** Las de la muestra de siempre primero (son las que el negocio ya conoce), después por stock. */
  const preferidas = (lista: readonly CatalogItem[]): CatalogItem[] => {
    const conocidas = new Set(e.deSiempre.map((i) => clave(i.code)));
    return [...porStock(lista.filter((i) => conocidas.has(clave(i.code))), juego), ...porStock(lista.filter((i) => !conocidas.has(clave(i.code))), juego)];
  };

  /** Arma la respuesta a partir de la llanta elegida (ya con todo aplicado). */
  const armar = (
    productos: CatalogItem[],
    info: Pick<InfoDeVistaPrevia, "estado" | "titulo" | "nota" | "tono"> & Partial<InfoDeVistaPrevia>,
    cantidadSugerida?: number | null,
    extra: {
      /** La de temporada se dibuja aunque hoy no corra (con este %, si viene). */
      temporadaDeMuestra?: { porcentaje?: number | null };
      /** El precio por llanta contra el que se compara; sin valor, el de hoy antes de promociones. */
      antes?: number;
    } = {},
  ): MuestraDeVistaPrevia => {
    const lider = productos[0];
    const segundaDe = (p: CatalogItem, q: number) => {
      const hoyConIva = p.minimumPriceWithTax;
      const precios = { hoyConIva, listaConIva: Math.max(p.customerPriceWithTax, hoyConIva) };
      return extra.temporadaDeMuestra
        ? segundaLlantaDeMuestra(e.temporada, p.brand, q, precios, extra.temporadaDeMuestra.porcentaje)
        : segundaLlantaDe(e.temporada, p.brand, q, precios, ahora);
    };
    const cantidad = cantidadPedida ?? cantidadSugerida ?? cantidadQueRebaja(lider, juego) ?? (extra.temporadaDeMuestra && juego % 2 ? 2 : juego);
    const producto = productoParaCantidad(lider, cantidad);
    const segundaLlanta = segundaDe(producto, cantidad);
    const antes = extra.antes ?? baseDe(lider).hoy;
    const cuentas = [1, 2, 3, 4].map((q) => {
      const p = productoParaCantidad(lider, q);
      return { cantidad: q, total: round2(segundaDe(p, q)?.totalConIva ?? p.minimumPriceWithTax * q), antes: round2(antes * q) };
    });
    return {
      productos, cantidad, producto, segundaLlanta,
      info: { llanta: nombreDe(lider), codigo: lider.code, cantidad, cuentas, ...info },
    };
  };

  const paraTodasVigente = e.promos.find((p) => esParaTodas(p) && promocionVigente(p, ahora)) ?? null;

  /** Lo que se ve en la llanta, sin que nadie haya pedido mirar algo en particular. */
  const comoSale = (productos: CatalogItem[]): MuestraDeVistaPrevia => {
    const m = armar(productos, { estado: "normal", titulo: "", nota: null, tono: "neutro" });
    const regalo = m.producto.regalosDePromocion?.[0];
    if (sinCatalogo) {
      m.info = { ...m.info, estado: "sin_catalogo", titulo: "Llanta de ejemplo", nota: "Todavía no hay inventario cargado: se dibuja una llanta de ejemplo para ver el diseño.", tono: "ojo" };
    } else if (m.segundaLlanta) {
      m.info = { ...m.info, estado: "con_oferta", titulo: `Con «${m.segundaLlanta.nombre}»`, nota: `Las llantas pares van con ${m.segundaLlanta.porcentaje} % menos sobre el precio de lista.`, tono: "bien" };
    } else if (m.producto.promocionDePrecio) {
      m.info = { ...m.info, estado: "con_oferta", titulo: `Con «${m.producto.promocionDePrecio.nombre}»`, nota: "Esta llanta lleva hoy esa promoción: así la recibe quien la cotice.", tono: "bien" };
    } else if (regalo) {
      m.info = { ...m.info, estado: "con_oferta", titulo: `Con el regalo de «${regalo.nombre}»`, nota: "El regalo sale abajo, en «Incluido con tu compra».", tono: "bien", dondeMirar: "beneficios" };
    } else if (paraTodasVigente && m.producto.customerPriceWithTax > m.producto.minimumPriceWithTax) {
      // El descuento para todas ya viene dentro del precio de hoy: la llanta no lo «lleva» como las demás promociones.
      m.info = { ...m.info, estado: "con_oferta", titulo: `Con «${paraTodasVigente.nombre}»`, nota: `Va en todas las llantas: el precio de lista sale tachado y el de hoy con ${paraTodasVigente.parametros.porcentaje} % menos.`, tono: "bien" };
    } else if (m.producto.promocionPorCantidad) {
      const p = m.producto.promocionPorCantidad;
      m.info = { ...m.info, estado: "no_rebaja", titulo: `«${p.nombre}» no rebaja con ${llantas(m.cantidad)}`, nota: `La regla es «${reglaEnPalabras(p.regla, p.base)}». La cotización igual la nombra arriba y le dice al cliente con cuántas llantas la gana.`, tono: "ojo" };
    } else {
      m.info = { ...m.info, titulo: "Precio de hoy", nota: "Esta llanta no lleva ninguna promoción hoy." };
    }
    return m;
  };

  /** La muestra de siempre; si ninguna promoción se ve en ella y hay una llanta que sí la lleva, esa primero. */
  const porDefecto = (): MuestraDeVistaPrevia => {
    if (pedida) return comoSale(conAcompanantes(pedida, e.items, e.deSiempre, juego));
    const lider = e.deSiempre[0];
    if (!lider) throw new Error("No hay ninguna llanta para la vista previa");
    if (!sinCatalogo && !deTemporada(lider) && !conPromoPropia(lider)) {
      const conPromo = preferidas(e.items.filter((i) => i.minimumPriceWithTax > 0 && (deTemporada(i) || conPromoPropia(i))))[0];
      if (conPromo) return comoSale(conAcompanantes(conPromo, e.items, e.deSiempre, juego));
    }
    return comoSale([...e.deSiempre]);
  };

  const foco = e.foco ?? null;
  if (!foco) return porDefecto();

  // ── «Cómo se dice el descuento»: una llanta en la que el cambio se ve ──────
  if (foco.clase === "descuento") {
    const pct = (i: CatalogItem) => (i.customerPriceWithTax > i.minimumPriceWithTax ? Math.round((1 - i.minimumPriceWithTax / i.customerPriceWithTax) * 100) : null);
    const cambia = (i: CatalogItem) => {
      const p = pct(i);
      return p !== null && p >= 24 && p <= 26 && !deTemporada(i) && !i.promocionPorCantidad;
    };
    const lider = pedida && cambia(pedida) ? pedida : preferidas(e.items.filter(cambia))[0];
    if (!lider) {
      const m = porDefecto();
      m.info = {
        ...m.info, estado: "sin_llantas", tono: "ojo", titulo: "Hoy esta opción no cambia nada",
        nota: "«4x3» solo se dice en llantas con 24 % a 26 % de descuento sobre su precio de lista, y hoy no hay ninguna así: con cualquiera de las dos opciones la cotización sale igual.",
      };
      return m;
    }
    // «4 llantas por el precio de 3» solo es verdad con el juego de 4 (o 8, 12…).
    const cantidad = cantidadPedida ?? 4;
    const m = armar(conAcompanantes(lider, e.items, e.deSiempre, juego), {
      estado: "con_oferta", tono: "bien", titulo: `Llanta con −${pct(lider)} %`,
      nota: "Es de las que cambian con esta opción: la insignia dice «−25 %» o «4x3».",
    }, cantidad);
    if (m.cantidad % 4 !== 0) {
      m.info = { ...m.info, estado: "no_rebaja", tono: "ojo", titulo: `Con ${llantas(m.cantidad)} siempre sale el porcentaje`, nota: "«4 llantas por el precio de 3» solo se dice con el juego de 4. Con otra cantidad, la insignia dice el porcentaje." };
    }
    return m;
  }

  // ── Una promoción guardada: la llanta donde se ve prenderla y apagarla ─────
  if (foco.clase === "promocion") {
    const promo = e.promos.find((p) => p.id === foco.id);
    if (!promo) return porDefecto();
    const estado = estadoDePromocion(promo, ahora);
    const paraTodas = esParaTodas(promo);
    const temporada = esDeTemporada(promo);
    const delExcel = promo.filas.map((f) => ({ fila: f, item: porCodigo.get(clave(f.codigo)) ?? null }))
      .filter((x): x is { fila: FilaDePromocion; item: CatalogItem } => Boolean(x.item));
    const candidatas = paraTodas
      ? e.items.filter((i) => i.minimumPriceWithTax > 0 && !deTemporada(i) && !conPromoPropia(i))
      : esPorCantidadParaTodas(promo)
        ? e.items.filter((i) => i.minimumPriceWithTax > 0)
      : temporada
        ? e.items.filter((i) => i.minimumPriceWithTax > 0 && (promo.parametros.marcas ?? []).includes(marcaDe(i)))
        // En el orden del catálogo, no en el del Excel: así la llanta es la misma que se ve sin haber tocado nada.
        : e.items.filter((i) => delExcel.some((x) => x.item === i));
    const quienes = paraTodas ? null : alcanceDe(candidatas);
    // Prendida: primero una que la lleva hoy. Apagada: una en la que entraría.
    const entraria = (i: CatalogItem) => {
      const fila = delExcel.find((x) => x.item === i)?.fila;
      return Boolean(fila) && efectoDeLaFila(promo.tipo, promo.parametros, fila!, baseDe(i).hoy).ok;
    };
    const ordenadas = paraTodas || temporada
      ? preferidas(candidatas)
      : [...preferidas(candidatas.filter((i) => llevaLaPromo(i, promo.id))), ...preferidas(candidatas.filter((i) => !llevaLaPromo(i, promo.id) && entraria(i))), ...preferidas(candidatas.filter((i) => !llevaLaPromo(i, promo.id) && !entraria(i)))];
    const lider = pedida && candidatas.includes(pedida) ? pedida : ordenadas[0];
    // Por qué hoy ningún cliente la recibe (null = sí la reciben). La imagen la
    // muestra igual EN ACCIÓN: el negocio quiere ver cómo se ve antes de prenderla.
    const cerrada = temporada && estado === "activa" && !hayTemporada;
    const noCorre: { estado: EstadoDeLaVista; titulo: string; nota: string } | null =
      estado === "apagada" ? { estado, titulo: `«${promo.nombre}» está apagada`, nota: "Hoy ningún cliente la recibe. Abajo ve cómo se vería al prenderla." }
      : estado === "vencida" ? { estado, titulo: `«${promo.nombre}» ya venció`, nota: `Terminó el ${diaCorto(promo.hasta!)}: hoy ningún cliente la recibe. Abajo ve cómo se vería; para volver a usarla, cámbiele la fecha de fin.` }
      : estado === "programada" ? { estado, titulo: `«${promo.nombre}» empieza el ${diaCorto(promo.desde!)}`, nota: "Hasta ese día ningún cliente la recibe. Abajo ve cómo se va a ver." }
      : cerrada ? { estado: "cerrada", titulo: `«${promo.nombre}» está prendida, pero nadie la ve`, nota: `Abajo, en «Quién ve ${promo.nombre}», está en «Nadie»: cámbielo a «Todos los clientes» para que salga. Mientras, así se vería.` }
      : null;
    if (noCorre && lider && !paraTodas && !temporada) {
      // Se monta como un borrador con SUS llantas y SUS valores, en lugar de la guardada.
      const m = prepararMuestra({
        ...e,
        foco: {
          clase: "borrador", filas: promo.filas, reemplaza: promo.id,
          borrador: { tipo: promo.tipo, nombre: promo.nombre, textoExtra: promo.textoExtra, desde: null, hasta: null, parametros: promo.parametros },
        },
      });
      const seVe = m.info.estado === "con_oferta";
      m.info = {
        ...m.info, alcance: quienes ?? m.info.alcance, estado: noCorre.estado, tono: "ojo", enAccion: seVe,
        titulo: seVe ? noCorre.titulo : `${noCorre.titulo} · ${m.info.titulo.charAt(0).toLowerCase()}${m.info.titulo.slice(1)}`,
        nota: seVe ? `${noCorre.nota}${quienes ? ` Va en ${alcanceEnPalabras(quienes)}.` : ""}` : `${m.info.nota ?? ""} Además, hoy ningún cliente la recibe.`.trim(),
      };
      return m;
    }
    if (!lider) {
      const m = porDefecto();
      m.info = {
        ...m.info, estado: "sin_llantas", tono: "ojo", titulo: `«${promo.nombre}» no tiene llantas hoy`,
        nota: paraTodas || temporada
          ? "Ninguna llanta del inventario de hoy la lleva. Abajo se ve una llanta cualquiera."
          : `Ninguna de sus ${llantas(promo.filas.length)} está en el inventario de hoy. Abajo se ve una llanta cualquiera, sin la promoción.`,
      };
      return m;
    }
    const conAlcance = quienes ? { alcance: quienes } : {};
    const grupoDe = conAcompanantes(lider, e.items, e.deSiempre, juego);
    if (noCorre && paraTodas) {
      // El descuento para todas vive dentro del precio de hoy: apagado, la llanta
      // está a precio de lista. Se dibuja con el % puesto encima.
      const pct = promo.parametros.porcentaje ?? 0;
      const conDescuento = grupoDe.map((i) => {
        const lista = Math.max(i.customerPriceWithTax, i.minimumPriceWithTax);
        return i.customerPriceWithTax > i.minimumPriceWithTax ? i : { ...i, customerPriceWithTax: lista, minimumPriceWithTax: round2(lista * (1 - pct / 100)) };
      });
      const m = armar(conDescuento, { estado: noCorre.estado, tono: "ojo", enAccion: true, titulo: noCorre.titulo, nota: `${noCorre.nota} Va en todas las llantas: el precio de lista sale tachado y el de hoy con ${pct} % menos.` },
        null, { antes: Math.max(lider.customerPriceWithTax, lider.minimumPriceWithTax) });
      return m;
    }
    if (noCorre && temporada) {
      const m = armar(grupoDe, { estado: noCorre.estado, tono: "ojo", titulo: noCorre.titulo, nota: noCorre.nota }, null,
        { temporadaDeMuestra: { porcentaje: promo.parametros.porcentaje }, antes: lider.minimumPriceWithTax });
      m.info = m.segundaLlanta
        ? { ...m.info, ...conAlcance, enAccion: true, nota: `${noCorre.nota} Las llantas pares van con ${m.segundaLlanta.porcentaje} % menos sobre el precio de lista. Va en ${alcanceEnPalabras(quienes!)}.` }
        : { ...m.info, ...conAlcance, titulo: `${noCorre.titulo} · con ${llantas(m.cantidad)} no se aplica`, nota: "Con esa cantidad sale más barato el precio de hoy, así que el cliente recibiría ese. Pruebe con 2 o 4 llantas." };
      return m;
    }
    const m = armar(grupoDe, { estado: "normal", titulo: "", nota: null, tono: "neutro" }, null,
      paraTodas ? { antes: Math.max(lider.customerPriceWithTax, lider.minimumPriceWithTax) } : temporada ? { antes: lider.minimumPriceWithTax } : {});
    if (paraTodas) {
      const pct = promo.parametros.porcentaje;
      const seVe = m.producto.customerPriceWithTax > m.producto.minimumPriceWithTax;
      m.info = seVe
        ? { ...m.info, estado: "con_oferta", tono: "bien", titulo: `Con «${promo.nombre}»`, nota: `Va en todas las llantas: el precio de lista sale tachado y el de hoy con ${pct} % menos.` }
        : { ...m.info, estado: "no_entra", tono: "ojo", titulo: `«${promo.nombre}» no se ve en esta llanta`, nota: "Esta llanta no tiene un precio de lista mayor que el de hoy, así que no lleva tachado." };
    } else if (temporada) {
      if (m.segundaLlanta) {
        m.info = { ...m.info, ...conAlcance, estado: "con_oferta", tono: "bien", titulo: `Con «${promo.nombre}»`, nota: `Las llantas pares van con ${m.segundaLlanta.porcentaje} % menos sobre el precio de lista. Va en ${alcanceEnPalabras(quienes!)}.` };
      } else {
        m.info = { ...m.info, ...conAlcance, estado: "no_rebaja", tono: "ojo", titulo: `Con ${llantas(m.cantidad)} no se aplica`, nota: "Con esa cantidad sale más barato el precio de hoy, así que el cliente recibe ese. Pruebe con 2 o 4 llantas." };
      }
    } else if (m.segundaLlanta && promo.tipo !== "regalo") {
      m.info = { ...m.info, ...conAlcance, estado: "no_entra", tono: "ojo", titulo: `En esta llanta gana «${m.segundaLlanta.nombre}»`, nota: "Esa promoción la deja más barata, y las promociones no se suman: el cliente recibe la más barata." };
    } else if (!llevaLaPromo(lider, promo.id)) {
      const motivo = delExcel.map((x) => efectoDeLaFila(promo.tipo, promo.parametros, x.fila, baseDe(x.item).hoy)).find((r) => !r.ok);
      m.info = {
        ...m.info, ...conAlcance, estado: "no_entra", tono: "ojo", titulo: `«${promo.nombre}» no se ve hoy en esta llanta`,
        nota: entraria(lider)
          ? "Otra promoción ya la deja más barata, y las promociones no se suman: gana la más barata."
          : `No entra: ${motivo && !motivo.ok ? motivo.motivo : "revise «Ver llantas» en la tarjeta"}.`,
      };
    } else if (lider.promocionPorCantidad?.promocionId === promo.id && m.producto === lider) {
      m.info = { ...m.info, ...conAlcance, estado: "no_rebaja", tono: "ojo", titulo: `Con ${llantas(m.cantidad)} no rebaja`, nota: `La regla es «${reglaEnPalabras(lider.promocionPorCantidad.regla, lider.promocionPorCantidad.base)}». La cotización igual la nombra arriba y le dice al cliente con cuántas llantas la gana.` };
    } else if (m.producto.promocionDePrecio?.promocionId === promo.id || promo.tipo === "regalo") {
      m.info = {
        ...m.info, ...conAlcance, estado: "con_oferta", tono: "bien", titulo: `Con «${promo.nombre}»`,
        ...(promo.tipo === "regalo" ? { dondeMirar: "beneficios" as const } : {}),
        nota: promo.tipo === "regalo"
          ? `El regalo sale abajo, en «Incluido con tu compra». Se lo lleva quien cotice cualquiera de sus ${alcanceEnPalabras(quienes!)}.`
          : `Así la recibe quien cotice esta llanta. Va en ${alcanceEnPalabras(quienes!)}.`,
      };
    } else {
      m.info = { ...m.info, ...conAlcance, estado: "no_entra", tono: "ojo", titulo: `«${promo.nombre}» no se ve hoy en esta llanta`, nota: "Otra promoción ya la deja más barata, y las promociones no se suman: gana la más barata." };
    }
    return m;
  }

  // ── Una promoción que se está armando: se monta sobre la llanta, sin guardar ──
  const b = foco.borrador;
  if (!b || !(TIPOS_DE_PROMOCION as readonly string[]).includes(String(b.tipo))) return porDefecto();
  const dados = parametrosLimpios(b.tipo, b.parametros ?? {});
  const falta = errorDeParametros(b.tipo, dados);
  // A medio llenar se dibuja igual, con un ejemplo del tipo: elegir «4x3» ya muestra un 4x3.
  const deEjemplo = falta ? parametrosDeEjemplo(b.tipo) : null;
  const parametros = deEjemplo ? { ...dados, ...deEjemplo.parametros } : dados;
  const subidas = (foco.filas ?? []).map((f) => ({ fila: f, item: porCodigo.get(clave(f.codigo)) ?? null }))
    .filter((x): x is { fila: FilaDePromocion; item: CatalogItem } => Boolean(x.item));
  const conExcel = subidas.length > 0;
  // Sin Excel, una llanta donde el borrador se vea solo: sin otra promoción encima.
  const libres = e.items.filter((i) => i.minimumPriceWithTax > 0 && !deTemporada(i) && !conPromoPropia(i));
  const lider = conExcel
    ? (pedida && subidas.some((x) => x.item === pedida) ? pedida : preferidas(subidas.map((x) => x.item))[0])
    : pedida ?? preferidas(libres)[0] ?? e.deSiempre[0];
  if (!lider) return porDefecto();
  const grupo = conAcompanantes(lider, e.items, e.deSiempre, juego);
  const base = baseDe(lider).hoy;
  const ejemplo = conExcel ? undefined : ejemploPara(b.tipo, base, b.ejemplo);
  const conEjemplo = ejemplo && Object.keys(ejemplo).length ? { ejemplo } : {};
  const alcance = conExcel ? { alcance: alcanceDe(subidas.map((x) => x.item)) } : {};
  const nombre = String(b.nombre ?? "").replace(/\s+/g, " ").trim().slice(0, 40) || "Su promoción";
  const hasta = esDia(b.hasta) ? b.hasta : null;
  const desde = esDia(b.desde) ? b.desde : null;
  const hoy = diaEnEcuador(ahora);

  if (falta && !deEjemplo) {
    return armar(grupo, { ...conEjemplo, ...alcance, estado: "incompleta", tono: "ojo", titulo: "Falta un dato para dibujarla", nota: `${falta} Mientras tanto se ve la llanta a su precio de hoy.` });
  }
  /** Con un dato de ejemplo en lugar del que falta: la imagen ya muestra el tipo, y la nota dice qué falta. */
  const avisandoLoQueFalta = (m: MuestraDeVistaPrevia): MuestraDeVistaPrevia => {
    if (!falta || !deEjemplo) return m;
    // Con esta cantidad no rebaja (o gana otra): eso manda, y lo que falta va al final.
    if (m.info.estado !== "con_oferta") {
      m.info = { ...m.info, nota: `${m.info.nota ?? ""} (Dibujado con un ejemplo: ${deEjemplo.enPalabras}. ${falta})`.trim() };
      return m;
    }
    m.info = {
      ...m.info, estado: "incompleta", tono: "ojo", enAccion: true, titulo: `Ejemplo con ${deEjemplo.enPalabras}`,
      nota: `${falta} Mientras tanto se dibuja con ese ejemplo: cambie los datos y la imagen cambia con usted.`,
    };
    return m;
  };
  if (hasta && hoy > hasta) {
    return armar(grupo, { ...conEjemplo, ...alcance, estado: "vencida", tono: "ojo", titulo: "La fecha de fin ya pasó", nota: `Termina el ${diaCorto(hasta)}: con esa fecha ningún cliente la recibiría. Abajo, la llanta a su precio de hoy.` });
  }
  if (desde && hasta && desde > hasta) {
    return armar(grupo, { ...conEjemplo, ...alcance, estado: "incompleta", tono: "ojo", titulo: "Revise las fechas", nota: "La fecha de fin es anterior a la de inicio. Mientras tanto se ve la llanta a su precio de hoy." });
  }

  const filas: FilaDePromocion[] = conExcel
    ? subidas.map((x) => x.fila)
    : [{ codigo: lider.code, medida: lider.sizeLabel, ...ejemplo }];
  const borrador: Promocion = {
    id: ID_DEL_BORRADOR, nombre, tipo: b.tipo,
    textoExtra: String(b.textoExtra ?? "").replace(/\s+/g, " ").trim().slice(0, 140) || null,
    // Se dibuja como va a salir cuando corra: una que empieza la otra semana también se quiere ver.
    activa: true, desde: null, hasta, parametros, filas,
    origen: "borrador", creadaEn: ahora.toISOString(), actualizadaEn: ahora.toISOString(),
  };
  // El mismo camino del catálogo: las llantas a su precio de hoy, y encima
  // todas las promociones — el borrador primero, que es la más nueva.
  const clones = grupo.map((i) => sinPromociones(i, e.bases.get(clave(i.code))));
  const bases = new Map(grupo.map((i) => [clave(i.code), baseDe(i)] as const));
  const lasDemas = foco.reemplaza ? e.promos.filter((p) => p.id !== foco.reemplaza) : e.promos;
  const informes = aplicarPromociones(clones, [borrador, ...lasDemas], ahora, bases);
  const informe = informes.find((x) => x.promocionId === ID_DEL_BORRADOR);
  const omitida = informe?.omitidas.find((o) => clave(o.codigo) === clave(lider.code));
  const aviso = desde && desde > hoy ? ` Empieza el ${diaCorto(desde)}: hasta ese día el cliente no la ve.` : "";
  const delEjemplo = ejemplo ? ejemploEnPalabras(b.tipo, ejemplo) : null;
  const sufijo = `${delEjemplo ? ` ${delEjemplo}: el valor de cada llanta sale de su Excel.` : ""}${aviso}`;

  if (omitida || !llevaLaPromo(clones[0], ID_DEL_BORRADOR)) {
    return armar(clones, {
      ...conEjemplo, ...alcance, estado: "no_entra", tono: "ojo", titulo: "En esta llanta no entra",
      nota: `${omitida ? `No entra: ${omitida.motivo}.` : "Con estos valores la promoción no cambia nada en esta llanta."}${delEjemplo ? ` (${delEjemplo}.)` : ""}`,
    });
  }
  const m = armar(clones, { ...conEjemplo, ...alcance, estado: "con_oferta", tono: "bien", titulo: `Así se vería «${nombre}»`, nota: null });
  const quienes = conExcel ? `cualquiera de las ${alcanceEnPalabras(alcanceDe(subidas.map((x) => x.item)))} de su Excel` : "una llanta que usted marque en el Excel";
  if (m.segundaLlanta && b.tipo !== "regalo") {
    m.info = { ...m.info, estado: "no_entra", tono: "ojo", titulo: `En esta llanta gana «${m.segundaLlanta.nombre}»`, nota: `Esa promoción la deja más barata, y las promociones no se suman: el cliente recibe la más barata.${sufijo}` };
  } else if (b.tipo === "regalo") {
    m.info = { ...m.info, dondeMirar: "beneficios", nota: `El regalo sale abajo, en «Incluido con tu compra», con el nombre de la promoción. Se lo lleva quien cotice ${quienes}; el precio no cambia.${aviso}` };
  } else if (clones[0].promocionPorCantidad && m.producto === clones[0]) {
    const regla = clones[0].promocionPorCantidad;
    m.info = { ...m.info, estado: "no_rebaja", tono: "ojo", titulo: `Con ${llantas(m.cantidad)} no rebaja`, nota: `La regla es «${reglaEnPalabras(regla.regla, regla.base)}». La cotización igual la nombra arriba y le dice al cliente con cuántas llantas la gana.${sufijo}` };
  } else {
    m.info = { ...m.info, nota: `La recibe quien cotice ${quienes}.${sufijo}` };
  }
  return avisandoLoQueFalta(m);
}
