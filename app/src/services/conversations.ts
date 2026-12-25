import { politica } from "../negocio/politica.js";
import { sql } from "../db/client.js";
import { config } from "../config.js";
import { cantidadValidaDeLaFicha } from "../domain/cantidadGrande.js";
import { isStage, type Stage } from "../domain/pipeline.js";
import { franjaHoraria } from "../domain/diasEnEspanol.js";
import { esMismaVisitaPorSilencio } from "../domain/medidaPedida.js";
import { memoriaDelChatVencida } from "../domain/memoriaDelChat.js";
import { medidaGuardable } from "../domain/tireSize.js";
import { puedeOlvidarPorSilencio, TIPO_CLIENTE_SIN_RESPUESTA, type MotivoDePausa } from "../domain/turnoDelHumano.js";
import { MOTIVO_DEL_RESTART } from "../domain/reinicio.js";
import { fechaVigente } from "../domain/vigenciaDeLaFecha.js";
import { cancelPendingFollowUps, scheduleConversationFollowUps } from "./followUps.js";
import { emitLiveEvent } from "./liveEvents.js";
import { soloLoDelTurno } from "../pipeline/corteDelTurno.js";

export type { Stage } from "../domain/pipeline.js";

export interface Conversation {
  id: number;
  phone: string;
  name: string | null;
  stage: Stage;
  bot_paused_until: Date | null;
  status: "open" | "closed";
  current_cycle: number;
}

export async function getOrCreateConversation(
  phone: string,
  name?: string,
  /**
   * Si la conversación está cerrada, ¿se reabre un ciclo nuevo?
   *
   * Por defecto sí: un mensaje ENTRANTE sobre una venta cerrada es una
   * oportunidad nueva y así estaba pensado. Pero los ECOS (los mensajes que
   * SALIERON del negocio) también pasaban por aquí, y reabrir un ciclo por un
   * mensaje saliente es semánticamente inválido: vaciaba la ficha de la
   * conversación —medida, vehículo, producto, cantidad, local, fecha de
   * visita, compromiso— la devolvía al kanban como lead nuevo, y registraba el
   * evento con actor 'customer' y razón «Nuevo mensaje después de un cierre»,
   * que era falso. Bastaba con que un asesor escribiera desde su WhatsApp, o
   * con un envío desde el panel, sobre un chat ya cerrado.
   */
  reabrirSiCerrada = true,
): Promise<Conversation> {
  const [row] = await sql<Conversation[]>`
    insert into conversations (phone, name)
    values (${phone}, ${name ?? null})
    on conflict (phone) do update
      set name = coalesce(conversations.name, excluded.name),
          updated_at = now()
    returning id, phone, name, stage, bot_paused_until, status, current_cycle
  `;
  if (row.status === "closed" && reabrirSiCerrada) {
    return reopenConversation(
      row.id,
      "customer",
      "Nuevo mensaje después de un cierre",
      { conservarFichaSiEsMismaVisita: true },
    );
  }
  return row;
}

export async function reopenConversation(
  conversationId: number,
  actor: "customer" | "bot" | "owner" | "system" = "system",
  reason = "Nueva oportunidad comercial",
  options: { conservarFichaSiEsMismaVisita?: boolean; ahora?: Date } = {},
): Promise<Conversation> {
  const [antesDeReabrir] = await sql<{
    last_customer_message_at: Date | null;
    stage: Stage;
    closed_at: Date | null;
    pickup_date: Date | null;
    visit_date: Date | null;
    closed_reason: string | null;
  }[]>`
    select last_customer_message_at, stage, closed_at, pickup_date, visit_date, closed_reason
    from conversations
    where id = ${conversationId} and status = 'closed'
  `;
  const ahora = options.ahora ?? new Date();
  // El `/restart` cierra sin tocar la etapa: un ganado reiniciado a propósito
  // es empezar de cero, no un cliente que vuelve.
  const fueGanada = antesDeReabrir?.stage === "ganado"
    && antesDeReabrir.closed_reason !== MOTIVO_DEL_RESTART;
  const conservarFicha = Boolean(
    options.conservarFichaSiEsMismaVisita
    && esMismaVisitaPorSilencio(antesDeReabrir?.last_customer_message_at, ahora),
  );
  // LA FECHA NO SE BORRA MIENTRAS SIGA VIGENTE (21-nov): de una venta ganada,
  // la llegada o la visita pendiente es justo lo que el cliente viene a
  // preguntar. De un cierre perdido o un reinicio, la visita ya no corre (y
  // dejarla armaría el recordatorio de visita a quien no compró). Ver
  // domain/vigenciaDeLaFecha.ts.
  const conservarFechas = fueGanada && fechaVigente({
    pickupDate: antesDeReabrir?.pickup_date,
    visitDate: antesDeReabrir?.visit_date,
  }, ahora);
  await sql`
    insert into sales_history (
      conversation_id, cycle, outcome, reason, tire_size, vehicle,
      selected_product_code, selected_quantity, quote_id, quote_number,
      sale_number, total, closed_at, store, pickup_date, visit_date
    )
    select
      c.id, c.current_cycle,
      case when c.stage = 'ganado' then 'ganado' else 'perdido' end,
      c.closed_reason, c.tire_size, c.vehicle,
      c.selected_product_code, c.selected_quantity,
      q.id, q.quote_number, q.sale_number, q.total, coalesce(c.closed_at, now()),
      c.nearest_store, c.pickup_date, c.visit_date
    from conversations c
    left join lateral (
      select id, quote_number, sale_number, total from quotes
      where conversation_id = c.id and cycle = c.current_cycle
      order by created_at desc limit 1
    ) q on true
    where c.id = ${conversationId} and c.status = 'closed'
    on conflict (conversation_id, cycle) do nothing
  `;
  const [row] = await sql<Conversation[]>`
    update conversations
    set current_cycle = current_cycle + 1,
        stage = 'nuevo', status = 'open', assigned_to = 'bot',
        bot_paused_until = null, bot_paused_reason = null,
        -- Conv 11274, 27-ago-2026: cuatro minutos después del cierre, borrar
        -- medida, carro y local hizo que el bot interrogara de nuevo a quien
        -- todavía estaba en la misma compra. Solo estos datos describen al
        -- cliente; todo lo firmado o prometido en el ciclo sí caduca abajo.
        tire_size = case when ${conservarFicha} then tire_size else null end,
        vehicle = case when ${conservarFicha} then vehicle else null end,
        vehicle_year = case when ${conservarFicha} then vehicle_year else null end,
        selected_product_code = null, selected_quantity = null,
        location_label = case when ${conservarFicha} then location_label else null end,
        nearest_store = case when ${conservarFicha} then nearest_store else null end,
        pickup_date = case when ${conservarFechas} then pickup_date else null end,
        visit_date = case when ${conservarFechas} then visit_date else null end,
        visit_time_label = case when ${conservarFechas} then visit_time_label else null end,
        offer_expires_at = null,
        savings_amount = null, customer_commitment = null,
        customer_commitment_cycle = null, follow_up_reason = null,
        follow_up_reason_cycle = null,
        closed_reason = null, closed_at = null, updated_at = now()
    where id = ${conversationId} and status = 'closed'
    returning id, phone, name, stage, bot_paused_until, status, current_cycle
  `;
  // `and status = 'closed'` hace la reapertura IDEMPOTENTE (16-ago). El insert
  // en sales_history ya filtraba por cerrada, pero este update no: dos llamadas
  // seguidas (dos mensajes que entran a la vez sobre un chat recién cerrado)
  // saltaban un ciclo y vaciaban la ficha por segunda vez SIN archivarla — el
  // ciclo intermedio quedaba sin fila en sales_history y sus datos se perdían.
  // Ahora la segunda llamada no toca nada y devuelve la conversación tal cual.
  if (!row) {
    const [actual] = await sql<Conversation[]>`
      select id, phone, name, stage, bot_paused_until, status, current_cycle
      from conversations where id = ${conversationId}
    `;
    if (!actual) throw new Error(`Conversación ${conversationId} no existe`);
    return actual;
  }
  await sql`
    insert into funnel_events (conversation_id, cycle, type, data)
    values (${conversationId}, ${row.current_cycle}, 'reapertura', ${sql.json({ actor, reason })})
  `;
  await sql`
    insert into stage_transitions (conversation_id, cycle, from_stage, to_stage, actor, reason)
    values (${conversationId}, ${row.current_cycle}, null, 'nuevo', ${actor}, ${reason})
  `;
  return row;
}

