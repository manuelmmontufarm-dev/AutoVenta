/**
 * Motor de imágenes — satori (layout flex → SVG) + resvg (SVG → PNG).
 * Sin Chromium: cabe en la instancia chica de Railway y rinde en centenas de ms.
 *
 * El diseño de las tres piezas vive en `depotDesign.ts` (paletas, fuentes,
 * marcas, bloques compartidos) y `depotPosters.ts` (las piezas). Este módulo
 * solo traduce el catálogo al diseño y rasteriza.
 */
import { AsyncLocalStorage } from "node:async_hooks";
import { productoParaCantidad, promocionPendiente, type PromocionPendiente } from "../domain/promociones.js";
import satori from "satori";
import { renderAsync } from "@resvg/resvg-js";
import { type CatalogAvailability, type CatalogItem } from "../domain/catalog.js";
import { ETIQUETA_FOTO_REFERENCIAL } from "../domain/catalogMedia.js";
import { aroDeLaEtiqueta } from "../domain/tireSize.js";
import { medidaEstaPedida } from "../domain/medidaPedida.js";
import { modoDelCodigo, modoDePromocion } from "../domain/promocion.js";
import { hastaEnPalabras, marcaConSegundaLlanta, segundaLlantaDe, type SegundaLlanta } from "../domain/promocionDeTemporada.js";
import { politica } from "../negocio/politica.js";
import type { ConfigDeTema } from "../domain/temaDePieza.js";
import { parDeColores, recolorear, type ConfigDeColores } from "../domain/coloresDePieza.js";
import { garantiaDelPerfil, warrantyForBrand } from "../services/quoteMessages.js";
import { loadFonts, loadFontsDiaNoche, productPhoto, type FontSpec, type RasterImage } from "./assets.js";
import { DEFAULT_BRAND_PROFILES, resolveTheme, type SatoriNode, type Theme } from "./depotDesign.js";
import {
  comparePoster, medidaGuidePoster, optionsPoster, quotePoster, type PosterLine, type TemporadaDeLaPieza,
} from "./depotPosters.js";
import { DIA_NOCHE_ANCHO, DIA_NOCHE_ESCALA, optionsPosterDiaNoche, quotePosterDiaNoche, quoteVariasPosterDiaNoche, resolverModo } from "./diaNoche.js";

// ---------------------------------------------------------------------------
// Datos de entrada
// ---------------------------------------------------------------------------

export interface RenderLine {
  /** Código del catálogo: con él se sabe cuál de las opciones es la recomendada. */
  code?: string;
  brand: string;
  design: string;
  sizeLabel: string;
  /** Ej. "112T" y su traducción "1120 kg máx · 190 km/h máx". */
  loadSpeedLabel: string | null;
  loadSpeedTranslation: string | null;
  quantity: number;
  /** Precio unitario CON IVA (precio hoy). */
  unitConIva: number;
  /** PVP unitario CON IVA (tachado) o null si no hay. */
  pvpConIva: number | null;
  availability: CatalogAvailability;
  /** Meses de cobertura contra golpes (null si la marca no la trae). */
  golpesMeses: number | null;
  fabricaAnios: number;
  photo: RasterImage;
  /** La foto no es la del modelo exacto: la pieza escribe «Foto referencial». */
  fotoReferencial?: boolean;
  /** Black Friday: las pares con el 60 % (solo la cotización; la vitrina no la lleva). */
  segundaLlanta?: SegundaLlanta | null;
  /** Precio de promoción por código (Black Friday de Competimotor): rótulo y vigencia. */
  promocionDePrecio?: CatalogItem["promocionDePrecio"] | null;
  /** La promoción por cantidad que con esta cantidad todavía no rebaja: la franja empuja a llevar más. */
  promocionPendiente?: PromocionPendiente | null;
}

