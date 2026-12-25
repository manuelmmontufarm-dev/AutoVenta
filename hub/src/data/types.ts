/**
 * Modelo de datos del Hub — espejo de app/src/db/schema.sql.
 *
 * La Parte 2 expone estos mismos shapes desde el Express del bot;
 * el frontend no cambia (ver DataSource en source.ts).
 */

/** Etapas del pipeline = el guion real de venta de Depot Tire. */
export type Etapa =
  | "nuevo"
  | "medida_confirmada"
  | "seleccionando"
  | "cotizacion_enviada"
  | "seguimiento_venta"
  | "ganado"
  | "perdido";

export type Cierre = "ganado" | "perdido" | "sin_respuesta";

export type Atiende = "bot" | "humano";

/**
 * Fases activas del producto entregado. El backend siempre trae todo; estas
 * banderas deciden qué pantallas del hub aparecen. Fase 1 = núcleo (siempre).
 */
export interface PhaseFlags {
  fase2: boolean;
  fase3: boolean;
  /** Fase 4: Oportunidades (seguimientos / recuperación de clientes). */
  fase4: boolean;
}

/**
 * Interruptor global del bot (app/src/services/botPower.ts). Apagado, el bot
 * no contesta ni manda seguimientos; los mensajes siguen entrando al Inbox.
 */
export interface BotPower {
  activo: boolean;
  /** ISO del apagado. null si está encendido o si nunca se encendió. */
  apagadoAt: string | null;
  motivo: string;
}

export type Rol = "cliente" | "bot" | "vendedor";

export const ETAPAS: Etapa[] = [
  "nuevo",
  "medida_confirmada",
  "seleccionando",
  "cotizacion_enviada",
  "seguimiento_venta",
];

export const ETAPA_META: Record<
  Etapa,
  { nombre: string; corto: string; color: string; descripcion: string }
> = {
  nuevo: {
    nombre: "Nuevo",
    corto: "Nuevo",
    color: "var(--etapa-nuevo)",
    descripcion: "Cliente escribió — se le preguntan las medidas",
  },
  medida_confirmada: {
    nombre: "Medida confirmada",
    corto: "Medida",
    color: "var(--etapa-medidas)",
    descripcion: "El cliente confirmó la medida — se preparan opciones reales",
  },
  seleccionando: {
    nombre: "Opciones y comparación",
    corto: "Eligiendo",
    color: "var(--etapa-cotizado)",
    descripcion: "Evalúa marcas, precios y comparaciones de 2–3 modelos",
  },
  cotizacion_enviada: {
    nombre: "Cotización enviada",
    corto: "Cotización",
    color: "var(--etapa-ubicacion)",
    descripcion: "Eligió un modelo y cantidad — PDF final enviado",
  },
  seguimiento_venta: {
    nombre: "Seguimiento hasta venta",
    corto: "Seguimiento",
    color: "var(--etapa-visita)",
    descripcion: "Visita, ubicación, reserva, handoff y seguimiento comercial",
  },
  ganado: {
    nombre: "Ganado",
    corto: "Ganado",
    color: "var(--cierre-ganado)",
    descripcion: "Venta confirmada por el equipo",
  },
  perdido: {
    nombre: "Perdido",
    corto: "Perdido",
    color: "var(--cierre-perdido)",
    descripcion: "El cliente decidió no continuar",
  },
};

// Sin `emoji`: la forma de cada cierre la pone `CierreIcon` desde el sistema de
// iconos (DESIGN.md §5.7). El dato guarda sólo el nombre y el color.
export const CIERRE_META: Record<Cierre, { nombre: string; color: string }> = {
  ganado: { nombre: "Ganado", color: "var(--cierre-ganado)" },
  perdido: { nombre: "Perdido", color: "var(--cierre-perdido)" },
  sin_respuesta: { nombre: "Sin respuesta", color: "var(--cierre-sinresp)" },
};

export interface ItemCotizacion {
  descripcion: string;
  cantidad: number;
  precioUnit: number;
}

export interface Cotizacion {
  numero: number;
  items: ItemCotizacion[];
  subtotal: number;
  iva: number; // 15% Ecuador
  total: number;
  originalTotal?: number;
  discountAmount?: number;
  discountReason?: string;
  discountCondition?: string;
}

