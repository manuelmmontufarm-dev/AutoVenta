import { describe, expect, it } from "vitest";
// El panel no tiene suite propia: el tablero es puro (sin DOM ni React), así
// que se prueba desde acá, como `telefonoDelPanel.test.ts`.
import {
  COLUMNAS, ESCOGIO_SUCURSAL, SIN_FILTROS, SIN_SUCURSAL,
  columnaDe, etapaAlSoltar, hayFiltros, localDelTicket, ordenarReactivacion, partirPorLocal, pasaFiltros, pasaReactivacion,
} from "../../hub/src/lib/tablero";
import { FINALES_DE_REACTIVACION as FINALES_DEL_SERVIDOR } from "../src/domain/reactivacion.js";

/**
 * EL TABLERO DEL CHECKLIST V3 (R-07 y R-09): la columna «Escogió sucursal» es
 * derivada (no existe como etapa en la base), se parte por los locales del
 * negocio, y «Seguimiento hasta venta» queda solo para quien confirmó día y
 * sucursal.
 */

const DEPOT = [
  { nombre: "Depot Tire Cumbayá", nombreCorto: "Cumbayá" },
  { nombre: "Depot Tire Quito Sur", nombreCorto: "Quito Sur" },
];
const UN_LOCAL = [{ nombre: "Competimotor Santo Domingo", nombreCorto: "Competimotor" }];

const t = (cambios: Record<string, unknown> = {}) => ({
  etapa: "seguimiento_venta" as const, visitDate: undefined as string | undefined, localCercano: undefined as string | undefined,
  ultimaActividad: "2026-12-24T15:00:00Z", medida: "205/55R16" as string | undefined,
  cotizacion: undefined as { total: number } | undefined, diasSinRespuesta: undefined as number | undefined,
  ...cambios,
});

describe("en qué columna cae cada tarjeta", () => {
  it("son seis columnas y «Escogió sucursal» va antes de «Seguimiento hasta venta»", () => {
    expect(COLUMNAS).toEqual(["nuevo", "medida_confirmada", "seleccionando", "cotizacion_enviada", ESCOGIO_SUCURSAL, "seguimiento_venta"]);
  });

  it("los tickets de hoy en seguimiento SIN día caen solos en «Escogió sucursal»", () => {
    expect(columnaDe(t({ localCercano: "Cumbayá" }), DEPOT)).toBe(ESCOGIO_SUCURSAL);
    expect(columnaDe(t(), DEPOT)).toBe(ESCOGIO_SUCURSAL);
  });

  it("«Seguimiento hasta venta» solo con día Y sucursal confirmados", () => {
    expect(columnaDe(t({ localCercano: "Quito Sur", visitDate: "2026-12-26T15:00:00Z" }), DEPOT)).toBe("seguimiento_venta");
    // Dijo el día pero no a cuál de los dos locales va: todavía no.
    expect(columnaDe(t({ visitDate: "2026-12-26T15:00:00Z" }), DEPOT)).toBe(ESCOGIO_SUCURSAL);
  });

  it("con la cotización enviada, si ya eligió local y no dijo día, pasa a «Escogió sucursal»", () => {
    expect(columnaDe(t({ etapa: "cotizacion_enviada", localCercano: "Cumbayá" }), DEPOT)).toBe(ESCOGIO_SUCURSAL);
    expect(columnaDe(t({ etapa: "cotizacion_enviada" }), DEPOT)).toBe("cotizacion_enviada");
  });

  it("las etapas anteriores no se mueven aunque se sepa el local", () => {
    for (const etapa of ["nuevo", "medida_confirmada", "seleccionando"] as const) {
      expect(columnaDe(t({ etapa, localCercano: "Cumbayá" }), DEPOT)).toBe(etapa);
    }
  });

  it("con un solo local no hay sucursal que elegir: basta el día", () => {
    expect(columnaDe(t({ visitDate: "2026-12-26T15:00:00Z" }), UN_LOCAL)).toBe("seguimiento_venta");
    expect(columnaDe(t(), UN_LOCAL)).toBe(ESCOGIO_SUCURSAL);
    expect(columnaDe(t({ etapa: "cotizacion_enviada", localCercano: "Competimotor" }), UN_LOCAL)).toBe("cotizacion_enviada");
  });

  it("soltar una tarjeta en la columna derivada guarda una etapa real", () => {
    expect(etapaAlSoltar(ESCOGIO_SUCURSAL)).toBe("seguimiento_venta");
    expect(etapaAlSoltar("cotizacion_enviada")).toBe("cotizacion_enviada");
  });
});

