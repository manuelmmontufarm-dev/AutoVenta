/**
 * CHECKLIST V3 DE DEPOT — SPRINT 5, «SALUDO Y MEDIDAS» (R-20 … R-26).
 *
 * PDF de Joaquín del 22-dic-2026 y reunión Manuel–Joaquín del 24-dic: el bot
 * «se siente demasiado bloque, demasiado párrafo» y tiene que contestar
 * distinto cuando el cliente ya manda la medida en el primer mensaje.
 *
 * Todo lo de acá es puro (sin base ni modelo): son las piezas que deciden el
 * texto. Lo que pasa con el bot entero está en el guion del simulador
 * `scripts/sim/escenarios-checklist-v3-saludo.mjs`.
 */
import { beforeAll, describe, expect, it } from "vitest";
import { negocio, fraseDePresentacion } from "../src/negocio/index.js";
import {
  cabeceraDePrimerContacto,
  contieneElPedidoDeMedida,
  firstContactReply,
  introDeOpciones,
  isGenericFirstContact,
  medidaMetricaIncompleta,
  medidaSolaDelPrimerMensaje,
  pedidoDeMedidaDelPrimerContacto,
  PREGUNTA_DEL_CARRO,
  preguntaDeMedidaIncompleta,
  SALUDO_AL_QUE_VUELVE,
  sinElPedidoDeMedida,
  sinStockConTallaDeAlLado,
  sinStockPreguntaElCarro,
  yaHabiaEscritoAntes,
} from "../src/domain/firstContact.js";
import { conPresentacion, ES_PRESENTACION_DEL_NEGOCIO, presentacionDeApertura } from "../src/domain/saludo.js";
import { cabeceraDelSaludo, saludoDeLaHora, VERSIONES_DEL_SALUDO } from "../src/domain/saludoDelDia.js";
import { MENSAJE_DE_REINICIO } from "../src/domain/reinicio.js";
import { medidaCanonica } from "../src/domain/tireSize.js";
import { preguntaSiEsUnBot, respuestaDeQueEsUnBot } from "../src/domain/esUnBot.js";
import { pideUnAsesor } from "../src/domain/pideAsesor.js";
import { ultimoDigito, varianteDelTelefono } from "../src/domain/varianteAB.js";
import { esEquivalente, queCambiaConLaEquivalente, tallaDeAlLado } from "../src/domain/equivalencia.js";
import { PREGUNTA_DE_LOCAL, hayQueElegirLocal } from "../src/domain/storeSelection.js";

// Estos tres leen la configuración al cargarse: se importan con el entorno puesto.
let BLOCK_SEPARATOR: typeof import("../src/services/quoteMessages.js").BLOCK_SEPARATOR;
let buildStoreChoiceBlocks: typeof import("../src/services/quoteMessages.js").buildStoreChoiceBlocks;
let buildVisitPlanQuestion: typeof import("../src/services/quoteMessages.js").buildVisitPlanQuestion;
let cierreCortoDeLaCotizacion: typeof import("../src/services/quoteMessages.js").cierreCortoDeLaCotizacion;
let candidatasDeLaMedidaIncompleta: typeof import("../src/services/primerMensajeConMedida.js").candidatasDeLaMedidaIncompleta;
let tresParaLaLamina: typeof import("../src/services/primerMensajeConMedida.js").tresParaLaLamina;
let MINUTOS_ENTRE_RESPUESTAS: number;
let puedeResponderLaLlamada: typeof import("../src/wa/llamadas.js").puedeResponderLaLlamada;
let respuestaALaLlamada: typeof import("../src/wa/llamadas.js").respuestaALaLlamada;

