/**
 * El enlace «Conectar WhatsApp», contra Postgres y un Meta de mentira.
 *
 * Lo que no puede fallar: que un tercero use el enlace, que se conecte otro
 * número, que un fallo a medias deje al negocio sin WhatsApp, que el bot le
 * escriba a alguien recién conectado, y que un secreto llegue al navegador.
 */
import http from "node:http";
import type { AddressInfo } from "node:net";
import postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

const DB = `autoventa_alta_${process.pid}`;
const admin = postgres("postgresql://manue@localhost/postgres", { prepare: false, max: 1 });
const APP = "111222333", SECRETO = "secreto-de-nuestra-app", WABA = "900000000000001", PHONE = "800000000000001";
const NUMERO = "593991234567";
const ANTES = { token: "token-viejo", phoneId: "777", verifyToken: "verifica-esto", appSecret: "secreto-viejo", sellerPhone: "593980000000" };

/** Cómo se porta Meta en cada prueba. */
let meta: {
  code: "ok" | "vencido"; numero: string; enCelular: boolean; vence: number; app: string;
  suscribir: "ok" | "falla" | "ignora"; demora: number;
};
let pedidos: { metodo: string; url: string; cuerpo: string }[] = [];
let override = "";
let retoDelWebhook: number | null = null;

let graph: http.Server, servicio: http.Server, base = "";
let sql: typeof import("../src/db/client.js").sql;
let alta: typeof import("../src/services/altaWhatsapp.js");
let canal: typeof import("../src/services/channel.js");
let power: typeof import("../src/services/botPower.js");
let auth: typeof import("../src/server/auth.js");

const json = (res: http.ServerResponse, status: number, cuerpo: unknown) => {
  res.writeHead(status, { "Content-Type": "application/json" });
  res.end(JSON.stringify(cuerpo));
};

async function falsoMeta(req: http.IncomingMessage, res: http.ServerResponse) {
  let cuerpo = "";
  for await (const parte of req) cuerpo += parte;
  const url = new URL(req.url!, "http://meta");
  pedidos.push({ metodo: req.method!, url: req.url!, cuerpo });
  if (url.pathname === "/oauth/access_token") {
    await new Promise((r) => setTimeout(r, meta.demora));
    if (meta.code === "vencido" || url.searchParams.get("client_secret") !== SECRETO) {
      return json(res, 400, { error: { message: "This authorization code has expired", code: 100, error_subcode: 36007 } });
    }
    return json(res, 200, { access_token: "token-del-cliente" });
  }
  if (url.pathname === "/debug_token") {
    return json(res, 200, { data: {
      app_id: meta.app, is_valid: true, expires_at: meta.vence,
      granular_scopes: [{ scope: "whatsapp_business_management", target_ids: [WABA] }],
    } });
  }
  if (url.pathname === `/${WABA}/phone_numbers`) {
    return json(res, 200, { data: [{
      id: PHONE, display_phone_number: meta.numero, verified_name: "Llantera Prueba",
      is_on_biz_app: meta.enCelular, platform_type: "CLOUD_API",
    }] });
  }
  if (url.pathname === `/${WABA}/subscribed_apps`) {
    if (req.method === "GET") return json(res, 200, { data: [{ whatsapp_business_api_data: { id: APP }, override_callback_uri: override || undefined }] });
    if (cuerpo) {
      if (meta.suscribir === "falla") return json(res, 400, { error: { message: "Callback verification failed", code: 2200 } });
      const p = JSON.parse(cuerpo) as { override_callback_uri: string; verify_token: string };
      // Meta de verdad llama al webhook ANTES de aceptar.
      const reto = await fetch(`${p.override_callback_uri}?hub.mode=subscribe&hub.verify_token=${p.verify_token}&hub.challenge=4321`);
      retoDelWebhook = (await reto.text()) === "4321" ? reto.status : -1;
      if (retoDelWebhook !== 200) return json(res, 400, { error: { message: "Callback verification failed", code: 2200 } });
      if (meta.suscribir === "ok") override = p.override_callback_uri;
    }
    return json(res, 200, { success: true });
  }
  json(res, 404, { error: { message: `sin doble para ${url.pathname}`, code: 1 } });
}

const mandar = async (ruta: string, cuerpo: unknown, headers: Record<string, string> = {}) => {
  const r = await fetch(`${base}${ruta}`, { method: "POST", headers: { "Content-Type": "application/json", ...headers }, body: JSON.stringify(cuerpo) });
  return { status: r.status, texto: await r.clone().text(), json: (await r.json()) as Record<string, any> };
};
const nuevaClave = async (numero = "0991234567") => (await alta.crearEnlace(numero, "prueba")).clave;
const CODE = "codigo-de-meta-123";

