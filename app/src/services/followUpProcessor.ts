import { sql } from "../db/client.js";
import { emitirCuponDeConfirmacion, enviarTicketDeCupon } from "./coupons.js";
import { porQueNoPasaPorElLocal } from "./dondeEstaElCliente.js";
import { politica } from "../negocio/politica.js";
import { business, config } from "../config.js";
import { isWithinBusinessHours } from "../domain/followUps.js";
import { metadataDeOferta } from "./ofertaVigente.js";
import { ofreceCita } from "../domain/ofertaVigente.js";
import { appendMessage } from "./conversations.js";
import {
  createBotAlert,
  ensureFollowUpJobCopy,
  getFollowUpJobContext,
  getFollowUpPolicy,
  markFollowUpJobCancelled,
  porQueNoQuiereSeguimiento,
  type FollowUpJob,
  topeDeSeguimientos,
} from "./followUps.js";
import { pausaPorMeta } from "./avisosDeCuentaMeta.js";
import { yaPasoElDiaDeLaVisita } from "../domain/fechaDeVisita.js";
import { authorizeConversationOutbound } from "./whatsappPolicy.js";
import { emitLiveEvent } from "./liveEvents.js";
import { seguimientoDeAros } from "../agent/aros/seguimiento.js";
import { prepararSalida } from "./prepararSalida.js";
import { conElTelefonoDelTurno } from "./temporadaDelTurno.js";
import { sendApprovedTemplate, sendCustomerText } from "../wa/client.js";

interface ProcessorDependencies {
  now?: () => Date;
  sendText?: (conversationId: number, phone: string, body: string) => Promise<string | undefined>;
  sendTemplate?: (input: {
    conversationId: number;
    to: string;
    templateName: string;
    language: string;
    variables: string[];
    attemptId: number;
  }) => Promise<string | undefined>;
}

interface FollowUpTemplateRow {
  template_name: string | null;
  language: string;
  variables: string[];
  approval_status: string;
  configured: boolean;
  automatic_send: boolean;
}

function templateVariables(
  keys: string[],
  context: Record<string, unknown>,
): { values: string[]; missing: string[] } {
  const missing: string[] = [];
  const values = keys.map((key) => {
    if (key === "customer_name") return String(context.name ?? "Cliente");
    if (key === "quote_number") {
      if (!context.quote_number) missing.push(key);
      return String(context.quote_number ?? "");
    }
    if (key === "visit_date") {
      const value = context.visit_date;
      if (!(value instanceof Date)) missing.push(key);
      return value instanceof Date ? value.toLocaleDateString("es-EC", { timeZone: "America/Guayaquil" }) : "";
    }
    if (key === "store") {
      if (!context.nearest_store) missing.push(key);
      return String(context.nearest_store ?? "");
    }
    if (key === "tire_size") {
      if (!context.tire_size) missing.push(key);
      return String(context.tire_size ?? "");
    }
    missing.push(key);
    return "";
  });
  return { values, missing };
}

