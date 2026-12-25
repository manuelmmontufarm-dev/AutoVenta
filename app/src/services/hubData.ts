import { config } from "../config.js";
import { medioParaLaLista } from "./mediosDelChat.js";
import { sql } from "../db/client.js";
import { atiendeUnaPersona as atiendeUnaPersonaDominio, type FilaDeTurno } from "../domain/turnoDelHumano.js";
import { resolverPeriodo } from "./periodoMensual.js";
import { diasSinRespuesta, necesitaAsesor } from "../domain/reactivacion.js";
import type { Stage } from "../domain/pipeline.js";

interface QuoteRow {
  id: number;
  items: unknown;
  subtotal: string | number;
  tax: string | number;
  total: string | number;
  original_total: string | number | null;
  discount_amount: string | number | null;
  discount_reason: string | null;
  discount_condition: string | null;
}

interface TicketRow {
  id: number;
  phone: string;
  name: string | null;
  stage: Stage;
  status: "open" | "closed";
  assigned_to: "bot" | "human";
  bot_paused_until: Date | null;
  bot_paused_reason: string | null;
  /** Solo si `assigned_to='human'`: lo que `quienContesta` necesita del hilo. */
  autor_ultimo_saliente: string | null;
  ultimo_saliente_humano_en: Date | null;
  unread_count: number;
  tire_size: string | null;
  vehicle: string | null;
  closed_reason: string | null;
  closed_at: Date | null;
  created_at: Date;
  updated_at: Date;
  last_message: string | null;
  last_at: Date | null;
  quote: QuoteRow | null;
  notes: string[] | null;
  won_count: number;
  customer_opt_in: boolean;
  opted_out_at: Date | null;
  customer_commitment: string | null;
  pickup_date: Date | null;
  visit_date: Date | null;
  offer_expires_at: Date | null;
  nearest_store: string | null;
  review_later_at: Date | null;
  summary: string | null;
  customer_need: string | null;
  options_discussed: unknown;
  selected_option: string | null;
  follow_up_reason: string | null;
  next_follow_up: { id: number; dueAt: string; status: string; preview: string; templateKey: string | null; windowClosesAt: string | null } | null;
  follow_up_plan: unknown[] | null;
  follow_up_history: unknown[] | null;
  last_customer_message_at: Date | null;
  active_discount: Record<string, unknown> | null;
  pending_discount: Record<string, unknown> | null;
  venta_registrada: { id: number; vendedor: string; registradaEn: string; factura: string | null; monto: number | null; origen: string } | null;
  compra_por_confirmar: { dijoEn: string; texto: string | null } | null;
  facturas: Array<{ ventaId: number; factura: string; monto: number | null; vendedor: string; registradaEn: string; origen: string }> | null;
  /** Checklist v3 (R-08, R-07, R-10): lo que escribió una persona en el ciclo y si el cliente pidió asesor. */
  intentos: number;
  ultimo_asesor_ciclo: Date | null;
  ultimo_saliente_ciclo: Date | null;
  pidio_asesor_en: Date | null;
}

/**
 * Los tickets del hub. El listado corta en 500 por peso de la respuesta, y esa
 * es exactamente la razón por la que existe el filtro por id: el panel "Llegaron
 * al final" y los enlaces del feed pueden apuntar a una conversación más vieja
 * que las 500 últimas, y al abrirla el detalle decía "Ticket no encontrado" —
 * la conversación existía, solo no venía en el lote.
 *
 * Con `mes` devuelve los chats que se MOVIERON en ese mes: los que nacieron ahí
 * y los que recibieron o mandaron un mensaje. No sirve filtrar por fecha de
 * creación sola — una conversación de agosto que se sigue trabajando en
 * septiembre es trabajo de septiembre, y por creación desaparecería del mes en
 * el que de verdad está pasando algo. Es la misma ventana que usan las métricas
 * (`resolverPeriodo`), así que el tablero y los números hablan del mismo mes.
 */
/**
 * Varias pestañas del panel piden la lista completa a la vez (cada 15 s cada
 * una): la misma consulta se corre UNA vez y todas reciben el mismo resultado.
 * Vale 3 s: menos que el sondeo, así que ninguna acción del asesor (cerrar,
 * contestar) se ve vieja más de lo que ya tardaba en refrescar.
 */
const LISTA_CACHE_MS = 3_000;
let listaEnVuelo: { at: number; promesa: Promise<HubTicket[]> } | null = null;

export async function listHubTickets(options: { id?: number; mes?: string | null } = {}): Promise<HubTicket[]> {
  const esLaListaCompleta = !options.id && !options.mes;
  if (esLaListaCompleta) {
    if (listaEnVuelo && Date.now() - listaEnVuelo.at < LISTA_CACHE_MS) return listaEnVuelo.promesa;
    const promesa = consultarHubTickets(options);
    listaEnVuelo = { at: Date.now(), promesa };
    promesa.catch(() => { listaEnVuelo = null; });
    return promesa;
  }
  return consultarHubTickets(options);
}

export type HubTicket = Awaited<ReturnType<typeof consultarHubTickets>>[number];

