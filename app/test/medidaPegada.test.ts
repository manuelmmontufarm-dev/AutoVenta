import { describe, expect, it } from "vitest";
import { enmascararMedidas, extractTireSizes, formatTireSize } from "../src/domain/tireSize.js";
import { cantidadDelTexto } from "../src/domain/salesIntent.js";

/** Pruebas del 23-dic-2026 contra el bot de otra llantera: ellos leyeron «2055516», nosotros no. */
const leidas = (t: string) => extractTireSizes(t).map(formatTireSize);

describe("la medida con las siete cifras pegadas", () => {
  it.each([
    ["2055516 la mas varata q tenga, son 4", ["205/55R16"]],
    ["presio de 4 llantas 2657016 las mas economicas", ["265/70R16"]],
    ["205 5516 por favor", ["205/55R16"]],
    ["205 55 16", ["205/55R16"]],
    ["265 70 16 q me conviene", ["265/70R16"]],
    ["2 de 205/55r16 y 2 de 2657016", ["205/55R16", "265/70R16"]],
    ["quiero 2 llantas 2055516\ny 2 llantas 2657016", ["205/55R16", "265/70R16"]],
  ])("«%s»", (texto, esperado) => expect(leidas(texto)).toEqual(esperado));

  it.each([
    "mi numero es 0992055516",
    "llameme al 2055516",
    "mi telefono es 205 5516",
    "02 205 5516",
    "cedula 1720555168",
    "1722055516",
    "RUC 1792055516001",
    "me cobran $2055516",
    "2,055,516",
    "cotizacion 2055516",
    "codigo 2055516",
    "2055599", // aro 99
    "2035516", // ancho que no existe
    "20555161",
  ])("no es una medida: «%s»", (texto) => expect(leidas(texto)).toEqual([]));

  it("tapada, no se cuenta como cantidad", () => {
    expect(enmascararMedidas("2055516 son 4").trim()).toBe("son 4");
    expect(cantidadDelTexto("2055516 la mas varata q tenga, son 4", null, null)).toBe(4);
  });
});
