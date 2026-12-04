import type { DataSource, SourceEvent } from "./source";
import type {
  Atiende,
  Billing,
  Cierre,
  EchoHealth,
  Etapa,
  FeedItem,
  FinalStage,
  HubMetrics,
  Mensaje,
  PhaseFlags,
  MesDisponible,
  Ticket,
  TemplatePlanPreview,
  FollowUpCard,
  BotAlert,
  BotPower,
  AccionDelHistorial,
  DatosCierreGanado,
  RegistroVentaConfig,
  VentasPendientes,
} from "./types";

const ADMIN_KEY_STORAGE = "autoventa_admin_key";
const SESSION_STORAGE = "autoventa_session_v1";

export function getStoredAdminKey(): string {
  return window.localStorage.getItem(ADMIN_KEY_STORAGE) ?? "";
}

export function saveStoredAdminKey(value: string): void {
  const key = value.trim();
  if (key) window.localStorage.setItem(ADMIN_KEY_STORAGE, key);
  else window.localStorage.removeItem(ADMIN_KEY_STORAGE);
}

// ── Sesión (usuario + permisos) ──────────────────────────────────────────────

export type RolUsuario = "admin" | "asesor";

export interface UsuarioSesion {
  id: string;
  nombre: string;
  rol: RolUsuario;
}

/**
 * Qué puede ver este usuario. Hoy el servidor manda todo en `true`; las
 * pantallas ya pueden leerlo para el día que se diferencie de verdad.
 */
export interface Permisos {
  verInbox: boolean;
  verKanban: boolean;
  verOportunidades: boolean;
  verMetricas: boolean;
  verFinanzas: boolean;
  usarCotizador: boolean;
  verAjustes: boolean;
  verErrores: boolean;
  /** La pestaña «Validar» (números de compradores). Nace apagado. */
  validarNumeros: boolean;
  /** Ver la marca hermana desde este panel (el selector de arriba). Lo da soporte. */
  verOtraMarca: boolean;
}

export interface Sesion {
  token: string;
  user: UsuarioSesion;
  permisos: Permisos;
}

/** Permisos de respaldo mientras no hay sesión (entrada por clave cruda). */
export const PERMISOS_ABIERTOS: Permisos = {
  verInbox: true,
  verKanban: true,
  verOportunidades: true,
  verMetricas: true,
  verFinanzas: true,
  usarCotizador: true,
  verAjustes: true,
  verErrores: true,
  validarNumeros: false,
  verOtraMarca: false,
};

export function getSesion(): Sesion | null {
  try {
    const crudo = window.localStorage.getItem(SESSION_STORAGE);
    if (!crudo) return null;
    const s = JSON.parse(crudo) as Partial<Sesion>;
    if (!s.token || !s.user?.id) return null;
    return {
      token: s.token,
      user: s.user as UsuarioSesion,
      permisos: { ...PERMISOS_ABIERTOS, ...(s.permisos ?? {}) },
    };
  } catch {
    return null;
  }
}

export function guardarSesion(sesion: Sesion): void {
  window.localStorage.setItem(SESSION_STORAGE, JSON.stringify(sesion));
}

export function cerrarSesion(): void {
  window.localStorage.removeItem(SESSION_STORAGE);
}

/**
 * Con qué se autentica cada petición del hub.
 *
 * La sesión manda; la clave cruda sigue valiendo mientras el usuario no haya
 * entrado ni una vez (migración: quien ya tenía el hub abierto no se encuentra
 * con la puerta cerrada al desplegar esto).
 */
export function authHeaders(): Record<string, string> {
  const sesion = getSesion();
  if (sesion) return { Authorization: `Bearer ${sesion.token}` };
  const key = getStoredAdminKey();
  return key ? { "x-admin-key": key } : {};
}

export interface UsuarioDisponible {
  id: string;
  nombre: string;
  rol: RolUsuario;
  /** true = cuenta nueva: su primer ingreso es crear clave + dejar email. */
  pendiente?: boolean;
}

/** Lista para el desplegable del login. Ruta pública: no necesita clave. */
export async function listarUsuarios(): Promise<UsuarioDisponible[]> {
  const r = await fetch("/api/auth/users", { signal: AbortSignal.timeout?.(12_000) });
  if (!r.ok) throw new Error(`El servidor respondió ${r.status}`);
  const data = (await r.json()) as { users?: UsuarioDisponible[] };
  return data.users ?? [];
}

