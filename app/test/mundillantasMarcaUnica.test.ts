/**
 * EL BOT DE MUNDILLANTAS HABLA Y DIBUJA SOLO COMO MUNDILLANTAS (3-dic-2026).
 *
 * El 3-dic se conectó el WhatsApp de Mundillantas (+593 96 983 7513) y se creó
 * su servicio (`NEGOCIO=mundillantas` + `IDENTIDAD=mundillantas`). Hasta ese día
 * la identidad nunca se había probado de punta a punta: todo se pulió mirando a
 * Competimotor. Al dibujar las piezas con esta marca salieron dos huecos:
 *
 *  · no existía `logo-mundillantas[-blanco].png`, así que el encabezado caía al
 *    logo COMBINADO — Competimotor a la izquierda, lo que Jenny prohibió el
 *    18-nov («esto no puede pasar»);
 *  · el teléfono seguía en `[PENDIENTE] número de WhatsApp de Mundillantas`, y
 *    ese texto salía tal cual en `/privacy` y en el aviso al asesor.
 *
 * Es el espejo de `competimotorMarcaUnica.test.ts`: un cliente de Mundillantas
 * no ve la palabra «Competimotor» ni su local ni su logo en ningún lado.
 */
import { describe, expect, it } from "vitest";

// El perfil se elige al cargar el módulo: las variables van ANTES de los imports.
process.env.NEGOCIO = "mundillantas";
process.env.IDENTIDAD = "mundillantas";
process.env.OPENAI_API_KEY ||= "test";
process.env.WHATSAPP_TOKEN ||= "test";
process.env.WHATSAPP_APP_SECRET ||= "test";
process.env.WHATSAPP_VERIFY_TOKEN ||= "test";
process.env.WHATSAPP_PHONE_ID ||= "test";
process.env.SELLER_PHONE ||= "593000000000";
process.env.DATABASE_URL ||= "postgresql://manue@localhost/postgres";

const { readFileSync } = await import("node:fs");
const path = await import("node:path");
const { negocio, fraseDePresentacion, inicialesDelNegocio } = await import("../src/negocio/index.js");
const { identidadDeLaPieza, identidadDeLaConversacion, faltantesDelPerfil } = await import("../src/negocio/identidad.js");
const { presentacionDeApertura, FIRMA_DE_PRESENTACION } = await import("../src/domain/saludo.js");
const { hayQueElegirLocal } = await import("../src/domain/storeSelection.js");
const { buildStoreChoiceBlocks } = await import("../src/services/quoteMessages.js");
const quotePdf = await import("../src/services/quotePdf.js");
const { nombreDelResponsable, renderPrivacidad } = await import("../src/server/privacidad.js");
const { CORE_PLAYBOOK, COMPACT_PLAYBOOK } = await import("../src/agent/compactPlaybook.js");
const { INSTRUCCIONES } = await import("../src/services/guardian.js");
const { buildSystemPrompt } = await import("../src/agent/prompts.js");
const { depotLogo } = await import("../src/render/assets.js");
const { PREFIJO_CUPON } = await import("../src/domain/coupons.js");
const { business } = await import("../src/config.js");
const { sinTelefonoPropio } = await import("../src/domain/candadosDeTexto.js");

const ASSETS = path.join(import.meta.dirname, "..", "assets", "mundillantas");
const comoDataUri = (archivo: string) =>
  `data:image/png;base64,${readFileSync(path.join(ASSETS, archivo)).toString("base64")}`;
/** El texto sin las imágenes incrustadas: una base64 no es algo que el cliente lea. */
const sinImagenes = (texto: string) => texto.replace(/data:image\/[a-z]+;base64,[A-Za-z0-9+/=]+/g, "");

const MAPS_FALKEN = "https://maps.app.goo.gl/swNHGotRKPLJn3LZA";
const MAPS_COMPETIMOTOR = "https://maps.app.goo.gl/QTFCzK2KDRXULRwz7";