export async function processFollowUpJob(
  job: FollowUpJob,
  dependencies: ProcessorDependencies = {},
): Promise<void> {
  const now = dependencies.now?.() ?? new Date();
  const context = await getFollowUpJobContext(job.id);
  if (!context || context.job_status !== "processing") return;
  if (context.status !== "open" || context.current_cycle !== context.job_cycle) {
    await markFollowUpJobCancelled(job.id, "obsolete_cycle_or_closed");
    return;
  }
  if (context.job_channel === "advisor" || context.job_type === "advisor_review") {
    if (context.opted_out_at || context.negative_sentiment_at) {
      await markFollowUpJobCancelled(job.id, "safety_state_changed");
      return;
    }
    await createBotAlert({
      conversationId: context.id,
      cycle: context.current_cycle,
      type: "advisor_follow_up",
      priority: "high",
      summary: "Oportunidad activa requiere evaluación del asesor",
      exactReason: String(context.job_payload.reason ?? "El cliente sigue sin responder y se agotó el siguiente paso automático."),
      suggestedAction: `${String(context.job_payload.preview ?? "")} Si decides continuar, devuelve la conversación al bot o responde personalmente dentro de la ventana permitida.`,
      dedupeKey: `${context.id}:${context.current_cycle}:advisor_review:${job.id}`,
    });
    // PAUSA FINITA, COMO LA DEL RESTO DE LOS TRASPASOS (familia 2-E, conv
    // 21640). Con 'infinity' el cliente que volvía a escribir quedaba mudo para
    // siempre: `devolverAlBotSiVencioLaPausa` nunca la encuentra vencida y el
    // rescate de 12 h solo mira pausas vencidas. El 20-sep uno preguntó el
    // precio de 4 llantas 80 min después del traspaso y le contestaron 7 días
    // más tarde. Mientras dure la pausa, cada mensaje suyo levanta la alerta
    // «el cliente escribió y nadie le contesta» (services/turnoDelHumano.ts);
    // después, como aquí nadie humano habló todavía, contesta el bot.
    const pausaDelTraspaso = new Date(now.getTime() + config.pipeline.botPauseHours * 3_600_000);
    await sql.begin(async (tx) => {
      await tx`
        update conversations set assigned_to='human', bot_paused_until=${pausaDelTraspaso},
          bot_paused_reason='revision_automatica', updated_at=${now} where id=${context.id}
      `;
      await tx`
        update follow_up_jobs set status='cancelled', cancel_reason='moved_to_human_review',
          executed_at=${now}, locked_at=null, locked_by=null
        where conversation_id=${context.id} and cycle=${context.current_cycle}
          and id <> ${job.id} and status in ('scheduled','processing','blocked')
      `;
      await tx`
        update follow_up_jobs set status='sent', executed_at=${now}, locked_at=null, locked_by=null
        where id=${job.id}
      `;
    });
    emitLiveEvent("follow_up", context.id);
    return;
  }
  const isAuthorizedCampaign = context.job_type.startsWith("advisor_template_day_");
  if ((!isAuthorizedCampaign && context.assigned_to === "human") || context.opted_out_at || context.negative_sentiment_at) {
    await markFollowUpJobCancelled(job.id, "safety_state_changed");
    return;
  }
  if (context.job_payload.stage && context.job_payload.stage !== context.stage) {
    await markFollowUpJobCancelled(job.id, "stage_changed");
    return;
  }
  // Portón de relevancia: si el cliente escribió después de que se programó el
  // seguimiento, ya no aplica. El inbound normalmente lo cancela, pero esta
  // revisión cubre la carrera entre el mensaje entrante y el despertar del worker
  // —y evita pagar la redacción de un mensaje que no va a salir.
  if (
    !isAuthorizedCampaign &&
    context.last_customer_message_at &&
    context.last_assistant_message_at &&
    context.last_customer_message_at > context.last_assistant_message_at
  ) {
    await markFollowUpJobCancelled(job.id, "customer_replied");
    return;
  }

  // La visita agendada YA NO cancela el seguimiento: le cambia el libreto.
  //
  // Desde el 18-ago este portón cancelaba el envío, y con razón — el bot estaba
  // repreguntando el día a quien acababa de dárselo. Pero cancelar tira el bebé
  // con el agua: un cliente que dijo «el jueves de 4 a 5» y no volvió a
  // escribir sí quiere saber de nosotros; lo que no quiere es que le
  // preguntemos otra vez. Manuel y Joaquín lo decidieron el 26-ago: los dos
  // seguimientos salen igual, el primero confirmando el plan y el segundo como
  // «no se olvide». El texto vive en followUpMessages (rama `visita && !yaPaso`).
  //
  // Lo que sí se marca es el modo, para que la redacción con IA sepa que aquí
  // no se pregunta nada — y para que el guardián lo revise con esa vara.
  const visitaAgendada = Boolean(
    !isAuthorizedCampaign && context.visit_date && !yaPasoElDiaDeLaVisita(context.visit_date, now)
      // Con un solo local (Competimotor) el local ya está elegido aunque la
      // ficha lo tenga vacío (Sprint 4, chat 1375). Depot tiene dos: igual que antes.
      && (context.nearest_store || business.stores.length === 1),
  );

  // LA VISITA RECIÉN CONFIRMADA NO SE VUELVE A CONFIRMAR (F-06 / N5, chat 1456):
  // 10:58 «le esperamos el miércoles», 13:58 «✅ Perfecto, le esperamos el
  // miércoles…», 17:11 la víspera y 08:58 «hoy»: cuatro mensajes en 22 h. El
  // primer seguimiento repetía lo que el turno acababa de decir. Con
  // `politica.casosSueltosF06`, si la visita está agendada, el cliente no
  // escribió desde la confirmación y esta salió hace menos de 24 h, el primero
  // no sale; el «no se olvide» del día sigue igual. Depot: igual que siempre.
  if (politica.casosSueltosF06 && visitaAgendada && context.job_type === "in_window_first"
    && context.last_assistant_message_at && context.last_customer_message_at
    && context.last_customer_message_at <= context.last_assistant_message_at
    && now.getTime() - new Date(context.last_customer_message_at).getTime() < 24 * 3_600_000) {
    await markFollowUpJobCancelled(job.id, "visita_recien_confirmada");
    console.log(`🤐 Seguimiento ${job.id} de la conv ${context.id}: la visita se confirmó hace menos de 24 h; no se repite.`);
    return;
  }

  // EL MISMO DUEÑO QUE AL AGENDAR (familia 6, 20-oct): un job que se agendó
  // antes —o con el código anterior— no se redacta ni pasa por el Guardián si
  // el cliente ya dijo que se fue, compró, avisa él o está fuera de Quito.
  // Antes eso lo frenaba el Guardián o un candado DESPUÉS de pagar la copia.
  if (!isAuthorizedCampaign) {
    const sinSeguimiento = await porQueNoQuiereSeguimiento(context.id, context.current_cycle);
    if (sinSeguimiento) {
      await markFollowUpJobCancelled(job.id, `no_quiere_seguimiento:${sinSeguimiento}`);
      console.log(`🤐 Seguimiento ${job.id} de la conv ${context.id} cancelado: ${sinSeguimiento}.`);
      // El rechazo se lee de frases del cliente, no de una regla exacta: si se
      // equivoca, que el asesor pueda verlo (una alerta baja por ciclo con lo que dijo).
      if (sinSeguimiento === "rechazo_del_cliente") {
        const [dicho] = await sql<{ content: string | null }[]>`
          select content from messages
          where conversation_id = ${context.id} and cycle = ${context.current_cycle} and direction = 'inbound'
          order by created_at desc, id desc limit 1
        `;
        await createBotAlert({
          conversationId: context.id,
          cycle: context.current_cycle,
          type: "seguimiento_cancelado_por_rechazo",
          priority: "low",
          summary: "No se mandó el seguimiento: el cliente dijo que no sigue",
          exactReason: `Último mensaje del cliente: «${(dicho?.content ?? "").slice(0, 160)}».`,
          suggestedAction: "Solo revisa si el cliente en realidad seguía interesado: el seguimiento no se envió.",
          dedupeKey: `seguimiento_rechazo:${context.id}:${context.current_cycle}`,
        }).catch(() => undefined);
      }
      emitLiveEvent("follow_up", context.id);
      return;
    }
  }

  // META AVISÓ DE UN PROBLEMA CON LA CUENTA (22-dic-2026): mientras dure la
  // pausa no sale ningún seguimiento, tampoco las campañas autorizadas.
  if (await pausaPorMeta(now)) {
    await markFollowUpJobCancelled(job.id, "pausa_por_aviso_de_meta");
    emitLiveEvent("follow_up", context.id);
    return;
  }
  if (!isAuthorizedCampaign) {
    const tope = await topeDeSeguimientos(context.id);
    if (tope) {
      await markFollowUpJobCancelled(job.id, tope);
      emitLiveEvent("follow_up", context.id);
      return;
    }
  }

  const policy = await getFollowUpPolicy();
  if (policy.neverOutsideHours && !isWithinBusinessHours(now, policy)) {
    await markFollowUpJobCancelled(job.id, "outside_business_hours");
    return;
  }
  const sentToday = await sql<{ count: number }[]>`
    select count(*)::int as count from follow_up_attempts
    where conversation_id = ${context.id} and status in ('sent', 'delivered', 'read')
      and (created_at at time zone ${policy.timezone})::date =
        (${now}::timestamptz at time zone ${policy.timezone})::date
  `;
  if (sentToday[0].count >= policy.maxMessagesPerDay) {
    await markFollowUpJobCancelled(job.id, "daily_message_limit");
    return;
  }

  const isPostWindow = context.job_type.startsWith("post_window_") || isAuthorizedCampaign;
  const contentType = isPostWindow ? "template" : "text";
  const decision = await authorizeConversationOutbound({
    conversationId: context.id,
    contentType,
    actor: isAuthorizedCampaign ? "authorized_campaign" : "worker",
    now,
  });
  if (!decision.allowed) {
    await markFollowUpJobCancelled(job.id, decision.code);
    return;
  }

  let template: FollowUpTemplateRow | null = null;
  let resolvedTemplateVariables: string[] = [];
  if (isPostWindow) {
    const templateKey = String(context.job_payload.templateKey ?? "");
    const [row] = await sql<FollowUpTemplateRow[]>`
      select template_name, language, variables, approval_status, configured, automatic_send
      from follow_up_templates where template_key = ${templateKey}
    `;
    template = row ?? null;
    if (isAuthorizedCampaign) {
      const campaignId = Number(context.job_payload.campaignId ?? 0);
      const [campaign] = await sql<{ id: number }[]>`
        select id from follow_up_campaigns where id=${campaignId}
          and conversation_id=${context.id} and cycle=${context.current_cycle} and status='active'
      `;
      if (!campaign) {
        await markFollowUpJobCancelled(job.id, "campaign_not_active");
        return;
      }
    }
    if (
      !template?.template_name ||
      !template.configured ||
      template.approval_status !== "approved" ||
      (!isAuthorizedCampaign && !template.automatic_send)
    ) {
      await sql`
        update follow_up_jobs set status = 'blocked',
          cancel_reason = 'template_not_approved_or_requires_human',
          locked_at = null, locked_by = null
        where id = ${job.id}
      `;
      await createBotAlert({
        conversationId: context.id,
        cycle: context.current_cycle,
        type: "template_required",
        priority: "high",
        summary: "Ventana cerrada: se requiere una plantilla aprobada",
        exactReason: `Plantilla ${templateKey || "sin seleccionar"} no configurada, no aprobada o requiere aprobación humana.`,
        suggestedAction: "Configurar/aprobar la plantilla en Meta o enviarla manualmente como plantilla.",
        dedupeKey: `${context.id}:${context.current_cycle}:template_required:${templateKey}`,
      });
      emitLiveEvent("follow_up", context.id);
      return;
    }
    const resolved = templateVariables(
      template.variables,
      context as unknown as Record<string, unknown>,
    );
    if (resolved.missing.length > 0) {
      await sql`
        update follow_up_jobs set status = 'blocked',
          cancel_reason = 'template_variables_missing', locked_at = null, locked_by = null
        where id = ${job.id}
      `;
      await createBotAlert({
        conversationId: context.id,
        cycle: context.current_cycle,
        type: "template_required",
        priority: "high",
        summary: "Plantilla bloqueada por contexto incompleto",
        exactReason: `Faltan variables reales: ${resolved.missing.join(", ")}.`,
        suggestedAction: "Completar los datos comerciales reales antes de aprobar el envío.",
        dedupeKey: `${context.id}:${context.current_cycle}:template_variables_missing:${job.id}`,
      });
      emitLiveEvent("follow_up", context.id);
      return;
    }
    resolvedTemplateVariables = resolved.values;
  }

  // Último momento: ya pasaron todos los portones, este mensaje sí se envía.
  // Recién aquí se paga la redacción con IA (si el asesor no la generó antes).
  const copia = isPostWindow
    ? { text: String(context.job_payload.preview ?? "").trim(), listaConPrecios: null }
    : await conElTelefonoDelTurno(context.phone, () => ensureFollowUpJobCopy({ context, policy, now }));
  const redactado = copia.text;
  const listaConPrecios = copia.listaConPrecios ?? null;

  // LA MISMA CADENA QUE LAS OTRAS PUERTAS, con los pasos que le tocan a un
  // seguimiento. Ver services/prepararSalida.ts.
  //
  // EL GUARDIÁN TAMBIÉN MIRA LOS SEGUIMIENTOS (26-ago). Hasta entonces solo
  // revisaba las respuestas: los dos mensajes que le repitieron la pregunta del
  // día a un cliente que ya había contestado —24-ago, conv. 9878— salieron sin
  // que nadie los leyera, y en `guardian_reviews` no hay rastro de ellos. Un
  // seguimiento es exactamente igual de visible para el cliente que una
  // respuesta; que se revisara solo la mitad de lo que sale del bot era un
  // agujero, no una decisión.
  //
  // El seguimiento también afirma la cotización («su cotización de $262.60
  // sigue vigente») y sale días después: si en ese rato el stock bajó, es el
  // peor mensaje para prometer un juego que no existe. Desde el 27-ago le
  // corren además los dos candados que le faltaban —las preguntas de más y el
  // JSON crudo—, por la misma razón que en el turno normal: el guardián
  // reescribe DESPUÉS de todo y es quien los puede dejar pasar.
  //
  // La plantilla fuera de ventana no recibe NADA: su texto lo fija Meta, no se
  // puede corregir, y pagar una revisión sería tirar el dinero. Va igual por
  // `prepararSalida` —con `tipo: "plantilla"`, que no tiene ningún paso— para
  // que no quede ninguna puerta sin pasar por la cadena.
  const ctxSalida: Parameters<typeof prepararSalida>[1] = {
    // El teléfono viaja para que el Guardián del seguimiento respete el canary por cliente.
    conversation: { id: context.id, current_cycle: context.current_cycle, stage: context.stage, phone: context.phone },
    tipo: isPostWindow ? "plantilla" : "seguimiento",
    jobId: job.id,
    // Un seguimiento no escala a nadie: «ya avisé al asesor» no puede salir aquí.
    inicioDelTurno: new Date(),
  };
  // El de aros es texto fijo: los candados de llantas no tienen qué corregirle.
  const deAros = isPostWindow ? null : (await seguimientoDeAros(context, context.job_type.includes("second")));
  const salida = deAros
    ? { texto: redactado }
    : await conElTelefonoDelTurno(context.phone, () => prepararSalida(redactado, ctxSalida));
  // LA CADENA PUEDE DECIR «NO MANDES NADA» (auditoría 2-6 sep, familia A).
  //
  // Hasta hoy un `null` de la cadena se tapaba con el borrador («?? redactado»)
  // y el seguimiento salía igual. Ahora un seguimiento suprimido —porque el
  // guardián lo vio insistir tras un rechazo, o porque era calco de algo ya
  // enviado— cancela el job con su motivo y no gasta un mensaje del cliente.
  if (!isPostWindow && salida.texto === null) {
    const motivo = ctxSalida.motivoDeSupresion ?? "cadena_de_salida";
    await markFollowUpJobCancelled(job.id, `seguimiento_suprimido:${motivo}`);
    await sql`
      update follow_up_jobs
      set payload = payload || jsonb_build_object('suprimido', ${motivo}::text, 'preview', ${redactado}::text)
      where id = ${job.id}
    `;
    console.log(`🤐 Seguimiento ${job.id} de la conv ${context.id} no se envía: ${motivo}.`);
    emitLiveEvent("follow_up", context.id);
    return;
  }
  const preview = salida.texto ?? redactado;
  if (!isPostWindow) {
    // `modo` queda en el payload para que el panel y las pruebas puedan ver con
    // qué libreto salió este seguimiento sin tener que releer el texto.
    // `guardianCorrigio` dice si el texto cambió entre el borrador y lo que
    // salió. Desde el 27-ago eso incluye a los candados deterministas que se
    // sumaron al seguimiento, no solo al Ángel Guardián: nadie lo lee todavía
    // más que el panel, y para lo que sirve —«esto no salió como se redactó»—
    // la respuesta sigue siendo la correcta.
    await sql`
      update follow_up_jobs
      set payload = payload || jsonb_build_object(
        'preview', ${preview}::text,
        'modo', ${visitaAgendada ? "confirmacion_de_visita" : "seguimiento"}::text,
        'guardianCorrigio', ${preview !== redactado}::boolean)
      where id = ${job.id}
    `;
  }

  const attemptNumber = context.attempt_count + 1;
  const [attempt] = await sql<{ id: number }[]>`
    insert into follow_up_attempts (
      job_id, conversation_id, cycle, attempt_number, status,
      message_type, template_name, payload
    ) values (
      ${job.id}, ${context.id}, ${context.current_cycle}, ${attemptNumber}, 'sending',
      ${contentType}, ${template?.template_name ?? null}, ${sql.json({ ...context.job_payload, preview } as never)}
    ) on conflict (job_id, attempt_number) do update set status = 'sending'
    returning id
  `;
  await sql`update follow_up_jobs set attempt_count = ${attemptNumber} where id = ${job.id}`;

  try {
    const providerId = isPostWindow
      ? await (dependencies.sendTemplate ?? sendApprovedTemplate)({
          conversationId: context.id,
          to: context.phone,
          templateName: template!.template_name!,
          language: template!.language,
          variables: resolvedTemplateVariables,
          attemptId: Number(attempt.id),
          // El mismo actor con el que se autorizó el job más arriba (línea
          // 157). Sin esto, el envío se revalidaba como "worker" y la campaña
          // autorizada se bloqueaba a sí misma.
          actor: isAuthorizedCampaign ? "authorized_campaign" : "worker",
        })
      : await (dependencies.sendText ?? ((id, phone, body) => sendCustomerText(id, phone, body, "worker")))(
          context.id,
          context.phone,
          preview,
        );
    const content = isPostWindow
      ? `[Plantilla ${template!.template_name}]`
      : preview;
    // El «¿se la cotizo?» del seguimiento abre la misma oferta: se guarda como
    // hecho para que el sí del día siguiente cotice (services/ofertaVigente.ts).
    // La plantilla fuera de ventana no ofrece nada que el bot sepa leer.
    const metadatoDeOferta = isPostWindow
      ? { oferta: null }
      // Con la oferta que la cadena declaró (la alternativa del catálogo que
      // nombró el Guardián, sprint 5d), como en index.ts y resumeBot.ts: sin ella
      // la Winrun que no está en la lámina quedaba sin código y un «sí» no la cotizaba.
      : await metadataDeOferta(context.id, context.current_cycle, content, ctxSalida.ofertaDelTurno);
    await appendMessage(context.id, "assistant", content, providerId, {
      authorKind: "bot",
      status: "sent",
      metadata: {
        followUpJobId: job.id, followUpAttemptId: Number(attempt.id), ...metadatoDeOferta,
        // F-06 / P2 (S4): «¿Le agendo una cita?» es una oferta de VISITA, no de
        // cotizar: se guarda como hecho al enviarla y mata la oferta de cotizar
        // del seguimiento anterior (`ofertaVigente`). Detectado sobre lo que sale.
        ...(ofreceCita(content) && !deAros ? { ofrece_cita: true } : {}),
        // Sigue siendo una conversación de aros: el «sí, la 2» de mañana lo lee de acá.
        ...(deAros ? { aros: deAros.estado } : {}),
        // El hecho «salió la lista con precios» (lo lee el siguiente seguimiento; nunca se recupera del texto).
        ...(listaConPrecios ? { listaConPrecios } : {}),
      },
      occurredAt: now,
    });
    await sql.begin(async (tx) => {
      await tx`
        update follow_up_attempts set status = 'sent', provider_message_id = ${providerId ?? null}, sent_at = ${now}
        where id = ${attempt.id}
      `;
      await tx`
        update follow_up_jobs set status = 'sent', executed_at = ${now},
          locked_at = null, locked_by = null, last_error = null
        where id = ${job.id}
      `;
      if (isAuthorizedCampaign) await tx`
        update follow_up_campaigns c set status='completed'
        where c.id=${Number(context.job_payload.campaignId ?? 0)}
          and not exists (
            select 1 from follow_up_jobs j where j.payload->>'campaignId'=c.id::text
              and j.id<>${job.id} and j.status in ('scheduled','processing','blocked')
          )
      `;
    });
    if (!isPostWindow) await regalarCuponSiEsElUltimo(job.id, context, now);
    emitLiveEvent("message", context.id);
    emitLiveEvent("follow_up", context.id);
  } catch (error) {
    const message = error instanceof Error ? error.message : "unknown";
    const retryable = /\b(?:429|rate.?limit|temporar|503|502)\b/i.test(message);
    const canRetry = retryable && attemptNumber < 3;
    const backoffMinutes = attemptNumber === 1 ? 1 : 5;
    await sql.begin(async (tx) => {
      await tx`
        update follow_up_attempts set status = 'failed', error = ${message.slice(0, 1000)}, failed_at = ${now}
        where id = ${attempt.id}
      `;
      await tx`
        update follow_up_jobs set
          status = ${canRetry ? "scheduled" : "failed"},
          due_at = ${new Date(now.getTime() + backoffMinutes * 60_000)},
          last_error = ${message.slice(0, 1000)}, executed_at = ${canRetry ? null : now},
          locked_at = null, locked_by = null
        where id = ${job.id}
      `;
    });
    if (!canRetry) {
      await createBotAlert({
        conversationId: context.id,
        cycle: context.current_cycle,
        type: "send_error",
        priority: "high",
        summary: "Error al enviar seguimiento",
        exactReason: message.slice(0, 500),
        suggestedAction: "Revisar el error de Meta antes de reintentar manualmente.",
        dedupeKey: `${context.id}:${context.current_cycle}:send_error:${job.id}`,
      });
    }
  }
}