async function consultarHubTickets(options: { id?: number; mes?: string | null } = {}) {
  const periodo = options.mes ? await resolverPeriodo(options.mes) : null;
  const ventana =
    periodo && !periodo.todos
      ? sql`(
          (c.created_at >= ${periodo.desde} and c.created_at < ${periodo.hasta})
          or exists (
            select 1 from messages actividad
            where actividad.conversation_id = c.id
              and actividad.created_at >= ${periodo.desde}
              and actividad.created_at < ${periodo.hasta}
          )
        )`
      : null;
  const filtro = options.id
    ? sql`where c.id = ${options.id}`
    : ventana
      ? sql`where ${ventana}`
      : sql``;
  const rows = await sql<TicketRow[]>`
    select
      c.id, c.phone, c.name, c.stage, c.status, c.assigned_to, c.unread_count,
      c.tire_size, c.vehicle, c.closed_reason, c.closed_at, c.created_at, c.updated_at,
      c.customer_opt_in, c.opted_out_at,
      case when c.customer_commitment_cycle=c.current_cycle then c.customer_commitment end as customer_commitment,
      c.pickup_date,
      c.visit_date, c.offer_expires_at, c.nearest_store, c.review_later_at, c.last_customer_message_at,
      m.content as last_message, m.created_at as last_at,
      c.bot_paused_until, c.bot_paused_reason,
      turno.autor_ultimo_saliente, turno.ultimo_saliente_humano_en,
      case when q.id is null then null else jsonb_build_object(
        'id', q.id, 'items', q.items, 'subtotal', q.subtotal, 'tax', q.tax, 'total', q.total,
        'original_total', q.original_total, 'discount_amount', q.discount_amount,
        'discount_reason', q.discount_reason, 'discount_condition', q.discount_condition
      ) end as quote,
      s.summary, s.customer_need, s.options_discussed, s.selected_option,
      coalesce(s.follow_up_reason,
        case when c.follow_up_reason_cycle=c.current_cycle then c.follow_up_reason end
      ) as follow_up_reason,
      case when j.id is null then null else jsonb_build_object(
        'id', j.id, 'dueAt', j.due_at, 'status', j.status,
        'preview', coalesce(j.payload->>'preview', ''),
        'templateKey', j.payload->>'templateKey', 'windowClosesAt', j.window_closes_at
      ) end as next_follow_up,
      coalesce(p.plan, '[]'::jsonb) as follow_up_plan,
      coalesce(h.history, '[]'::jsonb) as follow_up_history,
      d.offer as active_discount, pending_discount.rule as pending_discount,
      vr.venta as venta_registrada,
      fv.facturas,
      v3.intentos, v3.ultimo_asesor_ciclo, v3.ultimo_saliente_ciclo, pide.pidio_asesor_en,
      case when c.compra_por_confirmar_cycle = c.current_cycle and c.stage not in ('ganado', 'perdido')
        then jsonb_build_object('dijoEn', c.compra_por_confirmar_at, 'texto', c.compra_por_confirmar_texto)
      end as compra_por_confirmar,
      coalesce(n.notes, '[]'::jsonb) as notes,
      (
        select count(*)::int from sales_history history
        where history.conversation_id = c.id and history.outcome = 'ganado'
          and history.cycle < c.current_cycle
      ) as won_count
    from (
      -- PRIMERO LAS 500 CANDIDATAS, DESPUÉS LAS DIEZ SUBCONSULTAS (26-oct).
      -- Antes el «limit 500» iba al final: Postgres armaba cotización,
      -- seguimientos, intentos, notas, descuentos y ventas de TODAS las
      -- conversaciones de la base y recién entonces se quedaba con 500.
      -- En producción eran 44–50 s por pedido, y el panel lo pide cada 15 s
      -- desde cada pestaña abierta. El orden es el mismo de siempre: la
      -- fecha del último mensaje (sin notas), y si no hay, updated_at.
      select c.*
      from conversations c
      ${filtro}
      order by coalesce(
        (select max(created_at) from messages where conversation_id = c.id and type <> 'note'),
        c.updated_at
      ) desc
      limit 500
    ) c
    left join lateral (
      select content, created_at
      from messages
      where conversation_id = c.id and type <> 'note'
      order by created_at desc
      limit 1
    ) m on true
    -- Quién contesta si el cliente escribe ahora: solo hace falta mirarlo en
    -- los chats marcados 'human' (los demás los contesta el bot sí o sí).
    left join lateral (
      select
        (select author_kind from messages
          where conversation_id = c.id and direction = 'outbound' and type <> 'note'
          order by created_at desc, id desc limit 1) as autor_ultimo_saliente,
        (select max(created_at) from messages
          where conversation_id = c.id and direction = 'outbound' and type <> 'note'
            and author_kind in ('owner', 'advisor')) as ultimo_saliente_humano_en
    ) turno on c.assigned_to = 'human'
    left join lateral (
      select id, items, subtotal, tax, total, original_total, discount_amount,
        discount_reason, discount_condition
      from quotes
      where conversation_id = c.id and cycle = c.current_cycle
      order by created_at desc
      limit 1
    ) q on true
    left join conversation_summaries s on s.conversation_id = c.id and s.cycle = c.current_cycle
    left join lateral (
      select id, due_at, status, payload, window_closes_at from follow_up_jobs
      where conversation_id = c.id and cycle = c.current_cycle
        and status in ('scheduled', 'processing', 'blocked')
      order by due_at limit 1
    ) j on true
    left join lateral (
      select jsonb_agg(jsonb_build_object(
        'id', jobs.id, 'type', jobs.type, 'channel', jobs.channel,
        'dueAt', jobs.due_at, 'status', jobs.status,
        'preview', coalesce(jobs.payload->>'preview',''),
        'templateKey', jobs.payload->>'templateKey',
        'windowClosesAt', jobs.window_closes_at,
        'reason', jobs.payload->>'reason'
      ) order by jobs.due_at) as plan
      from follow_up_jobs jobs where jobs.conversation_id=c.id and jobs.cycle=c.current_cycle
        and jobs.status in ('scheduled','processing','blocked')
    ) p on true
    left join lateral (
      select jsonb_agg(jsonb_build_object(
        'id', a.id, 'type', jobs.type, 'status', a.status,
        'createdAt', a.created_at, 'sentAt', a.sent_at,
        'deliveredAt', a.delivered_at, 'readAt', a.read_at,
        'error', a.error
      ) order by a.created_at desc) as history
      from follow_up_attempts a join follow_up_jobs jobs on jobs.id = a.job_id
      where a.conversation_id = c.id and a.cycle = c.current_cycle
    ) h on true
    left join lateral (
      select jsonb_agg(content order by created_at) as notes
      from conversation_notes
      where conversation_id = c.id
    ) n on true
    left join lateral (
      select jsonb_build_object(
        'id', o.id, 'amount', o.discount_amount_cents::numeric / 100,
        'finalTotal', o.final_total_cents::numeric / 100, 'reason', o.reason,
        'condition', o.condition_text, 'status', o.status, 'expiresAt', o.expires_at
      ) as offer
      from discount_offers o where o.conversation_id=c.id and o.cycle=c.current_cycle
        and o.status in ('approved','offered','accepted')
        and (o.expires_at is null or o.expires_at > now())
      order by o.created_at desc limit 1
    ) d on true
    left join lateral (
      select jsonb_build_object('id', r.id, 'kind', r.kind,
        'value', r.value_cents, 'condition', r.condition_text) as rule
      from pending_discount_rules r where r.conversation_id=c.id and r.cycle=c.current_cycle
        and r.status='pending' order by r.created_at desc limit 1
    ) pending_discount on true
    -- La venta registrada en /venta para el ticket (ciclo vigente). La misma
    -- regla que ventaDelTicket: la completa, si no la que tiene factura, si no la primera.
    left join lateral (
      select jsonb_build_object('id', v.id, 'vendedor', v.vendedor,
        'registradaEn', v.created_at, 'factura', v.factura, 'monto', v.monto::float8, 'origen', v.origen) as venta
      from ventas_registradas v
      where v.conversation_id = c.id and v.cycle = c.current_cycle and v.anulada_at is null
      order by (v.factura is not null and v.monto is not null) desc, (v.factura is not null) desc, v.created_at asc limit 1
    ) vr on true
    -- Todas las facturas del ticket (el cliente puede comprar dos veces en la
    -- misma visita). La misma factura una sola vez aunque la escriban dos.
    left join lateral (
      select jsonb_agg(jsonb_build_object('ventaId', u.id, 'factura', u.factura, 'monto', u.monto::float8,
        'vendedor', u.vendedor, 'registradaEn', u.created_at, 'origen', u.origen) order by u.created_at) as facturas
      from (
        select distinct on (lower(regexp_replace(v.factura, '\\s+', '', 'g'))) v.id, v.factura, v.monto, v.vendedor, v.created_at, v.origen
        from ventas_registradas v
        where v.conversation_id = c.id and v.cycle = c.current_cycle and v.anulada_at is null and v.factura is not null
        order by lower(regexp_replace(v.factura, '\\s+', '', 'g')), v.created_at
      ) u
    ) fv on true
    -- Checklist v3: «N intentos» = salientes del ciclo que escribió una persona
    -- (ni el bot ni las notas), y el pedido de asesor que sigue sin resolver.
    left join lateral (
      select
        (count(*) filter (where msg.author_kind is distinct from 'bot'))::int as intentos,
        max(msg.created_at) filter (where msg.author_kind is distinct from 'bot') as ultimo_asesor_ciclo,
        max(msg.created_at) as ultimo_saliente_ciclo
      from messages msg
      where msg.conversation_id = c.id and msg.cycle = c.current_cycle
        and msg.direction = 'outbound' and msg.type <> 'note'
    ) v3 on true
    left join lateral (
      select max(al.created_at) as pidio_asesor_en from bot_alerts al
      where al.conversation_id = c.id and al.cycle = c.current_cycle
        and al.type = 'human_requested' and al.status in ('open', 'snoozed')
    ) pide on true
    order by coalesce(m.created_at, c.updated_at) desc
  `;

  const ahora = new Date();
  return rows.map((row) => ({
    id: Number(row.id),
    telefono: row.phone,
    nombre: row.name,
    estado: row.status === "closed" ? "cerrado" : "abierto",
    etapa: row.stage,
    cierre:
      row.stage === "ganado"
        ? "ganado"
        : row.stage === "perdido"
          ? row.closed_reason === "sin_respuesta"
            ? "sin_respuesta"
            : "perdido"
          : undefined,
    cerradoEn: row.closed_at?.toISOString(),
    atiende: atiendeUnaPersona(row) ? "humano" : "bot",
    medida: row.tire_size ?? undefined,
    vehiculo: row.vehicle ?? undefined,
    cotizacion: row.quote ? publicQuote(row.quote) : undefined,
    esRecurrente: row.won_count > 0,
    comprasAnteriores: Number(row.won_count),
    sinLeer: Number(row.unread_count),
    notas: row.notes ?? [],
    creadoEn: row.created_at.toISOString(),
    ultimaActividad: (row.last_at ?? row.updated_at).toISOString(),
    ultimoMensaje: row.last_message ?? "Conversación iniciada",
    resumen: row.summary ?? undefined,
    queBusca: row.customer_need ?? undefined,
    opcionesComparadas: Array.isArray(row.options_discussed) ? row.options_discussed : [],
    opcionElegida: row.selected_option ?? undefined,
    compromisoCliente: row.customer_commitment ?? undefined,
    pickupDate: row.pickup_date?.toISOString(),
    visitDate: row.visit_date?.toISOString(),
    offerExpiresAt: row.offer_expires_at?.toISOString(),
    localCercano: row.nearest_store ?? undefined,
    paraDespues: row.review_later_at?.toISOString(),
    followUpReason: commercialAttentionReason(row),
    customerOptIn: row.customer_opt_in,
    optedOutAt: row.opted_out_at?.toISOString(),
    proximoSeguimiento: row.next_follow_up,
    planSeguimientos: row.follow_up_plan ?? [],
    mensajeRecomendadoHumano: row.next_follow_up?.preview ?? undefined,
    descuentoActivo: row.active_discount ?? undefined,
    descuentoPendiente: row.pending_discount ?? undefined,
    historialSeguimientos: row.follow_up_history ?? [],
    // null = sin registrar. Un «ganado» sin esto lo marcó alguien a mano.
    ventaRegistrada: row.venta_registrada ?? null,
    // El cliente dijo «ya compré» y el asesor todavía no decidió.
    compraPorConfirmar: row.compra_por_confirmar ?? null,
    // Una o más facturas (dos compras = un ticket, dos facturas) y lo pagado en total.
    facturas: row.facturas ?? [],
    totalPagado: (row.facturas ?? []).reduce((suma, f) => suma + (f.monto ?? 0), 0),
    ventanaCierraEn: row.last_customer_message_at
      ? new Date(row.last_customer_message_at.getTime() + 24 * 60 * 60 * 1000).toISOString()
      : undefined,
    // Checklist v3: lo que pinta la tarjeta del tablero y sus filtros.
    intentos: Number(row.intentos ?? 0),
    diasSinRespuesta: diasSinRespuesta(
      { ultimoCliente: row.last_customer_message_at, ultimoSaliente: row.ultimo_saliente_ciclo }, ahora,
    ) ?? undefined,
    necesitaAsesor: necesitaAsesor({
      abierto: row.status === "open",
      pidioAsesorEn: row.pidio_asesor_en,
      atiendeUnaPersona: atiendeUnaPersona(row, ahora),
      ultimoCliente: row.last_customer_message_at,
      ultimoAsesor: row.ultimo_asesor_ciclo,
    }),
  }));
}

