/**
 * EL PERFIL DE MUNDILLANTAS / COMPETIMOTOR (R-03, R-06, R-07).
 *
 * Corre el bot con `NEGOCIO=mundillantas`: fija que el perfil tenga SOLO lo
 * confirmado en el pitch del 4-nov y en las respuestas de Jenny del 6-nov, que
 * su cupón vaya y vuelva por caja, y —desde el cierre del 18-nov— que el
 * servicio sea SOLO Competimotor: los datos de los tres locales siguen en el
 * perfil del negocio (`MUNDILLANTAS`), pero el perfil vivo es el de una marca.
 */
import { describe, expect, it } from "vitest";

// El perfil se elige al cargar el módulo: la variable va ANTES de los imports,
// que por eso son dinámicos (mismo patrón que perfilDelNegocio.test.ts).
process.env.NEGOCIO = "mundillantas";
process.env.OPENAI_API_KEY ||= "test";
process.env.WHATSAPP_TOKEN ||= "test";
process.env.WHATSAPP_APP_SECRET ||= "test";
process.env.WHATSAPP_VERIFY_TOKEN ||= "test";
process.env.WHATSAPP_PHONE_ID ||= "test";
process.env.DATABASE_URL ||= "postgresql://manue@localhost/postgres";

const { negocio, firmaDePresentacion, inicialesDelNegocio } = await import("../src/negocio/index.js");
const { MUNDILLANTAS } = await import("../src/negocio/negocios/mundillantas.js");
const { identidades, identidadDeLaConversacion } = await import("../src/negocio/identidad.js");
const { FIRMA_DE_PRESENTACION, ES_PRESENTACION_DEL_NEGOCIO, presentacionDeApertura } =
  await import("../src/domain/saludo.js");
const { comproEnOtroLugar } = await import("../src/domain/cierrePerdido.js");
const { localesInventados } = await import("../src/domain/localesInventados.js");
const { PREFIJO_CUPON, generarCodigoCupon, normalizarCodigoCupon } = await import("../src/domain/coupons.js");
const { warrantyForBrand } = await import("../src/services/quoteMessages.js");

