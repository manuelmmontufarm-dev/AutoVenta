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
  it("Mundillantas: 2 llantas dan 1 boleto; no dice que se sortean llantas", () => {
    const texto = anuncioDelSaludo(MUNDILLANTAS, politica.anuncioDelSaludo, "mundillantas")!;
    expect(texto).toMatch(/por la compra de \*2 llantas\* recibe \*1 boleto\*/);
    expect(texto).not.toMatch(/sorteo navideño de 2 llantas|\$\s*100/);
    expect(texto).toMatch(/dígale al vendedor en el local que viene de \*ventas digitales\*/);
  });

  it("Competimotor: cada $100 da 1 cupón; no nombra las 2 llantas", () => {
    const texto = anuncioDelSaludo(COMPETIMOTOR, politica.anuncioDelSaludo, "competimotor")!;
    expect(texto).toMatch(/por cada \*\$100 en compras\* recibe \*1 cupón\*/);
    expect(texto).not.toMatch(/2 llantas/);
    expect(texto).toMatch(/viene de \*ventas digitales\*/);
  });

  it("no sale cuando el negocio apagó el beneficio, se venció o la marca no tiene texto", () => {
    expect(anuncioDelSaludo(SIN_SORTEO, politica.anuncioDelSaludo, "mundillantas")).toBeNull();
    expect(anuncioDelSaludo([], politica.anuncioDelSaludo, "competimotor")).toBeNull();
    expect(anuncioDelSaludo(COMPETIMOTOR, politica.anuncioDelSaludo, undefined)).toBeNull();
  });

  it("Depot no tiene anuncio: aunque cargara un sorteo, su saludo no cambia", () => {
    expect(POLITICA_DEPOT.anuncioDelSaludo).toBeUndefined();
    expect(anuncioDelSaludo(COMPETIMOTOR, POLITICA_DEPOT.anuncioDelSaludo)).toBeNull();
  });
});