/**
 * ¿Ya procesamos este mensaje de Meta?
 *
 * El deduplicado de verdad lo hace `appendMessage` con su `on conflict do
 * nothing`, pero eso ocurre al FINAL: para una foto o un audio, la reentrega
 * ya había pagado la descarga del media y la llamada a la visión antes de
 * enterarse de que el mensaje estaba repetido — factura doble por el mismo
 * mensaje. Con esto se pregunta ANTES de gastar nada.
 *
 * Es una comprobación optimista, no un candado: dos reentregas simultáneas
 * pueden pasar las dos. El `on conflict` de `appendMessage` sigue siendo la
 * garantía; esto solo evita el gasto en el caso normal.
 */
export async function yaProcesado(waMessageId: string): Promise<boolean> {
  if (!waMessageId) return false;
  const [fila] = await sql<{ existe: boolean }[]>`
    select true as existe from messages where wa_message_id = ${waMessageId} limit 1
  `;
  return Boolean(fila?.existe);
}

/**
 * Guarda un mensaje. Devuelve false si el wa_message_id ya existía
 * (webhook duplicado de Meta → el llamador debe abortar el procesamiento).
 */
export async function appendMessage(
  conversationId: number,
  role: "user" | "assistant" | "system",
  content: string,
  waMessageId?: string,
  options: {
    type?: "text" | "pdf" | "image" | "location" | "note";
    authorKind?: "customer" | "bot" | "owner" | "system";
    status?: "queued" | "sent" | "delivered" | "read" | "failed";
    metadata?: Record<string, unknown>;
    occurredAt?: Date;
    /**
     * Entrante que NO cuenta como «el cliente escribió» (una reacción, un aviso
     * de sistema): suma al contador de no leídos, pero no mueve
     * `last_customer_message_at`, que es el reloj de la ventana de 24 h y de
     * los seguimientos. Ver `domain/entranteMudo.ts`.
     */
    sinActividad?: boolean;
  } = {},
): Promise<boolean> {
  const occurredAt = options.occurredAt ?? new Date();
  const authorKind = options.authorKind ?? (role === "user" ? "customer" : role === "assistant" ? "bot" : "system");
  // TODO SALIENTE DEL BOT LLEVA LA CLAVE `oferta` (domain/ofertaVigente.ts): una
  // fila del bot sin ella se lee como anterior al deploy y manda al respaldo.
  // Se pone acá, una vez, para que un escritor nuevo que se olvide no rompa el
  // lector (revisión ronda 2, 20-oct: el descuento desde el panel no la traía).
  // Las piezas (`piece`) y los que ya la traen quedan como vienen.
  const metadata = role === "assistant" && authorKind === "bot"
    && !("piece" in (options.metadata ?? {})) && !("oferta" in (options.metadata ?? {}))
    ? { ...(options.metadata ?? {}), oferta: null }
    : (options.metadata ?? {});
  const rows = await sql`
    insert into messages (
      conversation_id, role, content, wa_message_id, direction, type,
      author_kind, status, metadata, sent_at, cycle, created_at
    )
    values (
      ${conversationId},
      ${role},
      ${content},
      ${waMessageId ?? null},
      ${role === "user" ? "inbound" : "outbound"},
      ${options.type ?? "text"},
      ${authorKind},
      ${options.status ?? (role === "user" ? "delivered" : null)},
      ${sql.json(metadata as never)},
      ${role === "user" ? null : occurredAt},
      (select current_cycle from conversations where id = ${conversationId}),
      ${occurredAt}
    )
    on conflict (wa_message_id) do nothing
    returning id
  `;
  if (rows.length > 0) {
    if (role === "user" && options.sinActividad) {
      await sql`
        update conversations set unread_count = unread_count + 1, updated_at = now()
        where id = ${conversationId}
      `;
    } else if (role === "user") {
      await sql`
        update conversations
        set unread_count = unread_count + 1,
            last_customer_message_at = greatest(
              coalesce(last_customer_message_at, '-infinity'::timestamptz),
              ${occurredAt}
            ),
            updated_at = now()
        where id = ${conversationId}
      `;
    } else if (role === "assistant") {
      await sql`
        update conversations
        set last_assistant_message_at = greatest(
              coalesce(last_assistant_message_at, '-infinity'::timestamptz),
              ${occurredAt}
            ),
            updated_at = now()
        where id = ${conversationId}
      `;
    }
  }
  return rows.length > 0;
}

/** Historial reciente en el formato que espera el agente (solo texto). */
/**
 * Reinicia una conversación a mano (`/restart`), para poder probar el bot sin
 * esperar a que se cierre sola. Ver `domain/reinicio.ts`.
 *
 * Cierra y reabre con el MISMO camino de siempre: así el ciclo que se va queda
 * archivado en `sales_history` igual que cualquier otro, y la reapertura vacía
 * la ficha con el update que ya está probado. Inventar aquí un `update` propio
 * sería tener dos formas distintas de empezar de cero, y una de las dos se
 * quedaría atrás.
 */
export async function reiniciarConversacion(conversationId: number): Promise<Conversation | null> {
  await sql`
    update conversations
    set status = 'closed', closed_reason = ${MOTIVO_DEL_RESTART},
        closed_at = now(), assigned_to = 'bot', bot_paused_until = null,
        -- Empezar de cero es también olvidar la baja y la molestia: el
        -- /restart es para probar, y probar «cállese» dejaba el número mudo
        -- para siempre porque la política seguía viendo el opt-out (7-sep-2026).
        opted_out_at = null, negative_sentiment_at = null, customer_opt_in = true,
        updated_at = now()
    where id = ${conversationId}
  `;
  return reopenConversation(conversationId, "customer", MOTIVO_DEL_RESTART);
}

/**
 * Reinicia el chat si nadie escribió en más de 15 horas (`memoriaDelChatVencida`).
 *
 * Se llama al RECIBIR un mensaje del cliente, antes de guardarlo: `appendMessage`
 * pisa `last_customer_message_at`, así que después ya no se puede saber cuánto
 * silencio hubo. Es deliberadamente perezoso —ningún timer cierra chats solos—
 * para que los seguimientos automáticos sigan saliendo sobre el ciclo vigente;
 * cada mensaje del bot (seguimiento incluido) refresca el reloj.
 *
 * El cierre va condicionado EN el update (silencio comprobado contra la base,
 * no contra memoria) para que dos mensajes que entren a la vez no dupliquen el
 * reinicio: solo el que de verdad cierra la fila reabre el ciclo, con el mismo
 * camino probado del `/restart`.
 */
