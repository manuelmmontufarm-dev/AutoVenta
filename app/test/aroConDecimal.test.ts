/**
 * AROS DE CAMIÓN CON MEDIO: 17.5, 19.5, 22.5 y 24.5 (22-dic-2026).
 *
 * Textos reales: Competimotor 4843, Mundillantas 1581 y 1756. El lector cortaba
 * el aro a dos cifras: «215/75R17.5» quedaba en 215/75R17 —otra llanta— y con
 * esa medida se buscó, se ofrecieron equivalentes y se escribieron seguimientos.
 */
import { describe, expect, it } from "vitest";
import {
  enmascararMedidas, extractTireSizes, loQueFaltaDeLaMedida, medidaCanonica, medidaGuardable, medidasCanonicas,
} from "../src/domain/tireSize.js";
import { aroConSuMedio, aroEnTexto, aroRespondido, medidaConfirmadaPorCliente } from "../src/domain/medidaConfirmada.js";
import { aroEnTexto as aroDeRin } from "../src/domain/aros.js";
import { anchoYAro } from "../src/domain/anchoYAro.js";
import { aroDeLaMedida, medidaEstaPedida, medidasPermitidas } from "../src/domain/medidaPedida.js";
import { extractTireSizesFromUnknown } from "../src/domain/fitmentResearch.js";
import { cantidadPedidaPorElCliente } from "../src/domain/salesIntent.js";
import { buildContextualFollowUpMessage } from "../src/domain/followUpMessages.js";
import { esLlantaDeCarga, pideLlantaDeCarga } from "../src/domain/llantaDeCarga.js";

describe("el aro con medio se lee completo", () => {
  it.each([
    ["215/75R17.5", "215/75R17.5"],
    ["215/75R17.5\nEsto es lo que quiero\nTiene o no tiene", "215/75R17.5"],
    ["Llanta 215/75 R17.5 busco esta llanta", "215/75R17.5"],
    ["La llanta 275 80R22.5", "275/80R22.5"],
    ["275/80/22.5", "275/80R22.5"],
    ["295-80-22,5", "295/80R22.5"],
    ["235/75 rin 17.5", "235/75R17.5"],
    ["245/70 aro 19.5", "245/70R19.5"],
    ["295/75R24.5", "295/75R24.5"],
    ["275/8022.5", "275/80R22.5"],
    ["27580r22.5", "275/80R22.5"],
    ["rin 22.5 275 80", "275/80R22.5"],
    ["275R22.5/80", "275/80R22.5"],
    ["LT 215/75R17.5 135/133L", "215/75R17.5"],
    // Las de camión sin perfil.
    ["11R22.5", "11R22.5"],
    ["necesito 12 R 22.5", "12R22.5"],
    ["9.5R17.5", "9.5R17.5"],
    ["8,5 r17,5", "8.5R17.5"],
  ])("«%s» → %s", (texto, medida) => {
    expect(medidasCanonicas(texto)).toEqual([medida]);
  });

  it("la etiqueta guardada se vuelve a leer igual", () => {
    for (const m of ["215/75R17.5", "275/80R22.5", "11R22.5", "9.5R17.5", "7.00R15", "31X10.5R15"]) {
      expect(medidaGuardable(m)).toBe(m);
    }
  });

  it("215/75R17 no es la medida de quien escribió 215/75R17.5", () => {
    const pedidas = medidasPermitidas(["215/75R17.5"]);
    expect(medidaEstaPedida("215/75R17", pedidas)).toBe(false);
    expect(medidaEstaPedida("215/75R17.5", pedidas)).toBe(true);
    expect(medidaConfirmadaPorCliente("215/75R17", ["215/75R17.5"])).toBe(false);
    expect(medidaConfirmadaPorCliente("215/75R17.5", ["215/75R17.5"])).toBe(true);
    expect(aroDeLaMedida("215/75R17.5")).toBe(17.5);
  });

  it("el aro suelto también", () => {
    expect(aroEnTexto("necesito rin 22.5")).toBe(22.5);
    expect(aroEnTexto("R17.5")).toBe(17.5);
    expect(aroRespondido("17.5", "¿Qué aro usa?")).toBe(17.5);
    expect(aroDeRin("aro 19.5")).toBe(19.5);
    expect(anchoYAro("275 rin 22.5")).toEqual({ ancho: 275, aro: 22.5 });
    expect(loQueFaltaDeLaMedida("80 R 22.5")).toContain("*22.5*");
    expect(extractTireSizesFromUnknown("La medida es 215/75R17.5.")).toEqual(["215/75R17.5"]);
  });

  it("si el modelo manda el aro sin el medio, manda lo que escribió el cliente", () => {
    const m = { width: 215, aspect: 75, rim: 17 };
    expect(aroConSuMedio(m, ["215/75R17.5"])).toBe(17.5);
    expect(aroConSuMedio(m, ["Tiene o no tiene", "215/75R17.5"])).toBe(17.5);
    expect(aroConSuMedio(m, ["215/75R17", "215/75R17.5"])).toBe(17);
    expect(aroConSuMedio({ width: 225, aspect: 65, rim: 17 }, ["225/65R17"])).toBe(17);
  });

  it("tapar la medida no deja un «.5» suelto para el contador de llantas", () => {
    expect(enmascararMedidas("quiero 4 275/80R22.5").trim()).toBe("quiero 4");
    expect(enmascararMedidas("4 llantas 11R22.5").trim()).toBe("4 llantas");
  });

  it("es llanta de carga: no se le ofrece una de pasajero", () => {
    expect(pideLlantaDeCarga("215/75R17.5")).toBe(true);
    expect(pideLlantaDeCarga("215/75R17")).toBe(false);
    expect(esLlantaDeCarga({ name: "215/75R17.5 DIRECCIONAL" })).toBe(true);
  });
});

