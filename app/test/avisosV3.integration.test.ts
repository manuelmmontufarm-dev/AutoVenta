import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import postgres from "postgres";

/**
 * AVISOS POR LA APP — checklist v3 de Depot (R-14…R-19, 24-dic-2026).
 *
 * Meta bloqueó el número de Depot en diciembre y los avisos automáticos a los
 * asesores por WhatsApp parecen spam. Joaquín pidió:
 *
 *  · R-14: quien tiene la app recibe TODO por la app y nada por WhatsApp; y un
 *    interruptor del dueño, apagado al llegar, «no mandar avisos por WhatsApp a
 *    nadie». Sin tocarlo, quien no tiene la app sigue recibiendo por WhatsApp.
 *  · R-15: «necesita asesor» va a los de la sucursal del cliente (sin sucursal,
 *    a todos); cuando uno entra al chat se retira del resto; si nadie entra en
 *    10 minutos, suena UNA vez más.
 *  · R-16: «tu cliente respondió» solo al asesor que le escribió.
 *  · R-17: «confirmó día» a los de esa sucursal, con día, medida y monto.
 *  · R-18: resumen de las 8:30, uno por sucursal.
 *  · R-19: cotización enviada y venta no suenan; varios mensajes seguidos del
 *    cliente suenan una vez.
 *
 * Tres asesores: Ana (app, Cumbayá), Beto (sin app, Cumbayá), Caro (app, Quito Sur).
 */
process.env.OPENAI_API_KEY ||= "test";
process.env.WHATSAPP_TOKEN ||= "test";
process.env.WHATSAPP_APP_SECRET ||= "test";
process.env.WHATSAPP_VERIFY_TOKEN ||= "test";
process.env.WHATSAPP_PHONE_ID ||= "test";

const BASE = "autoventa_avisos_v3_test";
process.env.DATABASE_URL = `postgresql://${process.env.USER}@localhost/${BASE}`;

const admin = postgres(`postgresql://${process.env.USER}@localhost/postgres`, { prepare: false, max: 1 });
await admin.unsafe(`drop database if exists ${BASE}`);
await admin.unsafe(`create database ${BASE}`);
await admin.end();

let wamid = 0;
vi.mock("../src/wa/client.js", async (importOriginal) => {
  const real = await importOriginal<typeof import("../src/wa/client.js")>();
  return {
    ...real,
    sendAdvisorText: vi.fn(async () => `wamid.TEST_${++wamid}`),
    sendAdvisorTemplate: vi.fn(async () => `wamid.PLANTILLA_${++wamid}`),
  };
});

const { sql } = await import("../src/db/client.js");
const { ensureSchema } = await import("../src/db/schema.js");
const avisos = await import("../src/services/advisorNotifications.js");
const app = await import("../src/services/avisosEnLaApp.js");
const freno = await import("../src/services/frenoDeAvisos.js");
const { olvidarAsesoresPorLocal } = await import("../src/services/asesoresPorLocal.js");
const resumen = await import("../src/services/resumenDeLaManana.js");
const { alEntrarAlChat } = await import("../src/server/rutas/avisosV3.js");
const wa = await import("../src/wa/client.js");

const ANA = "593990000001";
const BETO = "593990000002";
const CARO = "593990000003";
const TELEFONO_DE: Record<string, string> = { ana: ANA, caro: CARO };

let pushes: { endpoint: string; aviso: { titulo: string; cuerpo: string; ruta?: string; etiqueta?: string } }[] = [];
const pushesA = (quien: "ana" | "caro") => pushes.filter((p) => p.endpoint.endsWith(`/${quien}`)).map((p) => p.aviso);
const porWhatsApp = () => vi.mocked(wa.sendAdvisorText).mock.calls.map((c) => String(c[1]));

