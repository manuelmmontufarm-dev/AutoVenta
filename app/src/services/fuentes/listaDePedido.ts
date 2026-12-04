/**
 * LA LISTA DE PEDIDO: LLANTAS QUE SE CONSIGUEN EL MISMO DÍA (Competimotor y
 * Mundillantas, 4-dic-2026).
 *
 * Carlos Romero, 2-dic: «se le puede cargar 2 inventarios al bot? … creamos ese
 * documento que son llantas que podemos tener también». Es el Excel «LISTA DE
 * PRECIO MAYORISTA MARKETINK»: llantas que no están en Fénix pero que el
 * negocio trae ese mismo día. Lo que decidió Manuel (4-dic):
 *
 *  - El bot la mira SOLO cuando en el inventario principal no hay ninguna con
 *    stock de la medida pedida, o cuando el cliente pide un tipo (A/T, M/T…)
 *    que en esa medida no hay. Ver la visibilidad en `services/catalog.ts`.
 *  - Precios como Fénix: se cotiza con el Precio B (tarjeta) y en efectivo o
 *    transferencia el C. El A y el D nunca se le dicen al cliente.
 *  - Al cliente se le habla como si la tuviera en stock: nada de «bajo pedido».
 *  - Al asesor le llega un aviso cada vez que se muestra o cotiza una de esta
 *    lista, para que la consiga (`services/llantaDePedidoAlAsesor.ts`).
 *  - UNA subida vale para las dos marcas: el panel que la recibe se la reenvía
 *    a la marca hermana por el mismo puente del selector de marcas.
 *
 * El archivo NO es un reporte de Fénix: «RIN» trae la palabra RIN y el número
 * del aro va en la columna de al lado, sin título; la medida viene sin aro
 * («205/55») salvo las de carga y camión («155R12C», «7.00R15»); «EXISTENCIA»
 * no es stock sino el costo (A = costo × 1,4). Por eso tiene su propio lector
 * y no usa el mapeo de columnas de `catalogo_mapeo`.
 *
 * Los precios se toman CON IVA, como los de Fénix: cruzando las 28 llantas que
 * están en las dos listas, el B de esta cae parejo con el B de Fénix (con IVA).
 */
import { createHash } from "node:crypto";
import { negocio } from "../../negocio/index.js";
import { politica } from "../../negocio/politica.js";
import type { CatalogItem } from "../../domain/catalog.js";
import { extractCatalogSizeLabel } from "../../domain/catalog.js";
import { resolveCatalogMedia, resolveCatalogMediaPorNombre, fotoDeReserva } from "../../domain/catalogMedia.js";
import { claveDeColumna, guardarSetting, hojasDelArchivo, leerSetting, numeroDelArchivo } from "./archivo.js";
import { normalizarFilaDeCatalogo, type FilaCruda } from "./sheets.js";

/** Clave en `settings`. */
export const CLAVE_LISTA_DE_PEDIDO = "catalogo_pedido";

/**
 * El stock con que el bot ve cada llanta de la lista. No es un número real: el
 * negocio la consigue, y para el bot tiene que alcanzar para un juego o dos
 * (`opcionesQueAlcanzan`). A Competimotor el bot no le nombra el stock.
 */
export const STOCK_DE_LA_LISTA = 12;

/** Prefijo de los códigos: neutro, porque el código puede salir en la cotización. */
const PREFIJO = "LP";

interface FilaDeLaLista {
  cruda: FilaCruda;
  precios: { conIva: number; listaConIva: number; minimoConIva: number; taxRate: number; tarjetaConIva: number; efectivoConIva: number };
}

export interface ListaDePedido {
  nombreArchivo: string;
  subidoEn: string;
  filas: FilaDeLaLista[];
  descartadas: { fila: number; motivo: string }[];
  huella: string;
  /** De qué panel vino la subida (el propio o la marca hermana). */
  subidaEn?: string;
}

/** Columnas que se buscan en el encabezado (comparadas con `claveDeColumna`). */
const COL = {
  rin: "rin",
  medida: "medida",
  marca: "marca",
  descripcion: "descripcion",
  a: "precio a",
  b: "precio b",
  c: "precio c",
  d: "precio d",
} as const;