export type ResultadoLogin =
  | { estado: "dentro"; sesion: Sesion }
  | { estado: "rechazado"; mensaje: string }
  /** Cuenta nueva sin clave: toca el formulario de activación. */
  | { estado: "activar"; mensaje: string }
  | { estado: "sin-conexion"; mensaje: string };

/** Entra con usuario + clave y deja la sesión guardada en este navegador. */
export async function iniciarSesion(userId: string, pin: string): Promise<ResultadoLogin> {
  if (!userId) return { estado: "rechazado", mensaje: "Elige tu usuario." };
  if (!pin.trim()) return { estado: "rechazado", mensaje: "Escribe la clave." };
  try {
    const r = await fetch("/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ userId, pin }),
    });
    const data = (await r.json().catch(() => ({}))) as Partial<Sesion> & { error?: string; code?: string };
    if (r.status === 401) {
      return { estado: "rechazado", mensaje: data.error ?? "Usuario o clave incorrectos." };
    }
    if (r.status === 403 && data.code === "activacion_requerida") {
      return { estado: "activar", mensaje: data.error ?? "Primera vez: crea tu clave." };
    }
    if (!r.ok || !data.token || !data.user) {
      return {
        estado: "sin-conexion",
        mensaje: data.error ?? `El servidor respondió ${r.status}.`,
      };
    }
    const sesion: Sesion = {
      token: data.token,
      user: data.user as UsuarioSesion,
      permisos: { ...PERMISOS_ABIERTOS, ...(data.permisos ?? {}) },
    };
    guardarSesion(sesion);
    // La clave cruda deja de hacer falta en cuanto hay sesión: dejarla ahí solo
    // sería un segundo camino de entrada que nadie recuerda haber abierto.
    saveStoredAdminKey("");
    return { estado: "dentro", sesion };
  } catch (error) {
    return {
      estado: "sin-conexion",
      mensaje: error instanceof Error ? error.message : "No se pudo contactar el servidor.",
    };
  }
}

/**
 * Primer ingreso de una cuenta nueva: crea su clave y deja su email (para
 * avisos del bot y recuperación — nada promocional). Si sale bien, la sesión
 * queda abierta igual que con el login.
 */
export async function activarCuenta(userId: string, email: string, pin: string, invitacion?: string): Promise<ResultadoLogin> {
  try {
    const r = await fetch("/api/auth/activate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(invitacion ? { userId, email, pin, invitacion } : { userId, email, pin }),
    });
    const data = (await r.json().catch(() => ({}))) as Partial<Sesion> & { error?: string };
    if (!r.ok || !data.token || !data.user) {
      return { estado: "rechazado", mensaje: data.error ?? `El servidor respondió ${r.status}.` };
    }
    const sesion: Sesion = {
      token: data.token,
      user: data.user as UsuarioSesion,
      permisos: { ...PERMISOS_ABIERTOS, ...(data.permisos ?? {}) },
    };
    guardarSesion(sesion);
    saveStoredAdminKey("");
    return { estado: "dentro", sesion };
  } catch (error) {
    return {
      estado: "sin-conexion",
      mensaje: error instanceof Error ? error.message : "No se pudo contactar el servidor.",
    };
  }
}

/**
 * Error de clave (401/503 del gate de admin). Se distingue de un fallo de red
 * para que la UI pueda decir "la clave está mal" en vez de "algo falló".
 */
export class AdminKeyError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AdminKeyError";
  }
}

export type ResultadoConexion =
  | { estado: "conectada"; negocio: string; phases: PhaseFlags; fase: 1 | 2 | 3 | 4 }
  | { estado: "clave-invalida"; mensaje: string }
  | { estado: "sin-conexion"; mensaje: string };

/**
 * Prueba una clave contra el servidor SIN guardarla. Devuelve además la fase
 * activa, que es lo que el dueño necesita ver para saber que quedó bien.
 */
