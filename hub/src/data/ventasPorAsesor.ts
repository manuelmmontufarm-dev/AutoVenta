import { create } from "zustand";
import { authHeaders } from "./realSource";

/**
 * «Ventas por asesor» de Métricas (checklist v3, R-28…R-30): a quién se le
 * cuenta cada venta comprobada y el detalle con el que se pagan comisiones.
 * Módulo propio, con su `fetch`, como `paraCerrar.ts` y `avisos.ts`: el
 * contrato de Métricas (`store.ts`, `types.ts`) no cambia.
 */
export type QuienVendio = "asesor" | "celular" | "admin" | "bot";
export type QueHizo = "Seguimiento" | "Reactivación" | "Necesita asesor";

export interface FilaDeComision {
  ticketId: number;
  cliente: string;
  telefono: string;
  /** La factura trae el celular del chat (o la venta está registrada con su número de factura). */
  celularEnFactura: boolean;
  queHizo: QueHizo | null;
  asesor: string;
  quien: QuienVendio;
  venta: number | null;
  dia: string;
  facturas: string[];
  cuenta: boolean;
  motivo: string;
}

export interface VentasPorAsesor {
  disponible: boolean;
  fuente: "facturas" | "registro";
  periodo: { clave: string; todos: boolean };
  total: { ventas: number; monto: number };
  porAsesor: Array<{ nombre: string; quien: QuienVendio; ventas: number; monto: number }>;
  sinComprobar: { ventas: number; monto: number };
  detalle: FilaDeComision[];
  /** Falso fuera de Depot: no se muestra la tabla de comisiones ni la descarga. */
  conComisiones?: boolean;
}

interface Estado {
  /** El mes al que corresponden `datos`: si el selector cambió, no se muestran los del mes anterior. */
  mes: string | null;
  datos: VentasPorAsesor | null;
  error: string | null;
  cargar: (mes: string) => Promise<void>;
}

const consulta = (mes: string) => `?mes=${encodeURIComponent(mes)}`;
let pedido = 0;

export const useVentasPorAsesor = create<Estado>((set, get) => ({
  mes: null,
  datos: null,
  error: null,
  cargar: async (mes) => {
    // Cambiar de mes dos veces seguidas: solo vale la respuesta del último pedido.
    const turno = ++pedido;
    if (get().mes !== mes) set({ mes, datos: null, error: null });
    try {
      const r = await fetch(`/api/hub/ventas-por-asesor${consulta(mes)}`, { headers: authHeaders() });
      const body = (await r.json().catch(() => ({}))) as { ventasPorAsesor?: VentasPorAsesor; error?: string };
      if (!r.ok || !body.ventasPorAsesor) throw new Error(body.error || `Error HTTP ${r.status}`);
      if (turno === pedido) set({ mes, datos: body.ventasPorAsesor, error: null });
    } catch (e) {
      if (turno === pedido) set({ error: e instanceof Error ? e.message : "No se pudo cargar" });
    }
  },
}));

/**
 * «Descargar mes»: el CSV del detalle para comisiones. Se pide con `fetch`
 * (un enlace suelto no lleva la sesión del panel) y se guarda como archivo.
 */
export async function descargarComisiones(mes: string): Promise<void> {
  const r = await fetch(`/api/hub/ventas-por-asesor.csv${consulta(mes)}`, { headers: authHeaders() });
  if (!r.ok) throw new Error(`No se pudo descargar (HTTP ${r.status})`);
  const nombre = /filename="([^"]+)"/.exec(r.headers.get("Content-Disposition") ?? "")?.[1] ?? `comisiones-${mes}.csv`;
  const url = URL.createObjectURL(await r.blob());
  const a = document.createElement("a");
  a.href = url;
  a.download = nombre;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