async function conversacion(local: string | null = null, extra: { nombre?: string; medida?: string } = {}): Promise<number> {
  const [fila] = await sql<{ id: number }[]>`
    insert into conversations (phone, name, status, stage, current_cycle, nearest_store, tire_size)
    values (${`5939${Math.floor(Math.random() * 1e8).toString().padStart(8, "0")}`}, ${extra.nombre ?? "Carla Mendoza"},
      'open', 'cotizacion_enviada', 1, ${local}, ${extra.medida ?? null})
    returning id
  `;
  return Number(fila.id);
}

async function mensaje(conversationId: number, de: "cliente" | "bot" | "panel" | "celular", texto: string, autor?: string): Promise<void> {
  const entrante = de === "cliente";
  await sql`
    insert into messages (conversation_id, role, content, direction, author_kind, type, metadata, cycle)
    values (${conversationId}, ${entrante ? "user" : "assistant"}, ${texto}, ${entrante ? "inbound" : "outbound"},
      ${entrante ? "customer" : de === "bot" ? "bot" : de === "panel" ? "owner" : "advisor"}, 'text',
      ${sql.json(autor ? { autor } : {})}, 1)
  `;
}

const pedirAsesor = (conversationId: number, clave: string) => avisos.notifyAdvisor({
  conversationId, cycle: 1, eventType: "human_requested", dedupeKey: clave,
  title: "Cliente pidió hablar con un asesor", reason: "Mensaje del cliente: «quiero hablar con alguien»", action: "Abrir el ticket.",
});

const filas = (clave: string) => sql<{ recipient_phone: string; channel: string; status: string; error: string | null; atendido_por: string | null }[]>`
  select recipient_phone, channel, status, error, atendido_por from advisor_notifications where dedupe_key = ${clave} order by recipient_phone
`;
const quienes = async (clave: string) => (await filas(clave)).map((f) => f.recipient_phone);
const envejecer = (clave: string, minutos: number) => sql`
  update advisor_notifications set created_at = now() - make_interval(mins => ${minutos}) where dedupe_key = ${clave}
`;

beforeAll(async () => {
  await ensureSchema();
  await sql`delete from advisors`;
  const creados = await sql<{ id: number; telefono: string }[]>`
    insert into advisors (nombre, telefono, rol, active, prioridad, ventana_hasta) values
      ('Ana', ${ANA}, 'admin', true, 1, now() + interval '12 hours'),
      ('Beto', ${BETO}, 'admin', true, 2, now() + interval '12 hours'),
      ('Caro', ${CARO}, 'admin', true, 3, now() + interval '12 hours')
    returning id, telefono
  `;
  const id = (t: string) => Number(creados.find((c) => c.telefono === t)!.id);
  await sql`
    insert into settings (key, value) values ('asesores_por_local', ${sql.json({ cumbaya: [id(ANA), id(BETO)], quito_sur: [id(CARO)] })})
    on conflict (key) do update set value = excluded.value
  `;
  olvidarAsesoresPorLocal();
  for (const [userId, nombre] of [["ana", "Ana"], ["caro", "Caro"]] as const) {
    await app.guardarSuscripcion({
      userId, userName: nombre, advisorPhone: `+${TELEFONO_DE[userId]}`,
      suscripcion: { endpoint: `https://push.example.test/${userId}`, keys: { p256dh: "p".repeat(40), auth: "a".repeat(16) } },
    });
  }
  app._usarTransportePush(async (sub, cuerpo) => { pushes.push({ endpoint: sub.endpoint, aviso: JSON.parse(cuerpo) }); });
});

beforeEach(async () => {
  pushes = [];
  vi.mocked(wa.sendAdvisorText).mockClear();
  vi.mocked(wa.sendAdvisorTemplate).mockClear();
  await sql`update advisors set ventana_hasta = now() + interval '12 hours'`;
  await freno.guardarWhatsappApagado(false);
});