beforeAll(async () => {
  process.env.WHATSAPP_TOKEN ||= "test";
  process.env.WHATSAPP_APP_SECRET ||= "test";
  process.env.WHATSAPP_VERIFY_TOKEN ||= "test";
  process.env.WHATSAPP_PHONE_ID ||= "test";
  process.env.SELLER_PHONE ||= "593000000000";
  process.env.OPENAI_API_KEY ||= "test";
  process.env.DATABASE_URL ||= "postgres://test:test@localhost/test";
  process.env.ADMIN_KEY ||= "test";
  process.env.OWNER_KEY ||= "test";
  ({ BLOCK_SEPARATOR, buildStoreChoiceBlocks, buildVisitPlanQuestion, cierreCortoDeLaCotizacion } =
    await import("../src/services/quoteMessages.js"));
  ({ candidatasDeLaMedidaIncompleta, tresParaLaLamina } = await import("../src/services/primerMensajeConMedida.js"));
  ({ MINUTOS_ENTRE_RESPUESTAS, puedeResponderLaLlamada, respuestaALaLlamada } = await import("../src/wa/llamadas.js"));
});

/** Una hora de Ecuador (UTC−5) como instante. */
const enEcuador = (hora: number, minuto = 0) => new Date(Date.UTC(2026, 11, 24, hora + 5, minuto));
const sinTildes = (t: string) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
const VENDEDOR = negocio.vendedor.nombre;
const NEGOCIO = fraseDePresentacion(negocio);
const PEDIDO = "¿Qué medida de llanta busca? Si no la sabe, mándeme una foto del costado de la llanta o dígame qué carro tiene y yo le ayudo.";