export async function probarClaveAdmin(value: string): Promise<ResultadoConexion> {
  const key = value.trim();
  if (!key) {
    return { estado: "clave-invalida", mensaje: "Escribe la clave antes de conectar." };
  }
  const headers = { "Content-Type": "application/json", "x-admin-key": key };
  try {
    const [status, phases] = await Promise.all([
      fetch("/api/status", { headers }),
      fetch("/api/phases", { headers }),
    ]);
    if (status.status === 401 || phases.status === 401) {
      return {
        estado: "clave-invalida",
        mensaje: "El servidor rechazó esta clave.",
      };
    }
    if (status.status === 503 || phases.status === 503) {
      return {
        estado: "sin-conexion",
        mensaje: "Este servidor no tiene ADMIN_KEY configurada todavía.",
      };
    }
    if (!status.ok || !phases.ok) {
      return {
        estado: "sin-conexion",
        mensaje: `El servidor respondió ${status.ok ? phases.status : status.status}.`,
      };
    }
    const negocio = ((await status.json()) as { negocio?: string }).negocio;
    const flags = ((await phases.json()) as { phases: PhaseFlags }).phases;
    return {
      estado: "conectada",
      negocio: negocio ?? "Cuenta activa",
      phases: flags,
      fase: flags.fase4 ? 4 : flags.fase3 ? 3 : flags.fase2 ? 2 : 1,
    };
  } catch (error) {
    return {
      estado: "sin-conexion",
      mensaje:
        error instanceof Error
          ? error.message
          : "No se pudo contactar el servidor.",
    };
  }
}

/** `?mes=…` solo cuando hay mes: sin él, el servidor decide (el mes en curso). */
function query(mes?: string | null): string {
  return mes ? `?mes=${encodeURIComponent(mes)}` : "";
}

export class RealSource implements DataSource {
  private listeners = new Set<(event: SourceEvent) => void>();
  private controller: AbortController | null = null;

  async listTickets(mes?: string | null): Promise<Ticket[]> {
    return (await this.request<{ tickets: Ticket[] }>(`/api/hub/tickets${query(mes)}`)).tickets;
  }

  async listPeriods(): Promise<MesDisponible[]> {
    return (await this.request<{ periods: MesDisponible[] }>("/api/hub/periods")).periods;
  }

  async getTicket(ticketId: number): Promise<Ticket | null> {
    try {
      return (await this.request<{ ticket: Ticket }>(`/api/hub/tickets/${ticketId}`)).ticket;
    } catch (error) {
      if (error instanceof AdminKeyError) throw error;
      return null;
    }
  }

  async getEchoHealth(): Promise<EchoHealth> {
    return (await this.request<{ echoHealth: EchoHealth }>("/api/hub/echo-health")).echoHealth;
  }

  async getMensajes(ticketId: number): Promise<Mensaje[]> {
    return (
      await this.request<{ messages: Mensaje[] }>(
        `/api/hub/tickets/${ticketId}/messages`,
      )
    ).messages;
  }

  async getFeed(): Promise<FeedItem[]> {
    return (await this.request<{ feed: FeedItem[] }>("/api/hub/feed")).feed;
  }

  async getMetrics(mes?: string | null): Promise<HubMetrics> {
    return (await this.request<{ metrics: HubMetrics }>(`/api/hub/metrics${query(mes)}`)).metrics;
  }

  async getFinalStage(mes?: string | null): Promise<FinalStage> {
    return (await this.request<{ finalStage: FinalStage }>(`/api/hub/final-stage${query(mes)}`)).finalStage;
  }

  async getBilling(ownerKey?: string): Promise<Billing> {
    return (
      await this.request<{ billing: Billing }>("/api/hub/billing", ownerKey ? { headers: { "x-owner-key": ownerKey } } : undefined)
    ).billing;
  }

  async setBillingPaid(period: string, paid: boolean, ownerKey: string): Promise<Billing> {
    return (
      await this.request<{ billing: Billing }>(`/api/hub/billing/${period}/pay`, {
        method: "POST",
        body: JSON.stringify({ paid }),
        headers: { "x-owner-key": ownerKey },
      })
    ).billing;
  }

  async listFollowUps(): Promise<FollowUpCard[]> {
    return (await this.request<{ followUps: FollowUpCard[] }>("/api/hub/follow-ups")).followUps;
  }

  async listAlerts(): Promise<BotAlert[]> {
    return (await this.request<{ alerts: BotAlert[] }>("/api/hub/alerts")).alerts;
  }

