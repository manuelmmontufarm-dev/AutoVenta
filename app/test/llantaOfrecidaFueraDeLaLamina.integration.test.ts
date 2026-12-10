/**
 * LA LLANTA OFRECIDA FUERA DE LA LÁMINA (Competimotor, chat 3733, 9-dic-2026).
 *
 * La lámina traía Durun HG918 y Falken Wildpeak. El cliente pidió otra marca y
 * el bot ofreció «¿Le cotizo 4 llantas Maxxis MAP5 en 215/60R16?». El hecho de
 * la oferta se guardó SIN código (solo se buscaba en la lámina) y el «Ok» cotizó
 * la Durun dos veces. Ahora el código sale del catálogo de la medida.
 */
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

process.env.OPENAI_API_KEY ||= "test";
process.env.WHATSAPP_TOKEN ||= "test";
process.env.WHATSAPP_APP_SECRET ||= "test";
process.env.WHATSAPP_VERIFY_TOKEN ||= "test";
process.env.WHATSAPP_PHONE_ID ||= "test";
process.env.NODE_ENV = "test";

const BASE = `autoventa_ofrecida_${process.pid}`;
const ADMIN_URL = `postgresql://${process.env.USER}@localhost/postgres`;
process.env.DATABASE_URL = `postgresql://${process.env.USER}@localhost/${BASE}`;

const admin = postgres(ADMIN_URL, { prepare: false, max: 1 });
await admin.unsafe(`drop database if exists ${BASE}`);
await admin.unsafe(`create database ${BASE}`);
await admin.end();

const { sql } = await import("../src/db/client.js");
const { ensureSchema } = await import("../src/db/schema.js");
const { fijarCatalogoParaPruebas } = await import("../src/services/catalog.js");
const { normalizeContificoProduct } = await import("../src/domain/catalog.js");
const { metadataDeOferta } = await import("../src/services/ofertaVigente.js");

const producto = (codigo: string, nombre: string, marca: string, pvp: number, stock = 8) =>
  normalizeContificoProduct({
    id: codigo, codigo, nombre, marca_nombre: marca, estado: "A", tipo: "P", pvp1: pvp, porcentaje_iva: 15, cantidad_stock: stock,
  }, "pvp1")!;

let conversacion = 0;

beforeAll(async () => {
  await ensureSchema();
  fijarCatalogoParaPruebas([
    producto("A0016", "DURUN 215/60R16 HG918 95H", "DURUN", 62),
    producto("350274", "FALKEN 215/60R16 WILDPEAK A/T TRAIL 95H", "FALKEN", 147.83),
    producto("MX-MAP5", "MAXXIS 215/60R16 MAP5 95H", "MAXXIS", 95),
    // La misma MAP5 en otra medida: sin la medida no se podría decidir.
    producto("MX-MAP5-17", "MAXXIS 215/60R17 MAP5 96H", "MAXXIS", 110),
  ]);
  const [c] = await sql<{ id: number }[]>`
    insert into conversations (phone, name, status, stage, current_cycle, tire_size)
    values ('593993249904', 'Cliente', 'open', 'seleccionando', 1, '215/60R16') returning id
  `;
  conversacion = Number(c.id);
  await sql`
    insert into messages (conversation_id, cycle, direction, role, content, type, author_kind, status, metadata)
    values (${conversacion}, 1, 'outbound', 'assistant', 'Opciones enviadas: FALKEN WILDPEAK A/T TRAIL · DURUN HG918', 'image', 'bot', 'sent',
      ${sql.json({ piece: "options", codes: ["350274", "A0016"], sizeLabel: "215/60R16" })})
  `;
}, 60_000);

afterAll(async () => {
  await sql.end();
  const cierre = postgres(ADMIN_URL, { prepare: false, max: 1 });
  await cierre.unsafe(`drop database if exists ${BASE}`);
  await cierre.end();
});

describe("la oferta guarda el código de la llanta aunque no esté en la lámina (chat 3733)", () => {
  it("«¿Le cotizo 4 llantas Maxxis MAP5 en 215/60R16?» guarda la MAP5 de esa medida", async () => {
    const { oferta } = await metadataDeOferta(conversacion, 1, "¿Le cotizo 4 llantas Maxxis MAP5 en 215/60R16?");
    expect(oferta).toMatchObject({ clase: "una", codigo: "MX-MAP5" });
  });

  it("«¿Se la cotizo?» tras nombrarla en el mismo turno usa la medida de la ficha", async () => {
    const { oferta } = await metadataDeOferta(
      conversacion, 1,
      "Claro, la Maxxis para su medida es la MAXXIS MAP5: $109.25 c/u con tarjeta.\n---\n¿Se la cotizo?",
    );
    expect(oferta).toMatchObject({ clase: "una", codigo: "MX-MAP5" });
  });

  it("una llanta de la lámina se sigue resolviendo como antes", async () => {
    const { oferta } = await metadataDeOferta(conversacion, 1, "¿Le cotizo la DURUN HG918 en 215/60R16?");
    expect(oferta).toMatchObject({ clase: "una", codigo: "A0016" });
  });

  it("sin medida en el texto ni en la ficha no se adivina entre las MAP5 de varias medidas", async () => {
    await sql`update conversations set tire_size = null where id = ${conversacion}`;
    const { oferta } = await metadataDeOferta(conversacion, 1, "¿Le cotizo la Maxxis MAP5?");
    expect(oferta?.codigo).toBeUndefined();
    await sql`update conversations set tire_size = '215/60R16' where id = ${conversacion}`;
  });
});
