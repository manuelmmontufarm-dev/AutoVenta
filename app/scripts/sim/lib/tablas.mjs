/**
 * Qué tabla es CONFIGURACIÓN y qué tabla es DATOS de conversación.
 *
 * El simulador copia la configuración de producción (para portarse igual) y no
 * copia los datos (para no arrastrar clientes reales a una base de pruebas).
 * La lista vive acá, y no dentro de `sim.mjs`, para que la prueba de deriva
 * (`test/simuladorFidelidad.test.ts`) pueda leer la MISMA lista que usa el
 * simulador: dos listas separadas se desincronizan el día que nadie mira.
 *
 * Si agregás una tabla al esquema, tenés que ponerla en una de las dos. La
 * prueba falla hasta que lo hagas — a propósito: una tabla de configuración
 * nueva que el simulador no copia es fidelidad que se pierde en silencio.
 */

/** Se copia de producción: define CÓMO se comporta el bot. */
export const TABLAS_CONFIG = [
  "settings",
  // Lo que el bot aprendió investigando medidas por vehículo: define qué
  // contesta, así que el simulador la copia de producción (solo lectura).
  "vehicle_fitment_learned",
  "stage_prompt_versions",
  "benefits",
  "brand_profiles",
  "product_media",
  "advisors",
  "follow_up_templates",
  "follow_up_policies",
  "pending_discount_rules",
  // Promociones que el negocio arma en el panel (24-nov-2026): cambian el
  // precio que cotiza el bot, así que el simulador las copia.
  "promociones",
  // Lo que Neumo está probando (25-dic-2026): cambia los textos que manda el bot.
  "neumo_pruebas",
];

/** NO se copia: son clientes, conversaciones y su rastro. */
export const TABLAS_DATOS = [
  // Avisos en la app (22-nov): los teléfonos suscritos y las claves de firma son de cada servicio.
  // Fotos, audios y archivos del chat (23-nov): son datos de las conversaciones.
  "message_media",
  "push_subscriptions",
  // Avisos a soporte (24-nov-2026): incidentes abiertos, avisos enviados y el
  // saldo anotado son de cada servicio. Un incidente de producción no puede
  // aparecer abierto en una base de pruebas.
  "incidentes_del_bot",
  "avisos_a_soporte",
  "saldo_de_ia",
  "casos_sin_asesor",              // de qué chats sin respuesta de un asesor ya se avisó (22-dic-2026)
  "push_keys",
  "conversations",
  "messages",
  "message_status_events",
  "conversation_notes",
  "conversation_summaries",
  "stage_transitions",
  "ai_runs",
  "audit_events",
  "quotes",
  "quote_artifacts",
  "funnel_events",
  "bot_alerts",
  "guardian_reviews",
  "discount_offers",
  "confirmation_coupons",
  "customer_consents",
  "follow_up_jobs",
  "follow_up_attempts",
  "follow_up_campaigns",
  "advisor_notifications",
  "recordatorios_visita",          // recordatorio de visita y «no llegó» enviados (19-nov-2026)
  "neumo_exposiciones", "neumo_revisiones", "neumo_hallazgos", "neumo_diario", "neumo_gasto", // lo que Neumo leyó y midió (25-dic-2026)
  "reactivaciones_automaticas",   // a quién le escribió solo el bot para reactivarlo (checklist v3, 24-dic-2026)
  "sales_history",
  "facturas_importadas",
  "ventas_registradas",            // ventas que el vendedor registra a mano en /venta (20-nov-2026)
  "billing_months",
  "schema_migrations",
  "hub_sessions",
];
