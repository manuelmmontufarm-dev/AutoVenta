/**
 * UNA LÍNEA DE COTIZACIÓN, AL PRECIO QUE SE FIRMA (sacada de `generar_cotizacion`
 * el 24-dic-2026). La usan la cotización de una llanta y la proforma de varias
 * medidas: un solo dueño del precio, de la promoción y del IVA.
 */
import { business } from "../config.js";
import type { CatalogItem } from "../domain/catalog.js";
import { productoParaCantidad } from "../domain/promociones.js";
import { segundaLlantaDe } from "../domain/promocionDeTemporada.js";
import { politica } from "../negocio/politica.js";
import { confirmarPrecioDeMedida, precioDeVenta } from "./precioDeVenta.js";
import { warrantyForBrand } from "./quoteMessages.js";
import type { QuoteLine } from "./quotePdf.js";

export async function lineaDeCotizacion(product: CatalogItem, cantidad: number): Promise<QuoteLine> {
  // El precio que se imprime se confirma contra el Interbot AQUÍ, con UNA
  // consulta por la medida que se está cotizando. Antes esto dependía del
  // barrido completo cada 15 min (12-ago: ~15.000 consultas diarias a su
  // servidor); ahora el barrido solo refresca la vitrina y el número que
  // firma la cotización se pregunta en el momento. Si el Interbot no
  // contesta, queda el del último barrido y la cotización sale igual.
  // Desde el 24-nov la lista es la de Contífico (empresa que factura),
  // con el Interbot de respaldo, y «hoy» = lista − Descuento de siempre.
  await confirmarPrecioDeMedida(product.sizeLabel ?? "");
  const vivo = precioDeVenta(product.code, product.sourcePrice);
  const delSistema = vivo
    ? (vivo.tienePromo && vivo.precioPromoConIva ? vivo.precioPromoConIva : vivo.pvpMinConIva)
    : product.minimumPriceWithTax;
  // PROMOCIONES DEL PANEL (24-nov-2026). `conPromo` es la misma llanta
  // con el precio de su promoción para ESTA cantidad (pareja o por
  // cantidad: 4x3, precio por llanta…). Si esa promo la deja más barata
  // que lo que dice el sistema en vivo, se firma con ella; el precio en
  // vivo del Interbot no la pisa.
  const conPromo = productoParaCantidad(product, cantidad);
  const promoDelPanel = conPromo.promocionDePrecio?.promocionId !== undefined
    && conPromo.minimumPriceWithTax < delSistema;
  const hoyConIva = promoDelPanel ? conPromo.minimumPriceWithTax : delSistema;
  const antesConIva = promoDelPanel
    ? Math.max(conPromo.customerPriceWithTax, vivo?.pvpFullConIva ?? 0)
    : vivo && vivo.pvpFullConIva > hoyConIva ? vivo.pvpFullConIva : product.customerPriceWithTax;
  // Black Friday (nov-2026): en Falken/Kenda el 60 % de las pares
  // REEMPLAZA el −25 % del catálogo (Manuel, 6-nov): la línea se firma al
  // precio de LISTA y las pares van a lista × 0,4. Null fuera de fechas,
  // con otra marca, con una sola llanta o si saliera más caro que el −25 %.
  const segundaLlanta = segundaLlantaDe(politica.promocionDeTemporada, product.brand, cantidad,
    { hoyConIva, listaConIva: antesConIva });
  const firmaConIva = segundaLlanta ? segundaLlanta.precioNormalConIva : hoyConIva;

  return {
    code: product.code,
    description: `Llanta ${product.brand} ${product.design} ${product.sizeLabel}`,
    quantity: cantidad,
    // Se quita el IVA con la MISMA tasa con la que `buildQuote` lo vuelve
    // a sumar (`business.taxRate`, quotePdf.ts:93). Antes se quitaba con
    // `product.taxRate`, que es otra cosa y puede valer 0: la ruta de
    // Google Sheets lo pone literalmente en 0 (services/catalog.ts:107) y
    // Contífico lo deja en 0 para cualquier producto sin `porcentaje_iva`
    // (domain/catalog.ts:167). Con tasa 0 el unitario entraba con el IVA
    // ya dentro y buildQuote le sumaba otro 15%: unas llantas anunciadas
    // a $480 se firmaban en $552. Donde las dos tasas coinciden —que es
    // el caso de Contífico con porcentaje_iva 15— esto no cambia nada.
    unitPrice: firmaConIva / (1 + business.taxRate),
    brand: product.brand,
    design: product.design,
    sizeLabel: product.sizeLabel,
    listPriceWithTax: antesConIva > firmaConIva ? antesConIva : firmaConIva,
    salePriceWithTax: firmaConIva,
    ...(segundaLlanta ? { precioSinPromoConIva: hoyConIva } : {}),
    availability: product.availability,
    imageUrl: product.imageUrl,
    loadSpeed: product.loadSpeed,
    warrantyFactory: warrantyForBrand(product.brand).factory,
    warrantyRoadHazard: warrantyForBrand(product.brand).roadHazard,
    segundaLlanta,
  };
}
