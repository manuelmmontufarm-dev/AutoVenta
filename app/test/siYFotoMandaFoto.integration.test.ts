import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { CatalogItem } from "../src/domain/catalog.js";

/**
 * «SI Y FOTO DE LA LLANTA» COTIZA Y MANDA LA FOTO (Competimotor, chat 2979;
 * decisión de Manuel, 10-dic-2026).
 *
 * El bot ofreció «¿Se la cotizo?» por la TOURADOR (hecho de la oferta con el
 * código) y el cliente contestó «Si y foto de la llanta». Antes la ruta directa
 * se lo pasaba al agente, que cotizaba y decía «la imagen de opciones es la
 * foto». Ahora: la ruta directa cotiza esa llanta, el texto anuncia la foto y el
 * turno deja dicho qué llanta va en la foto (sale después del texto, index.ts).
 * Sin foto propia del modelo (solo la de reserva), no se manda nada y el texto
 * lo dice.
 */
process.env.NEGOCIO = "mundillantas";
delete process.env.IDENTIDAD;
process.env.OPENAI_API_KEY ||= "test";
process.env.WHATSAPP_TOKEN ||= "test";
process.env.WHATSAPP_APP_SECRET ||= "test";
process.env.WHATSAPP_VERIFY_TOKEN ||= "test";
process.env.WHATSAPP_PHONE_ID ||= "test";
process.env.SELLER_PHONE ||= "593999000111";

const BASE = `autoventa_si_y_foto_${process.pid}`;
process.env.DATABASE_URL = `postgresql://manue@localhost/${BASE}`;

const admin = postgres("postgresql://manue@localhost/postgres", { prepare: false, max: 1 });
await admin.unsafe(`drop database if exists ${BASE}`);
await admin.unsafe(`create database ${BASE}`);

let catalogo: CatalogItem[] = [];
vi.mock("../src/services/catalog.js", async () => {
  const { searchCatalog, buscarPorAro } = await import("../src/domain/catalog.js");
  const { mencionaProducto } = await import("../src/domain/guardianNoVendeSolo.js");
  return {
    ensureCatalogReady: async () => ({}),
    searchByText: (q: string, l = 40) => searchCatalog(catalogo, q, l),
    searchByRim: (aro: number) => buscarPorAro(catalogo, aro),
    searchWithLadder: () => ({ resultados: [], sinCoincidenciaExacta: true, medidaPedida: null, enEsaMedida: [], modeloEnOtrasMedidas: [] }),
    searchBySize: () => [], searchAlternatives: () => [],
    catalogCandidates: (r: string) => catalogo.filter((i) => i.code === r),
    catalogStatus: () => ({ items: catalogo.length, error: null }),
    applyInterbotPrices: () => undefined,
    findByCode: (c: string) => catalogo.find((i) => i.code === c),
    productosDelCatalogoMencionados: (texto: string) => catalogo.filter((i) => mencionaProducto(texto, i)),
  };
});
vi.mock("../src/services/interbotPrices.js", () => ({
  refreshPriceForSize: async () => undefined, interbotDisponible: () => false, getInterbotPrice: () => undefined,
}));
const enviadas: Array<{ caption?: string; filename?: string; mime?: string }> = [];
vi.mock("../src/wa/client.js", () => ({
  sendImage: async (_c: number, _to: string, _png: Buffer, caption?: string, filename?: string, _a?: string, mime?: string) => {
    enviadas.push({ caption, filename, mime });
    return `wamid-imagen-${enviadas.length}`;
  },
  sendPdf: async () => "wamid-pdf",
}));
vi.mock("../src/render/quoteImage.js", () => ({
  renderQuoteImage: async () => Buffer.from("png"),
  renderCompareImage: async () => Buffer.from("png"),
  renderOptionsImage: async () => Buffer.from("png"),
  renderMedidaGuideImage: async () => Buffer.from("png"),
  toRenderLine: async (p: CatalogItem, quantity = 1) => ({
    brand: p.brand, design: p.design, sizeLabel: p.sizeLabel ?? p.name,
    quantity, unitPrice: p.minimumPriceWithTax, total: p.minimumPriceWithTax * quantity,
  }),
}));
// La foto propia se lee del sitio: aquí, una JPEG de mentira para la URL propia.
vi.mock("../src/render/assets.js", async (original) => ({
  ...(await original<typeof import("../src/render/assets.js")>()),
  catalogPhoto: async (url: string) => (url.includes("tourador")
    ? { dataUri: `data:image/jpeg;base64,${Buffer.from("jpeg-tourador").toString("base64")}`, width: 0, height: 0 }
    : null),
}));
vi.mock("../src/services/advisorNotifications.js", () => ({ notifyAdvisor: async () => undefined }));