export interface LocalAsignado {
  nombre: string;
  direccion: string;
  distanciaKm: number;
}

export interface Ticket {
  id: number;
  telefono: string; // wa_id del cliente
  nombre: string | null;
  estado: "abierto" | "cerrado";
  etapa: Etapa;
  cierre?: Cierre;
  cerradoEn?: string;
  atiende: Atiende;
  medida?: string; // "205/55 R16" — EL dato del negocio
  vehiculo?: string;
  cotizacion?: Cotizacion;
  localAsignado?: LocalAsignado;
  esRecurrente: boolean;
  comprasAnteriores?: number;
  sinLeer: number;
  notas: string[];
  creadoEn: string;
  ultimaActividad: string;
  /** Preview del último mensaje para el inbox (denormalizado, como WhatsApp). */
  ultimoMensaje: string;
  resumen?: string;
  queBusca?: string;
  opcionesComparadas?: unknown[];
  opcionElegida?: string;
  compromisoCliente?: string;
  pickupDate?: string;
  visitDate?: string;
  offerExpiresAt?: string;
  localCercano?: string;
  /** ISO de cuándo el asesor la dejó "para después" en el modo revisión. */
  paraDespues?: string;
  followUpReason?: string;
  customerOptIn?: boolean;
  optedOutAt?: string;
  ventanaCierraEn?: string;
  proximoSeguimiento?: {
    id: number; dueAt: string; status: string; preview: string;
    templateKey: string | null; windowClosesAt: string | null;
  };
  planSeguimientos?: Array<{
    id: number; type: string; channel: string; dueAt: string; status: string;
    preview: string; templateKey: string | null; windowClosesAt: string | null;
    reason?: string | null;
  }>;
  mensajeRecomendadoHumano?: string;
  descuentoActivo?: {
    id: number; amount: number; finalTotal: number; reason: string;
    condition: string; status: string; expiresAt: string | null;
  };
  descuentoPendiente?: { id: number; kind: string; value: number; condition: string };
  historialSeguimientos?: Array<{
    id: number; type: string; status: string; createdAt: string;
    sentAt?: string; deliveredAt?: string; readAt?: string; error?: string;
  }>;
  /**
   * La venta registrada por un vendedor en `/venta` para este ticket (su ciclo
   * vigente). null/ausente = sin registrar: un «ganado» así lo marcó alguien a
   * mano. Contrato `ventaDelTicket` de app/src/services/registroDeVentas.ts.
   */
  ventaRegistrada?: VentaDelTicket | null;
  /**
   * El cliente escribió «ya compré» y el asesor todavía no decidió si compró
   * acá (ganado) o en otro lado (perdido). El bot ya no cierra como ganado solo.
   */
  compraPorConfirmar?: { dijoEn: string; texto: string | null } | null;
  /** Las facturas del ticket (dos compras = un ticket, dos facturas) y lo pagado en total. */
  facturas?: FacturaDelTicket[];
  totalPagado?: number;
  /** Mensajes que escribió una persona del negocio en este ciclo (ni el bot ni las notas). */
  intentos?: number;
  /** Días enteros que el cliente lleva sin contestar; 0 si lo último del chat es suyo. */
  diasSinRespuesta?: number;
  /** El cliente espera a una persona: pidió asesor, o el chat lo lleva alguien y lo último es del cliente. */
  necesitaAsesor?: boolean;
}

export interface VentaDelTicket {
  id: number;
  vendedor: string;
  /** ISO. */
  registradaEn: string;
  factura: string | null;
  /** Lo que pagó el cliente, en dólares. null = pendiente. */
  monto: number | null;
  /** «vendedor» = la registró en /venta; «panel» = se confirmó al cerrar o se completó en el panel. */
  origen: "vendedor" | "panel";
}

/** `/api/hub/registro-venta`: el enlace de los vendedores y el ajuste del negocio. */
export interface RegistroVentaConfig {
  /** `/venta?k=…`: se le suma `&tel=` para abrirlo con el número puesto. */
  enlace: string;
  /**
   * Encendido (por defecto), cerrar como ganado pide «el cliente llegó y
   * compró» y factura + monto, o «completar después».
   */
  confirmarGanado: boolean;
}

