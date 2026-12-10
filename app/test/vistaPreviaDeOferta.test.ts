/**
 * LA VISTA PREVIA DE «OFERTA Y DISEÑO» (3-dic-2026).
 *
 * Manuel: «ya está bien, pero no puedo VER lo que estoy armando». Reproducido
 * con la base de Competimotor: Black Friday estaba PRENDIDA (27 llantas, aros
 * 18 a 20) y la vista previa dibujaba siempre una Townhall aro 16 sin promo.
 *
 * Acá: qué llanta se elige según lo que el negocio mira (una promoción
 * guardada, una que se arma sin guardar, «cómo se dice el descuento»), que el
 * borrador se monta con el mismo `aplicarPromociones` del catálogo sin tocar el
 * catálogo de verdad, y los estados que no pueden romper la pantalla: apagada,
 * vencida, sin llantas, formulario a medio llenar.
 */
import { describe, expect, it, vi } from "vitest";

process.env.NEGOCIO = "mundillantas";
delete process.env.IDENTIDAD;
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
const S = await import("../src/services/promociones.js");
const V = await import("../src/services/vistaPreviaDeOferta.js");
type CatalogItem = import("../src/domain/catalog.js").CatalogItem;
type Promocion = import("../src/domain/promociones.js").Promocion;
type PromocionDeTemporada = import("../src/negocio/politica.js").PromocionDeTemporada;
type Entrada = import("../src/services/vistaPreviaDeOferta.js").EntradaDeMuestra;

const item = (code: string, brand: string, sizeLabel: string, precio: number, extra: Partial<CatalogItem> = {}): CatalogItem => ({
  id: code, code, name: `${brand} ${sizeLabel} MODELO`, brand, design: "MODELO", size: null, sizeLabel,
  price: precio / 1.15, sourcePrice: precio, priceTier: "pvp1", prices: { pvp1: precio, pvp2: null, pvp3: null, pvp4: null }, taxRate: 0.15,
  customerPriceWithTax: precio, minimumPriceWithTax: precio, distributorPriceWithTax: precio, stock: 20, availability: "available",
  imageUrl: null, imageSource: null, loadSpeed: null, active: true, source: "archivo",
  ...extra,
});

let siguienteId = 1;
const promo = (tipo: Promocion["tipo"], filas: Promocion["filas"], extra: Partial<Promocion> = {}): Promocion => ({
  id: siguienteId++, nombre: "Black Friday", tipo, textoExtra: null, activa: true, desde: "2026-11-20", hasta: "2026-12-05",
  parametros: {}, filas, origen: "panel", creadaEn: "2026-11-24T00:00:00Z", actualizadaEn: "2026-11-24T00:00:00Z",
  ...extra,
});
const HOY = new Date("2026-12-03T12:00:00-05:00");

/** El catálogo como lo deja la sincronización: precios de hoy, y encima las promociones vigentes. */
function catalogo(llantas: CatalogItem[], promos: Promocion[]) {
  const items = llantas.map((l) => ({ ...l }));
  const bases = P.preciosBaseDe(items);
  P.aplicarPromociones(items, promos, HOY, bases);
  return { items, bases, promos };
}

/** Competimotor: la muestra de siempre es aro 16; el Black Friday va en aro 18. */
const R16 = [item("T16", "TOWNHALL", "205/55R16", 62.1), item("K16", "KENDA", "205/55R16", 80), item("W16", "WINRUN", "205/55R16", 55)];
const R18 = [item("A0545", "WINRUN", "225/60R18", 98.9), item("A0251", "KENDA", "225/60R18", 148.35), item("F18", "FALKEN", "225/60R18", 205)];
const BLACK_FRIDAY = () => promo("precio_nuevo", [
  { codigo: "A0545", medida: "225/60R18", precio: 75 },
  { codigo: "A0251", medida: "225/60R18", precio: 115 },
]);

function entrada(c: ReturnType<typeof catalogo>, extra: Partial<Entrada> = {}): Entrada {
  return { ...c, deSiempre: c.items.filter((i) => i.sizeLabel === "205/55R16"), juegoCompleto: 4, ahora: HOY, ...extra };
}

