import { describe, expect, it } from "vitest";
import { cuentaDelVelocimetro, preguntaDePresion, respuestaTecnica } from "../src/domain/respuestasTecnicas.js";
import { dijoUsadas, LINEA_DE_CHINAS_NUEVAS, nombraChinas, sinInventarUsadas } from "../src/domain/llantasChinas.js";

const AMIGO = "una consulta yo tengo 225/60r17 y un amigo me vende unos aros con 235/55r18, m descalibra el velosimetro o no pasa nada";

describe("el velocímetro se calcula", () => {
  it("la consulta del 23-dic: 701,8 → 715,7 mm, 2 %, marca menos que la real", () => {
    const c = cuentaDelVelocimetro(AMIGO)!;
    expect(c).toMatchObject({ original: "225/60R17", nueva: "235/55R18" });
    expect(c.originalMm).toBeCloseTo(701.8, 1);
    expect(c.nuevaMm).toBeCloseTo(715.7, 1);
    const r = respuestaTecnica(AMIGO)!;
    expect(r).toMatchObject({ tema: "velocimetro", solaPregunta: true, medidaDelCarro: "225/60R17" });
    expect(r.texto).toMatch(/2 % más alta/);
    expect(r.texto).toMatch(/marcar un poco \*menos\*.*102 km\/h/);
    expect(r.contestada(r.texto)).toBe(true);
    expect(r.contestada("En 235/55R18 tengo la WINRUN a $104.10. ¿Le cotizo?")).toBe(false);
  });
  it.each([
    ["quiero poner 235/55R18, mi carro trae 225/60R17, se daña el velocimetro?", "225/60R17", "235/55R18"],
    ["si cambio de 205/55R16 a 225/45R17 se descalibra el velocímetro", "205/55R16", "225/45R17"],
    ["cambiar 265/70R16 por 245/70R16 afecta el velocimetro?", "265/70R16", "245/70R16"],
  ])("cuál tiene y cuál quiere: «%s»", (t, original, nueva) => expect(cuentaDelVelocimetro(t)).toMatchObject({ original, nueva }));
  it("con una sola medida, la suya es la de la ficha", () => {
    expect(cuentaDelVelocimetro("y si le pongo 235/55R18 se descalibra?", "225/60R17")).toMatchObject({ original: "225/60R17" });
    expect(cuentaDelVelocimetro("y si le pongo 235/55R18 se descalibra?", null)).toBeNull();
  });
  it("más chica: marca más; sin la pregunta, nada", () => {
    expect(respuestaTecnica("tengo 265/70R16 y pongo 245/70R16, el velocimetro marca mal?")!.texto).toMatch(/más baja[\s\S]*marcar un poco \*más\*/);
    expect(respuestaTecnica("tengo 225/60R17 y quiero 235/55R18")).toBeNull();
    expect(respuestaTecnica(`${AMIGO}. y quiero precio de la 235/55r18`)!.solaPregunta).toBe(false);
  });
});

describe("la presión", () => {
  it.each([
    "y la yanta dice 44 psi max, le pongo eso o cuanto",
    "la llanta marca 51 psi, le pongo eso?",
  ])("el número de la llanta es el máximo: «%s»", (t) => {
    const r = respuestaTecnica(t)!;
    expect(r.texto).toMatch(/es el máximo/);
    expect(r.texto).toMatch(/adhesivo de la puerta/);
    expect(r.contestada(r.texto)).toBe(true);
  });
  it("sin número también", () => expect(respuestaTecnica("que presion le pongo a mis llantas")!.texto).toMatch(/La presión correcta/));
  it.each(["cuantas libras aguanta esa llanta", "necesito 4 llantas 205/55R16", "me inflaron el precio"])(
    "no es de presión: «%s»", (t) => expect(preguntaDePresion(t)).toBeNull());
});

describe("chinas no es usadas", () => {
  const XINAS = "xq cuesta tanto si en facebook me venden unas xinas a mitad";
  it("se lee como se escribe", () => {
    expect(nombraChinas(XINAS)).toBe(true);
    expect(nombraChinas("unas chinitas baratas")).toBe(true);
    expect(nombraChinas("cochina")).toBe(false);
    expect(dijoUsadas([XINAS])).toBe(false);
    expect(dijoUsadas(["me venden unas usadas"])).toBe(true);
  });
  it("sale lo inventado y queda la defensa del precio", () => {
    const { texto, quitadas } = sinInventarUsadas(
      "Las de Facebook son usadas, y no se sabe su historial. Con nosotros incluye instalación y seguro.\n---\n¿Le cotizo la KR601?");
    expect(quitadas).toHaveLength(1);
    expect(texto).toBe(`${LINEA_DE_CHINAS_NUEVAS}\n\nCon nosotros incluye instalación y seguro.\n---\n¿Le cotizo la KR601?`);
    expect(sinInventarUsadas("Incluye instalación.").quitadas).toEqual([]);
  });
});
