import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import postgres from "postgres";

/**
 * Reactivación automática (checklist v3, R-27), contra una base de verdad. Lo
 * que importa: que nazca apagada, que sin plantilla aprobada no salga nada, que
 * respete el tope del día, las bajas y la pausa por aviso de Meta, que cada
 * envío guarde su grupo y que nadie reciba dos.
 */
process.env.OPENAI_API_KEY ||= "test";
process.env.WHATSAPP_TOKEN ||= "test";
process.env.WHATSAPP_APP_SECRET ||= "test";
process.env.WHATSAPP_VERIFY_TOKEN ||= "test";
process.env.WHATSAPP_PHONE_ID ||= "test";

const BASE = "autoventa_reactivacion_auto_test";
process.env.DATABASE_URL = `postgresql://manue@localhost/${BASE}`;

const admin = postgres("postgresql://manue@localhost/postgres", { prepare: false, max: 1 });
await admin.unsafe(`drop database if exists ${BASE}`);
await admin.unsafe(`create database ${BASE}`);
await admin.end();

const plantillas: { to: string; templateName: string; variables: string[]; actor?: string; callbackData?: string }[] = [];
let fallaMeta = false;
vi.mock("../src/wa/client.js", async (importOriginal) => {
  const real = await importOriginal<typeof import("../src/wa/client.js")>();
  return {
    ...real,
    sendApprovedTemplate: vi.fn(async (input: { to: string; templateName: string; variables: string[]; actor?: string }) => {
      if (fallaMeta) throw new Error("(#131048) Spam rate limit hit");
      plantillas.push(input);
      return `wamid.${plantillas.length}`;
    }),
  };
});

// Las facturas se controlan desde la prueba: sin sync reciente no se sabe quién compró.
let ultimaSync: Date | null = null;
let ventas: { ticketId: number; dia: string }[] = [];
vi.mock("../src/services/ventasConfirmadas.js", () => ({
  ultimaSyncFacturas: () => ultimaSync,
  cruceVigente: async () => ({ ventas, descartes: [] }),
}));

const { sql } = await import("../src/db/client.js");
const { ensureSchema } = await import("../src/db/schema.js");
const {
  barrerReactivacionAutomatica, guardarAjusteDeReactivacion, ajusteDeReactivacion, resumenDeReactivacion, POR_VUELTA,
} = await import("../src/services/reactivacionAutomatica.js");

/** Lunes 28-dic-2026, 10:00 en Guayaquil: dentro del horario de seguimientos. */
const AHORA = new Date("2026-12-28T15:00:00.000Z");
const hace = (dias: number) => new Date(AHORA.getTime() - dias * 86_400_000);
/** Las vueltas del worker, cada diez minutos. */
const vuelta = (n: number) => new Date(AHORA.getTime() + n * 10 * 60_000);

let telefono = 593990000000;
/** Un cliente que cotizó hace `dias` y no volvió a escribir. `digito` fija su grupo. */
async function cliente(opts: {
  digito?: number; dias?: number; baja?: boolean; status?: string; sinPermiso?: boolean; ultimoMensaje?: Date; nombre?: string;
  /** Etapa del tablero; por defecto la que conviene. `dia` y `local` son las otras dos señales. */
  etapa?: string; dia?: boolean; local?: boolean;
} = {}): Promise<number> {
  telefono += 10;
  const cotizo = hace(opts.dias ?? 8);
  const [fila] = await sql<{ id: number }[]>`
    insert into conversations (
      phone, name, stage, status, current_cycle, tire_size, customer_opt_in, opted_out_at, visit_date, nearest_store,
      last_customer_message_at, last_assistant_message_at, created_at
    ) values (
      ${String(telefono + (opts.digito ?? 2))}, ${opts.nombre ?? "maría josé"}, ${opts.etapa ?? "seguimiento_venta"}, ${opts.status ?? "open"}, 1,
      '205/55R16', ${!opts.sinPermiso}, ${opts.baja ? hace(10) : null}, ${opts.dia ? "2026-12-22" : null}, ${opts.local ? "Quito Sur" : null},
      ${opts.ultimoMensaje ?? cotizo}, ${opts.ultimoMensaje ?? cotizo}, ${cotizo}
    ) returning id
  `;
  await sql`
    insert into quotes (conversation_id, cycle, items, subtotal, tax, total, quote_number, created_at)
    values (${fila.id}, 1, ${sql.json([{ code: "X1", brand: "KENDA", design: "KR203", sizeLabel: "195/65R15", quantity: 4 }] as never)},
      87, 13, 100, ${`COT-R${fila.id}`}, ${cotizo})
  `;
  return Number(fila.id);
}

