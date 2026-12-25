import { describe, expect, it } from "vitest";
import { conPresentacion, conSaludo, nombreSaludable, yaSaluda } from "../src/domain/saludo.js";

describe("el primer mensaje al cliente siempre saluda", () => {
  it("reconoce los saludos que de verdad usa la gente", () => {
    for (const t of [
      "Hola, ¿en qué le ayudo?",
      "¡Hola! 👋 Soy el asistente de Depot Tire",
      "Buenas, dígame la medida",
      "Buenos días, le cotizo de una",
      "buenas tardes",
      "👋 Hola, ¿qué medida usa?",
      "¡Buenas! Sí le cotizo de una con stock real",
      "Qué tal, ¿qué aro usa?",
      "*Hola* — le paso las opciones",
    ]) {
      expect(yaSaluda(t), t).toBe(true);
    }
  });

  it("no confunde un «buenas» en mitad de la frase con un saludo", () => {
    expect(yaSaluda("Le paso las opciones, todas son muy buenas")).toBe(false);
    expect(yaSaluda("¿Me dice la medida?")).toBe(false);
    expect(yaSaluda("Tenemos llantas en aros del 13 al 22.")).toBe(false);
    expect(yaSaluda("")).toBe(false);
  });

  it("no agrega un segundo saludo si el modelo ya saludó", () => {
    const ya = "¡Hola! 👋 Soy el asistente de Depot Tire. ¿Qué aro usa?";
    expect(conSaludo(ya, "Angel")).toBe(ya);
  });

  it("saluda cuando el modelo arrancó directo con la pregunta", () => {
    // Este es el caso real: el turno abre interrogando en vez de saludando.
    const seco = "¿Me ayuda con la medida completa, por ejemplo 225/65R17?";
    expect(conSaludo(seco, null)).toBe(`¡Hola! 👋\n${seco}`);
  });

  it("usa el nombre cuando el pushname sirve de nombre", () => {
    expect(conSaludo("¿Qué aro usa?", "María Fernanda Pérez")).toBe("¡Hola, María! 👋\n¿Qué aro usa?");
    expect(conSaludo("¿Qué aro usa?", "angel")).toBe("¡Hola, Angel! 👋\n¿Qué aro usa?");
  });

  it("descarta los pushnames que no son nombres", () => {
    // WhatsApp deja poner cualquier cosa; el ticket 2150 venía como
    // «angelbarreiro1986». Saludar con eso se lee peor que no saludar.
    expect(nombreSaludable("angelbarreiro1986")).toBeNull();
    expect(nombreSaludable("593995199290")).toBeNull();
    expect(nombreSaludable("🔥🔥")).toBeNull();
    expect(nombreSaludable("A")).toBeNull();
    expect(nombreSaludable("")).toBeNull();
    expect(nombreSaludable(null)).toBeNull();
    expect(nombreSaludable("Juan")).toBe("Juan");
  });

  it("un texto vacío se queda vacío: no se inventa un mensaje", () => {
    expect(conSaludo("", "Juan")).toBe("");
    expect(conSaludo("   ", "Juan")).toBe("");
  });
});

/*
 * Decisión de Manuel, 31-ago-2026: al abrirse la conversación el bot se
 * presenta SIEMPRE, no manda un «hola» pelado. Y si el cliente ya dio la
 * medida en ese primer mensaje, la presentación encabeza y debajo va la
 * cotización — no se le vuelve a preguntar lo que ya dijo.
 */
describe("la presentación al abrirse la conversación", () => {
  const FIRMA = "Soy Martín, de Depot Tire";

  // Checklist v3 (24-dic-2026, R-20): la presentación es UNA línea, con buenos
  // días / tardes / noches de Ecuador y «Le saluda Martín, de Depot Tire»; ya no
  // lleva el párrafo «Le cotizo al instante con stock y precios reales…».
  const SALUDO_DE_HOY = /^(?:Hola(?:, \p{L}+)?, (?:muy )?(?:buenos días|buenas tardes|buenas noches)|(?:Buenos días|Buenas tardes|Buenas noches)(?:, \p{L}+)?) 👋/u;

  it("se presenta y debajo deja lo que el turno traía", () => {
    const salida = conPresentacion("En *195/55R16* tengo estas 3 opciones disponibles.", null);
    expect(salida).toMatch(SALUDO_DE_HOY);
    expect(salida).toContain("Le saluda Martín, de Depot Tire.");
    expect(salida).not.toContain("stock y precios reales");
    expect(salida).toContain("En *195/55R16* tengo estas 3 opciones disponibles.");
  });

  it("usa el nombre cuando el pushname sirve", () => {
    expect(conPresentacion("¿Qué aro usa?", "María Fernanda Pérez"))
      .toMatch(/^Hola, María, (?:buenos días|buenas tardes|buenas noches) 👋 Le saluda Martín, de Depot Tire\./);
  });

  it("la firma nueva también cuenta como presentación: no se antepone otra", () => {
    const ya = "Hola, buenos días 👋 Le saluda Martín, de Depot Tire. ¿Qué medida de llanta busca?";
    expect(conPresentacion(ya, "Angel")).toBe(ya);
  });

  it("no se presenta dos veces", () => {
    const ya = `¡Hola! 👋 ${FIRMA}. Le cotizo al instante.`;
    expect(conPresentacion(ya, "Angel")).toBe(ya);
  });

  it("le quita al modelo su «hola» suelto para no tartamudear", () => {
    const salida = conPresentacion("¡Hola, Manuel! 👋 ¿Qué medida necesita?", "Manuel");
    expect(salida).toMatch(/^Hola, Manuel, (?:buenos días|buenas tardes|buenas noches) 👋 Le saluda Martín, de Depot Tire\.\n\n¿Qué medida necesita\?$/);
    // Una sola vez, no dos.
    expect(salida.match(/Hola/g)).toHaveLength(1);
  });

  it("si el turno era solo un saludo, queda la presentación sola", () => {
    expect(conPresentacion("Hola 👋", null))
      .toMatch(/^Hola, (?:buenos días|buenas tardes|buenas noches) 👋 Le saluda Martín, de Depot Tire\.$/);
  });

  it("un texto vacío se queda vacío", () => {
    expect(conPresentacion("", "Juan")).toBe("");
    expect(conPresentacion("   ", "Juan")).toBe("");
  });
});

// 18-sep: el bot se presenta como Martín (Joaquín, 14-sep). La firma anterior
// sigue en el historial de los chats abiertos y tiene que seguir contando como
// presentación: si no, el «Ok» al saludo viejo volvería a leerse como un sí.
describe("la firma anterior sigue siendo una presentación", () => {
  it("no se antepone otra presentación a un texto que ya trae la vieja", async () => {
    const { conPresentacion } = await import("../src/domain/saludo.js");
    const vieja = "¡Hola! 👋 Soy el asistente de Depot Tire. ¿Qué medida usa?";
    expect(conPresentacion(vieja, null)).toBe(vieja);
  });
  it("un «Ok» al saludo —nuevo o viejo— no es aceptar una cotización", async () => {
    const { ofertaDeCotizacionAceptada } = await import("../src/domain/ofertaAceptada.js");
    for (const firma of ["Soy Martín, de Depot Tire", "Soy el asistente de Depot Tire"]) {
      expect(ofertaDeCotizacionAceptada(
        `¡Hola! 👋 ${firma}. Le cotizo al instante con stock y precios reales, comparo modelos y le armo su cotización para tienda.`,
        "Ok",
      )).toBe(false);
    }
  });
});