describe("R-14 · con la app, todo por la app; sin la app, WhatsApp hasta que el dueño lo apague", () => {
  it("un aviso que pide actuar: Ana y Caro por la app y sin WhatsApp; Beto por WhatsApp", async () => {
    await pedirAsesor(await conversacion(), "r14:reparto");
    const porTelefono = Object.fromEntries((await filas("r14:reparto")).map((f) => [f.recipient_phone, `${f.channel}/${f.status}`]));
    expect(porTelefono).toEqual({ [ANA]: "app/sent", [BETO]: "whatsapp/sent", [CARO]: "app/sent" });
    expect(porWhatsApp()).toEqual([BETO]);
    expect(pushes.map((p) => p.endpoint).sort()).toEqual(["https://push.example.test/ana", "https://push.example.test/caro"]);
  });

  it("el interruptor nace apagado", async () => {
    await sql`delete from settings where key = 'avisos_sin_whatsapp'`;
    freno.olvidarWhatsappApagado();
    expect(await freno.whatsappApagado()).toBe(false);
  });

  it("«No mandar avisos por WhatsApp a nadie» prendido: a Beto no le sale nada por WhatsApp y queda dicho por qué", async () => {
    await freno.guardarWhatsappApagado(true, "Dueño");
    const id = await conversacion();
    const r = await pedirAsesor(id, "r14:estricto");
    expect(r.sent).toBe(true); // a Ana y Caro les llegó por la app
    expect(vi.mocked(wa.sendAdvisorText)).not.toHaveBeenCalled();
    expect(vi.mocked(wa.sendAdvisorTemplate)).not.toHaveBeenCalled();
    const beto = (await filas("r14:estricto")).find((f) => f.recipient_phone === BETO);
    expect(beto).toMatchObject({ status: "failed" });
    expect(beto?.error).toContain("Omitido");
    expect(beto?.error).toContain("apagados en Ajustes");
    // El dueño se entera de quién se quedó sin avisos, una vez por persona.
    const alertas = await sql<{ summary: string; suggested_action: string }[]>`
      select summary, suggested_action from bot_alerts where dedupe_key = ${`asesor_no_entregable:${BETO}`}
    `;
    expect(alertas).toHaveLength(1);
    expect(alertas[0].summary).toContain("Beto");
    expect(alertas[0].suggested_action).toContain("instale la app");
    // Y la puerta de las plantillas también queda cerrada (aviso de la mañana, reintentos).
    expect(await freno.plantillasSinPago()).toContain("Omitido");
    expect(await freno.textoLlegaA(BETO)).toBe(false);
  });

  it("apagado otra vez: Beto vuelve a recibir por WhatsApp", async () => {
    await pedirAsesor(await conversacion(), "r14:de-vuelta");
    expect(porWhatsApp()).toEqual([BETO]);
    expect(await freno.plantillasSinPago()).toBeNull();
  });

  it("los avisos generales (prendieron/apagaron el bot) siguen la misma regla", async () => {
    const r = await avisos.avisarAsesoresGlobal("🔴 *Bot APAGADO*\nMotivo: prueba");
    expect(r.enviados).toBe(3);
    expect(porWhatsApp()).toEqual([BETO]);
    expect(pushes).toHaveLength(2);
  });
});

