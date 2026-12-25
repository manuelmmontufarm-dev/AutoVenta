/**
 * EL ASESOR MANDA LA UBICACIÓN DE LA SUCURSAL DESDE EL CHAT (R-04, checklist v3
 * de Depot, 24-dic-2026).
 *
 * Se levanta el router de verdad contra Postgres de verdad y una Graph API de
 * mentira (un servidor local que guarda lo que le mandan): se comprueba el
 * cuerpo exacto que recibiría Meta y lo que queda guardado en el chat.
 */
import express from "express";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

// ── Graph de mentira: tiene que existir ANTES de cargar `config`. ──
const recibidos: { url: string; body: Record<string, unknown> | null }[] = [];
let estadoGraph = 200;
const graph: Server = createServer((req, res) => {
  const trozos: Buffer[] = [];
  req.on("data", (t: Buffer) => trozos.push(t));
  req.on("end", () => {
    const crudo = Buffer.concat(trozos).toString("utf8");
    let body: Record<string, unknown> | null = null;
    try { body = JSON.parse(crudo) as Record<string, unknown>; } catch { body = null; }
    recibidos.push({ url: req.url ?? "", body });
    res.setHeader("Content-Type", "application/json");
    if (estadoGraph !== 200) {
      res.statusCode = estadoGraph;
      return res.end(JSON.stringify({ error: { message: "(#131047) Re-engagement message", code: 131047 } }));
    }
    res.end(JSON.stringify({ messages: [{ id: `wamid.FALSO${recibidos.length}` }] }));
  });
});
await new Promise<void>((listo) => graph.listen(0, "127.0.0.1", () => listo()));

process.env.OPENAI_API_KEY ||= "test";
process.env.WHATSAPP_TOKEN = "token-de-prueba";
process.env.WHATSAPP_APP_SECRET ||= "test";
process.env.WHATSAPP_VERIFY_TOKEN ||= "test";
process.env.WHATSAPP_PHONE_ID = "111222333";
process.env.GRAPH_BASE_URL = `http://127.0.0.1:${(graph.address() as AddressInfo).port}`;
const ADMIN_KEY = "clave-de-prueba-ubicacion";
process.env.ADMIN_KEY = ADMIN_KEY;
process.env.NODE_ENV = "test";

const BASE = `autoventa_ubicacion_${process.pid}`;
const ADMIN_URL = `postgresql://${process.env.USER}@localhost/postgres`;
process.env.DATABASE_URL = `postgresql://${process.env.USER}@localhost/${BASE}`;

const admin = postgres(ADMIN_URL, { prepare: false, max: 1 });
await admin.unsafe(`drop database if exists ${BASE}`);
await admin.unsafe(`create database ${BASE}`);
await admin.end();

const { sql } = await import("../src/db/client.js");
const { ensureSchema } = await import("../src/db/schema.js");
const { createAdminRouter } = await import("../src/server/admin.js");
const { crearToken, listarUsuarios } = await import("../src/server/auth.js");
const { negocio } = await import("../src/negocio/index.js");
const { localPedido, pinDeLocal } = await import("../src/server/rutas/chatDelAsesor.js");

let server: Server;
let baseUrl: string;
let conversacion = 0;
const asesor = listarUsuarios()[0];
const sesion = { Authorization: `Bearer ${crearToken(asesor.id)}`, "Content-Type": "application/json" };

const pedir = (ruta: string, body: unknown, headers: Record<string, string> = sesion) =>
  fetch(`${baseUrl}/api${ruta}`, { method: "POST", headers, body: JSON.stringify(body) });

const ultimoSaliente = async () => {
  const [m] = await sql<{ type: string; content: string; author_kind: string; wa_message_id: string | null; metadata: Record<string, unknown> }[]>`
    select type, content, author_kind, wa_message_id, metadata from messages
    where conversation_id = ${conversacion} and direction = 'outbound' order by id desc limit 1
  `;
  return m;
};

beforeAll(async () => {
  await ensureSchema();
  const [c] = await sql<{ id: number }[]>`
    insert into conversations (phone, name, status, stage, current_cycle, tire_size, last_customer_message_at)
    values ('593990004410', 'Luis Prueba', 'open', 'nuevo', 1, '235/75R15', now()) returning id
  `;
  conversacion = Number(c.id);
  const servidor = express();
  servidor.use("/api", createAdminRouter());
  server = await new Promise<Server>((listo) => {
    const s = servidor.listen(0, () => listo(s));
  });
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}, 60_000);

beforeEach(async () => {
  recibidos.length = 0;
  estadoGraph = 200;
  await sql`update conversations set last_customer_message_at = now(), assigned_to = 'bot', status = 'open' where id = ${conversacion}`;
});

