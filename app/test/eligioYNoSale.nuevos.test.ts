/**
 * Sprint 2 (auditoría 9-dic-2026): las dos piezas nuevas de «qué eligió el
 * cliente» — la lista tal como se mostró (chat 3246) y la marca pedida que una
 * elección posterior deja sin efecto (Mundillantas 118). Ver eligioYNoSale.test.ts.
 */
import { describe, expect, it } from "vitest";
import { opcionPorPosicion, listaDeLaPieza } from "../src/domain/listaDeOpciones.js";
import { metadataDeLaListaMostrada } from "../src/domain/listaMostrada.js";
import { marcaPedidaQueSigueVigente } from "../src/domain/eleccionDelCliente.js";

describe("(a) la posición del botón es la de la lista que el cliente VIO (chat 3246)", () => {
  // Producción, 5-dic 07:11: la lista escrita salió 1 WINRUN, 2 SUMAXX, 3 KENDA
  // (WINRUN y SUMAXX empatan en $136.85). El botón «2 · SUMAXX ALL TERR…» cotizó la WINRUN.
  const productos = [
    { code: "A0557", brand: "WINRUN", design: "MAXCLAW A/T", minimumPriceWithTax: 136.85 },
    { code: "A0290", brand: "KENDA", design: "KR28", minimumPriceWithTax: 175.95 },
    { code: "A0452", brand: "SUMAXX", design: "ALL TERRAIN LB", minimumPriceWithTax: 136.85 },
  ];
  const escalones = {
    premium: { codigo: "A0290", nombre: "KENDA KR28", precio_con_iva: 175.95 },
    economica: { codigo: "A0452", nombre: "SUMAXX ALL TERRAIN LB", precio_con_iva: 136.85 },
    equilibrada: { codigo: "A0557", nombre: "WINRUN MAXCLAW A/T", precio_con_iva: 136.85 },
  };

  it("lo que preparar_opciones guarda deja «la 2» en la SUMAXX", () => {
    const metadata = { escalones, cantidad: 4, ...metadataDeLaListaMostrada(productos) };
    expect(listaDeLaPieza(metadata)?.lista.map((l) => l.codigo)).toEqual(["A0557", "A0452", "A0290"]);
    expect(opcionPorPosicion(metadata, 2)?.codigo).toBe("A0452");
    expect(opcionPorPosicion(metadata, 1)?.codigo).toBe("A0557");
  });
});

describe("(d) cambiar la cantidad conserva la marca que el cliente eligió después (Mundillantas 118)", () => {
  it("pidió «otra como Kenda», después tocó la Falken y se le cotizó: «solo dos» no vuelve a la Kenda", () => {
    expect(marcaPedidaQueSigueVigente({
      marcaPedida: "KENDA",
      marcaElegidaDespues: "FALKEN",
    })).toBeNull();
  });
  it("sano: sin elección posterior, la marca pedida sigue mandando", () => {
    expect(marcaPedidaQueSigueVigente({ marcaPedida: "KENDA", marcaElegidaDespues: null })).toBe("KENDA");
    expect(marcaPedidaQueSigueVigente({ marcaPedida: "KENDA", marcaElegidaDespues: "KENDA" })).toBe("KENDA");
  });
});

describe("ruta directa de Santo Domingo: dos precios como la lista (auditoría 9-dic, Sprint 1 → Sprint 2)", async () => {
  process.env.OPENAI_API_KEY ||= "test";
  process.env.DATABASE_URL ||= "postgresql://manue@localhost/postgres";
  const { precioConDosPrecios } = await import("../src/services/cotizarLoElegido.js");
  it("4 llantas: efectivo primero y tarjeta después, en totales", () => {
    expect(precioConDosPrecios({ tarjeta: 158.7, efectivo: 143.75, cantidad: 4 }))
      .toBe("4 llantas *$575.00* en efectivo o transferencia · $634.80 con tarjeta");
  });
  it("sin efectivo más bajo va un solo precio (null)", () => {
    expect(precioConDosPrecios({ tarjeta: 158.7, efectivo: 158.7, cantidad: 4 })).toBeNull();
    expect(precioConDosPrecios({ tarjeta: 158.7, efectivo: 0, cantidad: 4 })).toBeNull();
  });
});

