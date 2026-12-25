import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import postgres from "postgres";

/**
 * EL REPARTO WHATSAPP / APP (22-nov-2026).
 *
 * Manuel: lo que pide actuar va por WhatsApp; lo que solo hay que saber
 * (cotización enviada, venta confirmada) va por la app — pero SOLO para el
 * asesor que activó las notificaciones en su teléfono. Y nadie puede quedarse
 * sin aviso: si la app no lo recibe, sale por WhatsApp como siempre.
 *
 * CHECKLIST V3 (24-dic-2026), lo que cambió a propósito:
 *  · R-14: quien tiene la app recibe TODO por la app y nada por WhatsApp (antes
 *    lo urgente le salía por los dos lados). Vale también si la tiene en el
 *    panel de la otra marca.
 *  · R-19: cotización enviada y venta confirmada ya no suenan: se guardan en
 *    el historial, sin WhatsApp ni notificación.
 * Lo que NO cambió: si la app no lo recibe, sale por WhatsApp.
 */
process.env.OPENAI_API_KEY ||= "test";
process.env.WHATSAPP_TOKEN ||= "test";
process.env.WHATSAPP_APP_SECRET ||= "test";
process.env.WHATSAPP_VERIFY_TOKEN ||= "test";
process.env.WHATSAPP_PHONE_ID ||= "test";

const BASE = "autoventa_avisos_app_test";
process.env.DATABASE_URL = `postgresql://${process.env.USER}@localhost/${BASE}`;

const admin = postgres(`postgresql://${process.env.USER}@localhost/postgres`, { prepare: false, max: 1 });
await admin.unsafe(`drop database if exists ${BASE}`);
await admin.unsafe(`create database ${BASE}`);
await admin.end();

let wamid = 0;
vi.mock("../src/wa/client.js", async (importOriginal) => {
  const real = await importOriginal<typeof import("../src/wa/client.js")>();
  return { ...real, sendAdvisorText: vi.fn(async () => `wamid.TEST_${++wamid}`) };
});

const { sql } = await import("../src/db/client.js");
const { ensureSchema } = await import("../src/db/schema.js");
const { notifyAdvisor } = await import("../src/services/advisorNotifications.js");
const app = await import("../src/services/avisosEnLaApp.js");
const wa = await import("../src/wa/client.js");

const CON_APP = "593990000001"; // Ana activó las notificaciones
const SIN_APP = "593990000002"; // Beto no

/** Lo que «salió» por la app en cada prueba. */
let pushes: { endpoint: string; aviso: { titulo: string; cuerpo: string; ruta?: string } }[] = [];
let pushFalla = false;

async function conversacion(): Promise<number> {
  const [fila] = await sql<{ id: number }[]>`
    insert into conversations (phone, name, status, stage, current_cycle)
    values (${`5939${Math.floor(Math.random() * 1e8).toString().padStart(8, "0")}`}, 'Carla Mendoza', 'open', 'cotizacion_enviada', 1)
    returning id
  `;
  return Number(fila.id);
}

const avisar = (conversationId: number, eventType: "quote_created" | "human_requested" | "venta_confirmada", clave: string) =>
  notifyAdvisor({ conversationId, cycle: 1, eventType, dedupeKey: clave, title: "Título del aviso", reason: "Motivo", action: "Acción" });

const filas = (clave: string) => sql<{ recipient_phone: string; channel: string; status: string }[]>`
  select recipient_phone, channel, status from advisor_notifications where dedupe_key = ${clave} order by recipient_phone
`;

beforeAll(async () => {
  await ensureSchema();
  await sql`delete from advisors`;
  await sql`insert into advisors (nombre, telefono, rol, active, prioridad) values ('Ana', ${CON_APP}, 'admin', true, 1), ('Beto', ${SIN_APP}, 'admin', true, 2)`;
  await sql`update advisors set ventana_hasta = now() + interval '12 hours'`; // ventana de 24 h abierta: el aviso sale como texto (frenoDeAvisos.ts)
  await app.guardarSuscripcion({
    userId: "ana", userName: "Ana", advisorPhone: `+${CON_APP}`,
    suscripcion: { endpoint: "https://push.example.test/ana-telefono", keys: { p256dh: "p".repeat(40), auth: "a".repeat(16) } },
  });
  app._usarTransportePush(async (sub, cuerpo) => {
    if (pushFalla) throw Object.assign(new Error("caído"), { statusCode: 500 });
    pushes.push({ endpoint: sub.endpoint, aviso: JSON.parse(cuerpo) });
  });
});

