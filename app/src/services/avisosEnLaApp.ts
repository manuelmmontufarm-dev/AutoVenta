/**
 * AVISOS EN LA APP DEL TELÉFONO (22-nov-2026).
 *
 * Manuel instaló el panel como app y pidió repartir los avisos así:
 *
 *  · por WHATSAPP lo que pide actuar ya (el cliente quiere un asesor, está
 *    listo para pagar, hay una cita, el Excel de stock, el resumen del día);
 *  · por la APP lo que conviene saber pero no pide hacer nada (cotización
 *    enviada, venta confirmada).
 *
 * Y la app tiene que «detectar» cuándo un asesor activa las notificaciones:
 * desde ese momento sus avisos de la segunda lista dejan de salir por WhatsApp
 * y le llegan por la app. Quien no la activó sigue recibiendo todo por
 * WhatsApp, como siempre: nadie se queda sin aviso por no tener la app.
 *
 * Los urgentes siguen por WhatsApp para todos, y a quien tiene la app le llegan
 * ADEMÁS por ahí: si su ventana de 24 h está cerrada el WhatsApp rebota (Meta
 * 131047) y la notificación de la app no depende de esa ventana.
 */
import webpush from "web-push";
import { config } from "../config.js";
import { sql } from "../db/client.js";
import { negocio } from "../negocio/index.js";
import { configDelPuente } from "./puenteConfig.js";
import { tel9 } from "./fuentes/contifico.js";
import type { AdvisorEventType } from "./advisorNotifications.js";

/**
 * Lo que va por la app cuando el asesor la tiene activada. Fuente única: Ajustes
 * y el historial leen de acá. «Cliente nuevo asignado» y «respondió a una
 * cotización vieja» todavía no existen como avisos; cuando existan, van aquí.
 */
export const EVENTOS_POR_LA_APP: readonly AdvisorEventType[] = ["quote_created", "venta_confirmada"];

export const vaPorLaApp = (evento: AdvisorEventType): boolean => EVENTOS_POR_LA_APP.includes(evento);

/**
 * LO QUE YA NO SUENA UNO POR UNO (checklist v3, R-19, 24-dic-2026).
 *
 * Joaquín: tantos avisos de «cotización enviada» tapan los que piden actuar.
 * Estos eventos se siguen guardando —salen en el historial de Avisos, con su
 * chat— pero no mandan WhatsApp ni notificación a nadie. Los chats nuevos y
 * los cambios de etapa nunca avisaron uno por uno; si algún día se agregan
 * como evento, van en esta lista.
 *
 * «¡Venta del bot!» NO va acá (Manuel, 24-dic-2026): una venta tiene que sonar
 * en la app. Sigue el camino de `EVENTOS_POR_LA_APP`: por la app a quien la
 * tiene, por WhatsApp a quien no.
 */
export const EVENTOS_SOLO_HISTORIAL: readonly AdvisorEventType[] = ["quote_created"];

export const soloAlHistorial = (evento: AdvisorEventType): boolean => EVENTOS_SOLO_HISTORIAL.includes(evento);

/** Con lo que empieza el `error` de un aviso guardado sin sonar. */
export const MARCA_SIN_SONAR = "Sin sonar";

// ── Claves de firma (VAPID) ──────────────────────────────────────────────────

let claves: { publicKey: string; privateKey: string } | null = null;

/** Las claves con que se firman los avisos. Se crean solas la primera vez. */
export async function clavesPush(): Promise<{ publicKey: string; privateKey: string }> {
  if (claves) return claves;
  const [fila] = await sql<{ public_key: string; private_key: string }[]>`
    select public_key, private_key from push_keys where id = 1
  `;
  if (fila) {
    claves = { publicKey: fila.public_key, privateKey: fila.private_key };
    return claves;
  }
  const nuevas = webpush.generateVAPIDKeys();
  // Dos arranques a la vez: gana el primero y los dos leen lo mismo.
  await sql`
    insert into push_keys (id, public_key, private_key)
    values (1, ${nuevas.publicKey}, ${nuevas.privateKey})
    on conflict (id) do nothing
  `;
  const [guardada] = await sql<{ public_key: string; private_key: string }[]>`
    select public_key, private_key from push_keys where id = 1
  `;
  claves = { publicKey: guardada.public_key, privateKey: guardada.private_key };
  return claves;
}

export function olvidarClavesPush(): void {
  claves = null;
}