describe("una promoción prendida se ve sin pedirla (el Black Friday de Competimotor)", () => {
  it("la muestra de siempre es aro 16 y no la lleva: se dibuja una llanta que sí", () => {
    const c = catalogo([...R16, ...R18], [BLACK_FRIDAY()]);
    const m = V.prepararMuestra(entrada(c));
    expect(m.producto.code).toBe("A0545");
    expect(m.producto.promocionDePrecio?.nombre).toBe("Black Friday");
    expect(m.producto.minimumPriceWithTax).toBe(75);
    expect(m.producto.customerPriceWithTax).toBe(98.9);
    expect(m.info.estado).toBe("con_oferta");
    expect(m.info.titulo).toContain("Black Friday");
    // En «Opciones» van otras marcas de la MISMA medida, no la muestra de aro 16.
    expect(m.productos.map((p) => p.sizeLabel)).toEqual(["225/60R18", "225/60R18", "225/60R18"]);
  });

  it("sin ninguna promoción vigente queda la muestra de siempre, y lo dice", () => {
    const c = catalogo([...R16, ...R18], []);
    const m = V.prepararMuestra(entrada(c));
    expect(m.producto.code).toBe("T16");
    expect(m.info.estado).toBe("normal");
    expect(m.cantidad).toBe(4);
  });

  it("sin inventario se dibuja el ejemplo de respaldo y la nota lo avisa", () => {
    const ejemplo = [item("EJ1", "FALKEN", "205/55R16", 118.2), item("EJ2", "KENDA", "205/55R16", 74.6)];
    const m = V.prepararMuestra({ items: [], bases: new Map(), promos: [], deSiempre: ejemplo, juegoCompleto: 4, ahora: HOY });
    expect(m.producto.code).toBe("EJ1");
    expect(m.info.estado).toBe("sin_catalogo");
  });
});

