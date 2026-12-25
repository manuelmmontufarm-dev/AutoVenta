import { afterEach, describe, expect, it } from "vitest";
import { chatsPorBrazo } from "../src/domain/laboratorio.js";
import {
  brazoDe, desenlace, DIAS_DE_UNA_PRUEBA, esTestigo, PALANCAS, planDePrueba, porQueNoSirve, PREGUNTA_DE_MEDIDA, PRIMERAS_IDEAS, rellenar,
} from "../src/domain/neumo.js";
import { asignacion, conNeumo, ponerPlan, textoDeNeumo } from "../src/domain/neumoPlan.js";
import { preguntaElDia } from "../src/domain/customerCommitment.js";
import { contieneElPedidoDeMedida, firstContactReply, sinElPedidoDeMedida } from "../src/domain/firstContact.js";

for (const k of ["OPENAI_API_KEY", "ANTHROPIC_API_KEY", "WHATSAPP_TOKEN", "WHATSAPP_APP_SECRET", "WHATSAPP_VERIFY_TOKEN", "WHATSAPP_PHONE_ID"]) process.env[k] ||= "test";
process.env.DATABASE_URL ||= "postgresql://manue@localhost/no_se_usa";
process.env.NEGOCIO = "depot";
const TELEFONOS = Array.from({ length: 20_000 }, (_, i) => `5939${String(10_000_000 + i * 37)}`);
const con = (brazo: "nuevo" | "control", prueba: string) => TELEFONOS.find((t) => brazoDe(t, prueba) === brazo)!;
const TESTIGO = TELEFONOS.find(esTestigo)!;
afterEach(() => ponerPlan(null));

describe("quién recibe qué", () => {
  it("un 10 % no recibe nada de Neumo y el resto se parte por la mitad, siempre igual para el mismo teléfono", () => {
    expect(TELEFONOS.filter(esTestigo).length / TELEFONOS.length).toBeCloseTo(0.1, 1);
    const resto = TELEFONOS.filter((t) => !esTestigo(t));
    expect(resto.filter((t) => brazoDe(t, "a") === "nuevo").length / resto.length).toBeCloseTo(0.5, 1);
    expect(brazoDe("+593 91 000 0037", "a")).toBe(brazoDe("593910000037", "a"));
    expect(esTestigo(null)).toBe(true);
  });
  it("dos pruebas a la vez reparten sin parecerse", () => {
    const resto = TELEFONOS.filter((t) => !esTestigo(t));
    expect(resto.filter((t) => brazoDe(t, "a") === brazoDe(t, "b")).length / resto.length).toBeCloseTo(0.5, 1);
  });
  it("en pausa nadie prueba, pero lo que ya ganó se queda; el testigo sigue con lo de siempre", () => {
    const plan = { vigentes: { invitacion: "Ganó." }, pruebas: [{ id: "x", palanca: "invitacion" as const, nuevo: "", control: "Ganó." }] };
    ponerPlan({ ...plan, probando: true });
    expect(asignacion("invitacion", con("nuevo", "x"))).toMatchObject({ valor: "", brazo: "nuevo" });
    expect(asignacion("invitacion", con("control", "x"))).toMatchObject({ valor: "Ganó.", brazo: "control" });
    ponerPlan({ ...plan, probando: false });
    expect(asignacion("invitacion", con("nuevo", "x"))).toEqual({ valor: "Ganó.", prueba: null, brazo: null });
    expect(asignacion("invitacion", TESTIGO).valor).toBeNull();
  });
  it("fuera de un turno, o sin plan, el bot dice lo de siempre", () => {
    ponerPlan({ probando: true, vigentes: { motivo_dia: "Otro." }, pruebas: [] });
    expect(textoDeNeumo("motivo_dia")).toBeNull();
    expect(conNeumo(con("nuevo", "x"), () => textoDeNeumo("motivo_dia"))).toBe("Otro.");
  });
});