// ── Suscripciones ────────────────────────────────────────────────────────────

export interface SuscripcionEntrante {
  endpoint: string;
  keys: { p256dh: string; auth: string };
}

export function leerSuscripcion(valor: unknown): SuscripcionEntrante | null {
  const s = valor as Partial<SuscripcionEntrante> | null;
  const endpoint = String(s?.endpoint ?? "");
  const p256dh = String(s?.keys?.p256dh ?? "");
  const auth = String(s?.keys?.auth ?? "");
  if (!/^https:\/\/[^\s]{10,1000}$/.test(endpoint) || p256dh.length < 20 || auth.length < 8) return null;
  return { endpoint, keys: { p256dh, auth } };
}

/**
 * Guarda (o actualiza) el teléfono que activó las notificaciones. `advisorPhone`
 * es el número de WhatsApp de ese asesor en la lista de avisos: con él se sabe
 * qué avisos dejar de mandarle por WhatsApp. Vacío = solo quiere ver el historial.
 */
export async function guardarSuscripcion(input: {
  userId: string;
  userName: string;
  advisorPhone: string | null;
  suscripcion: SuscripcionEntrante;
  userAgent?: string | null;
}): Promise<void> {
  const telefono = input.advisorPhone ? String(input.advisorPhone).replace(/\D/g, "") : null;
  await sql`
    insert into push_subscriptions (user_id, user_name, advisor_phone, endpoint, p256dh, auth, user_agent)
    values (${input.userId}, ${input.userName}, ${telefono || null}, ${input.suscripcion.endpoint},
      ${input.suscripcion.keys.p256dh}, ${input.suscripcion.keys.auth}, ${(input.userAgent ?? "").slice(0, 300) || null})
    on conflict (endpoint) do update set
      user_id = excluded.user_id, user_name = excluded.user_name, advisor_phone = excluded.advisor_phone,
      p256dh = excluded.p256dh, auth = excluded.auth, user_agent = excluded.user_agent, failed_count = 0
  `;
}

export async function borrarSuscripcion(endpoint: string): Promise<void> {
  await sql`delete from push_subscriptions where endpoint = ${endpoint}`;
}

/**
 * Los teléfonos de este usuario que se activaron SIN número de asesor (no se
 * supo quién era) quedan ligados a ese número. Sin esto el teléfono está
 * registrado pero no le llega ningún aviso. Devuelve cuántos ligó.
 */
export async function ligarSuscripcionesSinNumero(userId: string, advisorPhone: string): Promise<number> {
  const telefono = String(advisorPhone).replace(/\D/g, "");
  if (!telefono) return 0;
  const filas = await sql`
    update push_subscriptions set advisor_phone = ${telefono}
    where user_id = ${userId} and (advisor_phone is null or advisor_phone = '')
    returning id
  `;
  return filas.length;
}

/** El asesor (teléfono) que este usuario dijo ser al activar las notificaciones. */
export async function telefonoDelUsuario(userId: string): Promise<string | null> {
  const [fila] = await sql<{ advisor_phone: string | null }[]>`
    select advisor_phone from push_subscriptions
    where user_id = ${userId} and advisor_phone is not null
    order by created_at desc limit 1
  `;
  return fila?.advisor_phone ?? null;
}

/**
 * Los asesores (por los últimos 9 dígitos de su número) que tienen la app
 * activada en algún teléfono. Si la tabla no se puede leer, nadie: el aviso
 * sale por WhatsApp como siempre, que es el lado seguro.
 */
export async function asesoresConApp(): Promise<Set<string>> {
  try {
    const filas = await sql<{ advisor_phone: string }[]>`
      select distinct advisor_phone from push_subscriptions
      where advisor_phone is not null and failed_count < 5
    `;
    return new Set(filas.map((f) => tel9(f.advisor_phone)).filter((t): t is string => Boolean(t)));
  } catch (error) {
    console.error("⚠️ No se pudo leer push_subscriptions:", error instanceof Error ? error.message : error);
    return new Set();
  }
}

