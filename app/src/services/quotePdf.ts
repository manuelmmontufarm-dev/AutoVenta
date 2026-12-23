/**
 * PDFs comerciales del cotizador.
 *
 * - Comparativa: 2-3 modelos alternativos, sin total combinado.
 * - Cotización: un modelo elegido, cantidad y total final.
 */
import { readFile } from "node:fs/promises";
import path from "node:path";
import pdfmake from "pdfmake";
import helvetica from "pdfmake/standard-fonts/Helvetica.js";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { business } from "../config.js";
import type { CatalogItem } from "../domain/catalog.js";
import { garantiaDelPerfil, warrantyForBrand } from "./quoteMessages.js";
import { piecesConfigEnMemoria } from "./settings.js";
import { etiquetaDePromocion, modoDelCodigo, seMuestraComo3x4 } from "../domain/promocion.js";
import type { SegundaLlanta } from "../domain/promocionDeTemporada.js";
import { depotLogo } from "../render/assets.js";
import { negocio, plazoDeFabricaEnTexto, sinPendiente, textosDelSeguro } from "../negocio/index.js";
import { identidades } from "../negocio/identidad.js";
import { politica } from "../negocio/politica.js";

// La frase de impuestos sale del perfil (candado R-10: lo pendiente sale con
// su respaldo neutro); sin el campo, la de siempre, que era la de Depot.
const IMPUESTOS_INCLUIDOS = sinPendiente(
  negocio.piezas.impuestosIncluidos ?? "IVA y Ecovalor incluidos",
  "Impuestos incluidos",
);

/**
 * Letra chica de validez en la esquina de abajo de los PDF (solo los negocios
 * que la declaran en su perfil; hoy, Depot). Null = no se dibuja nada.
 */
export const VALIDEZ_DE_COTIZACION: string | null = negocio.piezas.validezDeCotizacion
  ? sinPendiente(negocio.piezas.validezDeCotizacion, "") || null
  : null;

/** La validez como pie de página de pdfmake, abajo a la derecha. */
function pieDeValidez(margenLateral: number) {
  if (!VALIDEZ_DE_COTIZACION) return undefined;
  return () => ({
    text: VALIDEZ_DE_COTIZACION,
    alignment: "right",
    fontSize: 6.5,
    color: "#98a2b3",
    margin: [margenLateral, 4, margenLateral, 0],
  });
}

/** El nombre de la marca comercial de la pieza; sin identidad, el del negocio. */
function nombreDeIdentidad(identidad?: string): string {
  if (!identidad) return negocio.nombre;
  return identidades(negocio).find((i) => i.id === identidad)?.nombre ?? negocio.nombre;
}

pdfmake.addFonts(helvetica);

/**
 * PDF de cotización a partir del PNG renderizado (mismo diseño que la imagen —
 * una sola pieza visual que mantener). Página a la medida del PNG, ancho A4.
 */
export async function pngToQuotePdf(png: Buffer): Promise<Buffer> {
  const doc = await PDFDocument.create();
  const image = await doc.embedPng(png);
  const width = 595.28; // ancho A4 en puntos
  const height = (image.height / image.width) * width;
  // La letra chica de validez va en una franja propia debajo de la imagen:
  // dibujarla encima taparía la pieza.
  const franja = VALIDEZ_DE_COTIZACION ? 16 : 0;
  const page = doc.addPage([width, height + franja]);
  page.drawImage(image, { x: 0, y: franja, width, height });
  if (VALIDEZ_DE_COTIZACION) {
    const font = await doc.embedFont(StandardFonts.Helvetica);
    const size = 6.5;
    const ancho = font.widthOfTextAtSize(VALIDEZ_DE_COTIZACION, size);
    page.drawText(VALIDEZ_DE_COTIZACION, {
      x: width - 14 - ancho, y: 5, size, font, color: rgb(0.6, 0.635, 0.702),
    });
  }
  return Buffer.from(await doc.save());
}