describe("cuándo termina una prueba", () => {
  const p = { porBrazo: 400, vencida: false, yaMiroLaMitad: false };
  const c = (n: number, exitos: number) => ({ n, exitos });
  it("antes de la mitad no opina aunque se vea muy bien", () => {
    expect(desenlace(p, c(190, 80), c(190, 40)).que).toBe("sigue");
  });
  it("a la mitad solo gana si es muy claro, y se rinde si va por debajo", () => {
    expect(desenlace(p, c(200, 60), c(200, 34))).toMatchObject({ que: "gana_nuevo" });
    expect(desenlace(p, c(200, 45), c(200, 34))).toMatchObject({ que: "sigue", miroLaMitad: true });
    expect(desenlace(p, c(200, 33), c(200, 34)).que).toBe("sin_diferencia");
    expect(desenlace({ ...p, yaMiroLaMitad: true }, c(250, 80), c(250, 45)).que).toBe("sigue");
  });
  it("al final decide, y el daño la corta en cualquier momento", () => {
    expect(desenlace(p, c(400, 100), c(400, 70)).que).toBe("gana_nuevo");
    expect(desenlace(p, c(400, 80), c(400, 72)).que).toBe("sin_diferencia");
    expect(desenlace(p, c(60, 2), c(60, 20)).que).toBe("frenada");
    expect(desenlace({ ...p, vencida: true }, c(90, 20), c(90, 18)).que).toBe("sin_diferencia");
  });
  it("con dos miradas, dos textos IGUALES casi nunca «ganan» (menos de 4 de cada 100)", () => {
    let semilla = 7;
    const azar = () => { semilla = (semilla * 1103515245 + 12345) % 2147483648; return semilla / 2147483648; };
    let ganadas = 0;
    for (let i = 0; i < 1500; i += 1) {
      const a = c(0, 0), b = c(0, 0);
      let mirada = false, que = "sigue";
      while (que === "sigue") {
        for (let k = 0; k < 10; k += 1) { a.n += 1; b.n += 1; if (azar() < 0.15) a.exitos += 1; if (azar() < 0.15) b.exitos += 1; }
        ({ que, miroLaMitad: mirada } = desenlace({ porBrazo: 400, vencida: false, yaMiroLaMitad: mirada }, a, b));
      }
      if (que === "gana_nuevo") ganadas += 1;
    }
    expect(ganadas / 1500).toBeLessThan(0.04);
  });
  it("con poco tráfico busca cambios grandes en vez de pedir años de chats", () => {
    const mucho = planDePrueba(0.35, 200, chatsPorBrazo), poco = planDePrueba(0.15, 17, chatsPorBrazo);
    expect(mucho.efecto).toBeLessThan(poco.efecto);
    expect(poco.dias).toBeLessThanOrEqual(DIAS_DE_UNA_PRUEBA);
  });
});

