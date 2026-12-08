import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

/**
 * Conv 57556 (Depot, 8-dic-2026) en el paso `sin_calco_reciente` de la salida,
 * contra la base: la lámina y la lista salieron, y el turno de «Precio y qué
 * incluye» dictó los mismos precios en prosa. Ver `domain/preciosYaListados.ts`.
 */
process.env.OPENAI_API_KEY ||= "test";
process.env.WHATSAPP_TOKEN ||= "test";
process.env.WHATSAPP_APP_SECRET ||= "test";
process.env.WHATSAPP_VERIFY_TOKEN ||= "test";
process.env.WHATSAPP_PHONE_ID ||= "test";
process.env.SELLER_PHONE ||= "593999000111";

const BASE = `autoventa_57556_${process.pid}`;
process.env.DATABASE_URL = `postgresql://manue@localhost/${BASE}`;
const admin = postgres("postgresql://manue@localhost/postgres", { prepare: false, max: 1 });
await admin.unsafe(`drop database if exists ${BASE}`);
await admin.unsafe(`create database ${BASE}`);

const { sql } = await import("../src/db/client.js");
const { ensureSchema } = await import("../src/db/schema.js");
const { PASOS } = await import("../src/services/prepararSalida.js");
const paso = PASOS.find((p) => p.nombre === "sin_calco_reciente")!;

const LISTA =
  "1 · KENDA KR605 — $162.71 c/u · 4 = $650.84\n2 · FALKEN ZIEX CT60 A/S — $205.43 c/u · 4 = $821.72\n3 · FALKEN AZENIS FK520L — $214.76 c/u · 4 = $859.04";
const BORRADOR =
  "Precio por llanta con IVA: Kenda KR605 $162.71 (4 = $650.84), Falken Ziex CT60 A/S $205.43 (4 = $821.72) y Falken Azenis FK520L $214.76 (4 = $859.04).\n\n"
  + "El precio incluye IVA, Ecovalor, instalación completa, alineación y balanceo, revisión de su vehículo, mantenimiento con rotación cada 10.000 km sin costo y seguro contra golpes, cortes o daños de la llanta.\n---\n¿Le cotizo la 1, la 2 o la 3?";

async function conversacion(phone: string): Promise<number> {
  const [fila] = await sql<{ id: number }[]>`
    insert into conversations (phone, name, status, stage, current_cycle, tire_size)
    values (${phone}, 'Luis', 'open', 'medida_confirmada', 1, '225/55R19') returning id
  `;
  return fila.id;
}
async function sale(id: number, content: string, segundosAtras: number, extra: { type?: string; metadata?: object } = {}) {
  await sql`
    insert into messages (conversation_id, cycle, role, direction, content, type, author_kind, metadata, created_at)
    values (${id}, 1, 'assistant', 'outbound', ${content}, ${extra.type ?? "text"}, 'bot',
      ${sql.json((extra.metadata ?? {}) as never)}, now() - make_interval(secs => ${segundosAtras}))
  `;
}
const ctx = (id: number, textoDelCliente: string) =>
  ({ conversation: { id, current_cycle: 1, stage: "medida_confirmada" }, tipo: "respuesta", textoDelCliente }) as never;

beforeAll(async () => { await ensureSchema(); });
afterAll(async () => {
  await sql.end();
  await admin.unsafe(`drop database if exists ${BASE}`);
  await admin.end();
});

describe.sequential("57556 · la lista no se repite en prosa en el turno siguiente", () => {
  it("la frase con los tres precios sale; lo que incluye y la pregunta se quedan", async () => {
    const id = await conversacion("593985755601");
    await sale(id, "Opciones enviadas: KENDA KR605 · FALKEN AZENIS FK520L · FALKEN ZIEX CT60 A/S", 20, {
      type: "image", metadata: { piece: "options", codes: ["A", "B", "C"] },
    });
    await sale(id, LISTA, 17);
    const salida = (await paso.aplicar(BORRADOR, ctx(id, "Precio y que incluye")))!;
    expect(salida).not.toMatch(/\$162\.71|\$205\.43|\$214\.76/);
    expect(salida).toMatch(/^El precio incluye IVA/);
    expect(salida).toContain("¿Le cotizo la 1, la 2 o la 3?");
  });

  it("si la lista salió ANTES de una lámina nueva, los precios de ahora se dicen", async () => {
    const id = await conversacion("593985755602");
    await sale(id, LISTA, 120);
    await sale(id, "Opciones enviadas: otra medida", 5, { type: "image", metadata: { piece: "options", codes: ["X"] } });
    expect(await paso.aplicar(BORRADOR, ctx(id, "Precio y que incluye"))).toBe(BORRADOR);
  });
});