afterAll(async () => {
  await new Promise<void>((listo) => server.close(() => listo()));
  await new Promise<void>((listo) => graph.close(() => listo()));
  await sql.end();
  const cierre = postgres(ADMIN_URL, { prepare: false, max: 1 });
  await cierre.unsafe(`drop database if exists ${BASE}`);
  await cierre.end();
});

describe("R-04 · la ubicación de la sucursal como pin de WhatsApp", () => {
  const local = negocio.locales[0];

  it("manda a Meta un mensaje `location` con el nombre, la dirección y las coordenadas del local", async () => {
    const r = await pedir(`/hub/tickets/${conversacion}/ubicacion`, { local: local.slug });
    expect(r.status).toBe(200);
    expect(await r.json()).toMatchObject({ ok: true, local: local.nombre, direccion: local.direccion });

    expect(recibidos).toHaveLength(1);
    expect(recibidos[0].url).toBe("/111222333/messages");
    expect(recibidos[0].body).toEqual({
      messaging_product: "whatsapp",
      to: "593990004410",
      type: "location",
      location: { latitude: local.lat, longitude: local.lng, name: local.nombre, address: local.direccion },
    });
  });

  it("queda en el chat como ubicación, a nombre de quien la mandó, y la conversación pasa al asesor", async () => {
    await pedir(`/hub/tickets/${conversacion}/ubicacion`, { local: local.nombreCorto });
    const m = await ultimoSaliente();
    expect(m).toMatchObject({ type: "location", content: `📍 ${local.nombre}`, author_kind: "owner" });
    expect(m.wa_message_id).toMatch(/^wamid\.FALSO/);
    expect(m.metadata).toMatchObject({ autor: asesor.nombre, local: local.slug, direccion: local.direccion });
    const [c] = await sql<{ assigned_to: string }[]>`select assigned_to from conversations where id = ${conversacion}`;
    expect(c.assigned_to).toBe("human");

    // Y el panel la recibe como `ubicacion` con el autor: es lo que pinta «Asesor <nombre>».
    const lista = await fetch(`${baseUrl}/api/hub/tickets/${conversacion}/messages`, { headers: sesion });
    const { messages } = (await lista.json()) as { messages: { tipo: string; rol: string; metadata?: { autor?: string } }[] };
    const ultima = messages.at(-1);
    expect(ultima).toMatchObject({ tipo: "ubicacion", rol: "vendedor", metadata: { autor: asesor.nombre } });
  });

  it("un local que no existe no manda nada", async () => {
    const r = await pedir(`/hub/tickets/${conversacion}/ubicacion`, { local: "Guayaquil Norte" });
    expect(r.status).toBe(400);
    expect(recibidos).toHaveLength(0);
  });

  it("con la ventana de 24 h cerrada no sale y lo dice", async () => {
    await sql`update conversations set last_customer_message_at = now() - interval '30 hours' where id = ${conversacion}`;
    const r = await pedir(`/hub/tickets/${conversacion}/ubicacion`, { local: local.slug });
    expect(r.status).toBe(409);
    expect(((await r.json()) as { error: string }).error).toMatch(/ventana de 24 h/);
    expect(recibidos).toHaveLength(0);
  });

  it("si Meta la rechaza no queda en el chat como enviada", async () => {
    const [{ n: antes }] = await sql<{ n: number }[]>`select count(*)::int as n from messages where conversation_id = ${conversacion}`;
    estadoGraph = 400;
    const r = await pedir(`/hub/tickets/${conversacion}/ubicacion`, { local: local.slug });
    expect(r.status).toBe(502);
    expect(((await r.json()) as { error: string }).error).toMatch(/131047/);
    const [{ n: despues }] = await sql<{ n: number }[]>`select count(*)::int as n from messages where conversation_id = ${conversacion}`;
    expect(despues).toBe(antes);
  });

  it("sin credencial no entra", async () => {
    const r = await pedir(`/hub/tickets/${conversacion}/ubicacion`, { local: local.slug }, { "Content-Type": "application/json" });
    expect(r.status).toBe(401);
    expect(recibidos).toHaveLength(0);
  });

  it("`localPedido` no adivina entre dos locales y acepta slug, nombre o nombre corto", () => {
    const dos = [
      { ...local, slug: "uno", nombre: "Llantera Uno", nombreCorto: "Uno" },
      { ...local, slug: "dos", nombre: "Llantera Dos", nombreCorto: "Dós" },
    ];
    expect(localPedido("", dos)).toBeNull();
    expect(localPedido(undefined, [dos[0]])?.slug).toBe("uno");
    expect(localPedido("llantera dos", dos)?.slug).toBe("dos");
    expect(localPedido("DOS", dos)?.slug).toBe("dos");
    expect(pinDeLocal("593", dos[0]).location.name).toBe("Llantera Uno");
  });
});
