/**
 * «Aros» en el «+» del chat (22-dic-2026): el asesor manda opciones o una
 * cotización de aros, y queda guardado como si la hubiera mandado el bot: si se
 * vuelve a prender, sabe qué aros vio el cliente.
 * El router de verdad contra Postgres de verdad y un Meta de mentira.
 */
import express from "express";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

for (const v of ["OPENAI_API_KEY", "WHATSAPP_TOKEN", "WHATSAPP_APP_SECRET", "WHATSAPP_VERIFY_TOKEN", "WHATSAPP_PHONE_ID"]) process.env[v] ||= "test";
const ADMIN_KEY = "clave-de-prueba-aros";
process.env.ADMIN_KEY = ADMIN_KEY;
process.env.NODE_ENV = "test";
process.env.NEGOCIO = "mundillantas";

const BASE = `autoventa_aroschat_${process.pid}`;
const ADMIN_URL = `postgresql://${process.env.USER}@localhost/postgres`;
process.env.DATABASE_URL = `postgresql://${process.env.USER}@localhost/${BASE}`;

let enviados = 0;
const meta = express();
meta.use((req, res) => { req.resume(); res.json(/\/media/.test(req.path) ? { id: "media.1" } : { messages: [{ id: `wamid.aros.${++enviados}` }] }); });
const escuchar = (a: express.Express) => new Promise<Server>((listo) => { const s = a.listen(0, () => listo(s)); });
const urlDe = (s: Server) => `http://127.0.0.1:${(s.address() as AddressInfo).port}`;
const servidorMeta = await escuchar(meta);
process.env.GRAPH_BASE_URL = urlDe(servidorMeta);

const admin = postgres(ADMIN_URL, { prepare: false, max: 1, onnotice: () => {} });
await admin.unsafe(`drop database if exists ${BASE}`);
await admin.unsafe(`create database ${BASE}`);
await admin.end();

const { sql } = await import("../src/db/client.js");
const { ensureSchema } = await import("../src/db/schema.js");
const { createAdminRouter } = await import("../src/server/admin.js");
const { leerEstadoDeAros } = await import("../src/agent/aros/estado.js");
const { todosLosArosDeVenta } = await import("../src/domain/arosDeVenta.js");
const { refrescarArosDeVenta } = await import("../src/services/arosDeVenta.js");
await ensureSchema();
await refrescarArosDeVenta();

let server: Server;
let conv = 0;
const conPrecio = todosLosArosDeVenta().filter((a) => a.precioConServicio !== null && a.precioSinServicio !== null && a.precioConServicio !== a.precioSinServicio);
const [uno, dos] = conPrecio;
const mandar = (cuerpo: unknown) => fetch(`${urlDe(server)}/api/conversations/${conv}/send-aros`, {
  method: "POST", headers: { "content-type": "application/json", "x-admin-key": ADMIN_KEY }, body: JSON.stringify(cuerpo),
});

beforeAll(async () => {
  const [c] = await sql<{ id: number }[]>`
    insert into conversations (phone, name, status, stage, current_cycle, last_customer_message_at)
    values ('593990003700', 'Cliente Aros', 'open', 'nuevo', 1, now()) returning id`;
  conv = Number(c.id);
  await sql`insert into messages (conversation_id, cycle, direction, role, content, wa_message_id, type, author_kind)
    values (${conv}, 1, 'inbound', 'user', 'busco aros', 'wamid.in.1', 'text', 'customer')`;
  const app = express();
  app.use(express.json());
  app.use("/api", createAdminRouter());
  server = await escuchar(app);
}, 60_000);

afterAll(async () => {
  for (const s of [server, servidorMeta]) await new Promise<void>((listo) => s.close(() => listo()));
  await sql.end();
  const cierre = postgres(ADMIN_URL, { prepare: false, max: 1 });
  await cierre.unsafe(`drop database if exists ${BASE}`);
  await cierre.end();
});

describe("aros desde el chat", () => {
  it("las opciones salen y el bot sabe cuáles son «la 1» y «la 2»", async () => {
    const r = await mandar({ tipo: "opciones", ids: [uno.id, dos.id], vehiculo: "Aveo 2015" });
    expect(r.status, await r.clone().text()).toBe(200);
    expect(await leerEstadoDeAros(conv)).toMatchObject({ mostrados: [uno.id, dos.id], vehiculo: "Aveo 2015" });
  });

  it("la cotización guarda el precio del servicio elegido y no borra las opciones", async () => {
    const r = await mandar({ tipo: "cotizacion", ids: [dos.id], servicio: "solo_aros" });
    expect(r.status, await r.clone().text()).toBe(200);
    const { total, numero } = await r.json() as { total: number; numero: string };
    expect(total).toBe(dos.precioSinServicio);
    const [q] = await sql<{ total: string; items: { producto: string }[] }[]>`select total, items from quotes where quote_number=${numero}`;
    expect(Number(q.total)).toBe(dos.precioSinServicio);
    expect(q.items[0].producto).toBe("aro");
    expect(await leerEstadoDeAros(conv)).toMatchObject({ mostrados: [uno.id, dos.id], cotizado: dos.id, numero });
  });

  it("no manda nada con un aro que no existe, sin precio, o dos aros para cotizar", async () => {
    const antes = enviados;
    const sinPrecio = todosLosArosDeVenta().find((a) => a.precioConServicio === null && a.precioSinServicio === null)!;
    for (const c of [{ tipo: "opciones", ids: ["no-existe"] }, { tipo: "cotizacion", ids: [sinPrecio.id] }, { tipo: "cotizacion", ids: [uno.id, dos.id] }, {}]) {
      expect((await mandar(c)).status).toBe(400);
    }
    expect(enviados).toBe(antes);
  });

  it("un mensaje de llantas del asesor después saca la conversación de los aros", async () => {
    await sql`insert into messages (conversation_id, cycle, direction, role, content, type, author_kind, metadata, created_at)
      values (${conv}, 1, 'outbound', 'assistant', 'Opciones enviadas', 'image', 'owner', ${sql.json({ piece: "options" })}, now() + interval '1 second')`;
    expect(await leerEstadoDeAros(conv)).toBeNull();
  });
});
