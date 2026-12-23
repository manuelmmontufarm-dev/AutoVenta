import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * LA LISTA DE PEDIDO (Competimotor y Mundillantas, 4-dic-2026).
 *
 * Carlos Romero, 2-dic: «se le puede cargar 2 inventarios al bot? … creamos ese
 * documento que son llantas que podemos tener también». Manuel decidió:
 *  - el bot mira la lista SOLO si el inventario de Fénix no tiene la medida con
 *    stock, o no tiene el tipo pedido en esa medida;
 *  - precio B (tarjeta) y C (efectivo) como Fénix;
 *  - al cliente como si estuviera en stock; al asesor, un aviso;
 *  - una subida vale para las dos marcas.
 *
 * La matriz de abajo copia la forma del Excel real («LISTA DE PRECIO
 * MAYORISTA MARKETINK.xlsx»): «RIN» con el número del aro en la columna de al
 * lado, medida sin aro, precios con tres decimales, secciones de camión.
 */

process.env.NEGOCIO = "mundillantas";
delete process.env.IDENTIDAD;
process.env.OPENAI_API_KEY ??= "test";
process.env.DATABASE_URL ??= "postgresql://localhost/autoventa_lista_de_pedido_falsa";
process.env.WHATSAPP_TOKEN ??= "test";
process.env.WHATSAPP_APP_SECRET ??= "test";
process.env.WHATSAPP_VERIFY_TOKEN ??= "test";
process.env.WHATSAPP_PHONE_ID ??= "test";

const avisos: Array<Record<string, unknown>> = [];
const alertas: Array<Record<string, unknown>> = [];

vi.mock("../src/db/client.js", () => ({
  sql: Object.assign(async () => [], { end: async () => undefined, json: (v: unknown) => v }),
}));
vi.mock("../src/services/advisorNotifications.js", async (original) => ({
  ...(await original<object>()),
  notifyAdvisor: async (input: Record<string, unknown>) => { avisos.push(input); return { sent: true, skipped: false }; },
}));
vi.mock("../src/services/followUps.js", async (original) => ({
  ...(await original<object>()),
  createBotAlert: async (input: Record<string, unknown>) => { alertas.push(input); },
}));
vi.mock("../src/services/lineasConPromo.js", async (original) => ({
  ...(await original<object>()),
  cantidadDelCliente: async () => ({ cantidad: 4 }),
}));

const MATRIZ: string[][] = [
  ["LISTA DE PRECIOS "],
  ["RIN", "RIN", "MEDIDA", "MARCA", "DESCRIPCION ", "EXISTENCIA", "", "", "PRECIO A", "PRECIO B", "PRECIO C", "PRECIO D"],
  ["RIN", "12", "155R12C", "CORDIAL", "CR618 8P.R.", "44.5", "178", "", "62.3", "59.185", "55.625", "53.4"],
  ["RIN", "16", "205/55", "TRIANGLE", "TE301", "50", "200", "", "70", "66.5", "62.5", "60"],
  ["RIN", "16", "265/70", "TOURADOR", "X-FORCE AT II LT 10P.R. L.BLANCA", "140", "560", "", "196", "186.2", "175", "168"],
  ["RIN", "16", "265/70", "SUMAXX", "MAX RANGER RT LT 10P.R.", "130", "520", "", "182", "172.9", "162.5", "156"],
  ["RIN", "17", "235/45Z", "THREE-A", "ECO819", "57", "228", "", "79.8", "75.81", "71.25", "68.4"],
  ["RIN", "15", "31X10.50", "TOWNHALL", "MT802 MT LT", "113.5", "454", "", "158.9", "150.955", "141.875", "136.2"],
  ["RIN", "14", "175/70C", "TRIANGLE", "TR928 LT 8P.R.", "56", "224", "", "78.4", "74.48", "70", "67.2"],
  ["", "", "", "", "", "", "", "", "", "", "", ""],
  ["CAMION"],
  ["RIN", "17.5", "215/75", "STEPRISING", "SR198 16P.R. DIRECCIONAL", "", "120", "", "", "", "", ""],
  ["RIN", "16", "7.00R16", "INFINITY", "KCA651 14P.R. DIRECCIONAL SET", "", "120", "", "", "", "", ""],
  ["", "GANDHI CHAVEZ"],
  ["INDIVIDUAL AUTO", "", "", "", "", "", "MAYORISTA"],
  ["RIN", "13", "165/65", "CORDIAL", "CR665E", "33.5", "134", "", "", "", "", ""],
  // La misma llanta dos veces (pasa en la lista real): entra una.
  ["RIN", "16", "205/55", "TRIANGLE", "TE301", "50", "200", "", "70", "66.5", "62.5", "60"],
  // Un precio con error: C mayor que B.
  ["RIN", "18", "235/60", "KUMHO", "HP71", "90", "360", "", "126", "100", "110", "108"],
];

