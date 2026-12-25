/** Neumo de punta a punta contra Postgres, con el modelo de mentira: solo se inventa lo que contesta la IA. */
import type { Server } from "node:http";
import express from "express";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import postgres from "postgres";

for (const k of ["OPENAI_API_KEY", "ANTHROPIC_API_KEY", "WHATSAPP_TOKEN", "WHATSAPP_APP_SECRET", "WHATSAPP_VERIFY_TOKEN", "WHATSAPP_PHONE_ID"]) process.env[k] ||= "test";
Object.assign(process.env, { NODE_ENV: "test", NEGOCIO: "depot", ADMIN_KEY: "clave-admin", LABORATORIO_KEY: "clave-lab", DIRECT_SALES_ROUTES_ENABLED: "true" });
delete process.env.CONTIFICO_API_KEY;
const BASE = `autoventa_neumo_${process.pid}`;
process.env.DATABASE_URL = `postgresql://manue@localhost/${BASE}`;
const enPostgres = async (q: string) => { const a = postgres("postgresql://manue@localhost/postgres", { prepare: false, max: 1 }); await a.unsafe(q); await a.end(); };
await enPostgres(`drop database if exists ${BASE}`);
await enPostgres(`create database ${BASE}`);

const ia = { contestar: {} as Record<string, (usuario: string, sistema: string) => unknown>, pedidos: [] as Array<{ nombre: string; model: string; usuario: string; sistema: string; opciones: any }> };
vi.mock("../src/agent/chat.js", async (original) => ({
  ...(await original<typeof import("../src/agent/chat.js")>()),
  completarChat: async (_o: unknown, p: any, opciones: any) => {
    const nombre = p.response_format?.json_schema?.name, [sistema, usuario] = p.messages.map((m: any) => m.content);
    ia.pedidos.push({ nombre, model: p.model, usuario, sistema, opciones });
    if (!ia.contestar[nombre]) throw new Error(`sin respuesta para ${nombre}`);
    return { model: p.model, choices: [{ message: { content: JSON.stringify(ia.contestar[nombre](usuario, sistema)) } }], usage: { prompt_tokens: 1000, completion_tokens: 200 } };
  },
}));

const { sql } = await import("../src/db/client.js");
const { ensureSchema } = await import("../src/db/schema.js");
const { createAdminRouter } = await import("../src/server/admin.js");
const { brazoDe, esTestigo } = await import("../src/domain/neumo.js");
const { ponerPlan, planDeNeumo } = await import("../src/domain/neumoPlan.js");
const { anotarExposicion, planAlDia } = await import("../src/services/neumoPlan.js");
const neumo = await import("../src/services/neumo.js");
const { updateConversationFacts } = await import("../src/services/conversations.js");
const { scheduleConversationFollowUps, getFollowUpPolicy } = await import("../src/services/followUps.js");
const { tryDirectSalesRoute } = await import("../src/services/directSalesRoutes.js");
const { conElTelefonoDelTurno } = await import("../src/services/temporadaDelTurno.js");
const { politica } = await import("../src/negocio/politica.js");

let server: Server, url: string, serie = 0;
const telefono = (cumple: (t: string) => boolean = (t) => !esTestigo(t)) => { let t; do t = `59397${String(1_000_000 + (serie += 1))}`; while (!cumple(t)); return t; };
const chat = async (phone = telefono(), extra: Record<string, unknown> = {}) =>
  (await sql<{ id: number }[]>`insert into conversations ${sql({ phone, name: "Rosario Quishpe", ...extra } as never)} returning id::int as id`)[0].id;
const mensaje = (id: number, quien: "cliente" | "bot", content: string, hace: string) => sql`
  insert into messages (conversation_id, role, direction, author_kind, content, created_at)
  values (${id}, ${quien === "cliente" ? "user" : "assistant"}, ${quien === "cliente" ? "inbound" : "outbound"}, ${quien === "cliente" ? "customer" : "bot"}, ${content}, now() - ${hace}::interval)`;
