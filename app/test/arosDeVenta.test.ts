import { readFileSync, existsSync } from "node:fs";
import path from "node:path";
import { beforeAll, describe, expect, it, vi } from "vitest";
import {
  anchosDeAroPara, aroPorCodigo, buscarArosDeVenta, calcesDelVehiculo, elegirParaLamina, fijarArosDeVenta, fijarVehiculos, llantaVaEnAro,
  perforacionesDe, nombraUnCodigoDeAro, pideAros, precioDesde, precioEnTexto, type AroDeVenta, type CalceDeVehiculo,
} from "../src/domain/arosDeVenta.js";
import { montosDe, quitarFrases, revisarTextoDeAros } from "../src/agent/aros/controlesDeAros.js";
import { sinPreguntas } from "../src/agent/aros/carril.js";
import { textoDeSeguimientoDeAros } from "../src/agent/aros/seguimiento.js";
import { mezclar } from "../src/services/arosDeVenta.js";

vi.hoisted(() => {
  process.env.OPENAI_API_KEY ??= "test";
  process.env.DATABASE_URL ??= "postgres://localhost:5432/no_existe";
  process.env.NEGOCIO = "mundillantas";
});

const app = path.resolve(import.meta.dirname, "..");
const leer = (f: string) => JSON.parse(readFileSync(path.join(app, "assets/mundillantas", f), "utf8"));
const aros = leer("aros.json").aros as AroDeVenta[];
const vehiculos = leer("aros-vehiculos.json").vehiculos as CalceDeVehiculo[];
beforeAll(() => { fijarArosDeVenta(aros); fijarVehiculos(vehiculos); });
const huecos = (v: string, anio?: number) => perforacionesDe(calcesDelVehiculo(v, anio)).map((p) => `${p.pernos}x${p.pcd}`);

