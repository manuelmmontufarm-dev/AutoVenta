import { create } from "zustand";
import { authHeaders } from "./realSource";

/**
 * Datos de la pestaña Reactivación (checklist v3, R-11): clientes de meses
 * anteriores con cotización, local elegido o día confirmado que no compraron.
 * Una sola copia para la pantalla y para el tablero (que los saca del mes en
 * curso y dice cuántos son). El contrato es `Reactivacion` de
 * app/src/domain/reactivacion.ts.
 */

export type AvanceDeReactivacion = "fecha" | "local" | "cotizacion";

export interface ClienteDeReactivacion {
  ticketId: number;
  nombre: string | null;
  telefono: string;
  medida: string | null;
  total: number | null;
  cotizadoEn: string | null;
  local: string | null;
  visita: string | null;
  avance: AvanceDeReactivacion;
  abierto: boolean;
  ultimaSenal: string;
  intentos: number;
  ultimaPlantilla: string | null;
}

export interface VentaRecuperada { ticketId: number; nombre: string | null; telefono: string; total: number; dia: string }

export interface Reactivacion {
  mes: string;
  porRecuperar: { monto: number; clientes: number; sinValor: number };
  recuperado: { monto: number; ventas: number; detalle: VentaRecuperada[] };
  clientes: ClienteDeReactivacion[];
  facturasAlDia: boolean;
  /** La reactivación automática está prendida: la pestaña se esconde. */
  automatica?: boolean;
}

/** Los cuatro finales de la pestaña. Se guardan con la ruta de cerrar ticket de siempre. */
export const FINALES_DE_REACTIVACION = [
  { id: "compro", etiqueta: "Compró", cierre: "ganado", nota: "Reactivación: compró" },
  { id: "otro_lado", etiqueta: "Compró en otro lado", cierre: "perdido", nota: "Reactivación: compró en otro lado" },
  { id: "no_interesa", etiqueta: "No le interesa", cierre: "perdido", nota: "Reactivación: no le interesa" },
  { id: "numero_equivocado", etiqueta: "Número equivocado", cierre: "perdido", nota: "Reactivación: número equivocado" },
] as const;

export type FinalDeReactivacion = (typeof FINALES_DE_REACTIVACION)[number];

interface ReactivacionState {
  datos: Reactivacion | null;
  error: string | null;
  /**
   * Pide la lista. Con `siHaceFalta`, solo si la copia tiene más de un minuto:
   * el tablero la mira en cada «sync» (cada 15 s) y no necesita una consulta por vez.
   */
  cargar: (opciones?: { siHaceFalta?: boolean }) => Promise<void>;
  /** Manda `retomar_venta_v1` por la ruta del chat (sale aunque la ventana de 24 h esté cerrada). */
  enviarPlantilla: (ticketId: number) => Promise<void>;
}

async function pedir<T>(path: string, init?: RequestInit): Promise<T> {
  const r = await fetch(path, { ...init, headers: { "Content-Type": "application/json", ...authHeaders() } });
  const body = (await r.json().catch(() => ({}))) as T & { error?: string };
  if (!r.ok) throw new Error(body.error || `Error HTTP ${r.status}`);
  return body;
}

const FRESCA_MS = 60_000;
let enCurso: Promise<void> | null = null;
let cargadaEn = 0;

export const useReactivacion = create<ReactivacionState>((set, get) => ({
  datos: null,
  error: null,
  cargar: (opciones) => {
    if (opciones?.siHaceFalta && get().datos && Date.now() - cargadaEn < FRESCA_MS) return Promise.resolve();
    // Varios «sync» seguidos no disparan varias consultas.
    enCurso ??= pedir<{ reactivacion: Reactivacion }>("/api/hub/reactivacion")
      .then((r) => { cargadaEn = Date.now(); set({ datos: r.reactivacion, error: null }); })
      .catch((e: Error) => set({ error: e.message }))
      .finally(() => { enCurso = null; });
    return enCurso;
  },
  enviarPlantilla: async (ticketId) => {
    await pedir(`/api/conversations/${ticketId}/send-retomar`, { method: "POST", body: "{}" });
    await get().cargar();
  },
}));
