/**
 * EL MENSAJE DE OPCIONES DE SANTO DOMINGO, CORTO COMO EL DE DEPOT
 * (auditoría 9-dic-2026, línea base §2; Sprint 1 de `fix/auditoria-2026-12-09`).
 *
 * El texto que acompaña la lámina medía 225 letras en Depot y 582 en
 * Competimotor: dos líneas por opción (tarjeta y efectivo con c/u), hasta 4
 * opciones sin numerar y el bloque *INCLUYE* pegado. Con 3 opciones cotizaba
 * 19 % (Depot 27 %), con 4 el 8 %, y con más de 700 letras el 13 %.
 *
 * Manuel aprobó: «máximo 3 opciones, una línea cada una con el precio en
 * efectivo, y el INCLUYE aparte». Todos los casos son de chats reales.
 */
import { describe, expect, it } from "vitest";

process.env.NEGOCIO = "mundillantas";
delete process.env.IDENTIDAD;
process.env.OPENAI_API_KEY ||= "test";
process.env.WHATSAPP_TOKEN ||= "test";
process.env.WHATSAPP_APP_SECRET ||= "test";
process.env.WHATSAPP_VERIFY_TOKEN ||= "test";
process.env.WHATSAPP_PHONE_ID ||= "test";
process.env.SELLER_PHONE ||= "593000000000";
process.env.DATABASE_URL ||= "postgresql://nadie@localhost/no_se_usa";

const { armarLista, textoDeLaLista, listaDeLaPieza, opcionPorPosicion, hechoDeLaLista } = await import("../src/domain/listaDeOpciones.js");
const { estructurarTurno } = await import("../src/domain/estructuraDelTurno.js");
const { sinPreciosYaListados } = await import("../src/domain/preciosYaListados.js");
const { primeraRecomendacion } = await import("../src/domain/recomendacionPorMarca.js");
const { POLITICA_MUNDILLANTAS } = await import("../src/negocio/politicas/mundillantas.js");

const letras = (t: string) => [...t].length;

// Chat 3733, 9-dic 06:44 — 215/60R16: DURUN HG918 B $71.30 / C $64.40; FALKEN WILDPEAK A/T TRAIL B $170 / C $158.
const lista3733 = armarLista([
  { nombre: "FALKEN WILDPEAK A/T TRAIL", precio: 170, codigo: "350274", efectivo: 158, medida: "215/60R16" },
  { nombre: "DURUN HG918", precio: 71.3, codigo: "A0016", efectivo: 64.4, medida: "215/60R16" },
], 4)!;

describe("1 · una línea por opción, con los dos totales (chat 3733)", () => {
  it("efectivo primero y en negrita, tarjeta después; sin c/u, sin INCLUYE, con la pregunta del menú", () => {
    expect(textoDeLaLista(lista3733, 4)).toBe([
      "1 · DURUN HG918 — 4 llantas *$257.60* en efectivo o transferencia · $285.20 con tarjeta",
      "2 · FALKEN WILDPEAK A/T TRAIL — 4 llantas *$632.00* en efectivo o transferencia · $680.00 con tarjeta",
      "",
      "¿Con cuál se queda, la 1 o la 2?",
    ].join("\n"));
  });

  it("antes eran 524 letras; ahora el texto de la lámina cabe holgado en 300", () => {
    expect(letras(textoDeLaLista(lista3733, 4))).toBeLessThanOrEqual(300);
  });

  it("con 1 llanta no dice «1 llanta» y da los precios de una", () => {
    const una = armarLista([
      { nombre: "FALKEN WILDPEAK A/T TRAIL", precio: 170, codigo: "350274", efectivo: 158 },
      { nombre: "DURUN HG918", precio: 71.3, codigo: "A0016", efectivo: 64.4 },
    ], 1)!;
    expect(textoDeLaLista(una, 1).split("\n")[0]).toBe("1 · DURUN HG918 — *$64.40* en efectivo o transferencia · $71.30 con tarjeta");
  });

  it("el hecho del Guardián lleva la MISMA línea que vio el cliente", () => {
    const hecho = hechoDeLaLista(lista3733, 4);
    expect(hecho).toContain("1 · DURUN HG918 — 4 llantas *$257.60* en efectivo o transferencia · $285.20 con tarjeta");
    expect(hecho).toContain("DOS precios");
  });
});