describe("Mundillantas · el saludo", () => {
  it("se presenta solo como Mundillantas", () => {
    // Checklist v3 (24-dic-2026): una línea, con la hora de Ecuador.
    expect(presentacionDeApertura("Carlos", { ahora: new Date("2026-12-24T14:00:00Z"), version: 0 })).toBe(
      "Hola, Carlos, buenos días 👋 Le saluda el asistente de Mundillantas.",
    );
    expect(FIRMA_DE_PRESENTACION).toBe("Soy el asistente de Mundillantas");
    expect(fraseDePresentacion(negocio)).toBe("Mundillantas");
  });

  it("el prompt del vendedor y el del guardián no nombran a Competimotor", () => {
    for (const texto of [CORE_PLAYBOOK, COMPACT_PLAYBOOK, INSTRUCCIONES, buildSystemPrompt()]) {
      expect(texto).not.toMatch(/competi\s*motor/i);
    }
  });

  // El nombre del vendedor sigue `[PENDIENTE]`: no entra al prompt (antes el
  // modelo leía «Eres [PENDIENTE] nombre del vendedor, el asistente…»).
  it("ningún prompt lleva un [PENDIENTE], y el vendedor sin nombre es «el asistente»", () => {
    for (const texto of [CORE_PLAYBOOK, COMPACT_PLAYBOOK, buildSystemPrompt()]) {
      expect(texto).not.toContain("[PENDIENTE]");
    }
    expect(buildSystemPrompt()).toContain("Eres el asistente de ventas por WhatsApp de Mundillantas, una llantera en Santo Domingo.");
  });

  it("el prompt lista SUS 2 locales y dice «los mapas de los locales»", () => {
    const prompt = buildSystemPrompt();
    expect(prompt).toContain("Locales disponibles:\n- Mundillantas Falken\n- Mundillantas Kenda\n");
    expect(prompt).toContain("la ubicación se manda con los mapas de los locales");
  });
});

describe("Mundillantas · su número de WhatsApp (conectado el 3-dic-2026)", () => {
  it("el perfil trae el +593 96 983 7513, no un pendiente ni el de Competimotor", () => {
    expect(negocio.telefono).toBe("+593 96 983 7513");
    expect(business.phone).toBe("+593 96 983 7513");
    expect(faltantesDelPerfil(negocio)).not.toContain("teléfono");
  });

  it("la página /privacy la firma Mundillantas con su número, sin [PENDIENTE]", () => {
    expect(nombreDelResponsable(negocio)).toBe("Mundillantas");
    const plantilla = readFileSync(path.join(import.meta.dirname, "..", "site", "privacy.html"), "utf8");
    const pagina = renderPrivacidad(plantilla, negocio);
    expect(pagina).toContain("Mundillantas");
    expect(pagina).toContain("+593 96 983 7513");
    expect(pagina).toContain("+593969837513");
    expect(pagina).not.toContain("[PENDIENTE]");
    expect(pagina).not.toMatch(/competi\s*motor|depot/i);
    expect(pagina).not.toContain("98 548 7924");
  });

  it("el candado «teléfono propio» reconoce el número de Mundillantas", () => {
    // El cliente YA escribe a ese número: el bot no se lo dicta «para llamar».
    const { quitado } = sinTelefonoPropio("Puede llamarnos al 096 983 7513 para coordinar.", business.phone);
    expect(quitado).toBe(true);
  });
});

