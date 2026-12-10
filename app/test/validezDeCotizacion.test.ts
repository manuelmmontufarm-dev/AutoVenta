/**
 * Depot (9-dic-2026): los PDF de cotización llevan la validez de una semana en
 * letra chica abajo, porque los clientes volvían con la promoción vencida.
 * Solo Depot: Mundillantas no lo declaró y su PDF no debe decir nada.
 */
import { describe, expect, it } from "vitest";
import { PDFDocument } from "pdf-lib";

process.env.WHATSAPP_TOKEN ||= "test";
process.env.WHATSAPP_APP_SECRET ||= "test";
process.env.WHATSAPP_VERIFY_TOKEN ||= "test";
process.env.WHATSAPP_PHONE_ID ||= "test";
process.env.SELLER_PHONE ||= "593000000000";
process.env.OPENAI_API_KEY ||= "test";
process.env.DATABASE_URL ||= "postgres://test:test@localhost/test";
process.env.NEGOCIO = "depot";

const quotePdf = await import("../src/services/quotePdf.js");

const linea = {
  code: "X1", description: "KENDA 265/70R17 KR628", quantity: 4, unitPrice: 150 / 1.15,
  brand: "KENDA", design: "KR628", sizeLabel: "265/70R17",
  listPriceWithTax: 170, salePriceWithTax: 150, availability: "available" as const,
};

describe("validez de la cotización en Depot", () => {
  it("el perfil de Depot declara la semana", () => {
    expect(quotePdf.VALIDEZ_DE_COTIZACION).toMatch(/7 días/);
  });

  it("la cotización de respaldo (pdfmake) la lleva al pie", async () => {
    const quote = quotePdf.buildQuote([linea], "Ana", "593");
    const doc = await quotePdf.documentoDelPdf(quote) as { footer?: () => { text: string } };
    expect(doc.footer?.().text).toMatch(/válida por 7 días/);
  });

  it("el PDF hecho desde la imagen agrega la franja de abajo sin tapar la pieza", async () => {
    const png = Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
      "base64",
    );
    const pdf = await PDFDocument.load(await quotePdf.pngToQuotePdf(png));
    const { width, height } = pdf.getPage(0).getSize();
    expect(height - width).toBeCloseTo(16, 0); // imagen cuadrada + franja de 16 pt
  });
});
