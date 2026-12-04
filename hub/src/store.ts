import { create } from "zustand";
import type { Atiende, BotAlert, BotPower, DatosCierreGanado, RegistroVentaConfig, Cierre, EchoHealth, Etapa, FeedItem, FinalStage, FollowUpCard, HubMetrics, MesDisponible, Mensaje, PhaseFlags, Rol, TemplatePlanPreview, Ticket } from "./data/types";
import { TODOS } from "./data/types";
import { MockSource } from "./data/mock/mockSource";
import { Simulator } from "./data/mock/simulator";
import {
  authHeaders,
  guardarSesion,
  AdminKeyError,
  PERMISOS_ABIERTOS,
  RealSource,
  cerrarSesion,
  getSesion,
  saveStoredAdminKey,
  type Permisos,
  type UsuarioSesion,
} from "./data/realSource";
import type { DataSource } from "./data/source";
import { olvidarMarca } from "./data/marca";
import { updateFavicon } from "./lib/favicon";
import { pingNotificacion, pingVenta, sonidoArranque, sonidoPitStop } from "./lib/sound";

const dataMode: "demo" | "real" = window.location.pathname.includes("/demo")
  ? "demo"
  : "real";
const mockSource = new MockSource();
// Exportada para pantallas con datos propios (p. ej. la cuenta de tokens del
// Dashboard) que no necesitan pasar por el estado global.
export const source: DataSource = dataMode === "demo" ? mockSource : new RealSource();
const simulator = dataMode === "demo" ? new Simulator(mockSource) : null;

export interface Toast {
  id: number;
  icono: string;
  titulo: string;
  cuerpo?: string;
  ticketId?: number;
}

/**
 * Estado del acceso al backend. Sin esto el hub se veía "vacío pero normal"
 * cuando la clave estaba mal: mismo aspecto que un negocio sin tickets.
 */
export type EstadoConexion =
  | "verificando"
  | "conectada"
  | "clave-invalida"
  | "sin-conexion";

interface HubState {
  /** Recarga tickets, métricas y seguimientos desde el servidor. */
  refrescar: () => Promise<void>;
  cargando: boolean;
  tickets: Ticket[];
  /**
   * Tickets traídos de a uno. El listado corta en 500 y los enlaces del feed y
   * del panel "Llegaron al final" apuntan más atrás: sin esto, abrir uno de
   * esos mostraba "Ticket no encontrado" con la conversación intacta en la base.
   * Van aparte para no ensuciar el kanban ni el inbox con tickets sueltos.
   */
  ticketsSueltos: Record<number, Ticket>;
  mensajes: Record<number, Mensaje[]>;
  typing: Record<number, Rol | null>;
  feed: FeedItem[];
  metrics: HubMetrics | null;
  /**
   * El mes que está mirando el panel: "YYYY-MM" o `todos`. Vive en el store
   * porque KPIs y kanban tienen que hablar del MISMO mes — dos pantallas con
   * ventanas distintas serían dos verdades sobre el mismo negocio.
   */
  mes: string;
  /** Los meses que tienen datos, para el selector. Más nuevo primero. */
  mesesDisponibles: MesDisponible[];
  /**
   * Los tickets del mes elegido, cuando hace falta pedirlos aparte.
   *
   * null = alcanza con `tickets`: para el mes en curso y para `todos`, el
   * listado normal ya los trae y filtrarlo en el navegador da lo mismo. Solo un
   * mes PASADO necesita su propia consulta, porque el listado corta en 500 y lo
   * viejo se cae del lote.
   */
  ticketsDelMes: Ticket[] | null;
  /** Quién llegó al final del tablero, por día. null mientras no ha cargado. */
  finalStage: FinalStage | null;
  /** ¿Entran al panel las respuestas que un asesor escribe desde su WhatsApp? */
  echoHealth: EchoHealth | null;
  followUps: FollowUpCard[];
  alerts: BotAlert[];
  toasts: Toast[];
  demo: boolean;
  dataMode: "demo" | "real";
  celebrando: boolean;
  /** Fases activas: deciden qué pantallas del hub se muestran. */
  phases: PhaseFlags;
  /**
   * Interruptor global. Vive en el store y no dentro de Ajustes para que el
   * estado se pinte en todas las pantallas: un bot apagado del que nadie se
   * acuerda es una venta perdida en silencio, y el aviso tiene que seguirte.
   */
  power: BotPower;
  /**
   * Registro de ventas (`/venta`): el enlace para «Registrar venta» y si
   * «ganado» exige la venta registrada. null hasta que llega (o si falla): la
   * ficha esconde el botón y el cierre no bloquea nada.
   */
  registroVenta: RegistroVentaConfig | null;
  /** ¿El hub está leyendo datos de verdad, o la clave/servidor falla? */
  conexion: EstadoConexion;
  /** Quién entró. null cuando se está usando la clave administrativa cruda. */
  usuario: UsuarioSesion | null;
  /**
   * Qué puede ver este usuario. HOY TODO EN `true` para todos los roles: la
   * estructura existe para poder diferenciar después sin tocar las pantallas.
   */
  permisos: Permisos;