/** Un solo ticket, aunque no esté entre los 500 últimos. */
export async function getHubTicket(id: number) {
  return (await listHubTickets({ id }))[0] ?? null;
}

/** Ver `domain/turnoDelHumano.ts#atiendeUnaPersona`; aquí solo se le pasa el plazo configurado. */
export function atiendeUnaPersona(row: FilaDeTurno, ahora = new Date()): boolean {
  return atiendeUnaPersonaDominio(row, config.pipeline.humanTurnHours, ahora);
}

function commercialAttentionReason(row: TicketRow): string | undefined {
  if (row.customer_commitment) return `Compromiso pendiente: ${row.customer_commitment}`;
  if (row.stage === "seguimiento_venta") {
    return row.quote
      ? "Cotización en recta final: confirmar visita, reserva o decisión de compra."
      : "Venta en recta final: requiere coordinar el siguiente paso con el cliente.";
  }
  if (row.follow_up_reason) return row.follow_up_reason;
  if (row.assigned_to === "human" && /\b(?:asesor|humano|vendedor|hablar con alguien)\b/i.test(row.last_message ?? "")) {
    return "Cliente pidió atención de un asesor en este ciclo y todavía requiere respuesta.";
  }
  if (row.last_customer_message_at &&
      Date.now() >= row.last_customer_message_at.getTime() + 24 * 60 * 60 * 1000) {
    return "La ventana de 24 horas terminó sin respuesta; requiere revisión humana.";
  }
  return undefined;
}