describe.sequential("Enlace para conectar WhatsApp", () => {
  beforeAll(async () => {
    await admin.unsafe(`drop database if exists ${DB}`);
    await admin.unsafe(`create database ${DB}`);
    graph = http.createServer((q, s) => void falsoMeta(q, s));
    await new Promise<void>((r) => graph.listen(0, "127.0.0.1", r));
    Object.assign(process.env, {
      DATABASE_URL: `postgresql://manue@localhost/${DB}`, OPENAI_API_KEY: "test",
      WHATSAPP_TOKEN: "", WHATSAPP_APP_SECRET: "", WHATSAPP_VERIFY_TOKEN: "", WHATSAPP_PHONE_ID: "", SELLER_PHONE: "",
      GRAPH_BASE_URL: `http://127.0.0.1:${(graph.address() as AddressInfo).port}`,
      META_ALTA_APP_ID: APP, META_ALTA_CONFIG_ID: "444", META_ALTA_APP_SECRET: SECRETO,
      ADMIN_KEY: "clave-de-prueba", BOT_POWER_CACHE_MS: "0",
    });
    delete process.env.RAILWAY_PUBLIC_DOMAIN;
    sql = (await import("../src/db/client.js")).sql;
    await (await import("../src/db/schema.js")).ensureSchema();
    alta = await import("../src/services/altaWhatsapp.js");
    canal = await import("../src/services/channel.js");
    power = await import("../src/services/botPower.js");
    auth = await import("../src/server/auth.js");
    const { createServer } = await import("../src/server/webhook.js");
    servicio = createServer().listen(0, "127.0.0.1");
    await new Promise<void>((r) => servicio.once("listening", () => r()));
    base = `http://127.0.0.1:${(servicio.address() as AddressInfo).port}`;
  }, 60_000);

  afterAll(async () => {
    servicio?.close(); graph?.close();
    await sql?.end();
    await admin.unsafe(`drop database if exists ${DB}`);
    await admin.end();
  });

  beforeEach(async () => {
    meta = { code: "ok", numero: "+593 99 123 4567", enCelular: true, vence: 0, app: APP, suscribir: "ok", demora: 0 };
    pedidos = []; override = ""; retoDelWebhook = null;
    await sql`delete from settings where key in ('alta_whatsapp', 'channel_config', 'bot_power')`;
    await canal.restaurarCanal(ANTES);
    await power.setBotPower({ activo: true, motivo: "trabajando" });
  });

  it("conecta el número, apunta los mensajes a este servicio y deja el bot apagado", async () => {
    const clave = await nuevaClave();
    const r = await mandar("/conectar-whatsapp/conectar", { clave, code: CODE, wabaId: WABA });
    expect(r.json).toEqual({ ok: true, numero: NUMERO, nombre: "Llantera Prueba" });

    expect(await canal.getChannelConfig()).toEqual({
      token: "token-del-cliente", phoneId: PHONE, appSecret: SECRETO, wabaId: WABA,
      verifyToken: ANTES.verifyToken, sellerPhone: ANTES.sellerPhone,
    });
    expect((await power.getBotPower()).activo).toBe(false);
    expect(retoDelWebhook).toBe(200);
    expect(override).toBe(`${base}/webhook`);
    // En coexistencia, /register saca el número de la app del celular.
    expect(pedidos.some((p) => p.url.includes("/register"))).toBe(false);
    expect((await alta.estadoDelEnlace()).enlace).toMatchObject({ estado: "conectado", tokenVenceAt: null });
    const [evento] = await sql`select * from audit_events where action = 'conectar_whatsapp'`;
    expect(JSON.stringify(evento)).not.toMatch(/token-del-cliente|secreto/);
  });

  it("funciona aunque Meta no avise la cuenta: la saca del permiso", async () => {
    const r = await mandar("/conectar-whatsapp/conectar", { clave: await nuevaClave(), code: CODE });
    expect(r.status).toBe(200);
    expect((await canal.getChannelConfig()).wabaId).toBe(WABA);
  });

  it("un servicio nuevo, sin nada configurado, también se conecta", async () => {
    await canal.restaurarCanal({});
    const r = await mandar("/conectar-whatsapp/conectar", { clave: await nuevaClave(), code: CODE });
    expect(r.status).toBe(200);
    expect((await canal.getChannelConfig()).verifyToken).toMatch(/^autoventa-[0-9a-f]{18}$/);
  });

  it("un permiso que vence queda anotado para que soporte lo vea", async () => {
    meta.vence = Math.floor(Date.now() / 1000) + 60 * 86400;
    await mandar("/conectar-whatsapp/conectar", { clave: await nuevaClave(), code: CODE });
    expect((await alta.estadoDelEnlace()).enlace?.tokenVenceAt).toMatch(/^20/);
  });

  const nadaCambio = async () => {
    expect(await canal.leerCanalGuardado()).toMatchObject(ANTES);
    expect((await canal.getChannelConfig()).token).toBe("token-viejo");
    expect(await power.getBotPower()).toMatchObject({ activo: true, motivo: "trabajando" });
  };

  it.each([
    ["el code venció", () => { meta.code = "vencido"; }, 502],
    ["se conectó otro número", () => { meta.numero = "+593 98 000 0000"; }, 409],
    ["faltó aceptar en el celular", () => { meta.enCelular = false; }, 409],
    ["el permiso es de otra app", () => { meta.app = "999"; }, 502],
    ["Meta no acepta el webhook", () => { meta.suscribir = "falla"; }, 502],
    ["Meta dice que sí pero no guarda el destino", () => { meta.suscribir = "ignora"; }, 502],
  ])("si %s, no cambia nada y se puede reintentar con el mismo enlace", async (_caso, preparar, status) => {
    const clave = await nuevaClave();
    preparar();
    const r = await mandar("/conectar-whatsapp/conectar", { clave, code: CODE, wabaId: WABA });
    expect(r.status).toBe(status);
    expect(r.texto).not.toMatch(/secreto|token|código \d/i);
    await nadaCambio();
    expect((await alta.estadoDelEnlace()).enlace).toMatchObject({ estado: "pendiente", ultimoError: expect.any(String) });

    meta = { code: "ok", numero: "+593 99 123 4567", enCelular: true, vence: 0, app: APP, suscribir: "ok", demora: 0 };
    expect((await mandar("/conectar-whatsapp/conectar", { clave, code: CODE, wabaId: WABA })).status).toBe(200);
  });

  it("un solo uso: ni dos veces seguidas ni dos a la vez", async () => {
    const clave = await nuevaClave();
    meta.demora = 150;
    const dos = await Promise.all([1, 2].map(() => mandar("/conectar-whatsapp/conectar", { clave, code: CODE })));
    expect(dos.map((r) => r.status).sort()).toEqual([200, 409]);
    expect((await mandar("/conectar-whatsapp/conectar", { clave, code: CODE })).status).toBe(409);
    expect(pedidos.filter((p) => p.url.startsWith("/oauth")).length).toBe(1);
  });

  it("clave inventada, vencida o reemplazada: no llega ni a preguntarle a Meta", async () => {
    const vieja = await nuevaClave();
    const nueva = await nuevaClave();
    for (const clave of [vieja, "x".repeat(32)]) {
      expect((await mandar("/conectar-whatsapp/conectar", { clave, code: CODE })).status).toBe(404);
      expect((await mandar("/conectar-whatsapp/abrir", { clave })).status).toBe(404);
    }
    await sql`update settings set value = value::jsonb || '{"venceAt":"2020-01-01T00:00:00Z"}'::jsonb where key = 'alta_whatsapp'`;
    expect((await mandar("/conectar-whatsapp/conectar", { clave: nueva, code: CODE })).status).toBe(410);
    expect(pedidos).toEqual([]);
    await nadaCambio();
  });

  it("un intento que murió a medias no traba el enlace para siempre", async () => {
    const clave = await nuevaClave();
    await sql`update settings set value = value::jsonb || '{"estado":"conectando"}'::jsonb, updated_at = now() - interval '6 minutes' where key = 'alta_whatsapp'`;
    expect((await mandar("/conectar-whatsapp/conectar", { clave, code: CODE })).status).toBe(200);
  });

  it("la página recibe solo lo público y se sirve sin caché", async () => {
    const r = await mandar("/conectar-whatsapp/abrir", { clave: await nuevaClave() });
    expect(Object.keys(r.json).sort()).toEqual(["appId", "configId", "estado", "negocio", "nombre", "numero", "ok"]);
    const pagina = await fetch(`${base}/conectar-whatsapp`);
    expect(pagina.status).toBe(200);
    expect(pagina.headers.get("cache-control")).toBe("no-store");
    expect(await pagina.text()).toContain("Conecta el WhatsApp de tu negocio");
  });

  it("solo soporte crea enlaces, y la clave no queda guardada", async () => {
    expect((await mandar("/api/channel/enlace", { numero: NUMERO })).status).toBe(401);
    const { USUARIOS_DE_SOPORTE } = await import("../src/services/avisosASoporte.js");
    const otro = auth.listarUsuarios().find((u) => !USUARIOS_DE_SOPORTE.includes(u.id))!;
    const sesion = (id: string) => ({ Authorization: `Bearer ${auth.crearToken(id)}` });
    expect((await mandar("/api/channel/enlace", { numero: NUMERO }, sesion(otro.id))).status).toBe(403);
    const r = await mandar("/api/channel/enlace", { numero: "099 123 4567" }, sesion(USUARIOS_DE_SOPORTE[0]));
    expect(r.json).toMatchObject({ ok: true, numero: NUMERO });
    const clave = String(r.json.url).split("#")[1];
    const [fila] = await sql`select value::text as v from settings where key = 'alta_whatsapp'`;
    expect(fila.v).not.toContain(clave);
    expect((await mandar("/conectar-whatsapp/abrir", { clave })).status).toBe(200);
    const estado = await fetch(`${base}/api/channel/enlace`, { headers: sesion(USUARIOS_DE_SOPORTE[0]) });
    expect(await estado.text()).not.toContain("claveHash");
    expect((await mandar("/api/channel/enlace", { numero: "123" }, sesion(USUARIOS_DE_SOPORTE[0]))).status).toBe(400);
  });

  it("pegar otro número a mano olvida la cuenta anterior", async () => {
    await mandar("/conectar-whatsapp/conectar", { clave: await nuevaClave(), code: CODE });
    await canal.saveChannelConfig({ phoneId: "555" });
    expect((await canal.getChannelConfig()).wabaId).toBe("");
  });
});
