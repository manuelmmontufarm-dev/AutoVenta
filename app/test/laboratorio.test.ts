import { describe, expect, it } from "vitest";
import { chatsPorBrazo, comparar, graficoP, hayQueFrenar, sinDatosPersonales, veredicto } from "../src/domain/laboratorio.js";
import { PRUEBAS } from "../src/laboratorio/pruebas.js";

const p = (n: number, exitos: number) => ({ n, exitos });
const noInferior = { tipo: "no_inferior" as const, margen: 0.05, chatsPorBrazo: 1300 };
const superior = { tipo: "superior" as const, margen: 0.05, chatsPorBrazo: 1300 };

describe("el veredicto de una prueba", () => {
  it("antes de los chats planeados no hay veredicto, aunque la diferencia sea enorme", () => {
    expect(veredicto(superior, p(1299, 900), p(1300, 100))).toBe("faltan_datos");
  });
  it("dos brazos casi empatados a medio camino: faltan datos y no se frena", () => {
    expect(veredicto(noInferior, p(400, 120), p(400, 122))).toBe("faltan_datos");
    expect(hayQueFrenar(p(400, 120), p(400, 122))).toBe(false);
    const c = comparar(p(400, 120), p(400, 122));
    expect(c.desde).toBeCloseTo(-0.0686, 3);
    expect(c.hasta).toBeCloseTo(0.0586, 3);
  });
  it("no inferior: empatar alcanza; superior: empatar no alcanza", () => {
    expect(veredicto(noInferior, p(1300, 370), p(1300, 371))).toBe("gana_nuevo");
    expect(veredicto(superior, p(1300, 370), p(1300, 371))).toBe("no_concluyente");
  });
  it("si el nuevo cotiza claramente menos, gana el control", () => {
    expect(veredicto(noInferior, p(1300, 280), p(1300, 380))).toBe("gana_control");
  });
  it("el freno pide 3σ y al menos 40 chats por brazo", () => {
    expect(hayQueFrenar(p(39, 0), p(39, 30))).toBe(false);
    expect(hayQueFrenar(p(200, 25), p(200, 60))).toBe(true);
    expect(hayQueFrenar(p(200, 60), p(200, 25))).toBe(false);
  });
  it("los chats que hacen falta salen de la cuenta de siempre", () => {
    expect(chatsPorBrazo(0.3, 0.1)).toBe(354);
    expect(chatsPorBrazo(0.3, 0.05)).toBe(1374);
  });
});

describe("el gráfico de control", () => {
  const dias = (n: number, exitos: number) => Array.from({ length: n }, (_, i) => ({ dia: `d${i}`, n: 60, exitos }));
  it("con menos de 20 días no hay límites ni señales", () => {
    const g = graficoP([...dias(18, 18), { dia: "raro", n: 60, exitos: 0 }]);
    expect(g).toMatchObject({ centro: null, faltanDias: 1, senales: [] });
  });
  it("un día fuera de ±3σ es señal; uno dentro es ruido", () => {
    const g = graficoP([...dias(20, 18), { dia: "normal", n: 60, exitos: 22 }, { dia: "malo", n: 60, exitos: 2 }]);
    expect(g.centro).toBeCloseTo(0.3);
    expect(g.senales).toEqual(["malo: fuera de límites (abajo)"]);
  });
  it("ocho días seguidos del mismo lado avisan una sola vez", () => {
    const g = graficoP([...dias(20, 18), ...dias(10, 16)]);
    expect(g.senales).toHaveLength(1);
    expect(g.senales[0]).toContain("8 días seguidos abajo");
  });
});

describe("lo que sale del servidor no identifica al cliente", () => {
  it("quita nombre, teléfono, cédula, correo, enlace y coordenadas", () => {
    const t = sinDatosPersonales("Soy MARÍA Pérez, 0991234567 o +593 99 123 4567, CI 171234567-8, m.p@mail.com https://maps.app/x -0.180653,-78.467834", "María Pérez");
    expect(t).not.toMatch(/mar[ií]a|p[ée]rez|\d{4}|@|https/i);
  });
  it("deja medidas, precios y cantidades", () => {
    const t = "4 llantas 205/55R16 o 31x10.50 R15 a $251,48, 205 55 16";
    expect(sinDatosPersonales(t, "Ana")).toBe(t);
  });
});

describe("el registro", () => {
  it("una sola prueba corriendo por negocio, ids únicos y las cerradas con veredicto y aprendizaje", () => {
    expect(new Set(PRUEBAS.map((x) => x.id)).size).toBe(PRUEBAS.length);
    const corriendo = PRUEBAS.filter((x) => x.estado === "corriendo").map((x) => x.negocio);
    expect(new Set(corriendo).size).toBe(corriendo.length);
    for (const x of PRUEBAS) {
      expect(x.digitosNuevo.length).toBeGreaterThan(0);
      expect(x.hasta > x.desde.slice(0, 10)).toBe(true);
      if (x.estado === "cerrada") expect(x.veredicto && x.aprendizaje).toBeTruthy();
    }
  });
});