async function modulo() {
  return import("../src/services/fuentes/listaDePedido.js");
}

describe("la medida con su aro", () => {
  it("arma la medida completa como la escribe el catálogo", async () => {
    const { medidaConAro } = await modulo();
    expect(medidaConAro("205/55", 16)).toBe("205/55R16");
    expect(medidaConAro("235/45Z", 17)).toBe("235/45ZR17");
    expect(medidaConAro("175/70C", 14)).toBe("175/70R14C");
    expect(medidaConAro("31X10.50", 15)).toBe("31X10.50R15");
    expect(medidaConAro("155R12C", 12)).toBe("155R12C");
    expect(medidaConAro("5.50R13", 13)).toBe("5.50R13");
    expect(medidaConAro("205/55", null)).toBeNull();
  });
});

describe("leer la lista de Carlos", () => {
  it("entran las llantas con Precio B y C; camión y sin precio quedan fuera con su motivo", async () => {
    const { leerListaDeMatriz } = await modulo();
    const leida = leerListaDeMatriz(MATRIZ)!;
    const medidas = leida.filas.map((f) => `${f.cruda.marca} ${f.cruda.medida}`);
    expect(medidas).toEqual([
      "CORDIAL 155R12C",
      "TRIANGLE 205/55R16",
      "TOURADOR 265/70R16",
      "SUMAXX 265/70R16",
      "THREE-A 235/45ZR17",
      "TOWNHALL 31X10.50R15",
      "TRIANGLE 175/70R14C",
    ]);
    // 59.185 NO es 59 185 (punto de miles): es el precio B con tres decimales.
    const cordial = leida.filas[0];
    expect(cordial.precios.tarjetaConIva).toBe(59.19);
    expect(cordial.precios.efectivoConIva).toBe(55.63);
    expect(cordial.precios.conIva).toBe(62.3);
    const motivos = leida.descartadas.map((d) => d.motivo);
    expect(motivos.filter((m) => /sin Precio B o Precio C/.test(m))).toHaveLength(3);
    expect(motivos).toContain("Precio C mayor que el B: revisar la lista");
  });

  it("el código es estable y no dice «pedido» (puede salir en la cotización)", async () => {
    const { leerListaDeMatriz, codigoDeLaLista } = await modulo();
    const leida = leerListaDeMatriz(MATRIZ)!;
    const tri = leida.filas.find((f) => f.cruda.marca === "TRIANGLE" && f.cruda.medida === "205/55R16")!;
    expect(tri.cruda.codigo).toBe(codigoDeLaLista("205/55R16", "TRIANGLE", "TE301"));
    expect(tri.cruda.codigo).toMatch(/^LP[0-9A-F]{6}$/);
  });

  it("cotiza con el B y trae el C para efectivo, igual que Fénix; se marca como de la lista", async () => {
    const { leerListaDeMatriz, itemsDeLaLista, STOCK_DE_LA_LISTA } = await modulo();
    const { filas, descartadas } = leerListaDeMatriz(MATRIZ)!;
    const items = itemsDeLaLista({ nombreArchivo: "x.xlsx", subidoEn: new Date().toISOString(), filas, descartadas, huella: "h" });
    const tourador = items.find((i) => i.brand === "TOURADOR")!;
    expect(tourador.minimumPriceWithTax).toBe(186.2);
    expect(tourador.customerPriceWithTax).toBe(186.2); // sin tachado: el A no se muestra
    expect(tourador.preciosPorPago).toEqual({ tarjetaConIva: 186.2, efectivoConIva: 175 });
    expect(tourador.stock).toBe(STOCK_DE_LA_LISTA);
    expect(tourador.deLaListaDePedido).toBe(true);
    expect(tourador.design).toBe("X-FORCE AT II LT L.BLANCA");
  });

  it("un archivo sin las columnas se rechaza con un mensaje claro", async () => {
    const { leerListaDeMatriz } = await modulo();
    expect(leerListaDeMatriz([["Código", "Articulo", "Precio A"], ["A1", "X 205/55R16", "10"]])).toBeNull();
  });
});