export async function getHubMessages(conversationId: number) {
  const rows = await sql<
    {
      id: number;
      role: "user" | "assistant" | "system";
      author_kind: string | null;
      type: string;
      content: string;
      status: string | null;
      created_at: Date;
      metadata: Record<string, unknown> | null;
      media_kind: string | null;
      media_mime: string | null;
      media_filename: string | null;
    }[]
  >`
    select * from (
      select m.id, m.role, m.author_kind, m.type, m.content, m.status, m.created_at, m.metadata,
             mm.kind as media_kind, mm.mime as media_mime, mm.filename as media_filename
      from messages m
      -- El archivo del mensaje (foto, audio…), sin sus bytes: el chat lo pide aparte.
      left join message_media mm on mm.wa_message_id = m.wa_message_id
      where m.conversation_id = ${conversationId} and m.type <> 'note'
      order by m.created_at desc, m.id desc
      limit 300
    ) ultimos
    order by created_at asc, id asc
  `;
  // Los ÚLTIMOS trescientos, no los primeros (eran mil hasta el 26-oct: la
  // conversación de pruebas de Manuel pesaba 357 KB por pedido, y el chat
  // abierto se vuelve a pedir cada 4 s): con `order by created_at asc limit 1000`
  // una conversación larga (la de pruebas de Manuel pasó los mil el 27-sep)
  // devolvía siempre los mismos mensajes viejos y el hilo parecía congelado
  // aunque la ficha dijera «última respuesta hace 1 min».
  return rows.map((row) => ({
    id: Number(row.id),
    ticketId: conversationId,
    rol:
      row.role === "user"
        ? "cliente"
        : row.author_kind === "owner"
          ? "vendedor"
          : "bot",
    // "image" caía a "texto" y por eso el panel solo mostraba el resumen
    // ("Opciones enviadas: …") sin la pieza. Ahora se distingue para poder
    // dibujarla y verificar que salió bien.
    tipo:
      row.type === "pdf" ? "pdf"
      : row.type === "image" ? "imagen"
      : row.type === "location" ? "ubicacion"
      : "texto",
    contenido: row.content,
    estado: row.status ?? undefined,
    // La miniatura de una foto adjunta (decenas de kB en base64) NO viaja con la
    // lista: el chat la pide aparte por `/pieza.png`, y esta lista se refresca
    // cada pocos segundos.
    metadata: sinMiniatura(row.metadata),
    media: medioParaLaLista(row),
    hora: row.created_at.toISOString(),
  }));
}

export async function getHubFeed() {
  const rows = await sql<
    {
      id: number;
      type: string;
      data: Record<string, unknown> | null;
      created_at: Date;
      conversation_id: number;
      name: string | null;
      phone: string;
    }[]
  >`
    select f.id, f.type, f.data, f.created_at, f.conversation_id, c.name, c.phone
    from funnel_events f
    join conversations c on c.id = f.conversation_id
    -- Es un dato para medir (Neumo), no una novedad para el equipo.
    where f.type <> 'visita_dada'
    order by f.created_at desc
    limit 100
  `;
  return rows.map((row) => ({
    id: Number(row.id),
    icono: feedIcon(row.type),
    texto: feedText(row.type, row.name ?? row.phone, row.data),
    hora: row.created_at.toISOString(),
    ticketId: Number(row.conversation_id),
  }));
}

/**
 * Los números del dashboard para el mes que se está mirando.
 *
 * Todo lo que se acumula se lee desde el comienzo del mes: el panel arranca
 * limpio cada mes y "cotizaciones" o "llegaron al final" hablan del mes que se
 * está trabajando, no de un total desde que el bot existe — un número que solo
 * sube nunca dice si esta semana se está vendiendo mejor o peor.
 *
 * Lo que NO se reinicia es el estado de hoy: tickets abiertos, plata en juego y
 * la gente esperando la visita. Un ticket abierto del mes pasado sigue abierto
 * el día 1; ponerlo en cero escondería trabajo vivo. La base guarda todo el
 * histórico igual: esto es qué se mira, no qué se borra.
 */
