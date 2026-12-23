/**
 * LOS AROS (rines) del negocio: catálogo con foto, precios y ofertas. Lo que se
 * cambia acá lo usa el bot en el siguiente mensaje y vale para las dos marcas.
 * Depot recibe `habilitada: false` y no ve la pantalla.
 */
import { create } from "zustand";
import { authHeaders } from "./realSource";

export interface Aro {
  id: string;
  codigo: string;
  marca?: string | null;
  diametro: number;
  ancho: number | null;
  perforaciones: { pernos: number; pcd: number }[];
  et: number | null;
  cb: number | null;
  acabado: string;
  colores: string[];
  tipo: "auto" | "suv" | "camioneta" | "todoterreno";
  seccion: string;
  condicion: "nuevo" | "usado";
  unidad: "juego" | "aro";
  juegos: number | null;
  precioSinServicio: number | null;
  precioConServicio: number | null;
  oferta: boolean;
  nota: string | null;
  porConfirmar: string[];
  foto: string | null;
  fotoReferencial: boolean;
  oculto?: boolean;
  origen?: "excel" | "panel";
}
export type CambioDeAro = Partial<Pick<Aro, "precioSinServicio" | "precioConServicio" | "juegos" | "oferta" | "oculto" | "acabado" | "nota" | "porConfirmar">>;
export interface AroNuevo {
  codigo: string; diametro: number; ancho: number | null; perforaciones: { pernos: number; pcd: number }[]; et: number | null; cb: number | null;
  acabado: string; tipo: Aro["tipo"]; precioSinServicio: number | null; precioConServicio: number | null; oferta: boolean;
}
export type Hermana = { ok: boolean; error?: string } | null;
export interface Calce { perforaciones: { pernos: number; pcd: number }[]; filas: { vehiculo: string; desde: number | null; hasta: number | null; perforacion: string; confianza: string; nota: string | null }[] }

interface ArosState {
  habilitada: boolean | null;
  conHermana: boolean;
  aros: Aro[];
  error: string | null;
  cargar: () => Promise<void>;
  guardar: (id: string, cambio: CambioDeAro) => Promise<Hermana>;
  agregar: (aro: AroNuevo) => Promise<{ aro: Aro; hermana: Hermana }>;
  subirFoto: (id: string, archivo: File) => Promise<Hermana>;
}

async function pedir<T>(ruta: string, init: RequestInit = {}): Promise<T> {
  const r = await fetch(`/api/aros${ruta}`, { ...init, headers: { ...authHeaders(), ...(init.headers as Record<string, string> | undefined) } });
  const data = (await r.json().catch(() => ({}))) as T & { ok?: boolean; error?: string };
  if (!r.ok || data.ok === false) throw new Error(data.error ?? `No se pudo guardar (error ${r.status})`);
  return data;
}
const json = { "Content-Type": "application/json" };

/** Reduce la foto en el navegador: 1.000 px alcanzan para la pieza y para el panel. */
async function achicar(archivo: File): Promise<string> {
  const mapa = await createImageBitmap(archivo).catch(() => { throw new Error("Ese archivo no se pudo leer como foto. Use JPG o PNG."); });
  const escala = Math.min(1, 1000 / Math.max(mapa.width, mapa.height));
  const lienzo = document.createElement("canvas");
  lienzo.width = Math.round(mapa.width * escala);
  lienzo.height = Math.round(mapa.height * escala);
  const ctx = lienzo.getContext("2d")!;
  ctx.fillStyle = "#eeeff1";
  ctx.fillRect(0, 0, lienzo.width, lienzo.height);
  ctx.drawImage(mapa, 0, 0, lienzo.width, lienzo.height);
  return lienzo.toDataURL("image/jpeg", 0.86);
}

