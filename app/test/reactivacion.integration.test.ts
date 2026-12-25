import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

/**
 * REACTIVACIÓN Y LOS CAMPOS NUEVOS DEL TICKET, CONTRA LA BASE (checklist v3).
 *
 * Va de integración porque los filtros viven en el SQL: qué es «de un mes
 * anterior», qué cuenta como local ELEGIDO (no recomendado), qué saliente es
 * un intento de una persona y qué pedido de asesor sigue sin atender.
 */

process.env.OPENAI_API_KEY ||= "test";
process.env.WHATSAPP_TOKEN ||= "test";
process.env.WHATSAPP_APP_SECRET ||= "test";
process.env.WHATSAPP_VERIFY_TOKEN ||= "test";
process.env.WHATSAPP_PHONE_ID ||= "test";
process.env.SELLER_PHONE ||= "593999000111";

const BASE = `autoventa_reactivacion_${process.pid}`;
process.env.DATABASE_URL = `postgresql://manue@localhost/${BASE}`;

const admin = postgres("postgresql://manue@localhost/postgres", { prepare: false, max: 1 });
await admin.unsafe(`drop database if exists ${BASE}`);
await admin.unsafe(`create database ${BASE}`);

const { sql } = await import("../src/db/client.js");
const { ensureSchema } = await import("../src/db/schema.js");
const { leerReactivacion } = await import("../src/services/reactivacion.js");
const { listHubTickets } = await import("../src/services/hubData.js");
const { LOCAL_ELEGIDO } = await import("../src/services/conversations.js");

// Jueves 24-dic-2026, 15:00 en Quito. El mes en curso empieza el 1-dic 05:00 UTC.
const AHORA = new Date("2026-12-24T20:00:00Z");

let telefono = 593980010000;
async function chat(nombre: string, campos: {
  creado?: string; ultimoCliente?: string | null; visita?: string; local?: string; elegido?: boolean;
  etapa?: string; cerrado?: { en: string; motivo: string }; baja?: string; asignado?: "bot" | "human";
} = {}): Promise<number> {
  const [c] = await sql<{ id: string }[]>`
    insert into conversations (phone, name, created_at) values (${String(telefono++)}, ${nombre}, ${campos.creado ?? "2026-11-10T14:00:00Z"})
    returning id
  `;
  await sql`
    update conversations set
      tire_size = '205/55R16',
      stage = ${campos.cerrado ? "perdido" : campos.etapa ?? "cotizacion_enviada"},
      status = ${campos.cerrado ? "closed" : "open"},
      closed_at = ${campos.cerrado?.en ?? null},
      closed_reason = ${campos.cerrado?.motivo ?? null},
      last_customer_message_at = ${campos.ultimoCliente === undefined ? "2026-11-10T15:05:00Z" : campos.ultimoCliente},
      visit_date = ${campos.visita ?? null},
      nearest_store = ${campos.local ?? null},
      location_label = ${campos.local ? (campos.elegido ? `${LOCAL_ELEGIDO} por el cliente: ${campos.local}` : `Cerca de ${campos.local}`) : null},
      opted_out_at = ${campos.baja ?? null},
      assigned_to = ${campos.asignado ?? "bot"}
    where id = ${c.id}
  `;
  return Number(c.id);
}
const cotizar = (id: number, total: number, cuando = "2026-11-10T15:00:00Z") => sql`
  insert into quotes (conversation_id, items, subtotal, tax, total, cycle, created_at)
  values (${id}, ${sql.json([{ quantity: 4, brand: "SUMAXX", design: "AT" }])}, ${total / 1.15}, ${total - total / 1.15}, ${total}, 1, ${cuando})
`;
const mensaje = (id: number, de: "cliente" | "bot" | "asesor" | "nota", cuando: string, metadata: Record<string, unknown> = {}) => sql`
  insert into messages (conversation_id, role, content, direction, type, author_kind, cycle, created_at, metadata)
  values (${id}, ${de === "cliente" ? "user" : "assistant"}, 'x',
    ${de === "cliente" ? "inbound" : "outbound"}, ${de === "nota" ? "note" : "text"},
    ${de === "cliente" ? null : de === "bot" ? "bot" : "advisor"}, 1, ${cuando}, ${sql.json(metadata)})
`;

beforeAll(async () => {
  await ensureSchema();
});

