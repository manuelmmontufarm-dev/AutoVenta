import { describe, expect, it } from "vitest";
import { detectNegativeSentiment, detectOptOut } from "../src/domain/followUps.js";

/**
 * 22-dic-2026, conv 60413 de Depot: «Por favor yo veré cuando pueda ir No
 * insista» → el bot contestó «no le escribo más» y la baja no quedó guardada.
 * Quien pide que no le escriban y sigue recibiendo mensajes es quien bloquea o
 * reporta el número.
 */
describe("pedir que no le escriban más es la baja, se diga como se diga", () => {
  it.each([
    "Por favor yo veré cuando pueda ir No insista",
    "no insistan por favor",
    "No insista con los mensajes",
    "no me sigan escribiendo",
    "No siga insistiendo",
    "no me vuelva a escribir",
    "no me vuelvan a mandar mensajes",
    "no escriban más",
    "ya no me escriba por favor",
    "No me mande más mensajes",
    "no me envíen publicidad",
    "por favor no me manden más",
    "no quiero recibir más mensajes",
    "No deseo más publicidad",
    "deje de mandarme mensajes",
    "dejen de enviar publicidad",
    "borre mi número",
    "elimíneme de su lista",
    "sáqueme de la lista por favor",
    "basta de mensajes",
  ])("«%s»", (texto) => expect(detectOptOut(texto)).toBe(true));

  it.each([
    "no me mande la foto todavía",
    "no me envíe más opciones, me quedo con la Kenda",
    "no me ha enviado la información",
    "no quiero más caras, busco algo económico",
    "no quiero recibir la llanta sin factura",
    "no insista en esa marca, quiero la Falken",
    "no me llame, escríbame por aquí",
    "¿me quita la llanta vieja y me la guarda?",
    "vuelva a mandarme la cotización",
    "disculpe la molestia, ¿tiene 205/55R16?",
    "No necesito más de 2 llantas",
    "saque de la lista la más barata",
    "no me mande más de 2 opciones",
    "ya no me siga cotizando la 195, es 205",
  ])("no es baja: «%s»", (texto) => expect(detectOptOut(texto)).toBe(false));

  it("«no insistas» sigue contando como molestia", () => {
    expect(detectNegativeSentiment("no insistas")).toBe(true);
  });
});