describe("el sí con pedido de foto lo atiende el agente (Competimotor 2979)", async () => {
  const { siConPedidoDeFoto, siConPrecioOFoto } = await import("../src/domain/ofertaVigente.js");
  it("«Si y foto de la llanta» → sí, con foto", () => {
    expect(siConPrecioOFoto("Si y foto de la llanta")).toBe(true);
    expect(siConPedidoDeFoto("Si y foto de la llanta")).toBe(true);
    expect(siConPedidoDeFoto("Si\nY me envía la foto de la llanta")).toBe(true);
  });
  it("«Si\\nCuánto salen» es sí sin foto; «Si, pero en aro 17?» no es sí", () => {
    expect(siConPedidoDeFoto("Si\nCuánto salen")).toBe(false);
    expect(siConPrecioOFoto("Si, pero tiene en aro 17?")).toBe(false);
  });
});

describe("ronda 2 del simulador (10-dic)", async () => {
  const { ofertaEnElTexto, ofreceDosLlantas, respondeComoPaga } = await import("../src/domain/ofertaVigente.js");
  const { ultimaMarcaPedida } = await import("../src/domain/consultaConRespaldo.js");
  it("2683: el turno habla de la MAXXIS y pregunta por la XBRI → el hecho no guarda la Maxxis", () => {
    const texto = "Le entiendo 👍 Pagando en *efectivo o transferencia* le queda más bajo:\n• MAXXIS AT980 LB — 4 llantas: *$717.60*\n\nLo más económico que tengo es la *XBRI FORZA HT2*.\n---\n¿Le cotizo la *XBRI FORZA HT2*? 😊";
    const oferta = ofertaEnElTexto(texto, [{ codigo: "A0373", marca: "MAXXIS", diseno: "AT980 LB", medida: "255/70R16" }],
      { tipo: "oferta_de_cotizar", clase: "una", codigo: "A0373", medida: "255/70R16" });
    expect(oferta?.codigo).not.toBe("A0373");
  });
  it("2391: «¿Le cotizo la DURUN RT02 o prefiere la KENDA KR608?» no guarda ninguna", () => {
    const texto = "¿Le cotizo la DURUN RT02 o prefiere la KENDA KR608?";
    expect(ofreceDosLlantas(texto)).toBe(true);
    expect(ofertaEnElTexto(texto, [], { tipo: "oferta_de_cotizar", clase: "una", codigo: "A0301" })?.codigo).toBeUndefined();
    expect(ofreceDosLlantas("¿Le cotizo la *XBRI FORZA HT2*? 😊")).toBe(false);
  });
  it("2934: «Efectivo» es decir cómo paga; «Efectivo cuanto sale la otra?» no", () => {
    expect(respondeComoPaga("Efectivo")).toBe(true);
    expect(respondeComoPaga("en efectivo")).toBe(true);
    expect(respondeComoPaga("Efectivo cuanto sale la otra?")).toBe(false);
  });
  it("118: «Mundillantas Kenda» es el local, no un pedido de Kenda", () => {
    const locales = ["Mundillantas Falken", "Mundillantas Kenda"];
    expect(ultimaMarcaPedida(["Tiene otra como Kenda o otra marca", "la 2", "Mundillantas Kenda"], locales)).toBe("KENDA");
    expect(ultimaMarcaPedida(["Mundillantas Kenda", "voy el jueves"], locales)).toBeNull();
    expect(ultimaMarcaPedida(["quiero kenda"], locales)).toBe("KENDA");
  });
});