afterAll(async () => {
  await sql.end();
  await admin.unsafe(`drop database if exists ${BASE}`);
  await admin.end();
});

describe.sequential("Reactivación contra la base", () => {
  it("entra quien cotizó, eligió local o dijo día en un mes anterior; no quien solo preguntó ni quien escribió este mes", async () => {
    const cotizo = await chat("Cotizó en noviembre");
    await cotizar(cotizo, 480);
    const eligio = await chat("Eligió local", { local: "Cumbayá", elegido: true });
    const recomendado = await chat("Local solo recomendado", { local: "Cumbayá", elegido: false });
    const conDia = await chat("Dijo día", { visita: "2026-11-14T15:00:00Z" });
    const preguntó = await chat("Solo preguntó");
    const deEsteMes = await chat("Escribió en diciembre", { ultimoCliente: "2026-12-03T15:00:00Z" });
    await cotizar(deEsteMes, 700, "2026-12-03T15:01:00Z");
    const deBaja = await chat("Pidió que no le escriban", { baja: "2026-11-20T15:00:00Z" });
    await cotizar(deBaja, 300);

    const r = await leerReactivacion(AHORA, null);
    const ids = r.clientes.map((c) => c.ticketId);
    expect(r.mes).toBe("2026-12");
    expect(ids).toEqual(expect.arrayContaining([cotizo, eligio, conDia]));
    for (const fuera of [recomendado, preguntó, deEsteMes, deBaja]) expect(ids).not.toContain(fuera);

    const porId = new Map(r.clientes.map((c) => [c.ticketId, c]));
    expect(porId.get(cotizo)).toMatchObject({ avance: "cotizacion", total: 480, abierto: true, intentos: 0 });
    expect(porId.get(eligio)).toMatchObject({ avance: "local", local: "Cumbayá", total: null });
    expect(porId.get(conDia)).toMatchObject({ avance: "fecha" });
    expect(r.porRecuperar).toEqual({ monto: 480, clientes: 3, sinValor: 2 });
  });

  it("que un asesor mande la plantilla este mes no lo saca, y cuenta como intento (el bot y las notas no)", async () => {
    const id = await chat("Le mandaron la plantilla");
    await cotizar(id, 320);
    await mensaje(id, "bot", "2026-11-10T15:01:00Z");
    await mensaje(id, "nota", "2026-12-05T14:00:00Z");
    await mensaje(id, "asesor", "2026-12-05T15:00:00Z", { plantilla: "retomar_venta_v1", autor: "Noemi" });
    await mensaje(id, "asesor", "2026-12-06T15:00:00Z", { autor: "Noemi" });
    const c = (await leerReactivacion(AHORA, null)).clientes.find((x) => x.ticketId === id);
    expect(c).toMatchObject({ intentos: 2, ultimaPlantilla: "2026-12-05T15:00:00.000Z" });
  });

  it("cerrado sin venta reciente entra; el que ya se terminó desde la pestaña, no", async () => {
    const enfriado = await chat("Se enfrió", { cerrado: { en: "2026-11-25T15:00:00Z", motivo: "sin_respuesta" } });
    await cotizar(enfriado, 250);
    const terminado = await chat("Compró en otro lado", { cerrado: { en: "2026-12-10T15:00:00Z", motivo: "Reactivación: compró en otro lado" } });
    await cotizar(terminado, 250);
    const viejo = await chat("Cerrado en julio", {
      creado: "2026-07-01T14:00:00Z", ultimoCliente: "2026-07-02T15:00:00Z", cerrado: { en: "2026-07-20T15:00:00Z", motivo: "sin_respuesta" },
    });
    await cotizar(viejo, 250, "2026-07-02T15:00:00Z");
    const r = await leerReactivacion(AHORA, null);
    const porId = new Map(r.clientes.map((c) => [c.ticketId, c]));
    expect(porId.get(enfriado)).toMatchObject({ abierto: false });
    expect(porId.has(terminado)).toBe(false);
    expect(porId.has(viejo)).toBe(false);
  });

  it("con una venta registrada en el ticket no entra", async () => {
    const id = await chat("Ya compró");
    await cotizar(id, 600);
    await sql`insert into ventas_registradas (conversation_id, cycle, telefono, tel9, vino_de_whatsapp, dia, vendedor, factura, monto, origen) values (${id}, 1, '593980019999', '980019999', true, '2026-12-12', 'Noemi', '001-001-000123', 600, 'panel')`;
    expect((await leerReactivacion(AHORA, null)).clientes.map((c) => c.ticketId)).not.toContain(id);
  });

  it("con un solo local se muestra ese local, pero no alcanza para entrar", async () => {
    const soloPregunto = await chat("Solo preguntó (un local)");
    const cotizo = await chat("Cotizó (un local)");
    await cotizar(cotizo, 410);
    const r = await leerReactivacion(AHORA, "Competimotor");
    const porId = new Map(r.clientes.map((c) => [c.ticketId, c]));
    expect(porId.has(soloPregunto)).toBe(false);
    expect(porId.get(cotizo)).toMatchObject({ local: "Competimotor", avance: "cotizacion" });
  });

  it("sin facturas bajadas, «Recuperado» va en cero y lo dice", async () => {
    const r = await leerReactivacion(AHORA, null);
    expect(r.recuperado).toEqual({ monto: 0, ventas: 0, detalle: [] });
    expect(r.facturasAlDia).toBe(false);
  });
});