async function aprobarPlantilla(aprobada = true) {
  await sql`
    update follow_up_templates set approval_status = ${aprobada ? "approved" : "pending"},
      meta_status = ${aprobada ? "APPROVED" : "PENDING"}, meta_synced_at = now()
    where template_key = 'reactivacion_cliente_v1'
  `;
}

const filas = () => sql<{ conversation_id: string; grupo: string; dias_de_espera: number; estado: string; plantilla: string }[]>`
  select conversation_id, grupo, dias_de_espera, estado, plantilla from reactivaciones_automaticas order by id
`;

beforeAll(async () => {
  await ensureSchema();
});

beforeEach(async () => {
  plantillas.length = 0;
  fallaMeta = false;
  ultimaSync = AHORA;
  ventas = [];
  await sql`delete from reactivaciones_automaticas`;
  await sql`delete from conversations`;
  await sql`delete from settings where key in ('reactivacion_automatica', 'pausa_por_meta')`;
  await aprobarPlantilla();
});

describe("nace apagada", () => {
  it("la migración deja el ajuste apagado con tope 10 y la plantilla sin aprobar", async () => {
    const [ajuste] = await admin_ajuste();
    expect(ajuste).toEqual({ activo: false, topeDiario: 10 });
    expect(await ajusteDeReactivacion()).toEqual({ activo: false, topeDiario: 10 });
  });

  it("apagada no le escribe a nadie aunque todo lo demás esté listo", async () => {
    await cliente();
    const r = await barrerReactivacionAutomatica(AHORA);
    expect(r).toMatchObject({ bloqueos: ["apagado"], enviados: 0 });
    expect(plantillas).toHaveLength(0);
    expect(await filas()).toHaveLength(0);
  });
});

/** El ajuste tal como lo deja la migración 051 en una base nueva (se vuelve a correr sobre una base sin la fila). */
async function admin_ajuste(): Promise<unknown[]> {
  const { runReactivacionAutomaticaMigration } = await import("../src/db/migrations/051_reactivacion_automatica.js");
  await sql`update follow_up_templates set approval_status = 'not_configured', meta_status = null, meta_synced_at = null where template_key = 'reactivacion_cliente_v1'`;
  await runReactivacionAutomaticaMigration(sql as never);
  const [fila] = await sql<{ value: unknown }[]>`select value from settings where key = 'reactivacion_automatica'`;
  const [tpl] = await sql<{ approval_status: string; automatic_send: boolean }[]>`
    select approval_status, automatic_send from follow_up_templates where template_key = 'reactivacion_cliente_v1'
  `;
  expect(tpl).toEqual({ approval_status: "not_configured", automatic_send: false });
  return [fila?.value];
}