async function prueba(id: string, o: Record<string, unknown> = {}) {
  await sql`insert into neumo_pruebas ${sql({ id, palanca: "invitacion", valor_nuevo: sql.json(""), valor_control: sql.json(null), mide: "visita", hipotesis: "h", porque: "p", autor: "t",
    base: 0.15, efecto: 0.1, por_brazo: 100, hasta: new Date(Date.now() + 5e9), ...o } as never)}`;
  await planAlDia(true);
}
/** `n` chats expuestos hace 5 días en ese grupo; los primeros `exitos` dieron día una hora después. */
const expuestos = (p: string, brazo: string, n: number, exitos: number) => sql`
  with c as (insert into conversations (phone, name) select ${`${p}${brazo}`} || i, 'x' from generate_series(1, ${n}::int) i returning id),
  o as (select id, row_number() over () as i from c),
  e as (insert into neumo_exposiciones (prueba_id, conversation_id, brazo, desde, created_at) select ${p}, id, ${brazo}, now() - interval '5 days', now() - interval '5 days' from o)
  insert into funnel_events (conversation_id, type, created_at) select id, 'visita_dada', now() - interval '5 days' + interval '1 hour' from o where i <= ${exitos}::int`;
const cerrada = async (id: string) => (await sql`select estado, desenlace, aprendizaje from neumo_pruebas where id = ${id}`)[0];

beforeAll(async () => {
  await ensureSchema();
  const app = express();
  app.use(express.json());
  app.use("/api", createAdminRouter());
  await new Promise<void>((ok) => { server = app.listen(0, "127.0.0.1", ok); });
  url = `http://127.0.0.1:${(server.address() as { port: number }).port}/api`;
});
beforeEach(async () => {
  await sql`truncate conversations, neumo_pruebas, neumo_hallazgos, neumo_diario, neumo_gasto restart identity cascade`;
  await sql`delete from settings where key like 'neumo%'`;
  ia.contestar = {}; ia.pedidos = [];
  await planAlDia(true);
});
afterAll(async () => {
  ponerPlan(null);
  await new Promise((ok) => server?.close(ok));
  await sql.end();
  await enPostgres(`drop database if exists ${BASE}`);
});

describe("medir y decidir", () => {
  it("cuando gana, lo reciben todos sin publicar código, y la siguiente prueba parte de ahí", async () => {
    await prueba("g");
    await expuestos("g", "nuevo", 100, 35); await expuestos("g", "control", 100, 12);
    await neumo.medirPruebas();
    expect(await cerrada("g")).toMatchObject({ estado: "cerrada", desenlace: "gana_nuevo", aprendizaje: expect.stringContaining("35 de cada 100") });
    expect(planDeNeumo()).toMatchObject({ vigentes: { invitacion: "" }, pruebas: [] });
    expect(await sql`select 1 from audit_events where actor = 'neumo' and entity_id = 'g'`).toHaveLength(1);
  });
  it("si hace daño la corta y nadie se queda con lo nuevo", async () => {
    await prueba("d");
    await expuestos("d", "nuevo", 50, 1); await expuestos("d", "control", 50, 18);
    await neumo.medirPruebas();
    expect(await cerrada("d")).toMatchObject({ desenlace: "frenada" });
    expect(planDeNeumo().vigentes).toEqual({});
  });
  it("si vende igual pero molesta a más clientes, también la corta", async () => {
    await prueba("m");
    await expuestos("m", "nuevo", 60, 9); await expuestos("m", "control", 60, 9);
    await sql`update conversations set opted_out_at = now() where phone like 'mnuevo%' and right(phone, 1) in ('1', '2', '3')`;
    await neumo.medirPruebas();
    expect(await cerrada("m")).toMatchObject({ desenlace: "frenada", aprendizaje: expect.stringContaining("molestaban") });
  });
  it("no cuenta a los que todavía pueden contestar, ni a los que escribieron antes de llegar, ni al equipo", async () => {
    await prueba("e");
    const nuevo = async (hace: string, desde = hace) => {
      const id = await chat();
      await sql`insert into neumo_exposiciones (prueba_id, conversation_id, brazo, desde, created_at) values ('e', ${id}, 'nuevo', now() - ${desde}::interval, now() - ${hace}::interval)`;
      return id;
    };
    await nuevo("5 days"); await nuevo("1 hour");
    await mensaje(await nuevo("4 days", "5 days"), "cliente", "ya volví", "108 hours");
    const asesor = await nuevo("5 days");
    await sql`insert into advisors (nombre, telefono) select 'A', phone from conversations where id = ${asesor}`;
    const m = await neumo.medir({ id: "e", mide: "visita" });
    expect(m.principal.nuevo).toEqual({ n: 1, exitos: 0 });
    expect(m.esperando).toBe(1);
    await sql`delete from advisors where nombre = 'A'`;
  });
  it("con WhatsApp caído el plazo de las pruebas no corre", async () => {
    await prueba("w");
    const hasta = async () => (await sql<{ hasta: Date }[]>`select hasta from neumo_pruebas where id = 'w'`)[0].hasta.getTime();
    const antes = await hasta();
    await neumo.medirPruebas();
    expect(await hasta() - antes).toBe(3_600_000);
    await mensaje(await chat(), "cliente", "hola", "1 hour");
    await neumo.medirPruebas();
    expect(await hasta() - antes).toBe(3_600_000);
  });
});