describe("R-20 · el saludo es UN mensaje, con la hora de Ecuador y tres versiones", () => {
  it("el texto modelo, con el vendedor y el negocio del perfil", () => {
    expect(firstContactReply({ ahora: enEcuador(9), version: 0 })).toBe(
      `Hola, buenos días 👋 Le saluda ${VENDEDOR}, de ${NEGOCIO}. ${PEDIDO}`,
    );
  });

  it("es una sola línea: sin saltos ni bloques", () => {
    for (let version = 0; version < VERSIONES_DEL_SALUDO; version++) {
      const saludo = firstContactReply({ ahora: enEcuador(15), version });
      expect(saludo).not.toContain("\n");
      expect(saludo).not.toContain("---");
    }
  });

  it("ya no trae el párrafo «Le cotizo al instante…» ni «Ej: 225/65R17»", () => {
    const saludo = firstContactReply({ ahora: enEcuador(9) });
    expect(saludo).not.toMatch(/cotizo al instante|comparo modelos|Ej: 225\/65R17/);
    expect(presentacionDeApertura("Cliente", { ahora: enEcuador(9) })).not.toMatch(/cotizo al instante/);
  });

  it.each([
    [5, "buenos días"], [11, "buenos días"], [12, "buenas tardes"], [18, "buenas tardes"],
    [19, "buenas noches"], [23, "buenas noches"], [0, "buenas noches"], [4, "buenas noches"],
  ])("a las %i:00 de Ecuador saluda «%s»", (hora, esperado) => {
    expect(saludoDeLaHora(enEcuador(hora))).toBe(esperado);
    expect(firstContactReply({ ahora: enEcuador(hora), version: 0 }).toLowerCase()).toContain(esperado);
  });

  it("la hora es la de Ecuador, no la del servidor (UTC)", () => {
    // 01:30 UTC del 25 son las 20:30 del 24 en Quito: noche, no «buenos días».
    expect(saludoDeLaHora(new Date("2026-12-25T01:30:00Z"))).toBe("buenas noches");
    // 13:00 UTC son las 08:00 en Quito.
    expect(saludoDeLaHora(new Date("2026-12-24T13:00:00Z"))).toBe("buenos días");
  });

  it("ninguna versión trae un signo de pregunta: la única pregunta del turno es la del final", () => {
    for (const version of [0, 1, 2]) {
      for (const quien of [undefined, "Carlos"]) {
        const cabecera = cabeceraDelSaludo({ ahora: new Date("2026-12-24T14:00:00Z"), firma: "Le saluda Martín, de Depot Tire", version, quien });
        expect(cabecera, cabecera).not.toMatch(/[¿?]/);
        expect(cabecera, cabecera).toMatch(/👋 Le saluda Martín, de Depot Tire\.$/);
      }
    }
  });

  it("rotan tres versiones distintas y la cuarta vuelve a la primera", () => {
    const ahora = enEcuador(10);
    const versiones = [0, 1, 2].map((version) => cabeceraDePrimerContacto({ ahora, version }));
    expect(new Set(versiones).size).toBe(3);
    expect(cabeceraDePrimerContacto({ ahora, version: 3 })).toBe(versiones[0]);
    // Cualquier entero sirve de semilla (id de conversación + ciclo).
    expect(cabeceraDePrimerContacto({ ahora, version: 40_017 })).toBe(versiones[40_017 % 3]);
  });

  it("las tres dicen quién habla, con el nombre del perfil, y cuentan como «ya se presentó»", () => {
    for (let version = 0; version < VERSIONES_DEL_SALUDO; version++) {
      const cabecera = cabeceraDePrimerContacto({ ahora: enEcuador(16), version });
      expect(cabecera).toContain(NEGOCIO);
      expect(ES_PRESENTACION_DEL_NEGOCIO.test(sinTildes(cabecera))).toBe(true);
      // El candado del envío no le antepone otra presentación encima.
      expect(conPresentacion(`${cabecera} ${PEDIDO}`, "Cliente")).toBe(`${cabecera} ${PEDIDO}`);
    }
  });

  it("la presentación de apertura (cuando el turno sigue con otra cosa) es la misma línea, con el nombre del cliente si es de pila", () => {
    expect(presentacionDeApertura("Juan Pérez", { ahora: enEcuador(9), version: 0 }))
      .toBe(`Hola, Juan, buenos días 👋 Le saluda ${VENDEDOR}, de ${NEGOCIO}.`);
    expect(presentacionDeApertura("LLANTAS S.A.", { ahora: enEcuador(20), version: 0 }))
      .toBe(`Hola, buenas noches 👋 Le saluda ${VENDEDOR}, de ${NEGOCIO}.`);
  });

  it("el pedido de medida es UNA pregunta con las otras dos puertas a la vista", () => {
    expect(pedidoDeMedidaDelPrimerContacto()).toBe(PEDIDO);
    expect(PEDIDO.match(/\?/g)).toHaveLength(1);
    expect(PEDIDO).toMatch(/foto del costado/);
    expect(PEDIDO).toMatch(/qué carro tiene/);
  });

  it("si el cliente ya escribió otra cosa, el pedido se calla y queda el saludo", () => {
    const saludo = firstContactReply({ ahora: enEcuador(9), version: 0 });
    expect(contieneElPedidoDeMedida(saludo)).toBe(true);
    expect(sinElPedidoDeMedida(saludo)).toBe(`Hola, buenos días 👋 Le saluda ${VENDEDOR}, de ${NEGOCIO}.`);
    expect(sinElPedidoDeMedida(PEDIDO)).toBe("");
    expect(contieneElPedidoDeMedida("Hola, ¿qué tal?")).toBe(false);
  });

  it("la firma sale por parámetro: otro negocio, otro saludo (nada de Depot fijo)", () => {
    expect(cabeceraDelSaludo({ ahora: enEcuador(9), firma: "Le saluda Ana, de Llantas Ejemplo" }))
      .toBe("Hola, buenos días 👋 Le saluda Ana, de Llantas Ejemplo.");
  });
});

describe("R-21 · quien ya había escrito no recibe la presentación otra vez", () => {
  it("el texto", () => {
    expect(SALUDO_AL_QUE_VUELVE).toBe("Hola, qué gusto saludarle de nuevo. ¿Sigue buscando llantas o necesita otra medida?");
  });

  it("no nombra al vendedor ni al negocio: no es una presentación", () => {
    expect(SALUDO_AL_QUE_VUELVE).not.toContain(NEGOCIO);
    expect(SALUDO_AL_QUE_VUELVE).not.toMatch(/le saluda|soy /i);
  });

  it("el candado del envío no le pega la presentación encima", () => {
    expect(conPresentacion(SALUDO_AL_QUE_VUELVE, "Cliente")).toBe(SALUDO_AL_QUE_VUELVE);
  });

  it("ya había escrito: hubo un saliente en una conversación anterior, aunque sea de hace una semana", () => {
    expect(yaHabiaEscritoAntes({ content: "¿Qué día cree que puede pasar?" })).toBe(true);
    expect(yaHabiaEscritoAntes({ content: null })).toBe(true);
  });

  it("cliente nuevo, o después de un /restart: se presenta", () => {
    expect(yaHabiaEscritoAntes(null)).toBe(false);
    expect(yaHabiaEscritoAntes(undefined)).toBe(false);
    expect(yaHabiaEscritoAntes({ content: MENSAJE_DE_REINICIO })).toBe(false);
  });
});

