import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import postgres from "postgres";

/**
 * EL CLIENTE ESPERA A UN ASESOR Y NADIE LE ESCRIBE: AVISO EN LA APP (22-dic-2026).
 *
 * Mundillantas 1581 y 1756, Competimotor 4843: «un asesor ya se la está
 * revisando» y nadie apareció. Contra una base real se prueba que:
 *  · a la hora de atención suena la app de Manuel, una vez, con el enlace al chat;
 *  · no suena si una persona escribió, si salió la cotización o si se resolvió la alerta;
 *  · no suena de noche ni por casos viejos; nunca sale un WhatsApp.
 */
process.env.OPENAI_API_KEY ||= "test";
process.env.WHATSAPP_TOKEN ||= "test";
process.env.WHATSAPP_APP_SECRET ||= "test";
process.env.WHATSAPP_VERIFY_TOKEN ||= "test";
process.env.WHATSAPP_PHONE_ID ||= "test";

const BASE = "autoventa_casos_sin_asesor_test";
process.env.DATABASE_URL = `postgresql://${process.env.USER}@localhost/${BASE}`;
const admin = postgres(`postgresql://${process.env.USER}@localhost/postgres`, { prepare: false, max: 1 });
await admin.unsafe(`drop database if exists ${BASE}`);
await admin.unsafe(`create database ${BASE}`);
await admin.end();

vi.mock("../src/wa/client.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../src/wa/client.js")>()),
  sendAdvisorText: vi.fn(async () => "wamid.TEXTO"),
  sendAdvisorTemplate: vi.fn(async () => "wamid.PLANTILLA"),
}));

const { sql } = await import("../src/db/client.js");
const { ensureSchema } = await import("../src/db/schema.js");
const app = await import("../src/services/avisosEnLaApp.js");
const wa = await import("../src/wa/client.js");
const { avisarCasosSinAsesor } = await import("../src/services/casosSinAsesor.js");
const { prometeUnAsesor } = await import("../src/domain/casosSinAsesor.js");
const { FRASE_PRECIO_SIN_STOCK, FRASE_SIN_STOCK_SIN_OPCIONES } = await import("../src/domain/sinNoHay.js");

let pushes: { titulo: string; cuerpo: string; ruta?: string }[] = [];
let n = 0;
/** Jueves 17-dic-2026, hora de Ecuador. */
const a = (hora: string, dia = "17") => new Date(`2026-12-${dia}T${hora}:00-05:00`);

async function chat(nombre: string): Promise<number> {
  n += 1;
  const [f] = await sql<{ id: number }[]>`
    insert into conversations (phone, name, status, stage, current_cycle, updated_at)
    values (${`59399000${String(n).padStart(4, "0")}`}, ${nombre}, 'open', 'nuevo', 1, ${a("12:00", "31")}) returning id`;
  return Number(f.id);
}
async function mensaje(id: number, quien: "customer" | "bot" | "owner" | "advisor", texto: string, cuando: Date) {
  await sql`
    insert into messages (conversation_id, role, direction, author_kind, content, cycle, created_at)
    values (${id}, ${quien === "customer" ? "user" : "assistant"}, ${quien === "customer" ? "inbound" : "outbound"}, ${quien}, ${texto}, 1, ${cuando})`;
}
async function alerta(id: number, tipo: string, cuando: Date) {
  await sql`
    insert into bot_alerts (conversation_id, cycle, type, priority, summary, exact_reason, suggested_action, dedupe_key, created_at)
    values (${id}, 1, ${tipo}, 'high', 's', 'r', 'a', ${`${id}:${tipo}`}, ${cuando})`;
}
async function elDel1581(): Promise<number> {
  const id = await chat("Marco Vera");
  await mensaje(id, "customer", "215/75R17.5", a("10:00"));
  await mensaje(id, "bot", "Claro, un asesor ya se la está revisando para ayudarle.", a("10:01"));
  return id;
}

beforeAll(async () => {
  await ensureSchema();
  await sql`update follow_up_policies set timezone = 'America/Guayaquil', business_hours = ${sql.json({
    1: { open: "08:00", close: "18:00" }, 2: { open: "08:00", close: "18:00" }, 3: { open: "08:00", close: "18:00" },
    4: { open: "08:00", close: "18:00" }, 5: { open: "08:00", close: "18:00" }, 6: { open: "08:00", close: "14:00" },
  })} where policy_key = 'default'`;
  await app.guardarSuscripcion({
    userId: "manuel", userName: "Manuel", advisorPhone: null,
    suscripcion: { endpoint: "https://push.example.test/manuel", keys: { p256dh: "p".repeat(40), auth: "a".repeat(16) } },
  });
  app._usarTransportePush(async (_s, cuerpo) => { pushes.push(JSON.parse(cuerpo)); });
}, 60_000);
beforeEach(async () => {
  pushes = [];
  vi.mocked(wa.sendAdvisorText).mockClear();
  vi.mocked(wa.sendAdvisorTemplate).mockClear();
  await sql`delete from avisos_a_soporte`;
  await sql`delete from conversations`;
});

