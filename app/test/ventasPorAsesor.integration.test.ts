/**
 * `ventasPorAsesor` de punta a punta contra Postgres: que el nombre salga de
 * `messages.metadata->>'autor'`, que una nota interna no cuente como haber
 * escrito, que el pedido de asesor salga de `bot_alerts` y que el ganado a
 * mano sin factura aparezca como «Falta / No cuenta» sin sumar arriba.
 * Negocio sin sistema contable: las ventas son las registradas con factura.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import postgres from "postgres";

process.env.OPENAI_API_KEY ||= "test";
process.env.WHATSAPP_TOKEN ||= "test";
process.env.WHATSAPP_APP_SECRET ||= "test";
process.env.WHATSAPP_VERIFY_TOKEN ||= "test";
process.env.WHATSAPP_PHONE_ID ||= "test";
delete process.env.CONTIFICO_API_KEY;

const BASE = `autoventa_ventas_por_asesor_${process.pid}`;
process.env.DATABASE_URL = `postgresql://manue@localhost/${BASE}`;

const admin = postgres("postgresql://manue@localhost/postgres", { prepare: false, max: 1 });
await admin.unsafe(`drop database if exists ${BASE}`);
await admin.unsafe(`create database ${BASE}`);
await admin.end();

const { sql } = await import("../src/db/client.js");
const { ensureSchema } = await import("../src/db/schema.js");
const { ventasPorAsesor, csvDeComisiones, BOT_SOLO, CELULAR_DEL_LOCAL } = await import("../src/services/ventasPorAsesor.js");
const { resumenComprobables } = await import("../src/services/metricasComprobables.js");

const mesActual = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Guayaquil", year: "numeric", month: "2-digit" }).format(new Date());

async function chat(phone: string, name: string): Promise<number> {
  const [c] = await sql<{ id: number }[]>`
    insert into conversations (phone, name, created_at) values (${phone}, ${name}, now() - interval '5 hours') returning id`;
  await sql`insert into messages (conversation_id, role, direction, content, created_at) values (${c.id}, 'user', 'inbound', 'precio 205/55R16', now() - interval '5 hours')`;
  await sql`insert into messages (conversation_id, role, direction, content, author_kind, created_at) values (${c.id}, 'assistant', 'outbound', 'Le cotizo', 'bot', now() - interval '5 hours')`;
  return Number(c.id);
}

/** Un saliente de una persona, hace `horas`. Con `autor` salió del panel; sin él, del celular del local. */
async function humano(id: number, horas: number, autor: string | null, extra: { tipo?: string; plantilla?: string } = {}) {
  const metadata = { ...(autor ? { autor } : {}), ...(extra.plantilla ? { plantilla: extra.plantilla } : {}) };
  await sql`
    insert into messages (conversation_id, role, direction, content, author_kind, type, metadata, created_at)
    values (${id}, 'assistant', 'outbound', 'Buenas tardes', ${autor ? "owner" : "advisor"}, ${extra.tipo ?? "text"},
      ${sql.json(metadata)}, now() - make_interval(hours => ${horas}))`;
}

async function registro(conversationId: number, factura: string, monto: number) {
  await sql`
    insert into ventas_registradas (vendedor, telefono, tel9, factura, vino_de_whatsapp, conversation_id, dia, monto, origen)
    values ('Panel', '0991234567', '991234567', ${factura}, true, ${conversationId}, current_date, ${monto}, 'panel')`;
}

let noemi = 0, soloBot = 0, celular = 0, sinFactura = 0;