describe("prendida", () => {
  beforeEach(async () => {
    await guardarAjusteDeReactivacion({ activo: true });
  });

  it("le escribe a quien cotizó y no compró, con su nombre y la medida cotizada, y guarda el grupo", async () => {
    const id = await cliente({ digito: 2, dias: 8 });
    const r = await barrerReactivacionAutomatica(AHORA);
    expect(r).toMatchObject({ bloqueos: [], enviados: 1, fallos: 0, hoy: { enviados: 1, tope: 10 } });
    expect(plantillas).toHaveLength(1);
    expect(plantillas[0]).toMatchObject({
      templateName: "reactivacion_cliente_v1", variables: ["María", "195/65R15"], actor: "reactivacion",
    });
    expect(await filas()).toEqual([
      { conversation_id: String(id), grupo: "dias_7", dias_de_espera: 7, estado: "enviado", plantilla: "reactivacion_cliente_v1" },
    ]);
    const [msg] = await sql<{ content: string; metadata: { reactivacionAutomatica?: { grupo: string } } }[]>`
      select content, metadata from messages where conversation_id = ${id}
    `;
    expect(msg.content).toContain("Hola María, hace un tiempo le cotizamos llantas 195/65R15");
    expect(msg.metadata.reactivacionAutomatica?.grupo).toBe("dias_7");
  });

  it("cada grupo espera lo suyo: el 2-5 sale a los 10 días, el 6-9 todavía no, y a los 16 el 2-5 ya quedó fuera de plazo", async () => {
    await cliente({ digito: 4, dias: 16 });
    const medio = await cliente({ digito: 3, dias: 10 });
    await cliente({ digito: 8, dias: 10 });
    const r = await barrerReactivacionAutomatica(AHORA);
    expect(r.enviados).toBe(1);
    expect(r.omitidos).toMatchObject({ fuera_de_plazo: 1, aun_no_le_toca: 1 });
    expect(await filas()).toMatchObject([{ conversation_id: String(medio), grupo: "dias_7", dias_de_espera: 7 }]);
  });

  it("solo a quien conviene: el que cotizó sin dar señal no recibe nada; con día de visita o local elegido, sí", async () => {
    await cliente({ etapa: "cotizacion_enviada", dias: 13 });
    await cliente({ etapa: "medida_confirmada", dias: 12 });
    const conDia = await cliente({ etapa: "cotizacion_enviada", dia: true, dias: 9 });
    const conLocal = await cliente({ etapa: "seleccionando", local: true, dias: 8 });
    const r = await barrerReactivacionAutomatica(AHORA);
    expect(r.omitidos).toMatchObject({ no_conviene: 2 });
    expect((await filas()).map((f) => f.conversation_id).sort()).toEqual([String(conDia), String(conLocal)].sort());
  });

  it("el grupo de control se anota sin mensaje, no gasta el tope y nunca recibe la plantilla", async () => {
    await guardarAjusteDeReactivacion({ topeDiario: 1 });
    const control = await cliente({ digito: 0, dias: 9 });
    const conMensaje = await cliente({ digito: 5, dias: 8 });
    const r = await barrerReactivacionAutomatica(AHORA);
    expect(r).toMatchObject({ enviados: 1, omitidos: { grupo_de_control: 1 }, hoy: { enviados: 1, tope: 1 } });
    expect(plantillas.map((p) => p.to)).toHaveLength(1);
    expect(await filas()).toMatchObject([
      { conversation_id: String(control), grupo: "control", estado: "control" },
      { conversation_id: String(conMensaje), grupo: "dias_7", estado: "enviado" },
    ]);
    // Días después sigue sin recibir nada: su fila es el candado.
    const despues = await barrerReactivacionAutomatica(new Date(AHORA.getTime() + 3 * 86_400_000));
    expect(despues.enviados).toBe(0);
    expect(plantillas).toHaveLength(1);
  });

  it("nadie recibe dos: la segunda vuelta no le vuelve a escribir", async () => {
    await cliente();
    await barrerReactivacionAutomatica(AHORA);
    const r2 = await barrerReactivacionAutomatica(vuelta(1));
    expect(r2.enviados).toBe(0);
    expect(r2.omitidos).toMatchObject({ ya_reactivado: 1 });
    expect(plantillas).toHaveLength(1);
  });

  it("reparte el día: por vuelta salen pocos, y al llegar al tope se detiene", async () => {
    await guardarAjusteDeReactivacion({ topeDiario: 3 });
    for (let i = 0; i < 6; i++) await cliente({ digito: 2 + (i % 4), dias: 8 + i });
    const r1 = await barrerReactivacionAutomatica(AHORA);
    expect(r1.enviados).toBe(POR_VUELTA);
    const r2 = await barrerReactivacionAutomatica(vuelta(1));
    expect(r2.enviados).toBe(1);
    const r3 = await barrerReactivacionAutomatica(vuelta(2));
    expect(r3).toMatchObject({ bloqueos: ["tope_del_dia"], enviados: 0 });
    expect(plantillas).toHaveLength(3);
    // Al día siguiente el tope vuelve a empezar.
    const manana = await barrerReactivacionAutomatica(new Date(AHORA.getTime() + 86_400_000));
    expect(manana.enviados).toBe(POR_VUELTA);
  });

  it("respeta la baja, la molestia y el ticket cerrado", async () => {
    await cliente({ baja: true });
    await cliente({ status: "closed" });
    const molesto = await cliente();
    await sql`update conversations set negative_sentiment_at = ${hace(12)} where id = ${molesto}`;
    const r = await barrerReactivacionAutomatica(AHORA);
    expect(r.enviados).toBe(0);
    expect(r.omitidos).toMatchObject({ baja: 1, molesto: 1 });
    expect(plantillas).toHaveLength(0);
  });

  it("con la pausa por aviso de Meta no sale nada, y al vencer vuelve a salir", async () => {
    await cliente();
    await sql`insert into settings (key, value) values ('pausa_por_meta', ${sql.json({
      evento: "ACCOUNT_VIOLATION", motivo: "prueba", desde: hace(1).toISOString(), hasta: vuelta(3).toISOString(),
    } as never)})`;
    const r = await barrerReactivacionAutomatica(AHORA);
    expect(r).toMatchObject({ bloqueos: ["pausa_por_meta"], enviados: 0 });
    expect(plantillas).toHaveLength(0);
    const despues = await barrerReactivacionAutomatica(vuelta(4));
    expect(despues.enviados).toBe(1);
  });

  it("sin plantilla aprobada no envía, y el resumen del panel lo dice", async () => {
    await cliente();
    await aprobarPlantilla(false);
    const r = await barrerReactivacionAutomatica(AHORA);
    expect(r).toMatchObject({ bloqueos: ["plantilla_no_aprobada"], enviados: 0 });
    expect(plantillas).toHaveLength(0);
    const resumen = await resumenDeReactivacion(AHORA);
    expect(resumen.bloqueos).toContain("plantilla_no_aprobada");
    expect(resumen.plantilla).toMatchObject({ lista: false, estado: "pending", enMeta: "PENDING" });
  });

  it("«aprobada» tecleada a mano no vale si Meta dijo que la plantilla no existe", async () => {
    await cliente();
    await sql`update follow_up_templates set approval_status = 'approved', meta_status = null, meta_synced_at = now()
      where template_key = 'reactivacion_cliente_v1'`;
    expect((await barrerReactivacionAutomatica(AHORA)).bloqueos).toEqual(["plantilla_no_aprobada"]);
  });

  it("sin facturas al día no se sabe quién compró: no escribe", async () => {
    await cliente();
    ultimaSync = null;
    expect(await barrerReactivacionAutomatica(AHORA)).toMatchObject({ bloqueos: ["sin_facturas_al_dia"], enviados: 0 });
    ultimaSync = hace(3);
    expect((await barrerReactivacionAutomatica(AHORA)).bloqueos).toEqual(["sin_facturas_al_dia"]);
  });

  it("a quien tiene factura después de la cotización no le escribe; a quien compró antes y volvió a cotizar, sí", async () => {
    const compro = await cliente({ dias: 8 });
    const volvio = await cliente({ dias: 9 });
    const dia = (d: Date) => d.toISOString().slice(0, 10);
    ventas = [{ ticketId: compro, dia: dia(hace(5)) }, { ticketId: volvio, dia: dia(hace(90)) }];
    const r = await barrerReactivacionAutomatica(AHORA);
    expect(r.omitidos).toMatchObject({ compro: 1 });
    expect((await filas()).map((f) => f.conversation_id)).toEqual([String(volvio)]);
  });

  it("tampoco a quien ya recibió «retomar la venta» de un asesor ni a quien dijo que ya compró en otro lado", async () => {
    const retomado = await cliente();
    await sql`insert into messages (conversation_id, role, direction, content, author_kind, metadata, cycle, created_at)
      values (${retomado}, 'assistant', 'outbound', 'Hola', 'owner', ${sql.json({ plantilla: "retomar_venta_v1" } as never)}, 1, ${hace(5)})`;
    const seFue = await cliente();
    await sql`insert into messages (conversation_id, role, direction, content, author_kind, cycle, created_at)
      values (${seFue}, 'user', 'inbound', 'Ya compré en otro lado, gracias', 'customer', 1, ${hace(7)})`;
    const r = await barrerReactivacionAutomatica(AHORA);
    expect(r.enviados).toBe(0);
    expect(r.omitidos).toMatchObject({ ya_reactivado: 1, dijo_que_no: 1 });
  });

  it("no espera el permiso marcado (Manuel, 24-dic-2026: «hay que escribir nomás»)", async () => {
    await cliente({ sinPermiso: true });
    const r = await barrerReactivacionAutomatica(AHORA);
    expect(r.enviados).toBe(1);
    expect(r.omitidos.politica_de_whatsapp ?? 0).toBe(0);
  });

  it("fuera del horario de seguimientos no sale nada", async () => {
    await cliente();
    const noche = new Date("2026-12-29T03:00:00.000Z"); // 22:00 en Guayaquil
    expect(await barrerReactivacionAutomatica(noche)).toMatchObject({ bloqueos: ["fuera_de_horario"], enviados: 0 });
  });

  it("un fallo de Meta corta la vuelta, queda anotado, y con tres en el día se detiene hasta mañana", async () => {
    for (let i = 0; i < 5; i++) await cliente({ dias: 8 + i });
    fallaMeta = true;
    const r1 = await barrerReactivacionAutomatica(AHORA);
    expect(r1).toMatchObject({ enviados: 0, fallos: 1 });
    await barrerReactivacionAutomatica(vuelta(1));
    await barrerReactivacionAutomatica(vuelta(2));
    const r4 = await barrerReactivacionAutomatica(vuelta(3));
    expect(r4.bloqueos).toContain("muchos_fallos_hoy");
    expect((await filas()).map((f) => f.estado)).toEqual(["fallo", "fallo", "fallo"]);
    // Al que le falló no se le reintenta: su fila es el candado.
    fallaMeta = false;
    const manana = await barrerReactivacionAutomatica(new Date(AHORA.getTime() + 86_400_000));
    expect(manana.enviados).toBe(POR_VUELTA);
    expect(plantillas).toHaveLength(POR_VUELTA);
  });
});

