import postgres from "postgres";
import { afterAll, describe, expect, it } from "vitest";

/**
 * 24-dic-2026: nadie podía entrar al panel de Depot. La lista de chats empezó a buscar en
 * `bot_alerts` (pedido de asesor) y esa tabla no tenía índice por conversación: 39.579 alertas
 * leídas enteras una vez por cada uno de los 500 chats. Las consultas ocuparon las 5 conexiones
 * y todo lo demás que lee la base quedó esperando. Ya había pasado el 26-oct con otras tablas.
 *
 * Toda tabla que la lista consulta una vez por chat necesita un índice que EMPIECE por
 * `conversation_id`. Si la lista empieza a leer una tabla nueva, agrégala acá.
 */
process.env.OPENAI_API_KEY ||= "test";
process.env.WHATSAPP_TOKEN ||= "test";
process.env.WHATSAPP_APP_SECRET ||= "test";
process.env.WHATSAPP_VERIFY_TOKEN ||= "test";
process.env.WHATSAPP_PHONE_ID ||= "test";
process.env.SELLER_PHONE ||= "593999000111";

const BASE = `autoventa_indices_${process.pid}`;
process.env.DATABASE_URL = `postgresql://manue@localhost/${BASE}`;

const admin = postgres("postgresql://manue@localhost/postgres", { prepare: false, max: 1 });
await admin.unsafe(`drop database if exists ${BASE}`);
await admin.unsafe(`create database ${BASE}`);

const { sql } = await import("../src/db/client.js");
const { ensureSchema, crearIndicesEnSegundoPlano } = await import("../src/db/schema.js");

afterAll(async () => {
  await sql.end();
  await admin.unsafe(`drop database if exists ${BASE}`);
  await admin.end();
});

const TABLAS_DE_LA_LISTA = [
  "messages", "quotes", "conversation_summaries", "follow_up_jobs", "follow_up_attempts",
  "conversation_notes", "discount_offers", "pending_discount_rules", "ventas_registradas",
  "sales_history", "bot_alerts",
];

describe("índices de la lista de chats", () => {
  it("cada tabla que se consulta por chat tiene un índice por conversation_id", async () => {
    await ensureSchema();
    await crearIndicesEnSegundoPlano();
    const conIndice = await sql<{ tabla: string }[]>`
      select distinct t.relname as tabla
      from pg_index i
      join pg_class t on t.oid = i.indrelid
      join pg_attribute a on a.attrelid = t.oid and a.attnum = i.indkey[0]
      where a.attname = 'conversation_id' and i.indisvalid
    `;
    const tienen = new Set(conIndice.map((f) => f.tabla));
    expect(TABLAS_DE_LA_LISTA.filter((t) => !tienen.has(t))).toEqual([]);
  });
});
