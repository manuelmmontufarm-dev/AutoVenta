/**
 * SPRINT 3 (auditoría 9-dic-2026), familia «Seguimiento automático que no lee
 * el chat» — 66 errores en 57 chats de Santo Domingo; «¿Le agendo una cita?»
 * respondido el 4 % (71 enviados en Competimotor).
 *
 * Contextos armados con los HECHOS reales de cada chat (lámina, botón tocado,
 * cotización, lo último que escribió el cliente). Lo que junta la base está en
 * `services/followUps.ts` (`llantaDelSeguimiento`) y se ejercita en el
 * simulador; acá, el texto (`domain/followUpMessages.ts`) y los detectores puros.
 */
import { describe, expect, it } from "vitest";

process.env.NEGOCIO = "mundillantas";
delete process.env.IDENTIDAD;
process.env.OPENAI_API_KEY ??= "test";
process.env.DATABASE_URL ??= "postgresql://localhost/autoventa_medida_falsa";
process.env.WHATSAPP_TOKEN ??= "test";
process.env.WHATSAPP_APP_SECRET ??= "test";
process.env.WHATSAPP_VERIFY_TOKEN ??= "test";
process.env.WHATSAPP_PHONE_ID ??= "test";

const { buildContextualFollowUpMessage } = await import("../src/domain/followUpMessages.js");
type Ctx = import("../src/domain/followUpMessages.js").FollowUpMessageContext;
const { laElegidaEnElHilo, objecionALaLlanta, rechazaLaLlanta } = await import("../src/domain/llantaDelSeguimiento.js");
const { dondeEstaElCliente } = await import("../src/domain/fueraDeCobertura.js");

const INCLUIDO = "Comprando las 4 le incluye sin costo enllantaje, balanceo, nitrógeno y alineación, y el mantenimiento cada 10.000 km (rotación, revisión mecánica y nitrógeno)";
const DIRECCION = "Vía Quevedo km 1½ y Juan León Mera";
const MAPA = `📍 *Competimotor* (${DIRECCION}): https://maps.app.goo.gl/abc`;
const conPregunta = { incluido: INCLUIDO, direccion: DIRECCION };

/** Competimotor 3810 (9-dic): lámina Winrun R330 / Kenda KR20 (recomendada) / Townhall; tocó «2 · WINRUN R330». */
const ctx3810: Ctx = {
  stage: "seleccionando",
  tireSize: "205/55R16",
  optionsCount: 3,
  storeNames: ["Competimotor"],
  seguimientoConPregunta: conPregunta,
  recomendada: { nombre: "WINRUN R330", efectivo: 59.8, cantidad: 4, origen: "elegida", medida: "205/55R16", medidaConfirmada: true, objecion: null },
};

