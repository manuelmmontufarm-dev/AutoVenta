/**
 * CONECTAR EL WHATSAPP CON UN ENLACE (22-dic-2026).
 *
 * El cliente abre `/conectar-whatsapp#<clave>`, pasa por la ventana de Meta
 * (Embedded Signup con coexistencia) y su número queda conectado a ESTE
 * servicio sin copiar nada. Lo que antes se hacía a mano —token, Phone Number
 * ID, app secret, webhook— lo hace `conectarConCodigo`.
 *
 * Reglas:
 *  · El enlace lo crea soporte, para UN número, vence y sirve una sola vez.
 *  · Nada de la conexión actual se toca hasta que Meta confirmó que el número
 *    es el esperado. Si después algo falla, se vuelve a la conexión anterior.
 *  · El bot queda APAGADO: prenderlo es decisión de Manuel, no del alta.
 *  · No se llama a `/register`: en coexistencia el número ya está registrado, y
 *    registrarlo a mano lo sacaría de la app del celular.
 *
 * Un solo enlace vigente por servicio (settings `alta_whatsapp`): cada cliente
 * es su servicio, así que crear otro anula el anterior.
 *
 * Docs de Meta: …/whatsapp/embedded-signup/onboarding-business-app-users y
 * …/embedded-signup/onboarding-customers-as-a-tech-provider
 */
import { createHash, randomBytes } from "node:crypto";
import { z } from "zod";
import { sql } from "../db/client.js";
import { config } from "../config.js";
import { getChannelConfig, leerCanalGuardado, restaurarCanal, saveChannelConfig } from "./channel.js";
import { getBotPower, setBotPower } from "./botPower.js";
import { reloadWa } from "../wa/client.js";
import { enviarPushAUsuarios } from "./avisosEnLaApp.js";
import { USUARIOS_DE_SOPORTE } from "./avisosASoporte.js";

const CLAVE_DB = "alta_whatsapp";
const TIMEOUT_MS = 15_000;
/** Un intento que murió a medias (deploy, caída) no puede dejar el enlace trabado. */
const INTENTO_COLGADO = "5 minutes";
export const HORAS_DE_VIGENCIA = 72;

/**
 * `message` es lo que lee el cliente: qué hacer, sin jerga. `detalle` es lo que
 * lee soporte en el panel (qué paso rechazó Meta y su código). Ninguno de los
 * dos lleva un secreto.
 */
export class ErrorDeAlta extends Error {
  readonly detalle: string;
  constructor(message: string, readonly http = 400, detalle?: string) {
    super(message);
    this.detalle = detalle ?? message;
  }
}

const REINTENTA = "Meta no terminó la conexión. Vuelve a intentarlo; si pasa otra vez, avísanos.";

const EnlaceSchema = z.object({
  claveHash: z.string(),
  /** Solo dígitos, internacional: 5939… */
  numero: z.string(),
  creadoPor: z.string(),
  creadoAt: z.string(),
  venceAt: z.string(),
  estado: z.enum(["pendiente", "conectando", "conectado"]),
  ultimoError: z.string().nullable().default(null),
  conectadoAt: z.string().nullable().default(null),
  nombre: z.string().nullable().default(null),
  /** null = el permiso no vence. */
  tokenVenceAt: z.string().nullable().default(null),
});
type Enlace = z.infer<typeof EnlaceSchema>;

const hash = (clave: string) => createHash("sha256").update(clave).digest("hex");
const soloDigitos = (t: string) => t.replace(/\D+/g, "");

export function altaDisponible(): boolean {
  const { appId, configId, appSecret } = config.whatsapp.alta;
  return Boolean(appId && configId && appSecret);
}

/** «0991234567» → «593991234567». Ya internacional se deja igual. */
export function numeroInternacional(crudo: string): string | null {
  const n = soloDigitos(crudo);
  const completo = /^0\d{9}$/.test(n) ? `593${n.slice(1)}` : n;
  return /^[1-9]\d{9,14}$/.test(completo) ? completo : null;
}

async function leerEnlace(): Promise<Enlace | null> {
  const [fila] = await sql<{ value: unknown }[]>`select value from settings where key = ${CLAVE_DB}`;
  const leido = EnlaceSchema.safeParse(fila?.value);
  return leido.success ? leido.data : null;
}

