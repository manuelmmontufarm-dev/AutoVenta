import { describe, expect, it } from "vitest";

/**
 * LOS DÍAS CERRADOS QUE EL NEGOCIO CARGA EN AJUSTES (24-dic-2026).
 *
 * Depot cargó el 23-dic a las 10:43 que cerraba del 24 al 27. A las 12:11 el
 * bot le ofreció a Juan (conv 61850) «Mañana» (24) y «El viernes» (25): las
 * funciones que contestan «¿abre ese día?» miraban solo el día de la semana y
 * nunca `excepciones`. Pasó en 6 chats, y a dos visitas del 24 les llegó «Ya
 * tenemos listas sus llantas». Las fechas y el horario son los de producción.
 */
process.env.OPENAI_API_KEY ||= "test";
process.env.DATABASE_URL ||= "postgresql://test@localhost/test";

const {
  StoreHoursSchema, DIAS_SEMANA, algunLocalAbre, localAbre, localAtiendeALaHora, siguienteDiaAbierto, visitaEnDiaCerrado, motivoDelCierreEspecial,
} = await import("../src/services/settings.js");
const { botonesParaBloque, diasSugeridos } = await import("../src/domain/botones.js");
const { buildContextualFollowUpMessage } = await import("../src/domain/followUpMessages.js");

const tramo = (open: string, close: string, closed = false) => ({ open, close, closed });
const semana = (sabado: string) => Object.fromEntries(DIAS_SEMANA.map((d) => [
  d, d === "dom" ? tramo("08:30", "14:30", true) : tramo("08:30", d === "sab" ? sabado : "17:30"),
]));
const NAVIDAD = ["2026-12-24", "2026-12-25", "2026-12-26", "2026-12-27"]
  .map((fecha) => ({ fecha, motivo: "NAVIDAD", open: "08:30", close: "17:30", closed: true }));

const DEPOT = StoreHoursSchema.parse({
  cumbaya: { dias: semana("14:30"), excepciones: NAVIDAD },
  quitoSur: { dias: semana("17:30"), excepciones: NAVIDAD },
});
/** 10:00 en Quito, el relleno con que se guarda una visita sin hora. */
const dia = (iso: string, horaQuito = 10) => new Date(Date.parse(`${iso}T00:00:00Z`) + (horaQuito + 5) * 3_600_000);
/** Miércoles 23-dic, 12:11 en Quito: cuando le salieron los botones a Juan. */
const JUAN = new Date("2026-12-23T17:11:00Z");

describe("una fecha cerrada en el calendario está cerrada", () => {
  it("los botones de Juan saltan Navidad y ofrecen lunes 28 y martes 29", () => {
    const bloque = botonesParaBloque("¿Qué día cree que puede pasar por *Depot Tire Cumbayá*? 📅", {
      ciclo: 1, ahora: JUAN, mensajeDelCliente: "Cumbayá", estaAbierto: (f) => algunLocalAbre(DEPOT, f),
    });
    expect(bloque?.botones.map((b) => [b.id, b.titulo])).toEqual([
      ["dia:2026-12-28:c1", "El lunes"], ["dia:2026-12-29:c1", "El martes"], ["dia:otro:c1", "Otro día"],
    ]);
  });

  it("no se agenda una visita del 24 al 27, y sí la del lunes 28", () => {
    for (const { fecha } of NAVIDAD) expect(localAbre(DEPOT, "cumbaya", dia(fecha))).toBe(false);
    expect(localAbre(DEPOT, "cumbaya", dia("2026-12-28"))).toBe(true);
    expect(localAbre(DEPOT, null, dia("2026-12-25"))).toBe(false);
  });

  it("el siguiente día abierto después del 24 es el lunes 28", () => {
    expect(siguienteDiaAbierto(DEPOT, "cumbaya", dia("2026-12-24"))?.toISOString().slice(0, 10)).toBe("2026-12-28");
  });

  it("un cierre de más de una semana también encuentra el día en que se vuelve a abrir", () => {
    const vacaciones = Array.from({ length: 10 }, (_, i) => ({
      fecha: `2027-02-${String(i + 1).padStart(2, "0")}`, motivo: "", open: "08:30", close: "17:30", closed: true,
    }));
    const h = StoreHoursSchema.parse({ cumbaya: { dias: semana("14:30"), excepciones: vacaciones } });
    expect(siguienteDiaAbierto(h, "cumbaya", dia("2027-02-01"))?.toISOString().slice(0, 10)).toBe("2027-02-11");
  });

  it("la fecha se lee en Quito: el 23 a las 22:00 todavía es 23", () => {
    expect(algunLocalAbre(DEPOT, new Date("2026-12-24T03:00:00Z"))).toBe(true);
  });

  it("el cierre de una fecha dice su motivo; el domingo de siempre no tiene", () => {
    expect(motivoDelCierreEspecial(DEPOT, "cumbaya", dia("2026-12-25"))).toBe("NAVIDAD");
    expect(motivoDelCierreEspecial(DEPOT, "cumbaya", dia("2027-01-03"))).toBeNull();
  });

  it("a ninguna hora del día cerrado se atiende", () => {
    expect(localAtiendeALaHora(DEPOT, "cumbaya", dia("2026-12-24", 10))).toBe(false);
  });
});

