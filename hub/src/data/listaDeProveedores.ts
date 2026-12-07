/**
 * LA LISTA DE PROVEEDORES (Competimotor y Mundillantas, 7-dic-2026): Kenda,
 * Falken y Winrun que llegan de un día a otro desde otra ciudad. Casilla aparte
 * de la mayorista; cada marca se guarda por su lado (subir Kenda no borra
 * Falken). Una subida vale para las dos marcas. Depot recibe `habilitada: false`.
 */
import { create } from "zustand";
import { authHeaders } from "./realSource";

export interface EstadoMarcaProveedor {
  marca: string;
  nombreArchivo: string;
  subidoEn: string;
  llantas: number;
  subidaEn: string | null;
  descartadas: Array<{ motivo: string; filas: number[] }>;
}

export interface ResultadoProveedores {
  llantas: number;
  marcas: Array<{ marca: string; llantas: number }>;
  mismoArchivo: boolean;
  hermana: { ok: boolean; error?: string } | null;
}

interface ProveedoresState {
  habilitada: boolean | null;
  conHermana: boolean;
  marcas: EstadoMarcaProveedor[];
  cargar: () => Promise<void>;
  subir: (archivo: File) => Promise<ResultadoProveedores>;
  quitar: (marca: string) => Promise<void>;
}

export const useListaDeProveedores = create<ProveedoresState>((set, get) => ({
  habilitada: null,
  conHermana: false,
  marcas: [],
  async cargar() {
    try {
      const r = await fetch("/api/catalog/pedido/proveedores", { headers: authHeaders() });
      if (!r.ok) return;
      const data = (await r.json()) as { habilitada?: boolean; marcas?: EstadoMarcaProveedor[]; conHermana?: boolean };
      set({ habilitada: data.habilitada === true, marcas: data.marcas ?? [], conHermana: data.conHermana === true });
    } catch {
      /* sin red: se queda lo que había */
    }
  },
  async subir(archivo) {
    if (archivo.size > 5 * 1024 * 1024) throw new Error("El archivo pesa más de 5 MB.");
    const r = await fetch(`/api/catalog/pedido/proveedores/import?nombre=${encodeURIComponent(archivo.name)}`, {
      method: "POST",
      headers: { ...authHeaders(), "Content-Type": "application/octet-stream" },
      body: archivo,
    });
    const data = (await r.json().catch(() => ({}))) as Partial<ResultadoProveedores> & { ok?: boolean; error?: string };
    if (!r.ok || !data.ok) throw new Error(data.error ?? `No se pudo subir (error ${r.status})`);
    await get().cargar();
    return {
      llantas: data.llantas ?? 0,
      marcas: data.marcas ?? [],
      mismoArchivo: data.mismoArchivo === true,
      hermana: data.hermana ?? null,
    };
  },
  async quitar(marca) {
    const r = await fetch(`/api/catalog/pedido/proveedores?marca=${encodeURIComponent(marca)}`, { method: "DELETE", headers: authHeaders() });
    if (!r.ok) throw new Error(`No se pudo quitar (error ${r.status})`);
    await get().cargar();
  },
}));
