/**
 * Volver a dibujar una pieza de aros ya enviada: el reenvío («mándeme otra vez
 * la cotización») y el panel cuando la imagen original no quedó guardada. Los
 * montos salen de lo cotizado; del catálogo de hoy, solo la foto y la ficha.
 */
import { INCLUYE_CON_SERVICIO, INCLUYE_SIN_SERVICIO, todosLosArosDeVenta } from "../domain/arosDeVenta.js";
import { renderCotizacionDeAros, renderOpcionesDeAros } from "../render/arosPiezas.js";
import { findByCode } from "./catalog.js";
import type { QuoteLine } from "./quotePdf.js";
import { getPiecesConfig } from "./settings.js";

type Linea = Partial<QuoteLine>;
export const esCotizacionDeAros = (items: unknown): items is Linea[] => Array.isArray(items) && (items[0] as Linea | undefined)?.producto === "aro";

export async function redibujarCotizacionDeAros(d: {
  items: Linea[]; numero: string; fecha: string; total: number; identidad?: string; vehiculo?: string | null;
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

export async function redibujarOpcionesDeAros(codigos: string[], fecha: string, identidad?: string): Promise<Buffer | null> {
  const aros = codigos.map((c) => todosLosArosDeVenta().find((a) => a.codigo === c)).filter((a) => a !== undefined);
  return aros.length ? renderOpcionesDeAros({ aros, fecha, piezas: await getPiecesConfig(), identidad, titulo: null }) : null;
}