describe("2 · tres opciones con promo caben en 300 letras (chat 3625, 265/70R16)", () => {
  // 8-dic 15:22: TOWNHALL TH-AT802 $115 (promo, efectivo = tarjeta), KENDA KR608 $234.60 (promo), FALKEN WILDPEAK A/T 4W B $253 / C $230.
  const promo = "NAVIDAD EN MARCHA hasta el sábado 19-dic";
  const lista = armarLista([
    { nombre: "FALKEN WILDPEAK A/T 4W", precio: 253, codigo: "A0300", efectivo: 230 },
    { nombre: "KENDA KR608", precio: 234.6, codigo: "K608", efectivo: 234.6, promocion: promo },
    { nombre: "TOWNHALL TH-AT802", precio: 115, codigo: "THAT802", efectivo: 115, promocion: promo },
  ], 4)!;

  it("efectivo = tarjeta → un solo precio; la promo (🖤 y su pie) se conserva", () => {
    const texto = textoDeLaLista(lista, 4);
    expect(texto).toBe([
      "1 · TOWNHALL TH-AT802 🖤 — 4 llantas *$460.00*",
      "2 · KENDA KR608 🖤 — 4 llantas *$938.40*",
      "3 · FALKEN WILDPEAK A/T 4W — 4 llantas *$920.00* en efectivo o transferencia · $1012.00 con tarjeta",
      "🖤 NAVIDAD EN MARCHA hasta el sábado 19-dic",
      "",
      "¿Con cuál se queda, la 1, la 2 o la 3?",
    ].join("\n"));
    expect(letras(texto)).toBeLessThanOrEqual(300);
  });
});

describe("3 · dos opciones con el mismo nombre llevan su medida (chat 3640, «185/15»)", () => {
  // 8-dic 13:36: WINRUN R330 185/55R15 (B $59.80 / C $54.05), WINRUN R330 185/60R15 (B $65.55 / C $59.80), KENDA KR203 (B $81.65 / C $74.75).
  const lista = armarLista([
    { nombre: "KENDA KR203", precio: 81.65, codigo: "A0526", efectivo: 74.75, medida: "185/60R15" },
    { nombre: "WINRUN R330", precio: 59.8, codigo: "W55", efectivo: 54.05, medida: "185/55R15" },
    { nombre: "WINRUN R330", precio: 65.55, codigo: "W60", efectivo: 59.8, medida: "185/60R15" },
  ], 4)!;

  it("nunca dos con el mismo nombre visible sin su medida", () => {
    expect(lista.map((l) => l.nombre)).toEqual(["WINRUN R330 185/55R15", "WINRUN R330 185/60R15", "KENDA KR203"]);
  });

  it("estructurarTurno ya no se come la línea «2 ·» ni deja un 💵 suelto", () => {
    const turno = [
      "⚠️ Ojo: estas opciones son de *medidas distintas* del mismo aro (185/55R15, 185/60R15) — cada tarjeta lleva la suya.",
      "",
      textoDeLaLista(lista, 4),
    ].join("\n");
    const { texto } = estructurarTurno(turno);
    expect(texto).toContain("1 · WINRUN R330 185/55R15 — 4 llantas *$216.20* en efectivo o transferencia · $239.20 con tarjeta");
    expect(texto).toContain("2 · WINRUN R330 185/60R15 — 4 llantas *$239.20* en efectivo o transferencia · $262.20 con tarjeta");
    expect(texto).toContain("3 · KENDA KR203 — 4 llantas *$299.00* en efectivo o transferencia · $326.60 con tarjeta");
    expect(texto).not.toContain("💵");
  });

  it("la medida queda en la pieza: «la 2» resuelve la misma llanta que la línea 2", () => {
    const metadata = {
      cantidad: 4,
      escalones: {
        premium: { codigo: "A0526", nombre: "KENDA KR203", precio_con_iva: 81.65, efectivo_con_iva: 74.75, medida: "185/60R15" },
        equilibrada: { codigo: "W60", nombre: "WINRUN R330", precio_con_iva: 65.55, efectivo_con_iva: 59.8, medida: "185/60R15" },
        economica: { codigo: "W55", nombre: "WINRUN R330", precio_con_iva: 59.8, efectivo_con_iva: 54.05, medida: "185/55R15" },
      },
    };
    const pieza = listaDeLaPieza(metadata)!;
    expect(textoDeLaLista(pieza.lista, pieza.cantidad)).toBe(textoDeLaLista(lista, 4));
    expect(opcionPorPosicion(metadata, 2)?.codigo).toBe("W60");
    expect(opcionPorPosicion(metadata, 1)?.codigo).toBe("W55");
  });
});