/**
 * La medida completa con su aro: «205/55» + 16 → «205/55R16»; «235/45Z» + 17 →
 * «235/45ZR17»; «175/70C» + 14 → «175/70R14C»; «31X10.50» + 15 →
 * «31X10.50R15». Si ya trae el aro («155R12C», «5.50R13») queda como viene.
 */
export function medidaConAro(medida: string, aro: number | null): string | null {
  const m = medida.trim().toUpperCase().replace(/\s+/g, "");
  if (!m) return null;
  if (/R\d{2}(?:[.,]5)?C?$/.test(m) || /R\d{2}(?:[.,]5)?LT$/.test(m)) return m;
  if (aro === null) return null;
  const metrica = /^(\d{3})\/(\d{2})(Z?)(C|LT)?$/.exec(m);
  if (metrica) return `${metrica[1]}/${metrica[2]}${metrica[3]}R${aro}${metrica[4] ?? ""}`;
  const pulgadas = /^(\d{2}(?:[.,]\d)?)X(\d{1,2}(?:[.,]\d{1,2})?)$/.exec(m);
  if (pulgadas) return `${pulgadas[1]}X${pulgadas[2].replace(",", ".")}R${aro}`;
  const sinPerfil = /^(\d{3})(C)?$/.exec(m);
  if (sinPerfil) return `${sinPerfil[1]}R${aro}${sinPerfil[2] ?? ""}`;
  return null;
}

const redondo = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

/**
 * Un precio de la lista. Los de Carlos son fórmulas con tres decimales
 * («59.185» = 62,30 × 0,95): `numeroDelArchivo` lo leería como 59 185 (punto de
 * miles), así que un número escrito con punto decimal se lee tal cual.
 */
function precioDeLaLista(texto: string): number | null {
  const t = texto.trim();
  if (/^-?\d+(?:\.\d+)?$/.test(t)) return Number(t);
  return numeroDelArchivo(t);
}

/** Código estable entre subidas: la misma llanta, el mismo código (la ficha lo guarda). */
export function codigoDeLaLista(medida: string, marca: string, descripcion: string): string {
  const base = [medida, marca, descripcion].map((t) => t.trim().toUpperCase().replace(/\s+/g, " ")).join("|");
  return `${PREFIJO}${createHash("sha1").update(base).digest("hex").slice(0, 6).toUpperCase()}`;
}

