import { writeFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { CatalogItem } from "../src/domain/catalog.js";

for (const v of ["OPENAI_API_KEY", "WHATSAPP_TOKEN", "WHATSAPP_APP_SECRET", "WHATSAPP_VERIFY_TOKEN", "WHATSAPP_PHONE_ID"]) process.env[v] ||= "test";
process.env.SELLER_PHONE ||= "593999000111";
process.env.DATABASE_URL ||= "postgresql://nadie@localhost/no_se_usa";
const { renderVariasImage, toRenderLine } = await import("../src/render/quoteImage.js");

const llanta = (brand: string, design: string, sizeLabel: string, precio: number): CatalogItem => ({
  id: design, code: design, name: `${brand} ${design}`, brand, design, sizeLabel, minimumPriceWithTax: precio, customerPriceWithTax: precio * 1.33,
  stock: 8, availability: "available", loadSpeed: null, imageUrl: null,
} as unknown as CatalogItem);

describe("la proforma de varias medidas se dibuja", () => {
  it.each(["dia", "noche"] as const)("dos llantas y un total (%s)", async (modo) => {
    const png = await renderVariasImage({
      number: "COT-PRUEBA1", dateLabel: "24 de diciembre de 2026", modo, plantilla: "diaNoche",
      lines: [await toRenderLine(llanta("WINRUN", "R330", "205/55R16", 60.67), 2), await toRenderLine(llanta("KENDA", "KLEVER A/T KR628", "265/70R16", 176.02), 2)],
      totales: [121.34, 352.04], subtotal: 411.63, iva: 61.75, total: 473.38,
      benefits: ["Alineación computarizada sin costo", "Balanceo de las llantas", "Válvulas nuevas"],
    });
    expect(png.subarray(1, 4).toString()).toBe("PNG");
    if (process.env.GUARDAR_PIEZA) writeFileSync(`${process.env.GUARDAR_PIEZA}/varias-${modo}.png`, png);
  }, 30_000);
});
