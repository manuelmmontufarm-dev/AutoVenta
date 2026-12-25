import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

/**
 * PARA CERRAR · CON DÍA Y SIN COTIZACIÓN (checklist v3, R-12 y R-13).
 *
 * Le pasó a Joaquín (22-dic-2026): un cliente dijo qué día iba y todavía no
 * había elegido llanta. `leerParaCerrar` hacía `join lateral` contra `quotes`:
 * sin cotización no había fila, así que ese cliente no salía en el calendario
 * y el local no lo esperaba. Ahora entra todo el que confirmó día, con el
 * aviso de que falta la llanta y sin valor.
 *
 * Va de integración porque el filtro vive en el SQL.
 */

process.env.OPENAI_API_KEY ||= "test";
process.env.WHATSAPP_TOKEN ||= "test";
process.env.WHATSAPP_APP_SECRET ||= "test";
process.env.WHATSAPP_VERIFY_TOKEN ||= "test";
process.env.WHATSAPP_PHONE_ID ||= "test";
process.env.SELLER_PHONE ||= "593999000111";

const BASE = `autoventa_para_cerrar_con_dia_${process.pid}`;
process.env.DATABASE_URL = `postgresql://manue@localhost/${BASE}`;

const admin = postgres("postgresql://manue@localhost/postgres", { prepare: false, max: 1 });
await admin.unsafe(`drop database if exists ${BASE}`);
await admin.unsafe(`create database ${BASE}`);

const { sql } = await import("../src/db/client.js");
const { ensureSchema } = await import("../src/db/schema.js");
const { leerParaCerrar } = await import("../src/services/paraCerrar.js");
const { LOCAL_ELEGIDO } = await import("../src/services/conversations.js");

// Jueves 24-dic-2026, 10:00 en Quito.
const AHORA = new Date("2026-12-24T15:00:00Z");

interface Chat {
  phone: string; medida?: string | null; visita?: string | null;
  local?: string | null; cotizacion?: boolean; cerrado?: boolean;
}

async function chat(p: Chat): Promise<number> {
  const [c] = await sql<{ id: string }[]>`
    insert into conversations (phone, name) values (${p.phone}, 'Cliente de prueba') returning id
  `;
  await sql`
    update conversations set
      tire_size = ${p.medida ?? null},
      visit_date = ${p.visita ?? null},
      visit_time_label = ${p.visita ? "en la mañana" : null},
      last_customer_message_at = '2026-12-24T13:00:00Z',
      nearest_store = ${p.local ?? null},
      location_label = ${p.local ? `${LOCAL_ELEGIDO} por el cliente: ${p.local}` : null},
      status = ${p.cerrado ? "closed" : "open"}
    where id = ${c.id}
  `;
  if (p.cotizacion) {
    await sql`
      insert into quotes (conversation_id, items, subtotal, tax, total, cycle, created_at)
      values (${c.id}, ${sql.json([{ quantity: 4, brand: "GENERAL", design: "GRABBER AT3" }])},
              776, 116.4, 892.4, 1, '2026-12-24T12:30:00Z')
    `;
  }
  return Number(c.id);
}

const todos = (r: Awaited<ReturnType<typeof leerParaCerrar>>) => [
  ...r.paraCerrar, ...r.empujando, ...r.archivo, ...r.pospuestosLista,
];

beforeAll(async () => {
  await ensureSchema();
});

afterAll(async () => {
  await sql.end();
  await admin.unsafe(`drop database if exists ${BASE}`);
  await admin.end();
});

describe.sequential("Para cerrar · entra todo el que confirmó día", () => {
  it("dio día, no tiene cotización ni medida ni local: sale en su día, con «falta llanta» y sin valor", async () => {
    const id = await chat({ phone: "593980010001", visita: "2026-12-26T15:00:00Z" });
    const r = await leerParaCerrar(AHORA, null);
    const c = r.paraCerrar.find((x) => x.ticketId === id);
    expect(c).toBeDefined();
    expect(c).toMatchObject({ faltaLlanta: true, total: 0, llantas: "", medida: null, local: "", visitaHora: "en la mañana" });
    expect(c?.visita?.slice(0, 10)).toBe("2026-12-26");
    expect(Number.isFinite(c?.puntaje)).toBe(true);
  });

  it("dio día y medida pero no eligió llanta: también falta, y conserva la medida y el local", async () => {
    const id = await chat({ phone: "593980010002", visita: "2026-12-28T15:00:00Z", medida: "225/70R16", local: "Cumbayá" });
    const c = (await leerParaCerrar(AHORA, null)).paraCerrar.find((x) => x.ticketId === id);
    expect(c).toMatchObject({ faltaLlanta: true, medida: "225/70R16", local: "Cumbayá", total: 0 });
  });

  it("con un solo local, el que dio día sin cotización sale con el único local", async () => {
    const id = await chat({ phone: "593980010003", visita: "2026-12-26T15:00:00Z" });
    const c = (await leerParaCerrar(AHORA, "Competimotor")).paraCerrar.find((x) => x.ticketId === id);
    expect(c).toMatchObject({ faltaLlanta: true, local: "Competimotor" });
  });

  it("con cotización y día sale como siempre, sin el aviso", async () => {
    const id = await chat({ phone: "593980010004", visita: "2026-12-26T15:00:00Z", medida: "265/65R17", local: "Quito Sur", cotizacion: true });
    const c = (await leerParaCerrar(AHORA, null)).paraCerrar.find((x) => x.ticketId === id);
    expect(c).toMatchObject({ faltaLlanta: false, total: 892.4, llantas: "4× GENERAL GRABBER AT3", local: "Quito Sur" });
  });

  it("sin día y sin cotización NO entra; cerrado tampoco, aunque tenga día", async () => {
    const sinDia = await chat({ phone: "593980010005", medida: "225/70R16", local: "Cumbayá" });
    const cerrado = await chat({ phone: "593980010006", visita: "2026-12-26T15:00:00Z", cerrado: true });
    const ids = todos(await leerParaCerrar(AHORA, null)).map((c) => c.ticketId);
    expect(ids).not.toContain(sinDia);
    expect(ids).not.toContain(cerrado);
  });

  it("sin día sigue haciendo falta la cotización y el local elegido (la lista «Sin día» no crece)", async () => {
    const cotizadoSinLocal = await chat({ phone: "593980010007", medida: "265/65R17", cotizacion: true });
    const ids = todos(await leerParaCerrar(AHORA, null)).map((c) => c.ticketId);
    expect(ids).not.toContain(cotizadoSinLocal);
  });
});
