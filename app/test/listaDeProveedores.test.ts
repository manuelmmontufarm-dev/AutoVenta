import { beforeEach, describe, expect, it, vi } from "vitest";
import ExcelJS from "exceljs";

/**
 * LA LISTA DE PROVEEDORES (Competimotor y Mundillantas, 7-dic-2026).
 *
 * Carlos, 7-dic: «son 3 en total: el del sistema, el de otra bodega, y este que
 * va a ser de KENDA, FALKEN y WINRUN … bajo pedido, de un día a otro … llantas
 * en otra ciudad». ¿Cómo las ofrece el bot? «como normal».
 *
 * La hoja de abajo copia la forma del Excel real («LISTA KENDA 07 DICIEMBRE
 * 2026.xlsx»): título arriba, SIN columna MARCA, la medida ya con el aro, la
 * descripción repite medida e índice de carga, y notas al pie en celdas largas.
 */

process.env.NEGOCIO = "mundillantas";
delete process.env.IDENTIDAD;
process.env.OPENAI_API_KEY ??= "test";
process.env.DATABASE_URL ??= "postgresql://localhost/autoventa_lista_proveedores_falsa";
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

const KENDA: Array<Array<string | number | null>> = [
  [],
  [],
  ["LISTA DE PRECIOS KENDA — DISTRIBUIDORES"],
  ["Precios en USD · Vigente desde: 01/12/2026 · Sujeto a disponibilidad de inventario"],
  [],
  ["Código", "Descripción", "Medida", "PRECIO NUEVO\nSin IVA", "PRECIO NUEVO\nCon IVA 15%", "PRECIO A", "PRECIO B", "PRECIO C", "PRECIO D"],
  ["306C3002", "155R13C 91/89N KR33 8PR TL", "155R13C", 45.85, 52.73, 92.184455, 83.80405, 76.1855, 71.1855],
  ["K072B353", "165/65R13 77H - KR203 TL", "165/65R13", 33.79, 38.86, 69.52781, 63.2071, 57.461, 52.461],
  ["K999X001", "265/70R16 112T KR628 A/T", "265/70R16", 90, 103.5, 180, 165, 150, 140],
  [],
  ["CONDICIONES COMERCIALES"],
  ["• Flete: despachos de 12 o más llantas van con FLETE INCLUIDO; despachos de menos de 12 llantas van con FLETE AL COBRO."],
];

async function xlsx(hojas: Array<{ nombre: string; filas: Array<Array<string | number | null>> }>): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  for (const h of hojas) {
    const ws = wb.addWorksheet(h.nombre);
    for (const fila of h.filas) ws.addRow(fila);
  }
  return Buffer.from(await wb.xlsx.writeBuffer());
}

async function modulo() {
  return import("../src/services/fuentes/listaDePedido.js");
}

describe("de qué marca es la lista", () => {
  it("del título, de la hoja o del nombre del archivo", async () => {
    const { marcaDelTexto, marcaDeLaHoja } = await modulo();
    expect(marcaDelTexto("LISTA DE PRECIOS KENDA — DISTRIBUIDORES")).toBe("KENDA");
    expect(marcaDelTexto("LISTA KENDA 07 DICIEMBRE 2026.xlsx")).toBe("KENDA");
    expect(marcaDelTexto("Lista Falken diciembre.xlsx")).toBe("FALKEN");
    expect(marcaDelTexto("Hoja1")).toBeNull();
    const sinTitulo = KENDA.slice(5);
    expect(marcaDeLaHoja("WINRUN", sinTitulo, "lista.xlsx")).toBe("WINRUN");
    expect(marcaDeLaHoja("Hoja1", KENDA as string[][], "lista.xlsx")).toBe("KENDA");
    expect(marcaDeLaHoja("Sheet1", sinTitulo as string[][], "LISTA FALKEN 07 DIC.xlsx")).toBe("FALKEN");
  });
});