describe("mirar una promoción guardada: prenderla y apagarla cambia la imagen", () => {
  it("prendida: una de SUS llantas, con el precio de la promo y a cuántas les toca", () => {
    const bf = BLACK_FRIDAY();
    const c = catalogo([...R16, ...R18], [bf]);
    const m = V.prepararMuestra(entrada(c, { foco: { clase: "promocion", id: bf.id } }));
    expect(m.producto.promocionDePrecio?.promocionId).toBe(bf.id);
    expect(m.info.estado).toBe("con_oferta");
    expect(m.info.alcance).toEqual({ llantas: 2, marcas: ["Winrun", "Kenda"] });
  });

  // 4-dic-2026 — Manuel: «cada PDF tiene que mostrar un ejemplo de cómo se
  // vería esta promo en acción». Apagada o vencida se dibuja igual, y la nota
  // dice que hoy ningún cliente la recibe.
  it("apagada: la MISMA llanta, dibujada CON la promoción, y la nota dice que está apagada", () => {
    const bf = { ...BLACK_FRIDAY(), activa: false };
    const c = catalogo([...R16, ...R18], [bf]);
    const m = V.prepararMuestra(entrada(c, { foco: { clase: "promocion", id: bf.id } }));
    expect(m.producto.code).toBe("A0545");
    expect(m.producto.promocionDePrecio?.nombre).toBe("Black Friday");
    expect(m.producto.minimumPriceWithTax).toBe(75);
    expect(m.info.estado).toBe("apagada");
    expect(m.info.enAccion).toBe(true);
    expect(m.info.titulo).toBe("«Black Friday» está apagada");
    expect(m.info.nota).toContain("ningún cliente la recibe");
    // El catálogo de verdad no se tocó: el bot sigue cotizando sin ella.
    expect(c.items.find((i) => i.code === "A0545")?.minimumPriceWithTax).toBe(98.9);
  });

  it("vencida: se dibuja en acción, y dice cuándo terminó", () => {
    const bf = { ...BLACK_FRIDAY(), hasta: "2026-11-30" };
    const c = catalogo([...R16, ...R18], [bf]);
    const m = V.prepararMuestra(entrada(c, { foco: { clase: "promocion", id: bf.id } }));
    expect(m.producto.minimumPriceWithTax).toBe(75);
    expect(m.info.estado).toBe("vencida");
    expect(m.info.enAccion).toBe(true);
    expect(m.info.nota).toContain("30 nov");
  });

  it("la cuenta con 1, 2, 3 y 4 llantas va con la imagen: cuánto paga y cuánto pagaría sin la promo", () => {
    const bf = BLACK_FRIDAY();
    const c = catalogo([...R16, ...R18], [bf]);
    const m = V.prepararMuestra(entrada(c, { foco: { clase: "promocion", id: bf.id } }));
    expect(m.info.cuentas).toEqual([
      { cantidad: 1, total: 75, antes: 98.9 },
      { cantidad: 2, total: 150, antes: 197.8 },
      { cantidad: 3, total: 225, antes: 296.7 },
      { cantidad: 4, total: 300, antes: 395.6 },
    ]);
  });

  it("programada: todavía no corre", () => {
    const bf = { ...BLACK_FRIDAY(), desde: "2026-12-10", hasta: "2026-12-20" };
    const c = catalogo([...R16, ...R18], [bf]);
    const m = V.prepararMuestra(entrada(c, { foco: { clase: "promocion", id: bf.id } }));
    expect(m.info.estado).toBe("programada");
    expect(m.info.titulo).toContain("10 dic");
  });

  it("sin llantas que entren: no se rompe, dibuja una cualquiera y lo explica", () => {
    const fantasma = promo("precio_nuevo", [{ codigo: "YA-NO-ESTA", medida: "225/60R18", precio: 50 }], { nombre: "Liquidación" });
    const c = catalogo([...R16, ...R18], [fantasma]);
    const m = V.prepararMuestra(entrada(c, { foco: { clase: "promocion", id: fantasma.id } }));
    expect(m.info.estado).toBe("sin_llantas");
    expect(m.info.titulo).toBe("«Liquidación» no tiene llantas hoy");
    expect(m.producto.code).toBe("T16");
  });

  it("una promoción que ya no existe no rompe nada: la vista de siempre", () => {
    const c = catalogo([...R16, ...R18], []);
    expect(V.prepararMuestra(entrada(c, { foco: { clase: "promocion", id: 999 } })).producto.code).toBe("T16");
  });

  it("por cantidad: se elige sola la cantidad en la que rebaja, y con otra lo avisa", () => {
    const seisPorCinco = promo("nxm", [{ codigo: "K16", medida: "205/55R16" }], { nombre: "Flota", parametros: { lleva: 6, paga: 5 } });
    const c = catalogo([...R16, ...R18], [seisPorCinco]);
    const sola = V.prepararMuestra(entrada(c, { foco: { clase: "promocion", id: seisPorCinco.id } }));
    expect(sola.cantidad).toBe(6);
    expect(sola.info.estado).toBe("con_oferta");
    expect(sola.producto.minimumPriceWithTax).toBe(66.66);
    const conCuatro = V.prepararMuestra(entrada(c, { foco: { clase: "promocion", id: seisPorCinco.id }, cantidad: 4 }));
    expect(conCuatro.info.estado).toBe("no_rebaja");
    expect(conCuatro.producto.minimumPriceWithTax).toBe(80);
  });
});