describe("R-15 · «necesita asesor»: por sucursal, se retira al entrar y suena una vez más a los 10 min", () => {
  it("cliente de Cumbayá: a Ana y Beto; Caro (Quito Sur) no se entera", async () => {
    await pedirAsesor(await conversacion("Depot Tire Cumbayá"), "r15:cumbaya");
    expect(await quienes("r15:cumbaya")).toEqual([ANA, BETO]);
    expect(pushesA("caro")).toHaveLength(0);
  });

  it("cliente sin sucursal: a todos", async () => {
    await pedirAsesor(await conversacion(null), "r15:sin-local");
    expect(await quienes("r15:sin-local")).toEqual([ANA, BETO, CARO]);
  });

  it("Caro entra al chat: el aviso queda «lo atiende Caro» y a Ana se le reemplaza la notificación; a Caro no se le manda nada", async () => {
    const id = await conversacion(null);
    await pedirAsesor(id, "r15:retiro");
    const original = pushesA("ana")[0];
    pushes = [];

    alEntrarAlChat(
      { method: "POST", path: `/hub/tickets/${id}/read`, usuario: { id: "caro", nombre: "Caro", rol: "asesor" } } as never,
      {} as never,
      () => undefined,
    );
    await vi.waitFor(async () => expect((await filas("r15:retiro")).every((f) => f.atendido_por === "Caro")).toBe(true));
    await vi.waitFor(() => expect(pushesA("ana")).toHaveLength(1));

    expect(pushesA("ana")[0].titulo).toBe("✅ Ya lo atiende Caro");
    // Misma etiqueta que el aviso original: el teléfono lo reemplaza, no lo apila.
    expect(pushesA("ana")[0].etiqueta).toBe(original.etiqueta);
    expect(pushesA("caro")).toHaveLength(0);
    expect(vi.mocked(wa.sendAdvisorText)).toHaveBeenCalledTimes(1); // solo el aviso original a Beto
    const historial = await app.historialDeAvisos(ANA);
    expect(historial.find((a) => a.conversationId === id)?.atendidoPor).toBe("Caro");
  });

  it("mirar otra cosa del panel no retira nada; soporte tampoco", async () => {
    const id = await conversacion(null);
    await pedirAsesor(id, "r15:no-retira");
    alEntrarAlChat({ method: "GET", path: `/hub/tickets/${id}`, usuario: { id: "caro", nombre: "Caro", rol: "asesor" } } as never, {} as never, () => undefined);
    alEntrarAlChat({ method: "POST", path: `/hub/tickets/${id}/read` } as never, {} as never, () => undefined); // clave cruda, sin usuario
    await new Promise((r) => setTimeout(r, 150));
    expect((await filas("r15:no-retira")).every((f) => f.atendido_por === null)).toBe(true);
  });

  it("nadie entró en 10 minutos: suena UNA vez más a los mismos, y no una tercera", async () => {
    const id = await conversacion("Depot Tire Cumbayá");
    await pedirAsesor(id, "r15:reaviso");
    await envejecer("r15:reaviso", 11);
    pushes = [];
    vi.mocked(wa.sendAdvisorText).mockClear();

    expect(await avisos.reavisarPedidosSinAtender()).toBe(1);
    expect(await quienes("r15:reaviso:otra-vez")).toEqual([ANA, BETO]);
    expect(pushesA("ana")).toHaveLength(1);
    expect(pushesA("ana")[0].cuerpo).toContain("Sigue esperando");
    // Otra etiqueta: esta sí vuelve a sonar en el teléfono.
    expect(pushesA("ana")[0].etiqueta).toBe("r15:reaviso:otra-vez");
    expect(porWhatsApp()).toEqual([BETO]);

    pushes = [];
    vi.mocked(wa.sendAdvisorText).mockClear();
    await envejecer("r15:reaviso:otra-vez", 11);
    expect(await avisos.reavisarPedidosSinAtender()).toBe(0);
    expect(pushes).toHaveLength(0);
    expect(vi.mocked(wa.sendAdvisorText)).not.toHaveBeenCalled();
  });

  it("el re-aviso no gasta una plantilla: con la ventana de Beto cerrada, a él no le sale por WhatsApp", async () => {
    const id = await conversacion("Depot Tire Cumbayá");
    await pedirAsesor(id, "r15:sin-plantilla");
    await envejecer("r15:sin-plantilla", 11);
    await sql`update advisors set ventana_hasta = null where telefono = ${BETO}`;
    vi.mocked(wa.sendAdvisorText).mockClear();
    await avisos.reavisarPedidosSinAtender();
    expect(vi.mocked(wa.sendAdvisorText)).not.toHaveBeenCalled();
    expect(vi.mocked(wa.sendAdvisorTemplate)).not.toHaveBeenCalled();
    expect(pushesA("ana").some((a) => a.etiqueta === "r15:sin-plantilla:otra-vez")).toBe(true);
  });

  it("no hay re-aviso si: aún no pasan 10 min, alguien entró, alguien ya le escribió, el chat se cerró o pasó más de una hora", async () => {
    const reciente = await conversacion(null);
    await pedirAsesor(reciente, "r15:reciente");
    await envejecer("r15:reciente", 9);

    const atendido = await conversacion(null);
    await pedirAsesor(atendido, "r15:atendido");
    await avisos.retirarAvisoDeAsesor({ conversationId: atendido, quien: "Ana", telefonoDeQuien: ANA });
    await envejecer("r15:atendido", 11);

    const contestado = await conversacion(null);
    await pedirAsesor(contestado, "r15:contestado");
    await envejecer("r15:contestado", 11);
    await mensaje(contestado, "celular", "Hola, le ayudo");

    const cerrado = await conversacion(null);
    await pedirAsesor(cerrado, "r15:cerrado");
    await envejecer("r15:cerrado", 11);
    await sql`update conversations set status = 'closed' where id = ${cerrado}`;

    const viejo = await conversacion(null);
    await pedirAsesor(viejo, "r15:viejo");
    await envejecer("r15:viejo", 61);

    pushes = [];
    expect(await avisos.reavisarPedidosSinAtender()).toBe(0);
    expect(pushes).toHaveLength(0);
  });

  it("un mensaje del BOT después del aviso no cuenta como «alguien le escribió»", async () => {
    const id = await conversacion(null);
    await pedirAsesor(id, "r15:solo-bot");
    await envejecer("r15:solo-bot", 11);
    await mensaje(id, "bot", "Un asesor le escribe en un momento.");
    expect(await avisos.reavisarPedidosSinAtender()).toBe(1);
  });
});

