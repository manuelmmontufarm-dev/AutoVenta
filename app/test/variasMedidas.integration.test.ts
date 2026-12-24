import postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { CatalogItem } from "../src/domain/catalog.js";

/**
 * DOS MEDIDAS, UNA PROFORMA — de punta a punta con base (24-dic-2026).
 *
 * «necesito 2 de 205/55r16 y 2 de 265/70r16 en una sola proforma» y después «si esas
 * dos, las mas baratas»: antes salía una cotización de 2 llantas y la 265 no se nombraba.
 */
for (const v of ["OPENAI_API_KEY", "WHATSAPP_TOKEN", "WHATSAPP_APP_SECRET", "WHATSAPP_VERIFY_TOKEN", "WHATSAPP_PHONE_ID"]) process.env[v] ||= "test";
process.env.SELLER_PHONE ||= "593999000111";
const BASE = `autoventa_varias_medidas_${process.pid}`;
process.env.DATABASE_URL = `postgresql://manue@localhost/${BASE}`;

const admin = postgres("postgresql://manue@localhost/postgres", { prepare: false, max: 1 });
await admin.unsafe(`drop database if exists ${BASE}`);
await admin.unsafe(`create database ${BASE}`);

let catalogo: CatalogItem[] = [];
vi.mock("../src/services/catalog.js", async () => {
  const { searchCatalog, buscarPorAro } = await import("../src/domain/catalog.js");
  return {
    ensureCatalogReady: async () => ({}),
    searchByText: (q: string, l = 40) => searchCatalog(catalogo, q, l),
    searchByRim: (aro: number) => buscarPorAro(catalogo, aro),
    searchWithLadder: () => ({ resultados: [], sinCoincidenciaExacta: true, medidaPedida: null, enEsaMedida: [], modeloEnOtrasMedidas: [] }),
    searchBySize: (s: { width: number; aspect: number | null; rim: number }) =>
      catalogo.filter((i) => i.size?.width === s.width && i.size?.rim === s.rim),
    searchAlternatives: () => [],
    catalogCandidates: (r: string) => catalogo.filter((i) => i.code === r),
    catalogStatus: () => ({ items: catalogo.length, error: null }),
    applyInterbotPrices: () => undefined,
    findByCode: (c: string) => catalogo.find((i) => i.code === c),
  };
});
vi.mock("../src/services/interbotPrices.js", () => ({
  refreshPriceForSize: async () => undefined, interbotDisponible: () => false, getInterbotPrice: () => undefined,
}));
let enviados = 0;
vi.mock("../src/wa/client.js", () => ({ sendImage: async () => `wamid-${++enviados}`, sendPdf: async () => `wamid-${++enviados}` }));
vi.mock("../src/render/quoteImage.js", () => ({
  renderVariasImage: async () => Buffer.from("png"),
  renderQuoteImage: async () => Buffer.from("png"),
  renderCompareImage: async () => Buffer.from("png"),
  renderOptionsImage: async () => Buffer.from("png"),
  renderMedidaGuideImage: async () => Buffer.from("png"),
  toRenderLine: async (p: CatalogItem, quantity = 1) => ({ brand: p.brand, design: p.design, sizeLabel: p.sizeLabel, quantity }),
}));
vi.mock("../src/services/advisorNotifications.js", () => ({ notifyAdvisor: async () => undefined }));

const { sql } = await import("../src/db/client.js");
const { ensureSchema } = await import("../src/db/schema.js");
const { buildTools } = await import("../src/agent/tools.js");
const { conLoQueElTextoFijoCalla, tryVariasMedidas } = await import("../src/services/variasMedidas.js");