export interface QuoteRenderData extends PieceTheme {
  number: string;
  /** Beneficios vigentes (tabla `benefits`). Vacío = no se dibuja la franja. */
  benefits?: readonly string[];
  dateLabel: string;
  lines: RenderLine[];
  subtotal: number;
  iva: number;
  total: number;
  discountAmount?: number;
  discountCondition?: string;
  offerExpiresAt?: Date | null;
}

export interface CompareRenderData extends PieceTheme {
  dateLabel: string;
  /** Medida comparada, ej. "205/55R16" — va en el encabezado. */
  sizeLabel?: string | null;
  products: RenderLine[]; // quantity ignorada
}

// ---------------------------------------------------------------------------
// Piezas compartidas
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// Piezas — diseño de Depot Tire (proyecto de Claude Design, portado a satori)
// ---------------------------------------------------------------------------

/** Tema y beneficios que el negocio configura desde Ajustes. */
export interface PieceTheme {
  paleta?: string | null;
  fuente?: string | null;
  /** «clasica» (paleta y fuente) o «diaNoche» (la del cliente, 12-sep). */
  plantilla?: string | null;
  /** Solo «diaNoche»: auto (según la hora de Quito), dia o noche. */
  modo?: string | null;
  /** Reloj del modo automático y de las fechas de la promo de temporada; solo lo fijan las pruebas. */
  ahora?: Date;
  /** Etiqueta y frase por marca. Sin esto caen los valores del diseño. */
  brandProfiles?: Record<string, { tag: string; posicionamiento: string }>;
  /**
   * Cómo se nombra la rebaja: «−25%» o «3x4» (`pieces_config.promocion`,
   * 26-oct). Llega solo por el `...getPiecesConfig()` de quien renderiza.
   */
  promocion?: { modo?: string | null } | null;
  /**
   * La marca comercial de la pieza (id de identidad del perfil): encabezado,
   * logo y pie salen de esa marca. Sin ella, la de la presentación — Depot y
   * todo negocio de una sola marca no la pasan y nada les cambia. El cableado
   * desde la conversación (`identidadDeLaConversacion`) lo hace el Sprint
   * Final; por ahora la pasan explícita las pruebas y las vistas previas.
   */
  identidad?: string;
  /** El tema (cinta de Navidad, Año Nuevo, personalizada…): `pieces_config.tema`. */
  tema?: Partial<ConfigDeTema> | null;
  /** Los colores de «día y noche» (`pieces_config.colores`); sin ellos, los de la maqueta. */
  colores?: Partial<ConfigDeColores> | null;
}

function themeOf(data: PieceTheme): Theme {
  return resolveTheme(data.paleta, data.fuente);
}

/**
 * El rótulo de la franja de temporada: «BLACK FRIDAY» y, si la promo cubre el
 * mes entero, «TODO NOVIEMBRE»; «válido hasta» sale de la política.
 */
function temporadaDe(segunda: SegundaLlanta): TemporadaDeLaPieza {
  const promo = politica.promocionDeTemporada;
  if (!promo) return { nombre: segunda.nombre, bajada: null, hasta: null };
  const hasta = hastaEnPalabras(promo);
  const [, mesDesde, diaDesde] = promo.desde.split("-").map(Number);
  const [, mesHasta] = promo.hasta.split("-").map(Number);
  const mesEntero = diaDesde === 1 && mesDesde === mesHasta;
  return { nombre: segunda.nombre, bajada: mesEntero ? `TODO ${hasta.split(" de ").pop()!.toUpperCase()}` : null, hasta };
}

/**
 * La promoción que la cotización todavía no gana: la del panel por cantidad
 * (4x3 con 2 llantas) o la 2.ª llanta de temporada con una sola. Solo cuando la
 * línea no lleva ya otra promoción encima.
 */
