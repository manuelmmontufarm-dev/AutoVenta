/**
 * QUÉ MARCA SE ESTÁ MIRANDO (3-dic-2026).
 *
 * Competimotor y Mundillantas son del mismo dueño; cada una tiene su servicio
 * y su panel. Con el acceso «Ver las dos marcas» (lo da soporte en Ajustes →
 * Usuarios), el nombre del negocio de arriba se vuelve un selector:
 *
 *   · la propia  — el panel por el que se entró, como siempre;
 *   · la hermana — TODO el panel pasa a mostrar la otra marca;
 *   · las dos    — un resumen con las dos juntas (`screens/LasDos.tsx`).
 *
 * Cómo: el panel entero pide `/api/…`. Mirando la hermana, `instalarPuente`
 * cambia cada pedido a `/marca-hermana/api/…` y el servidor lo reenvía al otro
 * servicio (`app/src/server/marcaHermana.ts`). Ninguna pantalla se entera, y
 * por eso cambiar de marca RECARGA la página: es la forma de garantizar que no
 * quede en pantalla ni un chat de la marca anterior.
 *
 * Lo que es de cada panel NO cambia de lado: el login, los usuarios, los
 * permisos y las notificaciones del teléfono siguen siendo los del panel por
 * el que se entró.
 */
import { useEffect, useState } from "react";
import { authHeaders } from "./realSource";

export type Seleccion = "propia" | "hermana" | "ambas";

const GUARDADA = "autoventa_marca_v1";
/** La ruta del resumen de las dos marcas. */
export const RUTA_LAS_DOS = "#/las-dos";

/** Por dónde va lo de la otra marca. */
export const PREFIJO_PUENTE = "/marca-hermana";

/**
 * Lo que siempre se le pide al panel por el que se entró, se mire la marca que
 * se mire. `/api/status` entra acá porque de ahí salen los permisos del usuario.
 */
const SIEMPRE_PROPIO = [/^\/api\/auth(\/|$)/, /^\/api\/status(\?|$)/, /^\/api\/marcas(\?|$)/, /^\/api\/hub-users(\/|\?|$)/, /^\/api\/hub\/push(\/|$)/];

function leer(): Seleccion {
  try {
    const v = window.localStorage.getItem(GUARDADA);
    return v === "hermana" || v === "ambas" ? v : "propia";
  } catch {
    return "propia";
  }
}

function guardar(s: Seleccion): void {
  try {
    if (s === "propia") window.localStorage.removeItem(GUARDADA);
    else window.localStorage.setItem(GUARDADA, s);
  } catch {
    /* sin almacenamiento: se queda en la propia */
  }
}

let seleccion: Seleccion = "propia";

/** Qué marca se está mirando. Fija desde que carga la página (cambiar recarga). */
export function seleccionActual(): Seleccion {
  return seleccion;
}

/** ¿Este pedido tiene que ir a la otra marca? Pura, para poder probarla. */
export function rutaPorElPuente(url: string, sel: Seleccion): string {
  if (sel !== "hermana") return url;
  if (!url.startsWith("/api/")) return url;
  if (SIEMPRE_PROPIO.some((r) => r.test(url))) return url;
  return `${PREFIJO_PUENTE}${url}`;
}

/** El `fetch` del navegador, sin el puente: para lo que es de ESTE panel. */
let fetchPropio: typeof window.fetch = (...args) => window.fetch(...args);

/** Pedir algo a la marca que uno elija, se esté mirando la que se esté mirando. */
export function pedirA(marca: "propia" | "hermana", url: string, init?: RequestInit): Promise<Response> {
  return fetchPropio(marca === "hermana" ? `${PREFIJO_PUENTE}${url}` : url, init);
}

function volverALaPropia(): void {
  guardar("propia");
  if (window.location.hash.startsWith(RUTA_LAS_DOS)) window.location.hash = "#/inbox";
  window.location.reload();
}

/**
 * Se llama UNA vez, antes de pintar nada (`main.tsx`).
 *
 * Una notificación del teléfono siempre es de la marca propia (el teléfono se
 * suscribe solo a su panel): si se abre desde una, se vuelve a la propia antes
 * de pedir nada — si no, «abrir el chat 123» abriría el 123 de la otra marca.
 */
