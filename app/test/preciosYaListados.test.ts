/**
 * Conv 57556 (Depot, 8-dic-2026): la lista con precios salió y, 17 s después,
 * el turno de «Precio y qué incluye» la repitió en prosa. Manuel: «esto está
 * repetitivo». Ver `domain/preciosYaListados.ts`.
 */
import { describe, expect, it } from "vitest";
import { centavosDe, pideQueSeLaRepitan, sinPreciosYaListados } from "../src/domain/preciosYaListados.js";

const LISTA_ENVIADA = [
  "1 · KENDA KR605 — $162.71 c/u · 4 = $650.84",
  "2 · FALKEN ZIEX CT60 A/S — $205.43 c/u · 4 = $821.72",
  "3 · FALKEN AZENIS FK520L — $214.76 c/u · 4 = $859.04",
].join("\n");

// El borrador real que salió en producción (tal cual, con el «---» de la pregunta).
const BORRADOR_57556 =
  "Precio por llanta con IVA: Kenda KR605 $162.71 (4 = $650.84), Falken Ziex CT60 A/S $205.43 (4 = $821.72) y Falken Azenis FK520L $214.76 (4 = $859.04).\n\n"
  + "El precio incluye IVA, Ecovalor, instalación completa, alineación y balanceo, revisión de su vehículo, mantenimiento con rotación cada 10.000 km sin costo y seguro contra golpes, cortes o daños de la llanta. El aro no está incluido; válvulas y nitrógeno los confirma el asesor en tienda.\n"
  + "---\n¿Le cotizo la 1, la 2 o la 3?";