export async function getHubMetrics(mes?: string | null) {
  const periodo = await resolverPeriodo(mes);
  const { desde, hasta } = periodo;

  const [summary] = await sql<
    {
      open_count: number;
      month_conversations: number;
      quoted_count: number;
      won_count: number;
      won_registered_count: number;
      invoiced_value: string | number;
      por_confirmar_count: number;
      pipeline_value: string | number;
      quoted_value: string | number;
      won_value: string | number;
      first_response_seconds: string | number | null;
    }[]
  >`
    select
      count(*) filter (where c.status = 'open')::int as open_count,
      -- Los chats que se MOVIERON en la ventana. Es lo que un mes cerrado puede
      -- contestar de verdad: "cuántas conversaciones hubo en agosto" tiene
      -- respuesta; "cuántas están abiertas ahora" es de hoy, no de agosto.
      (
        select count(*)::int from conversations mes_c
        where (mes_c.created_at >= ${desde} and mes_c.created_at < ${hasta})
          or exists (
            select 1 from messages mes_m
            where mes_m.conversation_id = mes_c.id
              and mes_m.created_at >= ${desde} and mes_m.created_at < ${hasta}
          )
      ) as month_conversations,
      (
        select count(*)::int from (
          select distinct conversation_id, cycle from quotes
          where created_at >= ${desde} and created_at < ${hasta}
        ) cotizados_del_mes
      ) as quoted_count,
      (
        select count(*)::int from sales_history
        where outcome = 'ganado' and closed_at >= ${desde} and closed_at < ${hasta}
      ) as won_count,
      -- Desglose (21-nov-2026) de esos mismos ganados: con al menos una
      -- factura con monto, y el resto —ganados viejos sin factura—. No cambia
      -- won_count: solo lo parte. (La «factura pendiente» se quitó el 21-nov.)
      (
        select count(*)::int from sales_history won_sh
        where won_sh.outcome = 'ganado' and won_sh.closed_at >= ${desde} and won_sh.closed_at < ${hasta}
          and exists (select 1 from ventas_registradas vr
            where vr.conversation_id = won_sh.conversation_id and vr.cycle = won_sh.cycle
              and vr.anulada_at is null and vr.factura is not null and vr.monto is not null)
      ) as won_registered_count,
      -- Lo facturado de esos ganados: la suma de sus facturas (un ticket con
      -- dos compras suma las dos y sigue contando como UNA venta).
      (
        select coalesce(sum(f.monto), 0) from (
          select distinct on (vr.conversation_id, vr.cycle, lower(regexp_replace(vr.factura, '\\s+', '', 'g'))) vr.monto
          from ventas_registradas vr
          join sales_history won_sh on won_sh.conversation_id = vr.conversation_id and won_sh.cycle = vr.cycle
          where won_sh.outcome = 'ganado' and won_sh.closed_at >= ${desde} and won_sh.closed_at < ${hasta}
            and vr.anulada_at is null and vr.factura is not null and vr.monto is not null
          order by vr.conversation_id, vr.cycle, lower(regexp_replace(vr.factura, '\\s+', '', 'g')), vr.created_at
        ) f
      ) as invoiced_value,
      -- Hoy: clientes que dijeron «ya compré» y esperan que el asesor decida.
      (
        select count(*)::int from conversations pc
        where pc.compra_por_confirmar_cycle = pc.current_cycle and pc.stage not in ('ganado', 'perdido')
      ) as por_confirmar_count,
      coalesce(sum(q.total) filter (where c.status = 'open'), 0) as pipeline_value,
      -- Lo cotizado DENTRO de la ventana: el equivalente cerrado de "en juego",
      -- que solo tiene sentido mirando el pipeline de hoy.
      (
        select coalesce(sum(total), 0) from quotes
        where created_at >= ${desde} and created_at < ${hasta}
      ) as quoted_value,
      (
        select coalesce(sum(total), 0) from sales_history
        where outcome = 'ganado' and closed_at >= ${desde} and closed_at < ${hasta}
      ) as won_value,
      (
        select percentile_cont(0.5) within group (
          order by extract(epoch from (first_out.created_at - first_in.created_at))
        )
        from conversations response_c
        join lateral (
          select created_at from messages
          where conversation_id = response_c.id and direction = 'inbound'
          order by created_at asc limit 1
        ) first_in on true
        join lateral (
          select created_at from messages
          where conversation_id = response_c.id and direction = 'outbound'
            and created_at >= first_in.created_at
          order by created_at asc limit 1
        ) first_out on true
        where first_in.created_at >= ${desde} and first_in.created_at < ${hasta}
      ) as first_response_seconds
    from conversations c
    left join lateral (
      select total from quotes
      where conversation_id = c.id and cycle = c.current_cycle
      order by created_at desc limit 1
    ) q on true
  `;

  // Un punto por día de la ventana que se está mirando: del 1 a hoy en el mes en
  // curso (el día 1 es una sola barra y vuelve a crecer), el mes entero si es
  // uno pasado, y desde la primera conversación si se pidió todo el histórico.
  // Los bordes se recortan contra lo que existe de verdad para no dibujar meses
  // de ceros antes de que el bot naciera ni días que todavía no pasaron. Los
  // días se cortan en Guayaquil — en UTC, todo lo que pasa después de las 19:00
  // aparecería con la fecha del día siguiente.
  const daily = await sql<{ day: string; count: number }[]>`
    with limites as (
      select
        greatest(
          ${desde}::timestamptz,
          coalesce((select min(created_at) from conversations), ${desde}::timestamptz)
        ) as inicio,
        least(${hasta}::timestamptz, now()) as fin
    )
    select to_char(day, 'YYYY-MM-DD') as day, count(c.id)::int as count
    from limites, generate_series(
      (limites.inicio at time zone 'America/Guayaquil')::date,
      (limites.fin at time zone 'America/Guayaquil')::date,
      interval '1 day'
    ) day
    left join conversations c
      on c.created_at >= (day at time zone 'America/Guayaquil')
     and c.created_at < ((day + interval '1 day') at time zone 'America/Guayaquil')
    group by day
    order by day
  `;

  // Embudo del mes: los ciclos que EMPEZARON este mes, con el escalón más alto
  // que llegaron a tocar (aunque lo hayan tocado el mes siguiente — la venta que
  // arrancó el 30 se le acredita al mes en que entró, no se parte en dos).
  const funnel = await sql<{ stage: Stage; count: number }[]>`
    with todos as (
      select id as conversation_id, current_cycle as cycle from conversations
      union
      select conversation_id, cycle from stage_transitions
      union
      select conversation_id, cycle from sales_history
    ), eventos as (
      select conversation_id, cycle, created_at from messages
      union all
      select conversation_id, cycle, created_at from stage_transitions
      union all
      select id, current_cycle, created_at from conversations
    ), inicio as (
      select conversation_id, cycle, min(created_at) as empezo_en
      from eventos group by conversation_id, cycle
    ), cycles as (
      select t.conversation_id, t.cycle
      from todos t
      join inicio i on i.conversation_id = t.conversation_id and i.cycle = t.cycle
      where i.empezo_en >= ${desde} and i.empezo_en < ${hasta}
    ), observed as (
      select id as conversation_id, current_cycle as cycle, stage from conversations
      union all
      select conversation_id, cycle, to_stage as stage from stage_transitions
    ), progress as (
      select
        cy.conversation_id,
        cy.cycle,
        coalesce(max(case o.stage
          when 'medida_confirmada' then 1
          when 'seleccionando' then 2
          when 'cotizacion_enviada' then 3
          when 'seguimiento_venta' then 4
          when 'ganado' then 5
          else 0
        end), 0) as max_rank,
        exists (
          select 1 from sales_history sh
          where sh.conversation_id = cy.conversation_id and sh.cycle = cy.cycle
            and sh.outcome = 'ganado'
        ) or exists (
          select 1 from conversations current_c
          where current_c.id = cy.conversation_id and current_c.current_cycle = cy.cycle
            and current_c.stage = 'ganado'
        ) as won
      from cycles cy
      left join observed o on o.conversation_id = cy.conversation_id and o.cycle = cy.cycle
      group by cy.conversation_id, cy.cycle
    ), stages(stage, rank) as (
      values
        ('nuevo'::text, 0),
        ('medida_confirmada'::text, 1),
        ('seleccionando'::text, 2),
        ('cotizacion_enviada'::text, 3),
        ('seguimiento_venta'::text, 4),
        ('ganado'::text, 5)
    )
    select stages.stage, count(*) filter (
      where (stages.stage = 'ganado' and progress.won)
         or (stages.stage <> 'ganado' and progress.max_rank >= stages.rank)
    )::int as count
    from stages cross join progress
    group by stages.stage, stages.rank
    order by stages.rank
  `;

  const deliveries = await sql<{ status: string; count: number }[]>`
    select coalesce(status, 'unknown') as status, count(*)::int as count
    from messages
    where direction = 'outbound'
      and created_at >= ${desde} and created_at < ${hasta}
    group by coalesce(status, 'unknown')
  `;

  // Piezas visuales (cotización · comparativa · opciones) enviadas este mes.
  // Cuando una imagen no sale, el cliente recibe el texto largo que el cliente
  // pidió evitar; sin este contador eso era indistinguible de un envío normal.
  // `piece` se escribe desde las tools; el `case` cubre las filas anteriores.
  const visualPieces = await sql<
    { piece: string; sent: number; failed: number; render_errors: number }[]
  >`
    select
      coalesce(
        metadata->>'piece',
        case
          when metadata ? 'quoteNumber' then 'quote'
          when metadata->>'filename' like 'Comparativa%' then 'comparison'
          when content like 'Opciones enviadas%' or content like 'Imagen de opciones%' then 'options'
          else 'other'
        end
      ) as piece,
      count(*) filter (where status in ('sent', 'delivered', 'read'))::int as sent,
      count(*) filter (where status = 'failed')::int as failed,
      count(*) filter (where metadata ? 'renderError')::int as render_errors
    from messages
    where direction = 'outbound'
      and author_kind = 'bot'
      and type in ('image', 'pdf')
      and created_at >= ${desde} and created_at < ${hasta}
    group by 1
    order by 1
  `;

  const replyHours = await sql<{ hour: number; replies: number }[]>`
    select extract(hour from inbound.created_at at time zone 'America/Guayaquil')::int as hour,
      count(*)::int as replies
    from messages inbound
    where inbound.direction='inbound'
      and inbound.created_at >= ${desde} and inbound.created_at < ${hasta}
      and exists (
        select 1 from messages outbound
        where outbound.conversation_id=inbound.conversation_id and outbound.cycle=inbound.cycle
          and outbound.direction='outbound' and outbound.created_at < inbound.created_at
      )
    group by 1 order by 1
  `;

  // Llegadas a la última columna. Es la métrica que sí se puede medir: quién
  // cierra la venta se decide en el local y nadie lo registra, así que "llegó a
  // Seguimiento hasta venta" es lo más cerca de una venta que el sistema ve de
  // verdad. Se cuenta por CICLO y desde el historial de etapas, no desde la
  // etapa actual: el ticket que llegó al final y después se cerró desaparece
  // del kanban, y contarlo solo por `conversations.stage` lo perdería.
  // Todo se cuenta dentro del mes: llegadas del mes y cotizaciones del mes. Lo
  // único que sigue siendo de hoy es `open_now` — la gente esperando la visita
  // ahora mismo, que el día 1 no desaparece porque el calendario cambió.
  const [reached] = await sql<{
    total: number; quoted: number; quoted_reached: number;
    open_now: number; won: number; won_registered: number; value: string | number;
  }[]>`
    with arrivals as (
      select conversation_id, cycle, min(created_at) as reached_at
      from stage_transitions
      where to_stage in ('seguimiento_venta', 'ganado')
      group by conversation_id, cycle
      union all
      -- Respaldo para los que están en la última columna sin fila de historial.
      select id, current_cycle, updated_at
      from conversations
      where stage in ('seguimiento_venta', 'ganado')
    ), llegaron as (
      select conversation_id, cycle, min(reached_at) as reached_at
      from arrivals group by conversation_id, cycle
      having min(reached_at) >= ${desde} and min(reached_at) < ${hasta}
    ), cotizados as (
      select conversation_id, cycle, min(created_at) as quoted_at
      from quotes group by conversation_id, cycle
      having min(created_at) >= ${desde} and min(created_at) < ${hasta}
    )
    select
      (select count(*)::int from llegaron) as total,
      (select count(*)::int from cotizados) as quoted,
      (select count(*)::int from cotizados c
        where exists (select 1 from llegaron l
          where l.conversation_id = c.conversation_id and l.cycle = c.cycle)) as quoted_reached,
      (select count(*)::int from conversations
        where stage = 'seguimiento_venta' and status = 'open') as open_now,
      (select count(*)::int from llegaron l
        where exists (select 1 from sales_history s
          where s.conversation_id = l.conversation_id and s.cycle = l.cycle
            and s.outcome = 'ganado')) as won,
      (select count(*)::int from llegaron l
        where exists (select 1 from sales_history s
          where s.conversation_id = l.conversation_id and s.cycle = l.cycle
            and s.outcome = 'ganado')
          and exists (select 1 from ventas_registradas vr
            where vr.conversation_id = l.conversation_id and vr.cycle = l.cycle
              and vr.anulada_at is null and vr.factura is not null and vr.monto is not null)) as won_registered,
      coalesce((
        select sum(q.total) from llegaron l
        left join lateral (
          select total from quotes
          where conversation_id = l.conversation_id and cycle = l.cycle
          order by created_at desc limit 1
        ) q on true
      ), 0) as value
  `;

  const [discounts] = await sql<{
    offered: number; won_with: number; quoted_without: number; won_without: number;
    total_discount: string | number; avg_days_to_win_with: string | number | null;
    avg_days_to_win_without: string | number | null; avg_hours_to_reply: string | number | null;
  }[]>`
    with offered as (
      select conversation_id, cycle, min(created_at) as offered_at,
        max(discount_amount_cents) as discount_cents
      from discount_offers where status in ('approved','offered','accepted','superseded')
      group by conversation_id, cycle
      having min(created_at) >= ${desde} and min(created_at) < ${hasta}
    ), quoted as (
      select conversation_id, cycle, min(created_at) as quoted_at
      from quotes group by conversation_id, cycle
      having min(created_at) >= ${desde} and min(created_at) < ${hasta}
    )
    select
      (select count(*)::int from offered) as offered,
      (select count(*)::int from offered o join sales_history s using (conversation_id,cycle) where s.outcome='ganado') as won_with,
      (select count(*)::int from quoted q where not exists (select 1 from offered o where o.conversation_id=q.conversation_id and o.cycle=q.cycle)) as quoted_without,
      (select count(*)::int from quoted q join sales_history s using (conversation_id,cycle)
        where s.outcome='ganado' and not exists (select 1 from offered o where o.conversation_id=q.conversation_id and o.cycle=q.cycle)) as won_without,
      coalesce((select sum(discount_cents)::numeric / 100 from offered),0) as total_discount,
      (select avg(extract(epoch from (s.closed_at-o.offered_at))/86400) from offered o join sales_history s using (conversation_id,cycle) where s.outcome='ganado') as avg_days_to_win_with,
      (select avg(extract(epoch from (s.closed_at-q.quoted_at))/86400) from quoted q join sales_history s using (conversation_id,cycle)
        where s.outcome='ganado' and not exists (select 1 from offered o where o.conversation_id=q.conversation_id and o.cycle=q.cycle)) as avg_days_to_win_without,
      (select avg(extract(epoch from (reply.created_at-o.offered_at))/3600)
        from offered o join lateral (select created_at from messages m where m.conversation_id=o.conversation_id and m.cycle=o.cycle and m.direction='inbound' and m.created_at>o.offered_at order by m.created_at limit 1) reply on true) as avg_hours_to_reply
  `;

  return {
    // El mes que se está mirando. Viaja al panel para que la pantalla pueda
    // decir en voz alta "septiembre" y "vuelve a cero el 1 de octubre": un
    // contador que se reinicia sin avisar se lee como datos perdidos.
    periodo: {
      clave: periodo.clave,
      desde: periodo.desde.toISOString(),
      hasta: periodo.hasta.toISOString(),
      todos: periodo.todos,
    },
    summary: {
      // Estado de hoy: no depende del mes que se esté mirando.
      abiertos: Number(summary?.open_count ?? 0),
      enJuego: Number(summary?.pipeline_value ?? 0),
      // Del mes: lo que un mes cerrado sí puede contestar.
      conversaciones: Number(summary?.month_conversations ?? 0),
      cotizado: Number(summary?.quoted_value ?? 0),
      cotizaciones: Number(summary?.quoted_count ?? 0),
      ganados: Number(summary?.won_count ?? 0),
      ganadosRegistrados: Number(summary?.won_registered_count ?? 0),
      ganadosSinRegistrar: Math.max(0, Number(summary?.won_count ?? 0) - Number(summary?.won_registered_count ?? 0)),
      facturado: Number(summary?.invoiced_value ?? 0),
      porConfirmar: Number(summary?.por_confirmar_count ?? 0),
      vendido: Number(summary?.won_value ?? 0),
      primeraRespuestaSegundos:
        summary?.first_response_seconds == null
          ? null
          : Math.round(Number(summary.first_response_seconds)),
    },
    daily: daily.map((row) => ({ day: row.day, value: Number(row.count) })),
    funnel: funnel.map((row) => ({ stage: row.stage, value: Number(row.count) })),
    deliveries: deliveries.map((row) => ({
      status: row.status,
      value: Number(row.count),
    })),
    // Las tres piezas van siempre, aunque no haya filas: un cero explícito dice
    // "no se envió ninguna", que es información. Una fila ausente no dice nada.
    visualPieces: (["quote", "comparison", "options"] as const).map((piece) => {
      const row = visualPieces.find((item) => item.piece === piece);
      return {
        piece,
        label: { quote: "Cotizaciones", comparison: "Comparativas", options: "Opciones" }[piece],
        sent: Number(row?.sent ?? 0),
        failed: Number(row?.failed ?? 0),
        renderErrors: Number(row?.render_errors ?? 0),
      };
    }),
    // El proxy de venta: llegar al final del tablero. `ratio` se mide contra
    // los cotizados porque es la pregunta del negocio — de cada cotización que
    // sale, ¿cuántas llegan a coordinar la visita?
    reachedFinal: {
      total: Number(reached?.total ?? 0),
      cotizados: Number(reached?.quoted ?? 0),
      cotizadosQueLlegaron: Number(reached?.quoted_reached ?? 0),
      ratio: Number(reached?.quoted ?? 0)
        ? Number(reached?.quoted_reached ?? 0) / Number(reached.quoted)
        : 0,
      abiertosAhora: Number(reached?.open_now ?? 0),
      ganados: Number(reached?.won ?? 0),
      ganadosRegistrados: Number(reached?.won_registered ?? 0),
      valor: Number(reached?.value ?? 0),
    },
    replyHours: Array.from({ length: 24 }, (_, hour) => ({
      hour,
      label: `${String(hour).padStart(2, "0")}:00`,
      replies: Number(replyHours.find((row) => Number(row.hour) === hour)?.replies ?? 0),
    })),
    discounts: {
      offered: Number(discounts?.offered ?? 0), wonWith: Number(discounts?.won_with ?? 0),
      quotedWithout: Number(discounts?.quoted_without ?? 0), wonWithout: Number(discounts?.won_without ?? 0),
      conversionWith: Number(discounts?.offered ?? 0) ? Number(discounts?.won_with ?? 0) / Number(discounts.offered) : 0,
      conversionWithout: Number(discounts?.quoted_without ?? 0) ? Number(discounts?.won_without ?? 0) / Number(discounts.quoted_without) : 0,
      totalDiscount: Number(discounts?.total_discount ?? 0),
      avgDaysToWinWith: discounts?.avg_days_to_win_with == null ? null : Number(discounts.avg_days_to_win_with),
      avgDaysToWinWithout: discounts?.avg_days_to_win_without == null ? null : Number(discounts.avg_days_to_win_without),
      avgHoursToReply: discounts?.avg_hours_to_reply == null ? null : Number(discounts.avg_hours_to_reply),
    },
  };
}

