import { describe, expect, it } from "vitest";
import { esObjecionDePrecio, respuestaConLasMasBaratas } from "../src/domain/objecionDePrecio.js";

describe("«en otro lado me salen más baratas»", () => {
  it.each([
    "Está caro, en otro lado me salen más baratas", "en otro lado me salen más baratas", "me dieron mejor precio en otra llantera",
    "en la competencia estan mas economicas",
  ])("es objeción: «%s»", (t) => expect(esObjecionDePrecio(t)).toBe(true));
  it.each([
    "¿cuál es la más barata?", "tienen local en otro lado?", "la mas varata q tenga",
    "xq cuesta tanto si en facebook me venden unas xinas a mitad",
  ])("no lo es: «%s»", (t) => expect(esObjecionDePrecio(t)).toBe(false));
});

describe("la respuesta con un solo precio", () => {
  const base = { medida: "225/60R17", cantidad: 4, yaCotizada: true, incluye: "*INCLUYE*\n- Alineación", vista: { nombre: "FALKEN ZIEX", unitario: 150, total: 600 } };
  it("muestra hasta dos más baratas con precio y ofrece la primera", () => {
    const r = respuestaConLasMasBaratas({ ...base, masBaratas: [
      { nombre: "WINRUN R380", unitario: 80, total: 320 }, { nombre: "KENDA KR628", unitario: 100, total: 400 }] });
    expect(r).toContain("*WINRUN R380*: *$80.00 c/u* · 4 llantas *$320.00*");
    expect(r).toContain("KENDA KR628");
    expect(r).toMatch(/¿Le cotizo la \*WINRUN R380\*\?/);
    expect(r).not.toMatch(/asesor|le muestro/i);
  });
  it("si ya tiene la más barata, se dice y se defiende", () => {
    const r = respuestaConLasMasBaratas({ ...base, masBaratas: [] });
    expect(r).toMatch(/La más económica que tengo en \*225\/60R17\* ya es la \*FALKEN ZIEX\*/);
    expect(r).toContain("Alineación");
    expect(r).toMatch(/incluye lo mismo\.$/);
  });
});
