/**
 * OFRECIÓ MAXXIS Y COTIZÓ KENDA (Mundillantas, chat 2256, 21-dic-2026).
 *
 * La lámina traía Winrun, Kenda y Townhall. El cliente pidió «Continental /
 * Cordial / O maximum»; el bot nombró la Maxxis MAZ1, la Goodyear y la Kenda
 * «que ya vio», y cerró con «¿Quiere que le cotice la Maxxis MAZ1 en 205/55R16?».
 * El lector de la pregunta conocía «cotizo» y no «cotice»: leyó todo el turno,
 * encontró la única de la lámina (KENDA KR20) y el «Si» cotizó esa.
 */
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

process.env.OPENAI_API_KEY ||= "test";
process.env.WHATSAPP_TOKEN ||= "test";
process.env.WHATSAPP_APP_SECRET ||= "test";
process.env.WHATSAPP_VERIFY_TOKEN ||= "test";
process.env.WHATSAPP_PHONE_ID ||= "test";
process.env.NODE_ENV = "test";

const BASE = `autoventa_si_cotiza_${process.pid}`;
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
    producto("A0534", "WINRUN 205/55R16 R330 91V", "WINRUN", 57),
    producto("A0230", "KENDA 205/55R16 KR20 91V", "KENDA", 86),
    producto("A0481", "TOWNHALL 205/55R16 TH161 91V", "TOWNHALL", 54),
    producto("MX-MAZ1", "MAXXIS 205/55R16 MAZ1 91V", "MAXXIS", 95),
    producto("GY-DS", "GOODYEAR 205/55R16 DIRECTION SPORT 91V", "GOODYEAR", 99),
    producto("F-AT", "FALKEN 205/55R16 WILDPEAK A/T 91V", "FALKEN", 120),
    producto("F-ATT", "FALKEN 205/55R16 WILDPEAK A/T TRAIL 91V", "FALKEN", 130),
    producto("K-203", "KENDA 205/55R16 KR203 91V", "KENDA", 80),
  ]);
  const [c] = await sql<{ id: number }[]>`
    insert into conversations (phone, name, status, stage, current_cycle, tire_size)
    values ('593900000101', 'Cliente', 'open', 'seleccionando', 1, '205/55R16') returning id
  `;
  conversacion = Number(c.id);
  await sql`
    insert into messages (conversation_id, cycle, direction, role, content, type, author_kind, status, metadata)
    values (${conversacion}, 1, 'outbound', 'assistant', 'Opciones enviadas: WINRUN R330 · KENDA KR20 · TOWNHALL TH161', 'image', 'bot', 'sent',
      ${sql.json({ piece: "options", codes: ["A0534", "A0230", "A0481"], sizeLabel: "205/55R16" })})
  `;
}, 60_000);

afterAll(async () => {
  await sql.end();
  const cierre = postgres(ADMIN_URL, { prepare: false, max: 1 });
  await cierre.unsafe(`drop database if exists ${BASE}`);
  await cierre.end();
});

const RESPUESTA = "Claro. La Continental no la manejo en 205/55R16. Esa marca es alemana y de nivel premium, pero la tengo en otras medidas, como 195/65R15 y 185/65R14. En su medida sí tengo la Maxxis MAZ1 y la Goodyear Direction Sport. También tengo la Kenda KR20, que ya vio.";
const oferta = async (texto: string) => (await metadataDeOferta(conversacion, 1, texto)).oferta;

describe("el «sí» cotiza la llanta que el bot ofreció (chat 2256)", () => {
  it("el mensaje real: «¿Quiere que le cotice la Maxxis MAZ1…?» guarda la Maxxis, no la Kenda", async () => {
    expect(await oferta(`${RESPUESTA}\n---\n¿Quiere que le cotice la Maxxis MAZ1 en 205/55R16?`))
      .toMatchObject({ clase: "una", codigo: "MX-MAZ1" });
  });

  it.each([
    "¿Le cotizo la Maxxis MAZ1 en 205/55R16?",
    "¿Desea que le coticemos la Maxxis MAZ1?",
    "¿Prefiere que le cotice la *MAXXIS MAZ1*?",
  ])("con otras palabras: %s", async (pregunta) => {
    expect(await oferta(`${RESPUESTA}\n---\n${pregunta}`)).toMatchObject({ codigo: "MX-MAZ1" });
  });

  it("«¿Se la cotizo?» después de nombrar varias no elige la Kenda por él", async () => {
    const o = await oferta(`${RESPUESTA}\n---\n¿Se la cotizo?`);
    expect(o).toMatchObject({ clase: "una" });
    expect(o?.codigo).toBeUndefined();
  });

  it("la KR203, que no está en la lámina, no se confunde con la KR20, que sí", async () => {
    expect(await oferta("¿Le cotizo la Kenda KR203 en 205/55R16?")).toMatchObject({ codigo: "K-203" });
    expect(await oferta("La Kenda KR203 le sirve.\n---\n¿Se la cotizo?")).toMatchObject({ codigo: "K-203" });
  });

  it("una llanta cuyo nombre contiene el de otra no cuenta como dos", async () => {
    const { ofertaEnElTexto, elTurnoNombraOtra } = await import("../src/domain/ofertaVigente.js");
    const at = { codigo: "F-AT", marca: "FALKEN", diseno: "WILDPEAK A/T" };
    const trail = { codigo: "F-ATT", marca: "FALKEN", diseno: "WILDPEAK A/T TRAIL" };
    const texto = "La Falken Wildpeak A/T Trail le sirve.\n---\n¿Se la cotizo?";
    expect(ofertaEnElTexto(texto, [trail])).toMatchObject({ codigo: "F-ATT" });
    expect(elTurnoNombraOtra(texto, "F-ATT", [at, trail])).toBe(false);
    expect(elTurnoNombraOtra(texto, "F-AT", [at, trail])).toBe(true);
  });

  it("con dos llantas en «cotice» no se guarda ninguna", async () => {
    expect((await oferta("¿Quiere que le cotice la Kenda KR20 o la Maxxis MAZ1?"))?.codigo).toBeUndefined();
  });

  it("lo que ya funcionaba sigue igual: ofrecer la Kenda de la lámina guarda la Kenda", async () => {
    expect(await oferta("¿Quiere que le cotice la Kenda KR20 en 205/55R16?")).toMatchObject({ codigo: "A0230", medida: "205/55R16" });
    expect(await oferta("La Kenda KR20 lleva seguro contra impacto.\n---\n¿Se la cotizo?")).toMatchObject({ codigo: "A0230" });
  });

  it("«¿Quiere que le cotice 2 llantas…?» guarda la cantidad", async () => {
    expect(await oferta("¿Quiere que le cotice 2 llantas Kenda KR20?")).toMatchObject({ codigo: "A0230", cantidad: 2 });
  });
});
