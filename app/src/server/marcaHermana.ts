/**
 * EL PUENTE A LA MARCA HERMANA (3-dic-2026).
 *
 * Competimotor y Mundillantas son del mismo dueño pero cada una es su servicio
 * y su base (un número de WhatsApp por servicio). Jenny y Manuel quieren ver
 * las dos desde UN panel: arriba, donde dice el nombre del negocio, se elige
 * Competimotor, Mundillantas o las dos.
 *
 * El panel sigue hablando solo con SU servidor. Cuando el usuario elige la
 * otra marca, el panel pide `/marca-hermana/api/…` en vez de `/api/…` y este
 * archivo reenvía la petición al otro servicio con la clave de ese servicio
 * (`MARCA_HERMANA_KEY`). El navegador nunca ve esa clave ni necesita una
 * sesión allá.
 *
 * Tres candados:
 *  1. Sin `MARCA_HERMANA_URL` + `MARCA_HERMANA_KEY` el puente no existe (404).
 *     Depot no los tiene: para Depot nada cambia.
 *  2. Pasa quien tiene el permiso `verOtraMarca` (Ajustes → Usuarios; lo da
 *     soporte), soporte, o la clave cruda.
 *  3. Lo que es de CADA panel no cruza: el login, los usuarios y las
 *     notificaciones del teléfono. Las credenciales de WhatsApp de la otra
 *     marca, solo soporte.
 *
 * Al otro lado llega QUIÉN es (`x-puente-usuario`), para que allá valgan su
 * nivel (admin/asesor) y su nombre en vez de entrar como «la clave de todo».
 */
import http from "node:http";
import https from "node:https";
import express from "express";
import { negocio } from "../negocio/index.js";
import { esUsuarioDeSoporte } from "../services/avisosASoporte.js";
import { permisosDeUsuario, type Usuario } from "./auth.js";

export interface ConfigDelPuente {
  /** Origen del otro servicio, sin barra final: `https://otra.up.railway.app`. */
  url: string;
  /** La `ADMIN_KEY` del otro servicio. */
  clave: string;
}

/** Marca de las respuestas que da el PUENTE (no el otro servicio). */
export const CABECERA_PUENTE = "x-puente";
/** Quién pide, para el otro lado. Solo vale junto a la clave del servicio. */
export const CABECERA_USUARIO = "x-puente-usuario";

export function configDelPuente(env: NodeJS.ProcessEnv = process.env): ConfigDelPuente | null {
  const url = (env.MARCA_HERMANA_URL ?? "").trim().replace(/\/+$/, "");
  const clave = (env.MARCA_HERMANA_KEY ?? "").trim();
  if (!url || !clave) return null;
  try {
    const u = new URL(url);
    if (u.protocol !== "https:" && u.protocol !== "http:") return null;
    return { url: u.origin, clave };
  } catch {
    return null;
  }
}

/** ¿Este usuario puede mirar la otra marca? Sin usuario = clave cruda = sí. */
export function puedeVerOtraMarca(usuario: Usuario | undefined | null): boolean {
  if (!usuario) return true;
  if (esUsuarioDeSoporte(usuario.id)) return true;
  return permisosDeUsuario(usuario.id).verOtraMarca === true;
}

type Veredicto = "pasa" | "de_cada_panel" | "solo_soporte";

/**
 * Qué hace el puente con cada ruta (`ruta` = lo que va después de `/api`).
 * Lo que es de cada panel se administra entrando a ese panel.
 */
export function veredictoDeRuta(ruta: string): Veredicto {
  const r = ruta.toLowerCase();
  const es = (prefijo: string) => r === prefijo || r.startsWith(`${prefijo}/`);
  if (es("/auth") || es("/hub-users") || es("/hub/push") || es("/marcas")) return "de_cada_panel";
  if (es("/channel")) return "solo_soporte";
  return "pasa";
}

/**
 * Arma la dirección del otro lado. `null` si la ruta intenta salirse de
 * `/api/` (`/../webhook`, `%2e%2e`): el puente solo abre el panel, no el resto
 * del servicio.
 */
export function destinoDelPuente(config: ConfigDelPuente, urlRelativa: string): URL | null {
  if (!urlRelativa.startsWith("/") || urlRelativa.startsWith("//") || urlRelativa.includes("\\")) return null;
  let destino: URL;
  try {
    destino = new URL(`${config.url}/api${urlRelativa}`);
  } catch {
    return null;
  }
  if (destino.origin !== config.url) return null;
  if (!destino.pathname.startsWith("/api/")) return null;
  return destino;
}

