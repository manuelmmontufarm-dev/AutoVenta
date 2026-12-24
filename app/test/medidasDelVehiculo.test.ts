import { describe, expect, it } from "vitest";
import { medidasDelVehiculoEnTexto, preguntaLaMedidaDeSuCarro } from "../src/domain/medidasDelVehiculo.js";
import { lookupFitment } from "../src/domain/fitment.js";

const TUCSON = "tengo un hyundai tucson 2021 y no se que medida usa. manejo en ciudad y a veces salgo a lastre, cual me recomienda";

describe("las medidas que puede llevar su carro", () => {
  it.each([
    [TUCSON, "Hyundai Tucson 2021", ["225/60R17", "225/55R18", "235/65R17", "235/60R18"]],
    ["hola que medida de llanta lleva un kia sportage 2020? no tengo idea", "Kia Sportage 2020", ["225/60R17", "245/45R19", "215/70R16"]],
    ["que llanta usa la tucson 2018", "Hyundai Tucson 2018", ["225/60R17", "225/55R18", "245/45R19"]],
    ["yo tengo un chevrolet aveo 2015 y no se la medida, cual le pongo", "Chevrolet Aveo 2015", ["185/60R14", "185/65R14", "195/55R15"]],
    ["tucson 2024 cual le va", "Hyundai Tucson 2024", ["235/65R17", "235/60R18", "235/55R19"]],
  ])("«%s»", (texto, vehiculo, medidas) => {
    expect(medidasDelVehiculoEnTexto(texto)).toEqual({ vehiculo, medidas });
  });
  it.each([
    "tengo un zotye t600 2017 y no se que medida usa",
    "tengo un hyundai tucson y no se que medida usa", // tres generaciones: falta el año
    "manejo en ciudad y a veces salgo a lastre",
    "chevrolet spark 2018 que medida usa", // la ficha es del Spark GT: otro carro
    "quiero una city para ir al rio",
    "",
  ])("sin certeza no dice nada: «%s»", (texto) => expect(medidasDelVehiculoEnTexto(texto)).toBeNull());

  it("la tabla ya no le da a la Tucson 2019 las medidas de la nueva", () => {
    expect(lookupFitment("Hyundai", "Tucson", 2019)?.sizes).toEqual(["225/60R17", "225/55R18", "245/45R19"]);
    expect(lookupFitment("Hyundai", "Tucson", 2023)?.sizes).toEqual(["235/65R17", "235/60R18", "235/55R19"]);
  });

  it("cuándo se contesta", () => {
    expect(preguntaLaMedidaDeSuCarro(TUCSON)).toBe(true);
    expect(preguntaLaMedidaDeSuCarro("hola que medida de llanta lleva un kia sportage 2020? no tengo idea")).toBe(true);
    expect(preguntaLaMedidaDeSuCarro("tengo un aveo 2015, precio de 4")).toBe(false);
    expect(preguntaLaMedidaDeSuCarro("mi tucson usa 225/60R17")).toBe(false);
  });
});
