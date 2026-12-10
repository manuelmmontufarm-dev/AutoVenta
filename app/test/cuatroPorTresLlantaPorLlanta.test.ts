/**
 * EL 4x3 LLANTA POR LLANTA (Manuel, 9-dic-2026; Depot, chat de Daniel).
 *
 * El bot explicaba «$22.06 por llanta, $88.24 en las 4» y el cliente tomó el
 * ahorro por el precio. Ahora: llanta 1, 2 y 3 al precio normal, la 4.ª gratis,
 * y el total firmado es exactamente 3 × el precio normal ($264.75, no $264.76).
 */
import { describe, expect, it } from "vitest";

process.env.OPENAI_API_KEY ||= "test";
process.env.DATABASE_URL ||= "postgresql://manue@localhost/postgres";
process.env.WHATSAPP_TOKEN ||= "x";
process.env.WHATSAPP_APP_SECRET ||= "x";
process.env.WHATSAPP_VERIFY_TOKEN ||= "x";
process.env.WHATSAPP_PHONE_ID ||= "x";
process.env.SELLER_PHONE ||= "x";

const { cuentaDe4x3, renglonesDe4x3, fraseDe4x3 } = await import("../src/domain/promocion.js");
const { respuestaDelDescuento, ahorroDeLaCotizacion, fraseDeAhorro, preguntaElPrecioPorLlanta, seExplicaComo4x3 } = await import("../src/domain/ahorro.js");
const { buildQuote, lineaEn4x3 } = await import("../src/services/quotePdf.js");
const { fijarCodigosEn4x3 } = await import("../src/domain/promocion.js");

// KENDA KR203 185/65R14 de Daniel: $88.25 normal, $66.19 con el −25 %.
const daniel = ahorroDeLaCotizacion([{ quantity: 4, listPriceWithTax: 88.25, salePriceWithTax: 66.19 }])!;

describe("la cuenta del 4x3", () => {
  it("4 llantas: paga 3 al precio normal, la 4.ª gratis", () => {
    expect(cuentaDe4x3(88.25, 4)).toEqual({ pagadas: 3, gratis: 1, total: 264.75, ahorro: 88.25 });
    expect(cuentaDe4x3(88.25, 8)).toEqual({ pagadas: 6, gratis: 2, total: 529.5, ahorro: 176.5 });
  });

  it("los renglones dicen llanta por llanta y el total", () => {
    expect(renglonesDe4x3(88.25, 4)).toBe(
      "🛞 Llanta 1: *$88.25*\n🛞 Llanta 2: *$88.25*\n🛞 Llanta 3: *$88.25*\n🎁 Llanta 4: *GRATIS*\n*Total por las 4: $264.75*",
    );
    expect(renglonesDe4x3(88.25, 8)).toContain("6 llantas a *$88.25* c/u");
    expect(fraseDe4x3(88.25, 4)).toBe("paga 3 a *$88.25* y la 4.ª va gratis");
  });
});

describe("la respuesta sobre el descuento en 4x3 (chat de Daniel)", () => {
  it("«??????» tras la cotización: explica llanta por llanta, sin el ahorro por llanta", () => {
    const r = respuestaDelDescuento({ ...daniel, modo: "3x4" }, "??????");
    expect(r).toContain("🛞 Llanta 1: *$88.25*");
    expect(r).toContain("🎁 Llanta 4: *GRATIS*");
    expect(r).toContain("*Total por las 4: $264.75*");
    expect(r).not.toContain("$22.06");
    expect(r).not.toContain("$66.19");
  });

  it("«Entonces el valor real es $88.24»: confirma con la cuenta, no con el ahorro", () => {
    const r = respuestaDelDescuento({ ...daniel, modo: "3x4" }, "Entonces el valor real es $88.24");
    expect(r).toMatch(/^Así es: /);
    expect(r).toContain("cada llanta cuesta *$88.25*");
  });

  it("una cifra que no es de la cuenta se aclara", () => {
    expect(respuestaDelDescuento({ ...daniel, modo: "3x4" }, "o sea 50 por llanta")).toMatch(/^Le aclaro: /);
  });

  it("con 2 llantas no hay 4x3: sigue el porcentaje", () => {
    const dos = ahorroDeLaCotizacion([{ quantity: 2, listPriceWithTax: 88.25, salePriceWithTax: 66.19 }])!;
    expect(respuestaDelDescuento({ ...dos, modo: "3x4" }, "cuanto es el descuento")).not.toContain("GRATIS");
  });

  it("la frase corta dice cuántas paga y que la 4.ª va gratis", () => {
    expect(fraseDeAhorro({ ...daniel, modo: "3x4" })).toBe("*4 llantas por el precio de 3*: paga 3 a *$88.25* y la 4.ª va gratis");
  });
});

describe("«¿cuánto sale cada llanta?» en 4x3 dispara la cuenta", () => {
  it("lo que dijo Daniel y parecidas", () => {
    for (const t of ["Entonces el valor real es $88.24", "Entonces cuánto sale cada llanta?", "precio por llanta?", "y la unidad?"]) {
      expect(preguntaElPrecioPorLlanta(t)).toBe(true);
    }
    for (const t of ["en qué local está?", "tiene 185/65R14?", "ok gracias"]) expect(preguntaElPrecioPorLlanta(t)).toBe(false);
  });

  it("solo con la cotización en 4x3", () => {
    expect(seExplicaComo4x3({ ...daniel, modo: "3x4" })).toBe(true);
    expect(seExplicaComo4x3({ ...daniel, modo: "porcentaje" })).toBe(false);
  });
});

describe("el total firmado en 4x3 cuadra con la cuenta", () => {
  const linea = (quantity: number) => ({
    code: "KR203", description: "Llanta KENDA KR203 185/65R14", quantity, unitPrice: 57.56,
    listPriceWithTax: 88.25, salePriceWithTax: 66.19,
  });

  it("la llanta con la promoción 4x3: 4 llantas = 3 × $88.25 = $264.75", () => {
    fijarCodigosEn4x3(["KR203"]);
    expect(lineaEn4x3(linea(4) as never)).toBe(true);
    expect(buildQuote([linea(4) as never], "Daniel", "593984787274").total).toBe(264.75);
  });

  it("sin la promoción 4x3 en esa llanta, o con 2 llantas: la cuenta de siempre", () => {
    fijarCodigosEn4x3(["KR203"]);
    expect(lineaEn4x3(linea(2) as never)).toBe(false);
    // El 4x3 es de OTRA llanta: esta, aunque tenga 25 %, no se dice 4x3.
    fijarCodigosEn4x3(["OTRA"]);
    expect(lineaEn4x3(linea(4) as never)).toBe(false);
    expect(buildQuote([linea(4) as never], "Daniel", "593984787274").total).not.toBe(264.75);
  });
});