describe("B1 · la llanta nombrada: cotizada → elegida → recomendada", () => {
  it("3810: eligió la Winrun (botón «2») — el 1.º habla de la que ELIGIÓ, no de la recomendada", () => {
    const uno = buildContextualFollowUpMessage(ctx3810, "in_window_first");
    expect(uno).toMatch(/WINRUN R330 205\/55R16/);
    expect(uno).toMatch(/\$59\.80/);
    expect(uno).not.toMatch(/recomend/i);
    expect(uno).toMatch(/eligió/);
    expect(uno).toMatch(/¿se la cotizo\?$/);
  });

  // La elección se lee con los dueños del Sprint 2 (`loQueEligio`, la oferta
  // aceptada), sobre el hilo con los hechos guardados al enviar.
  type Fila = import("../src/domain/ofertaVigente.js").FilaDelHilo;
  const bot = (content: string, metadata: Record<string, unknown> = { oferta: null }): Fila => ({ role: "assistant", content, metadata, author_kind: "bot" });
  const cliente = (content: string): Fila => ({ role: "user", content });

  // 3225 (4-dic): lámina 235/70R16; la lista escrita la mostró en este orden.
  const vitrina3225 = [
    { codigo: "A0553", marca: "WINRUN", diseno: "MAXCLAW A/T", medida: "235/70R16" },
    { codigo: "A0270", marca: "KENDA", diseno: "KR601", medida: "235/70R16" },
    { codigo: "A0067", marca: "FALKEN", diseno: "WILDPEAK A/T 4W", medida: "235/70R16" },
  ];
  const lista3225 = [
    { codigo: "A0553", nombre: "WINRUN MAXCLAW A/T", precio_con_iva: 110.4, efectivo_con_iva: 100.05 },
    { codigo: "A0270", nombre: "KENDA KR601", precio_con_iva: 160.95 },
    { codigo: "A0067", nombre: "FALKEN WILDPEAK A/T 4W", precio_con_iva: 223.1, efectivo_con_iva: 202.4 },
  ];
  const escalones3225 = {
    economica: { codigo: "A0553", nombre: "WINRUN MAXCLAW A/T", precio_con_iva: 110.4 },
    equilibrada: { codigo: "A0270", nombre: "KENDA KR601", precio_con_iva: 160.95 },
    premium: { codigo: "A0067", nombre: "FALKEN WILDPEAK A/T 4W", precio_con_iva: 223.1 },
  };
  const LISTA_ESCRITA = "1 · WINRUN MAXCLAW A/T — 4 llantas: *$441.60* con tarjeta ($110.40 c/u)\n2 · KENDA KR601 — 4 llantas: *$643.80*\n3 · FALKEN WILDPEAK A/T 4W — 4 llantas: *$892.40*";
  const lamina = (metadata: Record<string, unknown> = { piece: "options" }) => bot("Opciones enviadas: WINRUN MAXCLAW A/T · KENDA KR601 · FALKEN WILDPEAK A/T 4W", metadata);
  const elegida = (hilo: Fila[]) => laElegidaEnElHilo({ hilo, desde: 1, vitrina: vitrina3225, escalones: escalones3225, lista: lista3225 });

  it("3225: «2 necesito de 110.40» elige la Winrun por su precio", () => {
    expect(elegida([lamina(), bot(LISTA_ESCRITA), bot("¿Con cuál se queda?"), cliente("2 necesito de  110.40  dónde es ? Sector norte de Quito")])).toBe("A0553");
  });

  it("3810: el botón «2» (entra como «la 2») elige la segunda de la lista", () => {
    expect(elegida([lamina(), bot(LISTA_ESCRITA), bot("¿Con cuál se queda, la 1, la 2 o la 3?"), cliente("la 2")])).toBe("A0270");
  });

  it("Mundillantas 281: el sí a la oferta de UNA llanta fuera de la lámina la elige (TH-93 → «Si» → «Cuánto salen»)", () => {
    const oferta = { tipo: "oferta_de_cotizar", clase: "una", codigo: "TH93-195", medida: "195/55R15" };
    const hilo = [
      lamina(), bot(LISTA_ESCRITA), bot("¿Con cuál se queda, la 1 o la 2?"),
      cliente("Con la que vale 200 las cuatro"),
      bot("Entiendo, la de $200 por las 4 llantas es la *TOWNHALL TH-93* en 195/55R15."),
      bot("¿Le cotizo la TOWNHALL TH-93 en 195/55R15?", { oferta }),
      cliente("Esa son"),
      bot("Aclaro que la TOWNHALL TH-93 de $200 las 4 es en 195/55R15."),
      bot("¿Se la cotizo?", { oferta }),
      cliente("Si"),
      cliente("Cuánto salen"),
      bot("Las 4 TOWNHALL TH-93 en 195/55R15 salen en *$200.00*…"),
      bot("¿Se la cotizo? 😊", { oferta }),
    ];
    expect(elegida(hilo)).toBe("TH93-195");
  });

  it("sano: sin elección ni sí a una oferta no hay elegida (sigue la recomendada)", () => {
    const oferta = { tipo: "oferta_de_cotizar", clase: "una", codigo: "TH93-195" };
    expect(elegida([lamina(), bot(LISTA_ESCRITA), bot("¿Con cuál se queda?"), cliente("Buenos días")])).toBeNull();
    // La oferta sin contestar no es una elección.
    expect(elegida([lamina(), bot(LISTA_ESCRITA), cliente("Buenos días"), bot("¿Le cotizo la TOWNHALL TH-93?", { oferta })])).toBeNull();
    // Un hilo viejo sin el hecho de la oferta no adivina por el texto del bot.
    expect(elegida([lamina(), bot("¿Le cotizo la TOWNHALL TH-93?", { oferta: { tipo: "oferta_de_cotizar", clase: "una" } }), cliente("Si")])).toBeNull();
  });
});

