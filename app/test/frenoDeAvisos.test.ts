import { describe, expect, it } from "vitest";

process.env.OPENAI_API_KEY ||= "test";
process.env.WHATSAPP_TOKEN ||= "test";
process.env.WHATSAPP_APP_SECRET ||= "test";
process.env.WHATSAPP_VERIFY_TOKEN ||= "test";
process.env.WHATSAPP_PHONE_ID ||= "test";
process.env.DATABASE_URL ||= "postgresql://nadie@localhost/no_se_conecta";

const { decidirViaDeAviso, ENFRIAR_PLANTILLA_MS, ENFRIAR_NUMERO_MS } = await import("../src/services/frenoDeAvisos.js");
const { puedeIntentarPrefactura, MAX_INTENTOS_PREFACTURA, ESPERA_ENTRE_INTENTOS_MS } = await import("../src/services/prefacturaMensual.js");

const AHORA = new Date("2026-12-14T15:00:00Z");
const antes = (ms: number) => new Date(AHORA.getTime() - ms);
const despues = (ms: number) => new Date(AHORA.getTime() + ms);
const H = 3_600_000;
const limpio = { ultimoFrenoDePlantilla: null, ultimoNumeroInvalido: null };

/**
 * 14-dic-2026: Meta bloqueó la cuenta de Depot y Competimotor mandaba ~190
 * envíos rechazados al día. Lo que se afirma aquí es que un rechazo que se
 * puede saber de antemano NO se le manda a Meta.
 */
describe("freno de avisos a asesores", () => {
  it("ventana abierta: texto, como siempre", () => {
    expect(decidirViaDeAviso({ ...limpio, ventanaHasta: despues(2 * H) }, AHORA)).toEqual({ via: "texto" });
  });

  it("ventana cerrada: directo la plantilla, sin gastar un texto que Meta rechaza", () => {
    expect(decidirViaDeAviso({ ...limpio, ventanaHasta: antes(1) }, AHORA)).toEqual({ via: "plantilla" });
    expect(decidirViaDeAviso({ ...limpio, ventanaHasta: null }, AHORA)).toEqual({ via: "plantilla" });
  });

  it("ventana cerrada y Meta frenó la plantilla hace poco: no se manda nada", () => {
    const d = decidirViaDeAviso({ ...limpio, ventanaHasta: null, ultimoFrenoDePlantilla: antes(ENFRIAR_PLANTILLA_MS - 1) }, AHORA);
    expect(d.via).toBe("omitir");
  });

  it("pasado el enfriamiento se vuelve a probar la plantilla", () => {
    expect(
      decidirViaDeAviso({ ...limpio, ventanaHasta: null, ultimoFrenoDePlantilla: antes(ENFRIAR_PLANTILLA_MS + 1) }, AHORA),
    ).toEqual({ via: "plantilla" });
  });

  it("el freno de plantilla no calla a quien tiene la ventana abierta", () => {
    expect(
      decidirViaDeAviso({ ...limpio, ventanaHasta: despues(H), ultimoFrenoDePlantilla: antes(H) }, AHORA),
    ).toEqual({ via: "texto" });
  });

  it("número sin WhatsApp (131026): nada hasta el día siguiente, aunque la ventana diga abierta", () => {
    expect(decidirViaDeAviso({ ...limpio, ventanaHasta: despues(H), ultimoNumeroInvalido: antes(H) }, AHORA).via).toBe("omitir");
    expect(
      decidirViaDeAviso({ ...limpio, ventanaHasta: despues(H), ultimoNumeroInvalido: antes(ENFRIAR_NUMERO_MS + 1) }, AHORA),
    ).toEqual({ via: "texto" });
  });

  it("un número que no está en la lista de asesores se trata como siempre", () => {
    expect(decidirViaDeAviso({ ...limpio, ventanaHasta: undefined }, AHORA)).toEqual({ via: "texto" });
  });
});

describe("tope de reintentos de las pre-facturas", () => {
  const P = "2026-11";
  it("sin intentos previos, o de otro mes, se puede", () => {
    expect(puedeIntentarPrefactura(null, P, AHORA)).toBe(true);
    expect(puedeIntentarPrefactura({ period: "2026-10", intentos: 99, ultimo: AHORA.toISOString() }, P, AHORA)).toBe(true);
  });

  it("no reintenta a los 15 minutos: espera horas entre intentos", () => {
    const estado = { period: P, intentos: 1, ultimo: antes(15 * 60_000).toISOString() };
    expect(puedeIntentarPrefactura(estado, P, AHORA)).toBe(false);
    expect(puedeIntentarPrefactura({ ...estado, ultimo: antes(ESPERA_ENTRE_INTENTOS_MS).toISOString() }, P, AHORA)).toBe(true);
  });

  it("agotado el tope no vuelve a intentar en todo el mes", () => {
    const estado = { period: P, intentos: MAX_INTENTOS_PREFACTURA, ultimo: antes(20 * 24 * H).toISOString() };
    expect(puedeIntentarPrefactura(estado, P, AHORA)).toBe(false);
  });

  it("en un mes entero salen como mucho MAX intentos (antes: uno cada 15 min, ~2.900)", () => {
    let estado: { period: string; intentos: number; ultimo: string } | null = null;
    let intentos = 0;
    for (let t = 0; t < 30 * 24 * 4; t += 1) {
      const ahora = new Date(AHORA.getTime() + t * 15 * 60_000);
      if (!puedeIntentarPrefactura(estado, P, ahora)) continue;
      intentos += 1;
      estado = { period: P, intentos, ultimo: ahora.toISOString() };
    }
    expect(intentos).toBe(MAX_INTENTOS_PREFACTURA);
  });
});