describe("R-16 y R-19 · «tu cliente respondió»: solo a quien le escribió, y una vez por ráfaga", () => {
  it("Ana le escribió desde el panel y el cliente contesta: le llega solo a Ana", async () => {
    const id = await conversacion(null);
    await mensaje(id, "bot", "Le paso la cotización.");
    await mensaje(id, "panel", "Hola Carla, soy Ana. ¿Le separo las llantas?", "Ana");
    await mensaje(id, "cliente", "Sí, por favor");

    const r = await avisos.avisarClienteRespondio(id);
    expect(r.sent).toBe(true);
    const [fila] = await sql<{ recipient_phone: string; event_type: string; channel: string }[]>`
      select recipient_phone, event_type, channel from advisor_notifications where conversation_id = ${id}
    `;
    expect(fila).toMatchObject({ recipient_phone: ANA, event_type: "cliente_respondio", channel: "app" });
    expect(pushesA("ana")).toHaveLength(1);
    expect(pushesA("ana")[0].titulo).toBe("💬 TU CLIENTE RESPONDIÓ");
    expect(pushesA("ana")[0].cuerpo).toBe("Escribió: «Sí, por favor» · Carla Mendoza");
    expect(pushesA("caro")).toHaveLength(0);
    expect(vi.mocked(wa.sendAdvisorText)).not.toHaveBeenCalled();
  });

  it("tres mensajes seguidos del cliente suenan una sola vez", async () => {
    const id = await conversacion(null);
    await mensaje(id, "panel", "¿Para qué día le agendo?", "Caro");
    for (const texto of ["hola", "el sábado", "en la mañana"]) {
      await mensaje(id, "cliente", texto);
      await avisos.avisarClienteRespondio(id);
    }
    expect(pushesA("caro")).toHaveLength(1);
    expect(await sql`select 1 from advisor_notifications where conversation_id = ${id}`).toHaveLength(1);
  });

  it("si el asesor vuelve a escribir y el cliente vuelve a contestar, suena otra vez", async () => {
    const id = await conversacion(null);
    await mensaje(id, "panel", "¿Le separo las llantas?", "Caro");
    await mensaje(id, "cliente", "déjeme ver");
    await avisos.avisarClienteRespondio(id);
    await mensaje(id, "panel", "Claro, quedo atenta.", "Caro");
    await mensaje(id, "cliente", "ya, sí las quiero");
    await avisos.avisarClienteRespondio(id);
    expect(pushesA("caro")).toHaveLength(2);
  });

  it("quien no tiene la app (Beto) lo recibe por WhatsApp, y solo él", async () => {
    const id = await conversacion(null);
    await mensaje(id, "panel", "Buenas tardes, le saluda Beto.", "Beto");
    await mensaje(id, "cliente", "buenas");
    expect((await avisos.avisarClienteRespondio(id)).sent).toBe(true);
    expect(porWhatsApp()).toEqual([BETO]);
    expect(pushes).toHaveLength(0);
  });

  it("no avisa si lo último lo dijo el bot, si escribieron desde el celular del local (sin nombre) o si la respuesta es vieja", async () => {
    const delBot = await conversacion(null);
    await mensaje(delBot, "panel", "Le escribe Ana.", "Ana");
    await mensaje(delBot, "bot", "¿Le ayudo con algo más?");
    await mensaje(delBot, "cliente", "no gracias");
    expect((await avisos.avisarClienteRespondio(delBot)).sent).toBe(false);

    const delCelular = await conversacion(null);
    await mensaje(delCelular, "celular", "Le escribo del local.");
    await mensaje(delCelular, "cliente", "ok");
    expect((await avisos.avisarClienteRespondio(delCelular)).sent).toBe(false);

    const vieja = await conversacion(null);
    await mensaje(vieja, "panel", "Le escribe Ana.", "Ana");
    await mensaje(vieja, "cliente", "ok");
    expect((await avisos.avisarClienteRespondio(vieja, new Date(Date.now() + 6 * 60_000))).sent).toBe(false);

    expect(pushes).toHaveLength(0);
    expect(vi.mocked(wa.sendAdvisorText)).not.toHaveBeenCalled();
  });
});

