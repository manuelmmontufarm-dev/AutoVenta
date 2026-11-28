import { afterEach, describe, expect, it, vi } from "vitest";

/**
 * A/B DEL VENDEDOR (28-nov-2026), ver src/agent/canary.ts. Manuel: «impares el
 * nuevo, empezando solo con Depot». Producción hoy: todos en el grupo canary
 * con vendedor Sonnet 5.5 y Guardián Haiku 5.5. El A/B cambia SOLO el vendedor
 * de los teléfonos impares a Haiku 5.5 con su propio esfuerzo.
 */
const PRODUCCION = {
  OPENAI_CANARY_MODEL: "claude-haiku-5-5",
  OPENAI_CANARY_MODEL_VENDEDOR: "claude-sonnet-5-5",
  OPENAI_CANARY_MODEL_GUARDIAN: "claude-haiku-5-5",
  AI_CANARY_SCOPE: "vendedor,guardian",
  AI_CANARY_DIGITS: "0,1,2,3,4,5,6,7,8,9",
  AI_CLAUDE_EFFORT_VENDEDOR: undefined,
};

async function cargar(env: Record<string, string | undefined>) {
  vi.resetModules();
  const previo: Record<string, string | undefined> = {};
  for (const [k, v] of Object.entries(env)) {
    previo[k] = process.env[k];
    if (v === undefined) delete process.env[k]; else process.env[k] = v;
  }
  process.env.OPENAI_API_KEY ||= "test";
  process.env.DATABASE_URL ||= "postgresql://manue@localhost/postgres";
  const mod = await import("../src/agent/canary.js");
  return { ...mod, restaurar: () => { for (const [k, v] of Object.entries(previo)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; } } };
}

let restaurar = () => {};
afterEach(() => restaurar());

describe("A/B del vendedor por paridad del teléfono", () => {
  it("sin AI_AB_VENDEDOR_MODEL todo sigue como producción hoy", async () => {
    const c = await cargar({ ...PRODUCCION, AI_AB_VENDEDOR_MODEL: undefined, AI_AB_VENDEDOR_DIGITS: undefined, AI_AB_VENDEDOR_EFFORT: undefined });
    restaurar = c.restaurar;
    for (const d of "0123456789") {
      expect(c.enGrupoAB(`59399000000${d}`)).toBe(false);
      expect(c.modeloCanary("vendedor", `59399000000${d}`, "gpt-5.5")).toBe("claude-sonnet-5-5");
    }
    expect(c.esfuerzoDelVendedor("claude-sonnet-5-5")).toBe("low");
  });

  it("impares: vendedor Haiku con su esfuerzo; pares: Sonnet low; el Guardián no cambia", async () => {
    const c = await cargar({ ...PRODUCCION, AI_AB_VENDEDOR_MODEL: "claude-haiku-5-5", AI_AB_VENDEDOR_DIGITS: "1,3,5,7,9", AI_AB_VENDEDOR_EFFORT: "medium" });
    restaurar = c.restaurar;
    for (const d of "13579") {
      expect(c.enGrupoAB(`59399000000${d}`)).toBe(true);
      expect(c.modeloCanary("vendedor", `59399000000${d}`, "gpt-5.5")).toBe("claude-haiku-5-5");
      expect(c.modeloCanary("guardian", `59399000000${d}`, "gpt-5.5")).toBe("claude-haiku-5-5");
    }
    for (const d of "02468") {
      expect(c.enGrupoAB(`59399000000${d}`)).toBe(false);
      expect(c.modeloCanary("vendedor", `59399000000${d}`, "gpt-5.5")).toBe("claude-sonnet-5-5");
      expect(c.modeloCanary("guardian", `59399000000${d}`, "gpt-5.5")).toBe("claude-haiku-5-5");
    }
    expect(c.esfuerzoDelVendedor("claude-haiku-5-5")).toBe("medium");
    expect(c.esfuerzoDelVendedor("claude-sonnet-5-5")).toBe("low");
    // La ruta no lleva marca nueva: los tableros que buscan «+canary» siguen igual.
    expect(c.rutaCanary("commercial", "593990000001")).toBe("commercial+canary");
    expect(c.enGrupoAB("+593 99 000 0003 ")).toBe(true);
    expect(c.enGrupoAB(null)).toBe(false);
  });

  it("si el modelo del A/B no existe al arrancar, el A/B se apaga y todos siguen con Sonnet", async () => {
    const c = await cargar({ ...PRODUCCION, AI_AB_VENDEDOR_MODEL: "claude-haiku-9-9", AI_AB_VENDEDOR_DIGITS: "1,3,5,7,9", AI_AB_VENDEDOR_EFFORT: "medium" });
    restaurar = c.restaurar;
    const claude = { models: { retrieve: async (id: string) => { if (id === "claude-haiku-9-9") throw new Error("404 not_found"); return { id }; } } };
    const errores = vi.spyOn(console, "error").mockImplementation(() => undefined);
    vi.spyOn(console, "log").mockImplementation(() => undefined);
    await c.validarCanaryAlArrancar({ models: { retrieve: async (id: string) => ({ id }) } } as never, claude);
    expect(c.enGrupoAB("593990000001")).toBe(false);
    expect(c.modeloCanary("vendedor", "593990000001", "gpt-5.5")).toBe("claude-sonnet-5-5");
    expect(errores.mock.calls.some(([m]) => String(m).includes("A/B del vendedor APAGADO"))).toBe(true);
  });
});