function publicQuote(row: QuoteRow) {
  const rawItems = Array.isArray(row.items) ? row.items : [];
  return {
    numero: Number(row.id),
    items: rawItems.map((item) => {
      const value = item as Record<string, unknown>;
      return {
        descripcion: String(value.description ?? value.descripcion ?? "Llanta"),
        cantidad: Number(value.quantity ?? value.cantidad ?? 1),
        precioUnit: Number(value.unitPrice ?? value.precioUnit ?? 0),
      };
    }),
    subtotal: Number(row.subtotal),
    iva: Number(row.tax),
    total: Number(row.total),
    originalTotal: row.original_total == null ? undefined : Number(row.original_total),
    discountAmount: row.discount_amount == null ? undefined : Number(row.discount_amount),
    discountReason: row.discount_reason ?? undefined,
    discountCondition: row.discount_condition ?? undefined,
  };
}

function feedIcon(type: string): string {
  if (type === "cotizacion") return "📄";
  if (type === "etapa") return "🏁";
  if (type === "primer_mensaje") return "💬";
  return "•";
}

function feedText(
  type: string,
  customer: string,
  data: Record<string, unknown> | null,
): string {
  if (type === "cotizacion") return `${customer} recibió una cotización`;
  if (type === "primer_mensaje") return `${customer} inició una conversación`;
  if (type === "etapa") {
    return `${customer} avanzó a ${String(data?.stage ?? "otra etapa").replaceAll("_", " ")}`;
  }
  return `${customer}: ${type.replaceAll("_", " ")}`;
}