describe("los precios de la lista no se dictan dos veces (conv 57556)", () => {
  it("el caso real: sale la frase con los precios, queda lo que incluye y la pregunta", () => {
    const { texto, quitadas } = sinPreciosYaListados(BORRADOR_57556, [LISTA_ENVIADA]);
    expect(quitadas).toHaveLength(1);
    expect(texto).not.toMatch(/\$162\.71|\$205\.43|\$214\.76/);
    expect(texto).toMatch(/^El precio incluye IVA/);
    expect(texto).toContain("instalación completa");
    expect(texto.trim().endsWith("¿Le cotizo la 1, la 2 o la 3?")).toBe(true);
  });

  it("sin lista enviada antes, la misma frase es la respuesta y se queda", () => {
    expect(sinPreciosYaListados(BORRADOR_57556, []).texto).toBe(BORRADOR_57556);
    expect(sinPreciosYaListados(BORRADOR_57556, ["Opciones enviadas: KENDA KR605"]).texto).toBe(BORRADOR_57556);
  });

  it("una frase sobre UNA opción contesta algo y no se toca", () => {
    const t = "La 2, Falken Ziex CT60 A/S, está en $205.43 c/u ($821.72 las 4). ¿Se la cotizo?";
    expect(sinPreciosYaListados(t, [LISTA_ENVIADA]).texto).toBe(t);
  });

  it("una frase con un monto que NO es de la lista (la cotización, un total nuevo) no se toca", () => {
    const t = "Con las 4 Kenda a $162.71 y el aro a $40.00 le queda en $690.84.";
    expect(sinPreciosYaListados(t, [LISTA_ENVIADA]).texto).toBe(t);
  });

  it("la lista reescrita con viñetas y solo los totales también sale, con su anuncio (simulador, 8-dic)", () => {
    const enviada = "1 · WINRUN MAXCLAW H/T2 — $92.59 c/u · 4 = $370.36\n2 · KENDA KR50 — $120.80 c/u · 4 = $483.20\n3 · FALKEN ZE310R — $161.08 c/u · 4 = $644.32";
    const borrador = "Los precios por 4 llantas en *235/60R16* son:\n• *WINRUN MAXCLAW H/T2*: *$370.36*\n• *KENDA KR50*: *$483.20*\n• *FALKEN ZE310R*: *$644.32*\n\n"
      + "Incluye *IVA y Ecovalor*, instalación completa y *seguro contra golpes*.\n---\n¿Le cotizo la 1, la 2 o la 3?";
    const { texto, quitadas } = sinPreciosYaListados(borrador, [enviada]);
    expect(quitadas).toHaveLength(4);
    expect(texto).not.toMatch(/\$/);
    expect(texto).toMatch(/^Incluye \*IVA/);
    expect(texto).toContain("¿Le cotizo la 1, la 2 o la 3?");
  });

  it("«La 1 está en … La 2 está en …» (una opción por frase) también es la lista otra vez", () => {
    const enviada = "1 · WINRUN MAXCLAW H/T2 — $92.59 c/u · 4 = $370.36\n2 · KENDA KR50 — $120.80 c/u · 4 = $483.20\n3 · FALKEN ZE310R — $161.08 c/u · 4 = $644.32";
    const borrador = "La 1 está en *$92.59 c/u* y el juego de 4 en *$370.36*.\nLa 2 está en *$120.80 c/u* y el juego de 4 en *$483.20*.\nLa 3 está en *$161.08 c/u* y el juego de 4 en *$644.32*.\n\nIncluye *IVA y Ecovalor* e instalación completa.";
    const { texto } = sinPreciosYaListados(borrador, [enviada]);
    expect(texto).toBe("Incluye *IVA y Ecovalor* e instalación completa.");
  });

  it("«va desde $370.36 hasta $644.32, según la marca» también (simulador, 8-dic)", () => {
    const enviada = "1 · WINRUN MAXCLAW H/T2 — $92.59 c/u · 4 = $370.36\n2 · KENDA KR50 — $120.80 c/u · 4 = $483.20\n3 · FALKEN ZE310R — $161.08 c/u · 4 = $644.32";
    const borrador = "El precio por 4 llantas en *235/60R16* va desde *$370.36* hasta *$644.32*, según la marca. Incluye instalación completa.";
    expect(sinPreciosYaListados(borrador, [enviada]).texto).toBe("Incluye instalación completa.");
  });

  it("una frase que repite un precio PERO dice algo más se queda", () => {
    const t = "La 2, KENDA KR50, a $120.80 es la más silenciosa. La 3 a $161.08 dura más en carretera.";
    expect(sinPreciosYaListados(t, ["1 · WINRUN MAXCLAW H/T2 — $92.59 c/u · 4 = $370.36\n2 · KENDA KR50 — $120.80 c/u · 4 = $483.20\n3 · FALKEN ZE310R — $161.08 c/u · 4 = $644.32"]).texto).toBe(t);
  });

  it("el anuncio que dice algo más se queda, cerrado con punto (simulador, 8-dic)", () => {
    const enviada = "1 · WINRUN MAXCLAW H/T2 — $92.59 c/u · 4 = $370.36\n2 · KENDA KR50 — $120.80 c/u · 4 = $483.20\n3 · FALKEN ZE310R — $161.08 c/u · 4 = $644.32";
    const borrador = "Los precios por 4 llantas ya incluyen IVA y Ecovalor:\n1) *WINRUN MAXCLAW H/T2*: $370.36\n2) *KENDA KR50*: $483.20\n3) *FALKEN ZE310R*: $644.32\n\nIncluye instalación completa.";
    expect(sinPreciosYaListados(borrador, [enviada]).texto).toBe("Los precios por 4 llantas ya incluyen IVA y Ecovalor.\n\nIncluye instalación completa.");
  });

  it("una viñeta sola (una opción) se queda", () => {
    const t = "Le recuerdo la que eligió:\n• *KENDA KR605*: *$650.84* las 4";
    expect(sinPreciosYaListados(t, [LISTA_ENVIADA]).texto).toBe(t);
  });

  it("una lista NUEVA (otros precios) no se toca", () => {
    const nueva = "1 · KENDA KR50 — $120.80 c/u · 4 = $483.20\n2 · FALKEN ZE310R — $161.08 c/u · 4 = $644.32";
    expect(sinPreciosYaListados(nueva, [LISTA_ENVIADA]).texto).toBe(nueva);
  });

  it("lee montos con separador de miles y con coma decimal", () => {
    expect(centavosDe("1,045.40")).toBe(104540);
    expect(centavosDe("1.045,40")).toBe(104540);
    expect(centavosDe("162.71")).toBe(16271);
    expect(centavosDe("650")).toBe(65000);
  });

  it("si el cliente pide que se la repitan, el paso no corre", () => {
    for (const t of ["me repite los precios?", "no me llegó la imagen", "mándemelas otra vez", "Me las vuelve a pasar"]) expect(pideQueSeLaRepitan(t), t).toBe(true);
    for (const t of ["Precio y que incluye", "cuánto cuestan", "y la garantía?"]) expect(pideQueSeLaRepitan(t), t).toBe(false);
  });
});