/** El diseño para la pieza: la descripción sin las lonas («10P.R.»). */
function disenoDeLaDescripcion(descripcion: string): string {
  return descripcion
    .replace(/\b\d{1,2}\s*P\.?\s*R\.?(?=\s|$)/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Lee la lista de una matriz (una hoja). Puro, para probarlo. Encabezado: la
 * primera fila (de las 30 primeras) que nombra «medida» y «precio b». Las
 * secciones «CAMION», «INDIVIDUAL AUTO», etc. se leen igual: lo que no trae B
 * y C, o es de aro de camión (17.5, 19.5, 22.5), no entra y dice por qué.
 */
export function leerListaDeMatriz(matriz: string[][]): { filas: FilaDeLaLista[]; descartadas: { fila: number; motivo: string }[] } | null {
  const filas: FilaDeLaLista[] = [];
  const descartadas: { fila: number; motivo: string }[] = [];
  const inicio = matriz.slice(0, 30).findIndex((fila) => {
    const celdas = (fila ?? []).map(claveDeColumna);
    return celdas.includes(COL.medida) && celdas.includes(COL.b);
  });
  if (inicio < 0) return null;
  const enc = (matriz[inicio] ?? []).map(claveDeColumna);
  const idx = (c: string) => enc.indexOf(c);
  const iMedida = idx(COL.medida);
  const iMarca = idx(COL.marca);
  const iDesc = idx(COL.descripcion);
  const iA = idx(COL.a);
  const iB = idx(COL.b);
  const iC = idx(COL.c);
  const iD = idx(COL.d);
  const iRin = idx(COL.rin);
  if (iMarca < 0 || iDesc < 0 || iC < 0) return null;
  const vistos = new Set<string>();
  for (let r = inicio + 1; r < matriz.length; r += 1) {
    const celdas = Array.from(matriz[r] ?? [], (c) => String(c ?? "").trim());
    const filaNumero = r + 1;
    const medidaCruda = celdas[iMedida] ?? "";
    const marca = (celdas[iMarca] ?? "").replace(/\s+/g, " ").trim();
    const descripcion = (celdas[iDesc] ?? "").replace(/\s+/g, " ").trim();
    // Títulos de sección, contactos, filas en blanco: sin medida ni marca no es una llanta.
    if (!medidaCruda || !marca) continue;
    // El aro: el primer número entre la columna «RIN» y la de la medida.
    const desde = iRin >= 0 ? iRin : 0;
    const textoAro = celdas.slice(desde, iMedida).find((c) => /^\d{2}(?:[.,]\d)?$/.test(c)) ?? "";
    const aroNum = textoAro ? Number(textoAro.replace(",", ".")) : null;
    const a = iA >= 0 ? precioDeLaLista(celdas[iA] ?? "") : null;
    const b = precioDeLaLista(celdas[iB] ?? "");
    const c = precioDeLaLista(celdas[iC] ?? "");
    const d = iD >= 0 ? precioDeLaLista(celdas[iD] ?? "") : null;
    if (b === null || c === null || b <= 0 || c <= 0) {
      descartadas.push({ fila: filaNumero, motivo: "sin Precio B o Precio C: el bot no la cotiza" });
      continue;
    }
    if (aroNum !== null && !Number.isInteger(aroNum)) {
      descartadas.push({ fila: filaNumero, motivo: `aro de camión ${textoAro}: el bot todavía no lo cotiza` });
      continue;
    }
    const medida = medidaConAro(medidaCruda, aroNum);
    const { sizeLabel } = medida ? extractCatalogSizeLabel(medida) : { sizeLabel: null };
    if (!medida || !sizeLabel) {
      descartadas.push({ fila: filaNumero, motivo: `medida no reconocida: "${medidaCruda}"${aroNum ? ` aro ${aroNum}` : ""}` });
      continue;
    }
    if (c > b) {
      descartadas.push({ fila: filaNumero, motivo: "Precio C mayor que el B: revisar la lista" });
      continue;
    }
    if (a !== null && a > 0 && b > a) {
      descartadas.push({ fila: filaNumero, motivo: "Precio B mayor que el A: revisar la lista" });
      continue;
    }
    if (d !== null && d > 0 && c < d) {
      descartadas.push({ fila: filaNumero, motivo: "Precio C menor que el D: revisar la lista" });
      continue;
    }
    const codigo = codigoDeLaLista(sizeLabel, marca, descripcion);
    if (vistos.has(codigo)) continue; // la misma llanta repetida en otra sección
    vistos.add(codigo);
    const tarjeta = redondo(b);
    const efectivo = redondo(c);
    const precioA = a !== null && a > 0 ? redondo(a) : tarjeta;
    filas.push({
      cruda: {
        medida,
        marca: marca.toUpperCase(),
        diseno: disenoDeLaDescripcion(descripcion) || descripcion,
        codigo,
        nombre: `${marca.toUpperCase()} ${sizeLabel} ${descripcion}`,
        precio: String(precioA),
        stock: String(STOCK_DE_LA_LISTA),
        foto: "",
        filaNumero,
      },
      precios: {
        conIva: precioA,
        listaConIva: precioA,
        minimoConIva: precioA,
        taxRate: negocio.iva,
        tarjetaConIva: tarjeta,
        efectivoConIva: efectivo,
      },
    });
  }
  return { filas, descartadas };
}

export class ListaRechazada extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ListaRechazada";
  }
}

/** Lee el archivo subido (todas sus hojas; gana la que más llantas trae). */
export async function leerListaDePedido(nombre: string, cuerpo: Buffer, ahora = new Date()): Promise<ListaDePedido> {
  const hojas = await hojasDelArchivo(cuerpo);
  let mejor: ReturnType<typeof leerListaDeMatriz> = null;
  for (const hoja of hojas) {
    const leida = leerListaDeMatriz(hoja.matriz);
    if (leida && (!mejor || leida.filas.length > mejor.filas.length)) mejor = leida;
  }
  if (!mejor) {
    throw new ListaRechazada("No encontré las columnas MEDIDA, MARCA, DESCRIPCION, PRECIO B y PRECIO C. ¿Es la lista de precios mayorista?");
  }
  if (!mejor.filas.length) {
    throw new ListaRechazada("No quedó ninguna llanta con Precio B y Precio C en este archivo.");
  }
  return {
    nombreArchivo: nombre,
    subidoEn: ahora.toISOString(),
    filas: mejor.filas,
    descartadas: mejor.descartadas,
    huella: createHash("sha256").update(cuerpo).digest("hex"),
  };
}