export async function reiniciarSiLaMemoriaVencio(
  conversation: Conversation,
  ahora: Date = new Date(),
): Promise<Conversation> {
  if (conversation.status !== "open") return conversation;
  // LA PAUSA SE LEE COMO TEXTO Y SE DEVUELVE COMO TEXTO (familia 4, 20-oct).
  // Leída como Date, la pausa 'infinity' que dejaron los traspasos de antes del
  // 28-sep llega como Invalid Date, y al escribirla de vuelta abajo postgres.js
  // tira RangeError DESPUÉS de haber abierto el ciclo y ANTES de guardar el
  // mensaje. whatsapp-api-js se traga el error y responde 500, Meta reentrega,
  // y la segunda entrega abría OTRO ciclo encima (98 de 242 reinicios en 40
  // días, chats 4231, 20892, 20523, 12539, 4928). Y una pausa infinita ya no
  // es un estado válido: se conserva como «sin pausa», que es como la lee JS.
  const [marcas] = await sql<
    {
      last_customer_message_at: Date | null;
      last_assistant_message_at: Date | null;
      assigned_to: string;
      pausa: string | null;
      motivo: string | null;
      mensajes_del_ciclo: boolean;
      pickup_date: Date | null;
      visit_date: Date | null;
    }[]
  >`
    select last_customer_message_at, last_assistant_message_at, assigned_to, pickup_date, visit_date,
      case when isfinite(bot_paused_until) then bot_paused_until::text end as pausa,
      bot_paused_reason as motivo,
      exists (
        select 1 from messages m where m.conversation_id = c.id and m.cycle = c.current_cycle
      ) as mensajes_del_ciclo
    from conversations c where id = ${conversation.id}
  `;
  const duenio = marcas
    ? { assigned_to: marcas.assigned_to, pausa: marcas.pausa, motivo: marcas.motivo }
    : null;
  // UN CICLO VACÍO NO TIENE NADA QUE OLVIDAR. La reapertura no toca los
  // `last_*`, así que un ciclo recién abierto sigue «en silencio desde agosto»
  // hasta que entra su primer mensaje; sin esto, cualquier segundo intento
  // sobre el mismo regreso (una reentrega de Meta) lo volvía a rotar.
  if (marcas && !marcas.mensajes_del_ciclo) return conversation;
  // CON FECHA DE LLEGADA O VISITA, LA MEMORIA NO VENCE (regla 2, 21-nov): el
  // cliente que quedó en venir el jueves y escribe el viernes sigue en la misma
  // compra, aunque hayan pasado tres días callados. Hasta el día siguiente a
  // esa fecha el ciclo no se rota por silencio. Ver domain/vigenciaDeLaFecha.ts.
  if (marcas && fechaVigente({ pickupDate: marcas.pickup_date, visitDate: marcas.visit_date }, ahora)) {
    return conversation;
  }
  if (
    !marcas
    || !memoriaDelChatVencida(
      marcas.last_customer_message_at,
      marcas.last_assistant_message_at,
      ahora,
    )
  ) {
    return conversation;
  }
  // SI LA ÚLTIMA PALABRA LA DIJO UNA PERSONA, NO HAY NADA QUE OLVIDAR (conv
  // 15426, 22-sep): el dueño atendió una F-150 aro 20 hasta «mañana nos
  // volvemos a contactar»; el «Buenas tardes» del día siguiente abrió un ciclo
  // con la ficha vacía y el bot saludó como a un desconocido y pidió la medida.
  // Ver `domain/turnoDelHumano.ts`.
  const [ultimoSaliente] = await sql<{ author_kind: string | null }[]>`
    select author_kind from messages
    where conversation_id = ${conversation.id} and direction = 'outbound' and type <> 'note'
    order by created_at desc, id desc limit 1
  `;
  if (!puedeOlvidarPorSilencio(ultimoSaliente?.author_kind)) return conversation;
  const razon = "Reinicio por inactividad (>15 h)";
  const [cerrada] = await sql<{ id: number }[]>`
    update conversations
    set status = 'closed', closed_reason = ${razon}, closed_at = now(),
        assigned_to = 'bot', bot_paused_until = null, updated_at = now()
    where id = ${conversation.id} and status = 'open'
      -- Si el ciclo ya rotó (otro mensaje simultáneo llegó primero), no hay
      -- nada que reiniciar: sin esta condición, el segundo cierre volvía a
      -- pasar el filtro de silencio —la reapertura no toca los last_*— y el
      -- chat saltaba DOS ciclos por un solo regreso.
      and current_cycle = ${conversation.current_cycle}
      and greatest(
        coalesce(last_customer_message_at, '-infinity'::timestamptz),
        coalesce(last_assistant_message_at, '-infinity'::timestamptz)
      ) < ${ahora} - interval '15 hours'
    returning id
  `;
  if (!cerrada) return conversation;
  console.log(`🕒 Memoria vencida en la conv ${conversation.id}: se abre ciclo nuevo`);
  const reabierta = await reopenConversation(conversation.id, "system", razon);
  // Olvidar el contexto NO es quitarle el chat a quien lo está atendiendo.
  // `reopenConversation` devuelve la conversación al bot —correcto cuando la
  // reapertura nace de una venta cerrada—, pero aquí nace del reloj: medido en
  // producción el 31-ago, 1085 chats con asesor llevaban más de 15 h en
  // silencio, y sin esto el primer mensaje de cada uno se los habría arrebatado
  // al asesor sin que nadie lo pidiera. La pausa y el dueño se conservan tal
  // como estaban; lo único que caduca es la memoria.
  if (duenio && (duenio.assigned_to !== "bot" || duenio.pausa)) {
    const [conDuenio] = await sql<Conversation[]>`
      update conversations
      set assigned_to = ${duenio.assigned_to},
          bot_paused_until = ${duenio.pausa}::timestamptz,
          bot_paused_reason = ${duenio.motivo},
          updated_at = now()
      where id = ${conversation.id}
      returning id, phone, name, stage, bot_paused_until, status, current_cycle
    `;
    return conDuenio ?? reabierta;
  }
  return reabierta;
}

/**
 * `hastaDelCliente`: los mensajes del cliente posteriores a ese instante NO
 * entran. El mensaje se guarda en el webhook, antes de la cola: uno que llega
 * mientras el turno anterior sigue en vuelo ya está en la base, ese turno lo
 * leía y lo contestaba, y después su propio turno lo contestaba OTRA VEZ con
 * otra búsqueda (conv 20535, 14-sep: «toyota raize» y, ya en vuelo,
 * «205 / 65 / R16» → dos láminas con productos distintos en el mismo minuto).
 * Cada turno ve hasta SU último mensaje; el que llegó después tiene su turno.
 */
export async function getHistory(
  conversationId: number,
  limit = 30,
  hastaDelCliente: Date | null = null,
): Promise<{ role: "user" | "assistant"; content: string }[]> {
  const rows = await sql<{ role: "user" | "assistant"; content: string }[]>`
    select role, content from (
      select role, content, created_at
      from messages
      where conversation_id = ${conversationId}
        and cycle = (select current_cycle from conversations where id = ${conversationId})
        and role in ('user', 'assistant') ${soloLoDelTurno()}
        and (${hastaDelCliente}::timestamptz is null or role <> 'user' or created_at <= ${hastaDelCliente}::timestamptz)
      order by created_at desc
      limit ${limit}
    ) recent
    order by created_at asc
  `;
  return rows;
}