describe("armar una promoción y verla antes de guardar", () => {
  const sinPromos = () => catalogo([...R16, ...R18], []);
  const borrador = (b: import("../src/services/vistaPreviaDeOferta.js").BorradorDePromocion, extra: Partial<Entrada> = {}) => {
    const c = sinPromos();
    return { c, m: V.prepararMuestra(entrada(c, { foco: { clase: "borrador", borrador: b }, ...extra })) };
  };

  it("lleva 4, paga 3: la llanta sale con el precio del 4x3 y el nombre que se escribió", () => {
    const { m } = borrador({ tipo: "nxm", nombre: "Semana Kenda", parametros: { lleva: 4, paga: 3 }, hasta: "2026-12-20" });
    expect(m.cantidad).toBe(4);
    expect(m.producto.minimumPriceWithTax).toBe(46.57);
    expect(m.producto.customerPriceWithTax).toBe(62.1);
    expect(m.producto.promocionDePrecio?.nombre).toBe("Semana Kenda");
    expect(m.producto.promocionDePrecio?.detalle).toContain("4x3");
    expect(m.info.estado).toBe("con_oferta");
  });

  it("porcentaje y dólares NO son lo mismo: 20 % de $62.10 contra $20 menos", () => {
    const pct = borrador({ tipo: "porcentaje", ejemplo: { porcentaje: 20 } }).m;
    const usd = borrador({ tipo: "monto", ejemplo: { monto: 20 } }).m;
    expect(pct.producto.minimumPriceWithTax).toBe(49.68);
    expect(usd.producto.minimumPriceWithTax).toBe(42.1);
    expect(pct.info.nota).toContain("20 % menos");
    expect(usd.info.nota).toContain("$20.00 menos");
  });

  it("sin valor de ejemplo usa uno razonable y lo devuelve para mostrarlo", () => {
    expect(borrador({ tipo: "porcentaje" }).m.info.ejemplo).toEqual({ porcentaje: 15 });
    expect(borrador({ tipo: "monto" }).m.info.ejemplo).toEqual({ monto: 10 });
    expect(borrador({ tipo: "precio_nuevo" }).m.info.ejemplo).toEqual({ precio: 52 });
  });

  it("regalo: no cambia el precio, sale con los beneficios y dice quién se lo lleva", () => {
    const { m } = borrador({ tipo: "regalo", nombre: "Navidad", parametros: { regalo: "Alineación gratis" }, hasta: "2026-12-24" });
    expect(m.producto.minimumPriceWithTax).toBe(62.1);
    expect(P.textosDeRegalos(m.producto)).toEqual(["Alineación gratis (Navidad hasta el jueves 24-dic)"]);
    expect(m.info.estado).toBe("con_oferta");
    expect(m.info.nota).toContain("Se lo lleva quien cotice");
    // El regalo sale al final de la pieza: el panel baja la imagen hasta ahí. Un descuento se mira arriba.
    expect(m.info.dondeMirar).toBe("beneficios");
    expect(borrador({ tipo: "porcentaje", ejemplo: { porcentaje: 20 } }).m.info.dondeMirar).toBeUndefined();
  });

  // 4-dic-2026 — captura de Manuel: eligió «4x3» y la imagen no decía nada de
  // 4x3 («Falta un dato para dibujarla»). Ahora el tipo se dibuja desde que se elige.
  it("recién elegido el tipo (sin datos todavía): se dibuja con un ejemplo y dice qué falta", () => {
    const nxm = borrador({ tipo: "nxm", parametros: {} }).m;
    expect(nxm.info.estado).toBe("incompleta");
    expect(nxm.info.enAccion).toBe(true);
    expect(nxm.info.titulo).toContain("4x3");
    expect(nxm.info.nota).toContain("cuántas lleva y cuántas paga");
    expect(nxm.cantidad).toBe(4);
    expect(nxm.producto.minimumPriceWithTax).toBe(46.57);
    expect(nxm.producto.promocionDePrecio?.detalle).toContain("4x3");
    expect(nxm.info.cuentas?.[3]).toEqual({ cantidad: 4, total: 186.28, antes: 248.4 });
    expect(nxm.info.cuentas?.[2]).toEqual({ cantidad: 3, total: 186.3, antes: 186.3 });

    const segunda = borrador({ tipo: "enesima", parametros: {} }).m;
    expect(segunda.info.titulo).toContain("2.ª llanta a mitad de precio");
    expect(segunda.producto.promocionDePrecio).toBeDefined();

    const regalo = borrador({ tipo: "regalo", parametros: { regalo: "  " } }).m;
    expect(regalo.info.estado).toBe("incompleta");
    expect(regalo.producto.regalosDePromocion?.[0]?.texto).toBe("Alineación gratis");
    expect(regalo.info.dondeMirar).toBe("beneficios");

    const escalon = borrador({ tipo: "escalonado", parametros: { escalones: [] } }).m;
    expect(escalon.info.estado).toBe("incompleta");
    expect(escalon.producto.minimumPriceWithTax).toBe(55.89);
    // Un tipo que no existe: la vista de siempre.
    expect(borrador({ tipo: "inventado" as never }).m.info.estado).toBe("normal");
  });

  it("fecha de fin ya pasada: se avisa y no se dibuja como si corriera", () => {
    const { m } = borrador({ tipo: "porcentaje", hasta: "2026-11-01" });
    expect(m.info.estado).toBe("vencida");
    expect(m.producto.minimumPriceWithTax).toBe(62.1);
  });

  it("empieza la otra semana: se dibuja como va a salir, y la nota dice desde cuándo", () => {
    const { m } = borrador({ tipo: "porcentaje", desde: "2026-12-10", hasta: "2026-12-20" });
    expect(m.info.estado).toBe("con_oferta");
    expect(m.producto.minimumPriceWithTax).toBe(52.79);
    expect(m.info.nota).toContain("Empieza el 10 dic");
  });

  it("un precio de promoción que no baja el de hoy: dice por qué no entra", () => {
    const { m } = borrador({ tipo: "precio_nuevo", ejemplo: { precio: 70 } });
    expect(m.info.estado).toBe("no_entra");
    expect(m.info.nota).toContain("no es menor que el precio de hoy");
    expect(m.producto.minimumPriceWithTax).toBe(62.1);
  });

  it("con el Excel ya subido usa SUS llantas y SUS valores, no el ejemplo", () => {
    const c = sinPromos();
    const m = V.prepararMuestra(entrada(c, {
      foco: {
        clase: "borrador",
        borrador: { tipo: "porcentaje", nombre: "Semana 18", ejemplo: { porcentaje: 50 } },
        filas: [{ codigo: "A0251", medida: "225/60R18", porcentaje: 10 }, { codigo: "F18", medida: "225/60R18", porcentaje: 10 }],
      },
    }));
    expect(m.producto.code).toBe("A0251");
    expect(m.producto.minimumPriceWithTax).toBe(133.51);
    expect(m.info.ejemplo).toBeUndefined();
    expect(m.info.alcance).toEqual({ llantas: 2, marcas: ["Kenda", "Falken"] });
    // La fila que el negocio toca en la tabla.
    const otra = V.prepararMuestra(entrada(c, {
      codigo: "F18",
      foco: { clase: "borrador", borrador: { tipo: "porcentaje" }, filas: [{ codigo: "A0251", medida: "225/60R18", porcentaje: 10 }, { codigo: "F18", medida: "225/60R18", porcentaje: 10 }] },
    }));
    expect(otra.producto.code).toBe("F18");
  });

  it("no toca el catálogo de verdad: el bot sigue cotizando lo de siempre", () => {
    const c = sinPromos();
    const antes = JSON.stringify(c.items);
    V.prepararMuestra(entrada(c, { foco: { clase: "borrador", borrador: { tipo: "porcentaje", ejemplo: { porcentaje: 40 } } } }));
    V.prepararMuestra(entrada(c, { foco: { clase: "borrador", borrador: { tipo: "regalo", parametros: { regalo: "Un termo" } } } }));
    expect(JSON.stringify(c.items)).toBe(antes);
  });

  it("las promociones no se suman: si una guardada ya la deja más barata, el borrador no entra", () => {
    const bf = BLACK_FRIDAY();
    const c = catalogo([...R16, ...R18], [bf]);
    const m = V.prepararMuestra(entrada(c, {
      codigo: "A0545",
      foco: { clase: "borrador", borrador: { tipo: "porcentaje", ejemplo: { porcentaje: 5 } } },
    }));
    expect(m.info.estado).toBe("no_entra");
    expect(m.producto.minimumPriceWithTax).toBe(75);
    expect(m.producto.promocionDePrecio?.nombre).toBe("Black Friday");
  });

  it("cambiar el Excel de una guardada: el borrador ocupa su lugar, no compite con la versión vieja", () => {
    const bf = BLACK_FRIDAY();
    const c = catalogo([...R16, ...R18], [bf]);
    // El negocio sube el Excel con la Winrun a $85 en vez de $75.
    const foco = {
      clase: "borrador" as const,
      borrador: { tipo: "precio_nuevo" as const, nombre: "Black Friday" },
      filas: [{ codigo: "A0545", medida: "225/60R18", precio: 85 }],
    };
    // Sin decir a cuál reemplaza, la versión guardada ($75) le gana y no se ve el cambio.
    expect(V.prepararMuestra(entrada(c, { foco })).producto.minimumPriceWithTax).toBe(75);
    const m = V.prepararMuestra(entrada(c, { foco: { ...foco, reemplaza: bf.id } }));
    expect(m.producto.minimumPriceWithTax).toBe(85);
    expect(m.info.estado).toBe("con_oferta");
  });
});