beforeEach(() => {
  pushes = [];
  pushFalla = false;
  vi.mocked(wa.sendAdvisorText).mockClear();
});

describe("avisos en la app", () => {
  it("pide un asesor (R-14): a quien tiene la app le llega por la app y NO por WhatsApp; al otro, por WhatsApp", async () => {
    const id = await conversacion();
    const r = await avisar(id, "human_requested", "t:cotizacion");
    expect(r.sent).toBe(true);

    const [ana, beto] = await filas("t:cotizacion");
    expect(ana).toMatchObject({ recipient_phone: CON_APP, channel: "app", status: "sent" });
    expect(beto).toMatchObject({ recipient_phone: SIN_APP, channel: "whatsapp", status: "sent" });

    // WhatsApp salió una sola vez, y fue al que no tiene la app.
    expect(vi.mocked(wa.sendAdvisorText)).toHaveBeenCalledTimes(1);
    expect(vi.mocked(wa.sendAdvisorText).mock.calls[0][1]).toBe(SIN_APP);
    // Y la app recibió el aviso con el camino al chat.
    expect(pushes).toHaveLength(1);
    expect(pushes[0].aviso.ruta).toBe(`#/ticket/${id}`);
    expect(pushes[0].aviso.cuerpo).toContain("Carla Mendoza");
  });

  it("cotización enviada (R-19): queda en el historial y no suena por ningún lado", async () => {
    const r = await avisar(await conversacion(), "quote_created", "t:cotizacion-muda");
    expect(r).toMatchObject({ sent: true, skipped: false });
    const todas = await filas("t:cotizacion-muda");
    expect(todas.map((f) => [f.channel, f.status])).toEqual([["app", "sent"], ["app", "sent"]]);
    expect(pushes).toHaveLength(0);
    expect(vi.mocked(wa.sendAdvisorText)).not.toHaveBeenCalled();
    const historial = await app.historialDeAvisos(SIN_APP);
    expect(historial.find((a) => a.evento === "quote_created")).toMatchObject({ sinSonar: true, mio: true });
    expect(historial.find((a) => a.evento === "human_requested")?.sinSonar).toBe(false);
  });

  it("«¡Venta del bot!» SÍ suena en la app (Manuel, 24-dic-2026), y a quien la tiene no le sale por WhatsApp", async () => {
    const id = await conversacion();
    const r = await avisar(id, "venta_confirmada", "t:venta");
    expect(r.sent).toBe(true);
    expect(pushes).toHaveLength(1);
    expect(pushes[0].aviso.ruta).toBe(`#/ticket/${id}`);
    const deAna = (await filas("t:venta")).find((f) => f.recipient_phone === CON_APP);
    expect(deAna).toMatchObject({ channel: "app", status: "sent" });
    expect(vi.mocked(wa.sendAdvisorText).mock.calls.every((c) => c[1] !== CON_APP)).toBe(true);
    const historial = await app.historialDeAvisos(CON_APP);
    expect(historial.find((a) => a.evento === "venta_confirmada")?.sinSonar).toBe(false);
  });

  it("si la app no recibe el aviso, sale por WhatsApp: nadie se queda sin enterarse", async () => {
    pushFalla = true;
    await avisar(await conversacion(), "human_requested", "t:app-caida");
    const todas = await filas("t:app-caida");
    expect(todas.map((f) => f.channel)).toEqual(["whatsapp", "whatsapp"]);
    expect(vi.mocked(wa.sendAdvisorText)).toHaveBeenCalledTimes(2);
  });

  it("el mismo aviso dos veces no vuelve a sonar", async () => {
    const id = await conversacion();
    await avisar(id, "human_requested", "t:repetido");
    pushes = [];
    vi.mocked(wa.sendAdvisorText).mockClear();
    const r = await avisar(id, "human_requested", "t:repetido");
    expect(r.skipped).toBe(true);
    expect(pushes).toHaveLength(0);
    expect(vi.mocked(wa.sendAdvisorText)).not.toHaveBeenCalled();
  });

  it("el historial trae TODOS los avisos (uno por aviso) y marca cuáles son míos, con el canal", async () => {
    // 5-dic-2026, Manuel: «necesito que todo me salga en la app, a mí y a todos».
    const claves = await sql<{ n: number }[]>`select count(distinct dedupe_key)::int as n from advisor_notifications`;
    const deAna = await app.historialDeAvisos(CON_APP);
    expect(deAna).toHaveLength(claves[0].n);
    expect(deAna.every((a) => a.mio)).toBe(true);
    expect(deAna.find((a) => a.evento === "venta_confirmada")?.canal).toBe("app");
    expect(deAna.find((a) => a.evento === "human_requested" && a.estado === "sent" && a.mensaje && a.canal === "app")).toBeTruthy();

    // Alguien que no está en la lista de asesores ve lo mismo, sin nada «mío».
    const deOtro = await app.historialDeAvisos("593990000099");
    expect(deOtro).toHaveLength(claves[0].n);
    expect(deOtro.some((a) => a.mio)).toBe(false);

    const todos = await app.historialDeAvisos(null);
    expect(todos).toHaveLength(claves[0].n);
  });

  it("soporte ve también los avisos a soporte en el historial", async () => {
    await sql`insert into avisos_a_soporte (clase, titulo, cuerpo) values ('bot_no_respondio', 'El bot no respondió', 'Carla Mendoza lleva 5 min sin respuesta')`.catch(async () => {
      // Si la tabla pide más columnas, la prueba lo dice en vez de pasar en falso.
      throw new Error("no se pudo sembrar avisos_a_soporte: revisar columnas");
    });
    const sin = await app.historialDeAvisos(CON_APP, 14, 200, false);
    const con = await app.historialDeAvisos(CON_APP, 14, 200, true);
    expect(con.length).toBe(sin.length + 1);
    const soporte = con.find((a) => a.evento.startsWith("soporte_"));
    expect(soporte?.id).toBeLessThan(0);
  });

  it("apagar las notificaciones devuelve a ese asesor a WhatsApp", async () => {
    await app.borrarSuscripcion("https://push.example.test/ana-telefono");
    expect((await app.asesoresConApp()).size).toBe(0);
    await avisar(await conversacion(), "human_requested", "t:sin-app");
    const todas = await filas("t:sin-app");
    expect(todas.map((f) => f.channel)).toEqual(["whatsapp", "whatsapp"]);
    expect(pushes).toHaveLength(0);
  });

  it("un teléfono activado sin número de asesor (tres «Carlos») se liga solo al abrir la app y recibe", async () => {
    // Competimotor, 25-nov-2026: Carlos Romero activó la app en su Android, la
    // app no supo cuál Carlos era y guardó el teléfono sin número: nunca le llegó nada.
    const CARLOS = "593998545638";
    await sql`insert into advisors (nombre, telefono, rol, active, prioridad) values
      ('Carlos André Pazmiño', '593991244698', 'admin', true, 3),
      ('Carlos Andrés Ventas', '593984872144', 'admin', true, 4),
      ('Carlos Romero', ${CARLOS}, 'admin', true, 5)`;
    await sql`update advisors set ventana_hasta = now() + interval '12 hours'`; // ventana de 24 h abierta: el aviso sale como texto (frenoDeAvisos.ts)
    await app.guardarSuscripcion({
      userId: "carlos.romero", userName: "Carlos Romero", advisorPhone: null,
      suscripcion: { endpoint: "https://fcm.example.test/carlos-android", keys: { p256dh: "p".repeat(40), auth: "a".repeat(16) } },
    });
    expect(await app.enviarPushAAsesores([CARLOS], { titulo: "x", cuerpo: "y" })).toBe(0);

    const { miVentana } = await import("../src/services/ventanaDelAsesor.js");
    const ventana = await miVentana({ id: "carlos.romero", nombre: "Carlos Romero" });
    expect(ventana.asesor?.telefono).toBe(CARLOS);

    pushes = [];
    expect(await app.enviarPushAAsesores([CARLOS], { titulo: "Cotización enviada", cuerpo: "y" })).toBe(1);
    expect(pushes.map((p) => p.endpoint)).toEqual(["https://fcm.example.test/carlos-android"]);
  });
});