describe("leer la lista del proveedor", () => {
  it("lee la hoja de Kenda sin columna MARCA; las notas al pie no cuentan como filas malas", async () => {
    const { leerListaDeProveedores } = await modulo();
    const lista = await leerListaDeProveedores("LISTA KENDA 07 DICIEMBRE 2026.xlsx", await xlsx([{ nombre: "KENDA", filas: KENDA }]));
    expect(Object.keys(lista.marcas)).toEqual(["KENDA"]);
    const kenda = lista.marcas.KENDA;
    expect(kenda.filas.map((f) => f.cruda.medida)).toEqual(["155R13C", "165/65R13", "265/70R16"]);
    expect(kenda.descartadas).toEqual([]);
    // La pieza dice el diseño, no la medida ni el índice de carga repetidos.
    expect(kenda.filas.map((f) => f.cruda.diseno)).toEqual(["KR33 TL", "KR203 TL", "KR628 A/T"]);
    expect(kenda.filas[0].precios).toMatchObject({ tarjetaConIva: 83.8, efectivoConIva: 76.19, conIva: 92.18 });
  });

  it("un Excel con una hoja por marca carga las tres de una vez", async () => {
    const { leerListaDeProveedores } = await modulo();
    const falken = KENDA.map((f) => f.map((c) => (typeof c === "string" ? c.replace(/KENDA/g, "FALKEN").replace(/KR/g, "ZE") : c)));
    const lista = await leerListaDeProveedores("proveedores.xlsx", await xlsx([
      { nombre: "KENDA", filas: KENDA },
      { nombre: "FALKEN", filas: falken },
      { nombre: "WINRUN", filas: KENDA.slice(5) },
    ]));
    expect(Object.keys(lista.marcas).sort()).toEqual(["FALKEN", "KENDA", "WINRUN"]);
    expect(lista.marcas.WINRUN.filas[0].cruda.nombre).toMatch(/^WINRUN /);
  });

  it("sin forma de saber la marca se rechaza diciendo qué hacer", async () => {
    const { leerListaDeProveedores, ListaRechazada } = await modulo();
    const sinNada = KENDA.slice(5);
    await expect(leerListaDeProveedores("lista.xlsx", await xlsx([{ nombre: "Hoja1", filas: sinNada }]))).rejects.toThrow(ListaRechazada);
    await expect(leerListaDeProveedores("lista.xlsx", await xlsx([{ nombre: "Hoja1", filas: sinNada }]))).rejects.toThrow(/nombre de la hoja/);
  });

  it("las llantas salen como de un día a otro, con B tarjeta y C efectivo", async () => {
    const { leerListaDeProveedores, itemsDeProveedores } = await modulo();
    const lista = await leerListaDeProveedores("LISTA KENDA.xlsx", await xlsx([{ nombre: "KENDA", filas: KENDA }]));
    const items = itemsDeProveedores(lista);
    expect(items).toHaveLength(3);
    expect(items.every((i) => i.deLaListaDePedido && i.listaDePedido === "de_un_dia_a_otro")).toBe(true);
    const at = items.find((i) => i.design === "KR628 A/T")!;
    expect(at.brand).toBe("KENDA");
    expect(at.preciosPorPago).toEqual({ tarjetaConIva: 165, efectivoConIva: 150 });
  });
});

describe("el bot las ofrece como las otras; el aviso dice que hay que pedirla", () => {
  beforeEach(() => {
    avisos.length = 0;
    alertas.length = 0;
  });

  it("si Fénix no tiene la medida con stock, la de proveedor se asoma igual que la mayorista", async () => {
    const { leerListaDeProveedores, itemsDeProveedores } = await modulo();
    const items = itemsDeProveedores(await leerListaDeProveedores("LISTA KENDA.xlsx", await xlsx([{ nombre: "KENDA", filas: KENDA }])));
    const cat = await import("../src/services/catalog.js");
    const { parseTireSize } = await import("../src/domain/tireSize.js");
    const enFenix = { ...items[1], code: "F1", id: "F1", brand: "MAXXIS", deLaListaDePedido: undefined, listaDePedido: undefined };
    cat.fijarCatalogoParaPruebas([{ ...enFenix, stock: 0 }], items);
    expect(cat.searchBySize(parseTireSize("165/65R13")!).map((i) => i.brand)).toEqual(["MAXXIS", "KENDA"]);
    cat.fijarCatalogoParaPruebas([{ ...enFenix, stock: 8 }], items);
    expect(cat.searchBySize(parseTireSize("165/65R13")!).map((i) => i.brand)).toEqual(["MAXXIS"]);
  });

  it("cotizar una Kenda de proveedor le avisa al asesor que la pida hoy (llega de un día a otro)", async () => {
    const { leerListaDeProveedores, itemsDeProveedores } = await modulo();
    const items = itemsDeProveedores(await leerListaDeProveedores("LISTA KENDA.xlsx", await xlsx([{ nombre: "KENDA", filas: KENDA }])));
    const cat = await import("../src/services/catalog.js");
    cat.fijarCatalogoParaPruebas([], items);
    const { avisarLlantaDePedido } = await import("../src/services/llantaDePedidoAlAsesor.js");
    const code = items.find((i) => i.sizeLabel === "165/65R13")!.code;
    const r = await avisarLlantaDePedido({
      conversation: { id: 9, current_cycle: 1 },
      huella: [{ herramienta: "generar_cotizacion", argumentos: JSON.stringify({ items: [{ code, quantity: 4 }] }), resultado: "{\"ok\":true}" }],
      textoDelCliente: "la kenda",
    });
    expect(r).toMatchObject({ avisado: true, cotizada: true });
    expect(String(avisos[0].title)).toContain("Hay que conseguir: KENDA KR203 TL 165/65R13 (4 llantas)");
    expect(String(avisos[0].action)).toMatch(/proveedor.*de un día a otro/);
    expect(String((avisos[0].details as string[])[0])).toMatch(/otra ciudad/);
    expect(String(alertas[0].suggestedAction)).toMatch(/Pedirla hoy mismo al proveedor/);
  });
});