describe("quién entra a una prueba", () => {
  it("se anota a los dos grupos una sola vez, y al testigo nunca", async () => {
    await prueba("x");
    const tels = [telefono((t) => brazoDe(t, "x") === "nuevo"), telefono((t) => brazoDe(t, "x") === "control"), telefono(esTestigo)];
    for (const t of tels) { const id = await chat(t); await anotarExposicion("invitacion", id, t); await anotarExposicion("invitacion", id, t); }
    expect((await sql`select brazo from neumo_exposiciones order by brazo`).map((f) => f.brazo)).toEqual(["control", "nuevo"]);
  });
  it("dar el día queda como hecho con su hora", async () => {
    const id = await chat();
    await updateConversationFacts(id, { nearestStore: "Quito Sur" });
    expect(await sql`select 1 from funnel_events where type = 'visita_dada'`).toHaveLength(0);
    await updateConversationFacts(id, { visitDate: new Date() });
    await updateConversationFacts(id, { visitDate: new Date(Date.now() + 86_400_000) }); // moverla no es darla otra vez
    expect(await sql`select 1 from funnel_events where type = 'visita_dada' and conversation_id = ${id}`).toHaveLength(1);
  });
  it("quien ya dio su día no entra a una prueba que busca que lo dé", async () => {
    await prueba("x"); await prueba("s", { palanca: "pedido_medida", mide: "cotiza" });
    const tel = telefono(), id = await chat(tel, { visit_date: new Date(Date.now() + 86_400_000) });
    await anotarExposicion("invitacion", id, tel); await anotarExposicion("pedido_medida", id, tel);
    expect((await sql`select prueba_id from neumo_exposiciones`).map((f) => f.prueba_id)).toEqual(["s"]);
  });
  it("la espera del recordatorio cambia solo para el grupo nuevo, y cerrar la prueba no reprograma nada", async () => {
    await prueba("h", { palanca: "hora_seguimiento", valor_nuevo: sql.json(360) });
    const ahora = new Date("2026-12-22T15:00:00Z"); // martes, 10 de la mañana en Quito
    const agendar = async (b: "nuevo" | "control") => {
      const id = await chat(telefono((t) => brazoDe(t, "h") === b), { stage: "cotizacion_enviada", last_customer_message_at: ahora, last_assistant_message_at: ahora });
      await sql`insert into messages (conversation_id, role, direction, author_kind, content, created_at) values (${id}, 'user', 'inbound', 'customer', '205/55R16', ${ahora})`;
      await scheduleConversationFollowUps(id, ahora);
      return id;
    };
    const cuando = async (id: number) => (await sql<{ due_at: Date }[]>`select due_at from follow_up_jobs where conversation_id = ${id} and type = 'in_window_first'`).map((j) => (j.due_at.getTime() - ahora.getTime()) / 60_000);
    const nuevo = await agendar("nuevo"), control = await agendar("control");
    const { firstDelayMinutes } = await getFollowUpPolicy();
    expect(await cuando(control)).toEqual([firstDelayMinutes]);
    expect(await cuando(nuevo)).toEqual([360]);
    // Los dos entran en el mismo momento: cuando el primero de los dos recordatorios podría salir.
    const e = await sql<{ t: Date }[]>`select created_at as t from neumo_exposiciones`;
    expect(e.map((x) => (x.t.getTime() - ahora.getTime()) / 60_000)).toEqual([firstDelayMinutes, firstDelayMinutes]);
    await sql`update neumo_pruebas set estado = 'cerrada'`; await planAlDia(true);
    await scheduleConversationFollowUps(nuevo, ahora);
    expect(await cuando(nuevo)).toEqual([360]);
  });
  it("si de noche los dos recordatorios caen a la misma hora, el cliente no cuenta para la prueba", async () => {
    await prueba("h", { palanca: "hora_seguimiento", valor_nuevo: sql.json(1200) });
    const noche = new Date("2026-12-23T04:41:00Z"); // martes, 23:41 en Quito
    const salidas: number[] = [];
    for (const b of ["nuevo", "control"] as const) {
      const id = await chat(telefono((t) => brazoDe(t, "h") === b), { stage: "cotizacion_enviada", last_customer_message_at: noche, last_assistant_message_at: noche });
      await sql`insert into messages (conversation_id, role, direction, author_kind, content, created_at) values (${id}, 'user', 'inbound', 'customer', '205/55R16', ${noche})`;
      await scheduleConversationFollowUps(id, noche);
      salidas.push((await sql<{ due_at: Date }[]>`select due_at from follow_up_jobs where conversation_id = ${id} and type = 'in_window_first'`)[0]!.due_at.getTime());
    }
    expect(salidas[0]).toBe(salidas[1]);
    expect(await sql`select 1 from neumo_exposiciones`).toHaveLength(0);
  });
  it("al que ya eligió local le pide el día con el motivo de su grupo, y cuentan los dos", async () => {
    await prueba("m", { palanca: "motivo_dia", valor_nuevo: sql.json("Así el asesor ya sabe que viene.") });
    const textos: Record<string, string> = {};
    for (const b of ["nuevo", "control"] as const) {
      const tel = telefono((t) => brazoDe(t, "m") === b);
      const id = await chat(tel, { stage: "cotizacion_enviada", nearest_store: "Depot Tire Quito Sur" });
      await sql`insert into quotes (conversation_id, items, subtotal, tax, total) values (${id}, '[]', 1, 0, 1)`;
      const conversation = { id, stage: "cotizacion_enviada", current_cycle: 1 } as never;
      textos[b] = (await conElTelefonoDelTurno(tel, () => tryDirectSalesRoute({ conversation, customerPhone: tel, explicitStore: { store: "Depot Tire Quito Sur" } as never }, "Quito Sur"))) ?? "";
    }
    expect(textos.nuevo).toContain("¿Qué día cree que puede pasar? Así el asesor ya sabe que viene. 📅");
    expect(textos.control).toContain("Le aviso al asesor");
    expect(await sql`select 1 from neumo_exposiciones where prueba_id = 'm'`).toHaveLength(2);
  });
});