/** Lo que el formulario de cierre «ganado» le manda al servidor: siempre factura y monto. */
export interface DatosCierreGanado {
  confirmado: boolean;
  factura: string;
  monto: string;
}

/** Una factura del ticket: el cliente puede comprar dos veces en la misma visita. */
export interface FacturaDelTicket {
  ventaId: number;
  factura: string;
  monto: number | null;
  vendedor: string;
  /** ISO. */
  registradaEn: string;
  origen: "vendedor" | "panel";
}

/**
 * Cómo está la venta de un ticket ganado: «completa» (al menos una factura con
 * monto) o «sin_factura» (un ganado viejo, o un /venta que se quedó en el paso
 * 1). null si el ticket no está ganado. («Factura pendiente» se quitó el 21-nov.)
 */
export type EstadoDeLaVenta = "completa" | "sin_factura";

export const ventaCompleta = (v: Pick<VentaDelTicket, "factura" | "monto"> | null | undefined): boolean =>
  Boolean(v?.factura && v.monto != null);

export function estadoDeLaVenta(t: Pick<Ticket, "cierre" | "ventaRegistrada" | "facturas">): EstadoDeLaVenta | null {
  if (t.cierre !== "ganado") return null;
  const conMonto = (t.facturas ?? []).some((f) => f.monto != null) || ventaCompleta(t.ventaRegistrada);
  return conMonto ? "completa" : "sin_factura";
}

/** El texto corto que acompaña a «Ganado» cuando falta la factura. */
export const DETALLE_VENTA: Record<EstadoDeLaVenta, string | null> = {
  completa: null,
  sin_factura: "sin factura",
};

/** `/api/hub/ventas-pendientes`: lo que falta para que «ganado» sea venta. */
export interface VentasPendientes {
  porConfirmar: Array<{ conversationId: number; nombre: string | null; telefono: string; texto: string | null; dijoEn: string; cotizado: number | null }>;
  /** Ganados sin una factura con monto (viejos, o /venta que se quedó en el paso 1). Los 200 más recientes. */
  sinFactura: Array<{ conversationId: number; cycle: number; nombre: string | null; telefono: string; cerradoEn: string; cotizado: number | null }>;
}

/** El enlace a `/venta` con el número del cliente ya puesto. */
export const enlaceRegistrarVenta = (config: RegistroVentaConfig, telefono: string): string =>
  `${config.enlace}${config.enlace.includes("?") ? "&" : "?"}tel=${encodeURIComponent(telefono)}`;

export type FollowUpBucket = "needs_human" | "closing" | "visita_confirmada" | "attention_now" | "today" | "scheduled" | "commitments" | "window_closed" | "human_review" | "cancelled_failed";

export interface FollowUpCard {
  id: number | null; conversationId: number; cycle: number; type: string | null;
  status: string | null; bucket: FollowUpBucket; customer: string; phone: string;
  stage: Etapa; tireSize: string | null; selectedProductCode: string | null;
  summary: string; lastMessage: string | null; lastAt: string | null; dueAt: string | null;
  windowClosesAt: string | null; preview: string; templateRequired: string | null;
  aiPending: boolean; copySource: string | null;
  alertReason: string | null; assignedTo: "bot" | "human";
  unansweredDays: number; commitment: string | null; visitDate: string | null; pickupDate: string | null;
  campaignId: number | null; campaignTemplateKey: string | null;
  campaignPlan: Array<{ id: number; day: string; dueAt: string; preview: string; templateKey: string; status: string }>;
  importanceLabel: string;
  importanceReason: string;
  discountCondition: string | null;
}

export interface TemplatePlanPreview {
  allowed: boolean;
  reason: string | null;
  template: { template_key: string; template_name: string | null; language: string; preview: string; approval_status: string; configured: boolean } | null;
  days: Array<{ day: number; dueAt: string; templateKey: string; templateName: string; language: string; preview: string }>;
}