function pendienteDeLaLinea(line: RenderLine): { promocionPendiente?: PromocionPendiente } {
  if (line.segundaLlanta || line.promocionDePrecio) return {};
  if (line.promocionPendiente) return { promocionPendiente: line.promocionPendiente };
  const promo = politica.promocionDeTemporada;
  if (line.quantity !== 1 || !promo?.segundaLlanta || !marcaConSegundaLlanta(promo, line.brand)) return {};
  const par = segundaLlantaDe(promo, line.brand, 2, { hoyConIva: line.unitConIva, listaConIva: line.pvpConIva });
  const ahorro = par ? Math.round((line.unitConIva * 2 - par.totalConIva) * 100) / 100 : 0;
  if (!par || ahorro <= 0) return {};
  return { promocionPendiente: { nombre: par.nombre, desde: 2, ahorro, hasta: hastaEnPalabras(promo) } };
}

/**
 * RenderLine (catálogo) → PosterLine (diseño).
 *
 * `vitrina` (opciones y comparativa): la tarjeta lleva el sello de la 2.ª
 * llanta si la marca entra hoy en la promo. La cotización no lo usa: allí
 * manda `segundaLlanta`, que trae la cuenta hecha.
 */
export function toPosterLine(
  line: RenderLine,
  profiles: Record<string, { tag: string; posicionamiento: string }> = DEFAULT_BRAND_PROFILES,
  promocion?: PieceTheme["promocion"],
  vitrina?: { ahora?: Date; cantidad?: number | null },
): PosterLine {
  const profile = profiles[line.brand.trim().toUpperCase()];
  // 10-dic-2026: la llanta se dice 4x3 si TIENE esa promoción (la vista previa
  // del panel todavía puede pedirlo a mano para dibujar un borrador).
  const modo = modoDelCodigo(line.code) === "3x4" ? "3x4" : modoDePromocion(promocion);
  const promo = politica.promocionDeTemporada;
  // El sello «−60 % en cada 2.ª llanta» solo va si esa promo es la que el
  // cliente va a pagar. Con una promoción del panel más barata (25-nov: 20 %
  // a las Kenda por Excel → $50.30 c/u, menos que el par con Black Friday)
  // gana la del panel y la cotización sale sin la 2.ª llanta: la tarjeta no
  // puede prometer las dos cosas. Se mide con la cantidad de la lámina si es
  // par (el juego) y, si no, con un par, que es donde la 2.ª llanta rinde.
  const ahoraDeVitrina = vitrina?.ahora ?? new Date();
  const cantidadDeVitrina = vitrina?.cantidad && vitrina.cantidad >= 2 && vitrina.cantidad % 2 === 0 ? vitrina.cantidad : 2;
  const conVitrina = Boolean(vitrina) && promo?.segundaLlanta
    && marcaConSegundaLlanta(promo, line.brand, ahoraDeVitrina)
    && segundaLlantaDe(promo, line.brand, cantidadDeVitrina, { hoyConIva: line.unitConIva, listaConIva: line.pvpConIva }, ahoraDeVitrina) !== null;
  // El juego con las pares rebajadas: la misma cuenta que firmará la cotización.
  const cuenta = conVitrina && vitrina?.cantidad
    ? segundaLlantaDe(promo, line.brand, vitrina.cantidad,
        { hoyConIva: line.unitConIva, listaConIva: line.pvpConIva }, vitrina.ahora ?? new Date())
    : null;
  return {
    // Solo viaja si no es el de siempre: en porcentaje la línea queda igual que antes.
    ...(modo === "porcentaje" ? {} : { promocion: modo }),
    // Igual con la promo de temporada: sin ella la línea no lleva ni la clave.
    ...(line.segundaLlanta ? { segundaLlanta: line.segundaLlanta, temporada: temporadaDe(line.segundaLlanta) } : {}),
    // Precio de promoción por código (Black Friday de Competimotor, 20-nov):
    // la franja con el nombre y la vigencia. El precio ya viene rebajado.
    ...(!line.segundaLlanta && line.promocionDePrecio && line.pvpConIva && line.pvpConIva > line.unitConIva
      ? {
          temporada: {
            nombre: line.promocionDePrecio.nombre,
            bajada: null,
            // Una promoción sin fecha de fin (pestaña Promociones) no dice «válido hasta».
            hasta: line.promocionDePrecio.vigenciaLarga.replace(/^hasta (?:el )?/, "") || null,
            precioEspecial: true,
          },
        }
      : {}),
    ...(!vitrina ? pendienteDeLaLinea(line) : {}),
    ...(conVitrina
      ? {
          // El rótulo de la franja de la lámina («PROMOCIÓN BLACK FRIDAY · TODO NOVIEMBRE»).
          ...(line.segundaLlanta ? {} : { temporada: temporadaDe({ nombre: promo!.nombre } as SegundaLlanta) }),
          vitrinaSegundaLlanta: {
            porcentaje: promo!.segundaLlanta!.porcentaje,
            nombre: promo!.nombre,
            cuenta,
          },
        }
      : {}),
    brand: line.brand,
    design: line.design,
    sizeLabel: line.sizeLabel,
    loadSpeedLabel: line.loadSpeedLabel,
    loadSpeedTranslation: line.loadSpeedTranslation,
    quantity: line.quantity,
    // Con Black Friday el 60 % reemplaza al −25 %: la tarjeta va a precio de
    // lista (las impares) y no lleva el sello del catálogo.
    unitConIva: cuenta ? cuenta.precioNormalConIva : line.unitConIva,
    pvpConIva: line.pvpConIva,
    availability: line.availability,
    golpesMeses: line.golpesMeses,
    fabricaAnios: line.fabricaAnios,
    photoUri: line.photo.dataUri,
    fotoReferencial: line.fotoReferencial,
    tag: profile?.tag ?? null,
    posicionamiento: profile?.posicionamiento ?? null,
  };
}