describe("corrida en seco", () => {
  it("apagada y todo: dice a quién le escribiría, sin mandar ni guardar nada", async () => {
    const a = await cliente({ digito: 2, dias: 10, nombre: "carlos" });
    await cliente({ digito: 6, dias: 10 });
    await cliente({ baja: true });
    const r = await barrerReactivacionAutomatica(AHORA, { enSeco: true });
    expect(r.enSeco).toBe(true);
    expect(r.bloqueos).toEqual(["apagado"]);
    expect(r.elegidos).toMatchObject([{ id: a, grupo: "dias_7", dias: 7, diasDesdeCotizacion: 10, medida: "195/65R15" }]);
    expect(r.elegidos[0].telefono).toMatch(/^…\d{4}$/);
    expect(r.elegidos[0].texto).toContain("Hola Carlos");
    expect(r.omitidos).toMatchObject({ aun_no_le_toca: 1, baja: 1 });
    expect(plantillas).toHaveLength(0);
    expect(await filas()).toHaveLength(0);
    expect(await sql`select 1 from messages`).toHaveLength(0);
  });

  it("muestra hasta lo que queda del tope de hoy, no solo lo de una vuelta", async () => {
    await guardarAjusteDeReactivacion({ topeDiario: 4 });
    for (let i = 0; i < 6; i++) await cliente({ dias: 8 + i });
    expect((await barrerReactivacionAutomatica(AHORA, { enSeco: true })).elegidos).toHaveLength(4);
  });
});