/**
 * `clase` la decide el backend (services/alertTaxonomy.ts) y es lo que separa
 * un error de verdad de una señal de negocio:
 *  · conversacion — el bot se rompió dentro del chat. Va al tab Errores.
 *  · tecnico      — falló la plomería. Se muestra sólo con el número: es del
 *                   desarrollador, no una tarea comercial.
 *  · operativo    — no es un error (ventana de 24 h, seguimientos, visitas).
 *                   Ya se ve en Cotizados, Piden asesor o el pipeline.
 */
export type ClaseAlerta = "conversacion" | "tecnico" | "operativo";

export interface BotAlert {
  id: number; conversationId: number; type: string;
  priority: "critical" | "high" | "medium" | "low";
  summary: string; exactReason: string; suggestedAction: string;
  status: string; snoozedUntil: string | null; createdAt: string; customer: string;
  phone: string;
  clase: ClaseAlerta;
  /** Etiqueta corta de la falla técnica. Vacía si no es técnica. */
  etiquetaTecnica: string;
}

export type TipoMensaje = "texto" | "pdf" | "imagen" | "ubicacion";

export interface Mensaje {
  id: number;
  ticketId: number;
  rol: Rol;
  tipo: TipoMensaje;
  contenido: string;
  estado?: string;
  metadata?: Record<string, unknown>;
  /** El archivo del mensaje (foto, audio, video, documento), si lo trae. Se pide por `/api/hub/messages/:id/media`. */
  media?: { kind: "image" | "audio" | "video" | "document" | "sticker"; mime: string; nombre: string };
  hora: string;
}

/** Una acción del panel sobre el ticket y quién la hizo (`/api/hub/tickets/:id/historial`). */
export interface AccionDelHistorial {
  accion: string;
  /** El usuario del panel, el vendedor de /venta, o «clave admin». */
  quien: string;
  /** ISO. */
  at: string;
  detalle: Record<string, unknown>;
}

/**
 * ¿Llega al panel lo que un asesor contesta desde su propio WhatsApp?
 *
 * Meta manda copia de esos mensajes solo si la casilla `message_echoes` está
 * marcada y la firma valida. Cuando no llega, la conversación se ve como un
 * monólogo del cliente y no hay forma de saber si nadie contestó o si sí
 * contestaron y no lo estamos guardando. Esto distingue las dos cosas.
 */
export interface EchoHealth {
  guardados: number;
  ultimoGuardadoEn: string | null;
  descartados: number;
  ultimoDescarteEn: string | null;
  ultimoDescarteMotivo: "sin_app_secret" | "firma_invalida" | null;
}

export interface FeedItem {
  id: number;
  icono: string;
  texto: string;
  hora: string;
  ticketId?: number;
}

