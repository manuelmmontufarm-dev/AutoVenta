/**
 * LAS PROMOCIONES NO SE SUMAN Y EL 4x3 ES UNA PROMOCIÓN (Manuel, 10-dic-2026).
 *
 * «Las promociones no se suman… si tengo 25 % en las Kenda y Winrun, y 30 % en
 * las Winrun, y las dos están prendidas, si compro Winrun gana el 30 %, si
 * compro Kenda se queda el 25 %.» Y: el botón «Cómo se dice el descuento» se
 * quita; «si quieren 4x3 que creen una promoción que use la 4x3». Con el 4x3 y
 * el 25 % prendidos: 4 llantas van en 4x3, 2 llantas con el 25 %.
 */
import { describe, expect, it, vi } from "vitest";

process.env.OPENAI_API_KEY ||= "test";
process.env.WHATSAPP_TOKEN ||= "test";
process.env.WHATSAPP_APP_SECRET ||= "test";
process.env.WHATSAPP_VERIFY_TOKEN ||= "test";
process.env.WHATSAPP_PHONE_ID ||= "test";
process.env.SELLER_PHONE ||= "593000000000";
process.env.DATABASE_URL ||= "postgresql://nadie@localhost/no_se_usa";

vi.mock("../src/db/client.js", () => ({
  sql: Object.assign(async () => [], { json: (v: unknown) => v, end: async () => undefined }),
}));

const P = await import("../src/domain/promociones.js");
const { fijarCodigosEn4x3, modoDelCodigo, modoDelNegocio } = await import("../src/domain/promocion.js");
const { buildQuote, lineaEn4x3 } = await import("../src/services/quotePdf.js");
type CatalogItem = import("../src/domain/catalog.js").CatalogItem;
type Promocion = import("../src/domain/promociones.js").Promocion;

/** Una llanta de Depot: lista $L y precio de hoy con el −25 %. */
const llanta = (code: string, brand: string, lista: number, conSiempre = true): CatalogItem => ({
  id: code, code, name: `${brand} 185/65R14`, brand, design: "X", size: null, sizeLabel: "185/65R14",
  price: lista / 1.15, sourcePrice: lista, priceTier: "pvp1", prices: { pvp1: lista, pvp2: null, pvp3: null, pvp4: null }, taxRate: 0.15,
  customerPriceWithTax: lista, minimumPriceWithTax: conSiempre ? Math.round(lista * 75) / 100 : lista, distributorPriceWithTax: lista,
  stock: 20, availability: "available", imageUrl: null, imageSource: null, loadSpeed: null, active: true, source: "contifico",
});

let id = 1;
const promo = (extra: Partial<Promocion>): Promocion => ({
  id: id++, nombre: "Promo", tipo: "porcentaje", textoExtra: null, activa: true, desde: null, hasta: null,
  parametros: {}, filas: [], origen: "panel", creadaEn: "", actualizadaEn: "", ...extra,
});
const SIEMPRE = promo({ nombre: "Descuento de siempre", parametros: { todas: true, porcentaje: 25 }, origen: "politica:descuento-de-siempre" });
const CUATRO_POR_TRES = promo({ nombre: "4x3", tipo: "nxm", parametros: { todas: true, lleva: 4, paga: 3 }, origen: "ajustes:4x3" });
const HOY = new Date("2026-12-10T12:00:00-05:00");

describe("dos porcentajes prendidos: gana el mayor, no se suman", () => {
  it("25 % en todas y 30 % en las Winrun: Winrun con 30 %, Kenda con 25 %", () => {
    const kenda = llanta("K1", "KENDA", 100);
    const winrun = llanta("W1", "WINRUN", 100);
    const treinta = promo({ nombre: "Winrun 30", filas: [{ codigo: "W1", medida: null, porcentaje: 30 }] as never });
    P.aplicarPromociones([kenda, winrun], [treinta, SIEMPRE], HOY);
    expect(winrun.minimumPriceWithTax).toBe(70);
    expect(winrun.promocionDePrecio?.nombre).toBe("Winrun 30");
    expect(kenda.minimumPriceWithTax).toBe(75);
    expect(kenda.promocionDePrecio).toBeUndefined();
  });
});