describe("leer los chats", () => {
  const lectura = (o = {}) => ({ nota: 2, resumen: "Preguntó por una medida", grave: true, tipo_error: "no_contesto", que_paso: "No contestó la garantía", cita: "¿A cuál local le queda mejor ir?", oportunidad: "", ...o });
  it("lee los terminados una vez, sin nombre ni teléfono, y no acepta un error que no está en el chat", async () => {
    const real = await chat(), inventado = await chat(), vivo = await chat();
    for (const id of [real, inventado]) { await mensaje(id, "cliente", "Soy Rosario, ¿tiene garantía? 0998765432", "6 hours"); await mensaje(id, "bot", id === real ? "¿A cuál local le queda mejor ir? 📍" : "Sí, claro.", "5 hours"); }
    await mensaje(vivo, "cliente", "hola", "2 hours"); await mensaje(vivo, "bot", "Buenas", "1 hour");
    ia.contestar.lectura = () => lectura();
    expect(await neumo.leerChats()).toEqual({ leidos: 2, pendientes: 0 });
    expect(await sql`select conversation_id::int as id, grave from neumo_revisiones order by 1`).toEqual([{ id: real, grave: true }, { id: inventado, grave: false }]);
    expect(JSON.stringify(ia.pedidos)).not.toMatch(/Rosario|0998765432/);
    expect(ia.pedidos.every((p) => p.opciones.sinRespaldo && p.model === "claude-haiku-5-5")).toBe(true);
    expect((await neumo.leerChats()).leidos).toBe(0);
    await mensaje(real, "cliente", "¿sigue ahí?", "4 hours");
    expect((await neumo.leerChats()).leidos).toBe(1);
    // Su gasto va aparte de lo que se le cobra al cliente.
    expect(await sql`select 1 from ai_runs`).toHaveLength(0);
    expect((await sql`select llamadas from neumo_gasto`)[0].llamadas).toBe(3);
  });
  it("una respuesta que falló después de pensar también cuenta para el tope; una que el servidor no atendió, no", async () => {
    const id = await chat(); await mensaje(id, "cliente", "hola", "6 hours"); await mensaje(id, "bot", "Buenas", "5 hours");
    const gastado = async () => (await sql<{ usd: number }[]>`select coalesce(sum(usd), 0)::float8 as usd from neumo_gasto`)[0]!.usd;
    ia.contestar.lectura = () => { throw Object.assign(new Error("ocupado"), { status: 529 }); };
    await neumo.leerChats();
    expect(await gastado()).toBe(0);
    ia.contestar.lectura = () => { throw new Error("truncated_response"); };
    await neumo.leerChats();
    expect(await gastado()).toBeGreaterThan(0.005);
  });
  it("al llegar al tope del día deja de pensar", async () => {
    const id = await chat(); await mensaje(id, "cliente", "hola", "6 hours"); await mensaje(id, "bot", "Buenas", "5 hours");
    ia.contestar.lectura = () => lectura();
    await sql`insert into neumo_gasto (dia, bolsa, usd) values ((now() at time zone 'America/Guayaquil')::date, 'trabajo', ${neumo.TOPE_USD.trabajo})`;
    expect(await neumo.leerChats()).toEqual({ leidos: 0, pendientes: 1 });
    expect(ia.pedidos).toHaveLength(0);
  });
});