  async followUpAction(id: number, action: "send" | "cancel" | "edit" | "generate", preview?: string): Promise<void> {
    if (action === "cancel") {
      await this.request(`/api/hub/follow-ups/${id}`, { method: "DELETE" });
    } else if (action === "edit") {
      await this.request(`/api/hub/follow-ups/${id}`, { method: "PATCH", body: JSON.stringify({ preview }) });
    } else if (action === "generate") {
      await this.request(`/api/hub/follow-ups/${id}/generate`, { method: "POST", body: "{}" });
    } else {
      await this.request(`/api/hub/follow-ups/${id}/send-now`, { method: "POST", body: "{}" });
    }
  }

  async alertAction(id: number, action: "resolve" | "snooze" | "take"): Promise<void> {
    await this.request(`/api/hub/alerts/${id}/action`, { method: "POST", body: JSON.stringify({ action }) });
  }

  async moverEtapa(ticketId: number, etapa: Etapa): Promise<void> {
    await this.request(`/api/hub/tickets/${ticketId}/stage`, {
      method: "PATCH",
      body: JSON.stringify({ stage: etapa }),
    });
  }

  async cerrar(ticketId: number, cierre: Cierre, nota?: string, venta?: DatosCierreGanado): Promise<void> {
    await this.request(`/api/hub/tickets/${ticketId}/close`, {
      method: "POST",
      body: JSON.stringify({ closure: cierre, note: nota, ...(venta ?? {}) }),
    });
  }

  async agregarFactura(ticketId: number, factura: string, monto: string, cycle?: number): Promise<void> {
    await this.request(`/api/hub/tickets/${ticketId}/facturas`, {
      method: "POST",
      body: JSON.stringify({ factura, monto, cycle }),
    });
  }

  async getHistorial(ticketId: number): Promise<AccionDelHistorial[]> {
    return (await this.request<{ historial: AccionDelHistorial[] }>(`/api/hub/tickets/${ticketId}/historial`)).historial;
  }

  async getVentasPendientes(): Promise<VentasPendientes> {
    return (await this.request<{ pendientes: VentasPendientes }>("/api/hub/ventas-pendientes")).pendientes;
  }

  async deshacerVenta(ticketId: number): Promise<void> {
    await this.request(`/api/hub/tickets/${ticketId}/deshacer-venta`, {
      method: "POST",
      body: "{}",
    });
  }

  async reabrir(ticketId: number): Promise<void> {
    await this.request(`/api/hub/tickets/${ticketId}/reopen`, {
      method: "POST",
      body: "{}",
    });
  }

  async setAtiende(ticketId: number, atiende: Atiende): Promise<void> {
    await this.request(`/api/hub/tickets/${ticketId}/assignee`, {
      method: "PATCH",
      body: JSON.stringify({
        assignedTo: atiende === "humano" ? "human" : "bot",
      }),
    });
  }

  async marcarParaDespues(ticketId: number, enabled: boolean): Promise<void> {
    await this.request(`/api/hub/tickets/${ticketId}/review-later`, {
      method: "PATCH",
      body: JSON.stringify({ enabled }),
    });
  }

  async enviarMensaje(ticketId: number, texto: string): Promise<void> {
    await this.request(`/api/conversations/${ticketId}/send`, {
      method: "POST",
      body: JSON.stringify({ text: texto }),
    });
  }

  async crearDescuento(ticketId: number, prompt: string, deliveryMode: "now" | "next_message"): Promise<{ sent: boolean; message: string; warning?: string; pending?: boolean }> {
    return this.request(`/api/hub/tickets/${ticketId}/discount-offers`, {
      method: "POST", body: JSON.stringify({ prompt, deliveryMode }),
    });
  }

  async getTemplatePlan(ticketId: number): Promise<TemplatePlanPreview> {
    return (await this.request<{ plan: TemplatePlanPreview }>(`/api/hub/tickets/${ticketId}/template-plan`)).plan;
  }

  async authorizeTemplatePlan(ticketId: number): Promise<TemplatePlanPreview> {
    return (await this.request<{ plan: TemplatePlanPreview }>(`/api/hub/tickets/${ticketId}/template-plan`, { method: "POST", body: "{}" })).plan;
  }

  async agregarNota(ticketId: number, texto: string): Promise<void> {
    await this.request(`/api/hub/tickets/${ticketId}/notes`, {
      method: "POST",
      body: JSON.stringify({ content: texto }),
    });
  }

