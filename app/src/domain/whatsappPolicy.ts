import { WHATSAPP_WINDOW_MS } from "./followUps.js";

export type OutboundContentType = "text" | "image" | "pdf" | "template";
/**
 * `visit_reminder` (19-nov-2026): el recordatorio de la víspera y el «no llegó»
 * de una visita que el CLIENTE agendó. Agendar es pedirle al negocio que lo
 * espere; el recordatorio es parte de ese acuerdo, no una campaña, así que no
 * pide el consentimiento de plantillas ni se frena porque un asesor tomó el
 * chat (de las visitas de octubre, 113 de 132 estaban en manos humanas). El
 * opt-out y la molestia sí lo frenan, como a todo.
 */
/**
 * `handoff_notice`: el ÚNICO mensaje del bot que sale con el chat ya en manos de
 * una persona — «ya le avisé a un asesor» en el mismo turno en que el cliente lo
 * pidió (F-06, chats 720 y 469: el traspaso marcaba `assigned_to='human'` antes
 * del aviso y la política lo bloqueaba por `human_control`: el pedido salía mudo).
 */
/**
 * `reactivacion` (24-dic-2026): la plantilla única que el bot manda solo a quien
 * cotizó y no compró. Manuel decidió que no espere el permiso marcado (2 de
 * 5.848 clientes lo tenían: no le habría escrito a nadie). Lo que la contiene
 * está en `services/reactivacionAutomatica.ts`: una sola vez por cliente, tope
 * diario, pausa por aviso de Meta. La baja y la molestia la frenan, como a todo.
 */
export type OutboundActor = "bot" | "owner" | "worker" | "authorized_campaign" | "visit_reminder" | "handoff_notice" | "reactivacion";

export interface OutboundPolicyInput {
  contentType: OutboundContentType;
  actor: OutboundActor;
  now: Date;
  status: "open" | "closed";
  assignedTo: "bot" | "human";
  lastCustomerMessageAt: Date | null;
  optedOutAt: Date | null;
  negativeSentimentAt: Date | null;
  customerOptIn: boolean;
  requireConsent: boolean;
  respectOptOut: boolean;
  pauseOnHumanControl: boolean;
}

export interface OutboundDecision {
  allowed: boolean;
  code: "allowed_free_form" | "allowed_template" | "conversation_closed" | "opted_out" | "negative_sentiment" | "human_control" | "no_customer_window" | "window_closed" | "consent_required";
  windowClosesAt: Date | null;
}

export function evaluateOutboundPolicy(input: OutboundPolicyInput): OutboundDecision {
  const windowClosesAt = input.lastCustomerMessageAt
    ? new Date(input.lastCustomerMessageAt.getTime() + WHATSAPP_WINDOW_MS)
    : null;
  if (input.status !== "open") return { allowed: false, code: "conversation_closed", windowClosesAt };
  // EL OPT-OUT PROHÍBE BUSCAR AL CLIENTE, NO CONTESTARLE (7-sep-2026).
  //
  // «No me escriba más» / «cállese» es consentimiento sobre los mensajes que
  // salen SOLOS: seguimientos, campañas, plantillas. Si el cliente vuelve a
  // escribir DESPUÉS de pedir la baja, está abriendo él la conversación y se
  // le contesta como a cualquiera. Con la prohibición total, cuatro chats
  // quedaron mudos para siempre (1245, 2006, 14687 y el de pruebas de
  // Manuel, al que ni el /restart devolvía la voz): el mensaje se redactaba,
  // la política lo bloqueaba y el cliente no veía nada.
  //
  // La regla: un texto libre se permite si el último mensaje del cliente es
  // POSTERIOR al opt-out (o a la molestia). El mismo turno en que lo pidió
  // sigue callado, porque `opted_out_at` se pone después de guardar ese
  // mensaje. Las plantillas siguen pidiendo consentimiento.
  const volvioAEscribir = (desde: Date) =>
    input.contentType !== "template" && !!input.lastCustomerMessageAt && input.lastCustomerMessageAt > desde;
  if (input.respectOptOut && input.optedOutAt && !volvioAEscribir(input.optedOutAt)) {
    return { allowed: false, code: "opted_out", windowClosesAt };
  }
  if (input.negativeSentimentAt && !volvioAEscribir(input.negativeSentimentAt)) {
    return { allowed: false, code: "negative_sentiment", windowClosesAt };
  }
  if (input.actor !== "owner" && input.actor !== "authorized_campaign" && input.actor !== "reactivacion" && input.actor !== "visit_reminder" && input.actor !== "handoff_notice" && input.pauseOnHumanControl && input.assignedTo === "human") {
    return { allowed: false, code: "human_control", windowClosesAt };
  }
  if (input.contentType === "template") {
    // `owner` (22-nov-2026): la plantilla «retomar la venta» la manda un asesor a
    // mano, una vez, desde el chat de un cliente que ya le escribió al negocio.
    // No es una campaña: el consentimiento de seguimientos automáticos no aplica.
    // El opt-out y la molestia sí la frenan (arriba), como a todo.
    if (input.requireConsent && !input.customerOptIn && input.actor !== "visit_reminder" && input.actor !== "owner" && input.actor !== "reactivacion") {
      return { allowed: false, code: "consent_required", windowClosesAt };
    }
    return { allowed: true, code: "allowed_template", windowClosesAt };
  }
  if (!windowClosesAt) return { allowed: false, code: "no_customer_window", windowClosesAt };
  if (input.now >= windowClosesAt) return { allowed: false, code: "window_closed", windowClosesAt };
  return { allowed: true, code: "allowed_free_form", windowClosesAt };
}
