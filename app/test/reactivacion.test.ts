import { describe, expect, it } from "vitest";
import {
  armarLista, avanceDe, diasSinRespuesta, entraEnReactivacion, fueRecuperada, necesitaAsesor,
  FINALES_DE_REACTIVACION, NOTA_REACTIVACION,
  type CandidatoARecuperado, type FilaDeReactivacion,
} from "../src/domain/reactivacion.js";

/**
 * REACTIVACIÓN (checklist v3 de Depot, R-06…R-11): quién entra en la pestaña,
 * cuánto suma «Por recuperar», qué venta cuenta como «Recuperado en el mes» y
 * lo que el tablero dice de cada ticket (intentos, días sin respuesta,
 * «Necesita asesor»). Reglas puras de `domain/reactivacion.ts`.
 */

// Diciembre de 2026 en Guayaquil: el día 1 a las 00:00 es 05:00 UTC.
const INICIO = new Date("2026-12-01T05:00:00Z");
const AHORA = new Date("2026-12-24T20:00:00Z");
const dia = (d: Date) => new Date(d.getTime() - 5 * 3_600_000).toISOString().slice(0, 10);

const fila = (cambios: Partial<FilaDeReactivacion> = {}): FilaDeReactivacion => ({
  ticketId: 1, nombre: "Carla", telefono: "593991112233", medida: "205/55R16",
  total: 480, cotizadoEn: new Date("2026-11-10T15:00:00Z"), local: null, eligioLocal: false, visita: null,
  abierto: true, etapa: "cotizacion_enviada", cerradoEn: null, motivoCierre: null,
  creadoEn: new Date("2026-11-10T14:00:00Z"), ultimoCliente: new Date("2026-11-10T15:05:00Z"),
  intentos: 0, ultimoAsesor: null, ultimaPlantilla: null, bajaEn: null, compro: false,
  ...cambios,
});

describe("quién entra en Reactivación", () => {
  it("cotizó en noviembre, no compró y sigue abierto: entra", () => {
    expect(entraEnReactivacion(fila(), INICIO, AHORA)).toBe(true);
  });

  it("sin cotización pero con local elegido o con día dicho también entra", () => {
    expect(entraEnReactivacion(fila({ total: null, cotizadoEn: null, eligioLocal: true, local: "Cumbayá" }), INICIO, AHORA)).toBe(true);
    expect(entraEnReactivacion(fila({ total: null, cotizadoEn: null, visita: new Date("2026-11-14T15:00:00Z") }), INICIO, AHORA)).toBe(true);
  });

  it("solo preguntó (ni cotización, ni local, ni día): no entra", () => {
    expect(entraEnReactivacion(fila({ total: null, cotizadoEn: null }), INICIO, AHORA)).toBe(false);
  });

  it("con un solo local, el local no cuenta como avance (no lo eligió nadie)", () => {
    expect(entraEnReactivacion(fila({ total: null, cotizadoEn: null, local: "Competimotor", eligioLocal: false }), INICIO, AHORA)).toBe(false);
  });

  it("el que escribió este mes es trabajo del tablero, no de Reactivación", () => {
    expect(entraEnReactivacion(fila({ ultimoCliente: new Date("2026-12-03T15:00:00Z") }), INICIO, AHORA)).toBe(false);
  });

  it("que un asesor le escriba este mes no lo saca: sale cuando contesta el cliente", () => {
    const escrito = fila({ intentos: 1, ultimoAsesor: new Date("2026-12-05T15:00:00Z"), ultimaPlantilla: new Date("2026-12-05T15:00:00Z") });
    expect(entraEnReactivacion(escrito, INICIO, AHORA)).toBe(true);
  });

  it("con factura en el cruce no entra", () => {
    expect(entraEnReactivacion(fila({ compro: true }), INICIO, AHORA)).toBe(false);
  });

  it("quien pidió que no le escriban no entra", () => {
    expect(entraEnReactivacion(fila({ bajaEn: new Date("2026-11-20T15:00:00Z") }), INICIO, AHORA)).toBe(false);
  });

  it("cerrado sin venta hace menos de 90 días entra; más viejo, no", () => {
    const perdido = { abierto: false, etapa: "perdido", motivoCierre: "sin_respuesta" };
    expect(entraEnReactivacion(fila({ ...perdido, cerradoEn: new Date("2026-11-20T15:00:00Z") }), INICIO, AHORA)).toBe(true);
    expect(entraEnReactivacion(fila({
      ...perdido, cerradoEn: new Date("2026-08-01T15:00:00Z"),
      creadoEn: new Date("2026-07-01T15:00:00Z"), ultimoCliente: new Date("2026-07-02T15:00:00Z"),
    }), INICIO, AHORA)).toBe(false);
  });

  it("un cierre hecho desde la pestaña ya tiene respuesta: no vuelve a la lista", () => {
    for (const final of Object.values(FINALES_DE_REACTIVACION)) {
      expect(final.nota.startsWith(NOTA_REACTIVACION)).toBe(true);
      if (final.cierre !== "perdido") continue;
      const cerrado = fila({ abierto: false, etapa: "perdido", cerradoEn: new Date("2026-12-10T15:00:00Z"), motivoCierre: final.nota });
      expect(entraEnReactivacion(cerrado, INICIO, AHORA)).toBe(false);
    }
  });

  it("un ganado nunca entra", () => {
    expect(entraEnReactivacion(fila({ abierto: false, etapa: "ganado", cerradoEn: new Date("2026-11-20T15:00:00Z") }), INICIO, AHORA)).toBe(false);
  });

  it("lo más avanzado manda: día > local > cotización", () => {
    expect(avanceDe({ visita: new Date(), eligioLocal: true, total: 100 })).toBe("fecha");
    expect(avanceDe({ visita: null, eligioLocal: true, total: 100 })).toBe("local");
    expect(avanceDe({ visita: null, eligioLocal: false, total: 100 })).toBe("cotizacion");
    expect(avanceDe({ visita: null, eligioLocal: false, total: null })).toBeNull();
  });
});