describe("la columna partida por local", () => {
  it("reconoce el local aunque venga con el nombre largo, sin tilde o en minúsculas", () => {
    expect(localDelTicket({ localCercano: "Depot Tire Cumbayá" }, DEPOT)).toBe("Cumbayá");
    expect(localDelTicket({ localCercano: "cumbaya" }, DEPOT)).toBe("Cumbayá");
    expect(localDelTicket({ localCercano: "QUITO SUR" }, DEPOT)).toBe("Quito Sur");
    expect(localDelTicket({ localCercano: "Guayaquil" }, DEPOT)).toBeNull();
    expect(localDelTicket({ localCercano: undefined }, DEPOT)).toBeNull();
  });

  it("un grupo por local del negocio, en su orden, y «Sin sucursal» solo si hace falta", () => {
    const partes = partirPorLocal([
      { id: 1, localCercano: "Quito Sur" }, { id: 2, localCercano: "Cumbayá" }, { id: 3, localCercano: "Cumbayá" },
    ], DEPOT);
    expect(partes.map((p) => [p.local, p.tickets.map((x) => x.id)])).toEqual([["Cumbayá", [2, 3]], ["Quito Sur", [1]]]);
    const conSuelto = partirPorLocal([{ id: 4, localCercano: undefined }], DEPOT);
    expect(conSuelto.map((p) => p.local)).toEqual(["Cumbayá", "Quito Sur", SIN_SUCURSAL]);
  });

  it("con un solo local todo va a ese local", () => {
    expect(partirPorLocal([{ id: 1, localCercano: undefined }], UN_LOCAL)).toEqual([{ local: "Competimotor", tickets: [{ id: 1, localCercano: undefined }] }]);
  });
});

describe("filtros del tablero: fecha, monto, medida, sucursal y días sin respuesta", () => {
  const AHORA = Date.parse("2026-12-24T20:00:00Z");
  const pasa = (ticket: ReturnType<typeof t>, filtros: Partial<typeof SIN_FILTROS>) =>
    pasaFiltros(ticket as never, { ...SIN_FILTROS, ...filtros }, AHORA, DEPOT);

  it("sin filtros pasa todo, y `hayFiltros` lo sabe", () => {
    expect(pasa(t(), {})).toBe(true);
    expect(hayFiltros(SIN_FILTROS)).toBe(false);
    expect(hayFiltros({ ...SIN_FILTROS, dias: 3 })).toBe(true);
  });

  it("fecha: hoy es el día de Guayaquil, no el de UTC", () => {
    // 24-dic 23:30 en Guayaquil ya es 25-dic en UTC.
    const noche = Date.parse("2026-12-25T04:30:00Z");
    expect(pasaFiltros(t({ ultimaActividad: "2026-12-24T15:00:00Z" }) as never, { ...SIN_FILTROS, fecha: "hoy" }, noche, DEPOT)).toBe(true);
    expect(pasa(t({ ultimaActividad: "2026-12-23T15:00:00Z" }), { fecha: "hoy" })).toBe(false);
    expect(pasa(t({ ultimaActividad: "2026-12-19T15:00:00Z" }), { fecha: "7" })).toBe(true);
    expect(pasa(t({ ultimaActividad: "2026-12-10T15:00:00Z" }), { fecha: "7" })).toBe(false);
    expect(pasa(t({ ultimaActividad: "2026-12-10T15:00:00Z" }), { fecha: "15" })).toBe(true);
  });

  it("monto: por tramos, y «sin cotización» aparte", () => {
    expect(pasa(t({ cotizacion: { total: 180 } }), { monto: "hasta200" })).toBe(true);
    expect(pasa(t({ cotizacion: { total: 480 } }), { monto: "hasta200" })).toBe(false);
    expect(pasa(t({ cotizacion: { total: 480 } }), { monto: "200a500" })).toBe(true);
    expect(pasa(t({ cotizacion: { total: 905.1 } }), { monto: "mas500" })).toBe(true);
    expect(pasa(t(), { monto: "mas500" })).toBe(false);
    expect(pasa(t(), { monto: "sin" })).toBe(true);
    expect(pasa(t({ cotizacion: { total: 480 } }), { monto: "sin" })).toBe(false);
  });

  it("medida: como la escriba el asesor", () => {
    expect(pasa(t({ medida: "205/55R16" }), { medida: "205/55" })).toBe(true);
    expect(pasa(t({ medida: "205/55R16" }), { medida: "205 55 16" })).toBe(true);
    expect(pasa(t({ medida: "205/55R16" }), { medida: "265" })).toBe(false);
    expect(pasa(t({ medida: undefined }), { medida: "205" })).toBe(false);
  });

  it("sucursal: por local, o los que no tienen", () => {
    expect(pasa(t({ localCercano: "Depot Tire Cumbayá" }), { sucursal: "Cumbayá" })).toBe(true);
    expect(pasa(t({ localCercano: "Quito Sur" }), { sucursal: "Cumbayá" })).toBe(false);
    expect(pasa(t(), { sucursal: SIN_SUCURSAL })).toBe(true);
  });

  it("días sin respuesta: de ese número para arriba", () => {
    expect(pasa(t({ diasSinRespuesta: 4 }), { dias: 3 })).toBe(true);
    expect(pasa(t({ diasSinRespuesta: 2 }), { dias: 3 })).toBe(false);
    expect(pasa(t(), { dias: 1 })).toBe(false);
  });
});

