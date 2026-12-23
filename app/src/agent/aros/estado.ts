/**
 * En qué va la conversación de aros. Se guarda como HECHO en la metadata de
 * cada mensaje que el bot manda en este carril (`metadata.aros`): el turno
 * siguiente lo lee de ahí, nunca releyendo el texto. Mientras el último mensaje
 * del bot en el ciclo lo tenga, el cliente sigue en aros.
 */
import { sql } from "../../db/client.js";
import { politica } from "../../negocio/politica.js";
import { arosDeVenta, nombraUnCodigoDeAro, pideAros } from "../../domain/arosDeVenta.js";

export interface EstadoDeAros {
  /** Ids de la última lámina, en orden: el 1.º es «la 1». */
  mostrados: string[];
  /** Todos los que ya vio en el ciclo: «¿qué más tiene?» no los repite. */
  vistos: string[];
  vehiculo?: string | null;
  anio?: number | null;
  diametro?: number | null;
  color?: string | null;
  cotizado?: string | null;
  llanta?: string | null;
  numero?: string | null;
}
export const ESTADO_VACIO: EstadoDeAros = { mostrados: [], vistos: [] };

/** El último mensaje del bot, o la última pieza que mandó un asesor desde el chat (que también es lo que el cliente vio). */
export async function leerEstadoDeAros(conversationId: number): Promise<EstadoDeAros | null> {
  const [fila] = await sql<{ aros: EstadoDeAros | null }[]>`
    select metadata->'aros' as aros from messages
    where conversation_id=${conversationId}
      and cycle=(select current_cycle from conversations where id=${conversationId})
      and direction='outbound' and (author_kind='bot' or metadata ? 'piece') and type <> 'note'
    order by created_at desc, id desc limit 1
  `;
  const e = fila?.aros;
  return e && Array.isArray(e.mostrados) ? { ...e, vistos: e.vistos ?? [] } : null;
}

/** ¿Este turno es de aros? El estado si ya venía hablando de aros, uno vacío si acaba de pedirlos, null si no. */
export async function turnoDeAros(conversationId: number, texto: string): Promise<EstadoDeAros | null> {
  if (!politica.vendeAros || !arosDeVenta().length) return null;
  return (await leerEstadoDeAros(conversationId)) ?? (pideAros(texto) || nombraUnCodigoDeAro(texto, arosDeVenta()) ? ESTADO_VACIO : null);
}