describe("«Por recuperar»", () => {
  it("suma solo a los que entran, y cuenta aparte a los que no tienen valor", () => {
    const { clientes, porRecuperar } = armarLista([
      fila({ ticketId: 1, total: 480 }),
      fila({ ticketId: 2, total: 320.5, ultimoCliente: new Date("2026-10-02T15:00:00Z") }),
      fila({ ticketId: 3, total: null, cotizadoEn: null, visita: new Date("2026-11-14T15:00:00Z") }),
      fila({ ticketId: 4, total: 900, compro: true }),
      fila({ ticketId: 5, total: 700, ultimoCliente: new Date("2026-12-02T15:00:00Z") }),
    ], INICIO, AHORA);
    expect(clientes.map((c) => c.ticketId).sort()).toEqual([1, 2, 3]);
    expect(porRecuperar).toEqual({ monto: 800.5, clientes: 3, sinValor: 1 });
  });

  it("la lista sale del más reciente al más viejo", () => {
    const { clientes } = armarLista([
      fila({ ticketId: 1, ultimoCliente: new Date("2026-10-02T15:00:00Z") }),
      fila({ ticketId: 2, ultimoCliente: new Date("2026-11-28T15:00:00Z") }),
    ], INICIO, AHORA);
    expect(clientes.map((c) => c.ticketId)).toEqual([2, 1]);
  });
});