export const useAros = create<ArosState>((set) => {
  const poner = (aro: Aro) => set((s) => ({ aros: s.aros.some((a) => a.id === aro.id) ? s.aros.map((a) => (a.id === aro.id ? aro : a)) : [...s.aros, aro] }));
  return {
    habilitada: null,
    conHermana: false,
    aros: [],
    error: null,
    async cargar() {
      try {
        const d = await pedir<{ habilitada: boolean; aros: Aro[]; conHermana?: boolean }>("");
        set({ habilitada: d.habilitada, aros: d.aros, conHermana: d.conHermana === true, error: null });
      } catch (e) {
        set({ error: e instanceof Error ? e.message : "No se pudieron leer los aros" });
      }
    },
    async guardar(id, cambio) {
      const d = await pedir<{ aro: Aro; hermana: Hermana }>(`/${encodeURIComponent(id)}`, { method: "PATCH", headers: json, body: JSON.stringify(cambio) });
      poner(d.aro);
      return d.hermana;
    },
    async agregar(aro) {
      const d = await pedir<{ aro: Aro; hermana: Hermana }>("", { method: "POST", headers: json, body: JSON.stringify(aro) });
      poner(d.aro);
      return d;
    },
    async subirFoto(id, archivo) {
      const d = await pedir<{ aro: Aro; hermana: Hermana }>(`/${encodeURIComponent(id)}/foto`, {
        method: "POST", headers: { "Content-Type": "application/vnd.autoventa.foto+json" }, body: JSON.stringify({ foto: await achicar(archivo) }),
      });
      poner(d.aro);
      return d.hermana;
    },
  };
});

export const calceDe = (vehiculo: string, anio: string) => pedir<Calce>(`/calce?vehiculo=${encodeURIComponent(vehiculo)}&anio=${encodeURIComponent(anio)}`);

export interface PiezaDeAros { tipo: "opciones" | "cotizacion"; ids: string[]; servicio?: "completo" | "solo_aros"; juegos?: number; vehiculo?: string; formato?: "png" | "pdf" }
const consulta = (p: PiezaDeAros) => new URLSearchParams({
  tipo: p.tipo, ids: p.ids.join(","), ...(p.servicio ? { servicio: p.servicio } : {}), ...(p.juegos ? { juegos: String(p.juegos) } : {}),
  ...(p.vehiculo ? { vehiculo: p.vehiculo } : {}), ...(p.formato ? { formato: p.formato } : {}),
}).toString();

export async function piezaDeAros(p: PiezaDeAros): Promise<Blob> {
  const r = await fetch(`/api/aros/pieza?${consulta(p)}`, { headers: authHeaders() });
  if (!r.ok) throw new Error(((await r.json().catch(() => ({}))) as { error?: string }).error ?? "No se pudo armar la imagen");
  return r.blob();
}
export const mensajeDeAros = async (p: PiezaDeAros) => (await pedir<{ texto: string }>(`/mensaje?${consulta(p)}`)).texto;

export const perforacion = (a: Pick<Aro, "perforaciones">) => a.perforaciones.map((p) => `${p.pernos}x${p.pcd}`).join(" · ");
export const medida = (a: Aro) => (a.ancho ? `${a.diametro} × ${a.ancho}` : `Rin ${a.diametro}`);
export const sinPrecio = (a: Aro) => a.precioSinServicio === null && a.precioConServicio === null;
/** Lo que falta para que el bot lo venda solo. */
export const pendiente = (a: Aro) => sinPrecio(a) || a.fotoReferencial || a.porConfirmar.length > 0;

/** Manda las opciones o la cotización al cliente de ese ticket. */
export const enviarArosAlChat = async (ticketId: number, cuerpo: { tipo: "opciones" | "cotizacion"; ids: string[]; servicio?: "completo" | "solo_aros"; juegos?: number; vehiculo?: string }): Promise<{ numero: string | null }> => {
  const r = await fetch(`/api/conversations/${ticketId}/send-aros`, { method: "POST", headers: { ...authHeaders(), ...json }, body: JSON.stringify(cuerpo) });
  const data = (await r.json().catch(() => ({}))) as { numero?: string | null; error?: string };
  if (!r.ok) throw new Error(data.error ?? `No se pudo enviar (error ${r.status})`);
  return { numero: data.numero ?? null };
};
