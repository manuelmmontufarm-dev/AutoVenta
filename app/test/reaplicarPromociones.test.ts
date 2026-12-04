/**
 * PRENDER O APAGAR UNA PROMOCIÓN NO ESPERA AL INVENTARIO (4-dic-2026).
 *
 * Manuel, en «Oferta y diseño»: «se demora demasiado en activar y apagar las
 * promos». Cada toque del interruptor volvía a bajar el inventario entero de
 * la fuente (Contífico: varios segundos) antes de contestar. Ahora el catálogo
 * se vuelve a armar con el inventario que ya está en memoria.
 *
 * Y el orden: dos cambios seguidos, o uno mientras corre la sincronización de
 * cada 5 minutos, publican siempre lo ÚLTIMO que se guardó.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

process.env.NEGOCIO = "mundillantas";
delete process.env.IDENTIDAD;
process.env.OPENAI_API_KEY ||= "test";
process.env.WHATSAPP_TOKEN ||= "test";
process.env.WHATSAPP_APP_SECRET ||= "test";
process.env.WHATSAPP_VERIFY_TOKEN ||= "test";
process.env.WHATSAPP_PHONE_ID ||= "test";
process.env.SELLER_PHONE ||= "593000000000";
process.env.DATABASE_URL ||= "postgresql://nadie@localhost/no_se_usa";

type CatalogItem = import("../src/domain/catalog.js").CatalogItem;
type Promocion = import("../src/domain/promociones.js").Promocion;

const llanta = (code: string, precio: number): CatalogItem => ({
  id: code, code, name: `WINRUN 225/60R18 ${code}`, brand: "WINRUN", design: "R380", size: null, sizeLabel: "225/60R18",
  price: precio / 1.15, sourcePrice: precio, priceTier: "pvp1", prices: { pvp1: precio, pvp2: null, pvp3: null, pvp4: null }, taxRate: 0.15,
  customerPriceWithTax: precio, minimumPriceWithTax: precio, distributorPriceWithTax: precio, stock: 20, availability: "available",
  imageUrl: null, imageSource: null, loadSpeed: null, active: true, source: "archivo",
});

const estado = {
  bajadas: 0,
  /** Si está puesta, la fuente espera a que se resuelva antes de contestar. */
  compuerta: null as Promise<void> | null,
  promos: [] as Promocion[],
  /** Cuánto tarda la base en devolver las promociones, por llamada (ms). */
  demoras: [] as number[],
};

vi.mock("../src/db/client.js", () => ({
  sql: Object.assign(async () => [], { json: (v: unknown) => v, end: async () => undefined }),
}));
vi.mock("../src/services/fuentes/index.js", () => ({
  fuenteDeCatalogo: async () => ({
    id: "archivo",
    sincronizar: async () => {
      estado.bajadas += 1;
      if (estado.compuerta) await estado.compuerta;
      return { items: [llanta("A1", 100), llanta("A2", 200)], aros: [], report: { ok: 2, skipped: [], at: new Date(), source: "archivo" } };
    },
  }),
}));
vi.mock("../src/services/promociones.js", async (original) => ({
  ...(await original<typeof import("../src/services/promociones.js")>()),
  promocionesParaElCatalogo: async () => {
    const promos = estado.promos;
    const ms = estado.demoras.shift() ?? 0;
    if (ms) await new Promise((r) => setTimeout(r, ms));
    return { promos, deLaBase: true, politicaSembrada: true, descuentoDeSiempre: 0, temporada: null };
  },
}));

const catalog = await import("../src/services/catalog.js");

const promo = (activa: boolean, precio = 80): Promocion => ({
  id: 1, nombre: "Semana Winrun", tipo: "precio_nuevo", textoExtra: null, activa, desde: null, hasta: null,
  parametros: {}, filas: [{ codigo: "A1", medida: "225/60R18", precio }], origen: "panel",
  creadaEn: "2026-12-01T00:00:00Z", actualizadaEn: "2026-12-01T00:00:00Z",
});
const precioDeA1 = () => catalog.findByCode("A1")?.minimumPriceWithTax;

beforeEach(async () => {
  vi.spyOn(console, "log").mockImplementation(() => undefined);
  estado.compuerta = null;
  estado.demoras = [];
  estado.promos = [];
  await catalog.syncCatalog();
  estado.bajadas = 0;
});

describe("cambiar una promoción vuelve a armar el catálogo sin bajar el inventario", () => {
  it("prender y apagar: el precio cambia y la fuente no se vuelve a consultar", async () => {
    expect(precioDeA1()).toBe(100);
    estado.promos = [promo(true)];
    await catalog.reaplicarPromocionesAlCatalogo();
    expect(precioDeA1()).toBe(80);
    expect(catalog.findByCode("A1")?.promocionDePrecio?.nombre).toBe("Semana Winrun");
    estado.promos = [promo(false)];
    await catalog.reaplicarPromocionesAlCatalogo();
    expect(precioDeA1()).toBe(100);
    expect(catalog.findByCode("A1")?.promocionDePrecio).toBeUndefined();
    expect(estado.bajadas).toBe(0);
    // Los precios base (el Excel que baja el negocio) siguen siendo los de antes de la promo.
    estado.promos = [promo(true)];
    await catalog.reaplicarPromocionesAlCatalogo();
    expect(catalog.catalogoParaPromociones().bases.get("a1")?.hoy).toBe(100);
  });

  it("no se cuelga de una sincronización lenta que ya venía corriendo", async () => {
    let soltar!: () => void;
    estado.compuerta = new Promise<void>((r) => { soltar = r; });
    const lenta = catalog.syncCatalog();
    estado.promos = [promo(true)];
    await catalog.reaplicarPromocionesAlCatalogo();
    // La fuente sigue sin contestar y la promoción ya está en el catálogo.
    expect(precioDeA1()).toBe(80);
    soltar();
    await lenta;
    expect(precioDeA1()).toBe(80);
  });

  it("dos toques seguidos: queda lo último que se guardó, aunque la base conteste al revés", async () => {
    // El primero lee «prendida» y la base tarda; el segundo lee «apagada» al instante.
    estado.demoras = [40, 0];
    estado.promos = [promo(true)];
    const uno = catalog.reaplicarPromocionesAlCatalogo();
    await new Promise((r) => setTimeout(r, 5)); // el primero ya leyó «prendida» y espera a la base
    expect(estado.demoras).toEqual([0]);
    estado.promos = [promo(false)];
    const dos = catalog.reaplicarPromocionesAlCatalogo();
    await Promise.all([uno, dos]);
    expect(precioDeA1()).toBe(100);
  });
});