/** El usuario en un header: JSON en base64url (los nombres llevan tildes). */
export function codificarUsuario(usuario: Usuario): string {
  return Buffer.from(JSON.stringify({ id: usuario.id, nombre: usuario.nombre, rol: usuario.rol }), "utf8").toString("base64url");
}

/**
 * Lo lee el OTRO lado, y solo después de comprobar la clave del servicio (ver
 * `exigirCredencial`). Cualquier cosa rara es `null`: se entra como clave cruda.
 */
export function leerUsuarioDelPuente(valor: string | undefined): Usuario | null {
  if (!valor || valor.length > 600) return null;
  try {
    const dato = JSON.parse(Buffer.from(valor, "base64url").toString("utf8")) as Partial<Usuario> | null;
    if (!dato || typeof dato.id !== "string" || typeof dato.nombre !== "string") return null;
    if (dato.rol !== "admin" && dato.rol !== "asesor") return null;
    if (!/^[a-z0-9][a-z0-9._-]{1,29}$/.test(dato.id) || !dato.nombre.trim() || dato.nombre.length > 60) return null;
    return { id: dato.id, nombre: dato.nombre, rol: dato.rol };
  } catch {
    return null;
  }
}

// ── El nombre de la otra marca (para el selector) ────────────────────────────

const NOMBRE_TTL_MS = 10 * 60_000;
let nombreGuardado: { url: string; nombre: string; hasta: number } | null = null;

/** Solo para pruebas. */
export function olvidarNombreDeLaHermana(): void {
  nombreGuardado = null;
}

/**
 * Se le pregunta al otro servicio (`/api/negocio`) y se recuerda 10 minutos.
 * Si no contesta: `MARCA_HERMANA_NOMBRE`, o la otra marca que el perfil ya
 * conoce, o un nombre neutro — el selector nunca se queda sin texto.
 */
export async function nombreDeLaHermana(config: ConfigDelPuente, env: NodeJS.ProcessEnv = process.env): Promise<string> {
  if (nombreGuardado && nombreGuardado.url === config.url && nombreGuardado.hasta > Date.now()) return nombreGuardado.nombre;
  const respaldo = (env.MARCA_HERMANA_NOMBRE ?? "").trim() || negocio.marcasHermanas?.[0] || "La otra marca";
  try {
    const r = await fetch(`${config.url}/api/negocio`, {
      headers: { "x-admin-key": config.clave },
      signal: AbortSignal.timeout(4000),
    });
    if (!r.ok) return respaldo;
    const dato = (await r.json()) as { nombre?: unknown; negocio?: { nombre?: unknown } };
    const nombre = typeof dato.nombre === "string" ? dato.nombre : typeof dato.negocio?.nombre === "string" ? dato.negocio.nombre : "";
    if (!nombre.trim()) return respaldo;
    nombreGuardado = { url: config.url, nombre: nombre.trim(), hasta: Date.now() + NOMBRE_TTL_MS };
    return nombreGuardado.nombre;
  } catch {
    return respaldo;
  }
}

/** Lo que el panel necesita para pintar el selector. Va en `GET /api/marcas`. */
export async function marcasParaElPanel(
  usuario: Usuario | undefined | null,
  env: NodeJS.ProcessEnv = process.env,
): Promise<{ propia: { id: string; nombre: string }; hermana: { nombre: string } | null; configurada: boolean; daElPermiso: boolean }> {
  const config = configDelPuente(env);
  const puede = Boolean(config) && puedeVerOtraMarca(usuario);
  return {
    propia: { id: negocio.id, nombre: negocio.nombre },
    hermana: config && puede ? { nombre: await nombreDeLaHermana(config, env) } : null,
    // Para Ajustes → Usuarios: ¿tiene sentido mostrar el interruptor, y a quién?
    configurada: Boolean(config),
    daElPermiso: !usuario || esUsuarioDeSoporte(usuario.id),
  };
}

// ── El reenvío ───────────────────────────────────────────────────────────────

/** Lo único que cruza de la petición del panel. La credencial NUNCA. */
const CABECERAS_DE_IDA = ["content-type", "content-length", "accept", "accept-language", "range", "if-none-match", "if-modified-since", "last-event-id", "cache-control"];
/** De la respuesta no vuelven las de conexión, las cookies ni el CORS del otro servicio. */
const CABECERAS_QUE_NO_VUELVEN = /^(connection|keep-alive|transfer-encoding|upgrade|proxy-.*|set-cookie|access-control-.*|strict-transport-security|alt-svc)$/i;