export interface HubMetrics {
  /**
   * El mes que el panel está mirando. Todo lo que se acumula (cotizaciones,
   * llegadas al final, piezas, seguimientos, descuentos) cuenta dentro de esa
   * ventana: el tablero arranca de cero cada mes. La base guarda el histórico
   * completo — esto es hasta dónde mira la pantalla, no lo que se borra.
   *
   * `clave` es "YYYY-MM", o `todos` cuando el usuario pidió ver todo.
   */
  periodo?: { clave: string; desde: string; hasta: string; todos: boolean };
  summary: {
    /** Estado de HOY: no cambia con el mes que se esté mirando. */
    abiertos: number;
    enJuego: number;
    /** Del mes: chats que se movieron y plata cotizada dentro de la ventana. */
    conversaciones: number;
    cotizado: number;
    cotizaciones: number;
    ganados: number;
    /** De `ganados`: con al menos una factura con monto… */
    ganadosRegistrados?: number;
    /** …y sin factura (ganados viejos). Las dos suman `ganados`. */
    ganadosSinRegistrar?: number;
    /** Suma de las facturas de esos ganados: un ticket con dos compras suma las dos. */
    facturado?: number;
    /** Hoy: clientes que dijeron «ya compré» y esperan que el asesor decida. */
    porConfirmar?: number;
    vendido: number;
    primeraRespuestaSegundos: number | null;
  };
  daily: Array<{ day: string; value: number }>;
  funnel: Array<{ stage: Etapa; value: number }>;
  deliveries: Array<{ status: string; value: number }>;
  /** Piezas visuales de los últimos 7 días: si una falla, el cliente recibe el texto largo. */
  visualPieces?: Array<{
    piece: "quote" | "comparison" | "options";
    label: string;
    sent: number;
    failed: number;
    renderErrors: number;
  }>;
  /**
   * Llegadas a la última columna. Quién cierra la venta se decide en el local
   * y nadie lo registra, así que esto es lo más cerca de una venta que el
   * sistema mide de verdad: cuántos tickets llegaron a coordinar la visita.
   */
  reachedFinal?: {
    /** Llegadas del mes en curso. */
    total: number;
    cotizados: number;
    cotizadosQueLlegaron: number;
    /** cotizadosQueLlegaron / cotizados, entre 0 y 1. */
    ratio: number;
    abiertosAhora: number;
    ganados: number;
    ganadosRegistrados?: number;
    valor: number;
  };
  replyHours?: Array<{ hour: number; label: string; replies: number }>;
  discounts?: {
    offered: number; wonWith: number; quotedWithout: number; wonWithout: number;
    conversionWith: number; conversionWithout: number; totalDiscount: number;
    avgDaysToWinWith: number | null; avgDaysToWinWithout: number | null;
    avgHoursToReply: number | null;
  };
  inventory: {
    total: number;
    available: number;
    check: number;
    out: number;
    withImage: number;
    imageCoverage: number;
    brands: number;
    source: string | null;
    lastSync: string | null;
  };
  /**
   * Chats que terminaron en una factura de Contífico, cruzados por teléfono en
   * el servidor cada 10 minutos. Es la única «venta» que no depende de que
   * alguien la marque a mano. Recortado al mes elegido por día de factura.
   */
  ventasConfirmadas?: VentasConfirmadas;
  /**
   * Los números que salen de facturas de Contífico y de hechos guardados en la
   * base, nunca del «ganado» marcado a mano. Contrato `MetricasComprobables`:
   * es el mismo tipo, letra por letra, que `app/src/services/metricasComprobables.ts`.
   */
  comprobables?: MetricasComprobables;
  followUps?: {
    scheduled: number;
    sent: number;
    responded: number;
    converted: number;
    cancelled_by_reply: number;
    missed_windows: number;
    opt_outs: number;
    negative: number;
    template_delivered: number;
    template_read: number;
    avg_response_seconds: number | null;
    byStageAndType: Array<{ stage: string; type: string; total: number; sent: number }>;
  };
}

/* ── Contrato de métricas comprobables (plan PLAN-METRICAS-COMPROBABLES, PARTE A) ──
   Copiado EXACTO del servidor. Si cambia, cambia en los dos archivos a la vez. */

export type Franja = "madrugada" | "manana" | "mediodia" | "tarde" | "noche";
// madrugada [00,06) · manana [06,11) · mediodia [11,14) · tarde [14,18) · noche [18,24), hora de Guayaquil

export type GrupoAtencion = "bot" | "bot_y_asesor" | "asesor";
// bot: el asesor escribió 0 o 1 mensajes · asesor: el bot no escribió nada · bot_y_asesor: el resto

export interface MetricasComprobables {
  disponible: boolean;               // false: no hay Contífico o todavía no se leyó
  /**
   * De dónde salen las ventas. «facturas»: el cruce chat ↔ factura de la fuente
   * contable (Contífico o archivo). «registro»: el negocio no tiene sistema
   * contable conectado y las ventas son las de `ventas_registradas` con factura
   * y monto (`/venta` o el ganado del panel); sin detalle de la factura, la
   * parte de la tienda y las facturas de la tienda quedan en cero.
   */
  fuente: "facturas" | "registro";
  /** Solo con fuente «registro»: las ventas DEL PERÍODO, para el detalle plegado. Con «facturas», vacío. */
  registradas: Array<{
    ticketId: number;
    nombre: string | null;
    /** El número del chat (desde el 3-dic-2026; antes no venía). */
    telefono?: string;
    facturas: Array<{ numero: string; dia: string; monto: number; vendedor: string }>;
    total: number;
    dia: string;                     // "YYYY-MM-DD" del primer registro con factura
    grupo: GrupoAtencion;
  }>;
  ultimaSync: string | null;         // ISO
  /** Período del selector (mes o «todos»). */
  periodo: { clave: string; todos: boolean };

