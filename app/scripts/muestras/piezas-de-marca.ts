/**
 * TODAS LAS PIEZAS QUE UN CLIENTE PUEDE RECIBIR, DE UNA MARCA (3-dic-2026).
 *
 * Nació para dejar comprobado el servicio de Mundillantas (`NEGOCIO=mundillantas`
 * + `IDENTIDAD=mundillantas`): todo lo de piezas se había pulido mirando a
 * Competimotor y nadie había visto una sola pieza con la otra marca. Sirve para
 * cualquier perfil: dibuja con el perfil VIVO (`negocio`), o sea con el mismo
 * logo, locales, teléfono y respaldo que usaría ese servicio.
 *
 * Mismo camino que el bot: el Excel entra como por el panel
 * (`importarCatalogoYSincronizar`: fotos y precios especiales vigentes), `toRenderLine` → `renderQuoteImage` /
 * `renderOptionsImage` / `renderCompareImage` con `getPiecesConfig()` (lo de
 * Ajustes → Piezas), beneficios de la tabla `benefits` y `pngToQuotePdf`.
 *
 * Necesita una base LOCAL y desechable con la semilla del perfil (nunca la de
 * producción: acá no hace falta y no se toca):
 *
 *   export NEGOCIO=mundillantas IDENTIDAD=mundillantas OPENAI_API_KEY=x \
 *     DATABASE_URL=postgresql://$USER@localhost/autoventa_muestras
 *   createdb autoventa_muestras && npx tsx src/db/migrate.ts && npx tsx src/db/seed-negocio.ts
 *   npx tsx scripts/muestras/piezas-de-marca.ts <inventario.xls> <carpeta> [--medida 205/55R16]
 *   dropdb autoventa_muestras
 *
 * Deja en la carpeta los PNG, los PDF y `textos.md` (saludo, ubicación,
 * privacidad, cupón), y sale con código 1 si algún TEXTO que ve el cliente trae
 * `[PENDIENTE]` o nombra a una marca hermana.
 */
process.env.WHATSAPP_TOKEN ??= "x";
process.env.WHATSAPP_APP_SECRET ??= "x";
process.env.WHATSAPP_VERIFY_TOKEN ??= "x";
process.env.WHATSAPP_PHONE_ID ??= "x";
process.env.SELLER_PHONE ??= "593000000000";

const { mkdirSync, readFileSync, writeFileSync } = await import("node:fs");
const path = await import("node:path");
const { importarCatalogoYSincronizar } = await import("../../src/services/fuentes/archivo.js");
const { catalogoParaPromociones, ensureCatalogReady } = await import("../../src/services/catalog.js");
const { renderQuoteImage, renderOptionsImage, renderCompareImage, renderMedidaGuideImage, toRenderLine } =
  await import("../../src/render/quoteImage.js");
const { renderCouponTicket } = await import("../../src/render/couponTicket.js");
const { buildQuote, pngToQuotePdf, renderQuotePdf, renderComparisonPdf } = await import("../../src/services/quotePdf.js");
const { applicableBenefitTexts } = await import("../../src/services/benefits.js");
const { brandProfilesForRender } = await import("../../src/services/brandProfiles.js");
const { getPiecesConfig } = await import("../../src/services/settings.js");
const { buildStoreChoiceBlocks, buildStoreLinksBlock, buildVisitPlanQuestion, warrantyForBrand } = await import("../../src/services/quoteMessages.js");
const { presentacionDeApertura, FIRMA_DE_PRESENTACION } = await import("../../src/domain/saludo.js");
const { PREFIJO_CUPON, mensajeCupon } = await import("../../src/domain/coupons.js");
const { nombreDelResponsable, paginaPrivacidad } = await import("../../src/server/privacidad.js");
const { business } = await import("../../src/config.js");
const { negocio } = await import("../../src/negocio/index.js");
const { identidadDeLaPieza } = await import("../../src/negocio/identidad.js");
const { sql } = await import("../../src/db/client.js");
type CatalogItem = import("../../src/domain/catalog.js").CatalogItem;