export async function crearEnlace(numeroCrudo: string, creadoPor: string): Promise<{ clave: string; numero: string; venceAt: string }> {
  if (!altaDisponible()) {
    throw new ErrorDeAlta("Faltan META_ALTA_APP_ID, META_ALTA_CONFIG_ID o META_ALTA_APP_SECRET en este servicio.", 503);
  }
  const numero = numeroInternacional(numeroCrudo);
  if (!numero) throw new ErrorDeAlta("Escribe el número completo, por ejemplo 0991234567.");
  const clave = randomBytes(24).toString("base64url");
  const enlace: Enlace = {
    claveHash: hash(clave), numero, creadoPor,
    creadoAt: new Date().toISOString(),
    venceAt: new Date(Date.now() + HORAS_DE_VIGENCIA * 3_600_000).toISOString(),
    estado: "pendiente", ultimoError: null, conectadoAt: null, nombre: null, tokenVenceAt: null,
  };
  await sql`
    insert into settings (key, value) values (${CLAVE_DB}, ${sql.json(enlace as never)})
    on conflict (key) do update set value = excluded.value, updated_at = now()
  `;
  return { clave, numero, venceAt: enlace.venceAt };
}

/** Para el panel: en qué quedó el último enlace. Nunca devuelve la clave ni su hash. */
export async function estadoDelEnlace(): Promise<{ disponible: boolean; enlace: Omit<Enlace, "claveHash"> | null }> {
  const enlace = await leerEnlace();
  if (!enlace) return { disponible: altaDisponible(), enlace: null };
  const { claveHash: _oculto, ...visible } = enlace;
  return { disponible: altaDisponible(), enlace: visible };
}

async function enlaceDe(clave: string): Promise<Enlace> {
  const enlace = await leerEnlace();
  if (!enlace || enlace.claveHash !== hash(clave)) throw new ErrorDeAlta("Este enlace no sirve. Pide uno nuevo.", 404);
  if (enlace.estado !== "conectado" && new Date(enlace.venceAt).getTime() < Date.now()) {
    throw new ErrorDeAlta("Este enlace ya venció. Pide uno nuevo.", 410);
  }
  return enlace;
}

/** Lo que la página necesita para abrir la ventana de Meta. */
export async function abrirEnlace(clave: string) {
  const enlace = await enlaceDe(clave);
  return {
    estado: enlace.estado,
    numero: enlace.numero,
    nombre: enlace.nombre,
    appId: config.whatsapp.alta.appId,
    configId: config.whatsapp.alta.configId,
  };
}

/** A soporte, por la app: quien mandó el enlace se entera sin estar mirando el panel. */
function avisar(titulo: string, cuerpo: string): void {
  void enviarPushAUsuarios(USUARIOS_DE_SOPORTE, { titulo, cuerpo, ruta: "#/settings", etiqueta: `alta-${Date.now()}` })
    .catch((e) => console.warn("⚠️ No se pudo avisar del alta:", e instanceof Error ? e.message : e));
}

async function anotar(clave: string, cambios: Partial<Enlace>): Promise<void> {
  await sql`
    update settings set value = value::jsonb || ${sql.json(cambios as never)}::jsonb, updated_at = now()
    where key = ${CLAVE_DB} and value::jsonb->>'claveHash' = ${hash(clave)}
  `;
}

// ── Meta ─────────────────────────────────────────────────────────────────────

interface RespuestaDeMeta { error?: { message?: string; code?: number; error_subcode?: number } }

