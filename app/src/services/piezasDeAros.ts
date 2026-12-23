/**
 * Volver a dibujar una pieza de aros ya enviada: el reenvío («mándeme otra vez
 * la cotización») y el panel cuando la imagen original no quedó guardada. Los
 * montos salen de lo cotizado; del catálogo de hoy, solo la foto y la ficha.
 */
import { INCLUYE_CON_SERVICIO, INCLUYE_SIN_SERVICIO, medidaDelAro, perforacionEnTexto, precioDesde, todosLosArosDeVenta, type AroDeVenta, type LineaDeAros } from "../domain/arosDeVenta.js";
import { renderCotizacionDeAros, renderOpcionesDeAros } from "../render/arosPiezas.js";
import { findByCode } from "./catalog.js";
import { business } from "../config.js";
import type { QuoteLine } from "./quotePdf.js";
import { getPiecesConfig } from "./settings.js";


export async function redibujarCotizacionDeAros(d: {
  items: LineaDeAros[]; numero: string; fecha: string; total: number; identidad?: string; vehiculo?: string | null;
}): Promise<Buffer | null> {
  const [linea, deLlanta] = d.items;
  const aro = todosLosArosDeVenta().find((a) => a.id === linea.aroId);
  if (!aro) return null;
  const juegos = Math.max(1, Number(linea.quantity ?? 1));
  const precioAros = Number(linea.salePriceWithTax ?? 0) * juegos;
  const item = deLlanta?.code ? findByCode(deLlanta.code) : null;
  // Sin la llanta en el catálogo la pieza saldría con un total que no cuadra con lo que muestra.
  if (deLlanta && !item) return null;
  return renderCotizacionDeAros({
    aro, juegos, numero: d.numero, fecha: d.fecha, total: d.total, precioAros,
    incluye: aro.unidad === "aro" ? [] : linea.incluye ?? (item || precioAros === (aro.precioConServicio ?? 0) * juegos ? INCLUYE_CON_SERVICIO : INCLUYE_SIN_SERVICIO),
    llanta: item && deLlanta ? { item, cantidad: Number(deLlanta.quantity ?? 4), total: Math.round(Number(deLlanta.salePriceWithTax ?? 0) * Number(deLlanta.quantity ?? 4) * 100) / 100 } : null,
    piezas: await getPiecesConfig(), identidad: d.identidad, vehiculo: d.vehiculo ?? null,
  });
}

export async function redibujarOpcionesDeAros(codigos: string[], fecha: string, identidad?: string, vehiculo?: string | null): Promise<Buffer | null> {
  const aros = codigos.map((c) => todosLosArosDeVenta().find((a) => a.codigo === c)).filter((a) => a !== undefined);
  return aros.length ? renderOpcionesDeAros({ aros, fecha, piezas: await getPiecesConfig(), identidad, titulo: vehiculo ? `PARA SU ${vehiculo.toUpperCase()}` : null }) : null;
}

/** El aro como línea de cotización: la lee el panel, el PDF y los reportes. */
export function comoLinea(x: AroDeVenta): QuoteLine {
  return {
    code: x.codigo, brand: x.marca ?? "AROS", design: `${x.unidad === "aro" ? "1 aro" : "Juego de 4 aros"} ${x.codigo}`, sizeLabel: `Aro ${medidaDelAro(x)} ${perforacionEnTexto(x)}`,
    description: `${x.unidad === "aro" ? "1 aro" : "Juego de 4 aros"} ${x.codigo} ${medidaDelAro(x)} ${perforacionEnTexto(x)} ${x.acabado}`,
    quantity: 1, unitPrice: 0, imageUrl: x.foto, producto: "aro", aroId: x.id, salePriceWithTax: precioDesde(x) ?? undefined,
  };
}

/** La línea de aros de una cotización, la arme el bot o un asesor desde el chat. */
export function lineaCotizada(x: AroDeVenta, juegos: number, precio: number, completo: boolean): QuoteLine {
  return { ...comoLinea(x), incluye: completo ? INCLUYE_CON_SERVICIO : INCLUYE_SIN_SERVICIO, quantity: juegos,
    unitPrice: precio / (1 + business.taxRate), salePriceWithTax: precio, listPriceWithTax: precio };
}