const args = process.argv.slice(2);
const opcion = (nombre: string) => {
  const i = args.indexOf(`--${nombre}`);
  return i >= 0 ? args[i + 1] : null;
};
const [ruta, salida] = args.filter((a, i) => !a.startsWith("--") && !args[i - 1]?.startsWith("--"));
if (!ruta || !salida) {
  console.error("Uso: piezas-de-marca.ts <inventario.xls> <carpeta> [--medida 205/55R16]");
  process.exit(1);
}
if (!/localhost|127\.0\.0\.1/.test(process.env.DATABASE_URL ?? "")) {
  console.error("DATABASE_URL tiene que ser una base LOCAL (ver el encabezado): las muestras no leen producción.");
  process.exit(1);
}

// ── El catálogo, por el MISMO camino que el panel (subir el Excel → syncCatalog) ──
// Así cada llanta trae su foto del catálogo de fotos y los precios especiales
// vigentes, como en el chat. Se guarda en la base local, que es desechable.
const { importado } = await importarCatalogoYSincronizar(path.basename(ruta), readFileSync(ruta), { confirmar: true });
// Con el mismo archivo ya guardado (segunda corrida sobre la misma base) la
// importación no vuelve a sincronizar: este proceso todavía no lo cargó.
await ensureCatalogReady();
const items: readonly CatalogItem[] = catalogoParaPromociones().items;
console.log(`📦 ${importado.llantas} llantas del archivo, ${items.length} en el catálogo del bot.`);
const ahora = new Date();

/** Las marcas del perfil con stock en una medida, la más barata de cada una. */
const delPerfil = new Set(negocio.marcas.map((m) => m.toUpperCase()));
function opcionesDe(medida: string): CatalogItem[] {
  const porMarca = new Map<string, CatalogItem>();
  for (const item of items) {
    if (item.sizeLabel !== medida || item.availability !== "available") continue;
    const marca = item.brand.trim().toUpperCase();
    if (!delPerfil.has(marca)) continue;
    const previa = porMarca.get(marca);
    if (!previa || item.minimumPriceWithTax < previa.minimumPriceWithTax) porMarca.set(marca, item);
  }
  return [...porMarca.values()].sort((a, b) => a.minimumPriceWithTax - b.minimumPriceWithTax);
}
// Sin `--medida`: la medida con más marcas del perfil en stock (y más filas, para desempatar).
const medida = opcion("medida") ?? [...new Set(items.map((i) => i.sizeLabel).filter(Boolean) as string[])]
  .map((m) => ({ m, marcas: opcionesDe(m).length, filas: items.filter((i) => i.sizeLabel === m).length }))
  .sort((a, b) => b.marcas - a.marcas || b.filas - a.filas)[0]?.m;
const productos = medida ? opcionesDe(medida).slice(0, 3) : [];
if (!medida || productos.length < 2) {
  console.error(`No hay 2 marcas del perfil con stock en ${medida ?? "ninguna medida"}: probá otra con --medida.`);
  process.exit(1);
}

// ── Lo común a todas las piezas ──────────────────────────────────────────────
const identidad = identidadDeLaPieza(negocio, null);
const piezasConfig = await getPiecesConfig();
const brandProfiles = await brandProfilesForRender();
const fecha = ahora.toLocaleDateString("es-EC", { day: "2-digit", month: "2-digit", year: "numeric", timeZone: "America/Guayaquil" });
const CANTIDAD = 4;
mkdirSync(salida, { recursive: true });
const hechos: string[] = [];
const guardar = (nombre: string, contenido: Buffer | string) => {
  writeFileSync(path.join(salida, nombre), contenido);
  hechos.push(nombre);
};

// ── Cotización: imagen (día y noche) y PDF ───────────────────────────────────
// Una con seguro contra impacto (si la medida la tiene) y la más barata.
const conSeguro = productos.find((p) => (negocio.garantias[cap(p.brand)]?.golpesMeses ?? 0) > 0) ?? productos[0];
const sinSeguro = productos.find((p) => (negocio.garantias[cap(p.brand)]?.golpesMeses ?? 0) === 0) ?? null;
function cap(marca: string): string {
  const m = marca.trim().toLowerCase();
  return m[0].toUpperCase() + m.slice(1);
}