describe("lo que NO tiene que cambiar", () => {
  it.each([
    ["225/65R17", "225/65R17"],
    ["225/65R17.", "225/65R17"],
    ["225/65R17, 5 llantas", "225/65R17"],
    ["225/65R17,5 llantas", "225/65R17"],
    ["225/65 r17,4 unidades", "225/65R17"],
    ["205/55R16.5", "205/55R16"],
    ["235/75R15 a 22.50", "235/75R15"],
    ["7.00R15", "7.00R15"],
    ["7.50-16", "7.50R16"],
    ["33 12.50 rin 15", "33X12.5R15"],
    ["31x10.50R15", "31X10.5R15"],
  ])("«%s» → %s", (texto, medida) => {
    expect(medidasCanonicas(texto)).toEqual([medida]);
  });

  it("una cantidad o un precio no se vuelven medida de camión", () => {
    expect(medidaCanonica("necesito 12 rin 22.5")).toBeNull();
    expect(medidaCanonica("$245.11 c/u")).toBeNull();
    expect(medidaCanonica("me sale en 12 a 22.5")).toBeNull();
    expect(extractTireSizes("0998 185 6514")).toEqual([]);
    expect(aroEnTexto("rin 17,5 llantas")).toBe(17);
    expect(aroEnTexto("rin 17")).toBe(17);
  });
});

describe("el medio del aro no es una cantidad", () => {
  // Mundillantas 1756: con la medida escrita con espacio, el «.5» suelto al final
  // se leía como cinco llantas y así le llegaba al asesor.
  it.each([
    ["La llanta 275 80R22.5", null],
    ["llantas 215/75 R 17.5", null],
    ["La llanta 275 80R22.5, son 6", 6],
    ["4 llantas 275 80R22.5", 4],
    ["225/65R17,5 llantas", 5],
    ["llantas 225/65R17 5", 5],
  ])("«%s» → %s", (texto, cantidad) => {
    expect(cantidadPedidaPorElCliente(texto, null)).toBe(cantidad);
  });
});

describe("el seguimiento de una llanta de camión no ofrece lo que no hay", () => {
  const seguimiento = (tireSize: string, juegoEnSuMedida: boolean, kind: "in_window_first" | "in_window_second") =>
    buildContextualFollowUpMessage({ stage: "nuevo", tireSize, optionsCount: null, juegoEnSuMedida }, kind);

  it.each(["in_window_first", "in_window_second"] as const)("%s: dice la medida completa y no una equivalente", (kind) => {
    const texto = seguimiento("215/75R17.5", false, kind);
    expect(texto).toContain("215/75R17.5");
    expect(texto).toMatch(/asesor/i);
    expect(texto).not.toMatch(/equivalente|precios?/i);
  });

  it("si la hay (Depot las tiene), se ofrece; y la de auto sigue igual", () => {
    expect(seguimiento("215/75R17.5", true, "in_window_first")).toMatch(/le mando las opciones/i);
    expect(seguimiento("195/60R14", false, "in_window_first")).toMatch(/equivalente/i);
  });
});
