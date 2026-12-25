import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import postgres from "postgres";

/**
 * Un aviso que Meta rechaza tiene que verse rechazado.
 *
 * Reproduce el caso real del 8-ago: el número de Joaquín estaba mal tecleado en
 * el panel (+32 Bélgica en vez de +34 España), la Graph API aceptó los 62 envíos
 * devolviendo wamid, y después rechazó cada uno con el 131026 "Message
 * undeliverable". La tabla los mostró 'sent' todo el tiempo.
 */
process.env.OPENAI_API_KEY ||= "test";
process.env.WHATSAPP_TOKEN ||= "test";
process.env.WHATSAPP_APP_SECRET ||= "test";
process.env.WHATSAPP_VERIFY_TOKEN ||= "test";
process.env.WHATSAPP_PHONE_ID ||= "test";

const BASE = "autoventa_no_entregado_test";
process.env.DATABASE_URL = `postgresql://manue@localhost/${BASE}`;

const admin = postgres("postgresql://manue@localhost/postgres", { prepare: false, max: 1 });
await admin.unsafe(`drop database if exists ${BASE}`);
await admin.unsafe(`create database ${BASE}`);
await admin.end();

/** Meta acepta y devuelve wamid: exactamente lo que hace con un número que no existe. */
let wamidSeq = 0;
vi.mock("../src/wa/client.js", async (importOriginal) => {
  const real = await importOriginal<typeof import("../src/wa/client.js")>();
  return {
    ...real,
    sendAdvisorText: vi.fn(async () => `wamid.TEST_${++wamidSeq}`),
    sendAdvisorTemplate: vi.fn(async () => `wamid.PLANTILLA_${++wamidSeq}`),
  };
});

const { sql } = await import("../src/db/client.js");
const { ensureSchema } = await import("../src/db/schema.js");
const { notifyAdvisor } = await import("../src/services/advisorNotifications.js");
const { recordMessageStatus } = await import("../src/services/conversations.js");
const wa = await import("../src/wa/client.js");
// Cargado antes que conversations.ts lo pida con import(): así vitest le aplica el mock de arriba.
await import("../src/services/avisoPorPlantilla.js");

const NUMERO_MALO = "32611771772";

async function conversacion(phone: string): Promise<{ id: number }> {
  const [fila] = await sql<{ id: number }[]>`
    insert into conversations (phone, name, status, stage, current_cycle)
    values (${phone}, 'Cliente', 'open', 'cotizacion_enviada', 1)
    returning id
  `;
  return fila;
}

async function avisar(conversationId: number, dedupeKey: string): Promise<string> {
  await notifyAdvisor({
    conversationId,
    cycle: 1,
    // Un aviso que SÍ suena: «cotización enviada» ya solo se guarda en el historial (checklist v3, R-19).
    eventType: "customer_ready_to_buy",
    dedupeKey,
    title: "Nueva cotización",
    reason: "4 × Kenda KR203",
    action: "Revisar el ticket.",
  });
  const [fila] = await sql<{ provider_message_id: string }[]>`
    select provider_message_id from advisor_notifications
    where dedupe_key = ${dedupeKey} and recipient_phone = ${NUMERO_MALO}
  `;
  return fila.provider_message_id;
}

beforeAll(async () => {
  await ensureSchema();
  await sql`
    insert into advisors (nombre, telefono, prioridad, active)
    values ('Joaquín Tamayo', ${NUMERO_MALO}, 1, true)
    on conflict (telefono) do nothing
  `;
  await sql`update advisors set ventana_hasta = now() + interval '12 hours'`; // ventana de 24 h abierta: el aviso sale como texto (frenoDeAvisos.ts)
});

/**
 * Cada prueba arranca sin rechazos previos y con la ventana abierta: desde el
 * 14-dic-2026 un rechazo de Meta deja al número en pausa (frenoDeAvisos.ts) y,
 * sin esto, el rebote de una prueba callaría los avisos de la siguiente.
 */
beforeEach(async () => {
  await sql`delete from advisor_notifications where recipient_phone = ${NUMERO_MALO}`;
  await sql`update advisors set ventana_hasta = now() + interval '12 hours'`;
});