describe("el 4x3 para todas con el descuento de siempre prendido (Depot)", () => {
  const armar = () => {
    const kr203 = llanta("KR203", "KENDA", 88.25);
    P.aplicarPromociones([kr203], [CUATRO_POR_TRES, SIEMPRE], HOY);
    return kr203;
  };

  it("la llanta queda con el 4x3 sobre la LISTA y su precio de hoy no cambia", () => {
    const kr203 = armar();
    expect(kr203.minimumPriceWithTax).toBe(66.19);
    expect(kr203.promocionPorCantidad?.base).toBe(88.25);
    expect(P.codigosEn4x3([kr203])).toEqual(["KR203"]);
  });

  it("con 4 llantas gana el 4x3: se firma 3 × $88.25 = $264.75", () => {
    const kr203 = armar();
    const con4 = P.productoParaCantidad(kr203, 4);
    expect(con4.promocionDePrecio?.nombre).toBe("4x3");
    expect(con4.customerPriceWithTax).toBe(88.25);
    fijarCodigosEn4x3(P.codigosEn4x3([kr203]));
    const linea = {
      code: "KR203", description: "KENDA KR203", quantity: 4, unitPrice: con4.minimumPriceWithTax / 1.15,
      listPriceWithTax: con4.customerPriceWithTax, salePriceWithTax: con4.minimumPriceWithTax,
    };
    expect(lineaEn4x3(linea as never)).toBe(true);
    expect(buildQuote([linea as never], "Daniel", "593984787274").total).toBe(264.75);
  });

  it("con 2, 3 o 5 llantas el 4x3 no gana: sigue el 25 %", () => {
    const kr203 = armar();
    for (const q of [1, 2, 3, 5]) expect(P.productoParaCantidad(kr203, q)).toBe(kr203);
    // Y no hay nada «pendiente» que empujar: llevando 4 paga lo mismo que con el 25 %.
    expect(P.promocionPendiente(kr203, 2)).toBeNull();
  });

  it("con 8 llantas paga 6", () => {
    const con8 = P.productoParaCantidad(armar(), 8);
    expect(con8.promocionDePrecio?.nombre).toBe("4x3");
    expect(P.totalConPromocion({ t: "nxm", lleva: 4, paga: 3 }, 88.25, 8)).toBe(529.5);
  });

  it("con el 25 % APAGADO: 4 llantas en 4x3 y 2 llantas a precio de lista", () => {
    const kr203 = llanta("KR203", "KENDA", 88.25, false);
    P.aplicarPromociones([kr203], [CUATRO_POR_TRES, { ...SIEMPRE, activa: false }], HOY);
    expect(P.productoParaCantidad(kr203, 4).minimumPriceWithTax).toBe(66.18);
    expect(P.productoParaCantidad(kr203, 2)).toBe(kr203);
    expect(kr203.minimumPriceWithTax).toBe(88.25);
  });

  it("el hecho para el bot dice el 4x3 con el precio normal y el precio de hoy para otra cantidad", () => {
    const kr203 = armar();
    const h = P.hechoDePromocionPorCantidad(kr203.promocionPorCantidad!, kr203.minimumPriceWithTax);
    expect(h).toContain("con 4 llantas: $66.18 c/u ($264.75 en total)");
    expect(h).toContain("con otra cantidad, el precio de hoy de $66.19 c/u");
    expect(h).toContain("la 4.ª gratis");
    expect(h).not.toContain("con 2 llantas");
  });
});

describe("el 4x3 solo para algunas llantas", () => {
  it("un 4x3 de las Kenda no hace que la Winrun con 25 % se diga 4x3", () => {
    const kenda = llanta("K1", "KENDA", 100);
    const winrun = llanta("W1", "WINRUN", 100);
    const soloKenda = promo({ nombre: "4x3 Kenda", tipo: "nxm", parametros: { lleva: 4, paga: 3 }, filas: [{ codigo: "K1", medida: null }] as never });
    P.aplicarPromociones([kenda, winrun], [soloKenda, SIEMPRE], HOY);
    fijarCodigosEn4x3(P.codigosEn4x3([kenda, winrun]));
    expect(modoDelCodigo("K1")).toBe("3x4");
    expect(modoDelCodigo("W1")).toBe("porcentaje");
    expect(modoDelNegocio()).toBe("3x4");
    fijarCodigosEn4x3([]);
    expect(modoDelNegocio()).toBe("porcentaje");
  });

  it("dos promos por cantidad en la misma llanta: con cada cantidad gana la más barata", () => {
    const kenda = llanta("K1", "KENDA", 100, false);
    const cuatro = promo({ nombre: "4x3", tipo: "nxm", parametros: { lleva: 4, paga: 3 }, filas: [{ codigo: "K1", medida: null }] as never });
    const segunda = promo({ nombre: "2.ª al 40", tipo: "enesima", parametros: { posicion: 2, porcentaje: 40 }, filas: [{ codigo: "K1", medida: null }] as never });
    P.aplicarPromociones([kenda], [cuatro, segunda], HOY);
    // 2 llantas: el 4x3 no rebaja; la 2.ª al 40 % sí ($160).
    expect(P.productoParaCantidad(kenda, 2).promocionDePrecio?.nombre).toBe("2.ª al 40");
    // 4 llantas: 4x3 = $300; 2.ª al 40 % = $320. Gana el 4x3.
    expect(P.productoParaCantidad(kenda, 4).promocionDePrecio?.nombre).toBe("4x3");
  });

  it("repetir la aplicación sobre la misma llanta no duplica la promo", () => {
    const kenda = llanta("K1", "KENDA", 100);
    P.aplicarPromociones([kenda], [CUATRO_POR_TRES, SIEMPRE], HOY);
    P.aplicarPromociones([kenda], [CUATRO_POR_TRES, SIEMPRE], HOY);
    expect(P.promosPorCantidadDe(kenda)).toHaveLength(1);
  });
});