/**
 * El mensaje anterior del cliente dentro del ciclo vigente. El mensaje actual
 * ya fue persistido cuando empieza el pipeline, por eso OFFSET 1 devuelve el
 * anterior y permite reconocer un "Ok" que solo acusa una despedida.
 */
export async function previousInboundText(conversationId: number): Promise<string | null> {
  const [row] = await sql<{ content: string | null }[]>`
    select content from messages
    where conversation_id=${conversationId}
      and cycle=(select current_cycle from conversations where id=${conversationId})
      and direction='inbound' ${soloLoDelTurno()}
    order by created_at desc, id desc
    offset 1 limit 1
  `;
  return row?.content ?? null;
}

export async function setStage(
  conversationId: number,
  stage: Stage,
  options: { actor?: "customer" | "bot" | "owner" | "system"; reason?: string } = {},
): Promise<void> {
  if (!isStage(stage)) throw new Error(`Etapa inválida: ${stage}`);
  const [current] = await sql<{ stage: Stage; current_cycle: number }[]>`
    select stage, current_cycle from conversations where id = ${conversationId}
  `;
  if (!current || current.stage === stage) return;
  await sql`
    update conversations
    set stage = ${stage},
        status = ${stage === "ganado" || stage === "perdido" ? "closed" : "open"},
        closed_reason = ${stage === "perdido" ? options.reason ?? "perdido" : null},
        closed_at = ${stage === "ganado" || stage === "perdido" ? new Date() : null},
        -- Cerrada la venta, el pin "para después" ya cumplió: si revive en otro
        -- ciclo no debe arrastrar la prioridad vieja.
        review_later_at = case when ${stage === "ganado" || stage === "perdido"} then null else review_later_at end,
        updated_at = now()
    where id = ${conversationId}
  `;
  await sql`
    insert into funnel_events (conversation_id, cycle, type, data)
    values (
      ${conversationId},
      ${current.current_cycle},
      'etapa',
      ${sql.json({
        from: current.stage,
        stage,
        actor: options.actor ?? "system",
        reason: options.reason ?? null,
      })}
    )
  `;
  await sql`
    insert into stage_transitions (conversation_id, cycle, from_stage, to_stage, actor, reason)
    values (
      ${conversationId},
      ${current.current_cycle},
      ${current.stage},
      ${stage},
      ${options.actor ?? "system"},
      ${options.reason ?? null}
    )
  `;
  if (stage === "ganado" || stage === "perdido") {
    await sql`
      insert into sales_history (
        conversation_id, cycle, outcome, reason, tire_size, vehicle,
        selected_product_code, selected_quantity, quote_id, quote_number,
        sale_number, total, closed_at, store, pickup_date, visit_date
      )
      select
        c.id, c.current_cycle, ${stage}, ${options.reason ?? null}, c.tire_size, c.vehicle,
        c.selected_product_code, c.selected_quantity, q.id, q.quote_number,
        q.sale_number, q.total, now(), c.nearest_store, c.pickup_date, c.visit_date
      from conversations c
      left join lateral (
        select id, quote_number, sale_number, total from quotes
        where conversation_id = c.id and cycle = c.current_cycle
        order by created_at desc limit 1
      ) q on true
      where c.id = ${conversationId}
      on conflict (conversation_id, cycle) do update set
        outcome = excluded.outcome, reason = excluded.reason,
        tire_size = excluded.tire_size, vehicle = excluded.vehicle,
        selected_product_code = excluded.selected_product_code,
        selected_quantity = excluded.selected_quantity,
        quote_id = excluded.quote_id, quote_number = excluded.quote_number,
        sale_number = excluded.sale_number, total = excluded.total,
        closed_at = excluded.closed_at, store = excluded.store,
        pickup_date = excluded.pickup_date, visit_date = excluded.visit_date
    `;
  }
  // DESHACER UN CIERRE EN LA MISMA VISITA (21-nov: Eric Acosta, marcado
  // «Vendido» por error probando Para cerrar). Volver de ganado/perdido a una
  // etapa abierta sin cambiar de ciclo es decir «ese cierre no pasó»: su fila
  // de `sales_history` se va, o la venta seguiría contándose en el panel y en
  // el reporte del día. La transición queda registrada arriba.
  const estabaCerrada = current.stage === "ganado" || current.stage === "perdido";
  if (estabaCerrada && stage !== "ganado" && stage !== "perdido") {
    await sql`
      delete from sales_history
      where conversation_id = ${conversationId} and cycle = ${current.current_cycle}
    `;
    // Y su registro de venta (factura y monto del cierre «ganado», o el de
    // /venta) queda anulado: si no, el ticket reabierto seguiría diciendo
    // «venta registrada». La fila queda, como todo registro anulado.
    await sql`
      update ventas_registradas set anulada_at = now()
      where conversation_id = ${conversationId} and cycle = ${current.current_cycle} and anulada_at is null
    `;
  }
  await cancelPendingFollowUps(
    conversationId,
    stage === "ganado" || stage === "perdido" ? `conversation_closed_${stage}` : "stage_changed",
    current.current_cycle,
  );
  if (stage !== "ganado" && stage !== "perdido") {
    await scheduleConversationFollowUps(conversationId);
  }
}

/**
 * «Deshacer venta» del panel (Manuel, 21-nov): un solo botón para el «Vendido»
 * que se marcó por error. Vuelve a la etapa en la que estaba antes del cierre,
 * en la MISMA visita: conserva el día, la cotización y la ficha, y `setStage`
 * borra la venta de las métricas y anula su registro. «Reabrir» no sirve para
 * esto: empieza una visita nueva y deja la venta contada (Eric Acosta).
 *
 * Solo deshace un ganado del ciclo vigente. Devuelve la etapa a la que volvió,
 * o null si no había nada que deshacer.
 */
export async function deshacerVenta(conversationId: number): Promise<Stage | null> {
  const [c] = await sql<{ stage: Stage; status: string; current_cycle: number }[]>`
    select stage, status, current_cycle from conversations where id = ${conversationId}
  `;
  if (!c || c.stage !== "ganado") return null;
  const [t] = await sql<{ from_stage: Stage | null }[]>`
    select from_stage from stage_transitions
    where conversation_id = ${conversationId} and cycle = ${c.current_cycle} and to_stage = 'ganado'
    order by created_at desc, id desc limit 1
  `;
  // Sin transición (ganados muy viejos) o si venía de otro cierre: la recta final.
  const antes = t?.from_stage && t.from_stage !== "ganado" && t.from_stage !== "perdido" && isStage(t.from_stage)
    ? t.from_stage
    : "seguimiento_venta";
  await setStage(conversationId, antes, { actor: "owner", reason: "Venta deshecha desde el panel" });
  return antes;
}

/**
 * Lo último que le dijimos al cliente, lo haya escrito el bot o un asesor.
 * Sirve para leer su respuesta en contexto: "el sábado" solo significa una
 * visita si lo anterior fue una pregunta por el día.
 */