describe("«Recuperado en el mes»", () => {
  const candidato = (cambios: Partial<CandidatoARecuperado> = {}): CandidatoARecuperado => ({
    ticketId: 1, creadoEn: new Date("2026-11-10T14:00:00Z"), primeraCotizacion: new Date("2026-11-10T15:00:00Z"),
    localOFecha: false, primerClienteDelMes: new Date("2026-12-05T16:00:00Z"), primerAsesorDelMes: new Date("2026-12-05T15:00:00Z"),
    ...cambios,
  });

  it("cotizó en noviembre, un asesor le escribió primero en diciembre y después hay factura: recuperada", () => {
    expect(fueRecuperada(candidato(), "2026-12-09", INICIO, dia)).toBe(true);
  });

  it("vale también si el cliente nunca contestó por chat y solo llegó a comprar", () => {
    expect(fueRecuperada(candidato({ primerClienteDelMes: null }), "2026-12-09", INICIO, dia)).toBe(true);
  });

  it("si el cliente volvió solo (escribió antes que el asesor), no es recuperada", () => {
    expect(fueRecuperada(candidato({ primerClienteDelMes: new Date("2026-12-04T15:00:00Z") }), "2026-12-09", INICIO, dia)).toBe(false);
  });

  it("si nadie le escribió este mes, no es recuperada", () => {
    expect(fueRecuperada(candidato({ primerAsesorDelMes: null, primerClienteDelMes: null }), "2026-12-09", INICIO, dia)).toBe(false);
  });

  it("la factura es anterior al mensaje del asesor: no la recuperó él", () => {
    expect(fueRecuperada(candidato(), "2026-12-03", INICIO, dia)).toBe(false);
  });

  it("un chat que nació este mes no viene de Reactivación", () => {
    expect(fueRecuperada(candidato({ creadoEn: new Date("2026-12-02T14:00:00Z"), primeraCotizacion: new Date("2026-12-02T15:00:00Z") }), "2026-12-09", INICIO, dia)).toBe(false);
  });

  it("de un mes anterior pero sin cotización, local ni día: no estaba en Reactivación", () => {
    expect(fueRecuperada(candidato({ primeraCotizacion: null }), "2026-12-09", INICIO, dia)).toBe(false);
    expect(fueRecuperada(candidato({ primeraCotizacion: null, localOFecha: true }), "2026-12-09", INICIO, dia)).toBe(true);
  });
});

describe("lo que el tablero dice de cada ticket", () => {
  it("días sin respuesta: cuenta desde el último mensaje del cliente si lo último es nuestro", () => {
    const cliente = new Date("2026-12-20T20:00:00Z");
    expect(diasSinRespuesta({ ultimoCliente: cliente, ultimoSaliente: new Date("2026-12-20T20:05:00Z") }, AHORA)).toBe(4);
  });

  it("si lo último es del cliente, nadie le está esperando a él: 0", () => {
    expect(diasSinRespuesta({ ultimoCliente: new Date("2026-12-20T20:00:00Z"), ultimoSaliente: new Date("2026-12-20T19:00:00Z") }, AHORA)).toBe(0);
    expect(diasSinRespuesta({ ultimoCliente: new Date("2026-12-20T20:00:00Z"), ultimoSaliente: null }, AHORA)).toBe(0);
  });

  it("si nunca escribió, no hay número", () => {
    expect(diasSinRespuesta({ ultimoCliente: null, ultimoSaliente: new Date() }, AHORA)).toBeNull();
  });

  const base = { abierto: true, pidioAsesorEn: null, atiendeUnaPersona: false, ultimoCliente: new Date("2026-12-24T15:00:00Z"), ultimoAsesor: null };

  it("necesita asesor: pidió una persona y nadie le escribió después", () => {
    expect(necesitaAsesor({ ...base, pidioAsesorEn: new Date("2026-12-24T15:01:00Z") })).toBe(true);
  });

  it("deja de necesitarlo cuando un asesor le escribe después del pedido", () => {
    expect(necesitaAsesor({ ...base, pidioAsesorEn: new Date("2026-12-24T15:01:00Z"), ultimoAsesor: new Date("2026-12-24T15:10:00Z") })).toBe(false);
  });

  it("necesita asesor: el chat lo lleva una persona y lo último es del cliente", () => {
    expect(necesitaAsesor({ ...base, atiendeUnaPersona: true, ultimoAsesor: new Date("2026-12-24T14:00:00Z") })).toBe(true);
    expect(necesitaAsesor({ ...base, atiendeUnaPersona: true, ultimoAsesor: new Date("2026-12-24T16:00:00Z") })).toBe(false);
  });

  it("un chat que atiende el bot y sin pedido de asesor no lo necesita; uno cerrado tampoco", () => {
    expect(necesitaAsesor(base)).toBe(false);
    expect(necesitaAsesor({ ...base, abierto: false, pidioAsesorEn: new Date("2026-12-24T15:01:00Z") })).toBe(false);
  });
});
