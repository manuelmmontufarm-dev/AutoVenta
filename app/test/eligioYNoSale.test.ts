/**
 * EL CLIENTE ELIGIÓ Y EL BOT COTIZA OTRA COSA, VUELVE A PEDIR PERMISO O NO
 * MANDA NADA (auditoría Competimotor/Mundillantas 9-dic-2026, Sprint 2).
 *
 * Una sola pregunta, «¿qué eligió el cliente?», contestada con HECHOS: la lista
 * tal como se le mostró, la oferta tal como salió, el precio que nombra. Cada
 * caso es un chat real; los textos son los de producción.
 */
import { describe, expect, it } from "vitest";
import { aceptaLaOferta, ofertaEnElTexto, type OfertaLeida } from "../src/domain/ofertaVigente.js";
import { extractTireSizes } from "../src/domain/tireSize.js";
import { marcaElegidaASecas } from "../src/domain/consultaConRespaldo.js";

process.env.OPENAI_API_KEY ||= "test";
process.env.DATABASE_URL ||= "postgresql://manue@localhost/postgres";
const { loQueEligio } = await import("../src/services/cotizarLoElegido.js");

const una = (codigo?: string, extra: Record<string, unknown> = {}): OfertaLeida => ({
  fuente: "hecho", turnosAtras: 0,
  oferta: { tipo: "oferta_de_cotizar", clase: "una", ...(codigo ? { codigo } : {}), ...extra },
});

describe("(a) la oferta guarda la llanta que el TEXTO ofrece, no la que declaró la herramienta", () => {
  const lamina3274 = [
    { codigo: "A0063", marca: "FALKEN", diseno: "ZE914ER", medida: "235/60R16" },
    { codigo: "A0489", marca: "TOWNHALL", diseno: "TH-HT802", medida: "235/60R16" },
  ];

  it("chat 3274: «¿Le cotizo la WANDA WR9001 AT en 235/60R16?» con la Townhall declarada → no queda el código de la Townhall", () => {
    const oferta = ofertaEnElTexto(
      "¿Le cotizo la WANDA WR9001 AT en 235/60R16?",
      lamina3274,
      { tipo: "oferta_de_cotizar", clase: "una", codigo: "A0489", medida: "235/60R16" },
    );
    expect(oferta?.clase).toBe("una");
    expect(oferta?.codigo).not.toBe("A0489");
  });

  it("chat 2683: «¿Le cotizo la *XBRI FORZA HT2*?» con la Maxxis declarada → no queda el código de la Maxxis", () => {
    const oferta = ofertaEnElTexto(
      "¿Le cotizo la *XBRI FORZA HT2*? 😊",
      [{ codigo: "A0373", marca: "MAXXIS", diseno: "AT980 LB", medida: "255/70R16" }],
      { tipo: "oferta_de_cotizar", clase: "una", codigo: "A0373", medida: "255/70R16" },
    );
    expect(oferta?.codigo).not.toBe("A0373");
  });

  it("sano: la declarada sigue mandando cuando el texto nombra ESA llanta (o ninguna)", () => {
    const declarada = { tipo: "oferta_de_cotizar" as const, clase: "una" as const, codigo: "A0489", medida: "235/60R16" };
    expect(ofertaEnElTexto("¿Le cotizo la *TOWNHALL TH-HT802* en *235/60R16*?", lamina3274, declarada)?.codigo).toBe("A0489");
    expect(ofertaEnElTexto("¿Se la cotizo? 😊", lamina3274, declarada)?.codigo).toBe("A0489");
  });
});

describe("(d) la cantidad que la oferta nombró es la que se cotiza (chat 2605)", () => {
  it("«¿Le cotizo 8 llantas KENDA KR29 para que vea el total?» guarda cantidad 8", () => {
    const oferta = ofertaEnElTexto(
      "¿Le cotizo 8 llantas KENDA KR29 para que vea el total?",
      [{ codigo: "A0272", marca: "KENDA", diseno: "KR29", medida: "235/75R15" }],
    );
    expect(oferta?.cantidad).toBe(8);
    expect(oferta?.codigo).toBe("A0272");
  });

  it("sano: «¿Se la cotizo?» no inventa una cantidad", () => {
    expect(ofertaEnElTexto("¿Se la cotizo? 😊", [])?.cantidad).toBeUndefined();
  });
});