describe("«cómo se dice el descuento»: una llanta en la que el cambio se ve", () => {
  it("elige una con 24–26 % de descuento sobre su lista", () => {
    const c = catalogo([...R16, item("D25", "MAXXIS", "205/55R16", 100, { minimumPriceWithTax: 75 })], []);
    const m = V.prepararMuestra(entrada(c, { foco: { clase: "descuento" } }));
    expect(m.producto.code).toBe("D25");
    expect(m.cantidad).toBe(4);
    expect(m.info.estado).toBe("con_oferta");
  });

  it("si hoy no hay ninguna, lo dice: la opción no cambia nada", () => {
    const c = catalogo([...R16, ...R18], []);
    const m = V.prepararMuestra(entrada(c, { foco: { clase: "descuento" } }));
    expect(m.info.estado).toBe("sin_llantas");
    expect(m.info.titulo).toBe("Hoy esta opción no cambia nada");
  });

  it("una llanta en promoción también cuenta si su rebaja cae en ese rango (Winrun de $98.90 a $75 = 24 %)", () => {
    const c = catalogo([...R16, ...R18], [BLACK_FRIDAY()]);
    const m = V.prepararMuestra(entrada(c, { foco: { clase: "descuento" } }));
    expect(m.producto.code).toBe("A0545");
    expect(m.info.titulo).toBe("Llanta con −24 %");
  });
});

