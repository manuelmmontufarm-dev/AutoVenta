/**
 * El ahorro de la cotización que el cliente tiene AHORA.
 *
 * Una sola lectura para los dos que la nombran —la ruta directa que confirma el
 * local y la pregunta de visita del agente—, por la misma razón de siempre: dos
 * versiones de la misma consulta se contestan distinto el día que alguien toca
 * una, y acá lo que se dice es una cifra de plata. Ver `domain/ahorro.ts`.
 */
import { sql } from "../db/client.js";
import { ahorroDeLaCotizacion, type AhorroDeLaCotizacion, type LineaCotizada } from "../domain/ahorro.js";
import { modoDelCodigo } from "../domain/promocion.js";

export async function ahorroVigente(
  conversationId: number,
  cycle: number,
): Promise<AhorroDeLaCotizacion | null> {
  const [cotizacion] = await sql<{ items: (LineaCotizada & { code?: string })[] | null }[]>`
    select items from quotes
    where conversation_id = ${conversationId} and cycle = ${cycle}
    order by created_at desc limit 1
  `;
  const ahorro = ahorroDeLaCotizacion(cotizacion?.items ?? null);
  if (!ahorro) return null;
  // Con el modo de Ajustes → Piezas la frase dice «promoción 3x4» igual que
  // la pieza (26-oct). La cifra no cambia: sale de la misma cotización. El
  // Black Friday viaja dentro de los `items` (`segundaLlanta`, guardada con la
  // línea firmada) y `ahorroDeLaCotizacion` ya lo suma; con él la frase no
  // dice 4x3 aunque el modo esté encendido.
  // Desde el 10-dic-2026 el 4x3 es una promoción: se dice así solo si la
  // llanta cotizada la tiene vigente.
  return { ...ahorro, modo: modoDelCodigo(cotizacion?.items?.[0]?.code) };
}
