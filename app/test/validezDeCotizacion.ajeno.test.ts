/** Mundillantas no declaró validez: su PDF no inventa una. */
import { describe, expect, it } from "vitest";

process.env.WHATSAPP_TOKEN ||= "test";
process.env.WHATSAPP_APP_SECRET ||= "test";
process.env.WHATSAPP_VERIFY_TOKEN ||= "test";
process.env.WHATSAPP_PHONE_ID ||= "test";
process.env.SELLER_PHONE ||= "593000000000";
process.env.OPENAI_API_KEY ||= "test";
process.env.DATABASE_URL ||= "postgres://test:test@localhost/test";
process.env.NEGOCIO = "mundillantas";

const quotePdf = await import("../src/services/quotePdf.js");

describe("validez fuera de Depot", () => {
  it("Mundillantas: sin letra chica de validez", async () => {
    expect(quotePdf.VALIDEZ_DE_COTIZACION).toBeNull();
    const quote = quotePdf.buildQuote([{ code: "A", description: "A", quantity: 1, unitPrice: 10 }], "J", "593");
    const doc = await quotePdf.documentoDelPdf(quote) as { footer?: unknown };
    expect(doc.footer).toBeUndefined();
  });
});