export interface QuoteLine {
  code: string;
  description: string;
  quantity: number;
  /** Precio de venta antes de IVA. */
  unitPrice: number;
  brand?: string;
  design?: string;
  sizeLabel?: string | null;
  listPriceWithTax?: number;
  salePriceWithTax?: number;
  availability?: CatalogItem["availability"];
  imageUrl?: string | null;
  loadSpeed?: CatalogItem["loadSpeed"];
  warrantyFactory?: string;
  warrantyRoadHazard?: string | null;
  /** Black Friday: el precio de hoy (con el −25 %) de una línea que se firmó a lista. */
  precioSinPromoConIva?: number;
  /**
   * Black Friday (5-nov): las llantas pares de esta línea van con el 60 %
   * menos. Presente = el total de la línea es `segundaLlanta.totalConIva`, no
   * `quantity × unitPrice`. Ver `domain/promocionDeTemporada.ts`.
   */
  segundaLlanta?: SegundaLlanta | null;
  /** «aro» = la línea es un juego de aros, no llantas (`agent/aros/`). Ausente = llanta. */
  producto?: "aro";
  /** Id del aro en `services/arosDeVenta.ts`, para redibujar la pieza. */
  /** Qué lleva el precio de los aros: válvulas, tuercas, enllantaje… */
  incluye?: string[];
  aroId?: string;
}

export interface Quote {
  number: string;
  customerName: string;
  customerPhone: string;
  lines: QuoteLine[];
  subtotal: number;
  tax: number;
  total: number;
  originalSubtotal?: number;
  originalTax?: number;
  originalTotal?: number;
  discountAmount?: number;
  discountReason?: string;
  discountCondition?: string;
  offerExpiresAt?: Date | null;
}

const NAVY = "#14213d";
const RED = "#d62828";
const CREAM = "#f7f3ea";
const PAPER = "#fffdf7";
const GREEN = "#14835d";
const GOLD = "#f4bd4f";
const MUTED = "#667085";
const BORDER = "#dfe3ea";

/**
 * El logotipo del negocio —o de la marca comercial pedida— para pdfmake, al
 * alto pedido, con la proporción real del archivo. Null si falta el archivo:
 * quien llama cae al nombre en texto.
 */
function depotLogoPdf(alto: number, identidad?: string) {
  const logo = depotLogo("blanco", identidad);
  return logo ? { image: logo.dataUri, height: alto, width: alto * (logo.width / logo.height) } : null;
}