describe("R-22 · el primer mensaje ya trae la medida", () => {
  it.each([
    ["hola necesito 225/70R16", "225/70R16"],
    ["Hola, buenos días. Precio de llantas 225 70 16", "225/70R16"],
    ["225/70R16", "225/70R16"],
    ["buenas tardes 2257016", "225/70R16"],
    ["hola quiero llantas 205/55 r16 por favor", "205/55R16"],
    ["Hola, tienen la medida 185-65-14?", "185/65R14"],
    ["buenas, cuánto cuestan las llantas 265 70 rin 16", "265/70R16"],
  ])("«%s» → es solo la medida %s", (texto, medida) => {
    expect(medidaSolaDelPrimerMensaje(texto)).toBe(medida);
    // Y por eso mismo NO es un saludo pelado: no recibe el pedido de medida.
    expect(isGenericFirstContact(texto)).toBe(false);
  });

  it.each([
    "hola necesito 4 llantas 225/70R16",          // trae cantidad
    "hola necesito 225/70R16 para una Hilux",     // trae el carro
    "hola 225/70R16 en Kenda",                    // trae marca
    "hola necesito 225/70R16 y 205/55R16",        // dos medidas
    "hola 225/70R16, dónde están ubicados?",      // otra pregunta
    "hola 31x10.5R15",                            // pulgadas: la atiende el vendedor
    "hola 225 r16",                               // sin perfil
    "hola",                                       // sin medida
    "hola 225 70",                                // a medias
  ])("«%s» → no es de esta ruta (la atiende el vendedor u otra ruta)", (texto) => {
    expect(medidaSolaDelPrimerMensaje(texto)).toBeNull();
  });

  it("lo que encabeza la lámina y la ÚNICA pregunta que la cierra", () => {
    expect(introDeOpciones("225/70R16")).toBe("En 225/70R16 tengo estas opciones:");
    expect(PREGUNTA_DEL_CARRO).toBe("¿Para qué carro es?");
    expect(PREGUNTA_DEL_CARRO.match(/\?/g)).toHaveLength(1);
  });

  it("sin stock y sin talla de al lado: se pregunta el carro", () => {
    expect(sinStockPreguntaElCarro("225/70R16"))
      .toBe("En este momento no tengo 225/70R16. ¿Qué carro tiene? Le reviso si hay otra medida que le quede bien.");
  });

  it("la lámina lleva hasta tres: la más barata, la del medio y la más cara", () => {
    const p = (code: string, precio: number) => ({ code, precio });
    expect(tresParaLaLamina([p("c", 90), p("a", 50), p("e", 140), p("b", 70), p("d", 110)]).map((i) => i.code)).toEqual(["a", "c", "e"]);
    expect(tresParaLaLamina([p("b", 70), p("a", 50)]).map((i) => i.code)).toEqual(["a", "b"]);
    expect(tresParaLaLamina([])).toEqual([]);
  });

  describe("la medida a medias («225 70»)", () => {
    it.each([
      ["225 70", { ancho: 225, perfil: 70 }],
      ["hola 225/70", { ancho: 225, perfil: 70 }],
      ["Buenas, llantas 205x55", { ancho: 205, perfil: 55 }],
      ["hola necesito precio de 265-65", { ancho: 265, perfil: 65 }],
    ])("«%s» → falta el aro", (texto, esperado) => {
      expect(medidaMetricaIncompleta(texto)).toEqual(esperado);
    });

    it.each([
      "225/70R16",               // completa
      "hola 225 70 para Hilux",  // trae el carro: el vendedor
      "150 80",                  // un ancho que no existe (terminan en 5): es plata
      "225 16",                  // eso no es un perfil
      "hola",
      "tengo 80 dólares",
      "2 llantas",
    ])("«%s» → no es una medida a medias", (texto) => {
      expect(medidaMetricaIncompleta(texto)).toBeNull();
    });

    it("pregunta cuál de las dos que sí hay en el catálogo", () => {
      expect(preguntaDeMedidaIncompleta({ ancho: 225, perfil: 70 }, ["225/70R15", "225/70R16"]))
        .toBe("Me falta un numerito de la medida. ¿Es 225/70R15 o 225/70R16? Si prefiere, mándeme una foto del costado de la llanta.");
      expect(preguntaDeMedidaIncompleta({ ancho: 225, perfil: 70 }, ["225/70R16"]))
        .toBe("Me falta un numerito de la medida. ¿Es 225/70R16? Si prefiere, mándeme una foto del costado de la llanta.");
    });

    it("sin ninguna en el catálogo no inventa medidas: dice qué número falta", () => {
      const pregunta = preguntaDeMedidaIncompleta({ ancho: 225, perfil: 70 }, []);
      expect(pregunta).toMatch(/^Me falta un numerito de la medida/);
      expect(pregunta).toMatch(/aro/);
      expect(pregunta).not.toMatch(/R1\d/);
    });

    it("las candidatas salen del catálogo: solo con stock, las de más stock, en orden de aro", () => {
      const catalogo = [
        { sizeLabel: "225/70R16", stock: 12 },
        { sizeLabel: "LT225/70R16", stock: 4 },
        { sizeLabel: "225/70R15", stock: 6 },
        { sizeLabel: "225/70R17", stock: 0 },   // agotada: no se ofrece
        { sizeLabel: "225/70R14", stock: 1 },   // la de menos stock queda fuera
        { sizeLabel: "225/65R17", stock: 20 },  // otro perfil
        { sizeLabel: null, stock: 9 },
      ];
      expect(candidatasDeLaMedidaIncompleta({ ancho: 225, perfil: 70 }, catalogo)).toEqual(["225/70R15", "225/70R16"]);
      expect(candidatasDeLaMedidaIncompleta({ ancho: 195, perfil: 50 }, catalogo)).toEqual([]);
    });
  });
});

