/**
 * EL CATÁLOGO DE AROS: semilla del repo + lo que el negocio cambia en el panel.
 *
 * La semilla (`assets/mundillantas/aros.json`) es el Excel AROS2027 limpio. En
 * `settings.catalogo_aros` vive solo la DIFERENCIA: precios, juegos, oferta,
 * ocultar, foto y aros nuevos. Así una semilla nueva no borra lo editado y el
 * mismo parche sirve para la marca hermana (Competimotor ↔ Mundillantas).
 */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import { sql } from "../db/client.js";
import { politica } from "../negocio/politica.js";
import { fijarArosDeVenta, fijarVehiculos, todosLosArosDeVenta, type AroDeVenta, type CalceDeVehiculo } from "../domain/arosDeVenta.js";
import { guardarSetting, leerSetting } from "./fuentes/archivo.js";

export const CLAVE_AROS = "catalogo_aros";
const PREFIJO_FOTO = "aro_foto:";
const ASSETS = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../assets/mundillantas");

const precio = z.number().positive().max(5000).nullable();
const Cambio = z.object({
  precioSinServicio: precio, precioConServicio: precio,
  juegos: z.number().int().min(0).max(500).nullable(),
  oferta: z.boolean(), oculto: z.boolean(),
  acabado: z.string().trim().min(1).max(80), nota: z.string().trim().max(200).nullable(),
  foto: z.string().regex(/^\/(?:assets\/aros|aros\/foto)\/[\w.-]+$/), fotoReferencial: z.boolean(),
  /** El negocio revisó el dato dudoso y lo dio por bueno. */
  porConfirmar: z.array(z.string().max(200)).max(5),
}).partial().strict();
export type CambioDeAro = z.infer<typeof Cambio>;

const Nuevo = z.object({
  codigo: z.string().trim().min(2).max(40),
  diametro: z.number().int().min(12).max(24), ancho: z.number().min(4).max(14).nullable(),
  perforaciones: z.array(z.object({ pernos: z.number().int().min(3).max(10), pcd: z.number().min(90).max(210) })).min(1).max(3),
  et: z.number().int().min(-80).max(80).nullable().default(null), cb: z.number().min(40).max(180).nullable().default(null),
  acabado: z.string().trim().min(2).max(80), tipo: z.enum(["auto", "suv", "camioneta", "todoterreno"]),
  precioSinServicio: precio, precioConServicio: precio,
  juegos: z.number().int().min(0).max(500).nullable().default(null), oferta: z.boolean().default(false),
}).strict();

const Guardado = z.object({ cambios: z.record(z.string(), Cambio).default({}), nuevos: z.array(z.custom<AroDeVenta>()).default([]) });
type Guardado = z.infer<typeof Guardado>;

let semilla: AroDeVenta[] | null = null;
function leerSemilla(): AroDeVenta[] {
  if (!semilla) {
    semilla = (JSON.parse(readFileSync(path.join(ASSETS, "aros.json"), "utf8")).aros as AroDeVenta[]).map((a) => ({ ...a, origen: "excel" as const }));
    fijarVehiculos((JSON.parse(readFileSync(path.join(ASSETS, "aros-vehiculos.json"), "utf8")) as { vehiculos: CalceDeVehiculo[] }).vehiculos);
  }
  return semilla;
}

async function leerGuardado(): Promise<Guardado> {
  const leido = Guardado.safeParse((await leerSetting(CLAVE_AROS)) ?? {});
  return leido.success ? leido.data : { cambios: {}, nuevos: [] };
}

export function mezclar(base: readonly AroDeVenta[], g: Guardado): AroDeVenta[] {
  const ids = new Set(base.map((a) => a.id));
  return [...base, ...g.nuevos.filter((n) => !ids.has(n.id))].map((a) => ({ ...a, ...(g.cambios[a.id] ?? {}) }));
}

/** Vuelve a armar la lista en memoria. La llama la sincronización del catálogo y cada edición del panel. */
export async function refrescarArosDeVenta(): Promise<void> {
  if (!politica.vendeAros) { fijarArosDeVenta([]); return; }
  const base = leerSemilla();
  try {
    fijarArosDeVenta(mezclar(base, await leerGuardado()));
  } catch (error) {
    // Sin base queda lo último bueno; la primera vez, la semilla: nunca «no hay aros».
    console.error("⚠️ No se pudieron leer los cambios de aros:", error instanceof Error ? error.message : error);
    if (!todosLosArosDeVenta().length) fijarArosDeVenta(base);
  }
}