describe("Mundillantas · nada de lo que sale al cliente nombra a Competimotor", () => {
  it("ni locales, ni piezas, ni identidades, ni teléfono", () => {
    const {
      id: _id, palabrasDeLugarPropias: _palabras, pendientesNumericos: _pendientes, marcasHermanas: _hermanas,
      ...loQueVeElCliente
    } = negocio;
    const texto = JSON.stringify(loQueVeElCliente, (_k, v) => (v instanceof RegExp ? v.source : v));
    expect(texto).not.toMatch(/competi/i);
    expect(texto).not.toContain("98 548 7924");
    expect(texto).not.toContain(MAPS_COMPETIMOTOR);
    expect(negocio.marcasHermanas).toEqual(["Competimotor"]);
  });

  it("sus 2 locales, con la dirección que dio Jenny y el mapa de cada uno", () => {
    expect(negocio.locales.map((l) => l.nombre)).toEqual(["Mundillantas Falken", "Mundillantas Kenda"]);
    expect(negocio.locales[0].direccion).toBe("Vía Quevedo km 2 y Manuel Borrero, margen derecho, Santo Domingo");
    expect(negocio.locales[0].mapsUrl).toBe(MAPS_FALKEN);
    expect(negocio.locales[1].direccion).toBe("Vía Quevedo km 1½, a una cuadra del Banco Pichincha, margen derecho, Santo Domingo");
    // 5-dic: Kenda (local Tsáchila) ya tiene su ficha de Maps; nunca el link de otro local.
    expect(negocio.locales[1].mapsUrl).toBe("https://maps.app.goo.gl/ebiDSMGBpNST35KH8");
    expect(negocio.locales[1].mapsUrl).not.toBe(MAPS_FALKEN);
  });

  it("con dos locales SÍ se pregunta a cuál, y el cierre trae los dos mapas y ninguno de Competimotor", () => {
    expect(hayQueElegirLocal).toBe(true);
    const { ubicaciones, pregunta } = buildStoreChoiceBlocks();
    expect(ubicaciones.split("\n")).toHaveLength(3);
    expect(ubicaciones).toContain(`📍 *Mundillantas Falken* (Vía Quevedo km 2 y Manuel Borrero): ${MAPS_FALKEN}`);
    expect(ubicaciones).toContain("📍 *Mundillantas Kenda* (Vía Quevedo km 1½, a una cuadra del Banco Pichincha): https://maps.app.goo.gl/ebiDSMGBpNST35KH8");
    expect(pregunta).toBe("¿A cuál local le queda mejor ir, *Mundillantas Falken* o *Mundillantas Kenda*? 📍");
    expect(`${ubicaciones}\n${pregunta}`).not.toMatch(/competi|juan le[oó]n mera/i);
    expect(`${ubicaciones}\n${pregunta}`).not.toContain(MAPS_COMPETIMOTOR);
    expect(`${ubicaciones}\n${pregunta}`).not.toContain("[PENDIENTE]");
  });

  it("el cupón lleva las iniciales de Mundillantas", () => {
    expect(inicialesDelNegocio(negocio)).toBe("MU");
    expect(PREFIJO_CUPON).toBe("MU-");
  });
});

describe("Mundillantas · el logo es el suyo, no el combinado", () => {
  it("la pieza se dibuja con la identidad de Mundillantas aun sin local elegido", () => {
    expect(identidadDeLaPieza(negocio, null)).toBe("mundillantas");
    // Un chat viejo que quedó con el local de la otra marca no cambia la marca.
    expect(identidadDeLaPieza(negocio, "Competimotor")).toBe("mundillantas");
    expect(identidadDeLaConversacion(negocio, "Competimotor").id).toBe("mundillantas");
  });

  it("fondo oscuro: el amarillo de Mundillantas; fondo claro: el azul; nunca el combinado ni el de Competimotor", () => {
    expect(depotLogo("blanco")?.dataUri).toBe(comoDataUri("logo-mundillantas-blanco.png"));
    expect(depotLogo("color")?.dataUri).toBe(comoDataUri("logo-mundillantas.png"));
    for (const variante of ["blanco", "color"] as const) {
      for (const ajeno of ["logo-blanco.png", "logo.png", "logo-competimotor-blanco.png", "logo-competimotor.png"]) {
        expect(depotLogo(variante)?.dataUri).not.toBe(comoDataUri(ajeno));
      }
    }
  });

  it("los dos archivos son la mitad Mundillantas del combinado: mismo alto, sin la mitad de Competimotor", () => {
    for (const archivo of ["logo-mundillantas-blanco.png", "logo-mundillantas.png"]) {
      const png = readFileSync(path.join(ASSETS, archivo));
      const ancho = png.readUInt32BE(16), alto = png.readUInt32BE(20);
      expect(alto).toBe(300);
      // El combinado mide más de 2600 de ancho; la mitad de Mundillantas, ~1000.
      expect(ancho).toBeGreaterThan(900);
      expect(ancho).toBeLessThan(1100);
    }
  });
});