const llanta = (code: string, brand: string, width: number, aspect: number, precio: number, stock = 12): CatalogItem => ({
  id: code, code, name: `${width}/${aspect}R16 ${brand} X`, brand, design: `X-${code}`,
  size: { width, aspect, rim: 16 }, sizeLabel: `${width}/${aspect}R16`,
  price: precio / 1.15, sourcePrice: precio / 1.15, priceTier: "pvp1",
  prices: { pvp1: 1, pvp2: 1, pvp3: 1, pvp4: 1 }, taxRate: 0.15,
  customerPriceWithTax: precio, minimumPriceWithTax: precio, distributorPriceWithTax: precio,
  stock, availability: "available", imageUrl: null, imageSource: null, loadSpeed: null, active: true, source: "contifico",
} as CatalogItem);

const PEDIDO = "necesito 2 de 205/55r16 y 2 de 265/70r16 en una sola proforma porfa";
let telefono = 593980088000;

async function chat() {
  const phone = String(++telefono);
  const [c] = await sql<{ id: number }[]>`
    insert into conversations (phone, name, status, stage, current_cycle) values (${phone}, 'Cliente', 'open', 'nuevo', 1) returning id
  `;
  const conversation = { id: c.id, phone, name: "Cliente", stage: "nuevo", bot_paused_until: null, status: "open", current_cycle: 1 } as never;
  const escribe = async (texto: string) => {
    await sql`insert into messages (conversation_id, cycle, role, direction, type, content) values (${c.id}, 1, 'user', 'inbound', 'text', ${texto})`;
    return responde(texto);
  };
  const responde = async (texto: string) => {
    const salida = await tryVariasMedidas({ conversation, customerPhone: phone }, texto);
    if (salida) await sql`insert into messages (conversation_id, cycle, role, direction, type, content) values (${c.id}, 1, 'assistant', 'outbound', 'text', ${salida.texto})`;
    return salida;
  };
  const seguidos = async (...textos: string[]) => {
    for (const t of textos) await sql`insert into messages (conversation_id, cycle, role, direction, type, content) values (${c.id}, 1, 'user', 'inbound', 'text', ${t})`;
    return responde(textos.join("\n"));
  };
  const cotizaciones = () => sql<{ items: Array<{ code: string; quantity: number }>; total: string }[]>`
    select items, total from quotes where conversation_id=${c.id} order by id`;
  return { conversation, phone, escribe, seguidos, cotizaciones };
}

beforeAll(() => ensureSchema());
beforeEach(() => {
  catalogo = [
    llanta("A", "WINRUN", 205, 55, 60), llanta("B", "KENDA", 205, 55, 90),
    llanta("C", "KENDA", 265, 70, 150), llanta("D", "FALKEN", 265, 70, 220),
  ];
});
afterAll(async () => {
  await sql.end();
  await admin.unsafe(`drop database if exists ${BASE}`);
  await admin.end();
});