describe("R-17 · «confirmó día»: a los de esa sucursal, con día, medida y monto", () => {
  it("visita en Quito Sur: solo Caro, y la notificación trae el día, la medida y el monto", async () => {
    const id = await conversacion("Depot Tire Quito Sur", { medida: "205/55R16" });
    await avisos.notifyAdvisor({
      conversationId: id, cycle: 1, eventType: "visita_comprometida", dedupeKey: "r17:visita",
      title: "Cliente dijo cuándo viene: sábado 26 de diciembre", reason: "Escribió: «voy el sábado»", action: "Sigue esta conversación.",
      details: ["📏 205/55R16", "💵 Cotizado: $320.00", "🏬 Depot Tire Quito Sur"],
    });
    expect(await quienes("r17:visita")).toEqual([CARO]);
    expect(pushesA("caro")).toHaveLength(1);
    const { titulo, cuerpo } = pushesA("caro")[0];
    expect(titulo).toBe("📅 CONFIRMÓ VISITA");
    expect(cuerpo).toContain("sábado 26 de diciembre");
    expect(cuerpo).toContain("205/55R16");
    expect(cuerpo).toContain("$320.00");
    expect(cuerpo).toContain("Carla Mendoza");
    expect(pushesA("ana")).toHaveLength(0);
    expect(vi.mocked(wa.sendAdvisorText)).not.toHaveBeenCalled();
  });
});

