/**
 * SPRINT 3 (auditoría 9-dic-2026), familia «Foto del cliente mal entendida».
 *
 * El cliente MANDA la foto de su llanta y el bot le contesta «La imagen que le
 * mandé arriba es la foto de las llantas 👆 Si desea fotos reales…» (19 veces en
 * Competimotor y 5 en Mundillantas en la ventana, casi todas justo después de
 * una foto DEL CLIENTE). La causa: `index.ts` guarda la foto como el texto
 * «[El cliente mandó una foto. Se lee: …]» y `pideFotos` encontraba ahí la
 * palabra «foto». Mandar una foto es un HECHO del mensaje, no un pedido.
 *
 * Los marcadores de abajo son los que arma `domain/medioDelCliente.ts` (los
 * mismos textos que `index.ts` guardaba antes literalmente), con lo leído de los
 * chats reales: Competimotor 3625 (8-dic 15:22, tres fotos), 2144, Mundillantas 59.
 */
import { describe, expect, it } from "vitest";

process.env.NEGOCIO = "mundillantas";
delete process.env.IDENTIDAD;
process.env.OPENAI_API_KEY ??= "test";
process.env.DATABASE_URL ??= "postgresql://localhost/autoventa_medida_falsa";
process.env.WHATSAPP_TOKEN ??= "test";
process.env.WHATSAPP_APP_SECRET ??= "test";
process.env.WHATSAPP_VERIFY_TOKEN ??= "test";
process.env.WHATSAPP_PHONE_ID ??= "test";

const { pideFotos, hechosDePreguntaDirecta } = await import("../src/domain/preguntaDirecta.js");

// Textos EXACTOS que quedaron en `messages.content` (producción).
const FOTO_3625_1 = "[El cliente mandó una foto. Se lee: 265/70R16 112S (TREADWEAR 500, TRACTION B, TEMPERATURE B)]";
const FOTO_3625_2 = "[El cliente mandó una foto. Se lee: Llanta con marca parcial \"GO...\" (posiblemente Geo), sin medida legible; etiqueta lateral: carga máxima 1120 kg (2470 lbs) a 300 kPa (44 PSI).]";
const FOTO_3625_3 = "[El cliente mandó una foto. Se lee: Llanta marca LIAT (parcial), DOT 1KBJD BK3, con \"RIM 8...\" visible en el costado; la medida completa no se lee.]";
const FOTO_2144 = "[El cliente mandó una foto. Se lee: Medida 235/70R16 106T, marca Stata (M+S).]";
const FOTO_MUNDI_59 = "[El cliente mandó una foto. Se lee: Medida legible: 165/70R13 82H M+S (TUBELESS, Made in China). Marca no visible con claridad.]";
// Las otras formas del marcador (index.ts: foto como documento, foto ilegible, archivo).
const FOTO_DOCUMENTO = "[El cliente mandó una foto (como documento). Se lee: 205/55R16 91V]";
const FOTO_ILEGIBLE = "[El cliente mandó una foto que no se pudo leer. Pídele con amabilidad que escriba lo que dice el costado de la llanta.]";
const DOCUMENTO_ILEGIBLE = "[El cliente mandó una foto como documento y no se pudo leer. Pídele con amabilidad que escriba lo que dice el costado de la llanta.]";
const ARCHIVO = "[El cliente mandó un archivo que el bot no puede abrir. Pídele con amabilidad la medida escrita o una foto del costado de la llanta.]";

describe("A · mandar una foto no es pedir fotos", () => {
  it.each([
    ["3625 foto 1", FOTO_3625_1],
    ["3625 foto 2", FOTO_3625_2],
    ["3625 foto 3", FOTO_3625_3],
    ["2144", FOTO_2144],
    ["Mundillantas 59", FOTO_MUNDI_59],
    ["foto como documento", FOTO_DOCUMENTO],
    ["foto que no se pudo leer", FOTO_ILEGIBLE],
    ["documento que no se pudo leer", DOCUMENTO_ILEGIBLE],
    ["archivo que no se abre", ARCHIVO],
  ])("%s: el marcador del sistema no dispara pideFotos", (_caso, marcador) => {
    expect(pideFotos(marcador)).toBe(false);
  });

  it("3625: las tres fotos agrupadas en un turno (el agrupador junta con \\n)", () => {
    expect(pideFotos([FOTO_3625_1, FOTO_3625_2, FOTO_3625_3].join("\n"))).toBe(false);
  });

  it("el Guardián no recibe «el cliente pidió FOTOS» por un marcador", () => {
    expect(hechosDePreguntaDirecta(FOTO_2144).join(" ")).not.toMatch(/pidió FOTOS/);
    expect(hechosDePreguntaDirecta([FOTO_3625_1, FOTO_3625_2].join("\n")).join(" ")).not.toMatch(/pidió FOTOS/);
  });
});

describe("A · el pedido de fotos con palabras sigue contestándose", () => {
  it.each([
    ["2643", "Envíeme fotos y precios"],
    ["mándeme fotos", "mándeme fotos de la llanta"],
    ["foto real", "tiene foto real?"],
    ["538", "De puede enviar foto de las dos para verlas"],
  ])("%s", (_caso, texto) => {
    expect(pideFotos(texto)).toBe(true);
  });

  it("lo que ESCRIBE junto a la foto (caption) sí cuenta", () => {
    expect(pideFotos(`${FOTO_3625_1}\ntiene foto real de esta?`)).toBe(true);
  });

  it("lo que DICE en un audio sí cuenta", () => {
    expect(pideFotos("[El cliente mandó un audio. Dice: Mándeme unas fotos de las llantas porfa]")).toBe(true);
  });

  it("«le mando la foto del costado» sigue sin dispararla", () => {
    expect(pideFotos("le mando la foto del costado")).toBe(false);
  });

  it("el hecho para el Guardián sigue saliendo con un pedido de verdad", () => {
    expect(hechosDePreguntaDirecta("Envíeme fotos y precios").join(" ")).toMatch(/pidió FOTOS/);
  });
});