  init(): Promise<void>;
  /** Cambia el mes que miran los KPIs y el kanban. */
  verMes(mes: string): Promise<void>;
  salir(): void;
  abrirTicket(id: number): Promise<void>;
  moverEtapa(id: number, etapa: Etapa): Promise<void>;
  cerrar(id: number, cierre: Cierre, nota?: string, venta?: DatosCierreGanado): Promise<void>;
  agregarFactura(id: number, factura: string, monto: string, cycle?: number): Promise<void>;
  reabrir(id: number): Promise<void>;
  deshacerVenta(id: number): Promise<void>;
  setAtiende(id: number, atiende: Atiende): Promise<void>;
  marcarParaDespues(id: number, enabled: boolean): Promise<void>;
  enviarMensaje(id: number, texto: string): Promise<void>;
  crearDescuento(id: number, prompt: string, deliveryMode: "now" | "next_message"): Promise<{ sent: boolean; message: string; warning?: string; pending?: boolean }>;
  getTemplatePlan(id: number): Promise<TemplatePlanPreview>;
  authorizeTemplatePlan(id: number): Promise<TemplatePlanPreview>;
  agregarNota(id: number, texto: string): Promise<void>;
  followUpAction(id: number, action: "send" | "cancel" | "edit" | "generate", preview?: string): Promise<void>;
  alertAction(id: number, action: "resolve" | "snooze" | "take"): Promise<void>;
  toggleDemo(): void;
  quitarToast(id: number): void;
  /** Muestra un aviso en pantalla (la tarjeta de arriba a la derecha) con su sonido. */
  avisar(toast: Omit<Toast, "id">): void;
  cambiarPower(activo: boolean, motivo?: string, confirmarFaltantes?: boolean): Promise<void>;
  cambiarExigirVentaRegistrada(exigir: boolean): Promise<void>;
}

let toastId = 1;
let iniciado = false;

/**
 * Las fases se recuerdan entre sesiones.
 *
 * Deciden qué pestañas existen. Si `/api/phases` tarda o se pierde —Railway
 * degradado, 9-ago— el panel arrancaba mostrando 3 pestañas y sin
 * Oportunidades: media aplicación desaparecida, sin aviso. Arrancar con lo
 * último que se supo y corregir cuando el servidor conteste evita ese hueco;
 * si el negocio de verdad cambió de fase, la respuesta manda y se ajusta solo.
 */
const PHASES_KEY = "autoventa_phases";
const PHASES_CONSERVADORAS: PhaseFlags = { fase2: false, fase3: false, fase4: false };

