import { create } from "zustand";
import { authHeaders } from "./realSource";
import { useHub } from "../store";
import { clienteConTelefono } from "../lib/format";

/*
 * Avisos en la app del teléfono (22-nov-2026): el historial por día y la
 * activación de las notificaciones. El reparto (qué va por WhatsApp y qué por
 * la app) lo decide el servidor: `app/src/services/avisosEnLaApp.ts`.
 */

export interface Aviso {
  id: number;
  evento: string;
  titulo: string;
  mensaje: string;
  canal: "whatsapp" | "app";
  estado: string;
  conversationId: number | null;
  cliente: string | null;
  /** Desde el 3-dic-2026; un servidor viejo no lo manda. */
  telefono?: string | null;
  cuando: string;
  /** ¿Le salió a quien está mirando? Desde el 5-dic-2026; un servidor viejo no lo manda. */
  mio?: boolean;
  /** Quién entró al chat de un «necesita asesor» (checklist v3, R-15). */
  atendidoPor?: string | null;
  /** Se guardó sin sonar: queda en el historial, no interrumpe a nadie (R-19). */
  sinSonar?: boolean;
}

export interface ConfigPush {
  publicKey: string;
  miTelefono: string | null;
  asesores: { nombre: string; telefono: string }[];
}

async function pedir<T>(ruta: string, init?: RequestInit): Promise<T> {
  const r = await fetch(`/api/hub/${ruta}`, {
    ...init,
    headers: { "Content-Type": "application/json", ...authHeaders(), ...(init?.headers ?? {}) },
  });
  const cuerpo = (await r.json().catch(() => ({}))) as T & { ok?: boolean; error?: string };
  if (!r.ok || cuerpo.ok === false) throw new Error(cuerpo.error || `Error ${r.status}`);
  return cuerpo;
}

/** El aviso como tarjeta en pantalla: su ícono, su título y «cliente · primera línea». */
export function tarjetaDe(a: Aviso): { icono: string; titulo: string; cuerpo?: string; ticketId?: number } {
  const emoji = a.titulo.match(/^[^\p{L}\p{N}]+/u)?.[0].trim() ?? "";
  const titulo = a.titulo.replace(/^[^\p{L}\p{N}]+/u, "").trim() || "Aviso del bot";
  const primera = a.mensaje.split("\n").map((l) => l.replace(/\*/g, "").trim()).find((l) => l && !l.includes(titulo)) ?? "";
  const cuerpo = [clienteConTelefono(a.cliente, a.telefono), primera].filter(Boolean).join(" · ");
  return { icono: emoji || "🔔", titulo, cuerpo: cuerpo || undefined, ticketId: a.conversationId ?? undefined };
}

const VISTO = "autoventa.avisos.visto";
const leerVisto = (): number => {
  try { return Number(window.localStorage.getItem(VISTO) ?? 0) || 0; } catch { return 0; }
};

interface EstadoAvisos {
  avisos: Aviso[];
  soloMios: boolean;
  /** El servidor sabe qué asesor es quien mira: se puede filtrar «Míos». */
  hayMios: boolean;
  /** A quien mira le toca el reporte del día: se le muestra el botón del PDF. */
  verReporte: boolean;
  cargado: boolean;
  /** El id más alto que ya se vio: lo de arriba es «nuevo» y enciende el punto de la campana. */
  visto: number;
  cargar(): Promise<void>;
  marcarVistos(): void;
}

export const useAvisos = create<EstadoAvisos>((set, get) => ({
  avisos: [],
  soloMios: false,
  hayMios: false,
  verReporte: false,
  cargado: false,
  visto: leerVisto(),
  async cargar() {
    try {
      const r = await pedir<{ avisos: Aviso[]; soloMios: boolean; hayMios?: boolean; verReporte?: boolean }>("avisos");
      const hayMios = r.hayMios === true;
      // Lo que llegó desde la carga anterior se muestra en pantalla, con el
      // mismo texto que la campana y la app del teléfono (25-nov: reemplaza a
      // la tarjeta genérica de «Oportunidades»). La primera carga no avisa:
      // eso es historial, no novedad.
      const { cargado, avisos: antes } = get();
      if (cargado) {
        const tope = antes.reduce((m, a) => Math.max(m, a.id), 0);
        // En pantalla saltan solo los propios: la lista muestra los de todo el
        // equipo, pero la tarjeta que interrumpe es para lo que le toca a uno.
        // Lo que se guarda sin sonar (cotización enviada, venta) tampoco salta
        // en pantalla: queda en la lista (R-19).
        const llegaron = r.avisos.filter((a) => a.id > tope && !a.sinSonar && (!hayMios || a.mio)).sort((a, b) => a.id - b.id).slice(-2);
        for (const a of llegaron) useHub.getState().avisar(tarjetaDe(a));
      }
      set({ avisos: r.avisos, soloMios: r.soloMios, hayMios, verReporte: r.verReporte === true, cargado: true });
    } catch {
      set({ cargado: true });
    }
  },
  marcarVistos() {
    const tope = get().avisos.reduce((m, a) => Math.max(m, a.id), get().visto);
    try { window.localStorage.setItem(VISTO, String(tope)); } catch { /* sin almacenamiento */ }
    set({ visto: tope });
  },
}));