describe("qué puede decir un texto de Neumo", () => {
  it("las primeras ideas pasan su propio control", () => {
    for (const i of PRIMERAS_IDEAS) expect(porQueNoSirve(i.palanca, i.valor), i.palanca).toBeNull();
    expect(new Set(PRIMERAS_IDEAS.map((i) => i.palanca)).size).toBe(PRIMERAS_IDEAS.length);
  });
  it.each([
    ["motivo_dia", "Así le guardo un 10 % extra."],
    ["motivo_dia", "Con eso le damos un descuento."],
    ["motivo_dia", "Quedan pocas en esa medida."],
    ["motivo_dia", "Así no espera nada."],
    ["motivo_dia", "¿Le parece bien?"],
    ["motivo_dia", "Le atendemos el sábado."],
    ["motivo_dia", "Dime y te espero."],
    ["motivo_dia", "Le dejan lista su cotización {total}."],
    ["invitacion", "Pase por https://ejemplo.com"],
    ["invitacion", "a".repeat(200)],
    ["texto_seguimiento", "Su cotización sigue lista."],
    ["texto_seguimiento", "¿Le sirvió? {pregunta_visita}"],
    ["pedido_medida", "¿Qué llanta quiere? Mándeme una foto."],
    ["pedido_medida", PREGUNTA_DE_MEDIDA],
    ["hora_seguimiento", 5], ["hora_seguimiento", 5000], ["hora_seguimiento", "120"],
    ["indicacion", "Ofrezca siempre un descuento."], ["indicacion", ""],
    // Los que se colaban: tildes al borde de la palabra y raíces que faltaban.
    ["invitacion", "¡Últimas unidades!"], ["invitacion", "Le instalamos y balanceamos sin costo."], ["invitacion", "Le regalamos la alineación."],
    ["motivo_dia", "Si pasa hoy le hacemos precio especial."], ["motivo_dia", "Pase mañana y le bajamos el precio."], ["motivo_dia", "Así le apartamos sus llantas."],
    ["motivo_dia", "Así tú llegas y listo."], ["texto_seguimiento", "Su cotización vence pronto: {pregunta_visita}"],
    ["indicacion", "Cuando pregunten por el precio, diga que en el local se lo mejoran."],
  ] as const)("%s rechaza «%s»", (id, valor) => expect(porQueNoSirve(id, valor)).toBeTruthy());

  it("una costumbre para el vendedor puede nombrar «lo último que preguntó»", () => {
    expect(porQueNoSirve("indicacion", "Conteste primero lo último que el cliente preguntó; si no tiene ese dato, dígalo con franqueza, porque quien se queda sin respuesta deja de escribir.")).toBeNull();
    expect(porQueNoSirve("invitacion", "Le queda la última llanta.")).toBeTruthy();
  });
  it("un marcador sin dato se lleva su frase, nunca deja un hueco", () => {
    expect(rellenar("Le aviso al asesor. Le dejan listo su {ahorro}.", { ahorro: null })).toBe("Le aviso al asesor.");
    expect(rellenar("Su cotización{medida} sigue lista.", { medida: "" })).toBe("Su cotización sigue lista.");
  });
  it("todas las palancas tienen quién las explique", () => {
    for (const p of PALANCAS) expect(p.guia && p.cuando && p.deSiempre).toBeTruthy();
  });
});

describe("los textos llegan al cliente y los detectores los reconocen", () => {
  const nuevo = PRIMERAS_IDEAS.find((i) => i.palanca === "pedido_medida")!.valor as string;
  it("el saludo lleva la variante y se puede quitar igual que la de siempre", () => {
    ponerPlan({ probando: true, vigentes: {}, pruebas: [{ id: "p", palanca: "pedido_medida", nuevo, control: null }] });
    const de = (t: string) => conNeumo(t, () => firstContactReply({ ahora: new Date("2026-12-24T14:00:00Z"), version: 0 }));
    const conNuevo = de(con("nuevo", "p")), conControl = de(con("control", "p"));
    expect(conNuevo).toContain(nuevo);
    expect(conControl).toContain("dígame qué carro tiene y yo le ayudo");
    for (const s of [conNuevo, conControl]) {
      expect(contieneElPedidoDeMedida(s)).toBe(true);
      expect(sinElPedidoDeMedida(s)).not.toContain(PREGUNTA_DE_MEDIDA);
      expect(sinElPedidoDeMedida(s)).toContain("Hola, buenos días");
    }
    ponerPlan(null); // la prueba terminó con el chat a medias
    expect(contieneElPedidoDeMedida(conNuevo)).toBe(true);
  });
  it("la pregunta del día queda intacta con cualquier motivo", async () => {
    const { buildVisitPlanQuestion, buildStoreChoiceBlocks } = await import("../src/services/quoteMessages.js");
    const armar = (conDescuentoAutorizado = false) => buildVisitPlanQuestion({ conDescuentoAutorizado, locales: ["A", "B"], localElegido: "Quito Sur", enlaces: false });
    const original = armar();
    ponerPlan({ probando: true, vigentes: { motivo_dia: "Así el asesor ya sabe que viene.", invitacion: "" }, pruebas: [] });
    conNeumo(con("nuevo", "p"), () => {
      expect(armar()).toBe("¿Qué día cree que puede pasar por *Quito Sur*? Así el asesor ya sabe que viene. 📅");
      expect(preguntaElDia(armar())).toBe(true);
      expect(armar(true)).toContain("descuento extra"); // una condición ya autorizada no se toca
      expect(buildStoreChoiceBlocks().ubicaciones).not.toContain("sin compromiso");
    });
    conNeumo(TESTIGO, () => { expect(armar()).toBe(original); expect(buildStoreChoiceBlocks().ubicaciones).toContain("sin compromiso"); });
  });
});
