/**
 * EL ANUNCIO DEL SALUDO (Manuel, 13-dic-2026): detrás de la presentación, el
 * sorteo navideño y «dígale al vendedor que viene de ventas digitales». Sale
 * solo mientras el beneficio del sorteo esté vigente en el panel.
 */
import { describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
  process.env.NEGOCIO = "mundillantas";
  delete process.env.IDENTIDAD;
  process.env.OPENAI_API_KEY ??= "test";
  process.env.DATABASE_URL ??= "postgresql://localhost/autoventa_anuncio_falsa";
  process.env.WHATSAPP_TOKEN ??= "test";
  process.env.WHATSAPP_APP_SECRET ??= "test";
  process.env.WHATSAPP_VERIFY_TOKEN ??= "test";
  process.env.WHATSAPP_PHONE_ID ??= "test";
});

import { anuncioDelSaludo } from "../src/domain/anuncioDelSaludo.js";
import { politica } from "../src/negocio/politica.js";
import { POLITICA_DEPOT } from "../src/negocio/politicas/depot.js";

// Los beneficios tal como están en los dos paneles (leídos el 13-dic-2026).
const COMPETIMOTOR = [
  { text: "Enllantaje, balanceo y nitrógeno" },
  { text: "CUPÓN PARA SORTEO NAVIDEÑO X $100 EN COMPRAS" },
];
const MUNDILLANTAS = [
  { text: "Alineación (comprando las 4 llantas)" },
  { text: "1 BOLETO PARA SORTEO NAVIDEÑO X2 LLANTAS" },
];
const SIN_SORTEO = [{ text: "Enllantaje, balanceo y nitrógeno" }, { text: "Alineación (comprando las 4 llantas)" }];

describe("el anuncio del saludo de Competimotor / Mundillantas", () => {
  it("en Competimotor NO sale, aunque su panel tenga el cupón del sorteo (Manuel, 15-dic)", () => {
    expect(anuncioDelSaludo(COMPETIMOTOR, politica.anuncioDelSaludo, "competimotor")).toBeNull();
    expect(anuncioDelSaludo(COMPETIMOTOR, politica.anuncioDelSaludo, undefined)).toBeNull();
  });

  it("sale con el beneficio del sorteo vigente, solo en Mundillantas", () => {
    for (const beneficios of [MUNDILLANTAS]) {
      const texto = anuncioDelSaludo(beneficios, politica.anuncioDelSaludo, "mundillantas")!;
      expect(texto).toMatch(/Felicitaciones/);
      expect(texto).toMatch(/WhatsApp en diciembre/);
      expect(texto).toMatch(/sorteo navideño de 2 llantas/);
      expect(texto).toMatch(/dígale al vendedor en el local que viene de \*ventas digitales\*/);
    }
  });

  it("no sale cuando el negocio apagó el beneficio o se venció (ya no está entre los vigentes)", () => {
    expect(anuncioDelSaludo(SIN_SORTEO, politica.anuncioDelSaludo, "mundillantas")).toBeNull();
    expect(anuncioDelSaludo([], politica.anuncioDelSaludo, "mundillantas")).toBeNull();
  });

  it("no promete condiciones que cambian de una marca a otra ($100, 2 llantas compradas)", () => {
    const texto = anuncioDelSaludo(MUNDILLANTAS, politica.anuncioDelSaludo, "mundillantas")!;
    expect(texto).not.toMatch(/\$\s*100|comprando 2/);
  });

  it("Depot no tiene anuncio: aunque cargara un sorteo, su saludo no cambia", () => {
    expect(POLITICA_DEPOT.anuncioDelSaludo).toBeUndefined();
    expect(anuncioDelSaludo(COMPETIMOTOR, POLITICA_DEPOT.anuncioDelSaludo)).toBeNull();
  });
});