async function cotizacion(producto: CatalogItem, cantidad: number, modo: "dia" | "noche") {
  const quote = buildQuote([{
    code: producto.code,
    description: `Llanta ${producto.brand} ${producto.design} ${producto.sizeLabel}`,
    quantity: cantidad,
    unitPrice: producto.minimumPriceWithTax / (1 + business.taxRate),
    brand: producto.brand, design: producto.design, sizeLabel: producto.sizeLabel ?? undefined,
    listPriceWithTax: producto.customerPriceWithTax,
    salePriceWithTax: producto.minimumPriceWithTax,
    availability: producto.availability,
    // Lo mismo que le pasa `generar_cotizacion`: con esto el PDF de respaldo
    // sale con la foto, el índice y las garantías, como el del chat.
    imageUrl: producto.imageUrl,
    loadSpeed: producto.loadSpeed,
    warrantyFactory: warrantyForBrand(producto.brand).factory,
    warrantyRoadHazard: warrantyForBrand(producto.brand).roadHazard,
  }], "Carlos Muestra", "593900000101");
  const png = await renderQuoteImage({
    number: quote.number,
    dateLabel: fecha,
    identidad,
    ...piezasConfig,
    modo,
    brandProfiles,
    benefits: await applicableBenefitTexts({ brands: [producto.brand], quantity: cantidad }),
    lines: [await toRenderLine(producto, cantidad)],
    subtotal: quote.subtotal,
    iva: quote.tax,
    total: quote.total,
  });
  return { quote, png };
}

const marcaDe = (p: CatalogItem) => p.brand.trim().toLowerCase();
const dia = await cotizacion(conSeguro, CANTIDAD, "dia");
guardar(`cotizacion-${marcaDe(conSeguro)}-juego-de-4-dia.png`, dia.png);
guardar(`cotizacion-${marcaDe(conSeguro)}-juego-de-4-dia.pdf`, await pngToQuotePdf(dia.png));
const noche = await cotizacion(conSeguro, CANTIDAD, "noche");
guardar(`cotizacion-${marcaDe(conSeguro)}-juego-de-4-noche.png`, noche.png);
guardar(`cotizacion-${marcaDe(conSeguro)}-juego-de-4-noche.pdf`, await pngToQuotePdf(noche.png));
if (sinSeguro) {
  // Una sola llanta de una marca SIN seguro: sin alineación y sin tarjeta de seguro.
  const una = await cotizacion(sinSeguro, 1, "noche");
  guardar(`cotizacion-${marcaDe(sinSeguro)}-una-llanta-noche.png`, una.png);
}
// El PDF de pdfmake: solo sale si la imagen falla, pero el cliente lo puede recibir.
guardar("cotizacion-respaldo-sin-imagen.pdf", await renderQuotePdf(dia.quote, identidad));

// ── Opciones (la lámina de las tres) ─────────────────────────────────────────
const lineas = await Promise.all(productos.map((p) => toRenderLine(p)));
const beneficiosOpciones = await applicableBenefitTexts({ brands: productos.map((p) => p.brand), quantity: CANTIDAD });
for (const modo of ["dia", "noche"] as const) {
  guardar(`opciones-${modo}.png`, await renderOptionsImage({
    dateLabel: fecha,
    identidad,
    sizeLabel: medida,
    medidaPedida: medida,
    benefits: beneficiosOpciones,
    cantidad: CANTIDAD,
    codigoRecomendado: productos.length >= 3 ? productos[1].code : null,
    ...piezasConfig,
    modo,
    brandProfiles,
    products: lineas,
  }));
}

// ── Comparativa (imagen y su PDF de respaldo) y guía de medida ───────────────
guardar("comparativa.png", await renderCompareImage({
  dateLabel: fecha, identidad, sizeLabel: medida, ...piezasConfig, brandProfiles, products: lineas,
}));
guardar("comparativa-respaldo-sin-imagen.pdf", await renderComparisonPdf(productos, identidad));
guardar("guia-de-medida.png", await renderMedidaGuideImage({ dateLabel: fecha, aroDelCliente: null, identidad, ...piezasConfig }));