describe("el latido", () => {
  const NOCHE = new Date("2026-12-24T03:30:00Z");
  async function leidos(n: number) {
    for (let i = 0; i < n; i += 1) {
      const id = await chat();
      await sql`insert into neumo_revisiones (conversation_id, hasta_mensaje, nota, resumen, grave, tipo_error, que_paso, cita) values (${id}, 1, 3, 'r', ${i < 3}, 'no_contesto', 'No contestó', 'x')`;
    }
    return (await sql<{ id: number }[]>`select conversation_id::int as id from neumo_revisiones where grave order by 1`).map((x) => x.id);
  }
  it("nace, arranca sus primeras pruebas sin gastar IA y late una vez por hora", async () => {
    expect(await neumo.latido(NOCHE)).toEqual({ latio: true });
    expect((await neumo.latido(NOCHE)).latio).toBe(false);
    expect(ia.pedidos).toHaveLength(0);
    const p = await sql`select palanca, por_brazo from neumo_pruebas where estado = 'corriendo'`;
    expect(p).toHaveLength(5);
    expect(p.every((x) => x.por_brazo >= 80)).toBe(true);
    expect((await sql`select texto from neumo_diario order by id limit 1`)[0].texto).toContain("Soy Neumo");
    expect((await neumo.latido(new Date(NOCHE.getTime() + 3_600_000))).latio).toBe(true);
    expect(await sql`select 1 from neumo_pruebas`).toHaveLength(5);
  });
  it("de noche junta lo que se repite, inventa una idea, la hace juzgar y empieza a probarla", async () => {
    const graves = await leidos(35);
    const h = { titulo: "No contesta la garantía", explicacion: "e", causa: "c", arreglo: "indicacion", gravedad: 2 };
    ia.contestar.repaso = () => ({ hallazgos: [{ ...h, clave: "garantia", chats: [...graves, 999_999] }, { ...h, clave: "una vez", chats: [graves[0]] }], ya_no_pasa: [], mensaje: "Hoy leí 35 chats." });
    let vez = 0;
    ia.contestar.propuesta = () => ({ palanca: "indicacion", minutos: 0, hipotesis: "Si contesta primero, se enreda menos", porque: "Lo vi",
      texto: (vez += 1) === 1 ? "Ofrezca un descuento si duda." : "Conteste primero lo que el cliente preguntó y después siga: si no, siente que no lo leyeron." });
    ia.contestar.juicio = (_u, s) => ({ aprobado: s.includes("Contrato comercial"), razon: "ok" });
    await neumo.latido(NOCHE);
    expect(await sql`select clave, chats from neumo_hallazgos`).toEqual([{ clave: "garantia", chats: graves }]);
    expect(ia.pedidos.map((p) => p.nombre)).toEqual(["repaso", "propuesta", "propuesta", "juicio"]);
    expect(ia.pedidos[2].usuario).toContain("ofrece un beneficio");
    expect((await sql`select valor_nuevo, mide from neumo_pruebas where palanca = 'indicacion'`)[0]).toMatchObject({ mide: "sin_error", valor_nuevo: expect.stringContaining("- Conteste primero") });
    expect((await sql`select texto from neumo_diario where tipo = 'resumen'`)[0].texto).toBe("Hoy leí 35 chats.");
  });
  it("si el juez dice que no, no sale a la calle", async () => {
    await leidos(35);
    ia.contestar.propuesta = () => ({ palanca: "indicacion", minutos: 0, hipotesis: "h", porque: "p", texto: "Sea más insistente con el cliente que duda." });
    ia.contestar.juicio = () => ({ aprobado: false, razon: "Presiona al cliente." });
    await neumo.latido(new Date("2026-12-24T15:00:00Z"));
    expect(await sql`select 1 from neumo_pruebas where palanca = 'indicacion'`).toHaveLength(0);
    expect((await sql`select texto from neumo_diario where tipo = 'descarte'`)[0].texto).toContain("Presiona al cliente");
  });
  it("dormido no late, y en otro negocio no existe", async () => {
    await neumo.pausar(false);
    expect(await neumo.latido(NOCHE)).toEqual({ latio: false, motivo: "En pausa" });
    const antes = politica.neumo;
    try {
      (politica as { neumo?: boolean }).neumo = undefined;
      expect((await neumo.latido(NOCHE)).latio).toBe(false);
      expect(await neumo.estadoDeNeumo()).toEqual({ disponible: false });
    } finally { (politica as { neumo?: boolean }).neumo = antes; }
  });
});