  /** Bloque 1 — ventas comprobadas DEL PERÍODO (por día de la primera factura con llantas). */
  ventas: {
    n: number;
    conIva: number;                  // suma de `total` de las facturas de esas ventas
    sinIva: number;                  // suma de `subtotal` de las mismas facturas
    rango: { bajo: number; alto: number }; // IC 95 % exacto de Poisson sobre n (Garwood), 1 decimal
    grupos: Record<GrupoAtencion, { n: number; conIva: number }>;
  };

  /** Bloque 2 — participación en las facturas de llantas de toda la tienda. */
  participacion: {
    periodo: { llantasTienda: number; delBot: number; pct: number }; // pct 0–100, 1 decimal
    /** Últimas 12 semanas (lunes, hora de Guayaquil), de la más vieja a la más nueva, SIEMPRE (no depende del selector). */
    semanas: Array<{
      lunes: string;                 // "YYYY-MM-DD"
      llantasTienda: number;         // facturas FAC no anuladas con al menos una llanta a precio ≥ $25
      delBot: number;                // ventas comprobadas cuya primera factura cae esa semana
      chats: number;                 // conversaciones creadas esa semana
      chatsConAnuncio: number;       // de esas, cuyo primer mensaje del cliente trae metadata.anuncio
      anuncios: "si" | "no" | "sin_dato"; // sin_dato: semana anterior al primer mensaje con metadata.anuncio en la base; si: chatsConAnuncio ≥ 10 y ≥ 30 % de chats
    }>;
  };

  /** Bloque 3 — embudo de la COHORTE: chats creados en el período, hasta la factura (de cualquier fecha). */
  embudo: {
    chats: number;
    conMedida: number;               // conversations.tire_size no vacío
    cotizados: number;               // al menos una fila en quotes
    conDiaDeVisita: number;          // conversations.visit_date no nulo
    compraron: number;               // ventas comprobadas de esos chats
    /** La cohorte todavía no maduró si su chat más nuevo tiene < 14 días. */
    madura: boolean;
    /** Conversión según si acordaron día (cohorte del período). */
    porDia: { conDia: { chats: number; compraron: number }; sinDia: { chats: number; compraron: number } };
  };

  /** Bloque 4 — rezago chat → factura, con TODO el histórico (no depende del selector). */
  rezago: {
    n: number;                       // ventas con las que se calcula
    medianaDias: number | null;
    acumulado: Array<{ dias: 1 | 3 | 7 | 14 | 30 | 60; pct: number }>; // % de ventas con rezago ≤ dias
    /** Ventas esperadas en los próximos 14 días de chats ya abiertos que aún no compraron. */
    porLlegar: { esperado: number; bajo: number; alto: number; chatsVivos: number };
  };

  /** Bloque 5 — cuándo, con TODO el histórico (no depende del selector). */
  cuando: {
    ventasTotales: number;
    suficiente: boolean;             // ventasTotales ≥ 40 (≥ 5 esperadas por celda en 7 días + margen)
    escribenPorFranja: Array<{ franja: Franja; chats: number; ventas: number }>;  // por hora de creación del chat
    escribenPorDia: Array<{ dia: 0 | 1 | 2 | 3 | 4 | 5 | 6; chats: number; ventas: number }>; // 0 = domingo
    facturanPorFranja: Array<{ franja: Franja; bot: number; tienda: number }>;    // por hora_emision de la factura
    facturanPorDia: Array<{ dia: 0 | 1 | 2 | 3 | 4 | 5 | 6; bot: number; tienda: number }>;
  };
}

export interface VentaConfirmada {
  ticketId: number;
  nombre: string | null;
  telefono: string;
  /** Razón social de la factura: a veces es la empresa o un familiar. */
  cliente: string;
  facturas: Array<{ documento: string; dia: string; total: number; local: string }>;
  total: number;
  /** "YYYY-MM-DD" de la primera factura con llantas. */
  dia: string;
  llantas: string;
  atendio: "bot" | "asesor";
  /** Bot solo / bot + asesor / solo asesor (el bot no escribió nada). */
  grupo?: GrupoAtencion;
  cotizado: boolean;
}