/**
 * SOLO POR LA APP. Empezó el 28-nov-2026 como un pedido de Manuel para él solo
 * (`settings.avisos_solo_app`); desde el checklist v3 (R-14, 24-dic-2026) vale
 * para TODOS: quien tiene la app activada recibe todo por la app y nada por
 * WhatsApp. Meta bloqueó el número de Depot en diciembre y los avisos
 * automáticos a los asesores son justo lo que parece spam.
 *
 * Solo cuenta quien tiene la app activada de verdad: si borra la app o la
 * suscripción falla 5 veces, vuelve a recibir por WhatsApp sin que nadie toque
 * nada (salvo que el dueño haya apagado el WhatsApp para todos: ver
 * `whatsappApagado` en frenoDeAvisos.ts). Y en cada aviso, el WhatsApp solo se
 * le quita si la notificación de verdad salió.
 *
 * Devuelve los últimos 9 dígitos (`tel9`) de esos teléfonos.
 */
export async function soloPorLaApp(): Promise<Set<string>> {
  return asesoresConApp();
}

/**
 * La regla de ANTES del checklist v3: solo quien lo pidió (`avisos_solo_app`) y
 * además tiene la app. La siguen usando los avisos a SOPORTE («el bot no está
 * respondiendo»): esos salen a propósito por la app Y por WhatsApp, porque si
 * la notificación falla no hay segundo aviso, y R-14 habla de los avisos a los
 * asesores del negocio, no de la alarma de soporte.
 */
export async function soloPorLaAppPorPedido(): Promise<Set<string>> {
  try {
    const pedidos = await pidieronSoloPorLaApp();
    if (!pedidos.size) return pedidos;
    const conApp = await asesoresConApp();
    return new Set([...pedidos].filter((t) => conApp.has(t)));
  } catch (error) {
    console.error("⚠️ No se pudo leer avisos_solo_app:", error instanceof Error ? error.message : error);
    return new Set();
  }
}

/**
 * Quienes PIDIERON todo por la app, tengan o no la app activada en ESTE panel.
 * Sirve para la marca hermana (5-dic-2026): quien usa una sola app para las dos
 * marcas la tiene activada en el otro panel, y el aviso le llega por allá
 * (`enviarPushALaHermana`). Solo cuenta si ese envío de verdad salió.
 */
export async function pidieronSoloPorLaApp(): Promise<Set<string>> {
  try {
    const [fila] = await sql<{ value: { telefonos?: unknown } | null }[]>`
      select value from settings where key = 'avisos_solo_app'
    `;
    const lista = Array.isArray(fila?.value?.telefonos) ? fila.value.telefonos : [];
    return new Set(lista.map((t) => tel9(String(t))).filter((t): t is string => Boolean(t)));
  } catch (error) {
    console.error("⚠️ No se pudo leer avisos_solo_app:", error instanceof Error ? error.message : error);
    return new Set();
  }
}

/** ¿Este teléfono está en `soloPorLaApp`? */
export function esSoloApp(solo: Set<string>, telefono: string | null | undefined): boolean {
  const t = telefono ? tel9(telefono) : null;
  return Boolean(t && solo.has(t));
}

// ── Envío ────────────────────────────────────────────────────────────────────

export interface AvisoPush {
  titulo: string;
  cuerpo: string;
  /** A dónde lleva el toque, dentro del panel: `#/ticket/12`. */
  ruta?: string;
  /** Avisos con la misma etiqueta se reemplazan en vez de apilarse. */
  etiqueta?: string;
  /**
   * `"hermana"`: el aviso es de la OTRA marca (llegó por `/hub/push-de-hermana`).
   * Al tocarlo, la app se pasa a esa marca antes de abrir el chat.
   */
  marca?: "hermana";
}

/** Quién firma los avisos ante Apple/Google: la dirección pública del panel de este negocio. */
function asuntoVapid(): string {
  const url = String(config.hub.publicUrl ?? "");
  return /^https:\/\//.test(url) ? url : "https://autoventa.app";
}

/** Para pruebas: en vez de salir a internet, el aviso se entrega a esta función. */
let transporte: ((sub: { endpoint: string }, cuerpo: string) => Promise<unknown>) | null = null;
export function _usarTransportePush(fn: typeof transporte): void {
  transporte = fn;
}

/**
 * Manda el aviso a todos los teléfonos de esos asesores. Nunca lanza: un aviso
 * de la app que falla no puede tumbar el flujo que lo disparó. Devuelve a
 * cuántos teléfonos salió.
 */
