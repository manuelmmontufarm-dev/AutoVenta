import { describe, expect, it } from "vitest";
import { contieneElPedidoDeMedida, firstContactReply, pedidoDeMedidaDelPrimerContacto, sinElPedidoDeMedida } from "../src/domain/firstContact.js";

describe("sinElPedidoDeMedida", () => {
  it("el pedido solo queda vacío", () => {
    expect(sinElPedidoDeMedida(pedidoDeMedidaDelPrimerContacto())).toBe("");
    // Checklist v3 (24-dic-2026): el pedido es UNA línea, y va pegado al saludo.
    expect(sinElPedidoDeMedida("¿Qué medida de llanta busca? Si no la sabe, mándeme una foto del costado de la llanta o dígame qué carro tiene y yo le ayudo.")).toBe("");
  });

  it("de la bienvenida entera deja la presentación", () => {
    const sola = sinElPedidoDeMedida(firstContactReply({ ahora: new Date("2026-12-24T14:00:00Z"), version: 0 }));
    expect(sola).toBe("Hola, buenos días 👋 Le saluda Martín, de Depot Tire.");
    expect(sola).not.toContain("medida");
  });

  it("no toca un texto que no es el pedido", () => {
    expect(sinElPedidoDeMedida("¿Qué medida necesita para su Hilux?")).toBe("¿Qué medida necesita para su Hilux?");
  });
});

describe("contieneElPedidoDeMedida", () => {
  it("distingue el pedido de un bloque que solo tenía espacios de más", () => {
    expect(contieneElPedidoDeMedida(pedidoDeMedidaDelPrimerContacto())).toBe(true);
    expect(contieneElPedidoDeMedida(firstContactReply())).toBe(true);
    expect(contieneElPedidoDeMedida("🖤 PROMOCIÓN BLACK FRIDAY 🖤  ")).toBe(false);
  });
});