// ── Cupón (el ticket con QR) ─────────────────────────────────────────────────
const codigoDeMuestra = `${PREFIJO_CUPON}PUMA47`;
const validoHasta = new Date(ahora.getTime() + 3 * 86_400_000);
const local = negocio.locales[0]?.nombre ?? null;
guardar("cupon.png", await renderCouponTicket({
  codigo: codigoDeMuestra, porcentaje: 2, motivo: "visita", ahorro: Math.round(dia.quote.total * 2) / 100,
  llantas: `${CANTIDAD} × ${conSeguro.brand} ${conSeguro.design} ${conSeguro.sizeLabel}`,
  local, visita: null, validoHasta, paleta: piezasConfig.paleta, fuente: piezasConfig.fuente,
}));

// ── Los textos fijos que acompañan a las piezas ──────────────────────────────
const cierre = buildStoreChoiceBlocks();
const textos: Array<[string, string]> = [
  ["Saludo (primer mensaje, cliente «Carlos»)", presentacionDeApertura("Carlos")],
  ["Saludo (perfil de WhatsApp sin nombre de persona)", presentacionDeApertura(null)],
  ["Firma con la que se presenta", FIRMA_DE_PRESENTACION],
  ["Cierre de la cotización · mensaje 1 (ubicaciones)", cierre.ubicaciones],
  ["Cierre de la cotización · mensaje 2 (pregunta)", cierre.pregunta],
  ["«¿Dónde quedan?» · los mapas", buildStoreLinksBlock()],
  ...negocio.locales.map((l): [string, string] => [
    `Local ya elegido: ${l.nombre}`,
    buildVisitPlanQuestion({
      conDescuentoAutorizado: false, locales: negocio.locales.map((x) => x.nombre), localElegido: l.nombre, conCotizacion: true,
    }),
  ]),
  ["Cupón · el texto que acompaña al ticket", mensajeCupon({ codigo: codigoDeMuestra, porcentaje: 2, motivo: "visita", ahorro: Math.round(dia.quote.total * 2) / 100, validoHasta })],
  ["Página /privacy · responsable", nombreDelResponsable(negocio)],
];
const privacidad = paginaPrivacidad(path.resolve(import.meta.dirname, "../../site/privacy.html"), negocio);
guardar("privacidad.html", privacidad);
guardar("textos.md", [
  `# Textos fijos · ${negocio.nombre} (${negocio.id}${process.env.IDENTIDAD ? ` · IDENTIDAD=${process.env.IDENTIDAD}` : ""})`,
  "",
  `Medida de la muestra: **${medida}** · ${productos.map((p) => `${p.brand} ${p.design} $${p.minimumPriceWithTax.toFixed(2)}`).join(" · ")}`,
  `Teléfono del perfil: ${negocio.telefono} · Horario: ${negocio.horarioEnPalabras}`,
  "",
  ...textos.flatMap(([titulo, texto]) => [`## ${titulo}`, "", "```", texto, "```", ""]),
].join("\n"));

// ── El candado: nada de lo que el cliente LEE trae pendientes ni a la otra marca ──
const hermanas = (negocio.marcasHermanas ?? []).map((m) => m.toLowerCase());
const visible = privacidad.replace(/<style[\s\S]*?<\/style>|<script[\s\S]*?<\/script>|<[^>]+>/g, " ");
const problemas: string[] = [];
for (const [titulo, texto] of [...textos, ["privacidad.html", visible] as [string, string]]) {
  if (texto.includes("[PENDIENTE]")) problemas.push(`«${titulo}» trae un [PENDIENTE]`);
  for (const hermana of hermanas) {
    if (texto.toLowerCase().includes(hermana)) problemas.push(`«${titulo}» nombra a ${hermana}`);
  }
}

console.log(`🖼️  ${hechos.length} muestras de ${negocio.nombre} en ${salida} (medida ${medida}):`);
for (const nombre of hechos) console.log(`   · ${nombre}`);
if (problemas.length) {
  console.error(`\n❌ ${problemas.length} problema(s) en los textos:`);
  for (const p of problemas) console.error(`   · ${p}`);
}
await sql.end();
process.exit(problemas.length ? 1 : 0);