describe("R-23 · entiende la medida como la escriban, y dice la verdad si le preguntan si es un bot", () => {
  it.each([
    "225/70R16", "225 70 16", "225-70-16", "225/70 r16", "225 70 r 16", "2257016", "225.70.16",
    "225x70x16", "225/70/16", "llantas 225 70 rin 16", "medida 225 70 aro 16", "225/70zr16",
    "225 / 70 R 16", "P225/70R16", "hola necesito 225/70R16",
  ])("«%s» → 225/70R16", (texto) => {
    expect(medidaCanonica(texto)).toBe("225/70R16");
  });

  it.each([
    "¿eres un bot?", "es un robot?", "Hablo con un bot o con una persona?", "esto es una máquina",
    "eres una inteligencia artificial?", "bot o persona?", "Estoy hablando con un robot?",
  ])("«%s» → pregunta si es un bot", (texto) => {
    expect(preguntaSiEsUnBot(texto)).toBe(true);
  });

  it.each(["hola necesito 225/70R16", "es un carro pequeño", "quiero un asesor", "es para una robotina"])(
    "«%s» → no pregunta por el bot", (texto) => {
      expect(preguntaSiEsUnBot(texto)).toBe(false);
    },
  );

  it("la respuesta dice que sí es un asistente virtual, del negocio del perfil, y ofrece el asesor", () => {
    const respuesta = respuestaDeQueEsUnBot();
    expect(respuesta).toMatch(/^Sí, soy el asistente virtual de /);
    expect(respuesta).toContain(NEGOCIO);
    expect(respuesta).toMatch(/asesor/);
    expect(respuesta).not.toMatch(/no soy|soy una persona|soy humano/i);
    // Lo que le enseña a escribir de verdad lo pasa al asesor.
    expect(pideUnAsesor("quiero un asesor")).toBe(true);
  });

  it("preguntar si es un bot ya no es pedir un asesor; pedirlo, sí", () => {
    expect(pideUnAsesor("¿eres un bot?")).toBe(false);
    expect(pideUnAsesor("eres un bot? quiero hablar con una persona")).toBe(true);
    expect(pideUnAsesor("no quiero hablar con un robot")).toBe(true);
    expect(pideUnAsesor("¿atiende una persona?")).toBe(true);
  });
});