describe("la página", () => {
  const pedir = async (ruta: string, method = "GET", body?: object, clave = "clave-admin") => {
    const r = await fetch(`${url}${ruta}`, { method, headers: { "content-type": "application/json", ...(clave ? { "x-admin-key": clave } : {}) }, body: body ? JSON.stringify(body) : undefined });
    return { status: r.status, body: await r.json() as any };
  };
  it("sin clave no se ve; con ella muestra lo que corre sin adelantar quién gana", async () => {
    expect((await pedir("/hub/neumo", "GET", undefined, "")).status).toBe(401);
    await neumo.latido(new Date("2026-12-24T15:00:00Z"));
    const { body } = await pedir("/hub/neumo");
    expect(body).toMatchObject({ disponible: true, activo: true, gasto: { hoy: 0, topeDiario: 1 } });
    expect(body.corriendo).toHaveLength(5);
    expect(JSON.stringify(body.corriendo)).not.toContain("exitos");
  });
  it("se duerme, se despierta, para una prueba y vuelve atrás", async () => {
    await prueba("r");
    expect((await pedir("/hub/neumo", "PUT", { activo: false })).body).toMatchObject({ activo: false, animo: "dormido" });
    expect((await pedir("/hub/neumo", "PUT", {})).status).toBe(404);
    expect((await pedir("/hub/neumo", "PUT", { activo: true })).body.activo).toBe(true);
    expect((await pedir("/hub/neumo/pruebas/r/parar", "POST")).body.corriendo).toHaveLength(0);
    expect((await pedir("/hub/neumo/pruebas/r/parar", "POST")).status).toBe(404);
    await sql`insert into settings (key, value) values ('neumo_vigentes', ${sql.json({ invitacion: "", motivo_dia: "Otro." })})`;
    expect((await pedir("/hub/neumo/volver/invitacion", "POST")).body.cambios.map((c: any) => c.palanca)).toEqual(["motivo_dia"]);
    expect((await pedir("/hub/neumo/volver/precios", "POST")).status).toBe(404);
  });
  it("conversa, guarda la idea que le doy y no puede cambiar nada desde ahí", async () => {
    ia.contestar.charla = (u) => ({ respuesta: u.includes("saludo") ? "¡Me gusta! La guardo." : "?", idea: "Probar un saludo más corto" });
    expect((await pedir("/hub/neumo/hablar", "POST", { mensaje: "prueba un saludo más corto" })).body).toMatchObject({ respuesta: "¡Me gusta! La guardo.", idea: "Probar un saludo más corto" });
    expect(await sql`select 1 from neumo_diario where tipo = 'idea_de_manuel'`).toHaveLength(1);
    expect(await sql`select 1 from neumo_pruebas`).toHaveLength(0);
    expect((await pedir("/hub/neumo/hablar", "POST", { mensaje: "" })).status).toBe(404);
  });
  it("si la IA falla contesta algo amable en vez de romperse", async () => {
    expect((await pedir("/hub/neumo/hablar", "POST", { mensaje: "¿cómo vas?" })).body.respuesta).toContain("se me fue el aire".slice(3));
  });
});