function cerrar(res: express.Response, estado: number, error: string): void {
  if (res.headersSent) {
    res.end();
    return;
  }
  res.status(estado).set(CABECERA_PUENTE, "cerrado").json({ ok: false, error, puente: "cerrado" });
}

/**
 * El router de `/marca-hermana/api`. `exigirCredencial` llega de afuera para no
 * importar `admin.ts` desde acá (él importa este archivo).
 */
export function createPuenteRouter(
  exigirCredencial: express.RequestHandler,
  leerConfig: () => ConfigDelPuente | null = () => configDelPuente(),
  /** Cada cuánto se vuelve a mirar el permiso de quien tiene los eventos en vivo abiertos. */
  vigilarCadaMs = 30_000,
): express.Router {
  const router = express.Router();

  router.use((req, res, next) => {
    // Sin las dos variables el puente no existe: ni siquiera pide credencial.
    if (!leerConfig()) {
      res.status(404).set(CABECERA_PUENTE, "cerrado").json({ ok: false, error: "Este panel no tiene otra marca conectada.", puente: "cerrado" });
      return;
    }
    next();
  });

  router.use(exigirCredencial);

  router.use((req, res) => {
    const config = leerConfig();
    if (!config) {
      cerrar(res, 404, "Este panel no tiene otra marca conectada.");
      return;
    }
    if (!puedeVerOtraMarca(req.usuario)) {
      cerrar(res, 403, "Tu usuario no tiene acceso a la otra marca. Pídeselo a soporte.");
      return;
    }
    const destino = destinoDelPuente(config, req.url);
    if (!destino) {
      cerrar(res, 400, "Ruta no válida.");
      return;
    }
    const veredicto = veredictoDeRuta(destino.pathname.slice("/api".length));
    if (veredicto === "de_cada_panel") {
      cerrar(res, 403, "Esto se administra entrando al panel de esa marca.");
      return;
    }
    if (veredicto === "solo_soporte" && req.usuario && !esUsuarioDeSoporte(req.usuario.id)) {
      cerrar(res, 403, "La conexión de WhatsApp de la otra marca la maneja soporte.");
      return;
    }

    const headers: Record<string, string> = { "x-admin-key": config.clave };
    for (const nombre of CABECERAS_DE_IDA) {
      const valor = req.header(nombre);
      if (valor) headers[nombre] = valor;
    }
    if (req.usuario) headers[CABECERA_USUARIO] = codificarUsuario(req.usuario);

    const pedir = destino.protocol === "https:" ? https.request : http.request;
    const ida = pedir(destino, { method: req.method, headers }, (vuelta) => {
      res.status(vuelta.statusCode ?? 502);
      for (const [nombre, valor] of Object.entries(vuelta.headers)) {
        if (valor === undefined || CABECERAS_QUE_NO_VUELVEN.test(nombre)) continue;
        res.setHeader(nombre, valor);
      }
      res.setHeader(CABECERA_PUENTE, "abierto");
      // Los eventos en vivo (SSE) tienen que salir al instante, sin esperar a
      // que se llene un búfer.
      res.flushHeaders();
      vuelta.pipe(res);
      // Los eventos en vivo quedan abiertos horas: el permiso se miró una vez,
      // al abrir. Si soporte se lo quita mientras tanto, se corta acá — sin
      // esto seguiría viendo llegar los chats de la otra marca hasta recargar.
      if (req.usuario && String(vuelta.headers["content-type"] ?? "").includes("text/event-stream")) {
        const vigila = setInterval(() => {
          if (puedeVerOtraMarca(req.usuario)) return;
          ida.destroy();
          res.end();
        }, vigilarCadaMs);
        res.on("close", () => clearInterval(vigila));
      }
    });
    // Un servicio que no contesta no puede dejar al panel colgado para siempre;
    // los eventos en vivo mandan su latido cada pocos segundos y no caen acá.
    ida.setTimeout(120_000, () => ida.destroy(new Error("La otra marca no contestó a tiempo")));
    ida.on("error", (error) => {
      console.error("⚠️ Puente a la marca hermana:", error.message);
      cerrarPorCaida(res);
    });
    // El panel cerró (cambió de pantalla, cerró la pestaña): se corta allá también.
    res.on("close", () => {
      if (!res.writableEnded) ida.destroy();
    });
    req.pipe(ida);
  });

  return router;
}

/** El otro servicio está caído o reiniciando: 502, sin tumbar la selección del panel. */
function cerrarPorCaida(res: express.Response): void {
  if (res.headersSent) {
    res.end();
    return;
  }
  res.status(502).set(CABECERA_PUENTE, "caido").json({ ok: false, error: "La otra marca no está contestando. Intenta de nuevo en un momento." });
}