async function meta<T>(paso: string, ruta: string, init: RequestInit = {}): Promise<T> {
  let respuesta: Response;
  try {
    respuesta = await fetch(`${config.whatsapp.graphBaseUrl}/${ruta}`, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch {
    // El error de fetch puede traer la URL, y la del canje lleva el app secret.
    throw new ErrorDeAlta(REINTENTA, 502, `Meta no respondió al ${paso}.`);
  }
  const cuerpo = (await respuesta.json().catch(() => ({}))) as T & RespuestaDeMeta;
  if (!respuesta.ok || cuerpo.error) {
    const { message, code, error_subcode } = cuerpo.error ?? {};
    const codigo = [code, error_subcode].filter(Boolean).join("/") || respuesta.status;
    throw new ErrorDeAlta(REINTENTA, 502, `Meta rechazó ${paso}: ${message ?? "sin detalle"} (código ${codigo}).`);
  }
  return cuerpo;
}

interface NumeroEnMeta {
  id: string;
  display_phone_number?: string;
  verified_name?: string;
  is_on_biz_app?: boolean;
  platform_type?: string;
}

export const EntradaSchema = z.object({
  clave: z.string().min(20).max(100),
  code: z.string().min(10).max(4000),
  /** Lo avisa la ventana de Meta; si ese aviso se pierde, la cuenta sale del permiso. */
  wabaId: z.string().regex(/^\d{5,30}$/).optional(),
});

/**
 * Del `code` de Meta (dura 5 minutos) al bot conectado.
 * `webhookUrl` la decide el servidor, nunca la petición: es adonde Meta va a
 * mandar los chats de los clientes.
 */
export async function conectarConCodigo(
  entrada: z.infer<typeof EntradaSchema>,
  webhookUrl: string,
): Promise<{ numero: string; nombre: string | null }> {
  const { clave, code, wabaId } = entrada;
  const enlace = await enlaceDe(clave);
  if (enlace.estado === "conectado") throw new ErrorDeAlta("Este número ya quedó conectado con este enlace.", 409);

  // Tomar el enlace en UNA consulta: dos toques al botón no conectan dos veces.
  const tomado = await sql`
    update settings set value = value::jsonb || '{"estado":"conectando","ultimoError":null}'::jsonb, updated_at = now()
    where key = ${CLAVE_DB} and value::jsonb->>'claveHash' = ${hash(clave)}
      and (value::jsonb->>'estado' = 'pendiente'
        or (value::jsonb->>'estado' = 'conectando' and updated_at < now() - ${INTENTO_COLGADO}::interval))
    returning key
  `;
  if (!tomado.length) throw new ErrorDeAlta("Ya se está conectando. Espera un momento.", 409);

  try {
    const hecho = await conectar({ code, wabaId, numero: enlace.numero, webhookUrl });
    await anotar(clave, {
      estado: "conectado", conectadoAt: new Date().toISOString(),
      nombre: hecho.nombre, tokenVenceAt: hecho.tokenVenceAt,
    });
    await sql`
      insert into audit_events (actor, action, entity_type, entity_id, after_value)
      values ('enlace_de_conexion', 'conectar_whatsapp', 'canal', 'global',
        ${sql.json({ numero: enlace.numero, wabaId: hecho.wabaId, phoneId: hecho.phoneId, creadoPor: enlace.creadoPor, tokenVenceAt: hecho.tokenVenceAt })})
    `.catch((e) => console.warn("⚠️ No se guardó el alta en la bitácora:", e));
    console.log(`🔗 WhatsApp conectado por enlace: …${enlace.numero.slice(-4)} (WABA ${hecho.wabaId}). El bot queda apagado.`);
    avisar("WhatsApp conectado", `+${enlace.numero} ya está conectado. El bot sigue apagado hasta que lo enciendas.`);
    return { numero: enlace.numero, nombre: hecho.nombre };
  } catch (error) {
    const visible = error instanceof ErrorDeAlta ? error : new ErrorDeAlta("Algo falló de nuestro lado al guardar la conexión.", 500);
    if (visible !== error) console.error("❌ Alta de WhatsApp:", error);
    else console.warn(`⚠️ Alta de WhatsApp sin terminar: ${visible.detalle}`);
    await anotar(clave, { estado: "pendiente", ultimoError: visible.detalle }).catch(() => undefined);
    avisar("El cliente no pudo conectar su WhatsApp", visible.detalle);
    throw visible;
  }
}

async function conectar(p: { code: string; wabaId?: string; numero: string; webhookUrl: string }) {
  const { appId, appSecret } = config.whatsapp.alta;

  // 1. El code por el permiso del negocio.
  const { access_token: token } = await meta<{ access_token?: string }>(
    "canjear el permiso",
    `oauth/access_token?${new URLSearchParams({ client_id: appId, client_secret: appSecret, code: p.code })}`,
  );
  if (!token) throw new ErrorDeAlta(REINTENTA, 502, "Meta no devolvió el permiso.");
  const auth = { Authorization: `Bearer ${token}` };

  // 2. De qué app es y cuándo vence.
  const { data: permiso } = await meta<{
    data?: {
      app_id?: string; is_valid?: boolean; expires_at?: number;
      granular_scopes?: { scope: string; target_ids?: string[] }[];
    };
  }>(
    "revisar el permiso",
    `debug_token?input_token=${encodeURIComponent(token)}`,
    { headers: { Authorization: `Bearer ${appId}|${appSecret}` } },
  );
  if (!permiso?.is_valid || String(permiso.app_id) !== appId) {
    throw new ErrorDeAlta(REINTENTA, 502, "El permiso que dio Meta no es válido o es de otra app.");
  }

  // 3. ¿Es el número para el que se hizo el enlace? Lo dice Meta, no la página.
  const cuentas = new Set([
    ...(p.wabaId ? [p.wabaId] : []),
    ...(permiso.granular_scopes ?? [])
      .filter((s) => s.scope.startsWith("whatsapp_business_")).flatMap((s) => s.target_ids ?? []),
  ]);
  let wabaId = "";
  let numero: NumeroEnMeta | undefined;
  for (const cuenta of cuentas) {
    const { data: numeros = [] } = await meta<{ data?: NumeroEnMeta[] }>(
      "leer el número",
      `${cuenta}/phone_numbers?fields=id,display_phone_number,verified_name,is_on_biz_app,platform_type&limit=100`,
      { headers: auth },
    );
    numero = numeros.find((n) => soloDigitos(n.display_phone_number ?? "") === p.numero);
    if (numero) { wabaId = cuenta; break; }
  }
  if (!numero) throw new ErrorDeAlta(`En la ventana de Meta se usó otro número. Este enlace es para el +${p.numero}: vuelve a intentarlo y escribe ese.`, 409);
  if (numero.is_on_biz_app === false) {
    throw new ErrorDeAlta("Faltó aceptar la conexión en el celular. Vuelve a intentarlo y, cuando llegue el mensaje de Facebook, toca «Conectar».", 409);
  }

  // 4. Recién acá se toca lo nuestro. El bot se apaga ANTES de que entre un mensaje.
  const canalAnterior = await leerCanalGuardado();
  const botAnterior = await getBotPower();
  await setBotPower({ activo: false, motivo: "WhatsApp recién conectado: falta probarlo y encenderlo" });
  try {
    const verifyToken = (await getChannelConfig()).verifyToken || `autoventa-${randomBytes(9).toString("hex")}`;
    await saveChannelConfig({ token, phoneId: numero.id, appSecret, verifyToken, wabaId });
    // El webhook tiene que contestar ANTES de suscribir: Meta lo llama en el acto.
    if (!(await reloadWa())) throw new ErrorDeAlta(REINTENTA, 500, "El webhook no se pudo activar.");

    // 5. Los chats de esta cuenta llegan a ESTE servicio, no al de otro cliente.
    const suscribir = (body?: object) => meta("suscribir los mensajes", `${wabaId}/subscribed_apps`, {
      method: "POST",
      headers: { ...auth, "Content-Type": "application/json" },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    await suscribir();
    await suscribir({ override_callback_uri: p.webhookUrl, verify_token: verifyToken });
    const { data: apps = [] } = await meta<{ data?: { override_callback_uri?: string }[] }>(
      "comprobar los mensajes", `${wabaId}/subscribed_apps`, { headers: auth },
    );
    if (!apps.some((a) => a.override_callback_uri === p.webhookUrl)) {
      throw new ErrorDeAlta(REINTENTA, 502, "Meta no confirmó adónde mandar los mensajes.");
    }
  } catch (error) {
    await restaurarCanal(canalAnterior);
    await reloadWa();
    await setBotPower({ activo: botAnterior.activo, motivo: botAnterior.motivo });
    throw error;
  }

  return {
    wabaId,
    phoneId: numero.id,
    nombre: numero.verified_name ?? null,
    tokenVenceAt: permiso.expires_at ? new Date(permiso.expires_at * 1000).toISOString() : null,
  };
}