describe("la medición por grupo", () => {
  it("cuenta enviados, quién respondió y quién compró después, por grupo", async () => {
    await guardarAjusteDeReactivacion({ activo: true });
    const a = await cliente({ digito: 2, dias: 8 });
    const b = await cliente({ digito: 3, dias: 9 });
    await cliente({ digito: 0, dias: 10 });
    await barrerReactivacionAutomatica(AHORA);
    await sql`insert into messages (conversation_id, role, direction, content, author_kind, cycle, created_at)
      values (${a}, 'user', 'inbound', 'Sí, me interesa', 'customer', 1, ${vuelta(6)})`;
    ventas = [{ ticketId: b, dia: "2026-12-30" }];
    const resumen = await resumenDeReactivacion(vuelta(7));
    expect(resumen.grupos).toEqual([
      { grupo: "control", dias: 7, digitos: "0-1", envia: false, enviados: 1, respondieron: 0, compraron: 0 },
      { grupo: "dias_7", dias: 7, digitos: "2-5", envia: true, enviados: 2, respondieron: 1, compraron: 1 },
      { grupo: "dias_14", dias: 14, digitos: "6-9", envia: true, enviados: 0, respondieron: 0, compraron: 0 },
    ]);
    expect(resumen.hoy).toEqual({ enviados: 2, tope: 10 });
  });
});
