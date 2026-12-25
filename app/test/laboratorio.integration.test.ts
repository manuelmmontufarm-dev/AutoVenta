/**
 * El laboratorio de punta a punta contra Postgres: la clave propia no abre el
 * panel, los chats salen sin datos personales y el freno solo corta con daño.
 */
import type { Server } from "node:http";
import express from "express";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import postgres from "postgres";

process.env.OPENAI_API_KEY ||= "test";
process.env.WHATSAPP_TOKEN ||= "test";
process.env.WHATSAPP_APP_SECRET ||= "test";
process.env.WHATSAPP_VERIFY_TOKEN ||= "test";
process.env.WHATSAPP_PHONE_ID ||= "test";
process.env.NODE_ENV = "test";
process.env.NEGOCIO = "depot";
process.env.ADMIN_KEY = "clave-admin";
process.env.LABORATORIO_KEY = "clave-lab";
delete process.env.CONTIFICO_API_KEY;

// Las pruebas de verdad se abren y se cierran; el mecanismo se prueba con una propia, siempre abierta.
vi.mock("../src/laboratorio/pruebas.js", async (original) => {
  const real = await original<typeof import("../src/laboratorio/pruebas.js")>();
  const abierta = { ...real.PRUEBAS.find((p) => p.id === "2026-12-cierre-corto")!, estado: "corriendo" as const };
  return { ...real, pruebaCorriendo: () => abierta };
});

const BASE = `autoventa_laboratorio_${process.pid}`;
process.env.DATABASE_URL = `postgresql://manue@localhost/${BASE}`;
const admin = postgres("postgresql://manue@localhost/postgres", { prepare: false, max: 1 });
await admin.unsafe(`drop database if exists ${BASE}`);
await admin.unsafe(`create database ${BASE}`);
await admin.end();

const { sql } = await import("../src/db/client.js");
const { ensureSchema } = await import("../src/db/schema.js");
const { createAdminRouter } = await import("../src/server/admin.js");
const { varianteDelCierre, ponerFrenoDelCierreCorto } = await import("../src/domain/varianteAB.js");
const { recuperarFrenoDelLaboratorio } = await import("../src/services/laboratorio.js");

let server: Server, url: string;
const IMPAR = "593990000001";
const cierre = () => varianteDelCierre(IMPAR);
const pedir = async (ruta: string, clave: string | null, method = "GET") => {
  const r = await fetch(`${url}/api${ruta}`, { method, headers: clave ? { "x-laboratorio-key": clave } : {} });
  return { status: r.status, body: await r.json() as any };
};

/** `n` chats terminados en `digito`; cotizan los primeros `cotizan`, y de esos dan día los primeros `visitan`. */
async function sembrar(digito: number, n: number, cotizan: number, visitan: number) {
  await sql`
    with c as (
      insert into conversations (phone, name, visit_date)
      select '5939' || lpad(i::text, 7, '0') || ${String(digito)}::text, 'Rosario Quishpe', case when i <= ${visitan}::int then now() + interval '2 days' end from generate_series(1, ${n}::int) i returning id, phone),
    m as (
      insert into messages (conversation_id, role, direction, author_kind, content)
      select id, 'user', 'inbound', 'customer', t from c, unnest(array['Hola soy Rosario, 205/55R16', 'mi cel 0998765432']) t returning 1)
    insert into quotes (conversation_id, items, subtotal, tax, total)
    select id, '[]'::jsonb, 1, 0, 1 from c where substr(phone, 5, 7)::int <= ${cotizan}`;
}

beforeAll(async () => {
  await ensureSchema();
  await sembrar(1, 90, 50, 15);
  await sembrar(2, 90, 50, 17);
  const app = express();
  app.use("/api", createAdminRouter());
  await new Promise<void>((ok) => { server = app.listen(0, "127.0.0.1", ok); });
  const a = server.address();
  url = `http://127.0.0.1:${typeof a === "object" && a ? a.port : 0}`;
});
afterAll(async () => {
  await new Promise((ok) => server?.close(ok));
  await sql.end();
  const a = postgres("postgresql://manue@localhost/postgres", { prepare: false, max: 1 });
  await a.unsafe(`drop database if exists ${BASE}`);
  await a.end();
});