export async function enviarPushAAsesores(telefonos: string[], aviso: AvisoPush): Promise<number> {
  const llaves = [...new Set(telefonos.map((t) => tel9(t)).filter((t): t is string => Boolean(t)))];
  if (!llaves.length) return 0;
  try {
    const subs = await sql<FilaDeSuscripcion[]>`
      select id, endpoint, p256dh, auth from push_subscriptions
      where advisor_phone is not null and failed_count < 5
        and right(regexp_replace(advisor_phone, '\\D', '', 'g'), 9) = any(${llaves})
    `;
    return await entregarPush(subs, aviso);
  } catch (error) {
    console.error("⚠️ No se pudo mandar el aviso por la app:", error instanceof Error ? error.message : error);
    return 0;
  }
}

/**
 * Manda el aviso a todos los teléfonos donde ESOS USUARIOS del panel activaron
 * las notificaciones, sean o no asesores de la lista de avisos. Es el camino de
 * los avisos a soporte (24-nov-2026: «el bot no respondió», «saldo bajo»): van
 * a la persona, no a un nivel de asesor, y no dependen de la ventana de 24 h
 * de WhatsApp. Nunca lanza.
 */
export async function enviarPushAUsuarios(
  userIds: readonly string[],
  aviso: AvisoPush,
  opciones: { sinHermana?: boolean } = {},
): Promise<number> {
  const ids = [...new Set(userIds.map((u) => u.trim()).filter(Boolean))];
  if (!ids.length) return 0;
  try {
    const subs = await sql<FilaDeSuscripcion[]>`
      select id, endpoint, p256dh, auth from push_subscriptions
      where failed_count < 5 and user_id = any(${ids})
    `;
    const aqui = await entregarPush(subs, aviso);
    // Nadie de esos usuarios tiene la app en ESTE panel: puede tenerla en el de
    // la otra marca (una sola app para las dos).
    if (aqui > 0 || opciones.sinHermana) return aqui;
    return (await enviarPushALaHermana({ usuarios: ids }, aviso)).enviados;
  } catch (error) {
    console.error("⚠️ No se pudo mandar el aviso por la app:", error instanceof Error ? error.message : error);
    return 0;
  }
}

// ── La otra marca (5-dic-2026) ───────────────────────────────────────────────

/**
 * UNA SOLA APP PARA LAS DOS MARCAS. Competimotor y Mundillantas son dos
 * servicios, y el teléfono se suscribe a UNO (el panel por el que se instaló la
 * app). Sin esto, los avisos de la otra marca nunca sonaban en esa app.
 *
 * Este servicio le pasa el aviso al otro (`MARCA_HERMANA_URL` + la clave de
 * allá, las mismas del puente del panel), que lo entrega a SUS teléfonos con el
 * nombre de esta marca delante y la marca `hermana`, para que el toque abra el
 * chat en la marca correcta. Sin puente (Depot) no hace nada. Nunca lanza.
 *
 * Devuelve a cuántos teléfonos salió y los `tel9` de los asesores a los que les
 * llegó (para quien pidió todo por la app).
 */
export async function enviarPushALaHermana(
  destino: { telefonos?: string[]; usuarios?: string[] },
  aviso: AvisoPush,
): Promise<{ enviados: number; telefonos: string[] }> {
  const nada = { enviados: 0, telefonos: [] as string[] };
  const telefonos = [...new Set((destino.telefonos ?? []).map((t) => tel9(t)).filter((t): t is string => Boolean(t)))];
  const usuarios = [...new Set((destino.usuarios ?? []).map((u) => u.trim()).filter(Boolean))];
  if (!telefonos.length && !usuarios.length) return nada;
  const puente = configDelPuente();
  if (!puente) return nada;
  const cuerpo = JSON.stringify({
    telefonos,
    usuarios,
    aviso: { ...aviso, titulo: `${negocio.nombre} · ${aviso.titulo}`.slice(0, 120), marca: undefined },
  });
  try {
    const respuesta = await (pedirALaHermana ?? pedirPorRed)(`${puente.url}/api/hub/push-de-hermana`, puente.clave, cuerpo);
    const enviados = Number(respuesta?.enviados ?? 0) || 0;
    const llegaron = Array.isArray(respuesta?.telefonos) ? respuesta.telefonos.map(String) : [];
    return { enviados, telefonos: llegaron };
  } catch (error) {
    console.error("⚠️ No se pudo pasar el aviso a la app de la otra marca:", error instanceof Error ? error.message : error);
    return nada;
  }
}

type RespuestaDeHermana = { enviados?: unknown; telefonos?: unknown } | null;