/**
 * Marca cada línea como «su medida exacta» o «equivalente», comparando contra
 * la medida que pidió el cliente.
 *
 * Se calcula AQUÍ y no en quien llama para que ninguna pieza pueda olvidarse
 * de marcarlo: si hay medida pedida, todas las tarjetas salen marcadas.
 */
function marcarExactitud(lines: PosterLine[], medidaPedida: string | null | undefined): PosterLine[] {
  if (!medidaPedida) return lines;
  return lines.map((line) => ({
    ...line,
    // Misma regla que `preparar_opciones` y el candado de cotización: la
    // medida canónica, no la etiqueta literal del catálogo («LT255/70R16…»).
    medidaExacta: medidaEstaPedida(line.sizeLabel, [medidaPedida]),
  }));
}

const POSTER_WIDTH = 1440;

export async function renderQuoteImage(data: QuoteRenderData): Promise<Buffer> {
  // El diseño cotiza UNA llanta; si llegaran varias, manda la primera (el
  // agente ya solo permite una por cotización).
  const line = data.lines[0];
  if (!line) throw new Error("La cotización no tiene ninguna línea que renderizar");
  if (data.plantilla === "diaNoche") {
    const node = quotePosterDiaNoche(
      {
        number: data.number,
        dateLabel: data.dateLabel,
        identidad: data.identidad,
        line: toPosterLine(line, data.brandProfiles, data.promocion),
        total: data.total,
        discountAmount: data.discountAmount,
        discountCondition: data.discountCondition,
        expiresLabel: data.offerExpiresAt
          ? data.offerExpiresAt.toLocaleDateString("es-EC", { timeZone: "America/Guayaquil" })
          : null,
        benefits: data.benefits,
        tema: data.tema,
      },
      resolverModo(data.modo, data.ahora),
    );
    return renderPng(recolorear(node, parDeColores(data.colores)), DIA_NOCHE_ANCHO.cotizacion, undefined, { escala: DIA_NOCHE_ESCALA, fonts: loadFontsDiaNoche() });
  }
  const node = quotePoster(
    {
      number: data.number,
      dateLabel: data.dateLabel,
      identidad: data.identidad,
      line: toPosterLine(line, data.brandProfiles, data.promocion),
      subtotal: data.subtotal,
      iva: data.iva,
      total: data.total,
      discountAmount: data.discountAmount,
      discountCondition: data.discountCondition,
      expiresLabel: data.offerExpiresAt
        ? data.offerExpiresAt.toLocaleDateString("es-EC", { timeZone: "America/Guayaquil" })
        : null,
      benefits: data.benefits,
      tema: data.tema,
    },
    themeOf(data),
  );
  return renderPng(node, POSTER_WIDTH);
}