export function buildQuote(
  lines: QuoteLine[],
  customerName: string,
  customerPhone: string,
  discount?: { amount: number; reason: string; condition: string; expiresAt?: Date | null },
): Quote {
  // Black Friday (nov-2026): una línea con `segundaLlanta` vale su
  // `totalConIva`, que es la cifra que imprimen la pieza, el texto y
  // `cuentaDeSegundaLlanta`. El total se arma CON IVA y el subtotal sale de
  // él (como con el descuento del asesor): ir y volver por el precio sin IVA
  // era un centavo de diferencia en algunos precios.
  const conPromo = lines.some((line) => line.segundaLlanta);
  // COTIZA CON TARJETA (Competimotor, 20-nov-2026): el total es el precio con
  // IVA de la lista × la cantidad, al centavo. Por el camino sin IVA, 14 de 444
  // llantas salían un centavo arriba ($85.99 × 4 = $343.96 firmaba $343.97).
  // Solo para ese negocio: Depot sigue con la cuenta de siempre.
  const conIvaDeLaLista = politica.precioDeCotizacion === "tarjeta"
    && lines.every((line) => typeof line.salePriceWithTax === "number" && line.salePriceWithTax > 0);
  let originalSubtotal: number;
  let originalTax: number;
  let originalTotal: number;
  // 4x3 LLANTA POR LLANTA (Manuel, 9-dic-2026): con la promo «4 llantas por el
  // precio de 3» el total es EXACTAMENTE 3 llantas a precio normal. Antes salía
  // de 4 × el promedio rebajado ($66.19 × 4 = $264.76) y no cuadraba con
  // 3 × $88.25 = $264.75, la cuenta que el bot le explica al cliente.
  const con4x3 = !conPromo && lines.some((line) => lineaEn4x3(line));
  if (con4x3) {
    originalTotal = round2(lines.reduce((sum, line) => sum + (lineaEn4x3(line)
      ? round2((line.quantity / 4) * 3 * line.listPriceWithTax!)
      : conIvaDeLaLista ? round2(line.quantity * line.salePriceWithTax!) : totalDeLineaConIva(line)), 0));
    originalSubtotal = round2(originalTotal / (1 + business.taxRate));
    originalTax = round2(originalTotal - originalSubtotal);
  } else if (conIvaDeLaLista && !conPromo) {
    originalTotal = round2(lines.reduce((sum, line) => sum + round2(line.quantity * line.salePriceWithTax!), 0));
    originalSubtotal = round2(originalTotal / (1 + business.taxRate));
    originalTax = round2(originalTotal - originalSubtotal);
  } else if (conPromo) {
    originalTotal = round2(lines.reduce((sum, line) => sum + totalDeLineaConIva(line), 0));
    originalSubtotal = round2(originalTotal / (1 + business.taxRate));
    originalTax = round2(originalTotal - originalSubtotal);
  } else {
    originalSubtotal = round2(lines.reduce((sum, line) => sum + line.quantity * line.unitPrice, 0));
    originalTax = round2(originalSubtotal * business.taxRate);
    originalTotal = round2(originalSubtotal + originalTax);
  }
  const discountAmount = discount ? round2(discount.amount) : 0;
  if (discountAmount < 0 || discountAmount >= originalTotal) {
    throw new Error("El descuento autorizado no es válido para esta cotización");
  }
  const total = round2(originalTotal - discountAmount);
  const subtotal = round2(total / (1 + business.taxRate));
  const tax = round2(total - subtotal);
  return {
    number: `COT-${Date.now().toString(36).toUpperCase()}`,
    customerName,
    customerPhone,
    lines,
    subtotal,
    tax,
    total,
    ...(discount ? {
      originalSubtotal,
      originalTax,
      originalTotal,
      discountAmount,
      discountReason: discount.reason,
      discountCondition: discount.condition,
      offerExpiresAt: discount.expiresAt ?? null,
    } : {}),
  };
}

/**
 * ¿Esta línea va como 4x3? La misma regla que la pieza (`seMuestraComo3x4`):
 * modo 3x4 elegido, descuento de lista entre 24 y 26 % y juego de 4 (u 8…).
 */
export function lineaEn4x3(line: QuoteLine): boolean {
  const lista = line.listPriceWithTax;
  const venta = line.salePriceWithTax;
  if (line.segundaLlanta || !(typeof lista === "number" && lista > 0) || !(typeof venta === "number" && venta > 0)) return false;
  const pct = Math.round((1 - venta / lista) * 100);
  return seMuestraComo3x4(modoDelCodigo(line.code), pct, line.quantity);
}

/** El total con IVA de una línea: con la promo, el de `segundaLlanta`; si no, cantidad × unitario. */
export function totalDeLineaConIva(line: QuoteLine): number {
  return line.segundaLlanta
    ? line.segundaLlanta.totalConIva
    : round2(line.quantity * line.unitPrice * (1 + business.taxRate));
}

/** «2 × $75.00 + 2 × $30.00 (−60 % en la 2.ª llanta · Black Friday)»: el desglose del PDF de respaldo. */
export function desgloseDeSegundaLlanta(line: QuoteLine): string | null {
  const s = line.segundaLlanta;
  if (!s) return null;
  const normales = Math.round(line.quantity) - s.unidades;
  return `${normales} × ${money(s.precioNormalConIva)} + ${s.unidades} × ${money(s.precioConIva)} `
    + `(−${s.porcentaje} % en la 2.ª llanta · ${s.nombre})`;
}

export async function renderQuotePdf(quote: Quote, identidad?: string): Promise<Buffer> {
  return pdfmake.createPdf(await documentoDelPdf(quote, identidad) as never).getBuffer();
}

/** La definición de pdfmake del PDF de respaldo: aparte para que las pruebas lean su texto. */
export async function documentoDelPdf(quote: Quote, identidad?: string): Promise<unknown> {
  const line = quote.lines[0];
  if (quote.lines.length === 1 && line?.brand && line.design && line.salePriceWithTax) {
    const image = await localImageData(line.imageUrl);
    return singleQuoteDocument(quote, line, image, identidad);
  }
  return legacyQuoteDocument(quote);
}