describe("el catálogo AROS2027", () => {
  it("trae los 127 aros, cada uno con foto de verdad en el disco", () => {
    expect(aros).toHaveLength(127);
    expect(new Set(aros.map((a) => a.id)).size).toBe(127);
    for (const a of aros) {
      expect(a.foto, a.codigo).toMatch(/^\/assets\/aros\//);
      expect(existsSync(path.join(app, "site", a.foto!)), a.codigo).toBe(true);
      expect(a.acabado.length, a.codigo).toBeGreaterThan(2);
      expect(a.perforaciones.length, a.codigo).toBeGreaterThan(0);
    }
  });
  it("con todo el servicio nunca cuesta menos que solo los aros", () => {
    for (const a of aros) if (a.precioConServicio !== null && a.precioSinServicio !== null) expect(a.precioConServicio, a.codigo).toBeGreaterThanOrEqual(a.precioSinServicio);
  });
  it("encuentra el aro como lo escribe la gente", () => {
    const a = aros.find((x) => x.codigo.startsWith("A15.") && x.unidad === "juego")!;
    for (const t of [a.codigo, a.codigo.toLowerCase().replace(".", " "), a.codigo.split(".")[1]]) expect(aroPorCodigo(t)?.id).toBe(a.id);
    expect(aroPorCodigo("Z99.000")).toBeNull();
  });
});

describe("qué huecos usa cada vehículo", () => {
  it.each([
    ["Aveo family", undefined, ["4x100"]], ["chevrolet aveo 2008", 2008, ["4x100"]], ["Hyundai Getz", undefined, ["4x100"]],
    ["Kia Sportage", 2015, ["5x114.3"]], ["Montero 2008", 2008, ["6x139.7"]], ["Haval H5", undefined, ["6x139.7"]],
    ["spark gt", undefined, ["4x100"]], ["Hilux 4x2", undefined, ["6x139.7"]], ["Peugeot 206", undefined, ["4x108"]],
    ["D-Max", 2020, ["6x139.7"]], ["D-Max", 2026, ["6x130"]], ["Sail", 2024, ["4x114.3"]], ["Captiva", 2010, ["5x115"]],
  ])("%s %s → %j", (v, anio, esperado) => expect(huecos(v, anio)).toEqual(esperado));
  it.each(["D-Max", "Captiva", "Sail", "Spark", "Grand Vitara"])("%s sin año tiene dos medidas: el bot pregunta", (v) => expect(huecos(v)).toHaveLength(2));
  it("un vehículo que no está no inventa huecos", () => expect(huecos("Lamborghini Urus")).toEqual([]));
});

describe("buscar y elegir", () => {
  it("nunca muestra un aro que no tenga los huecos del vehículo", () => {
    const r = buscarArosDeVenta({ diametro: 15, perforaciones: [{ pernos: 4, pcd: 100 }] });
    expect(r.length).toBeGreaterThan(3);
    expect(r.every((a) => a.diametro === 15 && a.perforaciones.some((p) => p.pernos === 4 && p.pcd === 100))).toBe(true);
  });
  it("«todo negro» deja fuera los que llevan otro color", () => {
    const r = buscarArosDeVenta({ diametro: 15, color: "todo negro" });
    expect(r.length).toBeGreaterThan(0);
    expect(r.every((a) => a.colores.every((c) => c === "negro" || c === "mate"))).toBe(true);
  });
  it("la lámina prefiere los que tienen precio y no repite", () => {
    const l = elegirParaLamina(buscarArosDeVenta({ diametro: 17 }), 3);
    expect(new Set(l.map((a) => a.id)).size).toBe(l.length);
    expect(l.every((a) => precioDesde(a) !== null)).toBe(true);
  });
  it("agotado o escondido no se ofrece", () => {
    const [a, b] = aros.filter((x) => x.diametro === 15);
    fijarArosDeVenta(aros.map((x) => (x.id === a.id ? { ...x, juegos: 0 } : x.id === b.id ? { ...x, oculto: true } : x)));
    const ids = buscarArosDeVenta({ diametro: 15 }).map((x) => x.id);
    fijarArosDeVenta(aros);
    expect(ids).not.toContain(a.id);
    expect(ids).not.toContain(b.id);
  });
  it("sin precio lo dice, no muestra $0", () => {
    const a = aros.find((x) => precioDesde(x) === null)!;
    expect(precioEnTexto(a)).toContain("asesor");
    expect(precioEnTexto(a)).not.toContain("$");
  });
});

describe("qué llanta va en cada ancho de aro (tabla ETRTO)", () => {
  it.each([
    [175, 70, 4.5, 6], [185, 60, 5, 6.5], [185, 70, 4.5, 6], [195, 60, 5.5, 7], [175, 65, 5, 6], [185, 65, 5, 6.5], [195, 50, 5.5, 7], [195, 55, 5.5, 7],
    [195, 65, 5.5, 7], [205, 65, 5.5, 7.5], [235, 75, 6, 8], [255, 70, 6.5, 8.5], [205, 55, 5.5, 7.5], [215, 65, 6, 7.5], [235, 70, 6, 8], [245, 70, 6.5, 8],
    [265, 70, 7, 9], [215, 60, 6, 7.5], [225, 65, 6, 8], [265, 65, 7.5, 9.5], [225, 60, 6, 8], [235, 60, 6.5, 8.5], [265, 60, 7.5, 9.5], [275, 55, 7.5, 9.5],
  ])("%i/%i → %f a %f", (ancho, perfil, min, max) => {
    expect(anchosDeAroPara(ancho, perfil)).toEqual([min, max]);
    // La aproximación para las medidas que no están en la tabla.
    const [a, b] = anchosDeAroPara(ancho, perfil, false);
    expect(Math.abs(a - min)).toBeLessThanOrEqual(0.5);
    expect(Math.abs(b - max)).toBeLessThanOrEqual(0.5);
  });
  it("otro número nunca va, y sin medida métrica no se afirma nada", () => {
    expect(llantaVaEnAro("185/65R14", { diametro: 15, ancho: 7 })).toBe(false);
    expect(llantaVaEnAro("185/65R14", { diametro: 14, ancho: 6 })).toBe(true);
    expect(llantaVaEnAro("31X10.50R15", { diametro: 15, ancho: 8 })).toBeNull();
  });
});

describe("¿pide aros o llantas? (chats reales)", () => {
  it.each([
    "Buenas tardes necesito aros para Aveo family Rin 14", "Solo necesito aros", "Aros ring 15 negros con llantas q precio tienen",
    "Cual sería el precio total 4 aros y las 4 llantas", "Estoy buscando unos aros rin 20", "Aros rin 17 6 huecos tipo off road",
    "Hola tiene aros rin 18 para captiva", "necesito aros rin 15 para Mitsubishi montero 2008 seminegativos", "QUIERO VER MODELOS DE AROS EN RIN 14 Y RIN 15",
    "Aros rin 14 para el getz", "un aro RIN 17 para camioneta 4x4 con seis huecos", "Busco aros ring 15 todo negro", "Venden aros?", "tienen rines 16?",
  ])("aros: %s", (t) => expect(pideAros(t)).toBe(true));
  it.each([
    "Me compré unos aros de 8 pulgadas para un Kia soluto q medida me recomiendas", "El precio es llantas y aros?", "llantas aro 15", "aro 15", "aros 15",
    "tengo aros 15 qué llantas me recomienda", "llantas para aros 16", "necesito llantas para mis aros 17", "reparan aros?", "205/55 r16", "rin 14", "Hola",
    "precio de llantas rin 15", "185/65 aro 14 cuánto cuesta", "quiero cotizar aro 16", "necesito 4 llantas aro 13",
  ])("llantas: %s", (t) => expect(pideAros(t)).toBe(false));
  it("entrega los suyos y quiere otros: es de aros", () => {
    expect(pideAros("reciben mis aros en parte de pago? quiero unos rin 16 para vitara sz")).toBe(true);
    expect(pideAros("llantas para mis aros 16")).toBe(false);
  });
  // Simulador, 22-dic: «precio del aro A14.1231» lo contestó el vendedor de llantas.
  it("un código del catálogo es de aros, escrito como sea", () => {
    const uno = [{ codigo: "A14.1231" }, { codigo: "803.163924" }] as AroDeVenta[];
    for (const t of ["precio del aro A14.1231", "A14-1231", "me interesa el 803.163924.", "a14.1231?"]) expect(nombraUnCodigoDeAro(t, uno)).toBe(true);
    for (const t of ["185/65 R14", "llantas aro 14", "mi cel es 0991631234", ""]) expect(nombraUnCodigoDeAro(t, uno)).toBe(false);
    expect(pideAros("cuánto vale el precio del aro negro")).toBe(true);
    expect(pideAros("precio del aro 15")).toBe(false);
  });
});

describe("lo que no puede salir", () => {
  const ok = new Set([320, 305]);
  it.each([
    ["precio", "Le queda en $299 el juego."], ["no_hay", "En rin 16 no tenemos plateados."], ["calce", "Le quedan perfectos a su Aveo."],
    ["origen", "Son forjados y hechos en Japón."], ["aviso", "Ya le avisé al asesor."],
  ])("%s", (tipo, frase) => expect(revisarTextoDeAros(frase, ok, false).map((p) => p.tipo)).toEqual([tipo]));
  it("lo correcto pasa", () => expect(revisarTextoDeAros("El juego está en $320 con todo. Es la medida de su Aveo y en el local comprobamos que calce. Ya le avisé al asesor.", ok, true)).toEqual([]));
  it("saca solo la frase culpable", () => expect(quitarFrases("Buenas tardes. Le quedan perfectos. Están muy bonitos.", ["Le quedan perfectos."])).toBe("Buenas tardes. Están muy bonitos."));
  it("lee miles y centavos", () => expect(montosDe("$1.250, $1,250.50 y $320")).toEqual([1250, 1250.5, 320]));
  it("quita la pregunta del modelo si el código pone la suya", () => expect(sinPreguntas("Le muestro estos. ¿Cuál le gusta?")).toBe("Le muestro estos."));
});

describe("seguimientos y panel", () => {
  const a = aros.find((x) => precioDesde(x) !== null)!;
  it("habla de aros, no de llantas", () => {
    for (const segundo of [false, true]) for (const cotizado of [null, a.id]) {
      const t = textoDeSeguimientoDeAros({ mostrados: [a.id], vistos: [a.id], vehiculo: "Aveo", cotizado }, { nombre: "Luis", segundo, visita: null }, aros);
      expect(t).toMatch(/aros/);
      expect(t).not.toMatch(/llantas|undefined|null|Infinity/);
    }
  });
  it("lo que cambia el panel gana al Excel y no toca lo demás", () => {
    const r = mezclar(aros, { cambios: { [a.id]: { precioSinServicio: 111 } }, nuevos: [] });
    expect(r.find((x) => x.id === a.id)).toMatchObject({ precioSinServicio: 111, precioConServicio: a.precioConServicio });
    expect(r).toHaveLength(127);
  });
});

describe("la llanta del combo respeta la altura del vehículo", () => {
  const aro15 = { ancho: 7, diametro: 15, tipo: "auto" } as AroDeVenta;
  it("Kia Rio: ni 215/75R15 ni 225/70R15 (simulador, 22-dic); 195/60R15 sí", async () => {
    const { alturasDelVehiculo, respetaLaAltura } = await import("../src/agent/aros/herramientas.js");
    const alturas = alturasDelVehiculo(null, "Kia Rio", 2018);
    expect(alturas.length).toBeGreaterThan(0);
    for (const m of ["215/75R15", "225/70R15"]) expect(respetaLaAltura(m, aro15, alturas)).toBe(false);
    expect(respetaLaAltura("195/60R15", aro15, alturas)).toBe(true);
  });
  it("con la medida que tiene hoy: ±3 %; la camioneta puede subir hasta 6 %", async () => {
    const { alturasDelVehiculo, respetaLaAltura } = await import("../src/agent/aros/herramientas.js");
    const auto = alturasDelVehiculo("185/65R15", null, null);
    expect(respetaLaAltura("205/60R15", aro15, auto)).toBe(true);
    expect(respetaLaAltura("205/65R15", aro15, auto)).toBe(false);
    const camioneta = { ...aro15, diametro: 17, tipo: "camioneta" } as AroDeVenta;
    const alta = alturasDelVehiculo("255/65R17", null, null);
    expect(respetaLaAltura("265/70R17", camioneta, alta)).toBe(true);
    expect(respetaLaAltura("285/75R17", camioneta, alta)).toBe(false);
  });
  it("sin saber la altura, un auto no recibe una de camioneta", async () => {
    const { respetaLaAltura } = await import("../src/agent/aros/herramientas.js");
    expect(respetaLaAltura("215/75R15", aro15, [])).toBe(false);
    expect(respetaLaAltura("205/55R15", aro15, [])).toBe(true);
  });
});