/** Guarda sin pisar una edición simultánea: lee y escribe en la misma transacción. */
async function editar(fn: (g: Guardado) => void): Promise<void> {
  await sql.begin(async (tx) => {
    await tx`insert into settings (key, value) values (${CLAVE_AROS}, ${tx.json({ cambios: {}, nuevos: [] } as never)}) on conflict (key) do nothing`;
    const [fila] = await tx<{ value: unknown }[]>`select value from settings where key=${CLAVE_AROS} for update`;
    const leido = Guardado.safeParse(fila?.value ?? {});
    const g = leido.success ? leido.data : { cambios: {}, nuevos: [] };
    fn(g);
    await tx`update settings set value=${tx.json(g as never)}, updated_at=now() where key=${CLAVE_AROS}`;
  });
  await refrescarArosDeVenta();
}

export async function cambiarAro(id: string, cambio: unknown): Promise<AroDeVenta> {
  const c = Cambio.parse(cambio);
  await refrescarArosDeVenta();
  const actual = todosLosArosDeVenta().find((a) => a.id === id);
  if (!actual) throw new Error("Ese aro ya no está en la lista.");
  const sin = c.precioSinServicio === undefined ? actual.precioSinServicio : c.precioSinServicio;
  const con = c.precioConServicio === undefined ? actual.precioConServicio : c.precioConServicio;
  if (sin !== null && con !== null && con < sin) throw new Error("El precio con todo el servicio no puede ser menor que el de solo aros.");
  await editar((g) => { g.cambios[id] = { ...(g.cambios[id] ?? {}), ...c }; });
  return todosLosArosDeVenta().find((a) => a.id === id)!;
}

export async function agregarAro(datos: unknown): Promise<AroDeVenta> {
  const n = Nuevo.parse(datos);
  await refrescarArosDeVenta();
  const id = n.codigo.toLowerCase().normalize("NFD").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  if (todosLosArosDeVenta().some((a) => a.id === id)) throw new Error(`Ya existe un aro con el código ${n.codigo}.`);
  const { coloresPedidos } = await import("../domain/arosDeVenta.js");
  // Sin foto propia todavía: la del aro más parecido, rotulada, hasta que suban la suya.
  const parecido = todosLosArosDeVenta().filter((a) => a.foto && !a.fotoReferencial)
    .sort((a, b) => Math.abs(a.diametro - n.diametro) - Math.abs(b.diametro - n.diametro) || Number(b.tipo === n.tipo) - Number(a.tipo === n.tipo))[0];
  const aro: AroDeVenta = {
    ...n, id, colores: coloresPedidos(n.acabado), seccion: "Agregado en el panel", vehiculos: [], condicion: "nuevo", unidad: "juego",
    nota: null, porConfirmar: [], foto: parecido?.foto ?? null, fotoReferencial: true, origen: "panel",
  };
  await editar((g) => { g.nuevos.push(aro); });
  return aro;
}

/** Guarda la foto (ya reducida en el navegador) y devuelve la ruta pública. */
export async function guardarFotoDeAro(id: string, dataUri: string): Promise<string> {
  const m = /^data:image\/(jpeg|png);base64,([A-Za-z0-9+/=]+)$/.exec(dataUri);
  if (!m) throw new Error("La foto tiene que ser JPG o PNG.");
  const bytes = Buffer.from(m[2], "base64");
  const esJpg = bytes[0] === 0xff && bytes[1] === 0xd8;
  const esPng = bytes[0] === 0x89 && bytes[1] === 0x50;
  if (!esJpg && !esPng) throw new Error("El archivo no es una imagen válida.");
  if (bytes.length > 1_500_000) throw new Error("La foto pesa demasiado (máximo 1,5 MB).");
  if (!todosLosArosDeVenta().some((a) => a.id === id)) throw new Error("Ese aro ya no está en la lista.");
  // Con el contenido en el nombre, la misma foto se llama igual en las dos marcas.
  const nombre = `${id}-${createHash("sha1").update(bytes).digest("hex").slice(0, 10)}.${esJpg ? "jpg" : "png"}`;
  await guardarSetting(PREFIJO_FOTO + nombre, { mime: esJpg ? "image/jpeg" : "image/png", base64: m[2] });
  const ruta = `/aros/foto/${nombre}`;
  await cambiarAro(id, { foto: ruta, fotoReferencial: false });
  return ruta;
}

export async function leerFotoDeAro(nombre: string): Promise<{ mime: string; bytes: Buffer } | null> {
  if (!/^[\w.-]+$/.test(nombre)) return null;
  const f = (await leerSetting(PREFIJO_FOTO + nombre)) as { mime: string; base64: string } | null;
  return f ? { mime: f.mime, bytes: Buffer.from(f.base64, "base64") } : null;
}
