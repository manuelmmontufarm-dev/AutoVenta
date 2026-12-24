import { describe, expect, it } from "vitest";

for (const v of ["OPENAI_API_KEY", "WHATSAPP_TOKEN", "WHATSAPP_APP_SECRET", "WHATSAPP_VERIFY_TOKEN", "WHATSAPP_PHONE_ID"]) process.env[v] ||= "test";
process.env.SELLER_PHONE ||= "593999000111";
process.env.DATABASE_URL ||= "postgresql://nadie@localhost/no_se_usa";
const { leerLoQuePregunta } = await import("../src/services/loQuePreguntaElCliente.js");

/** Del más nuevo al más viejo, un minuto entre mensajes. */
const chat = (...textos: string[]) =>
  [...textos].reverse().map((content, i) => ({ content, created_at: new Date(Date.UTC(2026, 11, 23, 15, 0) - i * 60_000) }));

const LONAS = "buenas, cuantas lonas tiene una 265/70R16 para camioneta y en que se diferencia una A/T de una M/T";
const TUCSON = "tengo un hyundai tucson 2021 y no se que medida usa. manejo en ciudad y a veces salgo a lastre, cual me recomienda";

describe("lo que el cliente pregunta y el sistema ya sabe", () => {
  it("la 265/70R16 de la pregunta general no es la de la Tucson, y toca decirle las suyas", () => {
    const l = leerLoQuePregunta(chat(LONAS, TUCSON), TUCSON);
    expect(l.ajenas).toContain("265/70R16");
    expect(l.vehiculo?.medidas).toContain("225/60R17");
    expect(l.tocaDecirMedidas).toBe(true);
    expect(l.hechos.join("\n")).toContain("225/60R17");
  });

  it("el carro en un mensaje y el año en el siguiente", () => {
    const l = leerLoQuePregunta(chat("tengo un hyundai tucson", "es 2021"), "es 2021");
    expect(l.vehiculo?.medidas.length).toBeGreaterThan(0);
    expect(l.tocaDecirMedidas).toBe(true);
  });

  it("si ya dio su medida, no se le recitan las de fábrica", () => {
    const l = leerLoQuePregunta(chat("tengo un tucson 2021, uso 225/60R17"), "tengo un tucson 2021, uso 225/60R17");
    expect(l.vehiculo).toBeNull();
    expect(l.hechos).toEqual([]);
  });

  it("las chinas son nuevas salvo que él haya dicho usadas", () => {
    const xinas = "xq cuesta tanto si en facebook me venden unas xinas a mitad";
    expect(leerLoQuePregunta(chat(xinas), xinas).chinasNuevas).toBe(true);
    expect(leerLoQuePregunta(chat("vi unas usadas en facebook", xinas), xinas).chinasNuevas).toBe(false);
  });

  it("un mensaje cualquiera no agrega ningún hecho", () => {
    expect(leerLoQuePregunta(chat("205/55R16 que precio"), "205/55R16 que precio").hechos).toEqual([]);
  });
});