describe.sequential("dos medidas en un pedido", () => {
  it("primero los precios de las dos; con «las mas baratas», UNA proforma con las dos y el total", async () => {
    const c = await chat();
    const precios = await c.escribe(PEDIDO);
    expect(precios?.cotizada).toBe(false);
    expect(precios?.texto).toContain("205/55R16");
    expect(precios?.texto).toContain("265/70R16");
    expect(await c.cotizaciones()).toHaveLength(0);

    const proforma = await c.escribe("si esas dos, las mas baratas");
    expect(proforma?.cotizada).toBe(true);
    const guardadas = await c.cotizaciones();
    expect(guardadas).toHaveLength(1);
    expect(guardadas[0].items.map((i) => [i.code, i.quantity])).toEqual([["A", 2], ["C", 2]]);
    expect(Number(guardadas[0].total)).toBe(420);
    expect(proforma?.texto).toContain("$420.00");
    // Ya cotizada, el pedido se cierra: otro «si» no la repite.
    expect(await c.escribe("si")).toBeNull();
  });

  it("«las más económicas» en el mismo mensaje cotiza de una", async () => {
    const c = await chat();
    expect((await c.escribe("coticeme 4 de 205/55R16 y 2 de 265/70R16 las mas economicas"))?.cotizada).toBe(true);
    expect((await c.cotizaciones())[0].items.map((i) => i.quantity)).toEqual([4, 2]);
  });

  it("el pedido partido en dos mensajes seguidos es el mismo pedido", async () => {
    const c = await chat();
    expect((await c.seguidos("quiero 2 llantas 2055516", "y 2 llantas 2657016"))?.cotizada).toBe(false);
    expect((await c.escribe("las mas baratas de las dos por favor"))?.cotizada).toBe(true);
    expect((await c.cotizaciones())[0].items).toHaveLength(2);
  });

  it("ya cotizadas, «mejor 4 de cada una» rehace la proforma con las dos", async () => {
    const c = await chat();
    await c.escribe(PEDIDO);
    await c.escribe("las kenda");
    expect((await c.escribe("mejor que sean 4 de cada una"))?.cotizada).toBe(true);
    expect((await c.cotizaciones()).at(-1)!.items.map((i) => [i.code, i.quantity])).toEqual([["B", 4], ["C", 4]]);
  });

  it("los renglones suman el total al centavo, también con precios de tres decimales", async () => {
    catalogo[0].minimumPriceWithTax = 60.675;
    catalogo[0].customerPriceWithTax = 80.9;
    const c = await chat();
    const r = await c.escribe("coticeme 4 de 205/55R16 y 2 de 265/70R16 las mas economicas");
    const [a, b, total] = [...r!.texto.matchAll(/\$(\d+\.\d{2})/g)].map((m) => Math.round(Number(m[1]) * 100));
    expect(a + b).toBe(total);
    expect(Math.round(Number((await c.cotizaciones())[0].total) * 100)).toBe(total);
  });

  it("una pregunta en medio la atiende el vendedor, y una sola medida no entra acá", async () => {
    const c = await chat();
    await c.escribe(PEDIDO);
    expect(await c.escribe("hacen envíos a Cuenca?")).toBeNull();
    expect(await (await chat()).escribe("necesito 4 de 205/55R16")).toBeNull();
  });

  it("la herramienta no firma otra medida ni otra cantidad que las del pedido", async () => {
    const c = await chat();
    await c.escribe(PEDIDO);
    const cotiza = async (items: Array<{ code: string; cantidad: number }>) => JSON.parse(await buildTools({
      conversation: c.conversation, customerPhone: c.phone, currentUserText: "las que me recomiende",
    }).find((t) => t.function.name === "generar_cotizacion")!.execute({ items, nombre_cliente: null }));
    expect((await cotiza([{ code: "A", cantidad: 2 }, { code: "B", cantidad: 2 }])).error).toContain("265/70R16");
    expect((await cotiza([{ code: "B", cantidad: 4 }, { code: "D", cantidad: 4 }])).total_con_iva).toBe(620);
  });

  it("si una medida no tiene llantas, no se ignora en silencio", async () => {
    catalogo = catalogo.filter((i) => i.size?.width !== 265);
    const c = await chat();
    expect(await c.escribe(PEDIDO)).toBeNull();
    const salida = await conLoQueElTextoFijoCalla(c.conversation, "La WINRUN 205/55R16 está en $60.00.\n---\n¿Se la cotizo?", PEDIDO, null);
    expect(salida).toMatch(/265\/70R16[\s\S]*asesor[\s\S]*¿Se la cotizo\?$/);
    // Simulador, 24-dic: la cotización salió por una medida y su texto no nombra ninguna.
    const cotizo = await conLoQueElTextoFijoCalla(c.conversation, "Aquí le mando la cotización con *2 llantas* 👍\n---\n¿A cuál local le queda mejor ir?", PEDIDO, null,
      JSON.stringify({ items: [{ code: "A", cantidad: 2 }] }));
    expect(cotizo).toMatch(/265\/70R16[\s\S]*asesor[\s\S]*¿A cuál local/);
    expect(cotizo).not.toContain("205/55R16");
    // Sin saber qué se mostró, faltan las dos: una lista vacía no quiere decir «ya están todas».
    expect(await conLoQueElTextoFijoCalla(c.conversation, "Listo.\n---\n¿Se la cotizo?", PEDIDO, null)).toMatch(/205\/55R16[\s\S]*265\/70R16/);
  });
});