const { sql } = await import("../src/db/client.js");
const { ensureSchema } = await import("../src/db/schema.js");
const { tryCotizarLoElegido } = await import("../src/services/cotizarLoElegido.js");
const { enviarFotoDelProducto } = await import("../src/services/fotoDelProducto.js");
const { hechosDePreguntaDirecta } = await import("../src/domain/preguntaDirecta.js");
const { fotoEnLaHuella } = await import("../src/domain/fotoDelProducto.js");
const { ETIQUETA_FOTO_REFERENCIAL } = await import("../src/domain/catalogMedia.js");

function llanta(code: string, marca: string, diseno: string, foto: { url: string; fuente: string } | null): CatalogItem {
  return {
    id: code, code, name: `265/70R17 ${marca} ${diseno}`,
    brand: marca, design: diseno,
    size: { width: 265, aspect: 70, rim: 17 }, sizeLabel: "265/70R17",
    price: 113, sourcePrice: 100, priceTier: "pvp1",
    prices: { pvp1: 113, pvp2: 113, pvp3: 113, pvp4: 113 },
    taxRate: 0.15,
    customerPriceWithTax: 129.95, minimumPriceWithTax: 129.95, distributorPriceWithTax: 110,
    stock: 12, availability: "available",
    imageUrl: foto?.url ?? null, imageSource: foto?.fuente ?? null, loadSpeed: null, active: true, source: "contifico",
  };
}

interface Fila { id: number; current_cycle: number }
let telefono = 593980079000;
/** El chat 2979 hasta la oferta: medida escrita, lámina, «¿Se la cotizo?» con su hecho. */
async function hastaLaOferta(codigo: string, nombre: string): Promise<{ fila: Fila; phone: string }> {
  const phone = String(++telefono);
  const [fila] = await sql<Fila[]>`
    insert into conversations (phone, name, status, stage, current_cycle, tire_size)
    values (${phone}, 'Cliente', 'open', 'opciones_enviadas', 1, '265/70R17')
    returning id, current_cycle
  `;
  const msg = (direction: string, role: string, content: string, metadata: Record<string, unknown>, segundos: number) => sql`
    insert into messages (conversation_id, role, content, direction, type, cycle, metadata, created_at)
    values (${fila.id}, ${role}, ${content}, ${direction}, ${metadata.piece ? "image" : "text"}, 1, ${sql.json(metadata as never)}, now() - ${`${segundos} seconds`}::interval)
  `;
  await msg("inbound", "user", "265 70 R17", {}, 60);
  await msg("outbound", "assistant", "Opciones enviadas", { piece: "options", codes: ["A0470", "A0300"] }, 50);
  await msg("outbound", "assistant", `Le recomiendo la *${nombre}*.`, { oferta: null }, 40);
  await msg("outbound", "assistant", "¿Se la cotizo? 😊", {
    oferta: { tipo: "oferta_de_cotizar", clase: "una", codigo, medida: "265/70R17" },
  }, 30);
  await msg("inbound", "user", "Si y foto de la llanta", {}, 1);
  return { fila, phone };
}
const contexto = (fila: Fila, phone: string, registro: Record<string, unknown>) => ({
  conversation: { id: fila.id, phone, name: "Cliente", stage: "opciones_enviadas", bot_paused_until: null, status: "open", current_cycle: fila.current_cycle },
  customerPhone: phone, customerName: "Cliente", previousOutbound: "¿Se la cotizo? 😊", mensajeCitado: null,
  registro,
} as never);