  async marcarLeido(ticketId: number): Promise<void> {
    await this.request(`/api/hub/tickets/${ticketId}/read`, {
      method: "POST",
      body: "{}",
    });
  }

  async getPhases(): Promise<PhaseFlags> {
    return (await this.request<{ phases: PhaseFlags }>("/api/phases")).phases;
  }

  async getRegistroVenta(): Promise<RegistroVentaConfig> {
    const r = await this.request<RegistroVentaConfig & { ok: true }>("/api/hub/registro-venta");
    return { enlace: r.enlace, confirmarGanado: r.confirmarGanado };
  }

  async setRegistroVenta(confirmarGanado: boolean): Promise<RegistroVentaConfig> {
    const r = await this.request<RegistroVentaConfig & { ok: true }>("/api/hub/registro-venta", {
      method: "PUT",
      body: JSON.stringify({ confirmarGanado }),
    });
    return { enlace: r.enlace, confirmarGanado: r.confirmarGanado };
  }

  async getBotPower(): Promise<BotPower> {
    return (await this.request<{ power: BotPower }>("/api/bot-power")).power;
  }

  /**
   * El motivo se manda tal cual en las dos direcciones. Antes se vaciaba al
   * encender, cuando solo describía por qué estaba apagado; ahora describe el
   * estado ACTUAL y además viaja en el WhatsApp que reciben los asesores, así
   * que borrarlo aquí sería mandar un aviso mudo.
   */
  async setBotPower(activo: boolean, motivo = "", confirmarFaltantes = false): Promise<BotPower> {
    return (
      await this.request<{ power: BotPower }>("/api/bot-power", {
        method: "PUT",
        // `confirmarFaltantes` solo viaja en true: es la confirmación del dueño
        // tras ver la lista de pendientes de arranque (R-44).
        body: JSON.stringify(confirmarFaltantes ? { activo, motivo, confirmarFaltantes } : { activo, motivo }),
      })
    ).power;
  }

  subscribe(listener: (event: SourceEvent) => void): () => void {
    this.listeners.add(listener);
    if (!this.controller) {
      this.controller = new AbortController();
      void this.readEventStream(this.controller.signal);
    }
    return () => {
      this.listeners.delete(listener);
      if (this.listeners.size === 0) {
        this.controller?.abort();
        this.controller = null;
      }
    };
  }

  /**
   * Una lectura, con paciencia limitada y reintentos.
   *
   * Existe por lo del 9-ago: Railway se degradó y ~30 % de las peticiones se
   * quedaban colgadas sin responder nunca. Sin timeout, el panel esperaba para
   * siempre; sin reintento, UNA petición perdida dejaba el panel a medias —
   * `/api/phases` caído = solo 3 pestañas abajo, sin Oportunidades, y sin nada
   * que le dijera al asesor que faltaba media pantalla.
   *
   * Solo se reintenta lo idempotente (GET): reenviar un POST podría mandarle
   * dos mensajes al mismo cliente. Una clave mala nunca se reintenta.
   */
  private async request<T extends object = { ok: true }>(
    url: string,
    init: RequestInit = {},
  ): Promise<T> {
    const esLectura = !init.method || init.method.toUpperCase() === "GET";
    const intentos = esLectura ? 3 : 1;
    let ultimo: unknown;
    for (let intento = 1; intento <= intentos; intento++) {
      try {
        return await this.requestOnce<T>(url, init);
      } catch (error) {
        // La clave mala no mejora reintentando: el gate tiene que aparecer ya.
        if (error instanceof AdminKeyError) throw error;
        ultimo = error;
        if (intento < intentos) {
          await new Promise((r) => setTimeout(r, intento * 700));
        }
      }
    }
    throw ultimo;
  }