describe("4 · máximo 3 en la lámina: la más barata, la recomendada y la premium (chats 2774, 2979, 3038, 3555, 2144)", () => {
  // Chat 2774, 1-dic 19:19 — 215/65R16: FALKEN ZIEX CT60 A/S, WINRUN MAXCLAW R/T, KENDA KR203 y TOWNHALL TH-161 (la de inventario).
  const vendibles = [
    { code: "A0044", brand: "FALKEN", stock: 8, minimumPriceWithTax: 157.55 },
    { code: "WMAX", brand: "WINRUN", stock: 6, minimumPriceWithTax: 131.1 },
    { code: "K203", brand: "KENDA", stock: 5, minimumPriceWithTax: 131.1 },
    { code: "TH161", brand: "TOWNHALL", stock: 20, minimumPriceWithTax: 75.9 },
  ];

  it("la política de Santo Domingo pone 3 por lámina", () => {
    expect(POLITICA_MUNDILLANTAS.recomendacionPorMarca!.porLamina).toBe(3);
  });

  it("de las 4 quedan Townhall (la más barata), Winrun (la primera de la casa en el medio) y Falken (la premium)", () => {
    const tres = primeraRecomendacion(vendibles, POLITICA_MUNDILLANTAS.recomendacionPorMarca!);
    expect(tres.map((p) => p.code).sort()).toEqual(["A0044", "TH161", "WMAX"].sort());
  });

  it("y la lista sale NUMERADA, con la pregunta del menú", () => {
    const lista = armarLista([
      { nombre: "FALKEN ZIEX CT60 A/S", precio: 157.55, codigo: "A0044", efectivo: 143.75 },
      { nombre: "WINRUN MAXCLAW R/T", precio: 131.1, codigo: "WMAX", efectivo: 119.6 },
      { nombre: "TOWNHALL TH-161", precio: 75.9, codigo: "TH161", efectivo: 69 },
    ], 4, POLITICA_MUNDILLANTAS.recomendacionPorMarca!.porLamina)!;
    const texto = textoDeLaLista(lista, 4);
    expect(texto.startsWith("1 · TOWNHALL TH-161 — 4 llantas *$276.00* en efectivo o transferencia · $303.60 con tarjeta")).toBe(true);
    expect(texto.endsWith("¿Con cuál se queda, la 1, la 2 o la 3?")).toBe(true);
    // 323 letras con el formato aprobado literal (antes: 801 con 4 opciones). La coordinación decidió
    // (10-dic) dejar la frase tal cual: el ≤300 era orientativo; «4 llantas» se queda (chat 639).
    expect(letras(texto)).toBeLessThanOrEqual(330);
  });
});

describe("5 · en el turno siguiente los precios no se dictan otra vez en prosa (chat 3733, 06:44:30)", () => {
  const lista = textoDeLaLista(lista3733, 4).split("\n\n")[0]; // la pregunta no salió: el cliente ya había escrito
  const turno = [
    "Para su medida 215/60R16 le mostré dos opciones: Durun (HG918) y Falken (Wildpeak A/T Trail).",
    "",
    "Falken lleva seguro contra impacto con la factura de compra.",
    "---",
    "¿Cuál le cotizo, la Durun a $64.40 c/u en efectivo o la Falken a $158.00 c/u?",
  ].join("\n");

  it("la pregunta con los c/u de la lista se cambia por la del menú; lo que agrega algo se queda", () => {
    const r = sinPreciosYaListados(turno, [lista], 2); // 2 = las opciones de la pieza guardada
    expect(r.texto).not.toContain("$64.40");
    expect(r.texto).not.toContain("$158.00");
    expect(r.texto).toContain("Falken lleva seguro contra impacto con la factura de compra.");
    expect(r.texto.trim().endsWith("¿Con cuál se queda, la 1 o la 2?")).toBe(true);
  });

  it("sin el número de opciones de la pieza (o con viñetas, más de 3) la pregunta no se toca", () => {
    expect(sinPreciosYaListados(turno, [lista]).texto).toContain("$64.40");
    expect(sinPreciosYaListados(turno, [lista], 4).texto).toContain("$64.40");
  });

  it("una pregunta por UNA opción contesta algo y no se toca", () => {
    const una = "¿Le cotizo la Durun a $64.40 c/u en efectivo?";
    expect(sinPreciosYaListados(una, [lista], 2).texto).toBe(una);
  });
});

describe("6 · estructurarTurno: la línea de lista PARECIDA se queda, la IDÉNTICA se va", () => {
  it("dos WINRUN R330 de distinta medida: quedan las dos", () => {
    const lista = armarLista([
      { nombre: "WINRUN R330", precio: 59.8, codigo: "W55", efectivo: 54.05, medida: "185/55R15" },
      { nombre: "WINRUN R330", precio: 65.55, codigo: "W60", efectivo: 59.8, medida: "185/60R15" },
    ], 4)!;
    const { texto, repetidosQuitados } = estructurarTurno(textoDeLaLista(lista, 4));
    expect(repetidosQuitados).toEqual([]);
    expect(texto).toContain("1 · WINRUN R330 185/55R15");
    expect(texto).toContain("2 · WINRUN R330 185/60R15");
  });

  it("la misma lista de Depot calcada dos veces en el turno: sale una vez", () => {
    // Caso sano Depot 60278 (formato de una línea con c/u): el modelo la escribe y la herramienta la pega.
    const listaDepot = [
      "1 · WINRUN R330 — $60.68 c/u · 4 = $242.72",
      "2 · KENDA KR20 — $94.20 c/u · 4 = $376.80",
      "3 · FALKEN ZE310 — $106.36 c/u · 4 = $425.44",
    ].join("\n");
    const { texto, repetidosQuitados } = estructurarTurno(`${listaDepot}\n---\n${listaDepot.replace(/ · /g, "  ·  ")}\n---\n¿Le cotizo la 1, la 2 o la 3?`);
    expect(repetidosQuitados).toHaveLength(3);
    expect(texto.match(/2 · KENDA KR20/g)).toHaveLength(1);
    expect(texto.endsWith("¿Le cotizo la 1, la 2 o la 3?")).toBe(true);
  });
});