describe("B2 · sin medida confirmada por el cliente no se nombra llanta con medida", () => {
  // 3640 (8-dic): escribió «185/15»; la lámina mezclaba 185/55R15 y 185/60R15 y el
  // seguimiento dijo «WINRUN R330 185R15» con precio.
  const ctx3640: Ctx = {
    stage: "medida_confirmada", tireSize: "185R15", optionsCount: 3, storeNames: ["Competimotor"],
    seguimientoConPregunta: conPregunta,
    recomendada: { nombre: "WINRUN R330", efectivo: 59.8, cantidad: 4, origen: "recomendada", medida: "185/55R15", medidaConfirmada: false, objecion: null },
  };
  it.each(["in_window_first", "in_window_second"] as const)("3640 %s: pide la medida, sin llanta ni precio", (kind) => {
    const texto = buildContextualFollowUpMessage(ctx3640, kind);
    expect(texto).not.toMatch(/WINRUN|185R15|\$/);
    expect(texto).toMatch(/medida/);
    expect(texto).toMatch(/costado/);
  });
  // Simulador (10-dic): el Guardián tiene «MEDIDA ESCRITA POR EL CLIENTE: 185R15» y
  // tumbaba el «¿me escribe la medida?». Con lo que escribió, la pregunta nombra
  // las dos medidas (la suya y la de la lámina): eso es confirmar, no re-preguntar.
  it.each(["in_window_first", "in_window_second"] as const)("3640 %s: nombra la que escribió y la de la lámina, sin llanta ni precio", (kind) => {
    const ctx = { ...ctx3640, recomendada: { ...ctx3640.recomendada!, medidaDelCliente: "185R15" } };
    const texto = buildContextualFollowUpMessage(ctx, kind) ?? "";
    expect(texto).not.toMatch(/WINRUN|\$/);
    expect(texto).toMatch(/185R15/);
    expect(texto).toMatch(/185\/55R15/);
  });
});

describe("B2 · la medida escrita con puntos y equis cuenta como confirmada (3810)", () => {
  it("«205 x55. X16» confirma 205/55R16; «185/15» no confirma 185/55R15", async () => {
    const { medidaConfirmadaPorCliente } = await import("../src/domain/medidaConfirmada.js");
    expect(medidaConfirmadaPorCliente("205/55R16", ["Tienes llantas 205 x55. X16"])).toBe(true);
    expect(medidaConfirmadaPorCliente("205/55R16", ["205.55.16"])).toBe(true);
    expect(medidaConfirmadaPorCliente("185/55R15", ["185/15"])).toBe(false);
  });
});

