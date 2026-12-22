/**
 * PROTEGER EL NÚMERO (22-dic-2026), después del bloqueo de Depot. De punta a
 * punta contra Postgres, con el perfil de Competimotor/Mundillantas:
 *
 *  · la cuenta sin método de pago (131042) frena las plantillas a TODOS los
 *    asesores, también la de la mañana, y no calla a quien tiene ventana abierta;
 *  · un seguimiento por silencio y dos por cliente, aunque el plan venga de antes;
 *  · una advertencia de Meta avisa a soporte y pausa los seguimientos de la
 *    marca de la que habla, no los de la otra;
 *  · el reporte del día llega por la app, también cuando está en el otro panel.
 */
import { createHmac } from "node:crypto";
import postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const SECRETO = "secreto-de-prueba";
const WABA = "1813903323288817";
const OTRA_WABA = "847835534545450";
const base = `autoventa_proteger_${process.pid}`;
const yo = process.env.USER ?? "postgres";
Object.assign(process.env, {
  NEGOCIO: "mundillantas", IDENTIDAD: "mundillantas", WHATSAPP_WABA_ID: WABA,
  DATABASE_URL: `postgresql://${yo}@localhost/${base}`,
  WHATSAPP_TOKEN: "test", WHATSAPP_APP_SECRET: SECRETO, WHATSAPP_VERIFY_TOKEN: "test", WHATSAPP_PHONE_ID: "test",
  OPENAI_API_KEY: "test", GRAPH_BASE_URL: "http://127.0.0.1:9",
  MARCA_HERMANA_URL: "https://hermana.test", MARCA_HERMANA_KEY: "clave",
});
const admin = postgres(`postgresql://${yo}@localhost/postgres`, { prepare: false, max: 1 });

vi.mock("../src/services/guardian.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../src/services/guardian.js")>()),
  revisarConGuardian: async (_c: unknown, borrador: string) => ({ texto: borrador, veredicto: "aprobar", hallazgos: [] }),
}));
/** Los WhatsApp de texto y PDF a asesores que salieron. */
const textos = vi.hoisted(() => [] as string[]);
vi.mock("../src/wa/client.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../src/wa/client.js")>()),
  sendAdvisorText: async (_t: string, to: string) => { textos.push(to); return undefined; },
  sendAdvisorPdf: async () => undefined,
}));

let sql: typeof import("../src/db/client.js").sql;
let conversations: typeof import("../src/services/conversations.js");
let followUps: typeof import("../src/services/followUps.js");
let processor: typeof import("../src/services/followUpProcessor.js");
let freno: typeof import("../src/services/frenoDeAvisos.js");
let cuenta: typeof import("../src/services/avisosDeCuentaMeta.js");
let app: typeof import("../src/services/avisosEnLaApp.js");
let reporte: typeof import("../src/services/dailyReportDelivery.js");
let wa: typeof import("../src/wa/client.js");

/** Lunes 20-jul-2026, 10:00 en Guayaquil: horario comercial. */
const AHORA = new Date("2026-07-20T15:00:00.000Z");
const hace = (min: number) => new Date(AHORA.getTime() - min * 60_000);
const ASESOR = "593990000001";
let n = 0;

async function chat() {
  n += 1;
  const conv = await conversations.getOrCreateConversation(`59398${String(700000 + n).padStart(7, "0")}`, `Cliente ${n}`);
  await sql`
    update conversations set stage = 'seleccionando', tire_size = '205/75R15', customer_opt_in = true,
      last_customer_message_at = ${hace(60)}, last_assistant_message_at = ${hace(59)} where id = ${conv.id}
  `;
  for (const [rol, texto, cuando] of [["user", "¿y la Kenda cuánto dura?", hace(60)], ["assistant", "La Kenda rinde unos 50.000 km.", hace(59)]] as const) {
    await sql`
      insert into messages (conversation_id, role, content, direction, type, status, author_kind, cycle, created_at)
      values (${conv.id}, ${rol}, ${texto}, ${rol === "user" ? "inbound" : "outbound"}, 'text', 'delivered',
        ${rol === "user" ? "customer" : "bot"}, 1, ${cuando})
    `;
  }
  return Number(conv.id);
}