describe("el cliente espera a un asesor", () => {
  it("a la hora suena la app de Manuel, una sola vez, con el chat y lo que escribió", async () => {
    const id = await elDel1581();
    expect(await avisarCasosSinAsesor(a("10:50"))).toEqual([]);
    expect(await avisarCasosSinAsesor(a("11:05"))).toEqual([id]);
    expect(pushes).toHaveLength(1);
    expect(pushes[0].titulo).toBe("⏰ Un cliente espera a un asesor");
    expect(pushes[0].cuerpo).toContain("Marco Vera espera desde las 10:01 y nadie le ha escrito");
    expect(pushes[0].cuerpo).toContain("«215/75R17.5»");
    expect(pushes[0].ruta).toBe(`#/ticket/${id}`);
    // Ni a la vuelta siguiente, ni en dos vueltas a la vez, ni al otro día.
    await Promise.all([avisarCasosSinAsesor(a("11:20")), avisarCasosSinAsesor(a("11:20"))]);
    await mensaje(id, "bot", "Un asesor ya se la está revisando.", a("09:00", "18"));
    expect(await avisarCasosSinAsesor(a("10:30", "18"))).toEqual([]);
    expect(pushes).toHaveLength(1);
    expect(wa.sendAdvisorText).not.toHaveBeenCalled();
    expect(wa.sendAdvisorTemplate).not.toHaveBeenCalled();
    expect(await sql`select clase, push_enviados, whatsapp from avisos_a_soporte`)
      .toMatchObject([{ clase: "caso_sin_asesor", push_enviados: 1, whatsapp: "solo_app" }]);
  });

  it("también por la alerta sola, sin la frase en el chat", async () => {
    const id = await chat("Ana");
    await mensaje(id, "customer", "Quiero hablar con una persona", a("10:00"));
    await mensaje(id, "bot", "Con gusto le ayudo.", a("10:01"));
    await alerta(id, "human_requested", a("10:01"));
    expect(await avisarCasosSinAsesor(a("11:05"))).toEqual([id]);
  });

  it.each(["owner", "advisor"] as const)("si una persona contestó (%s), no suena", async (quien) => {
    const id = await elDel1581();
    await alerta(id, "caso_sin_resolver", a("10:01"));
    await mensaje(id, quien, "Buenos días, esa la tengo en 180", a("10:40"));
    expect(await avisarCasosSinAsesor(a("11:30"))).toEqual([]);
  });

  it("si contestaron y el bot vuelve a pasar el caso, sí suena otra vez", async () => {
    const id = await elDel1581();
    await avisarCasosSinAsesor(a("11:05"));
    await mensaje(id, "advisor", "Buenos días", a("11:30"));
    await mensaje(id, "bot", "Se lo consulto y le confirmo.", a("14:00"));
    expect(await avisarCasosSinAsesor(a("15:05"))).toEqual([id]);
    expect(pushes).toHaveLength(2);
  });

  it("no suena si salió la cotización, si se resolvió la alerta o si el chat se cerró", async () => {
    const cotizado = await elDel1581();
    await sql`insert into quotes (conversation_id, items, subtotal, tax, total, created_at) values (${cotizado}, '[]'::jsonb, 1, 0, 1, ${a("10:30")})`;
    const resuelto = await elDel1581();
    await alerta(resuelto, "caso_sin_resolver", a("10:01"));
    await sql`update bot_alerts set status = 'resolved', resolved_at = ${a("10:20")} where conversation_id = ${resuelto}`;
    const cerrado = await elDel1581();
    await sql`update conversations set status = 'closed' where id = ${cerrado}`;
    expect(await avisarCasosSinAsesor(a("11:30"))).toEqual([]);
  });

  it("de noche no suena; suena una hora después de abrir", async () => {
    const id = await chat("Luis");
    await mensaje(id, "bot", "Se lo consulto y le confirmo.", a("20:00"));
    expect(await avisarCasosSinAsesor(a("21:30"))).toEqual([]);
    expect(await avisarCasosSinAsesor(a("08:30", "18"))).toEqual([]);
    expect(await avisarCasosSinAsesor(a("09:05", "18"))).toEqual([id]);
    expect(pushes[0].cuerpo).toMatch(/desde el jueves 17 a las 20:00/);
  });

  it("los casos de hace más de dos días no salen al desplegar", async () => {
    await elDel1581();
    expect(await avisarCasosSinAsesor(a("10:30", "21"))).toEqual([]);
  });

  it("más de tres a la vez: un solo aviso que los nombra", async () => {
    for (let i = 0; i < 6; i += 1) await elDel1581();
    expect(await avisarCasosSinAsesor(a("11:05"))).toHaveLength(6);
    expect(pushes).toHaveLength(1);
    expect(pushes[0].titulo).toBe("⏰ 6 clientes esperan a un asesor");
    expect(pushes[0].cuerpo).toContain("y 2 más");
  });

  it("un «gracias» al asesor que tiene el chat no suena; una pregunta sí", async () => {
    const gracias = await chat("Rosa");
    await mensaje(gracias, "customer", "Muchas gracias", a("10:00"));
    await alerta(gracias, "cliente_sin_respuesta", a("10:00"));
    const pregunta = await chat("Pedro");
    await mensaje(pregunta, "customer", "¿Y cuánto me sale con instalación?", a("10:00"));
    await alerta(pregunta, "cliente_sin_respuesta", a("10:00"));
    expect(await avisarCasosSinAsesor(a("11:05"))).toEqual([pregunta]);
  });

  it("las frases del negocio cuentan como promesa; hablar de un asesor, no", () => {
    for (const t of [FRASE_PRECIO_SIN_STOCK, FRASE_SIN_STOCK_SIN_OPCIONES, "Se lo consulto y le confirmo.",
      "Un asesor ya se la está revisando para la *275/80R22.5*."]) expect(prometeUnAsesor(t)).toBe(true);
    for (const t of ["¿Prefiere que le ayude un asesor?", "Le dejo su cotización.", null]) expect(prometeUnAsesor(t)).toBe(false);
  });
});