export async function renderComparisonPdf(products: readonly CatalogItem[], identidad?: string): Promise<Buffer> {
  if (products.length < 2 || products.length > 3) {
    throw new Error("La comparativa requiere dos o tres llantas");
  }
  const images = await Promise.all(products.map((product) => localImageData(product.imageUrl)));
  return pdfmake
    .createPdf(comparisonDocument(products, images, identidad) as never)
    .getBuffer();
}

export function comparisonDocument(products: readonly CatalogItem[], images: (string | null)[], identidad?: string) {
  const date = dateLabel();
  const columns = products.map((product, index) => {
    const warranty = warrantyForBrand(product.brand);
    const fabricaAnios = garantiaDelPerfil(product.brand).fabricaAnios;
    const spec = specLabel(product);
    return {
      width: "*",
      margin: [6, 0, 6, 0],
      stack: [
        {
          table: {
            widths: ["*"],
            body: [
              [
                images[index]
                  ? {
                      image: images[index],
                      fit: [205, 205],
                      alignment: "center",
                      margin: [4, 8, 4, 8],
                    }
                  : photoPlaceholder(product.brand),
              ],
            ],
          },
          layout: cardLayout,
        },
        {
          text: product.brand.toUpperCase(),
          color: brandColor(product.brand),
          bold: true,
          fontSize: 19,
          alignment: "center",
          margin: [0, 12, 0, 2],
        },
        {
          text: product.design,
          bold: true,
          fontSize: 17,
          alignment: "center",
          color: NAVY,
        },
        {
          text: product.sizeLabel ?? product.name,
          fontSize: 10,
          alignment: "center",
          color: MUTED,
          margin: [0, 3, 0, 10],
        },
        {
          text: money(product.minimumPriceWithTax),
          fontSize: 25,
          bold: true,
          alignment: "center",
          color: RED,
        },
        // Sin descuento no hay «Antes $X · -0%»: un tachado igual al precio confunde.
        discount(product) <= 0 ? { text: "", margin: [0, 2, 0, 9] } : {
          columns: [
            {
              text: `Antes ${money(product.customerPriceWithTax)}`,
              decoration: "lineThrough",
              color: MUTED,
              fontSize: 9,
              alignment: "right",
            },
            {
              text: selloDelPdf(discount(product), undefined, false, product.code),
              color: GREEN,
              bold: true,
              fontSize: 9,
              alignment: "left",
              margin: [7, 0, 0, 0],
            },
          ],
          margin: [0, 2, 0, 9],
        },
        // Las garantías salen del perfil del negocio: sin ninguna confirmada no
        // se dibujan (antes «5 AÑOS» estaba fijo, era la de Depot).
        !warranty.roadHazardMonths && !fabricaAnios ? { text: "" } : {
          table: {
            widths: ["*", "*"],
            body: [
              [
                warrantyBadge(`${warranty.roadHazardMonths ?? "-"} MESES`, textosDelSeguro(negocio).etiqueta),
                warrantyBadge(fabricaAnios ? plazoDeFabricaEnTexto(fabricaAnios).toUpperCase() : "-", "Fábrica"),
              ],
            ],
          },
          layout: gapLayout,
        },
        {
          text: spec ? `Índice ${spec}` : "Índice por confirmar",
          alignment: "center",
          color: spec ? NAVY : MUTED,
          bold: Boolean(spec),
          fontSize: 10,
          margin: [0, 10, 0, 3],
        },
        {
          text: availabilityLabel(product.availability),
          alignment: "center",
          color: availabilityColor(product.availability),
          bold: true,
          fontSize: 9,
        },
      ],
    };
  });

  return {
    pageSize: "A4",
    pageOrientation: "landscape",
    pageMargins: [24, 20, 24, 22],
    footer: pieDeValidez(24),
    defaultStyle: { font: "Helvetica", color: NAVY },
    content: [
      headerBlock("COMPARATIVA DE LLANTAS", date, identidad),
      { columns, columnGap: 2 },
      {
        text: "Precios por unidad. La disponibilidad se confirma al momento de la compra.",
        alignment: "center",
        color: MUTED,
        fontSize: 8,
        margin: [0, 13, 0, 0],
      },
    ],
  };
}

