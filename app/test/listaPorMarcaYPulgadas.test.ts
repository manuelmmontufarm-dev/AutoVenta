/**
 * LA LISTA DE PEDIDO SE OFRECE POR MARCA Y EN PULGADAS (22-dic-2026).
 * Doce chats de Competimotor y Mundillantas del 5 al 22-dic pidieron una llanta
 * que Carlos tenía en la lista y el bot los dejó «con un asesor». Textos reales.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import type { CatalogItem } from "../src/domain/catalog.js";

process.env.NEGOCIO = "mundillantas";
delete process.env.IDENTIDAD;
process.env.OPENAI_API_KEY ??= "test";
process.env.DATABASE_URL ??= "postgresql://localhost/autoventa_lista_por_marca_falsa";
process.env.WHATSAPP_TOKEN ??= "test";
process.env.WHATSAPP_APP_SECRET ??= "test";
process.env.WHATSAPP_VERIFY_TOKEN ??= "test";
process.env.WHATSAPP_PHONE_ID ??= "test";

vi.mock("../src/db/client.js", () => ({
  sql: Object.assign(async () => [], { end: async () => undefined, json: (v: unknown) => v }),
}));

// El catálogo lo fija cada prueba: no hay de dónde sincronizar.
vi.mock("../src/services/catalog.js", async (original) => ({
  ...(await original<typeof import("../src/services/catalog.js")>()), ensureCatalogReady: async () => ({}),
}));

const { clienteNombro } = await import("../src/domain/consultaConRespaldo.js");
const { esDeLaMarcaPedida, esLaMismaMarca, nombraLaMarca } = await import("../src/domain/marcaPedida.js");
const { prometeUnAsesor } = await import("../src/domain/casosSinAsesor.js");
const { lineaDeMarcaPedida, sinMarcaEnEspera, sinNoHay } = await import("../src/domain/sinNoHay.js");
const {
  extractConventionalSizes, extractFlotationSizes, extractTireSizes, formatConventionalSize, formatFlotationSize, parseTireSize,
} = await import("../src/domain/tireSize.js");
const { tipoDeProducto } = await import("../src/domain/tireTypes.js");
const cat = await import("../src/services/catalog.js");
const { buildTools } = await import("../src/agent/tools.js");

const llanta = (code: string, brand: string, sizeLabel: string, extra: Partial<CatalogItem> = {}): CatalogItem => ({
  id: code, code, brand, design: "X1", name: `${brand} X1 ${sizeLabel}`, sizeLabel, size: parseTireSize(sizeLabel),
  stock: 8, minimumPriceWithTax: 100, customerPriceWithTax: 120, ...extra,
}) as unknown as CatalogItem;
const deLista = (code: string, brand: string, sizeLabel: string, extra: Partial<CatalogItem> = {}) =>
  llanta(code, brand, sizeLabel, { stock: 12, deLaListaDePedido: true, ...extra } as Partial<CatalogItem>);
const marcas = (r: CatalogItem[]) => r.map((i) => i.brand);

afterEach(() => cat.fijarCatalogoParaPruebas([], []));

describe("las medidas en pulgadas y de carga, como las escribió la gente", () => {
  it.each([
    ["33x12,5 RIN 18 NECESITO URG", "33X12.5R18"],
    ["33×12*50R18.", "33X12.5R18"],
    ["Hola necesito R15 *35*12.50", "35X12.5R15"],
    ["Buenas tardes llantas 31/10/50/15 en que precio", "31X10.5R15"],
    ["31x10.50/15", "31X10.5R15"],
  ])("«%s» es %s", (texto, medida) => {
    expect(extractFlotationSizes(texto).map(formatFlotationSize)).toEqual([medida]);
  });

  it.each([["5.50/13 para carga", "5.50R13"], ["Tiene la llanta 5,50r13", "5.50R13"]])("«%s» es %s", (texto, medida) => {
    expect(extractConventionalSizes(texto).map(formatConventionalSize)).toEqual([medida]);
  });

  it("una métrica, un precio o una fecha no se vuelven pulgadas", () => {
    for (const t of ["195/50/15", "205/55R16", "el 21/10/50", "12/11/2026", "me cobran $12.50/15 dias", "10/12/50 cuotas"]) {
      expect(extractFlotationSizes(t), t).toEqual([]);
      expect(extractConventionalSizes(t), t).toEqual([]);
    }
    expect(extractTireSizes("195/50/15")).toHaveLength(1);
  });
});

describe("la lista aparece en la medida exacta en pulgadas", () => {
  it("con stock de OTRO aro en Fénix, la R18 de la lista sale (353, 4657)", () => {
    cat.fijarCatalogoParaPruebas([llanta("F1", "MAXXIS", "33X12.5R15")], [deLista("LP1", "MAZZINI", "33X12.5R18")]);
    expect(marcas(cat.searchByLabel("33X12.5R18"))).toEqual(["MAZZINI"]);
  });
  it("5.50R13 de carga (5308, 1245), también por aro", () => {
    cat.fijarCatalogoParaPruebas([llanta("F1", "MAXXIS", "175/70R13")], [deLista("LP1", "WEST LAKE", "5.50R13")]);
    expect(marcas(cat.searchByLabel("5.50R13"))).toEqual(["WEST LAKE"]);
    expect(marcas(cat.searchByRim(13, { medida: "5.50R13" }))).toContain("WEST LAKE");
  });
  it("la 5.50R13 es de carga (COMERCIAL); una en pulgadas o de auto, no", () => {
    expect(tipoDeProducto("LP1", "KC55 LT TRACCION", "KUMHO 5.50R13 KC55 LT TRACCION")).toBe("COMERCIAL");
    expect(tipoDeProducto("LP2", "GIANTX", "MAZZINI 33X12.50R18 GIANTX")).toBeNull();
    expect(tipoDeProducto("LP3", "TR928", "TRIANGLE 175/70R13 TR928")).toBeNull();
  });
  it("si Fénix la tiene, la lista no aparece", () => {
    cat.fijarCatalogoParaPruebas([llanta("F1", "MAXXIS", "33X12.5R18")], [deLista("LP1", "MAZZINI", "33X12.5R18")]);
    expect(marcas(cat.searchByLabel("33X12.5R18"))).toEqual(["MAXXIS"]);
  });
});

describe("la marca que nombró abre la lista", () => {
  const r13 = parseTireSize("175/70R13")!;
  const montar = () => cat.fijarCatalogoParaPruebas(
    [llanta("F1", "KENDA", "175/70R13")],
    [deLista("LP1", "TRIANGLE", "175/70R13"), deLista("LP2", "RADAR", "175/70R13")]);

  it("«De pronto dispone en marca triangle ?» (3449): entra la Triangle y solo ella", () => {
    montar();
    expect(marcas(cat.searchBySize(r13, { dicho: ["175/70R13", "De pronto dispone en marca triangle ?"] }))).toEqual(["KENDA", "TRIANGLE"]);
  });
  it("sin marca, la regla del 4-dic sigue igual", () => {
    montar();
    expect(marcas(cat.searchBySize(r13, { dicho: ["175/70R13"] }))).toEqual(["KENDA"]);
    expect(marcas(cat.searchBySize(r13))).toEqual(["KENDA"]);
  });
  it("si Fénix tiene esa marca con stock, no entra la de la lista", () => {
    cat.fijarCatalogoParaPruebas([llanta("F1", "TRIANGLE", "175/70R13")], [deLista("LP1", "TRIANGLE", "175/70R13")]);
    expect(cat.searchBySize(r13, { dicho: ["triangle"] }).map((i) => i.code)).toEqual(["F1"]);
  });
  it("«En marca kapsen tiene» (2356) es la HABILEAD-KAPSEN", () => {
    cat.fijarCatalogoParaPruebas([llanta("F1", "MAXXIS", "31X10.5R15")], [deLista("LP1", "HABILEAD-KAPSEN", "31X10.5R15"), deLista("LP2", "RADAR", "31X10.5R15")]);
    expect(marcas(cat.searchByLabel("31X10.5R15", { dicho: ["En marca kapsen tiene"] }))).toEqual(["MAXXIS", "HABILEAD-KAPSEN"]);
  });
  it("la búsqueda que se hace antes de contestar trae solo las de esa marca, salvo que la rechace", () => {
    montar();
    expect(marcas(cat.deLaMarcaEnSuMedida("TRIANGLE", "175/70R13", "De pronto dispone en marca triangle ?"))).toEqual(["TRIANGLE"]);
    expect(cat.deLaMarcaEnSuMedida("YOKOHAMA", "175/70R13", "tiene yokohama?")).toEqual([]);
    expect(cat.deLaMarcaEnSuMedida("TRIANGLE", "175/70R13", "no quiero triangle")).toEqual([]);
  });
  it("una marca que no está en ningún lado no inventa nada (5196, Yokohama)", () => {
    montar();
    expect(marcas(cat.searchBySize(r13, { dicho: ["tiene yokohama?"] }))).toEqual(["KENDA"]);
  });
});

describe("la misma marca escrita de otra forma", () => {
  it("reconoce alias y no confunde «general» en una frase", () => {
    expect(nombraLaMarca("General Tire Grabber HTS60 con la medida 225/70 R16.", "GENERAL")).toBe(true);
    expect(nombraLaMarca("225 70 r 16 General Khumo Maxis Precio", "KUMHO")).toBe(true);
    expect(nombraLaMarca("cuánto cuestan en general?", "GENERAL")).toBe(false);
    expect(nombraLaMarca("información general por favor", "GENERAL")).toBe(false);
    expect(esLaMismaMarca("LING LONG", "linglong")).toBe(true);
    expect(esLaMismaMarca("KENDA", "FALKEN")).toBe(false);
    expect(esDeLaMarcaPedida("GENERAL", "GENERAL TIRE")).toBe(true);
    expect(clienteNombro([null, "hola"], "KENDA")).toBe(false);
  });
});

describe("el punto de «5.50R13» no termina la oración (simulador, 23-dic-2026)", () => {
  const AVISO = "⚠️ Ojo: en *5.50R13* no me queda disponibilidad exacta. KR608 en 255/60R18 es de otra medida.";
  it("se cambia la oración entera, no la mitad", () => {
    expect(sinNoHay(AVISO, { hayOpciones: true }))
      .toBe("Claro, con gusto. Le recomiendo estas opciones: KR608 en 255/60R18 es de otra medida.");
  });
  it("tampoco parte un precio ni una medida en pulgadas", () => {
    expect(sinNoHay("Le queda en $53.87 con IVA. En *33X12.5R18* no tengo stock. ¿Le busco otra?", { hayOpciones: true }))
      .toBe("Le queda en $53.87 con IVA. Claro, con gusto. Le recomiendo estas opciones: ¿Le busco otra?");
  });
  it("buscar_catalogo con «5.50/13 para carga» trae la de esa medida, no una R18", async () => {
    cat.fijarCatalogoParaPruebas(
      [llanta("KR608-18", "KENDA", "255/60R18", { name: "KENDA KR608 255/60R18 CARGA" })],
      [deLista("KC55", "KUMHO", "5.50R13", { name: "KUMHO KC55 5.50R13 CARGA" })],
    );
    const buscar = async (texto: string, consulta: string) => {
      const ctx = { conversation: { id: 1, phone: "593999", stage: "nuevo", current_cycle: 1 }, customerPhone: "593999", currentUserText: texto };
      const tool = buildTools(ctx as never).find((t) => t.function.name === "buscar_catalogo")!;
      return JSON.stringify(await tool.execute({ consulta }));
    };
    expect(await buscar("5.50/13 para carga", "carga")).toContain("KC55");
    expect(await buscar("5.50/13 para carga", "5.50/13 para carga")).toContain("KC55");
    // La consulta por OTRA medida se respeta.
    expect(await buscar("ya no la 5.50/13, la 255/60R18", "255/60R18")).toContain("KR608");
  });
});

describe("la venta no se queda esperando al asesor", () => {
  const vieja = "La *YOKOHAMA* en esa medida se la revisa un asesor; mientras tanto, estas son las que tengo 👇\n---\nMAXXIS X1 $100. ¿Con cuál se queda?";
  it("cambia la espera por lo que sí hay y conserva el cierre", () => {
    const r = sinMarcaEnEspera(vieja, "YOKOHAMA", "265/70R17");
    expect(r).toContain("Para su *265/70R17* le recomiendo estas");
    expect(r).toContain("¿Con cuál se queda?");
    expect(r).not.toMatch(/mientras tanto|se la revisa/);
  });
  it("también si el modelo lo dice al revés y en dos oraciones", () => {
    const r = sinMarcaEnEspera("La Yokohama, un asesor ya se la está revisando. Mientras tanto, le muestro estas:\nMAXXIS X1 $100", "YOKOHAMA", "265/70R17");
    expect(r).toContain("Si prefiere solo la *YOKOHAMA*");
    expect(r).toContain("Le muestro estas:\nMAXXIS X1 $100");
    expect(r).not.toMatch(/mientras tanto|revisando/i);
    expect(sinMarcaEnEspera(r, "YOKOHAMA", "265/70R17")).toBe(r);
  });
  it("la promesa del asesor sobre otra cosa no se toca", () => {
    const envio = "MAXXIS X1 $100. El costo del envío se lo confirma un asesor.";
    expect(sinMarcaEnEspera(envio, "YOKOHAMA", "265/70R17")).toBe(envio);
    const conMientras = "El envío a Loja se lo confirma un asesor; mientras tanto, estas son las que tengo.";
    expect(sinMarcaEnEspera(conMientras, "YOKOHAMA", "265/70R17")).toBe(conMientras);
  });
  it("la línea nueva no cuenta como cliente esperando a un asesor", () => {
    expect(prometeUnAsesor(lineaDeMarcaPedida("YOKOHAMA", "265/70R17"))).toBe(false);
  });
});