/**
 * La proforma de VARIAS medidas: una tarjeta por llanta y un solo total. Tiene un
 * solo diseño (día y noche), también para quien usa la plantilla clásica.
 */
export async function renderVariasImage(data: QuoteRenderData & { totales: readonly number[] }): Promise<Buffer> {
  const node = quoteVariasPosterDiaNoche({
    number: data.number, dateLabel: data.dateLabel, identidad: data.identidad, total: data.total,
    benefits: data.benefits, tema: data.tema,
    lines: data.lines.map((line, i) => ({ line: toPosterLine(line, data.brandProfiles, data.promocion), total: data.totales[i] })),
  }, resolverModo(data.modo, data.ahora));
  return renderPng(recolorear(node, parDeColores(data.colores)), DIA_NOCHE_ANCHO.cotizacion, undefined, { escala: DIA_NOCHE_ESCALA, fonts: loadFontsDiaNoche() });
}

export async function renderCompareImage(data: CompareRenderData): Promise<Buffer> {
  const node = comparePoster(
    {
      dateLabel: data.dateLabel,
      identidad: data.identidad,
      sizeLabel: data.sizeLabel ?? data.products[0]?.sizeLabel ?? null,
      lines: data.products.map((line) => toPosterLine(line, data.brandProfiles, data.promocion, { ahora: data.ahora })),
    },
    themeOf(data),
  );
  return renderPng(node, POSTER_WIDTH);
}

export interface OptionsRenderData extends PieceTheme {
  dateLabel: string;
  /** Medida buscada, ej. "205/55R16" — va en el encabezado. */
  sizeLabel?: string | null;
  /**
   * La medida que pidió el cliente. Cuando viene, cada tarjeta sale marcada
   * como MEDIDA EXACTA (verde) o como equivalente que LE MONTA (sello gris),
   * y el sello de la equivalente la nombra para dar el punto de comparación.
   */
  medidaPedida?: string | null;
  /**
   * Beneficios vigentes (tabla `benefits`) para la franja INCLUYE. Con la
   * franja diciendo lo mismo que la tabla, la pieza y el bot nunca se
   * contradicen; vacío = cae el texto genérico del diseño.
   */
  benefits?: readonly string[];
  products: RenderLine[]; // quantity ignorada
  /** Solo «diaNoche»: llantas del juego (sin cantidad del cliente, el juego de 4). */
  cantidad?: number | null;
  /** Solo «diaNoche»: la opción que se destaca como RECOMENDADA. Null = ninguna. */
  codigoRecomendado?: string | null;
}

/** El aro de una medida: «215/65R16» → «16». */
function aroDe(sizeLabel: string | null | undefined): string | null {
  return aroDeLaEtiqueta(sizeLabel);
}