function singleQuoteDocument(quote: Quote, line: QuoteLine, image: string | null, identidad?: string) {
  const quantity = line.quantity;
  const listPrice = line.listPriceWithTax ?? quote.total;
  const salePrice = line.salePriceWithTax ?? quote.total / quantity;
  const saving = round2(listPrice - salePrice);
  // Lo que diga la línea; si no dice, el perfil del negocio. Nunca un texto
  // fijo: «Cobertura por golpes» salía en marcas y negocios que no la tienen.
  const delPerfil = warrantyForBrand(line.brand ?? "");
  const warranty = {
    factory: line.warrantyFactory ?? delPerfil.factory,
    roadHazard: line.warrantyRoadHazard ?? delPerfil.roadHazard,
  };
  const precioHoy = {
    stack: [
      { text: "PRECIO HOY", color: RED, bold: true, fontSize: 8, alignment: "right", characterSpacing: 1.2 },
      { text: money(salePrice), color: NAVY, bold: true, fontSize: 27, alignment: "right", margin: [0, 5, 0, 2] },
      { text: `${IMPUESTOS_INCLUIDOS} · por unidad`, color: MUTED, fontSize: 8, alignment: "right" },
    ],
    margin: [14, 12, 14, 12],
  };
  return {
    pageSize: "A4",
    pageMargins: [34, 20, 34, 24],
    footer: pieDeValidez(34),
    defaultStyle: { font: "Helvetica", color: NAVY },
    content: [
      headerBlock("COTIZACIÓN DE LLANTA", `${dateLabel()} · ${quote.number}`, identidad),
      {
        columns: [
          {
            width: 235,
            table: {
              widths: ["*"],
              body: [
                [
                  image
                    ? { image, fit: [215, 245], alignment: "center", margin: [4, 8, 4, 8] }
                    : photoPlaceholder(line.brand ?? ""),
                ],
              ],
            },
            layout: cardLayout,
          },
          {
            width: "*",
            margin: [24, 8, 0, 0],
            stack: [
              { text: (line.brand ?? "").toUpperCase(), bold: true, color: brandColor(line.brand ?? ""), fontSize: 25 },
              { text: line.design ?? line.description, bold: true, fontSize: 23, margin: [0, 5, 0, 0] },
              { text: line.sizeLabel ?? "", color: MUTED, bold: true, fontSize: 15, margin: [0, 4, 0, 14] },
              { text: "ÍNDICE DE CARGA Y VELOCIDAD", color: MUTED, bold: true, fontSize: 8, characterSpacing: 1.2 },
              { text: line.loadSpeed ? loadSpeedLabel(line.loadSpeed) : "Por confirmar", bold: true, fontSize: 13, margin: [0, 6, 0, 10] },
              {
                text: availabilityLabel(line.availability ?? "check"),
                color: availabilityColor(line.availability ?? "check"),
                bold: true,
                fontSize: 11,
              },
            ],
          },
        ],
      },
      {
        table: saving <= 0 ? { widths: ["*"], body: [[precioHoy]] } : {
          widths: ["*", "*"],
          body: [
            [
              {
                stack: [
                  { text: "PRECIO LISTA", color: MUTED, bold: true, fontSize: 8, characterSpacing: 1.2 },
                  { text: money(listPrice), decoration: "lineThrough", color: MUTED, bold: true, fontSize: 18, margin: [0, 8, 0, 4] },
                  { text: `Ahorras ${money(saving)} · ${selloDelPdf(Math.round((1 - salePrice / listPrice) * 100), quantity, Boolean(line.segundaLlanta), line.code)}`, color: GREEN, bold: true, fontSize: 10 },
                ],
                margin: [14, 12, 14, 12],
              },
              precioHoy,
            ],
          ],
        },
        layout: cardLayout,
        margin: [0, 22, 0, 14],
      },
      {
        columns: [
          ...(warranty.roadHazard ? [warrantyCard(textosDelSeguro(negocio).titulo, warranty.roadHazard, "#fff0ef", RED)] : []),
          warrantyCard("GARANTÍA DE FÁBRICA", warranty.factory, "#edf2ff", "#315bd9"),
        ],
        columnGap: 12,
      },
      {
        table: {
          widths: ["*", "auto"],
          body: [
            [
              {
                stack: [
                  { text: quote.customerName || "Cliente", bold: true, fontSize: 11 },
                  { text: `${quantity} llanta${quantity === 1 ? "" : "s"} · ${line.brand} ${line.design}`, color: MUTED, fontSize: 9, margin: [0, 3, 0, 0] },
                  // Black Friday: la cuenta a la vista y lo que se ahorra en las pares.
                  ...(line.segundaLlanta ? [
                    { text: desgloseDeSegundaLlanta(line), bold: true, fontSize: 9, margin: [0, 3, 0, 0] },
                    { text: `${line.segundaLlanta.nombre}: ahorras ${money(line.segundaLlanta.ahorroConIva)} más`, color: GREEN, bold: true, fontSize: 9, margin: [0, 2, 0, 0] },
                  ] : []),
                ],
              },
              {
                stack: [
                  { text: "TOTAL", color: MUTED, bold: true, alignment: "right", fontSize: 8 },
                  { text: money(quote.total), color: RED, bold: true, alignment: "right", fontSize: 23 },
                ],
              },
            ],
          ],
        },
        layout: totalLayout,
        margin: [0, 16, 0, 0],
      },
      ...(quote.discountAmount ? [{
        text: `SEGUNDO DESCUENTO · EXTRA DEL ASESOR: -${money(quote.discountAmount)} · CONDICIÓN OBLIGATORIA: ${quote.discountCondition ?? quote.discountReason ?? "condición registrada"}`,
        alignment: "right", color: GREEN, bold: true, fontSize: 9, margin: [0, 8, 0, 0],
      }] : []),
      {
        text: quote.offerExpiresAt
          ? `Oferta vigente hasta ${quote.offerExpiresAt.toLocaleString("es-EC", { timeZone: "America/Guayaquil" })}. Instalación y retiro se coordinan con el asesor.`
          // Con la validez al pie, «la vigencia se confirma con el asesor» la contradecía.
          : `${VALIDEZ_DE_COTIZACION ? "" : "La vigencia se confirma con el asesor. "}Instalación y retiro se coordinan con el asesor.`,
        alignment: "center",
        color: MUTED,
        fontSize: 8,
        margin: [0, 13, 0, 0],
      },
    ],
  };
}