function phasesRecordadas(): PhaseFlags {
  try {
    const crudo = window.localStorage.getItem(PHASES_KEY);
    if (!crudo) return PHASES_CONSERVADORAS;
    const v = JSON.parse(crudo) as Partial<PhaseFlags>;
    return {
      fase2: v.fase2 === true,
      fase3: v.fase3 === true,
      fase4: v.fase4 === true,
    };
  } catch {
    return PHASES_CONSERVADORAS;
  }
}

function recordarPhases(phases: PhaseFlags): void {
  try {
    window.localStorage.setItem(PHASES_KEY, JSON.stringify(phases));
  } catch {
    // Modo privado o storage lleno: se sigue sin memoria, no es fatal.
  }
}

/**
 * "YYYY-MM" del mes que corre en Guayaquil — el mismo corte que hace el
 * servidor. Se calcula en el reloj del negocio, no en el del navegador: un
 * asesor con el celular en otra zona horaria tiene que ver el mismo mes que el
 * local, sobre todo las cinco horas del último día en que las dos fechas no
 * coinciden.
 */
export function mesEnCurso(): string {
  const partes = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Guayaquil",
    year: "numeric",
    month: "2-digit",
  }).formatToParts(new Date());
  const valor = (tipo: string) => partes.find((p) => p.type === tipo)?.value ?? "";
  return `${valor("year")}-${valor("month")}`;
}

/**
 * ¿Hace falta pedirle al servidor los tickets de este mes?
 *
 * Solo para un mes PASADO. El mes en curso y `todos` ya vienen en el listado
 * normal —y filtrarlo en el navegador da el mismo resultado—, así que pedir
 * otras 500 filas en cada sincronización sería tráfico sin dato nuevo.
 */
function mesesPasados(mes: string): boolean {
  return mes !== TODOS && mes !== mesEnCurso();
}

/** Un fallo de lectura es "clave mala" o "servidor caído" — nunca silencio. */
/**
 * Lo que el asesor ya abrió, aunque el servidor todavía no lo sepa.
 *
 * Abrir un chat pone `unread_count = 0` en el servidor, pero el panel recibe
 * listas por muchos caminos a la vez (cada mensaje del bot dispara un `sync`,
 * y la lista de 500 tarda). Una lista que salió ANTES de marcar leído puede
 * llegar DESPUÉS y volver a pintar la fila de rojo. Acá se recuerda qué se
 * abrió, y toda lista que entre lo respeta hasta que el servidor confirme el
 * cero por su cuenta (o pase un minuto, por si la marca nunca llegó).
 */
const leidosLocal = new Map<number, number>();
const LEIDO_VIGENTE_MS = 60_000;

function respetarLeidos(tickets: Ticket[]): Ticket[] {
  if (leidosLocal.size === 0) return tickets;
  const ahora = Date.now();
  return tickets.map((t) => {
    const desde = leidosLocal.get(t.id);
    if (desde === undefined) return t;
    if (t.sinLeer === 0 || ahora - desde > LEIDO_VIGENTE_MS) {
      leidosLocal.delete(t.id);
      return t;
    }
    return { ...t, sinLeer: 0 };
  });
}

/** Cada lista pedida lleva su turno: si llega una más vieja que la última pintada, se tira. */
let turnoLista = 0;

function clasificarFallo(error: unknown): EstadoConexion {
  return error instanceof AdminKeyError ? "clave-invalida" : "sin-conexion";
}

