/**
 * LA LISTA DE PEDIDO (Competimotor y Mundillantas, 4-dic-2026): llantas que no
 * están en Fénix pero que el negocio consigue el mismo día («lista de precio
 * mayorista»). El bot la mira solo cuando el inventario no tiene lo pedido.
 * Una subida vale para las dos marcas. Depot recibe `habilitada: false`.
 */
import { create } from "zustand";
import { authHeaders } from "./realSource";

export interface EstadoLista {
  nombreArchivo: string;
  subidoEn: string;
  llantas: number;
  subidaEn: string | null;
  descartadas: Array<{ motivo: string; filas: number[] }>;
}

export interface ResultadoLista {
  llantas: number;
  mismoArchivo: boolean;
  hermana: { ok: boolean; error?: string } | null;
}

interface ListaState {
  habilitada: boolean | null;
  conHermana: boolean;
  lista: EstadoLista | null;
  cargar: () => Promise<void>;
  subir: (archivo: File) => Promise<ResultadoLista>;
  quitar: () => Promise<void>;
}

export const useListaDePedido = create<ListaState>((set, get) => ({
  habilitada: null,
  conHermana: false,
  lista: null,
  async cargar() {
    try {
      const r = await fetch("/api/catalog/pedido", { headers: authHeaders() });
      if (!r.ok) return;
      const data = (await r.json()) as { habilitada?: boolean; lista: EstadoLista | null; conHermana?: boolean };
      set({ habilitada: data.habilitada === true, lista: data.lista, conHermana: data.conHermana === true });
    } catch {
      /* sin red: se queda lo que había */
    }
  },
  async subir(archivo) {
    if (archivo.size > 5 * 1024 * 1024) throw new Error("El archivo pesa más de 5 MB.");
    const r = await fetch(`/api/catalog/pedido/import?nombre=${encodeURIComponent(archivo.name)}`, {
      method: "POST",
      headers: { ...authHeaders(), "Content-Type": "application/octet-stream" },
      body: archivo,
    });
    const data = (await r.json().catch(() => ({}))) as Partial<ResultadoLista> & { ok?: boolean; error?: string };
    if (!r.ok || !data.ok) throw new Error(data.error ?? `No se pudo subir (error ${r.status})`);
    await get().cargar();
    return { llantas: data.llantas ?? 0, mismoArchivo: data.mismoArchivo === true, hermana: data.hermana ?? null };
  },
  async quitar() {
    const r = await fetch("/api/catalog/pedido", { method: "DELETE", headers: authHeaders() });
    if (!r.ok) throw new Error(`No se pudo quitar (error ${r.status})`);
    await get().cargar();
  },
}));