function headerBlock(title: string, detail: string, identidad?: string) {
  return {
    stack: [
      {
        table: {
          widths: ["*"],
          heights: [6],
          body: [[{ text: "", fillColor: RED }]],
        },
        layout: "noBorders",
      },
      {
        table: {
          widths: ["*", "*"],
          body: [
            [
              {
                stack: [
                  // El logotipo real de la marca, no «DEPOT TIRE» en Helvetica
                  // negrita: este PDF se manda al cliente junto con la imagen y
                  // las dos tienen que traer el mismo logo.
                  depotLogoPdf(26, identidad) ?? { text: nombreDeIdentidad(identidad).toUpperCase(), bold: true, color: "white", fontSize: 22 },
                  { text: title, bold: true, color: GOLD, fontSize: 9, characterSpacing: 1.1, margin: [0, 4, 0, 0] },
                ],
                fillColor: NAVY,
                margin: [14, 10, 14, 10],
              },
              {
                stack: [
                  { text: detail, alignment: "right", color: "white", bold: true, fontSize: 11 },
                  { text: IMPUESTOS_INCLUIDOS.toUpperCase(), alignment: "right", color: "#dce4f3", fontSize: 8, margin: [0, 5, 0, 0] },
                ],
                fillColor: NAVY,
                margin: [14, 10, 14, 10],
              },
            ],
          ],
        },
        layout: "noBorders",
      },
    ],
    margin: [0, 0, 0, 16],
  };
}