describe("avisos al asesor que Meta no entrega", () => {
  it("el rechazo de Meta deja el aviso en 'failed' con el código, no en 'sent'", async () => {
    const conv = await conversacion("593980001001");
    const wamid = await avisar(conv.id, `${conv.id}:1:quote_created`);

    const [antes] = await sql<{ status: string }[]>`
      select status from advisor_notifications where provider_message_id = ${wamid}
    `;
    expect(antes.status).toBe("sent"); // así se veía siempre: aceptado por la Graph API

    await recordMessageStatus(wamid, "failed", {
      error: { code: 131026, title: "Message undeliverable" },
    });

    const [despues] = await sql<{ status: string; error: string }[]>`
      select status, error from advisor_notifications where provider_message_id = ${wamid}
    `;
    expect(despues.status).toBe("failed");
    expect(despues.error).toMatch(/131026/);
  });

  it("levanta una alerta con el número que hay que corregir", async () => {
    const [alerta] = await sql<{ type: string; exact_reason: string; summary: string }[]>`
      select type, exact_reason, summary from bot_alerts
      where type = 'advisor_notification_undelivered'
    `;
    expect(alerta.summary).toMatch(/Joaquín Tamayo/);
    expect(alerta.exact_reason).toMatch(new RegExp(`\\+${NUMERO_MALO}`));
  });

  it("62 avisos rebotados generan UNA alerta, no 62 — y tras el primer rebote ya no se le manda nada a Meta", async () => {
    vi.mocked(wa.sendAdvisorText).mockClear();
    for (let i = 0; i < 5; i += 1) {
      const conv = await conversacion(`59398000200${i}`);
      const wamid = await avisar(conv.id, `${conv.id}:1:quote_created`);
      // Solo el primero llega a Meta; los demás quedan «Omitido» sin wamid.
      if (wamid) {
        await recordMessageStatus(wamid, "failed", {
          error: { code: 131026, title: "Message undeliverable" },
        });
      }
    }
    expect(wa.sendAdvisorText).toHaveBeenCalledTimes(1);
    const omitidos = await sql<{ error: string }[]>`
      select error from advisor_notifications
      where recipient_phone = ${NUMERO_MALO} and error like 'Omitido%'
    `;
    expect(omitidos).toHaveLength(4);
    const [{ n }] = await sql<{ n: number }[]>`
      select count(*)::int as n from bot_alerts
      where type = 'advisor_notification_undelivered' and status in ('open','snoozed')
    `;
    expect(n).toBe(1);
  });

  it("cuando sí se entrega, queda la marca de entrega y el estado no se toca", async () => {
    const conv = await conversacion("593980003001");
    const wamid = await avisar(conv.id, `${conv.id}:1:quote_created`);

    await recordMessageStatus(wamid, "delivered", {});

    const [fila] = await sql<{ status: string; delivered_at: Date | null }[]>`
      select status, delivered_at from advisor_notifications where provider_message_id = ${wamid}
    `;
    expect(fila.status).toBe("sent");
    expect(fila.delivered_at).not.toBeNull();
  });

  it("ventana cerrada (131047): el aviso se reenvía como plantilla con el texto en una línea y NO levanta alerta", async () => {
    await sql`delete from bot_alerts`;
    const conv = await conversacion("593980004001");
    const wamid = await avisar(conv.id, `${conv.id}:1:quote_created`);

    await recordMessageStatus(wamid, "failed", { error: { code: 131047, title: "Re-engagement message" } });

    const plantilla = vi.mocked(wa.sendAdvisorTemplate);
    expect(plantilla).toHaveBeenCalledTimes(1);
    const llamada = plantilla.mock.calls[0][0];
    expect(llamada.templateName).toBe("aviso_asesor_v1");
    expect(llamada.to).toBe(NUMERO_MALO);
    expect(llamada.variables[0]).toBe("Joaquín");
    expect(llamada.variables[1]).not.toMatch(/[\n\t]| {2,}/);
    expect(llamada.variables[1]).toMatch(/Kenda KR203/);

    const [fila] = await sql<{ status: string; provider_message_id: string; error: string }[]>`
      select status, provider_message_id, error from advisor_notifications where dedupe_key = ${`${conv.id}:1:quote_created`}
    `;
    expect(fila.status).toBe("sent");
    expect(fila.provider_message_id).toMatch(/^wamid\.PLANTILLA_/);
    expect(fila.error).toMatch(/131047.*reenviado con plantilla/);
    const [{ n }] = await sql<{ n: number }[]>`select count(*)::int as n from bot_alerts`;
    expect(n).toBe(0);

    // Si la plantilla también rebota, no hay bucle: queda 'failed' y sale la alerta de siempre.
    await recordMessageStatus(fila.provider_message_id, "failed", { error: { code: 131047, title: "Re-engagement message" } });
    expect(plantilla).toHaveBeenCalledTimes(1);
    const [final] = await sql<{ status: string }[]>`
      select status from advisor_notifications where dedupe_key = ${`${conv.id}:1:quote_created`}
    `;
    expect(final.status).toBe("failed");
    const [{ m }] = await sql<{ m: number }[]>`select count(*)::int as m from bot_alerts where type = 'advisor_notification_undelivered'`;
    expect(m).toBe(1);
  });

  it("ventana cerrada sabida de antemano: va directo la plantilla, sin gastar un texto que Meta rechaza", async () => {
    await sql`update advisors set ventana_hasta = now() - interval '1 hour'`;
    vi.mocked(wa.sendAdvisorText).mockClear();
    vi.mocked(wa.sendAdvisorTemplate).mockClear();
    const conv = await conversacion("593980006001");
    const wamid = await avisar(conv.id, `${conv.id}:1:quote_created`);

    expect(wa.sendAdvisorText).not.toHaveBeenCalled();
    expect(wa.sendAdvisorTemplate).toHaveBeenCalledTimes(1);
    expect(wamid).toMatch(/^wamid\.PLANTILLA_/);
    const [fila] = await sql<{ status: string; error: string }[]>`
      select status, error from advisor_notifications where provider_message_id = ${wamid}
    `;
    expect(fila.status).toBe("sent");
    expect(fila.error).toMatch(/reenviado con plantilla/);
  });

  it("Meta frenó la plantilla (131049): los avisos siguientes no salen por WhatsApp ni se reintentan", async () => {
    await sql`update advisors set ventana_hasta = null`;
    vi.mocked(wa.sendAdvisorText).mockClear();
    vi.mocked(wa.sendAdvisorTemplate).mockClear();
    const primera = await conversacion("593980007001");
    const wamid = await avisar(primera.id, `${primera.id}:1:quote_created`);
    await recordMessageStatus(wamid, "failed", {
      error: { code: 131049, title: "This message was not delivered to maintain healthy ecosystem engagement." },
    });

    // Lo que pasaba en Competimotor: cada aviso nuevo eran dos rechazos más.
    for (let i = 0; i < 4; i += 1) {
      const conv = await conversacion(`59398000710${i}`);
      await avisar(conv.id, `${conv.id}:1:quote_created`);
      // El mismo aviso otra vez (segundo procesamiento): tampoco se reintenta.
      await avisar(conv.id, `${conv.id}:1:quote_created`);
    }
    await avisar(primera.id, `${primera.id}:1:quote_created`);

    expect(wa.sendAdvisorText).not.toHaveBeenCalled();
    expect(wa.sendAdvisorTemplate).toHaveBeenCalledTimes(1);
  });

  it("otros rechazos (131026, número malo) no intentan la plantilla", async () => {
    vi.mocked(wa.sendAdvisorTemplate).mockClear();
    const conv = await conversacion("593980005001");
    const wamid = await avisar(conv.id, `${conv.id}:1:quote_created`);
    await recordMessageStatus(wamid, "failed", { error: { code: 131026, title: "Message undeliverable" } });
    expect(wa.sendAdvisorTemplate).not.toHaveBeenCalled();
  });
});