export async function renderOptionsImage(data: OptionsRenderData): Promise<Buffer> {
  const base = data.products.map((line) =>
    toPosterLine(line, data.brandProfiles, data.promocion, { ahora: data.ahora, cantidad: data.cantidad ?? 4 }));
  // SIN MEDIDA PEDIDA, NADA ES «SU MEDIDA EXACTA».
  //
  // Cuando el cliente busca por ARO («¿tiene A/T rin 16?») no hay medida
  // contra la que comparar, y `marcarExactitud` dejaba las tarjetas sin marcar:
  // la pieza salía rotulada «TODO EN TU MEDIDA · 215/65R16» —la medida de la
  // PRIMERA— con tres llantas de tres medidas distintas debajo y sin decirlo
  // en ningún lado (visto en producción el 27-ago, conv 3 ciclo 11). Marcarlas
  // todas como equivalentes hace que la pieza diga lo que es: son del aro que
  // pidió, y la medida exacta está por confirmar.
  const lines = data.medidaPedida ? marcarExactitud(base, data.medidaPedida) : base.map((line) => ({
    ...line,
    medidaExacta: false,
    medidaPorConfirmar: true,
  }));
  const aro = data.medidaPedida ? null : aroDe(base[0]?.sizeLabel);
  if (data.plantilla === "diaNoche") {
    const node = optionsPosterDiaNoche(
      {
        dateLabel: data.dateLabel,
        sizeLabel: data.medidaPedida ?? (aro ? `RIN ${aro}` : null) ?? data.sizeLabel ?? null,
        lines: lines.map((line, i) => ({
          ...line,
          recomendada: Boolean(data.codigoRecomendado) && data.products[i]?.code === data.codigoRecomendado,
        })),
        cantidad: data.cantidad ?? null,
        medidaConocida: Boolean(data.medidaPedida),
        benefits: data.benefits,
        identidad: data.identidad,
        tema: data.tema,
      },
      resolverModo(data.modo, data.ahora),
    );
    return renderPng(recolorear(node, parDeColores(data.colores)), DIA_NOCHE_ANCHO.opciones, undefined, { escala: DIA_NOCHE_ESCALA, fonts: loadFontsDiaNoche() });
  }
  const node = optionsPoster(
    {
      dateLabel: data.dateLabel,
      // Con medida pedida, el encabezado muestra ESA: es la referencia contra
      // la que el cliente compara los sellos de cada tarjeta. Sin ella, el aro
      // —que sí es lo que el cliente dijo— y nunca la medida de una de las tres.
      sizeLabel: data.medidaPedida ?? (aro ? `RIN ${aro}` : null) ?? data.sizeLabel ?? null,
      identidad: data.identidad,
      lines,
      medidaConocida: Boolean(data.medidaPedida),
      benefits: data.benefits,
      tema: data.tema,
    },
    themeOf(data),
  );
  return renderPng(node, POSTER_WIDTH);
}


export interface MedidaGuideRenderData extends PieceTheme {
  dateLabel: string;
  /** Aro que ya dijo el cliente, si lo dijo. */
  aroDelCliente?: number | null;
}

/**
 * La guía de «cómo leer su medida». No toca el catálogo —no muestra ni un
 * precio— así que se renderiza sin haber buscado nada, que es justo el momento
 * en que hace falta: cuando todavía no sabemos qué llanta usa el cliente.
 */
export async function renderMedidaGuideImage(data: MedidaGuideRenderData): Promise<Buffer> {
  const node = medidaGuidePoster(
    { dateLabel: data.dateLabel, aroDelCliente: data.aroDelCliente ?? null, identidad: data.identidad },
    themeOf(data),
  );
  return renderPng(node, POSTER_WIDTH);
}

export async function renderPng(
  node: SatoriNode,
  width: number,
  height?: number,
  opciones: { escala?: number; fonts?: FontSpec[] } = {},
): Promise<Buffer> {
  const svg = await satori(node as never, {
    width,
    // Sin alto: satori lo mide del contenido. Calcularlo a mano dejaba una
    // banda muerta abajo cuando la pieza traía menos marcas o beneficios.
    ...(height ? { height } : {}),
    fonts: (opciones.fonts ?? loadFonts()).map((f) => ({ name: f.name, data: f.data, weight: f.weight, style: f.style })),
  });
  // renderAsync, no render() (16-ago). `render()` es SÍNCRONO: rasterizar
  // 2.880 px de ancho por el alto que mida satori (los pósters de opciones
  // pasan de 10 Mpx) bloqueaba el único hilo de Node cientos de milisegundos
  // seguidos. Durante esa ventana el proceso no atiende NADA: ni el POST del
  // webhook —que está en el camino crítico del ack a Meta—, ni /health que
  // vigila Railway, ni el SSE del panel. La variante asíncrona hace el mismo
  // trabajo en el threadpool de libuv y deja el event loop libre.
  const png = await renderAsync(svg, { fitTo: { mode: "width", value: anchoDeVistaPrevia.getStore() ?? width * (opciones.escala ?? 2) } });
  return Buffer.from(png.asPng());
}