beforeAll(async () => {
  await ensureSchema();
  catalogo = [
    llanta("A0470", "TOURADOR", "FORCE AT II LB", { url: "/assets/catalog/tourador-force-at2.jpg", fuente: "Tourador" }),
    llanta("A0300", "DURUN", "RT02", { url: "/assets/catalog/reserva-at.png", fuente: ETIQUETA_FOTO_REFERENCIAL }),
  ];
});
afterAll(async () => {
  await sql.end();
  await admin.unsafe(`drop database if exists ${BASE}`);
  await admin.end();
});

describe.sequential("«Si y foto de la llanta» a la oferta de UNA llanta (chat 2979)", () => {
  it("con foto propia: cotiza la llanta del hecho, anuncia la foto y la deja para después del texto", async () => {
    const { fila, phone } = await hastaLaOferta("A0470", "TOURADOR FORCE AT II LB");
    const registro: Record<string, unknown> = {};
    const texto = await tryCotizarLoElegido(contexto(fila, phone, registro), "Si y foto de la llanta");
    expect(texto).not.toBeNull();
    expect(texto).toMatch(/TOURADOR FORCE AT II LB/);
    expect(texto).toMatch(/Le mando la foto de la \*TOURADOR FORCE AT II LB 265\/70R17\*/);
    expect(texto).not.toMatch(/imagen de opciones|l[aá]mina/i);
    const [cot] = await sql<{ code: string }[]>`select items->0->>'code' as code from quotes where conversation_id=${fila.id}`;
    expect(cot?.code).toBe("A0470");
    expect(registro.fotoDelProducto).toBe("A0470");
    const foto = fotoEnLaHuella(registro.toolTrace as never);
    expect(foto).toMatchObject({ codigo: "A0470", estado: "se_envia" });
    // El Guardián ve lo que pasó, no «la imagen de opciones ES la foto».
    const hechos = hechosDePreguntaDirecta("Si y foto de la llanta", { fotoDelProducto: foto }).join("\n");
    expect(hechos).toMatch(/FOTO DE LA LLANTA/);
    expect(hechos).not.toMatch(/ES la foto/);

    // Y la foto sale como imagen suelta, guardada como hecho.
    const antes = enviadas.length;
    expect(await enviarFotoDelProducto(fila.id, phone, "A0470")).toBe(true);
    expect(enviadas.slice(antes)).toEqual([
      { caption: "*TOURADOR FORCE AT II LB 265/70R17*", filename: "Foto-A0470.jpg", mime: "image/jpeg" },
    ]);
    const [fotoGuardada] = await sql<{ type: string; metadata: Record<string, unknown> }[]>`
      select type, metadata from messages where conversation_id=${fila.id} and metadata->>'piece'='product_photo'
    `;
    expect(fotoGuardada).toMatchObject({ type: "image", metadata: { piece: "product_photo", code: "A0470" } });
  });

  it("sin foto propia (solo la de reserva): cotiza, no manda nada genérico y lo dice en una frase", async () => {
    const { fila, phone } = await hastaLaOferta("A0300", "DURUN RT02");
    const registro: Record<string, unknown> = {};
    const texto = await tryCotizarLoElegido(contexto(fila, phone, registro), "Si y foto de la llanta");
    expect(texto).toMatch(/De la \*DURUN RT02 265\/70R17\* no tengo una foto real a mano/);
    expect(texto).not.toMatch(/imagen de opciones|l[aá]mina|es la foto/i);
    expect(registro.fotoDelProducto).toBeUndefined();
    expect(fotoEnLaHuella(registro.toolTrace as never)).toMatchObject({ codigo: "A0300", estado: "sin_foto_propia" });
    const antes = enviadas.length;
    expect(await enviarFotoDelProducto(fila.id, phone, "A0300")).toBe(false);
    expect(enviadas.length).toBe(antes);
  });

  it("sano: «mándeme fotos» sin foto tratada en el turno → el hecho del Guardián sigue igual que hoy", () => {
    const hechos = hechosDePreguntaDirecta("mándeme fotos").join("\n");
    expect(hechos).toMatch(/La imagen de opciones que ya recibió ES la foto/);
    expect(hechos).not.toMatch(/FOTO DE LA LLANTA/);
  });
});