beforeAll(async () => {
  await ensureSchema();
  noemi = await chat("593991111111", "Abg Jumbo");
  await humano(noemi, 2, "Noemi");                       // UNA sola vez
  await registro(noemi, "860", 437);

  soloBot = await chat("593992222222", "Luis");
  await humano(soloBot, 2, "Carlos", { tipo: "note" });  // una nota interna no es escribirle al cliente
  await registro(soloBot, "901", 200);

  celular = await chat("593993333333", "Ana");
  await humano(celular, 2, null);                        // eco del celular del local
  await registro(celular, "903", 100);

  sinFactura = await chat("593994444444", "Pedro");
  await sql`
    insert into bot_alerts (conversation_id, cycle, type, summary, exact_reason, suggested_action, dedupe_key, created_at)
    values (${sinFactura}, 1, 'human_requested', 'Pide asesor', 'pidió asesor', 'atender', ${`${sinFactura}:1:human_requested`}, now() - interval '4 hours')`;
  await humano(sinFactura, 3, "Carlos", { plantilla: "retomar_venta_v1" });
  await sql`insert into sales_history (conversation_id, cycle, outcome, total, closed_at) values (${sinFactura}, 1, 'ganado', 500, now() - interval '1 hour')`;
});

afterAll(async () => {
  await sql.end();
  const a = postgres("postgresql://manue@localhost/postgres", { prepare: false, max: 1 });
  await a.unsafe(`drop database if exists ${BASE}`);
  await a.end();
});

describe("ventas por asesor, leídas de la base", () => {
  it("reparte por nombre sin cambiar el total de ventas comprobadas", async () => {
    const [r, m] = await Promise.all([ventasPorAsesor(mesActual), resumenComprobables(mesActual)]);
    expect(r.disponible).toBe(true);
    expect(r.fuente).toBe("registro");
    // El mismo número y la misma plata que la tarjeta de arriba de Métricas.
    expect(r.total).toEqual({ ventas: m.ventas.n, monto: m.ventas.conIva });
    expect(r.total).toEqual({ ventas: 3, monto: 737 });
    expect(r.porAsesor).toEqual([
      { nombre: "Noemi", quien: "asesor", ventas: 1, monto: 437 },
      { nombre: CELULAR_DEL_LOCAL, quien: "celular", ventas: 1, monto: 100 },
      { nombre: BOT_SOLO, quien: "bot", ventas: 1, monto: 200 },
    ]);
  });

  it("el detalle para comisiones: quién cuenta y quién no", async () => {
    const r = await ventasPorAsesor(mesActual);
    const fila = (id: number) => r.detalle.find((f) => f.ticketId === id)!;
    expect(fila(noemi)).toMatchObject({ cliente: "Abg Jumbo", asesor: "Noemi", queHizo: "Seguimiento", celularEnFactura: true, cuenta: true, venta: 437, facturas: ["860"] });
    expect(fila(soloBot)).toMatchObject({ asesor: BOT_SOLO, cuenta: false });
    expect(fila(celular)).toMatchObject({ asesor: CELULAR_DEL_LOCAL, cuenta: false });
    // Ganado a mano sin factura: el asesor lo trabajó, pero no cuenta ni suma.
    expect(fila(sinFactura)).toMatchObject({ asesor: "Carlos", queHizo: "Necesita asesor", celularEnFactura: false, cuenta: false, venta: 500 });
    expect(r.sinComprobar).toEqual({ ventas: 1, monto: 500 });
    expect(r.detalle).toHaveLength(4);
  });

  it("el CSV del mes trae las cuatro filas", async () => {
    const r = await ventasPorAsesor(mesActual);
    const lineas = csvDeComisiones(r.detalle, r.fuente).trimEnd().split("\r\n");
    expect(lineas).toHaveLength(5);
    expect(lineas.some((l) => l.includes(";Sí;Seguimiento;Noemi;437,00;Cuenta;"))).toBe(true);
    expect(lineas.some((l) => l.includes(";Falta;Necesita asesor;Carlos;500,00;No cuenta;"))).toBe(true);
  });

  it("otro mes no trae nada de este", async () => {
    const r = await ventasPorAsesor("2020-01");
    expect(r.total.ventas).toBe(0);
    expect(r.detalle).toHaveLength(0);
  });
});
