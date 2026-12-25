import { describe, expect, it } from "vitest";
// El panel no tiene suite propia: las etiquetas del chat son puras (sin DOM ni
// React) y se prueban desde acá, como `telefonoDelPanel.test.ts`.
import { aNombreDe, autorDelMensaje, etiquetaContestan, quienEscribio, ultimoAsesor } from "../../hub/src/data/chatDelAsesor";

type Msg = Parameters<typeof quienEscribio>[0];
const cliente: Msg = { rol: "cliente" };
const bot: Msg = { rol: "bot", metadata: { autor: "Noemi" } };
const noemi: Msg = { rol: "vendedor", metadata: { autor: "Noemi Cárdenas" } };
const celular: Msg = { rol: "vendedor", metadata: {} };
const conClave: Msg = { rol: "vendedor", metadata: { autor: "clave admin" } };

describe("R-01 · quién escribió cada mensaje (checklist v3, 24-dic-2026)", () => {
  it("lo que sale del panel lleva el nombre: «Asesor Noemi Cárdenas»", () => {
    expect(quienEscribio(noemi, "Luis")).toBe("Asesor Noemi Cárdenas");
  });
  it("el bot sigue siendo «Bot», aunque la fila traiga un autor", () => {
    expect(quienEscribio(bot)).toBe("Bot");
    expect(autorDelMensaje(bot)).toBeNull();
  });
  it("lo del celular del local, y lo mandado con la clave de administración, es «Asesor» a secas", () => {
    expect(quienEscribio(celular)).toBe("Asesor");
    expect(quienEscribio(conClave)).toBe("Asesor");
    expect(quienEscribio({ rol: "vendedor", metadata: { autor: "  " } })).toBe("Asesor");
    expect(quienEscribio({ rol: "vendedor" })).toBe("Asesor");
  });
  it("el cliente sale con su nombre", () => {
    expect(quienEscribio(cliente, "Luis")).toBe("Luis");
    expect(quienEscribio(cliente)).toBe("Cliente");
  });
});

describe("R-02 · el interruptor dice quién contesta", () => {
  it("con el bot en pausa: «Contesta Noemi Cárdenas» (y solo el nombre en el teléfono)", () => {
    const chat = [cliente, bot, noemi, cliente];
    expect(etiquetaContestan(chat, true)).toBe("Contesta Noemi Cárdenas");
    expect(etiquetaContestan(chat, true, true)).toBe("Noemi");
  });
  it("con el bot contestando no se le pone nombre a nadie", () => {
    expect(etiquetaContestan([noemi], false)).toBe("Contestan ustedes");
    expect(etiquetaContestan([noemi], false, true)).toBe("Ustedes");
  });
  it("si lo último salió del celular del local, no hereda el nombre de quien escribió antes", () => {
    expect(ultimoAsesor([noemi, cliente, celular])).toBeNull();
    expect(etiquetaContestan([noemi, cliente, celular], true)).toBe("Contestan ustedes");
  });
  it("sin ningún mensaje de asesor (lo tomaron sin escribir) queda como antes", () => {
    expect(etiquetaContestan([cliente, bot], true)).toBe("Contestan ustedes");
  });
});

describe("R-05 · la hoja de la plantilla dice a nombre de quién sale", () => {
  it("con usuario: «Saldrá a nombre de Noemi»", () => {
    expect(aNombreDe({ nombre: " Noemi " })).toBe("Saldrá a nombre de Noemi");
  });
  it("sin usuario (clave de administración) no inventa un nombre", () => {
    expect(aNombreDe(null)).toBeNull();
    expect(aNombreDe({ nombre: "" })).toBeNull();
  });
});