interface FinalStageRow {
  conversation_id: number;
  cycle: number;
  day: string;
  reached_at: Date;
  name: string | null;
  phone: string;
  tire_size: string | null;
  stage: Stage;
  status: "open" | "closed";
  outcome: string | null;
  quote_total: string | number | null;
  venta: "completa" | null;
}

/**
 * Quién llegó al final del tablero — la última columna ("Seguimiento hasta
 * venta") — y qué día llegó.
 *
 * Existe porque el kanban solo muestra dónde está cada ticket HOY: el que llegó
 * al final y después se cerró desaparece del tablero, así que no había forma de
 * saber cuánta gente recorrió el embudo completo. Eso se lee de
 * `stage_transitions`, que sí guarda el historial.
 *
 * Cuenta también a los que saltaron directo a 'ganado' sin pasar por la última
 * columna: llegaron al final igual, y no contarlos subestimaría el número justo
 * en los casos que mejor salieron.
 *
 * El día se agrupa en hora de Guayaquil, no UTC: agrupar en UTC empuja todo lo
 * que pasa después de las 19:00 al día siguiente, y el tablero se leería con
 * fechas que no son las que vivió el negocio.
 *
 * `mes` recorta a la misma ventana que las métricas y el tablero; sin él, el
 * mes en curso.
 */