describe("Reactivación: orden y filtro de la lista", () => {
  const AHORA = Date.parse("2026-12-24T20:00:00Z");
  const lista = [
    { id: "a", total: 480, ultimaSenal: "2026-11-10T15:00:00Z" },
    { id: "b", total: null, ultimaSenal: "2026-11-28T15:00:00Z" },
    { id: "c", total: 905.1, ultimaSenal: "2026-09-02T15:00:00Z" },
  ];
  const ids = (orden: Parameters<typeof ordenarReactivacion>[1]) => ordenarReactivacion(lista, orden).map((x) => x.id).join("");

  it("ordena por fecha y por monto; sin valor va al final", () => {
    expect(ids("reciente")).toBe("bac");
    expect(ids("antiguo")).toBe("cab");
    expect(ids("monto_mayor")).toBe("cab");
    expect(ids("monto_menor")).toBe("acb");
  });

  it("filtra por hace cuánto escribió y por monto mínimo", () => {
    expect(lista.filter((c) => pasaReactivacion(c, "hasta30", 0, AHORA)).map((c) => c.id)).toEqual(["b"]);
    expect(lista.filter((c) => pasaReactivacion(c, "30a60", 0, AHORA)).map((c) => c.id)).toEqual(["a"]);
    expect(lista.filter((c) => pasaReactivacion(c, "mas60", 0, AHORA)).map((c) => c.id)).toEqual(["c"]);
    expect(lista.filter((c) => pasaReactivacion(c, "todo", 500, AHORA)).map((c) => c.id)).toEqual(["c"]);
  });
});

describe("los cuatro finales del panel son los del servidor", () => {
  it("mismas notas y mismo cierre (si se cambia uno, el otro deja de reconocerlo)", async () => {
    // Se lee el texto: `hub/src/data/reactivacion.ts` importa zustand y `window`, que acá no existen.
    const { readFileSync } = await import("node:fs");
    const panel = readFileSync(new URL("../../hub/src/data/reactivacion.ts", import.meta.url), "utf8");
    for (const [id, final] of Object.entries(FINALES_DEL_SERVIDOR)) {
      expect(panel).toContain(`{ id: "${id}", etiqueta: "${final.etiqueta}", cierre: "${final.cierre}", nota: "${final.nota}" }`);
    }
  });
});