describe("R-24 · prueba par / impar del mensaje que acompaña la cotización", () => {
  it("par = A (el de siempre), impar = B (el corto)", () => {
    expect(varianteDelTelefono("593998765430")).toBe("A");
    expect(varianteDelTelefono("593998765432")).toBe("A");
    expect(varianteDelTelefono("593998765431")).toBe("B");
    expect(varianteDelTelefono("+593 99 876 5439")).toBe("B");
    expect(ultimoDigito("+593 99 876 5439")).toBe(9);
  });

  it("sin teléfono legible, lo de siempre", () => {
    expect(varianteDelTelefono("")).toBe("A");
    expect(varianteDelTelefono(null)).toBe("A");
    expect(ultimoDigito("sin número")).toBeNull();
  });

  it("los diez dígitos se reparten mitad y mitad", () => {
    const variantes = Array.from({ length: 10 }, (_, d) => varianteDelTelefono(`59399000000${d}`));
    expect(variantes.filter((v) => v === "A")).toHaveLength(5);
    expect(variantes.filter((v) => v === "B")).toHaveLength(5);
  });

  it("el corto es UN solo mensaje, más corto que el de siempre, con la misma pregunta", () => {
    const corto = cierreCortoDeLaCotizacion();
    const deSiempre = buildStoreChoiceBlocks();
    expect(corto).not.toContain(BLOCK_SEPARATOR.trim());
    expect(corto.length).toBeLessThan(`${deSiempre.ubicaciones}${deSiempre.pregunta}`.length);
    expect(corto).not.toMatch(/sin compromiso/);
    if (hayQueElegirLocal) {
      expect(corto).toContain(PREGUNTA_DE_LOCAL);
      expect(deSiempre.pregunta).toContain(PREGUNTA_DE_LOCAL);
    }
    // Los mapas siguen: preguntar a cuál local sin decir dónde quedan deja al cliente sin poder contestar.
    expect(corto).toMatch(/https?:\/\//);
  });

  it("con el local ya elegido pregunta solo el día, sin el motivo del descuento", () => {
    if (!hayQueElegirLocal) return;
    const local = negocio.locales[0].nombreCorto;
    const corto = cierreCortoDeLaCotizacion({ localElegido: local });
    const deSiempre = buildVisitPlanQuestion({
      conDescuentoAutorizado: false, locales: negocio.locales.map((l) => l.nombreCorto), localElegido: local,
    });
    expect(corto).toContain(`¿Qué día cree que puede pasar por *${local}*?`);
    expect(deSiempre).toContain(`¿Qué día cree que puede pasar por *${local}*?`);
    expect(corto).not.toMatch(/Con ese dato/);
    expect(corto.length).toBeLessThan(deSiempre.length);
  });
});

describe("R-25 · sin stock: la talla de al lado y, en una frase, qué cambia", () => {
  it("una más ancha", () => {
    expect(queCambiaConLaEquivalente("225/70R16", "235/70R16")).toBe("es 1 cm más ancha y 1,4 cm más alta; va en el mismo aro 16");
  });

  it("una más angosta y casi del mismo alto (KR608 245/70R16 por 265/65R16, V3a del 28-sep)", () => {
    expect(queCambiaConLaEquivalente("265/65R16", "245/70R16")).toBe("es 2 cm más angosta y casi del mismo alto; va en el mismo aro 16");
  });

  it("mismo ancho, otro perfil", () => {
    expect(queCambiaConLaEquivalente("155/70R13", "155/65R13")).toMatch(/^es del mismo ancho y [\d,]+ cm más baja; va en el mismo aro 13$/);
  });

  it("es UNA frase", () => {
    const frase = queCambiaConLaEquivalente("225/70R16", "235/70R16")!;
    expect(frase).not.toMatch(/[.!?]/);
    expect(frase.length).toBeLessThan(90);
  });

  it("de una que NO equivale no explica nada: no se vende como si montara", () => {
    expect(esEquivalente("225/70R16", "215/65R16")).toBe(false);
    expect(queCambiaConLaEquivalente("225/70R16", "215/65R16")).toBeNull();     // −6 % de alto
    expect(queCambiaConLaEquivalente("225/70R16", "225/65R17")).toBeNull();     // otro aro
    expect(queCambiaConLaEquivalente("225/70R16", "175/70R16")).toBeNull();     // 5 cm menos: otro rin
    expect(queCambiaConLaEquivalente("225/70R16", null)).toBeNull();
    expect(queCambiaConLaEquivalente("205R14", "195/60R14")).toBeNull();        // sin perfil no se compara
  });

  it("la talla de al lado es la que más se le parece entre las que montan", () => {
    expect(tallaDeAlLado("265/65R16", ["215/65R16", "245/70R16", "255/70R16"])).toBe("245/70R16");
    expect(tallaDeAlLado("225/70R16", ["215/65R16", "225/65R17"])).toBeNull();
    expect(tallaDeAlLado("225/70R16", [])).toBeNull();
  });

  it("el mensaje: no hay, cuál es la de al lado y qué cambia", () => {
    expect(sinStockConTallaDeAlLado("225/70R16", "235/70R16", queCambiaConLaEquivalente("225/70R16", "235/70R16")!))
      .toBe("En este momento no tengo 225/70R16. La talla de al lado que sí tengo es 235/70R16: es 1 cm más ancha y 1,4 cm más alta; va en el mismo aro 16.");
  });
});

describe("R-26 · llamada entrante al número del bot: se contesta por chat", () => {
  const locales = [
    { nombre: "Depot Tire Cumbayá", nombreCorto: "Cumbayá", telefono: "02 000 0001" },
    { nombre: "Depot Tire Quito Sur", nombreCorto: "Quito Sur", telefono: "02 000 0002" },
  ];

  it("con sucursal elegida: el teléfono de esa", () => {
    const texto = respuestaALaLlamada(locales, "Quito Sur");
    expect(texto).toBe("Le atiendo por aquí, por chat 🙂 Escríbame qué llanta busca y le ayudo. Si prefiere llamar, este es el número de la sucursal Quito Sur: 02 000 0002.");
    expect(respuestaALaLlamada(locales, "Depot Tire Cumbayá")).toContain("Cumbayá: 02 000 0001");
  });

  it("sin sucursal elegida: los de todas", () => {
    const texto = respuestaALaLlamada(locales, null);
    expect(texto).toMatch(/^Le atiendo por aquí, por chat/);
    expect(texto).toContain("Cumbayá 02 000 0001");
    expect(texto).toContain("Quito Sur 02 000 0002");
  });

  it("un local sin teléfono no se nombra; si eligió ese, salen los que sí tienen", () => {
    const texto = respuestaALaLlamada([locales[0], { nombre: "Depot Tire Quito Sur", nombreCorto: "Quito Sur" }], "Quito Sur");
    expect(texto).toContain("Cumbayá: 02 000 0001");
    expect(texto).not.toMatch(/Quito Sur/);
  });

  it("sin ningún teléfono cargado no inventa un número: ofrece al asesor", () => {
    const texto = respuestaALaLlamada([{ nombre: "Local A" }, { nombre: "Local B", telefono: "  " }], "Local A");
    expect(texto).toMatch(/^Le atiendo por aquí, por chat/);
    expect(texto).not.toMatch(/\d/);
    expect(texto).toMatch(/quiero un asesor/);
  });

  it("máximo una respuesta cada 30 minutos por cliente", () => {
    const ahora = new Date("2026-12-24T15:00:00Z");
    expect(MINUTOS_ENTRE_RESPUESTAS).toBe(30);
    expect(puedeResponderLaLlamada(null, ahora)).toBe(true);
    expect(puedeResponderLaLlamada(new Date("2026-12-24T14:59:50Z"), ahora)).toBe(false);  // la misma llamada
    expect(puedeResponderLaLlamada(new Date("2026-12-24T14:31:00Z"), ahora)).toBe(false);  // 29 min
    expect(puedeResponderLaLlamada(new Date("2026-12-24T14:30:00Z"), ahora)).toBe(true);   // 30 min
  });
});