export async function leerListaGuardada(): Promise<ListaDePedido | null> {
  const guardada = (await leerSetting(CLAVE_LISTA_DE_PEDIDO)) as ListaDePedido | null;
  if (!guardada || !Array.isArray(guardada.filas)) return null;
  return guardada;
}

/**
 * Las llantas de la lista como `CatalogItem`, con el mismo normalizador y el
 * mismo precio de cotización que el inventario de Fénix. Las marca
 * `deLaListaDePedido` para el aviso al asesor.
 */
export function itemsDeLaLista(lista: ListaDePedido | null): CatalogItem[] {
  if (!lista) return [];
  const items: CatalogItem[] = [];
  for (const fila of lista.filas) {
    const { item } = normalizarFilaDeCatalogo(fila.cruda, "archivo", fila.precios, politica.precioDeCotizacion);
    if (!item) continue;
    if (!item.imageUrl) {
      const media = resolveCatalogMedia(item.brand, item.design) ?? resolveCatalogMediaPorNombre(item.brand, item.name)
        ?? fotoDeReserva(item.brand, item.name);
      if (media) Object.assign(item, { imageUrl: media.publicUrl, imageSource: media.sourceLabel });
    }
    items.push({ ...item, deLaListaDePedido: true });
  }
  return items;
}

export interface ResultadoDeLaLista {
  llantas: number;
  descartadas: { fila: number; motivo: string }[];
  mismoArchivo: boolean;
  /** La marca hermana: si también quedó cargada allá. */
  hermana: { ok: boolean; error?: string } | null;
}

/** Guarda la lista (si cambió) y deja al bot usándola sin reinicio. */
export async function importarListaDePedido(
  nombre: string,
  cuerpo: Buffer,
  opciones: { origen?: string } = {},
): Promise<Omit<ResultadoDeLaLista, "hermana">> {
  const [nueva, anterior] = await Promise.all([leerListaDePedido(nombre, cuerpo), leerListaGuardada()]);
  const mismoArchivo = Boolean(anterior && anterior.huella === nueva.huella);
  const lista = mismoArchivo ? anterior! : { ...nueva, ...(opciones.origen ? { subidaEn: opciones.origen } : {}) };
  if (!mismoArchivo) await guardarSetting(CLAVE_LISTA_DE_PEDIDO, lista);
  const { syncCatalog } = await import("../catalog.js");
  await syncCatalog().catch((e: unknown) => {
    console.error("⚠️ La lista de pedido se guardó pero el catálogo no sincronizó:", e instanceof Error ? e.message : e);
  });
  return { llantas: lista.filas.length, descartadas: lista.descartadas, mismoArchivo };
}

/** Quita la lista: el bot vuelve a ver solo el inventario principal. */
export async function quitarListaDePedido(): Promise<void> {
  const { sql } = await import("../../db/client.js");
  await sql`delete from settings where key = ${CLAVE_LISTA_DE_PEDIDO}`;
  const { syncCatalog } = await import("../catalog.js");
  await syncCatalog().catch(() => undefined);
}

/** Lo que muestra el panel. */
export async function estadoListaDePedido(): Promise<{
  nombreArchivo: string; subidoEn: string; llantas: number; subidaEn: string | null;
  descartadas: Array<{ motivo: string; filas: number[] }>;
} | null> {
  const lista = await leerListaGuardada();
  if (!lista) return null;
  const grupos = new Map<string, number[]>();
  for (const d of lista.descartadas) {
    const motivo = /^medida no reconocida/.test(d.motivo) ? "No se entiende la medida" : d.motivo;
    grupos.set(motivo, [...(grupos.get(motivo) ?? []), d.fila]);
  }
  return {
    nombreArchivo: lista.nombreArchivo,
    subidoEn: lista.subidoEn,
    llantas: lista.filas.length,
    subidaEn: lista.subidaEn ?? null,
    descartadas: [...grupos].map(([motivo, filas]) => ({ motivo, filas })),
  };
}