const jobs = (id: number) => sql<{ id: number; type: string; status: string; cancel_reason: string | null }[]>`
  select id, type, status, cancel_reason from follow_up_jobs where conversation_id = ${id} order by id
`;

/** Un seguimiento que ya salió: su job y su intento. */
async function yaSalio(id: number, cuando: Date, tipo = "in_window_first") {
  const [job] = await sql<{ id: number }[]>`
    insert into follow_up_jobs (conversation_id, cycle, type, channel, status, due_at, idempotency_key, payload)
    values (${id}, 1, ${tipo}, 'whatsapp', 'sent', ${cuando}, ${`viejo:${id}:${cuando.getTime()}:${tipo}`}, '{}')
    returning id
  `;
  await sql`
    insert into follow_up_attempts (job_id, conversation_id, cycle, attempt_number, status, message_type, payload, created_at)
    values (${job.id}, ${id}, 1, 1, 'delivered', 'text', '{}', ${cuando})
  `;
}

/** Dispara el primer seguimiento pendiente y devuelve lo que salió. */
async function disparar(id: number): Promise<string[]> {
  const enviados: string[] = [];
  await sql`update follow_up_jobs set due_at = ${hace(1)} where conversation_id = ${id} and type like 'in_window_%' and status = 'scheduled'`;
  for (const job of await followUps.claimDueFollowUpJobs({ now: AHORA, limit: 10 })) {
    await processor.processFollowUpJob(job, {
      now: () => AHORA,
      sendText: async (_c, _p, body) => { enviados.push(body); return `wamid.${job.id}`; },
      sendTemplate: async () => "wamid.t",
    });
  }
  return enviados;
}

const firmar = (cuerpo: string) => `sha256=${createHmac("sha256", SECRETO).update(cuerpo).digest("hex")}`;
const avisoMeta = (value: object, waba = WABA) =>
  JSON.stringify({ object: "whatsapp_business_account", entry: [{ id: waba, changes: [{ field: "account_update", value }] }] });