/**
 * Lo último que le dijimos al cliente — el TURNO entero, no el último bloque.
 *
 * Un turno del bot sale partido en varios mensajes («---» del agente, el mapa,
 * el cupón), y de eso depende leer bien su respuesta: `preguntamosElDia` y
 * `preguntamosElLocal` miran lo que preguntamos antes. Con un solo bloque, el
 * cupón —que se anexa al final y no pregunta nada— tapaba la pregunta.
 *
 * Probado en el simulador (26-ago): el bot confirmó «jueves 27 de agosto de 4 a
 * 5 pm», detrás salió el bloque del cupón, y el «mejor el 3 de septiembre» del
 * cliente dejó de leerse como respuesta sobre el día. La visita se quedó en el
 * jueves y el asesor lo habría esperado una semana antes.
 *
 * Se toman los últimos 3 salientes seguidos: un turno no manda más.
 *
 * Solo del CICLO vigente (31-ago): tras un reinicio —manual o por inactividad—
 * lo que dijimos en el ciclo anterior es de otra conversación. Sin este filtro,
 * el candado del primer contacto nunca veía «conversación sin salientes» y un
 * «hola» de un cliente que volvía recibía herramientas en vez del saludo; y
 * `preguntamosElDia`/`preguntamosElLocal` leían preguntas de hace días como si
 * las acabáramos de hacer.
 */
/**
 * El último mensaje que le salió al cliente en un ciclo ANTERIOR al actual (null
 * si nunca hubo otro ciclo con salientes). Lo usa `domain/clienteQueVuelve.ts`.
 */
export async function ultimoSalienteDeOtroCiclo(
  conversationId: number,
): Promise<{ content: string | null; created_at: Date } | null> {
  const [fila] = await sql<{ content: string | null; created_at: Date }[]>`
    select content, created_at from messages
    where conversation_id = ${conversationId} and direction = 'outbound' and type <> 'note'
      and cycle < (select current_cycle from conversations where id = ${conversationId})
    order by created_at desc, id desc limit 1
  `;
  return fila ?? null;
}

export async function lastOutboundText(conversationId: number): Promise<string | null> {
  const filas = await sql<{ content: string }[]>`
    select content from messages
    where conversation_id = ${conversationId} and direction = 'outbound' and type <> 'note'
      and cycle = (select current_cycle from conversations where id = ${conversationId})
    order by created_at desc limit 3
  `;
  if (!filas.length) return null;
  return filas.map((f) => f.content).reverse().join("\n");
}

/**
 * EL MENSAJE AL QUE EL CLIENTE LE HIZO REPLY, tal cual salió.
 *
 * WhatsApp manda `context.id` con el id del mensaje citado; esto lo convierte en
 * el texto que ese mensaje tenía. Es la única forma de saber SIN ADIVINAR qué
 * pregunta está contestando un «2» pelado — `lastOutboundText` junta los tres
 * últimos salientes y no distingue cuál de ellos preguntó qué.
 *
 * Solo salientes del ciclo vigente: citar algo de otro ciclo (o el mensaje de
 * otro cliente reenviado) no es contestar una pregunta nuestra de ahora.
 */
export async function outboundTextByWaMessageId(
  conversationId: number,
  waMessageId: string | null | undefined,
): Promise<string | null> {
  if (!waMessageId) return null;
  const [fila] = await sql<{ content: string }[]>`
    select content from messages
    where conversation_id = ${conversationId} and wa_message_id = ${waMessageId}
      and direction = 'outbound' and type <> 'note'
      and cycle = (select current_cycle from conversations where id = ${conversationId})
    limit 1
  `;
  return fila?.content ?? null;
}

/**
 * OLVIDAR LA MEDIDA DE TRABAJO dentro del mismo ciclo.
 *
 * `updateConversationFacts` solo sabe FIJAR la medida (`coalesce`), y la
 * reapertura de ciclo solo la borra cuando la conversación se cierra —por
 * `/restart` o por la caducidad del chat frío—. Faltaba el caso del medio: el
 * cliente sigue en la misma conversación y CAMBIA de llanta. Producción, 31-ago
 * 14:02: venía trabajando una 33X12.5R20, pidió «rin 15», y la medida vieja
 * siguió entrando al prompt como «medida confirmada» y al filtro de medidas
 * permitidas — hasta que una 33X12.5R20 salió rotulada «MEDIDA EXACTA» para
 * alguien que había pedido aro 15.
 *
 * Se lleva por delante el producto elegido: era de la medida que se va, así que
 * dejarlo es la misma trampa con otro nombre. La cantidad se conserva —cuántas
 * llantas quiere no depende de la medida—.
 */
export async function olvidarMedidaDeTrabajo(conversationId: number): Promise<void> {
  await sql`
    update conversations
    set tire_size = null, selected_product_code = null, updated_at = now()
    where id = ${conversationId}
  `;
}

export async function updateConversationFacts(
  conversationId: number,
  facts: {
    tireSize?: string;
    vehicle?: string;
    vehicleYear?: number;
    selectedProductCode?: string;
    selectedQuantity?: number;
    locationLabel?: string;
    nearestStore?: string;
    pickupDate?: Date;
    visitDate?: Date;
    visitTimeLabel?: string;
    offerExpiresAt?: Date;
    savingsAmount?: number;
    customerCommitment?: string;
    followUpReason?: string;
  },
): Promise<void> {
  // La ficha solo guarda medidas que se pueden volver a leer, y canonizadas:
  // «0R15» (conv 23250 y 22421) llegó hasta los seguimientos del cliente. Una
  // etiqueta que no es medida no pisa la que ya había. Ver `medidaGuardable`.
  const tireSize = facts.tireSize === undefined ? null : medidaGuardable(facts.tireSize);
  if (facts.tireSize !== undefined && !tireSize) {
    console.warn(`📏 Conv ${conversationId}: medida «${facts.tireSize}» descartada, no es una medida legible.`);
  }
  // Repetir o mover una visita que ya tenía no es darla: solo cuenta la primera.
  const [yaVenia] = facts.visitDate && politica.neumo === true
    ? await sql`select 1 from conversations where id = ${conversationId} and visit_date > now() - interval '12 hours'` : [];
  await sql`
    update conversations set
      tire_size = coalesce(${tireSize}, tire_size),
      vehicle = coalesce(${facts.vehicle ?? null}, vehicle),
      vehicle_year = coalesce(${facts.vehicleYear ?? null}, vehicle_year),
      selected_product_code = coalesce(${facts.selectedProductCode ?? null}, selected_product_code),
      selected_quantity = coalesce(${cantidadValidaDeLaFicha(facts.selectedQuantity)}, selected_quantity),
      location_label = coalesce(${facts.locationLabel ?? null}, location_label),
      nearest_store = coalesce(${facts.nearestStore ?? null}, nearest_store),
      pickup_date = coalesce(${facts.pickupDate ?? null}, pickup_date),
      visit_date = coalesce(${facts.visitDate ?? null}, visit_date),
      visit_time_label = coalesce(${facts.visitTimeLabel ?? null}, visit_time_label),
      offer_expires_at = coalesce(${facts.offerExpiresAt ?? null}, offer_expires_at),
      savings_amount = coalesce(${facts.savingsAmount ?? null}, savings_amount),
      customer_commitment = coalesce(${facts.customerCommitment ?? null}, customer_commitment),
      follow_up_reason = coalesce(${facts.followUpReason ?? null}, follow_up_reason),
      customer_commitment_cycle = case when ${facts.customerCommitment ?? null}::text is not null
        then current_cycle else customer_commitment_cycle end,
      follow_up_reason_cycle = case when ${facts.followUpReason ?? null}::text is not null
        then current_cycle else follow_up_reason_cycle end,
      updated_at = now()
    where id = ${conversationId}
  `;
  // `visit_date` dice para cuándo, no CUÁNDO lo dijo: sin este hecho no se puede
  // saber si un cambio del bot trajo más visitas (docs/neumo/README.md).
  if (facts.visitDate && politica.neumo === true && !yaVenia) {
    await logFunnelEvent(conversationId, "visita_dada").catch((error) =>
      console.warn(`⚠️ No se anotó la visita de la conv ${conversationId}:`, error instanceof Error ? error.message : error));
  }
}