export function instalarPuente(): void {
  seleccion = leer();
  const direccion = new URL(window.location.href);
  if (direccion.searchParams.has("aviso")) {
    // `?aviso=hermana` (5-dic-2026): el aviso lo mandó el servicio de la otra
    // marca a esta app; se abre mirando ESA marca.
    const destino: Seleccion = direccion.searchParams.get("aviso") === "hermana" ? "hermana" : "propia";
    direccion.searchParams.delete("aviso");
    window.history.replaceState(null, "", direccion.toString());
    if (seleccion !== destino) {
      seleccion = destino;
      guardar(destino);
    }
  }
  if (seleccion === "ambas" && !window.location.hash.startsWith(RUTA_LAS_DOS)) window.location.hash = RUTA_LAS_DOS;
  if (seleccion !== "ambas" && window.location.hash.startsWith(RUTA_LAS_DOS)) window.location.hash = "#/inbox";

  const original = window.fetch.bind(window);
  fetchPropio = original;
  window.fetch = async (input, init) => {
    if (typeof input !== "string") return original(input, init);
    const destino = rutaPorElPuente(input, seleccion);
    const respuesta = await original(destino, init);
    // El puente se cerró (le quitaron el acceso, o ya no hay otra marca): se
    // vuelve a la propia en vez de dejar un panel entero de errores. Un error
    // DEL otro servicio (o que esté caído) no entra acá: ese se muestra.
    if (destino !== input && respuesta.headers.get("x-puente") === "cerrado" && (respuesta.status === 403 || respuesta.status === 404)) {
      volverALaPropia();
    }
    return respuesta;
  };
}

/** Al cerrar sesión: quien entre después empieza en la marca de este panel. */
export function olvidarMarca(): void {
  guardar("propia");
}

/** Elegir marca desde el selector: guarda y recarga en la pantalla que toca. */
export function elegirMarca(nueva: Seleccion, ruta?: string): void {
  if (nueva === seleccion && !ruta) return;
  guardar(nueva);
  window.location.hash = nueva === "ambas" ? RUTA_LAS_DOS : ruta ?? "#/inbox";
  window.location.reload();
}

/**
 * Una notificación tocada con la app abierta (ver `main.tsx`): si se estaba
 * mirando la otra marca, se vuelve a la propia y se abre ahí. Devuelve `true`
 * si se encargó (la página se está recargando).
 */
export function abrirRutaPropia(ruta: string): boolean {
  return abrirRutaDeMarca(ruta, "propia");
}

/**
 * Lo mismo, para un aviso de cualquiera de las dos marcas: si no se está
 * mirando la marca del aviso, se cambia a ella (recarga) y se abre ahí.
 */
export function abrirRutaDeMarca(ruta: string, marca: "propia" | "hermana"): boolean {
  if (seleccion === marca) return false;
  guardar(marca);
  window.location.hash = ruta;
  window.location.reload();
  return true;
}

// ── Lo que pinta el selector ─────────────────────────────────────────────────

export interface Marcas {
  /** El panel por el que se entró. */
  propia: { id: string; nombre: string };
  /** La otra marca, si hay una conectada Y este usuario puede verla. */
  hermana: { nombre: string } | null;
  /** Hay otra marca conectada a este panel (aunque este usuario no la vea). */
  configurada: boolean;
  /** Este usuario puede dar el acceso a otros (soporte). */
  daElPermiso: boolean;
}

let marcas: Marcas | null = null;
let pedido: Promise<void> | null = null;
const oyentes = new Set<() => void>();

function esMarcas(x: unknown): x is Marcas {
  const m = x as Partial<Marcas> | null;
  return Boolean(m && typeof m.propia?.nombre === "string" && (m.hermana === null || typeof m.hermana?.nombre === "string"));
}

export function cargarMarcas(forzar = false): Promise<void> {
  if (pedido && !forzar) return pedido;
  pedido = (async () => {
    try {
      const r = await fetchPropio("/api/marcas", { headers: authHeaders() });
      if (!r.ok) {
        // Sin credencial todavía (antes del login) o servidor viejo: se
        // reintenta después; mientras, no hay selector.
        pedido = null;
        return;
      }
      const dato = (await r.json()) as unknown;
      if (!esMarcas(dato)) {
        pedido = null;
        return;
      }
      marcas = dato;
      oyentes.forEach((f) => f());
      // Se guardó «la hermana» o «las dos» pero ya no se puede: a la propia.
      if (!dato.hermana && seleccion !== "propia") volverALaPropia();
    } catch {
      pedido = null;
    }
  })();
  return pedido;
}

/** Las marcas desde un componente. `null` mientras no se sabe (o sin sesión). */
export function useMarcas(): Marcas | null {
  const [, repintar] = useState(0);
  useEffect(() => {
    const oyente = () => repintar((x) => x + 1);
    oyentes.add(oyente);
    void cargarMarcas();
    return () => { oyentes.delete(oyente); };
  }, []);
  return marcas;
}