export interface VentasConfirmadas {
  /** false cuando el servidor no tiene Contífico configurado. */
  disponible: boolean;
  ultimaSync?: string | null;
  sincronizando?: boolean;
  error?: string | null;
  ultimaFactura?: string | null;
  /** Qué se leyó de Contífico: para ver de una si la llave trae pocas facturas. */
  lectura?: {
    paginas: number;
    documentos: number;
    facturas: number;
    conTelefono: number;
    primerDia: string | null;
    ultimoDia: string | null;
    llave: "facturas" | "catalogo";
  } | null;
  ventas?: number;
  monto?: number;
  delBot?: { ventas: number; monto: number };
  delAsesor?: { ventas: number; monto: number };
  detalle?: VentaConfirmada[];
  descartes?: Array<{
    ticketId: number;
    nombre: string | null;
    telefono: string;
    cliente: string;
    total: number;
    dia: string;
    motivo: "antes_del_chat" | "sin_llantas" | "solo_saludo";
  }>;
}

/** Clave del período que significa "sin recorte": todo el histórico. */
export const TODOS = "todos";

/** Un mes que tiene algo que mostrar, para el selector del panel. */
export interface MesDisponible {
  /** "YYYY-MM". */
  clave: string;
  /** Conversaciones que empezaron ese mes. */
  conversaciones: number;
}

/**
 * Los 2 locales de Depot, SOLO como datos del mock (`data/mock/fixtures.ts`).
 * El panel real ya no los lee: el negocio, sus locales y sus marcas salen de
 * `GET /api/negocio` (`data/negocio.ts`), para que el panel de otro cliente no
 * muestre los de Depot.
 */
export const LOCALES = [
  {
    nombre: "Depot Tire Cumbayá",
    direccion: "C.C. La del Establo y Av. Oswaldo Guayasamín, Cumbayá",
    lat: -0.198,
    lng: -78.43,
  },
  {
    nombre: "Depot Tire Quito Sur",
    direccion: "Galo Molina y Av. Alonso de Angulo",
    lat: -0.2487128,
    lng: -78.5296804,
  },
] as const;

/** Marcas de Depot, solo para el mock (ver `LOCALES`). */
export const MARCAS = ["Kenda", "Sunoco", "Eurolub", "Falken"] as const;

export const IVA = 0.15;

/**
 * Quién llegó al final del tablero. El kanban solo muestra dónde está cada
 * ticket hoy, así que el que llegó a la última columna y se cerró desaparecía
 * sin dejar rastro; esto lo recupera del historial de etapas, por día.
 */
export interface FinalStageTicket {
  id: number;
  /** Ciclo de venta: un mismo cliente puede llegar al final más de una vez. */
  cycle: number;
  nombre: string | null;
  telefono: string;
  medida: string | null;
  etapa: Etapa;
  /** null = llegó al final y sigue abierto, sin cerrar todavía. */
  cierre: "ganado" | "perdido" | null;
  abierto: boolean;
  cotizacion: number | null;
  /** ISO del momento en que tocó la última columna por primera vez. */
  llegoEn: string;
  /** La venta de ese ciclo: completa, con la factura pendiente, o null (sin registrar). */
  venta?: "completa" | null;
}

export interface FinalStageDay {
  /** YYYY-MM-DD en hora de Guayaquil. */
  day: string;
  tickets: FinalStageTicket[];
}

export interface FinalStage {
  total: number;
  ganados: number;
  /** De `ganados`, los que tienen factura. El resto, sin factura. */
  ganadosRegistrados?: number;
  days: FinalStageDay[];
}

/** Uso de IA en un periodo (día, semana, mes) valorado en dólares. */
export interface UsoTokens {
  inputTokens: number;
  cachedInputTokens: number;
  outputTokens: number;
  runs: number;
  usd: number;
  usdConIva: number;
}

/** Un mes de la cuenta: tokens + IVA + mantenimiento, con su vencimiento. */
export interface MesFacturado {
  period: string;
  desde: string;
  hasta: string;
  uso: UsoTokens;
  ivaTokens: number;
  /** ISD que paga el dueño por la IA (solo con IA incluida). */
  isdTokens?: number;
  /** La IA no entra en el total: es costo del dueño. */
  iaIncluida?: boolean;
  mantenimiento: number;
  ivaMantenimiento: number;
  total: number;
  /** YYYY-MM-DD: primer viernes del mes siguiente. */
  vence: string;
  enCurso: boolean;
  pagado: boolean;
  pagadoEl: string | null;
}