describe("Depot: el descuento de siempre y el Black Friday de temporada", () => {
  const TEMPORADA: PromocionDeTemporada = {
    nombre: "Black Friday", lema: "", desde: "2026-11-01", hasta: "2026-12-07",
    segundaLlanta: { porcentaje: 60, marcas: ["FALKEN", "KENDA"] }, servicios: null, productos: null, gratis: [],
  };
  // Lista $100, hoy $75 (−25 %), como deja los precios el «Descuento de siempre».
  const depot = [
    item("FK", "FALKEN", "205/55R16", 100, { minimumPriceWithTax: 75 }),
    item("KD", "KENDA", "205/55R16", 100, { minimumPriceWithTax: 75 }),
    item("WR", "WINRUN", "205/55R16", 100, { minimumPriceWithTax: 75 }),
  ];
  const deSiempre = promo("porcentaje", [], { nombre: "Descuento de siempre", desde: null, hasta: null, parametros: { todas: true, porcentaje: 25 } });
  const temporada = promo("enesima", [], { nombre: "Black Friday", parametros: { temporada: true, posicion: 2, porcentaje: 60, marcas: ["FALKEN", "KENDA"] } });

  it("el descuento de siempre se mira en una marca que NO está en Black Friday", () => {
    const c = catalogo(depot, [temporada, deSiempre]);
    const m = V.prepararMuestra(entrada(c, { temporada: TEMPORADA, foco: { clase: "promocion", id: deSiempre.id } }));
    expect(m.producto.brand).toBe("WINRUN");
    expect(m.segundaLlanta).toBeNull();
    expect(m.info.estado).toBe("con_oferta");
  });

  it("sin mirar nada, la nota dice que el −25 % es el descuento de siempre (no «sin promoción»)", () => {
    // Black Friday ya terminó (el 30-nov en Depot): la muestra de siempre sale solo con el descuento de siempre.
    const vencida = { ...temporada, hasta: "2026-11-30" };
    const c = catalogo(depot, [vencida, deSiempre]);
    const m = V.prepararMuestra(entrada(c, { deSiempre: c.items }));
    expect(m.info.estado).toBe("con_oferta");
    expect(m.info.titulo).toBe("Con «Descuento de siempre»");
  });

  it("Black Friday se mira en Falken o Kenda, con la 2.ª llanta; con 3 llantas avisa que no se aplica", () => {
    const c = catalogo(depot, [temporada, deSiempre]);
    const m = V.prepararMuestra(entrada(c, { temporada: TEMPORADA, foco: { clase: "promocion", id: temporada.id } }));
    expect(m.producto.brand).toBe("FALKEN");
    expect(m.segundaLlanta?.totalConIva).toBe(280);
    expect(m.info.estado).toBe("con_oferta");
    const tres = V.prepararMuestra(entrada(c, { temporada: TEMPORADA, foco: { clase: "promocion", id: temporada.id }, cantidad: 3 }));
    expect(tres.segundaLlanta).toBeNull();
    expect(tres.info.estado).toBe("no_rebaja");
  });

  // 4-dic-2026 — captura de Manuel en Depot: Black Friday prendida pero vencida
  // el 30-nov, y la imagen seguía mostrando el −25 %.
  it("Black Friday vencida, apagada o cerrada: se dibuja igual con la 2.ª llanta, y dice por qué nadie la recibe", () => {
    const vencida = { ...temporada, hasta: "2026-11-30" };
    const c = catalogo(depot, [vencida, deSiempre]);
    const m = V.prepararMuestra(entrada(c, { temporada: { ...TEMPORADA, hasta: "2026-11-30" }, foco: { clase: "promocion", id: vencida.id } }));
    expect(m.producto.brand).toBe("FALKEN");
    expect(m.segundaLlanta?.totalConIva).toBe(280);
    expect(m.info.estado).toBe("vencida");
    expect(m.info.enAccion).toBe(true);
    expect(m.info.nota).toContain("30 nov");
    expect(m.info.cuentas?.map((x) => x.total)).toEqual([75, 140, 225, 280]);

    const apagada = { ...temporada, activa: false };
    const c2 = catalogo(depot, [apagada, deSiempre]);
    const m2 = V.prepararMuestra(entrada(c2, { temporada: TEMPORADA, foco: { clase: "promocion", id: apagada.id } }));
    expect(m2.info.estado).toBe("apagada");
    expect(m2.segundaLlanta?.porcentaje).toBe(60);

    const tres = V.prepararMuestra(entrada(c2, { temporada: TEMPORADA, foco: { clase: "promocion", id: apagada.id }, cantidad: 3 }));
    expect(tres.segundaLlanta).toBeNull();
    expect(tres.info.enAccion).toBeUndefined();
    expect(tres.info.titulo).toContain("con 3 llantas no se aplica");
  });

  it("el descuento de siempre apagado: la llanta está a precio de lista y se dibuja con el −25 % encima", () => {
    const apagado = { ...deSiempre, activa: false };
    const aLista = depot.map((i) => ({ ...i, minimumPriceWithTax: 100 }));
    const c = catalogo(aLista, [apagado]);
    const m = V.prepararMuestra(entrada(c, { deSiempre: c.items, foco: { clase: "promocion", id: apagado.id } }));
    expect(m.info.estado).toBe("apagada");
    expect(m.info.enAccion).toBe(true);
    expect(m.producto.minimumPriceWithTax).toBe(75);
    expect(m.producto.customerPriceWithTax).toBe(100);
    expect(m.info.cuentas?.[3]).toEqual({ cantidad: 4, total: 300, antes: 400 });
    expect(c.items[0].minimumPriceWithTax).toBe(100);
  });

  it("una promoción nueva se prueba en una marca libre, para que se vea sola", () => {
    const c = catalogo(depot, [temporada, deSiempre]);
    const m = V.prepararMuestra(entrada(c, { temporada: TEMPORADA, foco: { clase: "borrador", borrador: { tipo: "monto", ejemplo: { monto: 5 } } } }));
    expect(m.producto.brand).toBe("WINRUN");
    // 10-dic-2026: no se suman. $5 menos sobre la lista ($95) pierde contra el −25 % ($75).
    expect(m.producto.minimumPriceWithTax).toBe(75);
  });
});