/**
 * Registra el compromiso de visita juntando lo que el cliente dijo en TURNOS
 * DISTINTOS.
 *
 * Casi nadie da el día y la hora en el mismo mensaje. Cesar, 24-ago: a las
 * 11:57 escribió «de 4 a 5 … ese día paso» y a las 11:58 «X eso el juebes». El
 * bot lo juntó solo al contestar («jueves de 4 a 5 pm») pero el registro no:
 * guardaba el jueves con la hora de relleno (10:00) y la franja de la frase
 * anterior quedaba huérfana. El asesor lo habría esperado seis horas antes.
 *
 * Devuelve lo que quedó efectivamente registrado, para que el aviso al asesor y
 * el cupón hablen de lo mismo que la base.
 */
export async function registrarCompromisoDeVisita(
  conversationId: number,
  input: { texto: string; visitDate?: Date | null; visitTimeLabel?: string | null },
): Promise<{ visitDate: Date | null; visitTimeLabel: string | null }> {
  const [fila] = await sql<{ visit_time_label: string | null }[]>`
    select visit_time_label from conversations where id = ${conversationId}
  `;
  const franja = input.visitTimeLabel ?? fila?.visit_time_label ?? null;
  let fecha = input.visitDate ?? null;
  // La hora que ya sabíamos manda sobre el relleno del día recién dicho.
  if (fecha && franja && !input.visitTimeLabel) {
    const hora = franjaHoraria(franja)?.hora;
    if (hora != null) fecha = aLaHoraDeGuayaquil(fecha, hora);
  }
  await updateConversationFacts(conversationId, {
    customerCommitment: input.texto,
    ...(fecha ? { visitDate: fecha } : {}),
    ...(input.visitTimeLabel ? { visitTimeLabel: input.visitTimeLabel } : {}),
  });
  return { visitDate: fecha, visitTimeLabel: franja };
}

/** Guayaquil es UTC-5 sin horario de verano: mover la hora es aritmética directa. */
function aLaHoraDeGuayaquil(fecha: Date, hora: number): Date {
  const local = new Date(fecha.getTime() - 5 * 3_600_000);
  return new Date(Date.UTC(
    local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate(), hora + 5, 0, 0,
  ));
}

/** Prefijo de `location_label` cuando el local lo eligió el cliente (no una recomendación). */
export const LOCAL_ELEGIDO = "Local elegido explícitamente";

/** Una elección explícita del cliente reemplaza cualquier recomendación previa. */
export async function setExplicitStore(conversationId: number, store: string): Promise<void> {
  await sql`
    update conversations
    set nearest_store=${store},
        location_label=${`${LOCAL_ELEGIDO} por el cliente: ${store}`},
        updated_at=now()
    where id=${conversationId}
  `;
}

/** Handoff: silencia el bot en este chat (ej. cuando el dueño responde a mano). */
export async function pauseBot(
  conversationId: number,
  hours = config.pipeline.botPauseHours,
  motivo: MotivoDePausa = "panel",
) {
  await sql`
    update conversations
    set bot_paused_until = now() + make_interval(hours => ${hours}),
        bot_paused_reason = ${motivo}
    where id = ${conversationId}
  `;
}

export async function isBotPaused(conversation: Conversation): Promise<boolean> {
  if (!conversation.bot_paused_until) return false;
  return new Date(conversation.bot_paused_until) > new Date();
}

export async function logQuote(
  conversationId: number,
  items: unknown,
  subtotal: number,
  tax: number,
  total: number,
  quoteNumber?: string,
  saleNumber?: string,
  discount?: {
    id: number; baseTotalCents: number; discountAmountCents: number;
    reason: string; condition: string;
  },
): Promise<number> {
  const [quote] = await sql<{ id: number }[]>`
    insert into quotes (conversation_id, cycle, items, subtotal, tax, total, quote_number, sale_number,
      original_total, discount_amount, discount_reason, discount_condition, discount_offer_id)
    values (
      ${conversationId},
      (select current_cycle from conversations where id = ${conversationId}),
      ${sql.json(items as never)}, ${subtotal}, ${tax}, ${total},
      ${quoteNumber ?? null}, ${saleNumber ?? null}, ${discount ? discount.baseTotalCents / 100 : null},
      ${discount ? discount.discountAmountCents / 100 : null}, ${discount?.reason ?? null},
      ${discount?.condition ?? null}, ${discount?.id ?? null}
    )
    returning id
  `;
  await sql`
    insert into funnel_events (conversation_id, cycle, type, data)
    values (
      ${conversationId},
      (select current_cycle from conversations where id = ${conversationId}),
      'cotizacion', ${sql.json({ total, quoteNumber, saleNumber })}
    )
  `;
  return Number(quote.id);
}

export async function logFunnelEvent(
  conversationId: number,
  type: string,
  data?: Record<string, unknown>,
): Promise<void> {
  await sql`
    insert into funnel_events (conversation_id, cycle, type, data)
    values (
      ${conversationId},
      (select current_cycle from conversations where id = ${conversationId}),
      ${type}, ${data ? sql.json(data as never) : null}
    )
  `;
}

export async function markConversationRead(conversationId: number): Promise<void> {
  await sql`
    update conversations set unread_count = 0, updated_at = now()
    where id = ${conversationId}
  `;
}

export async function addConversationNote(
  conversationId: number,
  content: string,
  author = "owner",
): Promise<void> {
  await sql`
    insert into conversation_notes (conversation_id, content, author)
    values (${conversationId}, ${content}, ${author})
  `;
}

/**
 * Marca / desmarca "para después": la dejó el asesor en el modo revisión sin
 * cerrarla. Es un pin de prioridad, no una etapa — no toca el pipeline.
 */
export async function setReviewLater(
  conversationId: number,
  enabled: boolean,
): Promise<void> {
  await sql`
    update conversations
    set review_later_at = ${enabled ? new Date() : null},
        updated_at = now()
    where id = ${conversationId}
  `;
}

export async function setConversationAssignee(
  conversationId: number,
  assignedTo: "bot" | "human",
  /**
   * Por qué pasa a humano (familia 4, 20-oct): `persona_escribio` si una
   * persona acaba de contestar (eco, envío del panel), `panel` si alguien lo
   * tomó sin escribir. Decide si un mensaje nuevo del cliente lo contesta el
   * bot o espera a la persona. Ver `domain/turnoDelHumano.ts`.
   */
  motivo: MotivoDePausa = "panel",
): Promise<void> {
  await sql`
    update conversations
    set assigned_to = ${assignedTo},
        bot_paused_until = ${assignedTo === "human" ? new Date(Date.now() + config.pipeline.botPauseHours * 60 * 60 * 1000) : null},
        bot_paused_reason = ${assignedTo === "human" ? motivo : null},
        updated_at = now()
    where id = ${conversationId}
  `;
  if (assignedTo === "human") {
    await cancelPendingFollowUps(conversationId, "human_took_control");
    // Una persona tomó o contestó el chat: la alerta «el cliente escribió y
    // nadie le contesta» deja de ser cierta. Ver `services/turnoDelHumano.ts`.
    await sql`
      update bot_alerts set status = 'resolved', resolved_at = now()
      where conversation_id = ${conversationId} and type = ${TIPO_CLIENTE_SIN_RESPUESTA}
        and status in ('open', 'snoozed')
    `;
  }
  await scheduleConversationFollowUps(conversationId);
}