  private async requestOnce<T extends object = { ok: true }>(
    url: string,
    init: RequestInit = {},
  ): Promise<T> {
    // Una lectura sana tarda menos de 1 s, así que 9 s ya es una petición
    // perdida: cortar rápido y reintentar recupera en ~18 s en el peor caso,
    // no en 40. Escribir aguanta más: mandar un mensaje puede pasar por la IA.
    // El `?.` no es adorno: en un navegador viejo sin `AbortSignal.timeout`
    // esto reventaría el panel entero, y quedarse sin corte es mucho menos
    // grave que no arrancar.
    const esLectura = !init.method || init.method.toUpperCase() === "GET";
    const corte = AbortSignal.timeout?.(esLectura ? 9_000 : 30_000);
    const response = await fetch(url, {
      ...init,
      signal: init.signal ?? corte,
      headers: {
        "Content-Type": "application/json",
        ...this.authHeaders(),
        ...(init.headers ?? {}),
      },
    });
    const payload = (await response.json().catch(() => ({}))) as T & {
      error?: string;
    };
    if (response.status === 401 || response.status === 503) {
      throw new AdminKeyError(
        payload.error ?? "El servidor rechazó la clave administrativa.",
      );
    }
    if (!response.ok) {
      throw new Error(payload.error ?? `Error ${response.status}`);
    }
    return payload;
  }

  private authHeaders(): Record<string, string> {
    return authHeaders();
  }

  private async readEventStream(signal: AbortSignal): Promise<void> {
    let lastReconnectToast = 0;
    while (!signal.aborted) {
      try {
        // Corte propio de esta conexión, aparte del `signal` de quien se
        // suscribió: si el servidor deja de mandar bytes (el heartbeat viene
        // cada 20 s), el proxy pudo haber dejado la conexión medio abierta
        // —sin error y sin datos— y el panel se quedaba «en vivo» sin enterarse
        // de nada. Sin bytes en 45 s se corta y se vuelve a conectar.
        const conexion = new AbortController();
        const onAbort = () => conexion.abort();
        signal.addEventListener("abort", onAbort, { once: true });
        let vigilante: ReturnType<typeof setTimeout> | undefined;
        const armarVigilante = () => {
          if (vigilante) clearTimeout(vigilante);
          vigilante = setTimeout(() => conexion.abort(), 45_000);
        };
        const response = await fetch("/api/hub/events", {
          headers: this.authHeaders(),
          signal: conexion.signal,
        });
        armarVigilante();
        if (response.status === 401 || response.status === 503) {
          this.emit({ tipo: "clave-invalida" });
          return;
        }
        if (!response.ok || !response.body) {
          throw new Error(`SSE ${response.status}`);
        }
        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";
        while (!signal.aborted) {
          const { done, value } = await reader.read();
          if (done) break;
          armarVigilante();
          buffer += decoder.decode(value, { stream: true });
          const chunks = buffer.split("\n\n");
          buffer = chunks.pop() ?? "";
          for (const chunk of chunks) this.consumeEvent(chunk);
        }
        if (vigilante) clearTimeout(vigilante);
        signal.removeEventListener("abort", onAbort);
      } catch (error) {
        if (signal.aborted) return;
        if (Date.now() - lastReconnectToast > 30_000) {
          lastReconnectToast = Date.now();
          this.emit({ tipo: "toast", icono: "↻", titulo: "Reconectando datos en vivo", cuerpo: error instanceof Error ? error.message : undefined });
        }
      }
      await new Promise((resolve) => setTimeout(resolve, 2_000));
    }
  }

  private consumeEvent(raw: string): void {
    const type = raw.match(/^event:\s*(.+)$/m)?.[1]?.trim();
    const data = raw.match(/^data:\s*(.+)$/m)?.[1]?.trim();
    if (!type || type === "ready" || !data) return;
    const parsed = JSON.parse(data) as { conversationId?: number; title?: string; body?: string; icon?: string };
    if (type === "message" && parsed.conversationId) {
      this.emit({ tipo: "mensaje", ticketId: parsed.conversationId });
    }
    // Una alerta del bot ya no levanta la tarjeta genérica «Nueva alerta del
    // bot · Revisa Alertas del bot u Oportunidades» (Manuel, 25-nov: esa
    // pestaña ya no existe). Lo que el equipo tiene que saber llega como AVISO
    // —el mismo de la campana y de la app del teléfono— con su título, el
    // cliente y el toque que abre el chat: lo muestra `data/avisos.ts` al
    // recargar con el «sync» de abajo. Solo si el servidor manda un título
    // propio se muestra tal cual.
    if (type === "alert" && parsed.title) {
      this.emit({ tipo: "toast", icono: parsed.icon ?? "🔔", titulo: parsed.title, cuerpo: parsed.body, ticketId: parsed.conversationId });
    }
    this.emit({ tipo: "sync" });
  }

  private emit(event: SourceEvent): void {
    for (const listener of this.listeners) listener(event);
  }
}
