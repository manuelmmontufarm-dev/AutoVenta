import type { AccionDelHistorial, Atiende, Billing, DatosCierreGanado, RegistroVentaConfig, VentasPendientes, BotAlert, BotPower, Cierre, EchoHealth, Etapa, FeedItem, FinalStage, FollowUpCard, HubMetrics, MesDisponible, Mensaje, PhaseFlags, Rol, TemplatePlanPreview, Ticket } from "./types";

/**
 * El contrato entre la UI y los datos. Parte 1: MockSource (fixtures + simulador).
 * Parte 2: RealSource = fetch + SSE contra el Express del bot. La UI no cambia.
 */

export type SourceEvent =
  | { tipo: "sync" } // tickets o feed cambiaron → la UI refresca snapshots
  | { tipo: "clave-invalida" } // el gate de admin rechazó la clave guardada
  | { tipo: "mensaje"; ticketId: number }
  | { tipo: "typing"; ticketId: number; rol: Rol; activo: boolean }
  | { tipo: "toast"; icono: string; titulo: string; cuerpo?: string; ticketId?: number }
  | { tipo: "celebracion"; ticketId: number };

export interface DataSource {
  /** `mes` ("YYYY-MM" o "todos") recorta el tablero; sin él, todos los tickets. */
  listTickets(mes?: string | null): Promise<Ticket[]>;
  /** Un ticket suelto: el listado corta en 500 y los enlaces apuntan más atrás. */
  getTicket(ticketId: number): Promise<Ticket | null>;
  getMensajes(ticketId: number): Promise<Mensaje[]>;
  /** Si las respuestas del asesor desde WhatsApp están entrando al panel. */
  getEchoHealth(): Promise<EchoHealth>;
  getFeed(): Promise<FeedItem[]>;
  /** Los números del mes pedido; sin `mes`, el mes en curso (el panel se reinicia el día 1). */
  getMetrics(mes?: string | null): Promise<HubMetrics>;
  /** Los meses que tienen datos, para el selector del panel. */
  listPeriods(): Promise<MesDisponible[]>;
  /** Quién llegó a la última columna del tablero, agrupado por día, en el mes pedido. */
  getFinalStage(mes?: string | null): Promise<FinalStage>;
  /** Cuenta de tokens y facturación mensual del servicio. */
  getBilling(ownerKey?: string): Promise<Billing>;
  /** Marca un mes como pagado; solo funciona con la clave de dueño. */
  setBillingPaid(period: string, paid: boolean, ownerKey: string): Promise<Billing>;
  listFollowUps(): Promise<FollowUpCard[]>;
  listAlerts(): Promise<BotAlert[]>;
  followUpAction(id: number, action: "send" | "cancel" | "edit" | "generate", preview?: string): Promise<void>;
  alertAction(id: number, action: "resolve" | "snooze" | "take"): Promise<void>;
  moverEtapa(ticketId: number, etapa: Etapa): Promise<void>;
  /** `venta`: lo que pide el cierre «ganado» (confirmación + factura y monto, o completar después). */
  cerrar(ticketId: number, cierre: Cierre, nota?: string, venta?: DatosCierreGanado): Promise<void>;
  /** Añade una factura a un ganado: la primera de uno viejo u otra compra más. `cycle` solo para un ciclo anterior. */
  agregarFactura(ticketId: number, factura: string, monto: string, cycle?: number): Promise<void>;
  getVentasPendientes(): Promise<VentasPendientes>;
  /** Quién hizo qué en el ticket, lo más nuevo primero. */
  getHistorial(ticketId: number): Promise<AccionDelHistorial[]>;
  reabrir(ticketId: number): Promise<void>;
  /** Deshace un «Vendido»: vuelve a la etapa de antes, en la misma visita, y la venta deja de contarse. */
  deshacerVenta(ticketId: number): Promise<void>;
  setAtiende(ticketId: number, atiende: Atiende): Promise<void>;
  /** Pin "para después" del modo revisión: prioridad visible en Oportunidades. */
  marcarParaDespues(ticketId: number, enabled: boolean): Promise<void>;
  enviarMensaje(ticketId: number, texto: string): Promise<void>; // como vendedor
  crearDescuento(ticketId: number, prompt: string, deliveryMode: "now" | "next_message"): Promise<{ sent: boolean; message: string; warning?: string; pending?: boolean }>;
  getTemplatePlan(ticketId: number): Promise<TemplatePlanPreview>;
  authorizeTemplatePlan(ticketId: number): Promise<TemplatePlanPreview>;
  agregarNota(ticketId: number, texto: string): Promise<void>;
  marcarLeido(ticketId: number): Promise<void>;
  /** Fases activas del producto (para decidir qué pantallas muestra el hub). */
  getPhases(): Promise<PhaseFlags>;
  /** Interruptor global: si el bot está contestando o está apagado. */
  getBotPower(): Promise<BotPower>;
  setBotPower(activo: boolean, motivo?: string, confirmarFaltantes?: boolean): Promise<BotPower>;
  /** Enlace de `/venta` para «Registrar venta» y el interruptor «ganado exige la venta registrada». */
  getRegistroVenta(): Promise<RegistroVentaConfig>;
  setRegistroVenta(confirmarGanado: boolean): Promise<RegistroVentaConfig>;
  subscribe(listener: (ev: SourceEvent) => void): () => void;
}
