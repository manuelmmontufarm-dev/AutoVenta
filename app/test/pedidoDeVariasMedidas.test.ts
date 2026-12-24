import { describe, expect, it } from "vitest";
import {
  eleccionPorMarca, pedidoDeVariasMedidas, pideLaMasBarata, preciosDelPedido, respuestaAlPedido, type MedidaConOpciones,
} from "../src/domain/pedidoDeVariasMedidas.js";

describe("el pedido de dos medidas", () => {
  it.each<[string, Array<[string, number]>]>([
    ["necesito 2 de 205/55r16 y 2 de 265/70r16 en una sola proforma porfa", [["205/55R16", 2], ["265/70R16", 2]]],
    ["cotizame 4 llantas 195/65r15 y 2 llantas 185/60r14", [["195/65R15", 4], ["185/60R14", 2]]],
    ["quiero un par de 205 55 16 y un par de 265 70 16", [["205/55R16", 2], ["265/70R16", 2]]],
    ["205/55R16 x2, 265/70R16 x4", [["205/55R16", 2], ["265/70R16", 4]]],
    ["precio de 205/55R16 y 265/70R16, 4 de cada una", [["205/55R16", 4], ["265/70R16", 4]]],
    ["necesito delanteras 225/45R18 y traseras 255/40R18", [["225/45R18", 2], ["255/40R18", 2]]],
    ["precio de la 205/55R16 y de la 265/70R16", [["205/55R16", 4], ["265/70R16", 4]]],
  ])("«%s»", (texto, esperado) => {
    expect(pedidoDeVariasMedidas(texto)?.map((p) => [p.medida, p.cantidad])).toEqual(esperado);
  });
  it.each([
    "tengo 205/55R16 pero quiero 215/55R16",
    "205/55R16 o 215/55R16?",
    "necesito 4 de 205/55R16",
    "una consulta yo tengo 225/60r17 y un amigo me vende unos aros con 235/55r18, m descalibra el velosimetro o no pasa nada",
    "tengo 265/70R16 y 245/70R16",
  ])("no lo es: «%s»", (t) => expect(pedidoDeVariasMedidas(t)).toBeNull());
});

describe("la respuesta a los precios", () => {
  it.each(["si esas dos, las mas baratas", "dale", "las más económicas", "hágame la proforma", "las baratas porfa", "si"])(
    "cotiza: «%s»", (t) => expect(respuestaAlPedido(t)).toBe("cotizar"));
  it.each(["no, solo las primeras", "está caro", "hacen envíos?", "mejor otra marca", "si pero 4 de 205/55R16"])(
    "la atiende el vendedor: «%s»", (t) => expect(respuestaAlPedido(t)).toBe("otra_cosa"));
  it("«la mas varata» también", () => expect(pideLaMasBarata("la mas varata q tenga")).toBe(true));
});

const op = (codigo: string, marca: string, unitario: number, c: number) =>
  ({ codigo, marca, diseno: "X1", unitario, total: unitario * c });
const PEDIDO: MedidaConOpciones[] = [
  { medida: "205/55R16", cantidad: 2, opciones: [op("A", "WINRUN", 60, 2), op("B", "KENDA", 90, 2)] },
  { medida: "265/70R16", cantidad: 2, opciones: [op("C", "KENDA", 150, 2), op("D", "FALKEN", 220, 2)] },
];

describe("los precios del pedido", () => {
  it("van las dos medidas, con su cantidad y el total junto", () => {
    const t = preciosDelPedido(PEDIDO);
    expect(t).toContain("*205/55R16* (2 llantas)");
    expect(t).toContain("*265/70R16* (2 llantas)");
    expect(t).toContain("las 4 llantas le quedan en *$420.00* con IVA");
  });
  it("«las kenda» elige en las dos; una marca que falta en una, no", () => {
    expect(eleccionPorMarca("las kenda", PEDIDO)?.map((o) => o.codigo)).toEqual(["B", "C"]);
    expect(eleccionPorMarca("las winrun", PEDIDO)).toBeNull();
  });
});