describe("solo por la app (avisos_solo_app, 28-nov-2026)", () => {
  // Carlos Romero tiene la app activada (prueba anterior); Beto no.
  const CARLOS = "593998545638";
  const porWhatsApp = () => vi.mocked(wa.sendAdvisorText).mock.calls.map((c) => String(c[1]));
  const ponerSolo = (telefonos: string[]) => sql`
    insert into settings (key, value) values ('avisos_solo_app', ${sql.json({ telefonos })})
    on conflict (key) do update set value = excluded.value
  `;

  it("lo urgente a quien pidió solo app le llega SOLO por la app; al otro, por WhatsApp", async () => {
    await ponerSolo([`+${CARLOS}`]);
    try {
      await avisar(await conversacion(), "human_requested", "t:solo-urgente");
      const todas = (await filas("t:solo-urgente")).filter((f) => [CARLOS, SIN_APP].includes(f.recipient_phone));
      expect(Object.fromEntries(todas.map((f) => [f.recipient_phone, f.channel]))).toEqual({ [CARLOS]: "app", [SIN_APP]: "whatsapp" });
      expect(porWhatsApp()).not.toContain(CARLOS);
      expect(porWhatsApp()).toContain(SIN_APP);
    } finally {
      await ponerSolo([]);
    }
  });

  it("si está en la lista pero NO tiene la app, sigue recibiendo por WhatsApp", async () => {
    await ponerSolo([SIN_APP]);
    try {
      expect(app.esSoloApp(await app.soloPorLaApp(), SIN_APP)).toBe(false);
      await avisar(await conversacion(), "human_requested", "t:solo-sin-app");
      expect(porWhatsApp()).toEqual(expect.arrayContaining([CON_APP, SIN_APP]));
    } finally {
      await ponerSolo([]);
    }
  });

  it("si la app no recibe el aviso, sale por WhatsApp aunque haya pedido solo app", async () => {
    await ponerSolo([CARLOS]);
    pushFalla = true;
    try {
      await avisar(await conversacion(), "human_requested", "t:solo-push-caido");
      expect(porWhatsApp()).toEqual(expect.arrayContaining([CARLOS, SIN_APP]));
    } finally {
      await ponerSolo([]);
    }
  });

  it("al que recibe solo por la app el panel no le dice «No te están llegando los avisos»", async () => {
    const { miVentana } = await import("../src/services/ventanaDelAsesor.js");
    const usuario = { id: "carlos.romero", nombre: "Carlos Romero" };
    await sql`update advisors set ventana_hasta = null where telefono = ${CARLOS}`;
    // R-14: basta con tener la app activada; ya no hace falta estar en la lista.
    const v = await miVentana(usuario);
    expect(v.estado).toBe("abierta");
    expect(v.soloApp).toBe(true);
  });
});

