import { describe, expect, it } from "vitest";
import { desdeDondeEsAjena, esPreguntaGeneralDeMedida, medidasAjenas, noSabeLaMedidaDeSuCarro } from "../src/domain/medidaAjena.js";
import { medidasEscritasPorElCliente } from "../src/domain/medidaDelCliente.js";
import { medidasEnTexto, mensajesDeLaVisitaActual } from "../src/domain/medidaPedida.js";

const LONAS = "buenas, cuantas lonas tiene una 265/70R16 para camioneta y en que se diferencia una A/T de una M/T";
const TUCSON = "tengo un hyundai tucson 2021 y no se que medida usa. manejo en ciudad y a veces salgo a lastre, cual me recomienda";
const COTIZAME = "cotizame 4 para la tucson con iva y me manda en pdf por favor";
const DMAX = "tngo una dmax ando en el oriente puro lodo y piedra. la medida es 265 70 16 q me conviene y cuantas lonas tiene";

const t0 = Date.parse("2026-12-23T15:00:00Z");
const chat = (...textos: string[]) => textos.map((content, i) => ({ content, created_at: new Date(t0 + i * 60_000) })).reverse();
const suyas = (...textos: string[]) => medidasEscritasPorElCliente(mensajesDeLaVisitaActual(chat(...textos)).map((m) => m.content));

describe("la medida de una pregunta anterior no es la del carro", () => {
  it("la conversación del 23-dic: la 265/70R16 deja de ser suya y así sigue", () => {
    expect(suyas(LONAS)).toEqual(["265/70R16"]);
    expect(suyas(LONAS, TUCSON)).toEqual([]);
    expect(suyas(LONAS, TUCSON, COTIZAME)).toEqual([]);
    expect(medidasAjenas(chat(LONAS, TUCSON, COTIZAME), medidasEnTexto)).toEqual(["265/70R16"]);
  });
  it("lo que escribe DESPUÉS sí es suyo", () => {
    expect(suyas(LONAS, TUCSON, "es la 225/60R17")).toEqual(["225/60R17"]);
  });
  it("la pregunta de curiosidad sale entera: su «lodo» no es del Aveo", () => {
    const [, viejo] = mensajesDeLaVisitaActual(chat("que tal es una llanta 31x10.5R15 para lodo?", "ah ya. yo tengo un chevrolet aveo 2015 y no se la medida, cual le pongo"));
    expect(viejo?.content ?? "").not.toContain("lodo");
  });
  it("conserva lo demás que dijo antes (uso, cantidad)", () => {
    const [, viejo] = mensajesDeLaVisitaActual(chat("quiero 4 llantas 265/70R16 para lodo", "no, para mi vitara, no se que medida lleva"));
    expect(viejo.content).toMatch(/quiero 4 llantas\s+para lodo/);
  });
  it("vacía también el hecho medida_escrita, y no toca la fila original", () => {
    const filas = chat(LONAS, TUCSON).map((m) => ({ ...m, metadata: { medida_escrita: ["265/70R16"] } }));
    expect(mensajesDeLaVisitaActual(filas)[1].metadata.medida_escrita).toEqual([]);
    expect(filas[1].metadata.medida_escrita).toEqual(["265/70R16"]);
  });
  it.each([
    ["qué tal es una 31x10.5R15 para lodo?", "ah ya. yo tengo un chevrolet aveo 2015 y no se la medida, cual le pongo"],
    ["cuantas lonas tiene la 265/70R16?", "tengo un kia sportage 2020 cual me recomienda"],
    ["cuantas lonas tiene la 265/70R16?", "no se que medida usa mi carro"],
  ])("variantes: «%s» → «%s»", (a, b) => expect(suyas(a, b)).toEqual([]));
  it("en dos mensajes seguidos", () => {
    expect(suyas(LONAS, "tengo un hyundai tucson 2021", "no se la medida")).toEqual([]);
  });

  it.each([
    [["necesito 205/55R16", "es para un hyundai accent 2018"], ["205/55R16"]],
    [[DMAX, "es una chevrolet dmax 2019"], ["265/70R16"]],
    [["205/55R16 precio", "no se si esa medida le queda a mi carro, es un corolla"], ["205/55R16"]],
    [["205/55R16", "no se donde ver la medida en mi carro"], ["205/55R16"]],
    [["tengo un aveo, no se que medida usa, creo que 185/60R14"], ["185/60R14"]],
    [["tengo un aveo y no se la medida", "ya vi, es 185/60R14", "es un aveo 2015"], ["185/60R14"]],
  ])("sigue siendo suya: %j", (textos, esperado) => expect(suyas(...(textos as string[]))).toEqual(esperado));

  it("los lectores sueltos", () => {
    expect(noSabeLaMedidaDeSuCarro(TUCSON)).toBe(true);
    expect(noSabeLaMedidaDeSuCarro("no se la medida")).toBe(false);
    expect(esPreguntaGeneralDeMedida(LONAS)).toBe(true);
    expect(esPreguntaGeneralDeMedida(DMAX)).toBe(false);
    expect(desdeDondeEsAjena(chat("205/55R16"))).toBe(-1);
  });
});
