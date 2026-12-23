/**
 * LOS CASOS QUE NINGÚN ASESOR CONTESTÓ, A LA APP DE SOPORTE (22-dic-2026).
 *
 * El bot pasa un caso («un asesor ya se la está revisando»), la alerta queda en
 * el panel y nadie le escribe al cliente. Cada cuarto de hora se buscan esos
 * clientes y, a la hora de espera dentro del horario, soporte recibe un aviso
 * por la app con el enlace al chat. Las reglas están en `domain/casosSinAsesor.ts`.
 *
 * El caso nace de una alerta de escalamiento O del mensaje mismo: 22 de los 64
 * chats con la promesa (11 al 22-dic) no tenían alerta al lado, porque la llave
 * de la alerta es una por ciclo.
 *
 * Deja de esperar cuando una persona escribe (panel o WhatsApp), cuando sale una
 * cotización o cuando alguien resuelve la alerta en el panel.
 *
 * Solo por la app: por WhatsApp serían varias plantillas al día.
 */
import { sql } from "../db/client.js";
import {
  AVISOS_SUELTOS_MAX, CASO_VIGENTE_HORAS, esperoDemasiado, prometeUnAsesor, textoDeUnCaso, textoDeVariosCasos,
  type CasoEnEspera,
} from "../domain/casosSinAsesor.js";
import { mereceRescate } from "../domain/rescateDeChat.js";
import { TIPO_CLIENTE_SIN_RESPUESTA } from "../domain/turnoDelHumano.js";
import { negocio } from "../negocio/index.js";
import { avisarASoporte } from "./avisosASoporte.js";
import { getFollowUpPolicy } from "./followUps.js";

const ALERTAS = ["human_requested", "customer_ready_to_buy", "envio_fuera_de_cobertura", "caso_sin_resolver", TIPO_CLIENTE_SIN_RESPUESTA];

interface FilaDeEspera {
  conversation_id: string;
  cycle: number;
  cliente: string;
  ultimo_del_cliente: string | null;
  tipo: string;
  texto: string | null;
  cuando: Date;
}

/** Todo lo que dejó a un cliente esperando y que nadie atendió después, del más viejo al más nuevo. */
async function esperasAbiertas(ahora: Date): Promise<FilaDeEspera[]> {
  const desde = new Date(ahora.getTime() - CASO_VIGENTE_HORAS * 3_600_000);
  return sql<FilaDeEspera[]>`
    with recientes as (
      select c.id, c.current_cycle as cycle, coalesce(nullif(trim(c.name), ''), c.phone) as cliente,
        greatest(
          (select max(m.created_at) from messages m
            where m.conversation_id = c.id and m.direction = 'outbound' and m.author_kind in ('owner', 'advisor')),
          (select max(q.created_at) from quotes q where q.conversation_id = c.id),
          (select max(a.resolved_at) from bot_alerts a where a.conversation_id = c.id and a.type = any(${ALERTAS})),
          ${desde}::timestamptz
        ) as atendido_at
      from conversations c
      where c.status = 'open' and c.opted_out_at is null and c.updated_at >= ${desde}
    )
    select r.id as conversation_id, r.cycle, r.cliente, e.tipo, e.texto, e.cuando,
      (select m.content from messages m
        where m.conversation_id = r.id and m.direction = 'inbound'
        order by m.created_at desc limit 1) as ultimo_del_cliente
    from recientes r
    cross join lateral (
      select a.type as tipo, null::text as texto, a.created_at as cuando
      from bot_alerts a
      where a.conversation_id = r.id and a.cycle = r.cycle and a.type = any(${ALERTAS})
        and a.status in ('open', 'snoozed') and a.created_at > r.atendido_at
      union all
      select 'mensaje', m.content, m.created_at
      from messages m
      where m.conversation_id = r.id and m.cycle = r.cycle and m.direction = 'outbound' and m.author_kind = 'bot'
        and m.created_at > r.atendido_at and m.content ~* 'asesor|consulto|valor promocional|anotad'
    ) e
    where e.cuando <= ${ahora}
    order by e.cuando
  `;
}

/** Marca el caso como avisado. False si ya se avisó y nadie lo atendió desde entonces. */
async function reclamar(caso: CasoEnEspera & { cycle: number }, ahora: Date): Promise<boolean> {
  const filas = await sql`
    insert into casos_sin_asesor (conversation_id, cycle, espera_desde, avisado_at)
    values (${caso.conversationId}, ${caso.cycle}, ${caso.esperaDesde}, ${ahora})
    on conflict (conversation_id, cycle) do update
      set espera_desde = excluded.espera_desde, avisado_at = excluded.avisado_at
      where casos_sin_asesor.avisado_at < excluded.espera_desde
    returning conversation_id
  `;
  return filas.length > 0;
}

/** Una vuelta de la vigilancia. Devuelve las conversaciones de las que avisó. */
export async function avisarCasosSinAsesor(ahora = new Date()): Promise<number[]> {
  const politica = await getFollowUpPolicy().catch(() => null);
  const zona = politica?.timezone ?? "America/Guayaquil";
  const casos = new Map<number, CasoEnEspera & { cycle: number }>();
  for (const fila of await esperasAbiertas(ahora)) {
    const conversationId = Number(fila.conversation_id);
    if (casos.has(conversationId)) continue;
    if (fila.tipo === "mensaje" && !prometeUnAsesor(fila.texto)) continue;
    // «Gracias» en un chat que ya tiene el asesor no espera a nadie.
    if (fila.tipo === TIPO_CLIENTE_SIN_RESPUESTA
      && !mereceRescate({ ultimoDelCliente: fila.ultimo_del_cliente, visitaRegistrada: false }).rescatar) continue;
    casos.set(conversationId, {
      conversationId, cycle: Number(fila.cycle), cliente: fila.cliente,
      esperaDesde: fila.cuando, ultimoDelCliente: fila.ultimo_del_cliente,
    });
  }
  const porAvisar: CasoEnEspera[] = [];
  for (const caso of casos.values()) {
    if (esperoDemasiado(caso.esperaDesde, ahora, politica) && await reclamar(caso, ahora)) porAvisar.push(caso);
  }
  if (porAvisar.length > AVISOS_SUELTOS_MAX) {
    await avisarASoporte({
      clase: "caso_sin_asesor", texto: textoDeVariosCasos(porAvisar, negocio.nombre, ahora, zona), soloPorApp: true,
    });
  } else {
    for (const caso of porAvisar) {
      await avisarASoporte({
        clase: "caso_sin_asesor", texto: textoDeUnCaso(caso, negocio.nombre, ahora, zona),
        conversationId: caso.conversationId, soloPorApp: true,
      });
    }
  }
  return porAvisar.map((c) => c.conversationId);
}