describe.sequential("proteger el número de WhatsApp", () => {
  beforeAll(async () => {
    await admin.unsafe(`drop database if exists ${base}`);
    await admin.unsafe(`create database ${base}`);
    ({ sql } = await import("../src/db/client.js"));
    await (await import("../src/db/schema.js")).ensureSchema();
    conversations = await import("../src/services/conversations.js");
    followUps = await import("../src/services/followUps.js");
    processor = await import("../src/services/followUpProcessor.js");
    freno = await import("../src/services/frenoDeAvisos.js");
    cuenta = await import("../src/services/avisosDeCuentaMeta.js");
    app = await import("../src/services/avisosEnLaApp.js");
    reporte = await import("../src/services/dailyReportDelivery.js");
    wa = await import("../src/wa/client.js");
  }, 60_000);

  afterAll(async () => {
    await sql?.end();
    await admin.unsafe(`drop database if exists ${base}`);
    await admin.end();
  });

  beforeEach(async () => {
    textos.length = 0;
    await sql`delete from settings where key in ('freno_pago_meta', 'pausa_por_meta', 'daily_report_last_sent')`;
    await sql`delete from advisors`;
    await sql`delete from push_subscriptions`;
    await sql`delete from follow_up_jobs`;
    await sql`insert into advisors (nombre, telefono, rol, active) values ('Ana', ${ASESOR}, 'admin', true)`;
    cuenta._usarReenvio(null);
    app._usarPedidoALaHermana(async () => ({ enviados: 0, telefonos: [] }));
  });

  describe("la cuenta sin método de pago (131042)", () => {
    const rechazo = () => conversations.recordMessageStatus(
      "wamid.cualquiera", "failed", { error: { code: 131042, title: "Business eligibility payment issue" } }, new Date());

    it("un rechazo de cualquier plantilla frena las de todos los asesores", async () => {
      expect((await freno.viaParaAsesor(ASESOR)).via).toBe("plantilla");
      await rechazo();
      const via = await freno.viaParaAsesor(ASESOR);
      expect(via).toMatchObject({ via: "omitir", motivo: expect.stringContaining("131042") });
      expect(await freno.plantillaFrenada(ASESOR)).toBe(true);
    });

    it("la plantilla de la mañana tampoco se le manda a Meta", async () => {
      await rechazo();
      await expect(wa.sendAdvisorTemplate({ to: ASESOR, templateName: "x", language: "es", variables: [] }))
        .rejects.toThrow(/Omitido.*131042/);
    });

    it("no calla a quien tiene la ventana abierta, y a las 12 h se vuelve a probar", async () => {
      await rechazo();
      expect((await freno.viaParaAsesor(ASESOR, new Date(Date.now() + freno.ENFRIAR_PAGO_MS + 60_000))).via).toBe("plantilla");
      await sql`update advisors set ventana_hasta = now() + interval '5 hours'`;
      expect((await freno.viaParaAsesor(ASESOR)).via).toBe("texto");
    });
  });

  describe("uno por silencio y dos por cliente", () => {
    it("el plan trae un solo mensaje y la revisión del asesor", async () => {
      const id = await chat();
      await followUps.scheduleConversationFollowUps(id, AHORA);
      expect((await jobs(id)).map((j) => j.type)).toEqual(["in_window_first", "advisor_review"]);
    });

    it("sale el primero; un segundo agendado antes del cambio se cancela", async () => {
      const id = await chat();
      await followUps.scheduleConversationFollowUps(id, AHORA);
      expect(await disparar(id)).toHaveLength(1);
      await sql`
        insert into follow_up_jobs (conversation_id, cycle, type, channel, status, due_at, idempotency_key, payload)
        values (${id}, 1, 'in_window_second', 'whatsapp', 'scheduled', ${hace(1)}, ${`viejo-segundo:${id}`}, '{}')
      `;
      expect(await disparar(id)).toHaveLength(0);
      expect((await jobs(id)).find((j) => j.type === "in_window_second")?.cancel_reason).toBe("tope_por_silencio");
    });

    it("el cliente contestó: le queda uno más, y ahí se acaba", async () => {
      const id = await chat();
      await yaSalio(id, hace(3 * 24 * 60));
      await followUps.scheduleConversationFollowUps(id, AHORA);
      expect(await disparar(id)).toHaveLength(1);

      const otro = await chat();
      await yaSalio(otro, hace(20 * 24 * 60));
      await yaSalio(otro, hace(3 * 24 * 60));
      await followUps.scheduleConversationFollowUps(otro, AHORA);
      expect((await jobs(otro)).filter((j) => j.status === "scheduled").map((j) => j.type)).toEqual(["advisor_review"]);
    });

    it("las campañas que autoriza un asesor no gastan el cupo", async () => {
      const id = await chat();
      await yaSalio(id, hace(5 * 24 * 60), "advisor_template_day_1");
      await yaSalio(id, hace(3 * 24 * 60), "advisor_template_day_3");
      expect(await followUps.topeDeSeguimientos(id)).toBeNull();
    });
  });

  describe("Meta advierte algo de la cuenta", () => {
    const RESTRICCION = { event: "ACCOUNT_RESTRICTION", restriction_info: [
      { restriction_type: "RESTRICTED_BIZ_INITIATED_MESSAGING", expiration: Math.floor(AHORA.getTime() / 1000) + 86_400 },
    ] };

    it("avisa a soporte, pausa hasta que venza y el seguimiento no sale", async () => {
      const id = await chat();
      await followUps.scheduleConversationFollowUps(id, AHORA);
      const cuerpo = avisoMeta(RESTRICCION);
      expect(await cuenta.handleCuentaWebhook(cuerpo, firmar(cuerpo), { ahora: AHORA })).toEqual({ handled: true, status: 200 });
      expect(await cuenta.pausaPorMeta(AHORA)).toMatchObject({ evento: "ACCOUNT_RESTRICTION" });
      expect(await cuenta.pausaPorMeta(new Date(AHORA.getTime() + 2 * 86_400_000))).toBeNull();
      const [aviso] = await sql<{ titulo: string; cuerpo: string }[]>`
        select titulo, cuerpo from avisos_a_soporte where clase = 'cuenta_meta' order by id desc limit 1`;
      expect(aviso.titulo).toContain("Mundillantas");
      expect(aviso.cuerpo).toContain("Pausé los seguimientos");
      expect(await disparar(id)).toHaveLength(0);
      expect((await jobs(id)).find((j) => j.type === "in_window_first")?.cancel_reason).toBe("pausa_por_aviso_de_meta");
    });

    it("una infracción después de un bloqueo no acorta la pausa, y REINSTATE la quita", async () => {
      for (const v of [{ event: "DISABLED_UPDATE", ban_info: { waba_ban_state: "DISABLE" } }, { event: "ACCOUNT_VIOLATION", violation_info: { violation_type: "SPAM" } }]) {
        const c = avisoMeta(v);
        await cuenta.handleCuentaWebhook(c, firmar(c), { ahora: AHORA });
      }
      expect((await cuenta.pausaPorMeta(AHORA))?.evento).toBe("DISABLED_UPDATE");
      const vuelta = avisoMeta({ event: "DISABLED_UPDATE", ban_info: { waba_ban_state: "REINSTATE" } });
      await cuenta.handleCuentaWebhook(vuelta, firmar(vuelta), { ahora: AHORA });
      expect(await cuenta.pausaPorMeta(AHORA)).toBeNull();
    });

    it("con la firma mala no hace nada", async () => {
      expect((await cuenta.handleCuentaWebhook(avisoMeta(RESTRICCION), "sha256=00", { ahora: AHORA })).status).toBe(401);
      expect(await cuenta.pausaPorMeta(AHORA)).toBeNull();
    });

    it("lo de la otra marca se le pasa tal cual y acá no se pausa nada", async () => {
      const llegadas: { url: string; cuerpo: string }[] = [];
      cuenta._usarReenvio(async (url, cuerpo) => { llegadas.push({ url, cuerpo }); return true; });
      const cuerpo = avisoMeta(RESTRICCION, OTRA_WABA);
      await cuenta.handleCuentaWebhook(cuerpo, firmar(cuerpo), { ahora: AHORA });
      expect(llegadas).toEqual([{ url: "https://hermana.test/webhook", cuerpo }]);
      expect(await cuenta.pausaPorMeta(AHORA)).toBeNull();
      // Lo que ya viene reenviado no vuelve a salir (ping-pong).
      await cuenta.handleCuentaWebhook(cuerpo, firmar(cuerpo), { ahora: AHORA, reenviado: true });
      expect(llegadas).toHaveLength(1);
    });
  });

  describe("el reporte del día por la app", () => {
    it("con la app en este panel llega ahí y no por WhatsApp", async () => {
      const vistos: string[] = [];
      app._usarTransportePush(async (_s, cuerpo) => { vistos.push(cuerpo); });
      await app.guardarSuscripcion({ userId: "ana", userName: "Ana", advisorPhone: ASESOR,
        suscripcion: { endpoint: "https://push.test/ana-iphone", keys: { p256dh: "x".repeat(40), auth: "y".repeat(16) } } });
      await sql`update advisors set ventana_hasta = now() + interval '5 hours'`;
      expect(await reporte.enviarReporteDiario({ forzar: true })).toMatchObject({ enviado: true, destinatarios: 1 });
      expect(JSON.parse(vistos[0])).toMatchObject({ titulo: "Reporte del día · Mundillantas", ruta: "#/avisos" });
      expect(textos).toHaveLength(0);
    }, 60_000);

    it("con la app en el panel de la otra marca, le llega por allá (Mundillantas no mandaba ninguno)", async () => {
      const pedidos: { aviso: { titulo: string } }[] = [];
      app._usarPedidoALaHermana(async (_u, _k, cuerpo) => {
        pedidos.push(JSON.parse(cuerpo));
        return { enviados: 1, telefonos: [ASESOR.slice(-9)] };
      });
      expect(await reporte.enviarReporteDiario({ forzar: true })).toMatchObject({ enviado: true, destinatarios: 1 });
      expect(pedidos[0].aviso.titulo).toBe("Mundillantas · Reporte del día");
      expect(textos).toHaveLength(0);
    }, 60_000);

    it("sin la app en ninguno, sigue por WhatsApp si su ventana está abierta", async () => {
      await sql`update advisors set ventana_hasta = now() + interval '5 hours'`;
      await reporte.enviarReporteDiario({ forzar: true });
      expect(textos).toEqual([ASESOR]);
    }, 60_000);
  });
});
