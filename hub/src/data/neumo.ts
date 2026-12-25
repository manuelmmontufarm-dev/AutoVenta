import { create } from "zustand";
import { authHeaders } from "./realSource";

/** Lo que muestra la página de Neumo. El contrato es `estadoDeNeumo` de app/src/services/neumo.ts. */
export type Animo = "dormido" | "aburrido" | "feliz" | "preocupado" | "curioso" | "tranquilo";
export type ValorDeNeumo = string | number | null;
export interface Conteo { n: number; exitos: number }

interface PruebaBase {
  id: string; palanca: string; nombre: string; cuando: string; mide: string; hipotesis: string; porque: string; autor: string;
  antes: ValorDeNeumo; nuevo: ValorDeNeumo; desde: string; porBrazo: number; efecto: number;
}
export interface PruebaCorriendo extends PruebaBase { van: { nuevo: number; control: number }; esperando: number; diasQueFaltan: number | null; vence: string }
export interface PruebaCerrada extends PruebaBase {
  desenlace: string; aprendizaje: string; cerrada: string; resultado: { nuevo?: Conteo; control?: Conteo } | null;
}
export interface Hallazgo {
  clave: string; titulo: string; explicacion: string; causa: string; arreglo: "indicacion" | "codigo" | "negocio"; gravedad: number;
  chats: number[]; visto_ultimo: string; encargo: string | null;
}
export interface PuntoDeControl { dia: string; n: number; exitos: number; fase: "I" | "II"; tasa: number; inferior: number | null; superior: number | null; fuera: boolean }
export interface EstadoDeNeumo {
  disponible: true; activo: boolean; animo: Animo; nacio: string; ultimoLatido: string | null; porLeer: number;
  corriendo: PruebaCorriendo[]; cerradas: PruebaCerrada[];
  cambios: { palanca: string; nombre: string; cuando: string; antes: string; ahora: ValorDeNeumo }[];
  acumulado: { nuevo: Conteo; control: Conteo; diferencia: number; bajo: number; alto: number; z: number; testigo: number; alcanza: boolean };
  grafico: { centro: number | null; faltanDias: number; puntos: PuntoDeControl[]; senales: string[]; nacio: string };
  lecturas: { chat: number; nota: number; resumen: string; grave: boolean; que_paso: string | null; created_at: string }[];
  conteo: { total: number; semana: number; hoy: number; graves: number; nota: number | null };
  hallazgos: Hallazgo[]; diario: { id: number; tipo: string; texto: string; created_at: string }[];
  gasto: { hoy: number; mes: number; topeDiario: number };
}
type Respuesta = EstadoDeNeumo | { disponible: false };

export async function pedirANeumo<T>(ruta = "", method = "GET", cuerpo?: object): Promise<T> {
  const r = await fetch(`/api/hub/neumo${ruta}`, {
    method, headers: { "Content-Type": "application/json", ...authHeaders() }, body: cuerpo ? JSON.stringify(cuerpo) : undefined,
  });
  const body = (await r.json().catch(() => ({}))) as T & { error?: string };
  if (!r.ok) throw new Error(body.error || `Error HTTP ${r.status}`);
  return body;
}

interface NeumoState {
  /** `null` = todavía no se sabe si este negocio (y este usuario) tiene a Neumo. */
  disponible: boolean | null;
  datos: EstadoDeNeumo | null;
  error: string | null;
  cargar: () => Promise<void>;
  /** Una acción de la página: el servidor contesta con el estado ya cambiado. */
  hacer: (ruta: string, method: string, cuerpo?: object) => Promise<void>;
}

export const useNeumo = create<NeumoState>((set) => {
  const recibir = (r: Respuesta) => set(r.disponible ? { disponible: true, datos: r, error: null } : { disponible: false, datos: null, error: null });
  const intentar = async (pedido: () => Promise<Respuesta>) => {
    try { recibir(await pedido()); } catch (e) { set({ error: e instanceof Error ? e.message : "No se pudo cargar" }); }
  };
  return {
    disponible: null, datos: null, error: null,
    cargar: () => intentar(() => pedirANeumo<Respuesta>()),
    hacer: (ruta, method, cuerpo) => intentar(() => pedirANeumo<Respuesta>(ruta, method, cuerpo)),
  };
});