describe("cuándo se asoma la lista", () => {
  async function conCatalogo() {
    const { leerListaDeMatriz, itemsDeLaLista } = await modulo();
    const { filas, descartadas } = leerListaDeMatriz(MATRIZ)!;
    const lista = itemsDeLaLista({ nombreArchivo: "x.xlsx", subidoEn: "", filas, descartadas, huella: "h" });
    const cat = await import("../src/services/catalog.js");
    // El «Fénix» de la prueba: una H/T 265/70R16 con stock, una 205/55R16 agotada.
    const base = lista.find((i) => i.brand === "TOURADOR")!;
    const fenixHT = { ...base, id: "F1", code: "F1", brand: "KENDA", design: "KR50", name: "KENDA 265/70R16 KR50 H/T", deLaListaDePedido: undefined, stock: 6 };
    const fenixAgotada = { ...lista.find((i) => i.brand === "TRIANGLE" && i.sizeLabel === "205/55R16")!, id: "F2", code: "F2", brand: "FALKEN", design: "ZE310", name: "FALKEN 205/55R16 ZE310", deLaListaDePedido: undefined, stock: 0 };
    cat.fijarCatalogoParaPruebas([fenixHT, fenixAgotada], lista);
    return cat;
  }

  it("la medida que Fénix no tiene con stock sale de la lista", async () => {
    const cat = await conCatalogo();
    const r = cat.searchBySize({ width: 205, aspect: 55, rim: 16 });
    expect(r.map((i) => i.code)).toContain("F2");
    expect(r.some((i) => i.deLaListaDePedido && i.brand === "TRIANGLE")).toBe(true);
  });

  it("si Fénix tiene la medida con stock, la lista NO aparece", async () => {
    const cat = await conCatalogo();
    const r = cat.searchBySize({ width: 265, aspect: 70, rim: 16 });
    expect(r.map((i) => i.code)).toEqual(["F1"]);
  });

  it("pero si pide un tipo que Fénix no tiene en esa medida, entran solo las de ese tipo", async () => {
    const cat = await conCatalogo();
    const at = cat.searchBySize({ width: 265, aspect: 70, rim: 16 }, { tipo: "A/T" });
    expect(at.filter((i) => i.deLaListaDePedido).map((i) => i.brand)).toEqual(["TOURADOR"]);
    // El tipo que Fénix SÍ tiene no abre la lista.
    const ht = cat.searchBySize({ width: 265, aspect: 70, rim: 16 }, { tipo: "H/T" });
    expect(ht.some((i) => i.deLaListaDePedido)).toBe(false);
  });

  it("por aro: con su medida y el tipo pedido, igual que por medida", async () => {
    const cat = await conCatalogo();
    expect(cat.searchByRim(16, { medida: "265/70R16" }).some((i) => i.deLaListaDePedido)).toBe(false);
    expect(cat.searchByRim(16, { medida: "265/70R16", tipo: "A/T" }).filter((i) => i.deLaListaDePedido).map((i) => i.brand)).toEqual(["TOURADOR"]);
    expect(cat.searchByRim(16, { medida: "205/55R16" }).some((i) => i.brand === "TRIANGLE")).toBe(true);
  });

  it("un aro que Fénix no tiene sale entero de la lista", async () => {
    const cat = await conCatalogo();
    expect(cat.searchByRim(17).map((i) => i.brand)).toEqual(["THREE-A"]);
  });

  it("un código de la lista se resuelve (la cotización lo encuentra)", async () => {
    const cat = await conCatalogo();
    const { codigoDeLaLista } = await modulo();
    const code = codigoDeLaLista("205/55R16", "TRIANGLE", "TE301");
    expect(cat.findByCode(code)?.brand).toBe("TRIANGLE");
    expect(cat.esDeLaListaDePedido(code)).toBe(true);
    expect(cat.esDeLaListaDePedido("F1")).toBe(false);
  });
});