/**
 * Devuelve el chat al bot cuando la pausa del handoff ya venció.
 *
 * `setConversationAssignee('human')` hace dos cosas: marca `assigned_to='human'`
 * (pegajoso) y pone una pausa de BOT_PAUSE_HOURS (temporal). Al vencer la pausa
 * quedaba lo peor de los dos mundos: el bot volvía a redactar respuestas —
 * gastando un turno entero del modelo por cada mensaje— y la política las
 * bloqueaba por `human_control` al momento de enviarlas. El cliente no recibía
 * nada y el chat parecía atendido.
 *
 * Decisión del 8-ago: al vencer el plazo el chat vuelve al bot solo. Un chat
 * olvidado que se queda mudo cuesta más que un bot que retoma de más, y el
 * asesor siempre puede volver a tomarlo desde el panel.
 *
 * Devuelve true solo si de verdad lo devolvió (para poder registrarlo).
 */
export async function devolverAlBotSiVencioLaPausa(conversationId: number): Promise<boolean> {
  const filas = await sql`
    update conversations
    set assigned_to = 'bot', bot_paused_until = null, bot_paused_reason = null, updated_at = now()
    where id = ${conversationId} and assigned_to = 'human'
      -- Una pausa 'infinity' es un residuo de antes del 28-sep: en JS se lee
      -- como «sin pausa» (Invalid Date) y acá tiene que leerse igual, o el
      -- bot redacta y la política lo bloquea por human_control.
      and (bot_paused_until is null or bot_paused_until <= now() or not isfinite(bot_paused_until))
    returning id
  `;
  return filas.length > 0;
}

export async function recordMessageStatus(
  providerId: string,
  status: string,
  payload: Record<string, unknown> = {},
  occurredAt = new Date(),
): Promise<number | null> {
  const normalized =
    status === "sent" ||
    status === "delivered" ||
    status === "read" ||
    status === "failed"
      ? status
      : "unknown";
  const [message] = await sql<{ id: number; conversation_id: number }[]>`
    update messages
    set status = case
          when ${normalized} = 'failed' then 'failed'
          when (case ${normalized} when 'sent' then 1 when 'delivered' then 2 when 'read' then 3 else 0 end)
             >= (case status when 'sent' then 1 when 'delivered' then 2 when 'read' then 3 else 0 end)
          then ${normalized} else status end,
        sent_at = case when ${normalized} = 'sent' then coalesce(sent_at, ${occurredAt}) else sent_at end,
        delivered_at = case when ${normalized} = 'delivered' then coalesce(delivered_at, ${occurredAt}) else delivered_at end,
        read_at = case when ${normalized} = 'read' then coalesce(read_at, ${occurredAt}) else read_at end,
        failed_at = case when ${normalized} = 'failed' then coalesce(failed_at, ${occurredAt}) else failed_at end,
        metadata = metadata || ${sql.json(payload as never)}
    where wa_message_id = ${providerId}
    returning id, conversation_id
  `;
  await sql`
    insert into message_status_events (message_id, provider_id, status, payload, created_at)
    values (
      ${message?.id ?? null},
      ${providerId},
      ${normalized},
      ${sql.json(payload as never)},
      ${occurredAt}
    )
  `;
  await sql`
    update follow_up_attempts
    set status = case
          when ${normalized} = 'failed' then 'failed'
          when (case ${normalized} when 'sent' then 1 when 'delivered' then 2 when 'read' then 3 else 0 end)
             >= (case status when 'sent' then 1 when 'delivered' then 2 when 'read' then 3 else 0 end)
          then ${normalized} else status end,
        sent_at = case when ${normalized} = 'sent' then coalesce(sent_at, ${occurredAt}) else sent_at end,
        delivered_at = case when ${normalized} = 'delivered' then coalesce(delivered_at, ${occurredAt}) else delivered_at end,
        read_at = case when ${normalized} = 'read' then coalesce(read_at, ${occurredAt}) else read_at end,
        failed_at = case when ${normalized} = 'failed' then coalesce(failed_at, ${occurredAt}) else failed_at end
    where provider_message_id = ${providerId}
  `;
  // La cuenta sin método de pago (131042) se anota venga de donde venga el
  // rechazo (aviso, plantilla de la mañana, recordatorio): es de la cuenta, no
  // del número, y frena las plantillas a todos los asesores (frenoDeAvisos.ts).
  if (normalized === "failed" && (payload.error as { code?: number } | null | undefined)?.code === 131042) {
    const { anotarFaltaDePago } = await import("./frenoDeAvisos.js");
    await anotarFaltaDePago(occurredAt);
  }
  await reconciliarAvisoAsesor(providerId, normalized, payload, occurredAt);
  return message ? Number(message.conversation_id) : null;
}

/**
 * Cierra el círculo del aviso al asesor: hasta ahora terminaba en el wamid.
 *
 * `notifyAdvisor` marca 'sent' apenas la Graph API acepta el mensaje, y aceptar
 * no es entregar: un número mal tecleado devuelve wamid igual y el fallo llega
 * después, por este webhook. El 8-ago eso dejó a Joaquín con 62 avisos que la
 * tabla daba por enviados y que Meta había rechazado uno por uno con el 131026.
 *
 * Un aviso que no llega es peor que uno que no se intentó: el que lo mandó cree
 * que hay alguien atendiendo. Por eso el fallo no solo corrige el estado —
 * levanta una alerta con el número al que no se pudo entregar, que es el dato
 * con el que alguien lo arregla en el panel.
 */