describe("la excepción manda sobre la semana en los dos sentidos", () => {
  const h = StoreHoursSchema.parse({
    cumbaya: { dias: semana("14:30"), excepciones: [
      { fecha: "2026-12-31", motivo: "FIN DE AÑO", open: "08:30", close: "12:00", closed: false },
      { fecha: "2027-01-03", motivo: "Domingo abierto", open: "09:00", close: "13:00", closed: false },
    ] },
    quitoSur: { dias: semana("17:30"), excepciones: [{ fecha: "2026-12-31", motivo: "", closed: true }] },
  });

  it("medio día: el 31 abre Cumbayá hasta las 12:00", () => {
    expect(localAbre(h, "cumbaya", dia("2026-12-31"))).toBe(true);
    expect(localAtiendeALaHora(h, "cumbaya", dia("2026-12-31", 11))).toBe(true);
    expect(localAtiendeALaHora(h, "cumbaya", dia("2026-12-31", 15))).toBe(false);
  });

  it("un domingo que se abre especialmente cuenta como abierto", () => {
    expect(localAbre(h, "cumbaya", dia("2027-01-03"))).toBe(true);
  });

  it("si un solo local cierra, cierra ese y no el otro", () => {
    expect(localAbre(h, "quitoSur", dia("2026-12-31"))).toBe(false);
    expect(visitaEnDiaCerrado(h, "Depot Tire Quito Sur", dia("2026-12-31"))).toBe(true);
    expect(visitaEnDiaCerrado(h, "Depot Tire Cumbayá", dia("2026-12-31"))).toBe(false);
    expect(visitaEnDiaCerrado(h, null, dia("2026-12-31"))).toBe(false);
    expect(diasSugeridos(dia("2026-12-30"), (f) => localAbre(h, "quitoSur", f)).map((d) => d.titulo)).toEqual(["El viernes", "El sábado"]);
  });
});

describe("el seguimiento de una visita que cayó en día cerrado", () => {
  const visita = { stage: "seguimiento_venta" as const, name: "Manolo", nearestStore: "Depot Tire Cumbayá", visitDate: dia("2026-12-24"), quoteNumber: "COT-1", visitaEnDiaCerrado: true };

  it.each([["la víspera", "2026-12-23"], ["el mismo día", "2026-12-24"]])("%s avisa que cierra y pregunta otro día", (_n, hoy) => {
    for (const kind of ["in_window_first", "in_window_second"] as const) {
      const texto = buildContextualFollowUpMessage(visita, kind, dia(hoy));
      expect(texto).toMatch(/jueves 24 de diciembre/);
      expect(texto).toMatch(/cerrad/);
      expect(texto).toMatch(/¿Qué día le queda mejor/);
      expect(texto).not.toMatch(/le esperamos|no se olvide/i);
    }
  });

  it("al día siguiente no le reclama que no llegó", () => {
    const texto = buildContextualFollowUpMessage(visita, "in_window_first", dia("2026-12-28"));
    expect(texto).toMatch(/estuvo cerrado/);
    expect(texto).not.toMatch(/no alcanzó a pasar|le esperábamos/i);
  });
});