describe("cada promoción se reconoce de un vistazo", () => {
  const vacia = { entran: [] };
  it("porcentaje y dólares llevan su signo y sus números", () => {
    expect(S.insigniaDePromocion(promo("porcentaje", [], { parametros: { todas: true, porcentaje: 25 } }), vacia)).toBe("−25 %");
    expect(S.insigniaDePromocion(promo("porcentaje", [{ codigo: "A", medida: null, porcentaje: 10 }, { codigo: "B", medida: null, porcentaje: 20 }]), vacia)).toBe("−10 a 20 %");
    expect(S.insigniaDePromocion(promo("monto", [{ codigo: "A", medida: null, monto: 20 }]), vacia)).toBe("−$20");
    expect(S.insigniaDePromocion(promo("monto", [{ codigo: "A", medida: null, monto: 5 }, { codigo: "B", medida: null, monto: 12.5 }]), vacia)).toBe("−$5 a $12.50");
  });

  it("las demás: 4x3, la 2.ª, el juego, el escalón, el precio y el regalo", () => {
    expect(S.insigniaDePromocion(promo("nxm", [], { parametros: { lleva: 4, paga: 3 } }), vacia)).toBe("4x3");
    expect(S.insigniaDePromocion(promo("enesima", [], { parametros: { posicion: 2, porcentaje: 60 } }), vacia)).toBe("2.ª −60 %");
    expect(S.insigniaDePromocion(promo("enesima", [], { parametros: { posicion: 4, porcentaje: 100 } }), vacia)).toBe("4.ª gratis");
    expect(S.insigniaDePromocion(promo("juego", [{ codigo: "A", medida: null, juego2: null, juego4: 399 }]), vacia)).toBe("4 por $399");
    expect(S.insigniaDePromocion(promo("escalonado", [], { parametros: { escalones: [{ desde: 2, porcentaje: 5 }, { desde: 4, porcentaje: 10 }] } }), vacia)).toBe("4+ −10 %");
    expect(S.insigniaDePromocion(promo("por_llanta", [{ codigo: "A", medida: null, porLlanta: [null, null, null, 50] }]), vacia)).toBe("4.ª a $50");
    expect(S.insigniaDePromocion(promo("regalo", [], { parametros: { regalo: "Alineación gratis" } }), vacia)).toBe("Regalo");
    expect(S.insigniaDePromocion(BLACK_FRIDAY(), vacia)).toBe("desde $75");
  });

  it("el panel la recibe en cada promoción, y cada tipo trae la suya para elegir", () => {
    const bf = BLACK_FRIDAY();
    const c = catalogo([...R16, ...R18], [bf]);
    expect(S.paraElPanel(bf, c.items, c.bases).insignia).toBe("desde $75");
    const porId = Object.fromEntries(P.TIPOS_PARA_EL_PANEL.map((t) => [t.id, t.insignia]));
    expect(porId.porcentaje).toBe("−15 %");
    expect(porId.monto).toBe("−$10");
    expect(porId.nxm).toBe("4x3");
    expect(new Set(Object.values(porId)).size).toBe(P.TIPOS_PARA_EL_PANEL.length);
  });
});