describe("Mundillantas · solo lo confirmado", () => {
  it("es el perfil vivo de esta instancia", () => {
    expect(negocio.id).toBe("mundillantas");
    expect(negocio.ciudad).toBe("Santo Domingo");
    expect(negocio.iva).toBe(0.15);
    expect(negocio.moneda).toBe("USD");
  });

  it("lunes a viernes 08:00–18:00, sábado 08:00–16:00, domingo cerrado (Jenny, 8-nov)", () => {
    for (const dia of [1, 2, 3, 4, 5]) expect(negocio.horasPorDia[dia]).toEqual({ open: "08:00", close: "18:00" });
    expect(negocio.horasPorDia[6]).toEqual({ open: "08:00", close: "16:00" });
    expect(negocio.horasPorDia[0]).toBeNull();
  });

  it("el bot usa el número de Competimotor que dio Jenny el 8-nov", () => {
    expect(negocio.telefono).toBe("+593 98 548 7924");
  });

  it("INCLUYE: enllantaje, balanceo y nitrógeno siempre; alineación solo con 4 (8-nov); mantenimiento con 2 o 4 (18-nov)", () => {
    expect(negocio.beneficiosDeArranque).toEqual([
      { text: "Enllantaje, balanceo y nitrógeno" },
      { text: "Alineación (comprando las 4 llantas)", minQuantity: 4 },
      { text: "Mantenimiento cada 10.000 km: rotación, revisión mecánica y nitrógeno (comprando 2 o 4 llantas)", minQuantity: 2 },
    ]);
    expect(negocio.piezas.todasIncluyen.startsWith("[PENDIENTE]")).toBe(false);
  });

  it("dos marcas en el negocio: Mundillantas (2 locales) y Competimotor (1); el servicio es Competimotor", () => {
    expect(identidades(MUNDILLANTAS).map(({ id, nombre, locales }) => ({ id, nombre, locales }))).toEqual([
      { id: "mundillantas", nombre: "Mundillantas", locales: ["matriz", "local2"] },
      { id: "competimotor", nombre: "Competimotor", locales: ["competimotor"] },
    ]);
    expect(MUNDILLANTAS.identidadPorDefecto).toBe("competimotor");
    expect(identidades(negocio)).toEqual([{ id: "competimotor", nombre: "Competimotor", locales: ["competimotor"] }]);
    expect(negocio.presentacion).toEqual({ modo: "fija", identidad: "competimotor" });
    expect(negocio.marcasHermanas).toEqual(["Mundillantas"]);
  });

  it("los tres locales con la dirección que dio Jenny (6-nov) y los pines del 9-nov", () => {
    const por = (slug: string) => MUNDILLANTAS.locales.find((l) => l.slug === slug)!;
    expect(por("matriz").nombre).toBe("Mundillantas Falken");
    expect(por("matriz").direccion).toContain("Vía Quevedo km 2 y Manuel Borrero");
    // Pines y links que mandó Jenny el 9-nov (Google Maps de cada local).
    expect(por("matriz").lat).toBeCloseTo(-0.2617224, 6);
    expect(por("matriz").lng).toBeCloseTo(-79.186715, 6);
    expect(por("matriz").mapsUrl).toBe("https://maps.app.goo.gl/swNHGotRKPLJn3LZA");
    expect(por("local2").nombre).toBe("Mundillantas Kenda");
    // 5-dic: Kenda es el local «Tsáchila»; ficha de Maps (Joaquín, 4-dic) y pin de Carlos.
    expect(por("local2").lat).toBeCloseTo(-0.2592093, 6);
    expect(por("local2").lng).toBeCloseTo(-79.1824536, 6);
    expect(por("local2").mapsUrl).toBe("https://maps.app.goo.gl/ebiDSMGBpNST35KH8");
    expect(por("local2").lat).not.toBeCloseTo(por("matriz").lat, 4);
    expect(por("local2").comoLoNombran.test("voy al local tsachila")).toBe(true);
    expect(por("local2").comoLoNombran.test("mundillantas tsachila")).toBe(true);
    expect(por("local2").comoLoNombran.test("estoy en santo domingo de los tsachilas")).toBe(false);
    expect(por("local2").direccion).toContain("a una cuadra del Banco Pichincha");
    expect(por("competimotor").direccion).toContain("Juan León Mera #834");
    expect(por("competimotor").lat).toBeCloseTo(-0.2595733, 6);
    expect(por("competimotor").lng).toBeCloseTo(-79.1829972, 6);
    expect(por("competimotor").mapsUrl).toBe("https://maps.app.goo.gl/QTFCzK2KDRXULRwz7");
    // Cada local con SU link: nunca el de otro local.
    expect(por("local2").mapsUrl).not.toBe(por("matriz").mapsUrl);
    for (const l of MUNDILLANTAS.locales) expect(l.nombreCorto.length).toBeLessThanOrEqual(20);
    // El servicio de Competimotor solo conoce el suyo.
    expect(negocio.locales.map((l) => l.slug)).toEqual(["competimotor"]);
  });

  it("nombrar una marca de llanta o la Vía Quevedo no elige local", () => {
    const eligen = (texto: string) => MUNDILLANTAS.locales.filter((l) => l.comoLoNombran.test(texto)).map((l) => l.slug);
    for (const texto of ["quiero unas falken", "tiene kenda", "estoy por la via quevedo", "vivo en pichincha"]) {
      expect(eligen(texto)).toEqual([]);
    }
    expect(eligen("voy al de mundillantas falken")).toEqual(["matriz"]);
    expect(eligen("el de manuel borrero")).toEqual(["matriz"]);
    expect(eligen("el mundi kenda")).toEqual(["local2"]);
    expect(eligen("el que esta cerca del banco pichincha")).toEqual(["local2"]);
    expect(eligen("en competimotor")).toEqual(["competimotor"]);
    expect(eligen("juan leon mera")).toEqual(["competimotor"]);
  });

  it("nada inventado: sin sectores, sin facturación, garantías solo de las cuatro marcas que dio Jenny (18-nov)", () => {
    expect(negocio.sectores).toEqual([]);
    expect(negocio.marcas).toEqual(["Kenda", "Falken", "Winrun", "Maxxis"]);
    expect(negocio.facturacion).toBeUndefined();
    expect(negocio.garantias).toEqual({
      default: { golpesMeses: 0, fabricaAnios: 0 },
      Kenda: { golpesMeses: 12, fabricaAnios: 1 },
      Falken: { golpesMeses: 18, fabricaAnios: 1.5 },
      // Seguro contra impacto solo Kenda y Falken (Carlos, 20-nov-2026).
      Winrun: { golpesMeses: 0, fabricaAnios: 0.5 },
      Maxxis: { golpesMeses: 0, fabricaAnios: 1 },
    });
    expect(negocio.vendedor.nombre.startsWith("[PENDIENTE]")).toBe(true);
    expect(negocio.palabrasDeLugarPropias).toEqual(["mundillantas", "mundi", "competimotor"]);
  });
});