describe.sequential("los campos nuevos del ticket del tablero", () => {
  const hace = (minutos: number) => new Date(Date.now() - minutos * 60_000).toISOString();

  it("intentos = solo lo que escribió una persona en el ciclo", async () => {
    const id = await chat("Con intentos", { ultimoCliente: hace(3 * 24 * 60 + 30) });
    await mensaje(id, "cliente", hace(3 * 24 * 60 + 30));
    await mensaje(id, "bot", hace(3 * 24 * 60 + 29));
    await mensaje(id, "nota", hace(3 * 24 * 60 + 20));
    await mensaje(id, "asesor", hace(3 * 24 * 60));
    await mensaje(id, "asesor", hace(2 * 24 * 60));
    const [ticket] = await listHubTickets({ id });
    expect(ticket.intentos).toBe(2);
    expect(ticket.diasSinRespuesta).toBe(3);
    expect(ticket.necesitaAsesor).toBe(false);
  });

  it("sin nada escrito por una persona: 0 intentos", async () => {
    const id = await chat("Solo el bot", { ultimoCliente: hace(10) });
    await mensaje(id, "cliente", hace(10));
    await mensaje(id, "bot", hace(9));
    const [ticket] = await listHubTickets({ id });
    expect(ticket.intentos).toBe(0);
    expect(ticket.diasSinRespuesta).toBe(0);
  });

  it("necesita asesor: alerta de pedido de asesor abierta y nadie escribió después", async () => {
    const id = await chat("Pidió asesor", { ultimoCliente: hace(20) });
    await mensaje(id, "cliente", hace(20));
    await sql`
      insert into bot_alerts (conversation_id, cycle, type, priority, summary, exact_reason, suggested_action, dedupe_key, created_at)
      values (${id}, 1, 'human_requested', 'high', 's', 'r', 'a', ${`${id}:human_requested`}, ${hace(19)})`;
    expect((await listHubTickets({ id }))[0].necesitaAsesor).toBe(true);

    await mensaje(id, "asesor", hace(5));
    expect((await listHubTickets({ id }))[0].necesitaAsesor).toBe(false);
  });

  it("necesita asesor: el chat lo lleva una persona y lo último es del cliente", async () => {
    const id = await chat("Lo lleva Noemi", { ultimoCliente: hace(4), asignado: "human" });
    await mensaje(id, "asesor", hace(30));
    await mensaje(id, "cliente", hace(4));
    expect((await listHubTickets({ id }))[0]).toMatchObject({ atiende: "humano", necesitaAsesor: true });
  });

  it("una alerta ya resuelta no cuenta", async () => {
    const id = await chat("Alerta resuelta", { ultimoCliente: hace(20) });
    await sql`
      insert into bot_alerts (conversation_id, cycle, type, priority, summary, exact_reason, suggested_action, dedupe_key, created_at, status, resolved_at)
      values (${id}, 1, 'human_requested', 'high', 's', 'r', 'a', ${`${id}:human_requested`}, ${hace(19)}, 'resolved', ${hace(10)})`;
    expect((await listHubTickets({ id }))[0].necesitaAsesor).toBe(false);
  });
});