describe("(b) un sí con la oferta vigente es un sí", () => {
  it("Mundillantas 281: «Esa son» a «¿Le cotizo la TOWNHALL TH-93 en 195/55R15?»", () => {
    expect(aceptaLaOferta(una("A0479"), "Esa son")).toBe(true);
  });
  it("Mundillantas 281: «Si» + «Cuánto salen» (agrupados) a «¿Se la cotizo?»", () => {
    expect(aceptaLaOferta(una("A0479"), "Si\nCuánto salen")).toBe(true);
  });
  it("Competimotor 2979: «Si y foto de la llanta» a «¿Se la cotizo?»", () => {
    expect(aceptaLaOferta(una("A0470"), "Si y foto de la llanta")).toBe(true);
  });
  it("sano: «Si, pero tiene en aro 17?» no acepta (pregunta otra cosa)", () => {
    expect(aceptaLaOferta(una("A0470"), "Si, pero tiene en aro 17?")).toBe(false);
  });
  it("sano: «No gracias» y «Muy alto el precio. Gracias» no aceptan", () => {
    expect(aceptaLaOferta(una("A0470"), "No gracias")).toBe(false);
    expect(aceptaLaOferta(una("A0470"), "Muy alto el precio. Gracias")).toBe(false);
  });
});

describe("(b) la medida escrita con «x» es la medida del cliente (chat 3810)", () => {
  it("«205 x55. X16» → 205/55R16", () => {
    expect(extractTireSizes("205 x55. X16")).toEqual([{ width: 205, aspect: 55, rim: 16 }]);
  });
  it("«205x55x16» → 205/55R16", () => {
    expect(extractTireSizes("205x55x16")).toEqual([{ width: 205, aspect: 55, rim: 16 }]);
  });
  it("sano: «31x10.50R15» no se lee como una medida métrica", () => {
    expect(extractTireSizes("31x10.50R15").some((m) => m.width === 31 || m.width === 105)).toBe(false);
  });
});

describe("(b) elegir por el precio que se le mostró (chat 3225)", () => {
  const vitrina = [
    { codigo: "A0553", marca: "WINRUN", diseno: "MAXCLAW A/T", medida: "235/70R16" },
    { codigo: "A0201", marca: "HAIDA", diseno: "HD828", medida: "235/70R16" },
    { codigo: "A0270", marca: "KENDA", diseno: "KR601", medida: "235/70R16" },
    { codigo: "A0080", marca: "FALKEN", diseno: "WILDPEAK A/T 4W", medida: "235/70R16" },
  ];
  const escalones = {
    economica: { codigo: "A0553", nombre: "WINRUN MAXCLAW A/T", precio_con_iva: 110.4 },
    equilibrada: { codigo: "A0270", nombre: "KENDA KR601", precio_con_iva: 192.05 },
    premium: { codigo: "A0080", nombre: "FALKEN WILDPEAK A/T 4W", precio_con_iva: 223.1 },
  };
  const lista = [
    { codigo: "A0553", nombre: "WINRUN MAXCLAW A/T", precio_con_iva: 110.4, efectivo_con_iva: 100.05 },
    { codigo: "A0201", nombre: "HAIDA HD828", precio_con_iva: 133.4 },
    { codigo: "A0270", nombre: "KENDA KR601", precio_con_iva: 192.05 },
    { codigo: "A0080", nombre: "FALKEN WILDPEAK A/T 4W", precio_con_iva: 223.1 },
  ];

  it("«2 necesito de 110.40 dónde es ? Sector norte de Quito» → la WINRUN", () => {
    const elegido = loQueEligio(
      "2 necesito de  110.40  dónde es ? Sector norte de Quito", "¿Con cuál se queda?", null, vitrina, escalones, 0, null, lista,
    );
    expect(elegido && "codigo" in elegido ? elegido.codigo : null).toBe("A0553");
  });

  it("sano: un precio que no es de ninguna opción no elige", () => {
    expect(loQueEligio("me dejan a 100?", "¿Con cuál se queda?", null, vitrina, escalones, 0, null, lista)).toBeNull();
  });
});

describe("(a) nombrar la marca con «me gusta» elige (chat 2934)", () => {
  it("«La Kenda me gustan» → KENDA", () => {
    expect(marcaElegidaASecas("La Kenda me gustan")).toBe("KENDA");
  });
  it("sano: «mis winrun rozan» no elige", () => {
    expect(marcaElegidaASecas("mis winrun rozan")).toBeNull();
  });
});