describe("R-18 · el resumen de las 8:30, uno por sucursal", () => {
  // Jueves 24-dic-2026, 08:35 en Guayaquil (UTC-5).
  const AHORA = new Date("2026-12-24T13:35:00.000Z");
  const cotizar = (conversationId: number, total: number) => sql`
    insert into quotes (conversation_id, items, subtotal, tax, total, cycle, created_at)
    values (${conversationId}, '[]'::jsonb, ${total}, 0, ${total}, 1, ${AHORA}::timestamptz - interval '1 day')
  `;

  beforeAll(async () => {
    await sql`update conversations set status = 'closed'`; // lo de las pruebas de arriba no entra al resumen
    const hoyCumbaya = await conversacion("Depot Tire Cumbayá", { nombre: "Diego Paz", medida: "205/55R16" });
    await sql`update conversations set visit_date = ${AHORA}::timestamptz + interval '6 hours', visit_time_label = 'en la tarde' where id = ${hoyCumbaya}`;
    await cotizar(hoyCumbaya, 320);
    await mensaje(hoyCumbaya, "panel", "Lo esperamos hoy.", "Ana");

    const podriaQuitoSur = await conversacion("Depot Tire Quito Sur", { nombre: "Elena Ruiz", medida: "185/65R15" });
    await cotizar(podriaQuitoSur, 240);

    const sinLocal = await conversacion(null, { nombre: "Fabio Mora", medida: "265/70R17" });
    await cotizar(sinLocal, 780);

    const sinCotizacion = await conversacion("Depot Tire Cumbayá", { nombre: "No Entra" });
    await mensaje(sinCotizacion, "cliente", "hola");

    const mananaNo = await conversacion("Depot Tire Cumbayá", { nombre: "Viene Otro Día" });
    await sql`update conversations set visit_date = ${AHORA}::timestamptz + interval '3 days' where id = ${mananaNo}`;
    await cotizar(mananaNo, 100);
  });

  it("antes de las 8:30 no sale; a las 8:35 sale una vez; después ya no", async () => {
    expect(await resumen.enviarResumenDeLaManana({ ahora: new Date("2026-12-24T13:20:00.000Z") })).toBeNull();
    expect(pushes).toHaveLength(0);

    const r = await resumen.enviarResumenDeLaManana({ ahora: AHORA });
    expect(r?.sucursales.map((s) => [s.local, s.vienenHoy, s.podrianVenir, s.sinIntentos])).toEqual([
      ["Cumbayá", 1, 1, 1],
      ["Quito Sur", 0, 2, 2],
    ]);

    // Ana (Cumbayá) y Caro (Quito Sur) reciben cada una SU sucursal; Beto no tiene la app.
    expect(pushesA("ana")).toHaveLength(1);
    expect(pushesA("ana")[0].titulo).toBe("☀️ Hoy en Cumbayá");
    expect(pushesA("ana")[0].cuerpo).toBe("Vienen hoy 1: Diego Paz (205/55R16 · $320 · en la tarde) · Podrían venir 1: Fabio Mora · 1 con 0 intentos");
    expect(pushesA("caro")).toHaveLength(1);
    expect(pushesA("caro")[0].titulo).toBe("☀️ Hoy en Quito Sur");
    expect(pushesA("caro")[0].cuerpo).toBe("Hoy nadie confirmó visita · Podrían venir 2: Fabio Mora, Elena Ruiz · 2 con 0 intentos");
    // Es por la app y nada más.
    expect(vi.mocked(wa.sendAdvisorText)).not.toHaveBeenCalled();
    expect(vi.mocked(wa.sendAdvisorTemplate)).not.toHaveBeenCalled();

    pushes = [];
    expect(await resumen.enviarResumenDeLaManana({ ahora: new Date(AHORA.getTime() + 20 * 60_000) })).toBeNull();
    expect(pushes).toHaveLength(0);
  });

  it("lo que ve el panel: quién viene hoy y quién podría venir, sin los que no tienen cotización ni los de otro día", async () => {
    const sucursales = await resumen.leerResumenDeLaManana(AHORA);
    const nombres = sucursales.flatMap((s) => [...s.vienenHoy, ...s.podrianVenir].map((c) => c.cliente));
    expect(new Set(nombres)).toEqual(new Set(["Diego Paz", "Elena Ruiz", "Fabio Mora"]));
    expect(sucursales[0].vienenHoy[0]).toMatchObject({ cliente: "Diego Paz", medida: "205/55R16", monto: 320, hora: "en la tarde", intentos: 1 });
  });

  it("apagado en Ajustes, no sale", async () => {
    await resumen.saveResumenManana({ activo: false, hora: "08:30" });
    await sql`delete from settings where key = 'resumen_manana_ultimo'`;
    expect(await resumen.enviarResumenDeLaManana({ ahora: AHORA })).toBeNull();
    await resumen.saveResumenManana({ activo: true, hora: "08:30" });
  });
});