describe("una sola app para las dos marcas (5-dic-2026)", () => {
  const porWhatsApp = () => vi.mocked(wa.sendAdvisorText).mock.calls.map((c) => String(c[1]));
  const ponerSolo = (telefonos: string[]) => sql`
    insert into settings (key, value) values ('avisos_solo_app', ${sql.json({ telefonos })})
    on conflict (key) do update set value = excluded.value
  `;
  let pedidos: { url: string; clave: string; cuerpo: { telefonos: string[]; usuarios: string[]; aviso: { titulo: string; ruta?: string } } }[] = [];
  /** La otra marca «entrega» a estos tel9. */
  let llegaAllaA: string[] = [];

  beforeAll(() => {
    process.env.MARCA_HERMANA_URL = "https://hermana.example.test";
    process.env.MARCA_HERMANA_KEY = "clave-de-alla";
    app._usarPedidoALaHermana(async (url, clave, cuerpo) => {
      const c = JSON.parse(cuerpo);
      pedidos.push({ url, clave, cuerpo: c });
      const llegaron = (c.telefonos as string[]).filter((t) => llegaAllaA.includes(t));
      return { enviados: llegaron.length, telefonos: llegaron };
    });
  });
  beforeEach(() => { pedidos = []; llegaAllaA = []; });

  it("a quien no tiene la app aquí se le pasa el aviso a la app de la otra marca; si le llegó allá, ya no va por WhatsApp (R-14)", async () => {
    llegaAllaA = [SIN_APP.slice(-9)];
    const id = await conversacion();
    await avisar(id, "human_requested", "t:hermana");
    expect(pedidos).toHaveLength(1);
    expect(pedidos[0].url).toBe("https://hermana.example.test/api/hub/push-de-hermana");
    expect(pedidos[0].clave).toBe("clave-de-alla");
    expect(pedidos[0].cuerpo.telefonos).toContain(SIN_APP.slice(-9));
    expect(pedidos[0].cuerpo.aviso.ruta).toBe(`#/ticket/${id}`);
    expect(pedidos[0].cuerpo.aviso.titulo).toContain(" · ");
    // Tener la app en la otra marca cuenta igual que tenerla acá.
    expect(porWhatsApp()).not.toContain(SIN_APP);
    const beto = (await filas("t:hermana")).find((f) => f.recipient_phone === SIN_APP);
    expect(beto).toMatchObject({ channel: "app", status: "sent" });
  });

  it("quien pidió todo por la app y lo recibió en la otra marca NO recibe WhatsApp", async () => {
    llegaAllaA = [SIN_APP.slice(-9)];
    await ponerSolo([SIN_APP]);
    try {
      await avisar(await conversacion(), "human_requested", "t:hermana-solo");
      expect(porWhatsApp()).not.toContain(SIN_APP);
      const beto = (await filas("t:hermana-solo")).find((f) => f.recipient_phone === SIN_APP);
      expect(beto).toMatchObject({ channel: "app", status: "sent" });
    } finally {
      await ponerSolo([]);
    }
  });

  it("si la otra marca no lo entrega, quien pidió solo app recibe por WhatsApp: nadie se queda sin aviso", async () => {
    await ponerSolo([SIN_APP]);
    try {
      await avisar(await conversacion(), "human_requested", "t:hermana-caida");
      expect(pedidos).toHaveLength(1);
      expect(porWhatsApp()).toContain(SIN_APP);
    } finally {
      await ponerSolo([]);
    }
  });

  it("lo que llega de la otra marca se entrega aquí marcado «hermana» y no rebota", async () => {
    // Carlos Romero tiene la app en este panel (prueba de arriba).
    const r = await app.recibirPushDeHermana({
      telefonos: ["998545638", "990000002"], usuarios: ["nadie"],
      aviso: { titulo: "Mundillantas · Cotización enviada", cuerpo: "Carla", ruta: "#/ticket/7", etiqueta: "x" },
    });
    expect(r.telefonos).toEqual(["998545638"]);
    expect(r.enviados).toBe(1);
    expect(pushes).toHaveLength(1);
    expect(pushes[0].aviso).toMatchObject({ titulo: "Mundillantas · Cotización enviada", ruta: "#/ticket/7", marca: "hermana" });
    expect(pedidos).toHaveLength(0);
    // Una ruta rara no pasa tal cual.
    await app.recibirPushDeHermana({ telefonos: ["998545638"], aviso: { titulo: "x", ruta: "https://malo.example" } });
    expect(pushes[1].aviso.ruta).toBe("#/avisos");
    expect((await app.recibirPushDeHermana({ telefonos: ["998545638"], aviso: {} })).enviados).toBe(0);
  });
});