function legacyQuoteDocument(quote: Quote) {
  return {
    pageSize: "A4",
    pageMargins: [40, 40, 40, 60],
    footer: pieDeValidez(40),
    defaultStyle: { font: "Helvetica", fontSize: 10, color: NAVY },
    content: [
      { text: business.name.toUpperCase(), fontSize: 22, bold: true, color: NAVY },
      { text: `Cotización ${quote.number} · ${dateLabel()}`, color: MUTED, margin: [0, 2, 0, 20] },
      {
        table: {
          headerRows: 1,
          widths: ["auto", "*", "auto", "auto", "auto"],
          body: [
            ["Código", "Descripción", "Cant.", "P. Unit.", "Total"].map((text) => ({
              text,
              bold: true,
              color: "white",
            })),
            ...quote.lines.map((line) => [
              line.code,
              line.segundaLlanta ? `${line.description}\n${desgloseDeSegundaLlanta(line)}` : line.description,
              String(line.quantity),
              money(line.unitPrice),
              money(line.segundaLlanta
                ? round2(line.segundaLlanta.totalConIva / (1 + business.taxRate))
                : line.quantity * line.unitPrice),
            ]),
          ],
        },
        layout: {
          fillColor: (rowIndex: number) => (rowIndex === 0 ? NAVY : rowIndex % 2 === 0 ? "#eef1f5" : null),
          hLineWidth: () => 0,
          vLineWidth: () => 0,
          paddingTop: () => 8,
          paddingBottom: () => 8,
        },
      },
      ...quote.lines.filter((line) => line.segundaLlanta).map((line) => ({
        text: `${line.segundaLlanta!.nombre.toUpperCase()}: −${money(line.segundaLlanta!.ahorroConIva)} CON IVA EN LA 2.ª LLANTA`,
        bold: true, fontSize: 11, alignment: "right", color: GREEN, margin: [0, 14, 0, 0],
      })),
      ...(quote.discountAmount ? [{ text: `2. DESCUENTO EXTRA DEL ASESOR: -${money(quote.discountAmount)}`, bold: true, fontSize: 11, alignment: "right", color: GREEN, margin: [0, 14, 0, 0] }] : []),
      ...(quote.discountAmount ? [{ text: `CONDICIÓN OBLIGATORIA: ${quote.discountCondition}. Si no se cumple, aplica únicamente el precio base. Válido presentando ${quote.number}.`, bold: true, fontSize: 9, alignment: "right", color: NAVY, margin: [0, 4, 0, 0] }] : []),
      { text: `TOTAL CON IVA: ${money(quote.total)}`, bold: true, fontSize: 16, alignment: "right", color: RED, margin: [0, quote.discountAmount ? 6 : 18, 0, 0] },
    ],
  };
}

