/** Con la IA incluida, el cliente no ve el consumo de IA; el dueño sí. */
import { describe, expect, it } from "vitest";

process.env.OPENAI_API_KEY ||= "test";
process.env.DATABASE_URL ||= "postgresql://nadie@localhost/no_se_conecta";

const { cuentaParaCliente } = await import("../src/services/billing.js");

const uso = { inputTokens: 10, cachedInputTokens: 5, outputTokens: 2, runs: 3, usd: 3.84, usdConIva: 4.42 };
const cuenta = (iaIncluida: boolean) => ({
  hoy: uso, semana: uso, mes: uso, ivaPorc: 0.15, isdPorc: 0.05, iaIncluida, verIa: true,
  mantenimiento: 900, inicioServicio: "2026-12-01",
  meses: [{
    period: "2026-12", desde: "2026-12-01", hasta: "2026-12-04", uso, ivaTokens: 0.58, isdTokens: 0.19, iaIncluida,
    mantenimiento: 900, ivaMantenimiento: 135, total: 1035, vence: "2027-01-01", enCurso: true, pagado: false, pagadoEl: null,
  }],
});

describe("la cuenta que ve el cliente", () => {
  it("con IA incluida: sin consumo ni impuestos de IA, el total no cambia", () => {
    const c = cuentaParaCliente(cuenta(true));
    expect(c.verIa).toBe(false);
    expect(c.mes.usd).toBe(0);
    expect(c.meses[0]).toMatchObject({ ivaTokens: 0, isdTokens: 0, total: 1035 });
    expect(c.meses[0].uso.usd).toBe(0);
  });
  it("sin IA incluida (Depot) la cuenta queda igual", () => {
    const original = cuenta(false);
    expect(cuentaParaCliente(original)).toBe(original);
  });
});