describe("Mundillantas · la cotización (PDF e imagen)", () => {
  it("el PDF de respaldo: logo de Mundillantas y ni una palabra de Competimotor", async () => {
    const quote = quotePdf.buildQuote([{
      code: "KD-KR20", description: "KENDA 205/55R16 KR20", quantity: 4, unitPrice: 80 / 1.15,
      brand: "KENDA", design: "KR20", sizeLabel: "205/55R16",
      listPriceWithTax: 80, salePriceWithTax: 80, availability: "available",
    }], "Carlos", "593");
    const doc = JSON.stringify(await quotePdf.documentoDelPdf(quote));
    expect(doc).toContain(comoDataUri("logo-mundillantas-blanco.png"));
    expect(doc).not.toContain(comoDataUri("logo-blanco.png"));
    expect(doc).not.toContain(comoDataUri("logo-competimotor-blanco.png"));
    expect(sinImagenes(doc)).not.toMatch(/competi/i);
    expect(sinImagenes(doc)).not.toContain("[PENDIENTE]");
  });

  const linea = {
    brand: "KENDA", design: "KR20", sizeLabel: "205/55R16", loadSpeedLabel: "91V", loadSpeedTranslation: null,
    quantity: 4, unitConIva: 80, pvpConIva: null, availability: "available" as const,
    golpesMeses: 12, fabricaAnios: 1, photoUri: "data:image/png;base64,iVBORw0KGgo=",
  };

  it("las tres plantillas: su logo, pie con SUS 2 locales, sin Competimotor, sin «Ahorras $0» y sin pendientes", async () => {
    const { quotePoster, optionsPoster, comparePoster, medidaGuidePoster } = await import("../src/render/depotPosters.js");
    const { quotePosterDiaNoche, optionsPosterDiaNoche } = await import("../src/render/diaNoche.js");
    const { resolveTheme } = await import("../src/render/depotDesign.js");
    const identidad = identidadDeLaPieza(negocio, null);
    const tema = resolveTheme("depotRojo", "exo");
    const fecha = "03 / 12 / 2026";
    const piezas = {
      cotizacionClasica: quotePoster({ number: "COT-1", dateLabel: fecha, identidad, line: linea, subtotal: 278, iva: 42, total: 320 }, tema),
      cotizacionNoche: quotePosterDiaNoche({ number: "COT-1", dateLabel: fecha, identidad, line: linea, total: 320 }, "noche"),
      cotizacionDia: quotePosterDiaNoche({ number: "COT-1", dateLabel: fecha, identidad, line: linea, total: 320 }, "dia"),
      opcionesNoche: optionsPosterDiaNoche({ dateLabel: fecha, sizeLabel: "205/55R16", identidad, lines: [linea, linea], cantidad: 4, medidaConocida: true }, "noche"),
      opcionesClasica: optionsPoster({ dateLabel: fecha, sizeLabel: "205/55R16", identidad, lines: [linea, linea], medidaConocida: true }, tema),
      comparativa: comparePoster({ dateLabel: fecha, sizeLabel: "205/55R16", identidad, lines: [linea, linea] }, tema),
      guiaDeMedida: medidaGuidePoster({ dateLabel: fecha, aroDelCliente: null, identidad }, tema),
    };
    for (const [nombre, pieza] of Object.entries(piezas)) {
      const arbol = JSON.stringify(pieza);
      const texto = sinImagenes(arbol);
      for (const ajeno of ["logo-blanco.png", "logo.png", "logo-competimotor-blanco.png", "logo-competimotor.png"]) {
        expect(arbol, `${nombre} lleva ${ajeno}`).not.toContain(comoDataUri(ajeno));
      }
      expect(texto, nombre).not.toMatch(/competi|juan le[oó]n mera/i);
      expect(texto, nombre).not.toContain("[PENDIENTE]");
      expect(texto, nombre).not.toMatch(/Ahorras?\s*\$\s*0(?:[.,]00)?\b/i);
      // El pie de locales: los dos de Mundillantas.
      expect(texto, nombre).toContain("Mundillantas Falken · Mundillantas Kenda");
    }
    // Sobre negro, el logo amarillo; sobre blanco, el azul.
    expect(JSON.stringify(piezas.cotizacionNoche)).toContain(comoDataUri("logo-mundillantas-blanco.png"));
    expect(JSON.stringify(piezas.opcionesNoche)).toContain(comoDataUri("logo-mundillantas-blanco.png"));
    expect(JSON.stringify(piezas.cotizacionDia)).toContain(comoDataUri("logo-mundillantas.png"));
  });

  it("el respaldo de la cotización nombra «2 locales», los suyos", () => {
    const tarjetas = JSON.stringify(negocio.piezas.respaldo);
    expect(tarjetas).toContain("2 locales");
    expect(tarjetas).toContain("Mundillantas Falken y Mundillantas Kenda, en Santo Domingo");
    expect(tarjetas).not.toMatch(/3 locales|competi/i);
  });
});
