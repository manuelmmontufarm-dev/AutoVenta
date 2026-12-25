import { describe, expect, it } from "vitest";

/**
 * EL RESUMEN DE LAS 8:30 (checklist v3, R-18) — el reparto por sucursal y el
 * texto, sin base. Y el interruptor «sin WhatsApp» (R-14) en la decisión pura
 * del freno.
 */
process.env.OPENAI_API_KEY ||= "test";
process.env.WHATSAPP_TOKEN ||= "test";
process.env.WHATSAPP_APP_SECRET ||= "test";
process.env.WHATSAPP_VERIFY_TOKEN ||= "test";
process.env.WHATSAPP_PHONE_ID ||= "test";
process.env.DATABASE_URL ||= "postgresql://manue@localhost/postgres";

const { armarResumen, textoDelResumen, tocaResumenManana } = await import("../src/services/resumenDeLaManana.js");
const { decidirViaDeAviso, MOTIVO_SIN_WHATSAPP } = await import("../src/services/frenoDeAvisos.js");

const DOS = [
  { slug: "cumbaya", nombre: "Depot Tire Cumbayá", nombreCorto: "Cumbayá" },
  { slug: "quito_sur", nombre: "Depot Tire Quito Sur", nombreCorto: "Quito Sur" },
];
const fila = (cliente: string, local: string | null, vieneHoy: boolean, intentos = 0, monto: number | null = 100) => ({
  conversationId: cliente.length, cliente, telefono: "593990000000", medida: "205/55R16", monto, hora: null, intentos, local, vieneHoy,
});

describe("armarResumen", () => {
  it("cada sucursal ve a los suyos; el que no eligió sucursal sale en todas", () => {
    const r = armarResumen([
      fila("Ana", "cumbaya", true, 2),
      fila("Beto", "Depot Tire Quito Sur", false),
      fila("Caro", null, false),
    ], DOS);
    expect(r.map((s) => s.local?.nombre)).toEqual(["Cumbayá", "Quito Sur"]);
    expect(r[0].vienenHoy.map((c) => c.cliente)).toEqual(["Ana"]);
    expect(r[0].podrianVenir.map((c) => c.cliente)).toEqual(["Caro"]);
    expect(r[1].podrianVenir.map((c) => c.cliente)).toEqual(["Beto", "Caro"]);
    expect(r.map((s) => s.sinIntentos)).toEqual([1, 2]);
  });

  it("con un solo local (Competimotor) no se parte: todo va a ese, aunque el chat no lo haya elegido", () => {
    const r = armarResumen([fila("Ana", null, true), fila("Beto", "otro nombre", false)], [DOS[0]]);
    expect(r).toHaveLength(1);
    expect(r[0].vienenHoy).toHaveLength(1);
    expect(r[0].podrianVenir).toHaveLength(1);
  });
});

describe("textoDelResumen", () => {
  it("más de tres se resumen con «y N más», y sin valor no inventa un monto", () => {
    const r = armarResumen(["Uno", "Dos", "Tres", "Cuatro", "Cinco"].map((n) => fila(n, null, true, 1, null)), [DOS[0]])[0];
    const { titulo, cuerpo } = textoDelResumen(r);
    expect(titulo).toBe("☀️ Hoy en Cumbayá");
    expect(cuerpo).toBe("Vienen hoy 5: Uno (205/55R16), Dos (205/55R16), Tres (205/55R16) y 2 más");
  });
});

describe("tocaResumenManana", () => {
  const a = (utc: string) => new Date(`2026-12-24T${utc}:00.000Z`);
  it("desde las 8:30 de Guayaquil hasta el mediodía, y solo si está encendido", () => {
    const cfg = { activo: true, hora: "08:30" };
    expect(tocaResumenManana(cfg, a("13:29"))).toBe(false);
    expect(tocaResumenManana(cfg, a("13:30"))).toBe(true);
    expect(tocaResumenManana(cfg, a("16:59"))).toBe(true);
    expect(tocaResumenManana(cfg, a("17:00"))).toBe(false);
    expect(tocaResumenManana({ ...cfg, activo: false }, a("13:30"))).toBe(false);
  });
});

describe("el interruptor «no mandar avisos por WhatsApp a nadie» en el freno", () => {
  const ahora = new Date("2026-12-24T15:00:00Z");
  const abierta = { ventanaHasta: new Date("2026-12-24T20:00:00Z"), ultimoFrenoDePlantilla: null, ultimoNumeroInvalido: null };
  it("apagado (como llega): con la ventana abierta sale el texto", () => {
    expect(decidirViaDeAviso(abierta, ahora)).toEqual({ via: "texto" });
  });
  it("prendido: no sale ni con la ventana abierta ni como plantilla", () => {
    expect(decidirViaDeAviso({ ...abierta, whatsappApagado: true }, ahora)).toEqual({ via: "omitir", motivo: MOTIVO_SIN_WHATSAPP });
    expect(decidirViaDeAviso({ ...abierta, ventanaHasta: null, whatsappApagado: true }, ahora).via).toBe("omitir");
  });
});