async function pedirPorRed(url: string, clave: string, cuerpo: string): Promise<RespuestaDeHermana> {
  const r = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-admin-key": clave },
    body: cuerpo,
    signal: AbortSignal.timeout(5_000),
  });
  if (!r.ok) throw new Error(`la otra marca respondió ${r.status}`);
  return (await r.json()) as RespuestaDeHermana;
}

/** Para pruebas: en vez de salir a internet, el pedido se entrega a esta función. */
let pedirALaHermana: typeof pedirPorRed | null = null;
export function _usarPedidoALaHermana(fn: typeof pedirPorRed | null): void {
  pedirALaHermana = fn;
}

/**
 * EL OTRO LADO: entrega en ESTE panel un aviso que viene de la marca hermana.
 * No lo vuelve a pasar (sería un ping-pong) y lo marca `hermana`.
 */
export async function recibirPushDeHermana(entrada: unknown): Promise<{ enviados: number; telefonos: string[] }> {
  const e = entrada as { telefonos?: unknown; usuarios?: unknown; aviso?: Partial<AvisoPush> } | null;
  const titulo = String(e?.aviso?.titulo ?? "").trim().slice(0, 120);
  if (!titulo) return { enviados: 0, telefonos: [] };
  const aviso: AvisoPush = {
    titulo,
    cuerpo: String(e?.aviso?.cuerpo ?? "").slice(0, 300),
    ruta: typeof e?.aviso?.ruta === "string" && /^#\/[\w\-/]{0,80}$/.test(e.aviso.ruta) ? e.aviso.ruta : "#/avisos",
    etiqueta: typeof e?.aviso?.etiqueta === "string" ? `hermana-${e.aviso.etiqueta}`.slice(0, 200) : undefined,
    marca: "hermana",
  };
  const telefonos = (Array.isArray(e?.telefonos) ? e.telefonos : []).slice(0, 50)
    .map((t) => tel9(String(t))).filter((t): t is string => Boolean(t));
  const usuarios = (Array.isArray(e?.usuarios) ? e.usuarios : []).slice(0, 50).map((u) => String(u));
  let enviados = 0;
  const llegaron: string[] = [];
  // Uno por uno: quien llama necesita saber A QUIÉN le llegó.
  for (const t of new Set(telefonos)) {
    const n = await enviarPushAAsesores([t], aviso);
    if (n > 0) { enviados += n; llegaron.push(t); }
  }
  if (usuarios.length) enviados += await enviarPushAUsuarios(usuarios, aviso, { sinHermana: true });
  return { enviados, telefonos: llegaron };
}

interface FilaDeSuscripcion { id: number; endpoint: string; p256dh: string; auth: string }