async function reconciliarAvisoAsesor(
  providerId: string,
  normalized: string,
  payload: Record<string, unknown>,
  occurredAt: Date,
): Promise<void> {
  if (normalized === "delivered" || normalized === "read") {
    await sql`
      update advisor_notifications
      set delivered_at = coalesce(delivered_at, ${occurredAt}), updated_at = now()
      where provider_message_id = ${providerId}
    `;
    return;
  }
  if (normalized !== "failed") return;

  const error = payload.error as { code?: number; title?: string } | null | undefined;
  const detalle = [error?.code ? `Meta ${error.code}` : "", error?.title ?? ""]
    .filter(Boolean)
    .join(": ") || "Meta rechazó la entrega";

  // Los dos fallos que se ven en la práctica piden cosas distintas, y decir
  // "no se entregó" a secas deja al que lo lee sin saber cuál de las dos es.
  const remedio =
    error?.code === 131047
      ? "Pásate más de 24 h sin que el asesor escriba al bot y WhatsApp cierra el canal. Pídele que mande cualquier mensaje al número del bot para reabrirlo."
      : error?.code === 131026
        ? "El número no tiene WhatsApp. Revísalo en Ajustes › Quién recibe los avisos: un dígito de más en el código de país acepta el envío y nunca entrega."
        : error?.code === 131042
        ? "La cuenta de WhatsApp no tiene método de pago en Meta. Hay que agregarlo en el Administrador de WhatsApp › Configuración de pago; mientras tanto, los avisos llegan por la app."
        : "Revisar el número en Ajustes › Quién recibe los avisos y el estado del canal.";

  const [aviso] = await sql<{
    id: number;
    conversation_id: number;
    cycle: number;
    recipient_name: string;
    recipient_phone: string;
    event_type: string;
    message: string;
    error_previo: string | null;
  }[]>`
    with previo as (
      select id, error from advisor_notifications
      where provider_message_id = ${providerId} and status <> 'failed'
    )
    update advisor_notifications a
    set status = 'failed', error = ${detalle}, updated_at = now()
    from previo
    where a.id = previo.id
    returning a.id, a.conversation_id, a.cycle, a.recipient_name, a.recipient_phone,
      a.event_type, a.message, previo.error as error_previo
  `;
  if (!aviso) return;

  // Ventana cerrada (20-nov): el aviso se reenvía UNA vez como plantilla, que
  // sí llega. Solo si la plantilla tampoco sale queda la alerta de abajo. Se
  // importa aquí adentro porque wa/client.ts ya importa este módulo.
  if (error?.code === 131047) {
    const { MARCA_PLANTILLA, reenviarAvisoConPlantilla } = await import("./avisoPorPlantilla.js");
    const yaFuePlantilla = aviso.error_previo?.includes(MARCA_PLANTILLA) ?? false;
    // Si Meta ya le frenó una plantilla a este número hace poco (131049), otra
    // más es otro rechazo seguro: no se manda (ver frenoDeAvisos.ts).
    const { plantillaFrenada } = await import("./frenoDeAvisos.js");
    const frenada = !yaFuePlantilla && (await plantillaFrenada(aviso.recipient_phone));
    if (!yaFuePlantilla && !frenada && (await reenviarAvisoConPlantilla({ ...aviso, detalle }))) {
      console.warn(`↪️ Aviso a ${aviso.recipient_name} reenviado como plantilla (ventana cerrada).`);
      return;
    }
  }

  // La clave lleva el teléfono y NO el evento: lo que hay que arreglar es el
  // número, una sola vez, no una alerta por cada aviso que rebote.
  await sql`
    insert into bot_alerts (
      conversation_id, cycle, type, priority, summary, exact_reason,
      suggested_action, dedupe_key
    ) values (
      ${aviso.conversation_id}, ${aviso.cycle}, 'advisor_notification_undelivered', 'high',
      ${`${aviso.recipient_name} no está recibiendo los avisos del bot`},
      ${`${detalle}. Número configurado: +${aviso.recipient_phone}. Último aviso perdido: ${aviso.event_type}.`},
      ${remedio},
      ${`asesor_no_entregable:${aviso.recipient_phone}`}
    ) on conflict do nothing
  `;
  emitLiveEvent("alert", aviso.conversation_id);
  console.error(
    `⚠️ Aviso al asesor no entregado a ${aviso.recipient_name} (+${aviso.recipient_phone}): ${detalle}`,
  );
}

/**
 * El bot intentó cotizar una medida que el cliente no pidió, y el candado lo
 * frenó (ver domain/medidaPedida.ts, chat 5499 del 13-ago).
 *
 * Se registra aunque el cliente nunca lo vea: el intento bloqueado es la señal
 * de que el modelo sigue derivando de medida, y es lo que hay que mirar en la
 * revisión del día. Sin esto, un candado que funciona se vuelve invisible y
 * nadie se entera de que el prompt sigue enfermo.
 *
 * La clave de deduplicación lleva las dos medidas: reintentar la misma
 * confusión no multiplica alertas, pero derivar a OTRA medida sí es un hecho
 * nuevo que merece su fila.
 */
export async function registrarMedidaQueNoCoincide(
  conversation: { id: number; current_cycle: number },
  detalle: { pedida: string; cotizada: string; producto: string },
): Promise<void> {
  await sql`
    insert into bot_alerts (
      conversation_id, cycle, type, priority, summary, exact_reason,
      suggested_action, dedupe_key
    ) values (
      ${conversation.id}, ${conversation.current_cycle}, 'medida_no_coincide', 'high',
      ${`El bot intentó cotizar ${detalle.cotizada} y el cliente pidió ${detalle.pedida}`},
      ${`Se bloqueó la cotización de ${detalle.producto} (${detalle.cotizada}) porque el cliente pidió ${detalle.pedida}. Firmar otra medida es firmar otro precio.`},
      ${"Revisa el chat: si en la medida del cliente no hay stock, el asesor debe ofrecerle la equivalente diciéndoselo con claridad."},
      ${`medida_no_coincide:${conversation.id}:${conversation.current_cycle}:${detalle.pedida}>${detalle.cotizada}`}
    ) on conflict do nothing
  `;
  emitLiveEvent("alert", conversation.id);
  console.warn(
    `🔒 Cotización bloqueada en conv ${conversation.id}: pidió ${detalle.pedida}, se iba a firmar ${detalle.cotizada}`,
  );
}

export async function logQuoteArtifact(input: {
  conversationId: number;
  quoteId?: number;
  kind: "options" | "comparison" | "quote";
  products: unknown;
  filename?: string;
  providerId?: string;
}): Promise<void> {
  await sql`
    insert into quote_artifacts (
      conversation_id, cycle, quote_id, kind, products, filename, provider_id
    )
    values (
      ${input.conversationId},
      (select current_cycle from conversations where id = ${input.conversationId}),
      ${input.quoteId ?? null},
      ${input.kind},
      ${sql.json(input.products as never)},
      ${input.filename ?? null},
      ${input.providerId ?? null}
    )
  `;
  await logFunnelEvent(input.conversationId, `artefacto_${input.kind}`, {
    filename: input.filename ?? null,
    providerId: input.providerId ?? null,
  });
}

export async function logAiRun(input: {
  conversationId: number;
  stage: Stage;
  promptVersionId?: number;
  model: string;
  latencyMs: number;
  inputTokens: number;
  outputTokens: number;
  cachedInputTokens?: number;
  /** Tokens escritos al caché (solo Claude los cobra aparte). Van DENTRO de `inputTokens`. */
  cacheWriteTokens?: number;
  /** De `cacheWriteTokens`, lo escrito con TTL de 1 hora (se cobra 2× la entrada en vez de 1,25×). */
  cacheWrite1hTokens?: number;
  reasoningTokens?: number;
  iterations?: number;
  route?: string;
  callType?: string;
  tools: string[];
  error?: string;
}): Promise<void> {
  await sql`
    insert into ai_runs (
      conversation_id, stage, prompt_version_id, model, latency_ms,
      input_tokens, output_tokens, cached_input_tokens, cache_write_tokens, cache_write_1h_tokens, reasoning_tokens,
      iterations, route, call_type, tools, error
    )
    values (
      ${input.conversationId},
      ${input.stage},
      ${input.promptVersionId ?? null},
      ${input.model},
      ${input.latencyMs},
      ${input.inputTokens},
      ${input.outputTokens},
      ${input.cachedInputTokens ?? 0},
      ${input.cacheWriteTokens ?? 0},
      ${input.cacheWrite1hTokens ?? 0},
      ${input.reasoningTokens ?? 0},
      ${input.iterations ?? 1},
      ${input.route ?? null},
      ${input.callType ?? "chat"},
      ${sql.json(input.tools as never)},
      ${input.error ?? null}
    )
  `;
}
