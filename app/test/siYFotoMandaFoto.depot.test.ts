import { describe, expect, it } from "vitest";

/** «Si y foto de la llanta» (chat 2979): en Depot no cambia nada de lo que ve el Guardián. */
process.env.NEGOCIO = "depot";
delete process.env.IDENTIDAD;
process.env.OPENAI_API_KEY ??= "test";
process.env.DATABASE_URL ??= "postgresql://localhost/autoventa_medida_falsa";
process.env.WHATSAPP_TOKEN ??= "test";
process.env.WHATSAPP_APP_SECRET ??= "test";
process.env.WHATSAPP_VERIFY_TOKEN ??= "test";
process.env.WHATSAPP_PHONE_ID ??= "test";

const { hechosDePreguntaDirecta } = await import("../src/domain/preguntaDirecta.js");

describe("Depot: el pedido de foto no trae hechos nuevos", () => {
  it("con o sin foto tratada en el turno, los hechos de la pregunta directa siguen vacíos", () => {
    expect(hechosDePreguntaDirecta("Si y foto de la llanta")).toEqual([]);
    expect(hechosDePreguntaDirecta("Si y foto de la llanta", {
      fotoDelProducto: { codigo: "K952B036", nombre: "KENDA KR605 255/45R20", estado: "se_envia" },
    })).toEqual([]);
  });
});