describe("B3 · tras «está caro» o un rechazo no se recuerda la misma", () => {
  it("objecionALaLlanta lee lo último del cliente (3038, 2022, 2052, 2892, Mundillantas 111)", () => {
    expect(objecionALaLlanta(["N9", "La verdad ninguna  gracias"])).toBe("rechazo");
    expect(objecionALaLlanta(["Muy caro mil disculpas"])).toBe("precio");
    expect(objecionALaLlanta(["Muy caro"])).toBe("precio");
    expect(objecionALaLlanta(["No gracias"])).toBe("rechazo");
    expect(objecionALaLlanta(["Otra marca"])).toBe("rechazo");
    expect(objecionALaLlanta(["[El cliente reaccionó con 😢 a un mensaje]"])).toBeNull();
    // Elegir después de objetar deja la objeción atrás.
    expect(objecionALaLlanta(["la 2", "muy caro"])).toBeNull();
    expect(objecionALaLlanta(["Con la que vale 200 las cuatro"])).toBeNull();
    expect(rechazaLaLlanta("No me sirve gracias")).toBe(true);
    expect(rechazaLaLlanta("tiene en 205/55R16?")).toBe(false);
  });

  // 3038 (4-dic): «La verdad ninguna gracias» y el seguimiento empujó la Falken de $809.60.
  const ctx3038: Ctx = {
    stage: "seleccionando", tireSize: "235/70R16", optionsCount: 4, storeNames: ["Competimotor"],
    seguimientoConPregunta: conPregunta,
    recomendada: {
      nombre: "FALKEN WILDPEAK A/T 4W", efectivo: 202.4, cantidad: 4, origen: "recomendada", medida: "235/70R16", medidaConfirmada: true,
      objecion: "rechazo",
      masBarata: { nombre: "WINRUN MAXCLAW A/T", medida: "235/70R16", efectivo: 100.05, cantidad: 4 },
    },
  };
  it("3038: ofrece la más barata de su medida, no la Falken", () => {
    const uno = buildContextualFollowUpMessage(ctx3038, "in_window_first");
    expect(uno).not.toMatch(/FALKEN|\$202\.40|\$809\.60/);
    expect(uno).toMatch(/WINRUN MAXCLAW A\/T 235\/70R16/);
    expect(uno).toMatch(/\$100\.05/);
    const dos = buildContextualFollowUpMessage(ctx3038, "in_window_second");
    expect(dos).not.toMatch(/FALKEN|agendo/i);
  });

  it("sin una más barata que ofrecer, no nombra llanta ni precio", () => {
    const sin = { ...ctx3038, recomendada: { ...ctx3038.recomendada!, masBarata: null } };
    for (const kind of ["in_window_first", "in_window_second"] as const) {
      const t = buildContextualFollowUpMessage(sin, kind);
      expect(t).not.toMatch(/FALKEN|WINRUN|\$/);
      expect(t).toMatch(/\?$/);
    }
  });

  // 2022 (28-nov): «Muy caro mil disculpas» y tres horas después «Su cotización… sigue vigente… ¿Se la separo?».
  it("2022: con cotización y «muy caro», no le repite «¿Se la separo?» con el mismo precio", () => {
    const ctx2022: Ctx = {
      stage: "cotizacion_enviada", tireSize: "225/50R17", quoteNumber: "COT-2022", storeNames: ["Competimotor"],
      seguimientoConPregunta: conPregunta, storeLinks: MAPA,
      recomendada: { nombre: "PRESA PSAS1", efectivo: 119.99, cantidad: 4, origen: "cotizada", medida: "225/50R17", medidaConfirmada: true, objecion: "precio", masBarata: null },
    };
    const uno = buildContextualFollowUpMessage(ctx2022, "in_window_first");
    expect(uno).not.toMatch(/¿Se la separo\?|\$119\.99|\$479\.96/);
    const dos = buildContextualFollowUpMessage(ctx2022, "in_window_second");
    expect(dos).not.toMatch(/agendo/i);
  });
});

describe("B4 · «¿Le agendo una cita?» solo con cotización enviada", () => {
  it("3810 / 3461 / 422: el 2.º sin cotización pregunta por la llanta, sin cita y sin el INCLUYE", () => {
    const dos = buildContextualFollowUpMessage(ctx3810, "in_window_second");
    expect(dos).not.toMatch(/agendo/i);
    expect(dos).not.toMatch(/incluye/i);
    expect(dos).toMatch(/WINRUN R330/);
    expect(dos).toMatch(/¿Se la cotizo\?$/);
  });

  it("Mundillantas 59: cotización VIEJA (antes de la lámina nueva) no es «su cotización sigue vigente»", () => {
    const ctx59: Ctx = {
      stage: "seleccionando", tireSize: "175/70R13", quoteNumber: "COT-VIEJA", optionsCount: 2, storeNames: ["Mundillantas Falken", "Mundillantas Kenda"],
      seguimientoConPregunta: { incluido: INCLUIDO, direccion: "" },
      recomendada: { nombre: "KENDA KR23", efectivo: 50, cantidad: 4, origen: "recomendada", medida: "175/70R13", medidaConfirmada: true, objecion: null },
    };
    const uno = buildContextualFollowUpMessage(ctx59, "in_window_first");
    expect(uno).not.toMatch(/sigue vigente|165\/70R13/);
    expect(buildContextualFollowUpMessage(ctx59, "in_window_second")).not.toMatch(/agendo/i);
  });

  it("108 / 2979: etapa «seguimiento_venta» sin visita ni compromiso → no «Sobre su visita»", () => {
    const ctx = { ...ctx3810, stage: "seguimiento_venta" as const };
    const uno = buildContextualFollowUpMessage(ctx, "in_window_first");
    expect(uno).not.toMatch(/visita/i);
    expect(uno).toMatch(/WINRUN R330/);
  });
});