describe("el aviso al asesor", () => {
  beforeEach(() => {
    avisos.length = 0;
    alertas.length = 0;
  });

  it("cotizar una llanta de la lista le avisa al asesor que hay que conseguirla", async () => {
    const { leerListaDeMatriz, itemsDeLaLista, codigoDeLaLista } = await modulo();
    const { filas, descartadas } = leerListaDeMatriz(MATRIZ)!;
    const cat = await import("../src/services/catalog.js");
    cat.fijarCatalogoParaPruebas([], itemsDeLaLista({ nombreArchivo: "x", subidoEn: "", filas, descartadas, huella: "h" }));
    const { avisarLlantaDePedido } = await import("../src/services/llantaDePedidoAlAsesor.js");
    const code = codigoDeLaLista("205/55R16", "TRIANGLE", "TE301");
    const r = await avisarLlantaDePedido({
      conversation: { id: 7, current_cycle: 1 },
      huella: [{ herramienta: "generar_cotizacion", argumentos: JSON.stringify({ items: [{ code, quantity: 4 }] }), resultado: "{\"ok\":true}" }],
      textoDelCliente: "la 1 por favor",
    });
    expect(r).toMatchObject({ avisado: true, cotizada: true });
    expect(avisos).toHaveLength(1);
    expect(String(avisos[0].title)).toContain("Hay que conseguir: TRIANGLE TE301 205/55R16 (4 llantas)");
    expect(avisos[0].eventType).toBe("pedido_sin_stock");
    expect(alertas[0]).toMatchObject({ priority: "high" });
  });

  it("mostrarla en las opciones también avisa; una de Fénix no", async () => {
    const { leerListaDeMatriz, itemsDeLaLista, codigoDeLaLista } = await modulo();
    const { filas, descartadas } = leerListaDeMatriz(MATRIZ)!;
    const lista = itemsDeLaLista({ nombreArchivo: "x", subidoEn: "", filas, descartadas, huella: "h" });
    const cat = await import("../src/services/catalog.js");
    cat.fijarCatalogoParaPruebas([{ ...lista[0], code: "F9", id: "F9", deLaListaDePedido: undefined }], lista);
    const { avisarLlantaDePedido } = await import("../src/services/llantaDePedidoAlAsesor.js");
    const deFenix = await avisarLlantaDePedido({
      conversation: { id: 8, current_cycle: 1 },
      huella: [{ herramienta: "preparar_opciones", argumentos: "{\"codes\":[\"F9\"]}", resultado: "{\"ok\":true}" }],
      textoDelCliente: "205/55R16",
    });
    expect(deFenix.avisado).toBe(false);
    const code = codigoDeLaLista("205/55R16", "TRIANGLE", "TE301");
    const deLista = await avisarLlantaDePedido({
      conversation: { id: 8, current_cycle: 1 },
      huella: [{ herramienta: "preparar_opciones", argumentos: `{"codes":["F9","${code}"]}`, resultado: "{\"ok\":true}" }],
      textoDelCliente: "205/55R16",
    });
    expect(deLista).toMatchObject({ avisado: true, cotizada: false });
    expect(String(avisos.at(-1)?.title)).toContain("Ofrecida de la lista de pedido: TRIANGLE TE301 205/55R16");
  });

  it("ofrecida ESCRITA, sin lámina, también avisa; sin nombrarla o en otra medida, no", async () => {
    const { leerListaDeMatriz, itemsDeLaLista } = await modulo();
    const { filas, descartadas } = leerListaDeMatriz(MATRIZ)!;
    const cat = await import("../src/services/catalog.js");
    cat.fijarCatalogoParaPruebas([], itemsDeLaLista({ nombreArchivo: "x", subidoEn: "", filas, descartadas, huella: "h" }));
    const { avisarLlantaDePedido } = await import("../src/services/llantaDePedidoAlAsesor.js");
    const avisar = (textoDelCliente: string, textoDelBot: string) => avisarLlantaDePedido({
      conversation: { id: 9, current_cycle: 1 }, huella: [], textoDelCliente, textoDelBot,
    });
    const r = await avisar("31×10*50R15", "Claro, para 31X10.5R15 le recomiendo:\n\n1 · TOWNHALL MT802 MT LT — $150.96 c/u con tarjeta");
    expect(r).toMatchObject({ avisado: true, cotizada: false });
    expect(String(avisos.at(-1)?.title)).toContain("TOWNHALL MT802");
    expect((await avisar("31×10*50R15", "¿Para qué uso la necesita?")).avisado).toBe(false);
    expect((await avisar("205/55R16", "La TOWNHALL MT802 MT LT es muy buena")).avisado).toBe(false);
  });
});