describe("Competimotor · cómo se presenta", () => {
  it("solo con su marca (cierre del 18-nov), y sin el nombre pendiente del vendedor", () => {
    expect(FIRMA_DE_PRESENTACION).toBe("Soy el asistente de Competimotor");
    expect(firmaDePresentacion(negocio)).toBe(FIRMA_DE_PRESENTACION);
    // Checklist v3 (24-dic-2026): una línea, con la hora de Ecuador.
    expect(presentacionDeApertura("Jenny", { ahora: new Date("2026-12-24T14:00:00Z"), version: 0 }))
      .toBe("Hola, Jenny, buenos días 👋 Le saluda el asistente de Competimotor.");
  });

  // Checklist v3 (24-dic-2026): el saludo nuevo es de todos, pero el PEDIDO de
  // medida de la apertura corta es el que se midió aquí el 26-nov y no se toca.
  it("el pedido de medida de la apertura corta sigue siendo el medido, en sus dos bloques", async () => {
    const { firstContactReply, pedidoDeMedidaDelPrimerContacto, sinElPedidoDeMedida, contieneElPedidoDeMedida } =
      await import("../src/domain/firstContact.js");
    expect(pedidoDeMedidaDelPrimerContacto()).toBe(
      "Puede mandarme la medida escrita, una foto del costado de la llanta o decirme su vehículo.\n\n¿Qué medida usa? Ej: 225/65R17",
    );
    const bienvenida = firstContactReply({ ahora: new Date("2026-12-24T14:00:00Z"), version: 0 });
    expect(bienvenida).toBe(
      "Hola, buenos días 👋 Le saluda el asistente de Competimotor.\n\n"
      + "Puede mandarme la medida escrita, una foto del costado de la llanta o decirme su vehículo.\n\n¿Qué medida usa? Ej: 225/65R17",
    );
    expect(sinElPedidoDeMedida(bienvenida)).toBe("Hola, buenos días 👋 Le saluda el asistente de Competimotor.");
    // Cada bloque suelto, como los reparte `prepararSalida`.
    expect(sinElPedidoDeMedida("¿Qué medida usa? Ej: 225/65R17")).toBe("");
    expect(contieneElPedidoDeMedida("Puede mandarme la medida escrita, una foto del costado de la llanta o decirme su vehículo.")).toBe(true);
  });

  it("reconoce su presentación, también la combinada de los chats de antes del 18-nov", () => {
    expect(ES_PRESENTACION_DEL_NEGOCIO.test("soy el asistente de competimotor y mundillantas")).toBe(true);
    expect(ES_PRESENTACION_DEL_NEGOCIO.test("soy el asistente de competimotor")).toBe(true);
    // La de Depot no es la suya.
    expect(ES_PRESENTACION_DEL_NEGOCIO.test("soy martin, de depot tire")).toBe(false);
  });
});

describe("Competimotor · los detectores y la marca hermana", () => {
  it("comprar en Competimotor no es una venta perdida; en Mundillantas sí lo es para este bot", () => {
    // Dos marcas que miden sus ventas por separado (acta 18-nov, 04:40).
    expect(comproEnOtroLugar("ya compré en competimotor")).toBe(false);
    expect(comproEnOtroLugar("ya compré aquí en mundillantas")).toBe(true);
    expect(comproEnOtroLugar("ya compré con ustedes")).toBe(false);
    expect(comproEnOtroLugar("ya conseguí aquí en Quevedo")).toBe(true);
    expect(comproEnOtroLugar("ya compre en otro lado")).toBe(true);
  });

  it("un local inventado sale a la luz, y uno de Mundillantas también: este bot no lo tiene", () => {
    const reales = negocio.locales.map((l) => l.nombre);
    expect(localesInventados("Puede pasar por Competimotor Norte", reales)).toContain("Norte");
    expect(localesInventados("Puede pasar por Mundillantas Kenda", reales)).toContain("Mundillantas Kenda");
    expect(localesInventados("o en *Mundillantas Falken*", reales)).toContain("Mundillantas Falken");
    expect(localesInventados("también somos mundillantas", reales)).toContain("mundillantas");
    expect(localesInventados("Puede pasar por Competimotor", reales)).toEqual([]);
  });
});

describe("Mundillantas · un prefijo de cupón por negocio", () => {
  it("las iniciales de la marca del servicio", () => {
    // «Competimotor» (18-nov) → CO. La base de producción tenía 0 cupones al
    // cambiar (consultado el 18-nov), así que no queda ningún CM- huérfano.
    expect(inicialesDelNegocio(negocio)).toBe("CO");
    expect(PREFIJO_CUPON).toBe("CO-");
  });

  it("ida y vuelta por caja, como lo dicte el cliente", () => {
    const codigo = generarCodigoCupon(() => 0.5);
    expect(codigo.startsWith("CO-")).toBe(true);
    expect(normalizarCodigoCupon(codigo)).toBe(codigo);
    const cuerpo = codigo.slice(3);
    expect(normalizarCodigoCupon(`co ${cuerpo.toLowerCase()}`)).toBe(codigo);
    expect(normalizarCodigoCupon(cuerpo)).toBe(codigo);
  });
});

describe("Mundillantas · garantías", () => {
  // Desde el 18-nov las cuatro marcas tienen cifras (ver competimotorRespuestas18nov).
  it("una marca que Jenny no nombró no promete seguro ni años de fábrica", () => {
    for (const marca of ["SAILUN", "TOYO", "HAIDA"]) {
      const g = warrantyForBrand(marca);
      expect(g.roadHazard).toBeNull();
      expect(g.roadHazardMonths).toBeNull();
      expect(g.factory).toBe("Garantía de fábrica por confirmar con el asesor");
    }
  });
});

describe("Competimotor · identidad de la conversación", () => {
  it("siempre Competimotor: con su local, sin local, o con uno viejo de Mundillantas", () => {
    expect(identidadDeLaConversacion(negocio, "Competimotor").nombre).toBe("Competimotor");
    expect(identidadDeLaConversacion(negocio, null).nombre).toBe("Competimotor");
    expect(identidadDeLaConversacion(negocio, "Mundillantas Falken").nombre).toBe("Competimotor");
  });
});