async function localImageData(publicUrl: string | null | undefined): Promise<string | null> {
  if (!publicUrl?.startsWith("/assets/catalog/")) return null;
  const relative = publicUrl.replace(/^\//, "");
  const file = path.resolve(process.cwd(), "site", relative);
  try {
    const bytes = await readFile(file);
    const mime = file.toLowerCase().endsWith(".png") ? "image/png" : "image/jpeg";
    return `data:${mime};base64,${bytes.toString("base64")}`;
  } catch {
    return null;
  }
}

function warrantyBadge(value: string, label: string) {
  return {
    stack: [
      { text: value, color: NAVY, bold: true, fontSize: 11, alignment: "center" },
      { text: label, color: MUTED, fontSize: 7, alignment: "center", margin: [0, 2, 0, 0] },
    ],
    fillColor: "#fff6dc",
    margin: [4, 6, 4, 6],
  };
}

function warrantyCard(title: string, body: string, fill: string, color: string) {
  return {
    width: "*",
    table: {
      widths: ["*"],
      body: [
        [
          {
            stack: [
              { text: title, color, bold: true, fontSize: 8 },
              { text: body, color: NAVY, bold: true, fontSize: 11, margin: [0, 6, 0, 0] },
            ],
            fillColor: fill,
            margin: [12, 12, 12, 12],
          },
        ],
      ],
    },
    layout: cardLayout,
  };
}

function photoPlaceholder(brand: string) {
  return {
    stack: [
      { text: "◉", fontSize: 68, color: "#9ca3af", alignment: "center" },
      { text: brand.toUpperCase(), fontSize: 11, bold: true, color: MUTED, alignment: "center" },
    ],
    margin: [0, 45, 0, 45],
  };
}

function specLabel(product: CatalogItem): string | null {
  return product.loadSpeed ? loadSpeedLabel(product.loadSpeed) : null;
}

function loadSpeedLabel(loadSpeed: NonNullable<CatalogItem["loadSpeed"]>): string {
  const detail = [
    loadSpeed.loadKg ? `${loadSpeed.loadKg} kg` : null,
    loadSpeed.speedKmh ? `${loadSpeed.speedKmh} km/h` : null,
  ].filter(Boolean);
  return detail.length ? `${loadSpeed.code} · ${detail.join(" · ")}` : loadSpeed.code;
}

/**
 * «-25%» o, con la promoción en 3x4 (Ajustes → Piezas), «3x4 · paga 3 lleva 4».
 * Este PDF solo sale si la pieza falló; tiene que nombrar la rebaja igual que
 * ella, y la pieza ya dejó leído el ajuste en el mismo turno.
 */
function selloDelPdf(pct: number, cantidad?: number, conSegundaLlanta = false, codigo?: string): string {
  // Con el Black Friday de la 2.ª llanta no va además el «4x3»: gana la de
  // temporada y no se apilan dos rótulos sobre la misma llanta.
  if (conSegundaLlanta) return `-${pct}%`;
  // La cantidad solo viaja en la cotización: «paga 3 lleva 4» con 2 llantas es
  // una promesa falsa. La comparativa es por juego y no la pasa.
  const promocion = etiquetaDePromocion(modoDelCodigo(codigo), pct, cantidad);
  return promocion.clase === "3x4" ? "4x3 · 4 llantas por el precio de 3" : `-${pct}%`;
}

function discount(product: CatalogItem): number {
  return Math.round((1 - product.minimumPriceWithTax / product.customerPriceWithTax) * 100);
}

// Sin «✓»/«⚠»: la Helvetica de pdfmake no los trae y salían como un apóstrofo.
function availabilityLabel(value: CatalogItem["availability"]): string {
  return value === "available"
    ? "Disponible"
    : value === "check"
      ? "Consultar disponibilidad"
      : "Agotada";
}

function availabilityColor(value: CatalogItem["availability"]): string {
  return value === "available" ? GREEN : value === "check" ? "#a16600" : RED;
}

function brandColor(brand: string): string {
  const normalized = brand.toLowerCase();
  if (normalized.includes("falken")) return "#1f4e8c";
  if (normalized.includes("kenda")) return "#d62828";
  if (normalized.includes("winrun")) return "#16836b";
  return NAVY;
}

function dateLabel(): string {
  return new Intl.DateTimeFormat("es-EC", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    timeZone: "America/Guayaquil",
  }).format(new Date());
}

const cardLayout = {
  hLineColor: () => BORDER,
  vLineColor: () => BORDER,
  hLineWidth: () => 1,
  vLineWidth: () => 1,
  paddingLeft: () => 8,
  paddingRight: () => 8,
  paddingTop: () => 8,
  paddingBottom: () => 8,
};

const gapLayout = {
  hLineWidth: () => 0,
  vLineWidth: () => 0,
  paddingLeft: () => 3,
  paddingRight: () => 3,
  paddingTop: () => 0,
  paddingBottom: () => 0,
};

const totalLayout = {
  fillColor: () => PAPER,
  hLineColor: () => BORDER,
  vLineColor: () => BORDER,
  hLineWidth: () => 1,
  vLineWidth: () => 1,
  paddingLeft: () => 14,
  paddingRight: () => 14,
  paddingTop: () => 12,
  paddingBottom: () => 12,
};

function money(value: number): string {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: business.currency,
    minimumFractionDigits: 2,
  }).format(value);
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}