/**
 * EL ÚLTIMO SEGUIMIENTO REGALA EL 2 % (Manuel, 19-oct-2026).
 *
 * Es la última vez que el bot le escribe solo a este cliente —después solo
 * queda la plantilla que autoriza un asesor—, así que ahí se juega la carta:
 * «usted fue seleccionado para un 2 % adicional, que son $X» y el ticket con
 * QR. Antes no: regalarlo en el primer seguimiento es bajar el precio a quien
 * igual iba a contestar.
 *
 * «Último» se decide al enviar, no al agendar: es el seguimiento dentro de la
 * ventana que no tiene otro detrás todavía pendiente. Así vale igual con uno o
 * con dos intentos configurados.
 *
 * Tampoco a quien no va a pasar por el local (`porQueNoPasaPorElLocal`).
 * Todo lo demás lo cuida `emitirCuponDeConfirmacion`: cupón apagado, sin
 * cotización en este ciclo o con cupón ya entregado → no sale nada.
 */
async function regalarCuponSiEsElUltimo(
  jobId: number,
  context: { id: number; current_cycle: number; phone: string; job_type: string },
  now: Date,
): Promise<void> {
  try {
    if (context.job_type !== "in_window_first" && context.job_type !== "in_window_second") return;
    const [otro] = await sql<{ id: number }[]>`
      select id from follow_up_jobs
      where conversation_id = ${context.id} and cycle = ${context.current_cycle}
        and id <> ${jobId} and type in ('in_window_first', 'in_window_second')
        and status in ('scheduled', 'processing', 'blocked')
      limit 1
    `;
    if (otro) return;
    // Quien compra a distancia o está fuera de Quito no pasa por caja: un
    // ticket que dice «muéstrelo en caja» le promete algo que no puede usar.
    if (await porQueNoPasaPorElLocal(context.id, context.current_cycle, null)) return;
    const cupon = await emitirCuponDeConfirmacion({
      conversationId: context.id, cycle: context.current_cycle, motivo: "seguimiento", ahora: now,
    });
    if (!cupon || cupon.yaExistia) return;
    await enviarTicketDeCupon({
      conversationId: context.id, cycle: context.current_cycle, to: context.phone, actor: "worker",
    });
  } catch (error) {
    console.warn(`🎟️ No se pudo regalar el cupón en el seguimiento ${jobId}:`, error);
  }
}