describe("laboratorio", () => {
  it("sin su clave no entra, y su clave no abre el panel", async () => {
    expect((await pedir("/laboratorio/resumen", null)).status).toBe(401);
    expect((await pedir("/laboratorio/chats", "clave-admin")).status).toBe(401);
    expect((await pedir("/hub/metrics", "clave-lab")).status).toBe(401);
    const panel = await fetch(`${url}/api/hub/metrics`, { headers: { "x-admin-key": "clave-lab" } });
    expect(panel.status).toBe(401);
  });

  it("vale como la manda el formulario de la nube, y el rechazo dice qué está mal", async () => {
    const con = async (headers: Record<string, string>) => {
      const x = await fetch(`${url}/api/laboratorio/resumen`, { headers });
      return { status: x.status, error: (await x.json() as any).error };
    };
    expect((await con({ authorization: "Bearer clave-lab" })).status).toBe(200);
    expect((await con({ "x-laboratorio-key": "Bearer clave-lab" })).status).toBe(200);
    expect(await con({})).toMatchObject({ status: 401, error: expect.stringContaining("No llegó") });
    expect(await con({ authorization: "Bearer" })).toMatchObject({ status: 401, error: expect.stringContaining("No llegó") });
    expect(await con({ "x-laboratorio-key": "otra" })).toMatchObject({ status: 401, error: expect.stringContaining("no coincide") });
  });

  it("sin LABORATORIO_KEY configurada queda cerrado", async () => {
    delete process.env.LABORATORIO_KEY;
    expect((await pedir("/laboratorio/resumen", "")).status).toBe(503);
    process.env.LABORATORIO_KEY = "clave-lab";
  });

  it("cuenta de los cotizados cuántos dan día, y no da veredicto antes de tiempo", async () => {
    const { status, body } = await pedir("/laboratorio/resumen", "clave-lab");
    expect(status).toBe(200);
    expect(body.prueba.nuevo).toMatchObject({ n: 50, exitos: 15, chats: 90, cotizaron: 50 });
    expect(body.prueba.control).toMatchObject({ n: 50, exitos: 17, chats: 90, cotizaron: 50 });
    expect(body.prueba).toMatchObject({ veredicto: "faltan_datos", frenar: false, frenada: false });
  });

  it("los chats salen sin nombre ni teléfono, con la medida y el brazo", async () => {
    const { body } = await pedir("/laboratorio/chats?limite=500&cotizo=no", "clave-lab");
    expect(body.chats).toHaveLength(60);
    const t = JSON.stringify(body);
    expect(t).not.toMatch(/Rosario|Quishpe|0998765432|5939\d/);
    expect(t).toContain("205/55R16");
    expect(new Set(body.chats.map((c: any) => c.brazo))).toEqual(new Set(["nuevo", "control"]));
    expect(body.chats.every((c: any) => c.cotizo === false)).toBe(true);
  });

  it("se niega a frenar una prueba sana", async () => {
    const { body } = await pedir("/laboratorio/frenar", "clave-lab", "POST");
    expect(body.frenada).toBe(false);
    expect(cierre()).toBe("B");
  });

  it("con daño frena, los impares vuelven al cierre de siempre, queda anotado y sobrevive a un reinicio", async () => {
    await sql`update conversations set visit_date = null where right(phone, 1) = '1'`;
    const { body } = await pedir("/laboratorio/frenar", "clave-lab", "POST");
    expect(body.frenada).toBe(true);
    expect(cierre()).toBe("A");
    expect(await sql`select 1 from audit_events where action = 'prueba_frenada'`).toHaveLength(1);

    ponerFrenoDelCierreCorto(false); // lo que deja un proceso recién arrancado
    expect(cierre()).toBe("B");
    await recuperarFrenoDelLaboratorio();
    expect(cierre()).toBe("A");
    expect((await pedir("/laboratorio/resumen", "clave-lab")).body.prueba.frenada).toBe(true);
  });
});