/**
 * El ancho en píxeles al que sale la pieza cuando es SOLO la vista previa del
 * panel (24-nov-2026). La pieza de verdad se rasteriza a 2–3× para que el
 * cliente pueda ampliarla en WhatsApp; eso son más de 6 Mpx y ~1,3 s por
 * imagen, que en una vista previa de 420 px de ancho no se ven y hacían que
 * cada toque del panel se sintiera lento. El dibujo es el mismo (mismo SVG de
 * satori): solo cambia a cuántos píxeles se pasa. Fuera de `run()` no hay
 * valor y todo sale a su tamaño de siempre.
 */
export const anchoDeVistaPrevia = new AsyncLocalStorage<number>();

// ---------------------------------------------------------------------------
// Constructor de RenderLine desde el catálogo
// ---------------------------------------------------------------------------

/**
 * Convierte un producto del catálogo (Contífico) en una línea renderizable.
 * Los precios ya vienen con IVA calculado por el catálogo: `minimumPriceWithTax`
 * es el precio hoy y `customerPriceWithTax` el de lista (el tachado); la
 * garantía sale de la misma fuente que los mensajes de texto.
 */
export async function toRenderLine(
  producto: CatalogItem,
  quantity = 1,
): Promise<RenderLine> {
  // Promoción por cantidad (pestaña Promociones: 4x3, precio por llanta…): con
  // la cantidad en la mano la línea sale al precio de la promo, como cualquier
  // llanta con precio de promoción. Sin promo o sin rebaja, es la misma llanta.
  const product = productoParaCantidad(producto, quantity);
  const warranty = warrantyForBrand(product.brand);
  const pendiente = promocionPendiente(producto, quantity);
  const pvp =
    product.customerPriceWithTax > product.minimumPriceWithTax
      ? product.customerPriceWithTax
      : null;
  return {
    code: product.code,
    brand: product.brand,
    design: product.design,
    sizeLabel: product.sizeLabel ?? product.name,
    loadSpeedLabel: product.loadSpeed?.code ?? null,
    loadSpeedTranslation: loadSpeedTranslation(product.loadSpeed),
    quantity,
    unitConIva: product.minimumPriceWithTax,
    pvpConIva: pvp,
    availability: product.availability,
    golpesMeses: warranty.roadHazardMonths,
    // Del perfil, no un 5 clavado: un cliente con la garantía sin confirmar
    // (0) no puede salir prometiendo «5 años de fábrica». Depot: siempre 5.
    fabricaAnios: garantiaDelPerfil(product.brand).fabricaAnios,
    photo: await productPhoto(product.brand, product.design, product.imageUrl),
    fotoReferencial: product.imageSource === ETIQUETA_FOTO_REFERENCIAL,
    // Solo viaja si la llanta la lleva hoy: sin promo la línea queda igual que antes.
    ...(product.promocionDePrecio ? { promocionDePrecio: product.promocionDePrecio } : {}),
    ...(pendiente ? { promocionPendiente: pendiente } : {}),
  };
}

function loadSpeedTranslation(loadSpeed: CatalogItem["loadSpeed"]): string | null {
  if (!loadSpeed) return null;
  const parts: string[] = [];
  if (loadSpeed.loadKg) parts.push(`${loadSpeed.loadKg} kg máx`);
  if (loadSpeed.speedKmh) parts.push(`${loadSpeed.speedKmh} km/h máx`);
  return parts.length ? parts.join(" · ") : null;
}