describe.sequential("la lámina de quien no sabe su medida", () => {
  const mostrar = async (codes: string[]) => {
    const c = await chat();
    const texto = "tengo un hyundai tucson 2021 y no se que medida usa";
    await sql`insert into messages (conversation_id, cycle, role, direction, type, content) values (${(c.conversation as { id: number }).id}, 1, 'user', 'inbound', 'text', ${texto})`;
    const salida = JSON.parse(await buildTools({
      conversation: c.conversation, customerPhone: c.phone, currentUserText: texto, medidasDelVehiculo: ["205/55R16"],
    }).find((t) => t.function.name === "preparar_opciones")!.execute({ codes, recomendado: codes[0], motivo: "Sirve para ciudad y lastre", nombre_cliente: "Cliente", cantidad: null }));
    const [pieza] = await sql<{ codes: string[] }[]>`
      select metadata->'codes' as codes from messages where conversation_id=${(c.conversation as { id: number }).id} and metadata->>'piece'='options'`;
    return { salida, codes: pieza?.codes ?? null };
  };

  it("solo lleva llantas de las medidas de su carro", async () => {
    expect((await mostrar(["A", "C"])).codes).toEqual(["A"]);
  });
  it("si ninguna es de su carro, no sale y se le pasan las que sí", async () => {
    const { salida, codes } = await mostrar(["C", "D"]);
    expect(codes).toBeNull();
    expect(salida.error).toBe("no_son_de_su_vehiculo");
    expect(JSON.stringify(salida.opciones)).toContain("205/55R16");
  });
  it("dos medidas de distinto aro en el mensaje: no dice que la otra no la tiene", async () => {
    const c = await chat();
    const texto = "tengo 205/55R16, precio de 4? y si le pongo aros con 235/55R18 me descalibra el velocimetro?";
    await sql`insert into messages (conversation_id, cycle, role, direction, type, content) values (${(c.conversation as { id: number }).id}, 1, 'user', 'inbound', 'text', ${texto})`;
    const salida = JSON.parse(await buildTools({ conversation: c.conversation, customerPhone: c.phone, currentUserText: texto })
      .find((t) => t.function.name === "preparar_opciones")!.execute({ codes: ["A"], recomendado: "A", motivo: "Sirve para ciudad", nombre_cliente: "Cliente", cantidad: 4 }));
    expect(salida.mensaje_para_enviar).toMatch(/\$\d/);
    expect(salida.mensaje_para_enviar).not.toMatch(/no me queda/);
  });
  it("un atajo sin el dato no reenvía la medida de la pregunta anterior", async () => {
    const c = await chat();
    const id = (c.conversation as { id: number }).id;
    const ahora = "tengo un hyundai tucson 2021 y no se que medida usa, cual me recomienda";
    for (const t of ["cuantas lonas tiene una 265/70R16 para camioneta?", ahora]) {
      await sql`insert into messages (conversation_id, cycle, role, direction, type, content) values (${id}, 1, 'user', 'inbound', 'text', ${t})`;
    }
    const salida = JSON.parse(await buildTools({ conversation: c.conversation, customerPhone: c.phone, currentUserText: ahora })
      .find((t) => t.function.name === "preparar_opciones")!.execute({ codes: ["C"], recomendado: "C", motivo: "Sirve para lodo y lastre", nombre_cliente: "Cliente", cantidad: null }));
    expect(salida.error).toBe("medida_de_otra_pregunta");
  });
});