describe("B5 · cliente de otra ciudad", () => {
  it("2210: «Disculpe vivo en Olon» es otra ciudad (sin mapa ni cita; sin cotización no hay seguimiento)", () => {
    expect(dondeEstaElCliente("Disculpe vivo en Olon")).toMatchObject({ estado: "fuera", ciudad: "Olón" });
  });

  it("3225: «2 necesito de 110.40 dónde es ? Sector norte de Quito» dice dónde está (fuera, Quito)", () => {
    expect(dondeEstaElCliente("2 necesito de  110.40  dónde es ? Sector norte de Quito")).toMatchObject({ estado: "fuera", ciudad: "Quito" });
    // Sano: nombrar un sector sin ciudad lejana no saca a nadie de cobertura.
    expect(dondeEstaElCliente("necesito 2 llantas para el carro, vivo en el sector norte de la ciudad")?.estado).not.toBe("fuera");
    expect(dondeEstaElCliente("dónde es ? sector norte de Santo Domingo")?.estado).not.toBe("fuera");
  });

  // Competimotor 3225 (4-dic): «2 necesito de 110.40 dónde es ? Sector norte de Quito».
  // Fuera de cobertura y etapa seguimiento_venta (llegó por el mapa del turno): el
  // simulador redactó «😊 Sobre su visita, ¿qué día le queda mejor para pasar a
  // Competimotor?» y «🚗 Me quedé pendiente de su visita…»; el Guardián los tumbó.
  const ctx3225: Ctx = {
    stage: "seguimiento_venta", tireSize: "235/70R16", optionsCount: 4, storeNames: ["Competimotor"], storeLinks: MAPA,
    sinVisita: "fuera_de_cobertura", seguimientoConPregunta: conPregunta,
    recomendada: { nombre: "WINRUN MAXCLAW A/T", efectivo: 100.05, cantidad: 2, origen: "elegida", medida: "235/70R16", medidaConfirmada: true, objecion: null },
  };
  it.each(["in_window_first", "in_window_second"] as const)("3225 %s: fuera de cobertura habla de la que eligió, sin visita, dirección ni cita", (kind) => {
    const texto = buildContextualFollowUpMessage(ctx3225, kind);
    expect(texto).toMatch(/WINRUN MAXCLAW A\/T 235\/70R16/);
    expect(texto).not.toMatch(/visita|Estamos en|📍|cita|pasar/i);
  });
  it("3225 con cotización: el 2.º no ofrece cita ni dirección", () => {
    const ctx = { ...ctx3225, stage: "cotizacion_enviada" as const, quoteNumber: "COT-3225", recomendada: { ...ctx3225.recomendada!, origen: "cotizada" as const } };
    const dos = buildContextualFollowUpMessage(ctx, "in_window_second");
    expect(dos).toMatch(/WINRUN MAXCLAW A\/T/);
    expect(dos).not.toMatch(/visita|Estamos en|📍|cita|INCLUYE|le incluye/i);
  });
  it("fuera de cobertura SIN llanta nombrada no recibe «Sobre su visita»", () => {
    const ctx: Ctx = { stage: "seguimiento_venta", tireSize: "235/70R16", storeNames: ["Competimotor"], sinVisita: "fuera_de_cobertura", seguimientoConPregunta: conPregunta };
    for (const kind of ["in_window_first", "in_window_second"] as const) {
      expect(buildContextualFollowUpMessage(ctx, kind)).not.toMatch(/visita|pasar|📍|Estamos en/i);
    }
  });
  it("sano: el mismo chat EN cobertura sigue igual", () => {
    const ctx = { ...ctx3225, sinVisita: null };
    expect(buildContextualFollowUpMessage(ctx, "in_window_first")).toBe(
      "🛞 Sobre la que eligió, la *WINRUN MAXCLAW A/T 235/70R16*: pagando en efectivo o transferencia le queda en *$100.05* c/u (*$200.10* las 2). Si le sirve, ¿se la cotizo?",
    );
    expect(buildContextualFollowUpMessage(ctx, "in_window_second")).toBe("😊 Sigo pendiente de la que eligió, la *WINRUN MAXCLAW A/T 235/70R16*. ¿Se la cotizo?");
  });
});