export interface Billing {
  hoy: UsoTokens;
  semana: UsoTokens;
  mes: UsoTokens;
  ivaPorc: number;
  isdPorc?: number;
  /** IA incluida en la mensualidad: el consumo es dato solo del dueño. */
  iaIncluida?: boolean;
  /** false = cuenta sin IA (la ve el cliente); true = con IA (el dueño o sin IA incluida). */
  verIa?: boolean;
  mantenimiento: number;
  inicioServicio: string;
  meses: MesFacturado[];
}

// ── Para cerrar (contrato idéntico a app/src/domain/paraCerrar.ts) ────────

/** caliente = viene; ultima = escribir hoy; fria = ya no viene (medido contra Contífico). */
export type Temperatura = "caliente" | "ultima" | "fria";
export type Reloj = "fecha" | "silencio";

/** Curva de llegada (contrato idéntico a app/src/domain/llegada.ts). */
export interface CurvaLlegada {
  n: number;
  compradores: number;
  antes: number;
  mismoDia: number;
  despues: number;
  despuesPorDia: Record<string, number>;
  curva: Array<{ k: number; quedaban: number; compraron: number; probabilidad: number }>;
  corteMedido: number;
  corte: number;
  suficiente: boolean;
}

export interface EstadisticaLlegada {
  fecha: CurvaLlegada;
  silencio: CurvaLlegada;
  calculada: string;
  ultimaFactura: string | null;
}

export interface ClienteParaCerrar {
  ticketId: number;
  /** Lo atiende un asesor: va primero y con la marca. */
  atiendeAsesor?: boolean;
  nombre: string | null;
  telefono: string;
  medida: string | null;
  llantas: string;
  total: number;
  local: string;
  visita: string | null;
  visitaHora: string | null;
  compromiso: string | null;
  ultimoCliente: string | null;
  /** Le habían escrito, no contestaba, y volvió a escribir. */
  volvio: boolean;
  /** false = pasaron 24 h desde su último mensaje: solo plantilla. */
  ventanaAbierta: boolean;
  temperatura: Temperatura;
  reloj: Reloj;
  dias: number;
  probabilidad: number;
  puntaje: number;
}

export interface ClienteEmpujando {
  ticketId: number;
  atiendeAsesor?: boolean;
  nombre: string | null;
  telefono: string;
  medida: string | null;
  llantas: string;
  total: number;
  local: string;
  ultimoAsesor: string;
  visita: string | null;
  visitaHora: string | null;
  seArchivaEn: number;
  temperatura: Temperatura;
  reloj: Reloj;
  dias: number;
  probabilidad: number;
}

export interface ClienteArchivado {
  ticketId: number;
  nombre: string | null;
  telefono: string;
  medida: string | null;
  llantas: string;
  total: number;
  local: string;
  ultimoTexto: string | null;
  sacado: boolean;
}

export interface ClientePospuesto {
  ticketId: number;
  atiendeAsesor?: boolean;
  nombre: string | null;
  telefono: string;
  medida: string | null;
  llantas: string;
  total: number;
  local: string;
  /** Cuándo vuelve a la lista (ISO). */
  hasta: string;
  pospuestoEn: string | null;
}

export interface ParaCerrar {
  tope: number;
  contactadosHoy: number;
  paraCerrar: ClienteParaCerrar[];
  empujando: ClienteEmpujando[];
  archivo: ClienteArchivado[];
  pospuestos: number;
  /** Puede faltar si el servidor todavía es el de antes. */
  pospuestosLista?: ClientePospuesto[];
  compraron: number;
  estadistica: EstadisticaLlegada;
}

export type AccionParaCerrar =
  | { accion: "sacar" }
  | { accion: "devolver" }
  | { accion: "posponer"; hasta: string }
  | { accion: "no_posponer" }
  | { accion: "revivir" }
  | { accion: "no_revivir" };