export async function getFinalStageArrivals(mes?: string | null) {
  const { desde, hasta } = await resolverPeriodo(mes);
  const rows = await sql<FinalStageRow[]>`
    with arrivals as (
      select conversation_id, cycle, created_at
      from stage_transitions
      where to_stage in ('seguimiento_venta', 'ganado')
      union all
      -- Respaldo: tickets que están en la última columna sin fila de
      -- transición (se movieron antes de que existiera el historial).
      select id as conversation_id, current_cycle as cycle, updated_at as created_at
      from conversations
      where stage in ('seguimiento_venta', 'ganado')
    ), first_arrival as (
      select conversation_id, cycle, min(created_at) as reached_at
      from arrivals
      group by conversation_id, cycle
      -- La misma ventana que el resto del panel: si el tablero está mostrando
      -- septiembre, «llegaron al final» no puede contestar por todo el año.
      having min(created_at) >= ${desde} and min(created_at) < ${hasta}
    )
    select
      fa.conversation_id, fa.cycle, fa.reached_at,
      to_char(fa.reached_at at time zone 'America/Guayaquil', 'YYYY-MM-DD') as day,
      c.name, c.phone, c.tire_size, c.stage, c.status,
      coalesce(
        sh.outcome,
        case
          when c.current_cycle = fa.cycle and c.stage = 'ganado' then 'ganado'
          when c.current_cycle = fa.cycle and c.status = 'closed' then 'perdido'
        end
      ) as outcome,
      q.total as quote_total,
      case
        when exists (select 1 from ventas_registradas vr
          where vr.conversation_id = fa.conversation_id and vr.cycle = fa.cycle
            and vr.anulada_at is null and vr.factura is not null and vr.monto is not null) then 'completa'
      end as venta
    from first_arrival fa
    join conversations c on c.id = fa.conversation_id
    left join sales_history sh
      on sh.conversation_id = fa.conversation_id and sh.cycle = fa.cycle
    left join lateral (
      select total from quotes
      where conversation_id = fa.conversation_id and cycle = fa.cycle
      order by created_at desc limit 1
    ) q on true
    order by fa.reached_at desc
  `;

  const days = new Map<string, { day: string; tickets: unknown[] }>();
  for (const row of rows) {
    const grupo = days.get(row.day) ?? { day: row.day, tickets: [] };
    grupo.tickets.push({
      id: row.conversation_id,
      cycle: row.cycle,
      nombre: row.name,
      telefono: row.phone,
      medida: row.tire_size,
      etapa: row.stage,
      // 'ganado' | 'perdido' | null (null = sigue abierto, sin cerrar todavía)
      cierre: row.outcome,
      abierto: row.status === "open",
      cotizacion: row.quote_total == null ? null : Number(row.quote_total),
      llegoEn: row.reached_at.toISOString(),
      // 'completa' (al menos una factura con monto) | null (sin factura)
      venta: row.venta,
    });
    days.set(row.day, grupo);
  }

  return {
    total: rows.length,
    ganados: rows.filter((r) => r.outcome === "ganado").length,
    ganadosRegistrados: rows.filter((r) => r.outcome === "ganado" && r.venta === "completa").length,
    // Más reciente primero: lo de hoy es lo que se mira.
    days: [...days.values()].sort((a, b) => b.day.localeCompare(a.day)),
  };
}

/** Los metadatos del mensaje sin el peso de la miniatura; deja dicho que existe. */
export function sinMiniatura(metadata: Record<string, unknown> | null | undefined): Record<string, unknown> {
  if (!metadata) return {};
  if (!("miniatura" in metadata)) return metadata;
  const { miniatura: _miniatura, ...resto } = metadata;
  return { ...resto, tieneMiniatura: true };
}