describe("B6 · la dirección va una sola vez", () => {
  it("con cotización, el 2.º lleva el bloque de mapas y NO repite «Estamos en…»", () => {
    const ctx: Ctx = {
      stage: "cotizacion_enviada", tireSize: "205/55R16", quoteNumber: "COT-1", storeNames: ["Competimotor"], storeLinks: MAPA,
      seguimientoConPregunta: conPregunta,
      recomendada: { nombre: "WINRUN R330", efectivo: 59.8, cantidad: 4, origen: "cotizada", medida: "205/55R16", medidaConfirmada: true, objecion: null },
    };
    const dos = buildContextualFollowUpMessage(ctx, "in_window_second");
    expect(dos.split("Vía Quevedo").length - 1).toBe(1);
    expect(dos).toMatch(/¿Le agendo una cita\?/);
  });

  it("Mundillantas 33: pegar los mapas sobre un texto que ya los traía no duplica los locales", async () => {
    const { conMapasPegados } = await import("../src/services/followUps.js");
    const bloque = "📍 *Mundillantas Falken* (Vía Quevedo km 2 y Manuel Borrero): https://maps.app.goo.gl/f\n📍 *Mundillantas Kenda* (Av. Quito y Río Toachi): https://maps.app.goo.gl/k";
    const ctx: Ctx = { stage: "cotizacion_enviada", quoteNumber: "COT-33", storeLinks: bloque };
    const texto = `😊 Comprando las 4 le incluye sin costo… ¿Le agendo una cita?\n${bloque}`;
    const final = conMapasPegados(texto, ctx, "in_window_second");
    expect(final.split("Mundillantas Falken").length - 1).toBe(1);
    expect(final.split("Mundillantas Kenda").length - 1).toBe(1);
    expect(final.endsWith(bloque)).toBe(true);
  });
});

describe("Caso sano: con cotización y sin objeción, como siempre", () => {
  const cotizada: Ctx = {
    stage: "cotizacion_enviada", tireSize: "225/65R17", quoteNumber: "COT-X", storeNames: ["Competimotor"],
    seguimientoConPregunta: conPregunta,
    recomendada: { nombre: "TOURADOR FORCE A/T X", efectivo: 120.5, cantidad: 4, origen: "cotizada", medida: "225/65R17", medidaConfirmada: true, objecion: null },
  };
  it("1.º: «Su cotización … sigue vigente … ¿Se la separo?»", () => {
    expect(buildContextualFollowUpMessage(cotizada, "in_window_first")).toBe(
      "🛞 Su cotización de *4 llantas TOURADOR FORCE A/T X 225/65R17* sigue vigente. Pagando en efectivo o transferencia le queda en *$120.50* c/u (*$482.00* las 4). ¿Se la separo?",
    );
  });
  it("2.º: lo incluido + dónde + «¿Le agendo una cita?»", () => {
    expect(buildContextualFollowUpMessage(cotizada, "in_window_second")).toBe(`😊 ${INCLUIDO}. Estamos en ${DIRECCION}. ¿Le agendo una cita?`);
  });
});