/** El envío en sí, igual para asesores y para usuarios. Devuelve a cuántos teléfonos salió. */
async function entregarPush(subs: FilaDeSuscripcion[], aviso: AvisoPush): Promise<number> {
  if (!subs.length) return 0;
  const { publicKey, privateKey } = await clavesPush();
  const cuerpo = JSON.stringify(aviso);
  let enviados = 0;
  await Promise.all(subs.map(async (s) => {
    try {
      if (transporte) await transporte({ endpoint: s.endpoint }, cuerpo);
      else {
        await webpush.sendNotification(
          { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
          cuerpo,
          { vapidDetails: { subject: asuntoVapid(), publicKey, privateKey }, TTL: 6 * 60 * 60, urgency: "high" },
        );
      }
      enviados += 1;
      await sql`update push_subscriptions set last_ok_at = now(), failed_count = 0 where id = ${s.id}`;
    } catch (error) {
      const status = (error as { statusCode?: number }).statusCode;
      // 404/410: el teléfono desinstaló la app o revocó el permiso. Se borra:
      // ese asesor vuelve a recibir por WhatsApp sin que nadie haga nada.
      if (status === 404 || status === 410) await sql`delete from push_subscriptions where id = ${s.id}`;
      else await sql`update push_subscriptions set failed_count = failed_count + 1 where id = ${s.id}`;
    }
  }));
  return enviados;
}

// ── Historial ────────────────────────────────────────────────────────────────

export interface AvisoDelHistorial {
  id: number;
  evento: string;
  mensaje: string;
  canal: "whatsapp" | "app";
  estado: string;
  conversationId: number | null;
  cliente: string | null;
  /** El número del cliente, para mostrarlo junto al nombre en el panel. */
  telefono: string | null;
  cuando: string;
  /** ¿Este aviso le salió al asesor que está mirando? (sin asesor: `false`). */
  mio: boolean;
  /** Solo en los avisos a soporte: el título ya viene escrito. */
  titulo?: string;
  /** Quién entró al chat de un «necesita asesor» (R-15). */
  atendidoPor?: string | null;
  /** Se guardó sin sonar: ni WhatsApp ni notificación (R-19). */
  sinSonar?: boolean;
}

/**
 * TODOS los avisos de los últimos días, lo más nuevo primero, uno por aviso
 * aunque haya salido a varios asesores (5-dic-2026).
 *
 * Antes, con `telefono` solo salían los de ESE asesor: lo que no le tocaba por
 * su nivel no existía en la app, aunque el bot lo hubiera avisado a otro
 * (Manuel: «me meto a ver las notificaciones y a veces no me sale»). Ahora se
 * ven todos y `mio` dice cuáles le salieron a él; de un aviso que salió a
 * varios se muestra SU fila (por dónde le llegó a él).
 *
 * `conSoporte`: suma los avisos a soporte («el bot no respondió», «saldo
 * bajo»), que viven en otra tabla. Llevan id NEGATIVO para no chocar con los
 * demás ni encender el punto de la campana.
 */
export async function historialDeAvisos(
  telefono: string | null,
  dias = 14,
  limite = 200,
  conSoporte = false,
): Promise<AvisoDelHistorial[]> {
  const llave = telefono ? tel9(telefono) : null;
  const filas = await sql<{
    id: number; event_type: string; message: string; channel: string; status: string;
    conversation_id: number | null; cliente: string | null; telefono: string | null; created_at: Date; mio: boolean;
    atendido_por: string | null; error: string | null;
  }[]>`
    select distinct on (n.dedupe_key) n.id, n.event_type, n.message, n.channel, n.status,
      n.atendido_por, n.error,
      n.conversation_id, coalesce(c.name, c.phone) as cliente, c.phone as telefono, n.created_at,
      (${llave}::text is not null and right(regexp_replace(n.recipient_phone, '\\D', '', 'g'), 9) = ${llave}) as mio
    from advisor_notifications n
    left join conversations c on c.id = n.conversation_id
    where n.created_at > now() - make_interval(days => ${dias})
    order by n.dedupe_key, mio desc, n.created_at desc
  `;
  const avisos: AvisoDelHistorial[] = filas.map((f) => ({
    id: Number(f.id),
    evento: f.event_type,
    mensaje: f.message,
    canal: f.channel === "app" ? "app" : "whatsapp",
    estado: f.status,
    conversationId: f.conversation_id == null ? null : Number(f.conversation_id),
    cliente: f.cliente,
    telefono: f.telefono,
    cuando: f.created_at.toISOString(),
    mio: f.mio === true,
    atendidoPor: f.atendido_por,
    sinSonar: Boolean(f.error?.startsWith(MARCA_SIN_SONAR)),
  }));
  if (conSoporte) {
    const deSoporte = await sql<{
      id: number; clase: string; titulo: string; cuerpo: string; conversation_id: number | null;
      push_enviados: number; whatsapp: string; cliente: string | null; telefono: string | null; created_at: Date;
    }[]>`
      select s.id, s.clase, s.titulo, s.cuerpo, s.conversation_id, s.push_enviados, s.whatsapp,
        coalesce(c.name, c.phone) as cliente, c.phone as telefono, s.created_at
      from avisos_a_soporte s
      left join conversations c on c.id = s.conversation_id
      where s.created_at > now() - make_interval(days => ${dias})
    `.catch(() => []);
    for (const f of deSoporte) {
      avisos.push({
        id: -Number(f.id),
        evento: `soporte_${f.clase}`,
        titulo: f.titulo,
        mensaje: `${f.titulo}\n${f.cuerpo}`,
        canal: f.push_enviados > 0 ? "app" : "whatsapp",
        estado: f.push_enviados > 0 || f.whatsapp === "texto" || f.whatsapp === "plantilla" ? "sent" : "failed",
        conversationId: f.conversation_id == null ? null : Number(f.conversation_id),
        cliente: f.cliente,
        telefono: f.telefono,
        cuando: f.created_at.toISOString(),
        mio: true,
      });
    }
  }
  return avisos.sort((a, b) => b.cuando.localeCompare(a.cuando)).slice(0, limite);
}