export const avisosNuevos = (s: Pick<EstadoAvisos, "avisos" | "visto"> & { hayMios?: boolean }): number =>
  s.avisos.filter((a) => a.id > s.visto && !a.sinSonar && (!s.hayMios || a.mio)).length;

// ── Checklist v3 (24-dic-2026): todo por la app ──────────────────────────────

/** Ajustes → Avisos: quién tiene la app y el interruptor «sin WhatsApp». */
export interface EstadoAvisosV3 {
  sinWhatsapp: boolean;
  asesores: { nombre: string; conApp: boolean }[];
  /** Los que hoy se quedarían sin avisos si se apaga el WhatsApp. */
  sinApp: string[];
  resumen: { activo: boolean; hora: string };
  ultimoResumen: { dia: string; enviadoEn: string; manual: boolean; sucursales: { local: string | null; telefonosAvisados: number }[] } | null;
}

export const estadoAvisosV3 = (): Promise<EstadoAvisosV3> => pedir<EstadoAvisosV3>("avisos-v3/estado");

export const guardarSinWhatsapp = (activo: boolean): Promise<{ sinWhatsapp: boolean }> =>
  pedir("avisos-v3/sin-whatsapp", { method: "PUT", body: JSON.stringify({ activo }) });

export const guardarResumenManana = (config: { activo: boolean; hora: string }): Promise<{ config: { activo: boolean; hora: string } }> =>
  pedir("avisos-v3/resumen", { method: "PUT", body: JSON.stringify(config) });

export const enviarResumenAhora = (): Promise<{ ok?: boolean }> => pedir("avisos-v3/resumen/enviar", { method: "POST", body: "{}" });

export interface ClienteDelResumen {
  conversationId: number;
  cliente: string;
  telefono: string;
  medida: string | null;
  monto: number | null;
  hora: string | null;
  intentos: number;
}

/** El resumen de las 8:30 de una sucursal (R-18). */
export interface ResumenDeSucursal {
  local: { slug: string; nombre: string } | null;
  vienenHoy: ClienteDelResumen[];
  podrianVenir: ClienteDelResumen[];
  sinIntentos: number;
}

export const resumenDeHoy = (): Promise<{ sucursales: ResumenDeSucursal[] }> => pedir("avisos-v3/resumen");

// ── Activar las notificaciones ───────────────────────────────────────────────

export type EstadoPush =
  | "no-soportado"   // el navegador no puede (iPhone sin instalar la app, navegador viejo)
  | "bloqueado"      // el usuario dijo que no; se cambia en los ajustes del teléfono
  | "apagado"        // puede, pero todavía no las activó
  | "activo";

/** ¿El panel corre instalado en la pantalla de inicio? En iPhone es requisito. */
export function instalada(): boolean {
  return window.matchMedia("(display-mode: standalone)").matches
    || (navigator as Navigator & { standalone?: boolean }).standalone === true;
}

export const esIos = (): boolean => /iPad|iPhone|iPod/.test(navigator.userAgent);

async function registro(): Promise<ServiceWorkerRegistration> {
  return navigator.serviceWorker.register("sw.js");
}

export async function estadoPush(): Promise<EstadoPush> {
  if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) return "no-soportado";
  if (Notification.permission === "denied") return "bloqueado";
  if (Notification.permission !== "granted") return "apagado";
  try {
    const sub = await (await registro()).pushManager.getSubscription();
    return sub ? "activo" : "apagado";
  } catch {
    return "apagado";
  }
}

export const configPush = (): Promise<ConfigPush> => pedir<ConfigPush>("push/config");

function claveABytes(base64: string): Uint8Array {
  const relleno = "=".repeat((4 - (base64.length % 4)) % 4);
  const crudo = atob((base64 + relleno).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(crudo, (c) => c.charCodeAt(0));
}

/**
 * Pide el permiso (tiene que venir de un toque del usuario), suscribe este
 * teléfono y le dice al servidor qué asesor es. Desde ahí TODOS sus avisos
 * dejan de salir por WhatsApp y llegan por la app (checklist v3, R-14).
 */
export async function activarPush(telefono: string | null): Promise<void> {
  const permiso = await Notification.requestPermission();
  if (permiso !== "granted") throw new Error("El teléfono no dio permiso para las notificaciones.");
  const { publicKey } = await configPush();
  const reg = await registro();
  await navigator.serviceWorker.ready;
  const sub = (await reg.pushManager.getSubscription())
    ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: claveABytes(publicKey) as BufferSource }));
  await pedir("push/suscribir", { method: "POST", body: JSON.stringify({ suscripcion: sub.toJSON(), telefono }) });
}

/** Apaga las notificaciones de este teléfono: sus avisos vuelven a salir por WhatsApp. */
export async function desactivarPush(): Promise<void> {
  const sub = await (await registro()).pushManager.getSubscription();
  if (!sub) return;
  await pedir("push/desuscribir", { method: "POST", body: JSON.stringify({ endpoint: sub.endpoint }) });
  await sub.unsubscribe();
}
