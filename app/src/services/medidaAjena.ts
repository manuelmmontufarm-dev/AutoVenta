/**
 * La medida de una pregunta anterior, fuera de la ficha (23-dic-2026).
 *
 * La regla está en `domain/medidaAjena.ts`; los lectores de mensajes ya la
 * aplican por `mensajesDeLaVisitaActual`. Falta lo que NO se relee: la ficha
 * (`tire_size`), que se escribió cuando el cliente preguntó por las lonas y
 * seguiría siendo «su medida» el resto del chat.
 */
import { sql } from "../db/client.js";
import { medidasAjenas } from "../domain/medidaAjena.js";
import { medidasEnTexto } from "../domain/medidaPedida.js";
import { soloLoDelTurno } from "../pipeline/corteDelTurno.js";
import { olvidarMedidaDeTrabajo } from "./conversations.js";

/** Las medidas que nombró en otra pregunta y NO son las del carro que tiene ahora. */
export async function medidasAjenasDelChat(conversationId: number, cycle: number): Promise<string[]> {
  const entrantes = await sql<{ content: string | null }[]>`
    select content from messages
    where conversation_id=${conversationId} and cycle=${cycle} and direction='inbound' ${soloLoDelTurno()}
    order by created_at desc, id desc limit 20
  `;
  return medidasAjenas(entrantes, medidasEnTexto);
}

/** Si la ficha guarda una medida ajena, la suelta (y el producto elegido con ella). */
export async function soltarMedidaAjena(conversationId: number, cycle: number): Promise<string[]> {
  const ajenas = await medidasAjenasDelChat(conversationId, cycle);
  if (!ajenas.length) return ajenas;
  const [ficha] = await sql<{ tire_size: string | null }[]>`
    select tire_size from conversations where id=${conversationId}
  `;
  if (ficha?.tire_size && medidasEnTexto(ficha.tire_size).some((m) => ajenas.includes(m))) {
    await olvidarMedidaDeTrabajo(conversationId);
    console.log(`📏 Conv ${conversationId}: la ${ficha.tire_size} era de una pregunta anterior; el cliente no sabe la medida de su carro.`);
  }
  return ajenas;
}