export const useHub = create<HubState>((set, get) => {
  /**
   * Recarga todo, pero cada cosa por su cuenta.
   *
   * Antes era un `Promise.all` de ocho: si UNA fallaba, se perdían las ocho y
   * el panel se declaraba sin conexión. Con Railway degradado (9-ago) eso
   * significaba pantallas en blanco y pestañas que desaparecían aunque el
   * servidor estuviera contestando el 70 % de las veces. Ahora lo que llega se
   * pinta, y lo que no, se queda como estaba hasta el próximo intento.
   */
  async function refrescar(): Promise<void> {
    // Las tres salen a la vez; se esperan por separado a propósito.
    const turno = ++turnoLista;
    const pTickets = source.listTickets();
    const pPhases = source.getPhases();
    const pPower = source.getBotPower();

    // Los tickets SON la pantalla: en cuanto llegan se pinta y se acaba el
    // skeleton, sin esperar a `phases` (que decide pestañas, no contenido).
    // Antes se esperaba a las tres y una petición perdida dejaba el panel gris
    // veinte segundos con los datos ya en memoria.
    const rTickets = await pTickets.then(
      (value) => ({ ok: true as const, value }),
      (reason: unknown) => ({ ok: false as const, reason }),
    );
    if (rTickets.ok && turno === turnoLista) {
      const tickets = respetarLeidos(rTickets.value);
      set({ tickets, cargando: false, conexion: "conectada" });
      updateFavicon(tickets.filter((t) => t.estado === "abierto").length);
    }

    const [rPhases, rPower] = await Promise.allSettled([pPhases, pPower]);
    const parcial: Partial<HubState> = {};
    if (rPhases.status === "fulfilled") {
      parcial.phases = rPhases.value;
      recordarPhases(rPhases.value);
    }
    if (rPower.status === "fulfilled") parcial.power = rPower.value;

    const fallos = [
      rTickets.ok ? null : rTickets.reason,
      rPhases.status === "rejected" ? rPhases.reason : null,
      rPower.status === "rejected" ? rPower.reason : null,
    ];
    // Solo se declara caída si NADA crítico llegó: media respuesta es mejor
    // que el portón de "sin conexión" tapando un panel que sí funciona.
    const todasFallaron = fallos.every((f) => f !== null);
    const claveMala = fallos.some((f) => f !== null && clasificarFallo(f) === "clave-invalida");
    parcial.conexion = claveMala ? "clave-invalida" : todasFallaron ? "sin-conexion" : "conectada";
    parcial.cargando = false;
    set(parcial);
    if (claveMala || todasFallaron) return;

    // Los permisos se guardan al entrar; si el administrador prende o apaga
    // uno después (p. ej. «Validar números»), se enteran con el próximo
    // refresco y no hay que salir y volver a entrar.
    void refrescarPermisos();

    // Lo secundario llena la pantalla cuando pueda; que falle no rompe nada.
    // Todo lo que mira el mes va con el MISMO valor: si el usuario cambia de mes
    // mientras esto viaja, el `set` de abajo lo descarta en vez de dejar mitad
    // de la pantalla en septiembre y mitad en agosto.
    const mes = get().mes;
    const extras = await Promise.allSettled([
      source.getFeed(),
      source.getMetrics(mes),
      source.getFinalStage(mes),
      source.listFollowUps(),
      source.listAlerts(),
      source.listPeriods(),
      mesesPasados(mes) ? source.listTickets(mes) : Promise.resolve(null),
      source.getRegistroVenta(),
    ]);
    if (get().mes !== mes) return;
    const resto: Partial<HubState> = {};
    if (extras[0].status === "fulfilled") resto.feed = extras[0].value;
    if (extras[1].status === "fulfilled") resto.metrics = extras[1].value;
    if (extras[2].status === "fulfilled") resto.finalStage = extras[2].value;
    if (extras[3].status === "fulfilled") resto.followUps = extras[3].value;
    if (extras[4].status === "fulfilled") resto.alerts = extras[4].value;
    if (extras[5].status === "fulfilled") resto.mesesDisponibles = extras[5].value;
    if (extras[6].status === "fulfilled") resto.ticketsDelMes = extras[6].value && respetarLeidos(extras[6].value);
    if (extras[7].status === "fulfilled") resto.registroVenta = extras[7].value;
    set(resto);
    guardarMes(mes);
    if (!precargado && resto.mesesDisponibles) {
      precargado = true;
      void precargarMeses();
    }
  }

  async function refrescarPermisos(): Promise<void> {
    const sesion = getSesion();
    if (dataMode !== "real" || !sesion) return;
    try {
      const r = await fetch("/api/status", { headers: authHeaders() });
      if (!r.ok) return;
      const data = (await r.json()) as { permisos?: Partial<Permisos> | null };
      if (!data.permisos) return;
      const permisos = { ...PERMISOS_ABIERTOS, ...data.permisos };
      if (JSON.stringify(permisos) === JSON.stringify(get().permisos)) return;
      guardarSesion({ ...sesion, permisos });
      set({ permisos });
    } catch { /* se queda con los de la sesión */ }
  }

  /**
   * Lo ya visto de cada mes. Volver a agosto no tiene que esperar al servidor
   * otra vez: se pinta lo guardado y se reemplaza cuando llega lo nuevo.
   */
  const porMes = new Map<string, Pick<HubState, "metrics" | "finalStage" | "ticketsDelMes">>();
  let precargado = false;

  function guardarMes(mes: string) {
    const { metrics, finalStage, ticketsDelMes } = get();
    if (get().mes === mes && metrics) porMes.set(mes, { metrics, finalStage, ticketsDelMes });
  }

  /** Solo lo que depende del mes, todo a la vez. Lo demás no cambia al mover el selector. */
  async function cargarMes(mes: string): Promise<void> {
    const [rMetrics, rFinal, rTickets] = await Promise.allSettled([
      source.getMetrics(mes),
      source.getFinalStage(mes),
      mesesPasados(mes) ? source.listTickets(mes) : Promise.resolve(null),
    ]);
    if (get().mes !== mes) return;
    const resto: Partial<HubState> = {};
    if (rMetrics.status === "fulfilled") resto.metrics = rMetrics.value;
    if (rFinal.status === "fulfilled") resto.finalStage = rFinal.value;
    if (rTickets.status === "fulfilled") resto.ticketsDelMes = rTickets.value && respetarLeidos(rTickets.value);
    set(resto);
    guardarMes(mes);
  }

  /**
   * Con el panel ya pintado, trae de a uno los otros meses del selector: cuando
   * el usuario haga clic, ya están. De a uno para no competir con lo que él
   * esté mirando; los meses cerrados el servidor los tiene guardados.
   */
  async function precargarMeses(): Promise<void> {
    const claves = [TODOS, ...get().mesesDisponibles.map((m) => m.clave)];
    for (const mes of claves) {
      if (porMes.has(mes) || mes === get().mes) continue;
      try {
        const [metrics, finalStage, ticketsDelMes] = await Promise.all([
          source.getMetrics(mes),
          source.getFinalStage(mes),
          mesesPasados(mes) ? source.listTickets(mes) : Promise.resolve(null),
        ]);
        if (!porMes.has(mes)) porMes.set(mes, { metrics, finalStage, ticketsDelMes: ticketsDelMes && respetarLeidos(ticketsDelMes) });
      } catch {
        // Precargar es un favor: si falla, ese mes se pide al hacer clic.
      }
    }
  }

  /**
   * Cambiar de mes tiene que sentirse inmediato: el mes nuevo se pinta ya, y
   * los datos viejos se van en cuanto llegan los del mes pedido. Dejar los
   * números del mes anterior mientras carga sería enseñar agosto con el rótulo
   * de septiembre.
   *
   * Antes esto recargaba TODO (tickets del Inbox, fases, seguimientos, alertas)
   * antes de pedir las métricas: unos 4 s por clic (Manuel, 28-sep: «se demora
   * mucho en cargar cuando cambio de meses»).
   */
  async function verMes(mes: string): Promise<void> {
    if (get().mes === mes) return;
    // Lo guardado de ESE mes, o nada: nunca los números del mes anterior.
    const visto = porMes.get(mes);
    set({ mes, metrics: visto?.metrics ?? null, finalStage: visto?.finalStage ?? null, ticketsDelMes: visto?.ticketsDelMes ?? null });
    await cargarMes(mes);
  }

  /**
   * Red de seguridad para el «en vivo». El canal de eventos puede caerse sin
   * avisar (proxy, pestaña dormida, red del celular), y hasta el 27-sep no
   * había NADA más que trajera datos: el chat abierto se quedaba en el último
   * mensaje que llegó por el canal. Cada 15 s se vuelve a pedir la lista y los
   * mensajes del chat abierto; barato, y vuelve a pedir ya al volver a la
   * pestaña. Si el canal funciona, esto solo confirma lo que ya se pintó.
   */
  let ticketAbierto: number | null = null;
  async function refrescarLigero(): Promise<void> {
    if (document.visibilityState === "hidden") return;
    if (get().conexion === "clave-invalida") return;
    const abierto = ticketAbierto;
    const turno = ++turnoLista;
    await Promise.allSettled([
      source.listTickets().then((lista) => {
        if (turno !== turnoLista) return;
        set({ tickets: respetarLeidos(lista), conexion: "conectada" });
      }),
      abierto ? refrescarMensajes(abierto) : Promise.resolve(),
    ]);
  }
  /**
   * El chat que tienes abierto se vuelve a pedir cada 4 s aunque el canal en
   * vivo esté sano: Manuel (26-oct 16:17) esperó la respuesta del bot mirando
   * el chat y la vio recién con el refresco de los 15 s. Es un solo GET chico
   * (los mensajes de UN ticket); la lista sigue cada 15 s.
   */
  async function refrescarChatAbierto(): Promise<void> {
    if (document.visibilityState === "hidden" || !ticketAbierto) return;
    if (get().conexion === "clave-invalida") return;
    await refrescarMensajes(ticketAbierto).catch(() => undefined);
  }
  if (typeof window !== "undefined") {
    window.setInterval(() => void refrescarLigero(), 15_000);
    window.setInterval(() => void refrescarChatAbierto(), 4_000);
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible") void refrescarLigero();
    });
    // Volver del fondo sin que cambie la visibilidad (el iPhone restaura la
    // página congelada) y el toque de una notificación sobre la pantalla que
    // ya estaba abierta: se vuelve a pedir todo en vez de mostrar lo viejo.
    window.addEventListener("pageshow", (e) => { if (e.persisted) void refrescarLigero(); });
    window.addEventListener("online", () => void refrescarLigero());
    window.addEventListener("autoventa:refrescar", () => void refrescarLigero());
  }

  async function refrescarMensajes(ticketId: number): Promise<void> {
    const msgs = await source.getMensajes(ticketId);
    set((s) => ({ mensajes: { ...s.mensajes, [ticketId]: msgs } }));
  }

  source.subscribe((ev) => {
    switch (ev.tipo) {
      case "sync":
        void refrescar();
        break;
      case "clave-invalida":
        set({ conexion: "clave-invalida", cargando: false });
        break;
      case "mensaje":
        void refrescarMensajes(ev.ticketId);
        break;
      case "typing":
        set((s) => ({
          typing: { ...s.typing, [ev.ticketId]: ev.activo ? ev.rol : null },
        }));
        break;
      case "toast": {
        const toast: Toast = {
          id: toastId++,
          icono: ev.icono,
          titulo: ev.titulo,
          cuerpo: ev.cuerpo,
          ticketId: ev.ticketId,
        };
        set((s) => ({ toasts: [...s.toasts.slice(-2), toast] }));
        pingNotificacion();
        break;
      }
      case "celebracion":
        set({ celebrando: true });
        pingVenta();
        setTimeout(() => set({ celebrando: false }), 3000);
        break;
    }
  });

  return {
    cargando: true,
    tickets: [],
    ticketsSueltos: {},
    mensajes: {},
    typing: {},
    feed: [],
    metrics: null,
    mes: mesEnCurso(),
    mesesDisponibles: [],
    ticketsDelMes: null,
    finalStage: null,
    echoHealth: null,
    followUps: [],
    alerts: [],
    toasts: [],
    demo: false,
    dataMode,
    celebrando: false,
    // Lo último que se supo (o nada, en el primer arranque): ver [[phasesRecordadas]].
    phases: phasesRecordadas(),
    // Se asume encendido hasta saberlo: durante el medio segundo de carga es
    // preferible no gritar "apagado" en un bot que sí está trabajando.
    power: { activo: true, apagadoAt: null, motivo: "" },
    registroVenta: null,
    conexion: "verificando",
    usuario: getSesion()?.user ?? null,
    permisos: getSesion()?.permisos ?? PERMISOS_ABIERTOS,

    /** Recarga tickets y métricas. La usa el Pipeline tras poner el tablero al día. */
    refrescar,

    /** Cambia el mes que miran los KPIs y el kanban. */
    verMes,

    /**
     * Arranque. `refrescar` ya trae lo crítico primero y tolera caídas
     * parciales, así que aquí solo se acompaña con el mínimo de skeleton para
     * que la carga se sienta intencional y no rota.
     */
    async init() {
      if (iniciado) return;
      iniciado = true;
      await Promise.all([refrescar(), new Promise((r) => setTimeout(r, 650))]);
      set({ cargando: false });
    },

    /**
     * Cerrar sesión borra TAMBIÉN la clave cruda que hubiera quedado de antes:
     * si no, «Salir» dejaba el hub abierto igual y el botón parecía roto.
     * Recargar es lo más limpio — el store y las pantallas se arman al arrancar.
     */
    salir() {
      cerrarSesion();
      saveStoredAdminKey("");
      // Quien entre después empieza en la marca de este panel.
      olvidarMarca();
      set({ usuario: null, permisos: PERMISOS_ABIERTOS, conexion: "clave-invalida" });
      window.location.reload();
    },

    async abrirTicket(id) {
      // La fila se pone blanca al abrirla, sin esperar a que el servidor
      // confirme y llegue el próximo sync: el asesor ya la vio. Y se anota en
      // `leidosLocal` para que una lista rezagada no la vuelva a pintar.
      ticketAbierto = id;
      const abrirLocal = (t: Ticket) => (t.id === id && t.sinLeer > 0 ? { ...t, sinLeer: 0 } : t);
      const yaEstaba = get().tickets.find((t) => t.id === id);
      if (!yaEstaba || yaEstaba.sinLeer > 0) leidosLocal.set(id, Date.now());
      set((s) => ({
        tickets: s.tickets.map(abrirLocal),
        ticketsDelMes: s.ticketsDelMes ? s.ticketsDelMes.map(abrirLocal) : s.ticketsDelMes,
      }));
      await Promise.all([
        refrescarMensajes(id),
        source.marcarLeido(id),
        // Ticket viejo (fuera del lote de 500): se trae solo, y su ficha se
        // pinta igual que la de cualquier otro.
        get().tickets.some((t) => t.id === id) || get().ticketsSueltos[id]
          ? Promise.resolve()
          : source.getTicket(id).then((ticket) => {
              if (ticket) set((s) => ({ ticketsSueltos: { ...s.ticketsSueltos, [id]: ticket } }));
            }),
        // Se pide una vez por sesión: explica en la conversación por qué puede
        // no haber mensajes nuestros.
        get().echoHealth
          ? Promise.resolve()
          : source.getEchoHealth().then((echoHealth) => set({ echoHealth })),
      ]).catch(() => undefined);
    },

    moverEtapa: (id, etapa) => source.moverEtapa(id, etapa),
    async cerrar(id, cierre, nota, venta) {
      await source.cerrar(id, cierre, nota, venta);
      await refrescar();
    },
    async agregarFactura(id, factura, monto, cycle) {
      await source.agregarFactura(id, factura, monto, cycle);
      await refrescar();
    },
    reabrir: (id) => source.reabrir(id),
    async deshacerVenta(id) {
      await source.deshacerVenta(id);
      await refrescar();
    },
    /**
     * Optimista: el control cambia de cara en el acto. Antes esperaba al PUT y
     * al siguiente sync de la lista entera, y el asesor tocaba dos y tres
     * veces creyendo que el botón no andaba. Si el servidor rechaza, vuelve.
     */
    async setAtiende(id, atiende) {
      const pinta = (valor: Atiende) => set((s) => ({
        tickets: s.tickets.map((t) => (t.id === id ? { ...t, atiende: valor } : t)),
        ticketsSueltos: s.ticketsSueltos[id] ? { ...s.ticketsSueltos, [id]: { ...s.ticketsSueltos[id], atiende: valor } } : s.ticketsSueltos,
      }));
      const anterior = (get().tickets.find((t) => t.id === id) ?? get().ticketsSueltos[id])?.atiende;
      pinta(atiende);
      try {
        await source.setAtiende(id, atiende);
      } catch (e) {
        if (anterior) pinta(anterior);
        throw e;
      }
    },
    async marcarParaDespues(id, enabled) {
      await source.marcarParaDespues(id, enabled);
      await refrescar();
    },
    enviarMensaje: (id, texto) => source.enviarMensaje(id, texto),
    async crearDescuento(id, prompt, deliveryMode) {
      const result = await source.crearDescuento(id, prompt, deliveryMode);
      await refrescar();
      await refrescarMensajes(id);
      return result;
    },
    getTemplatePlan: (id) => source.getTemplatePlan(id),
    async authorizeTemplatePlan(id) {
      const plan = await source.authorizeTemplatePlan(id);
      await refrescar();
      return plan;
    },
    agregarNota: (id, texto) => source.agregarNota(id, texto),
    async followUpAction(id, action, preview) {
      await source.followUpAction(id, action, preview);
      await refrescar();
    },
    async alertAction(id, action) {
      await source.alertAction(id, action);
      await refrescar();
    },

    /**
     * El estado se pinta desde la respuesta del servidor, no desde lo que se
     * pidió: si el PUT falla, la UI no puede quedarse diciendo "apagado"
     * mientras el bot le sigue escribiendo a los clientes. El error sube a
     * quien llame para mostrarlo junto al botón.
     */
    async cambiarPower(activo, motivo = "", confirmarFaltantes = false) {
      set({ power: await source.setBotPower(activo, motivo, confirmarFaltantes) });
    },
    async cambiarExigirVentaRegistrada(exigir) {
      set({ registroVenta: await source.setRegistroVenta(exigir) });
    },

    toggleDemo() {
      const demo = !get().demo;
      if (!simulator) return;
      set({ demo });
      if (demo) {
        sonidoArranque();
        simulator.start();
        set((s) => ({
          toasts: [
            ...s.toasts,
            { id: toastId++, icono: "▶️", titulo: "Modo demo activo", cuerpo: "Clientes simulados entrando en vivo…" },
          ],
        }));
      } else {
        sonidoPitStop();
        simulator.stop();
      }
    },

    quitarToast(id) {
      set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }));
    },

    avisar(toast) {
      set((s) => ({ toasts: [...s.toasts.slice(-2), { ...toast, id: toastId++ }] }));
      pingNotificacion();
    },
  };
});

// Arranque eager: sobrevive los reload parciales de HMR en dev y no depende
// del ciclo de vida de React para tener datos.
void useHub.getState().init();

/**
 * Los permisos del usuario que está usando el hub.
 *
 * Hoy devuelve todo en `true` — nada se condiciona todavía, a propósito. Está
 * aquí para que el día que se decida qué esconde cada rol (Andrés pidió que
 * algunos no vean lo vendido total) sea `const { verFinanzas } = usePermisos()`
 * en la pantalla y no una refactorización.
 */
export function usePermisos(): Permisos {
  return useHub((estado) => estado.permisos);
}

/** Hook: timestamp que "late" cada 30 s para refrescar los tiempos relativos. */
import { useEffect, useState } from "react";
export function useNow(intervalMs = 30_000): number {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(t);
  }, [intervalMs]);
  return now;
}
