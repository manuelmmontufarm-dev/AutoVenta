import { describe, expect, it } from "vitest";

/**
 * El reparto de las ventas comprobadas por asesor y el detalle para comisiones
 * (checklist v3, R-28…R-30; reunión Manuel–Joaquín del 24-dic-2026).
 *
 * La regla que cambió: una venta se le cuenta al asesor que escribió desde su
 * perfil del panel aunque haya escrito UNA sola vez —antes eso era «Bot solo»—,
 * siempre que la factura traiga el celular del cliente. Lo que NO puede cambiar
 * es el total: solo se reparte lo que ya estaba comprobado.
 */
process.env.OPENAI_API_KEY ||= "test";
process.env.WHATSAPP_TOKEN ||= "test";
process.env.WHATSAPP_APP_SECRET ||= "test";
process.env.WHATSAPP_VERIFY_TOKEN ||= "test";
process.env.WHATSAPP_PHONE_ID ||= "test";
process.env.DATABASE_URL ||= "postgresql://localhost/autoventa_no_se_conecta";

const {
  BOT_SOLO, CELULAR_DEL_LOCAL, CLAVE_DE_ADMINISTRADOR, atribuir, csvDeComisiones, limiteDeLaFactura, nombreDelCsv, repartir,
} = await import("../src/services/ventasPorAsesor.js");
const { cruzar, normalizarFactura } = await import("../src/services/ventasConfirmadas.js");
type Hechos = Parameters<typeof atribuir>[1];
type Venta = Parameters<typeof repartir>[0]["ventas"][number];

/** Hora de Guayaquil → ISO. */
const gye = (dia: string, hora = "10:00") => new Date(`${dia}T${hora}:00-05:00`).toISOString();
const msj = (dia: string, autor: string | null, o: { hora?: string; plantilla?: boolean } = {}) =>
  ({ at: gye(dia, o.hora), autor, plantilla: o.plantilla ?? false });
const hechos = (o: Partial<Hechos>): Hechos => ({ mensajes: [], pidioAsesor: [], cotizaciones: [], ...o });
const FACTURA = limiteDeLaFactura("2026-12-10", null);

let n = 100;
const venta = (o: Partial<Venta> = {}): Venta => ({
  ticketId: ++n, nombre: "Cliente", telefono: "593987109790", total: 400, dia: "2026-12-10", hora: null, facturas: ["002-001-000000123"], ...o,
});

describe("a quién se le cuenta la venta", () => {
  it("R-29: el asesor escribió UNA sola vez desde su perfil → la venta es suya, no «Bot solo»", () => {
    const a = atribuir(FACTURA, hechos({ mensajes: [msj("2026-12-09", "Noemi")] }));
    expect(a).toEqual({ quien: "asesor", asesor: "Noemi", queHizo: "Seguimiento" });
  });

  it("nadie escribió: «Bot solo»", () => {
    expect(atribuir(FACTURA, hechos({}))).toEqual({ quien: "bot", asesor: BOT_SOLO, queHizo: null });
  });

  it("lo escrito desde el celular del local no tiene nombre: «Celular del local»", () => {
    const a = atribuir(FACTURA, hechos({ mensajes: [msj("2026-12-08", null), msj("2026-12-09", "  ")] }));
    expect(a.quien).toBe("celular");
    expect(a.asesor).toBe(CELULAR_DEL_LOCAL);
  });

  it("el asesor de la venta es el ÚLTIMO que escribió desde el panel antes de la factura", () => {
    const a = atribuir(FACTURA, hechos({
      mensajes: [msj("2026-12-07", "Noemi"), msj("2026-12-08", "Carlos"), msj("2026-12-09", null)],
    }));
    // El eco del celular, posterior, no le quita la venta a quien escribió con nombre.
    expect(a.asesor).toBe("Carlos");
  });

  it("lo que se escribe DESPUÉS de la factura no cuenta («gracias por su compra»)", () => {
    const a = atribuir(FACTURA, hechos({ mensajes: [msj("2026-12-11", "Noemi")] }));
    expect(a.quien).toBe("bot");
    const b = atribuir(FACTURA, hechos({ mensajes: [msj("2026-12-09", "Carlos"), msj("2026-12-11", "Noemi")] }));
    expect(b.asesor).toBe("Carlos");
  });

  it("con hora de emisión, el corte es esa hora entera; sin hora, el día entero", () => {
    const tarde = hechos({ mensajes: [msj("2026-12-10", "Noemi", { hora: "17:30" })] });
    expect(atribuir(limiteDeLaFactura("2026-12-10", 15), tarde).quien).toBe("bot");
    expect(atribuir(limiteDeLaFactura("2026-12-10", null), tarde).quien).toBe("asesor");
    const mismaHora = hechos({ mensajes: [msj("2026-12-10", "Noemi", { hora: "15:40" })] });
    expect(atribuir(limiteDeLaFactura("2026-12-10", 15), mismaHora).quien).toBe("asesor");
  });

  it("la clave de administrador no es un asesor", () => {
    const a = atribuir(FACTURA, hechos({ mensajes: [msj("2026-12-09", "clave admin")] }));
    expect(a).toMatchObject({ quien: "admin", asesor: CLAVE_DE_ADMINISTRADOR });
    // Y no le gana a un asesor con nombre que escribió antes.
    const b = atribuir(FACTURA, hechos({ mensajes: [msj("2026-12-08", "Noemi"), msj("2026-12-09", "clave admin")] }));
    expect(b.asesor).toBe("Noemi");
  });
});

describe("qué hizo el asesor", () => {
  it("«Necesita asesor»: el cliente lo pidió antes de su primer mensaje", () => {
    const a = atribuir(FACTURA, hechos({ mensajes: [msj("2026-12-09", "Noemi")], pidioAsesor: [gye("2026-12-09", "09:00")] }));
    expect(a.queHizo).toBe("Necesita asesor");
    // Si lo pidió después de que el asesor ya había escrito, no.
    const b = atribuir(FACTURA, hechos({ mensajes: [msj("2026-12-08", "Noemi")], pidioAsesor: [gye("2026-12-09")] }));
    expect(b.queHizo).toBe("Seguimiento");
  });

  it("«Reactivación»: escribió con plantilla (ventana cerrada)", () => {
    const a = atribuir(FACTURA, hechos({ mensajes: [msj("2026-12-09", "Noemi", { plantilla: true })] }));
    expect(a.queHizo).toBe("Reactivación");
  });

  it("«Reactivación»: escribió más de 30 días después de la cotización", () => {
    const a = atribuir(FACTURA, hechos({ mensajes: [msj("2026-12-09", "Noemi")], cotizaciones: [gye("2026-11-01")] }));
    expect(a.queHizo).toBe("Reactivación");
    const b = atribuir(FACTURA, hechos({ mensajes: [msj("2026-12-09", "Noemi")], cotizaciones: [gye("2026-11-20")] }));
    expect(b.queHizo).toBe("Seguimiento");
    // Una cotización nueva, a días del mensaje, manda sobre la vieja.
    const c = atribuir(FACTURA, hechos({ mensajes: [msj("2026-12-09", "Noemi")], cotizaciones: [gye("2026-10-01"), gye("2026-12-05")] }));
    expect(c.queHizo).toBe("Seguimiento");
  });

  it("mira lo que hizo el asesor de la venta, no el que escribió antes", () => {
    const a = atribuir(FACTURA, hechos({
      mensajes: [msj("2026-12-01", "Carlos", { plantilla: true }), msj("2026-12-09", "Noemi")],
    }));
    expect(a).toMatchObject({ asesor: "Noemi", queHizo: "Seguimiento" });
  });
});

describe("el reparto: cambia quién, no cuánto", () => {
  const v1 = venta({ total: 400 });
  const v2 = venta({ total: 250.5 });
  const v3 = venta({ total: 180 });
  const v4 = venta({ total: 90 });
  const v5 = venta({ total: 320 });
  const todo = new Map<number, Hechos>([
    [v1.ticketId, hechos({ mensajes: [msj("2026-12-09", "Noemi")] })],
    [v2.ticketId, hechos({ mensajes: [msj("2026-12-08", "Noemi"), msj("2026-12-09", "Noemi")] })],
    [v3.ticketId, hechos({ mensajes: [msj("2026-12-09", "Carlos")] })],
    [v4.ticketId, hechos({ mensajes: [msj("2026-12-09", null)] })],
  ]);
  const r = repartir({ ventas: [v1, v2, v3, v4, v5], hechos: todo });

  it("el total es el de las ventas comprobadas: ni una más, ni un dólar más", () => {
    expect(r.total).toEqual({ ventas: 5, monto: 1240.5 });
    expect(r.porAsesor.reduce((s, g) => s + g.ventas, 0)).toBe(5);
    expect(Math.round(r.porAsesor.reduce((s, g) => s + g.monto, 0) * 100) / 100).toBe(1240.5);
  });

  it("R-28: ventas y monto por nombre, y «Bot solo» al final", () => {
    expect(r.porAsesor).toEqual([
      { nombre: "Noemi", quien: "asesor", ventas: 2, monto: 650.5 },
      { nombre: "Carlos", quien: "asesor", ventas: 1, monto: 180 },
      { nombre: CELULAR_DEL_LOCAL, quien: "celular", ventas: 1, monto: 90 },
      { nombre: BOT_SOLO, quien: "bot", ventas: 1, monto: 320 },
    ]);
  });

  it("«Bot solo» sale aunque esté en cero", () => {
    const solo = repartir({ ventas: [v1], hechos: todo });
    expect(solo.porAsesor.at(-1)).toEqual({ nombre: BOT_SOLO, quien: "bot", ventas: 0, monto: 0 });
  });

  it("solo comisiona la venta de un asesor con nombre", () => {
    const fila = (id: number) => r.detalle.find((f) => f.ticketId === id)!;
    expect(fila(v1.ticketId)).toMatchObject({ cuenta: true, celularEnFactura: true, asesor: "Noemi", motivo: "" });
    expect(fila(v4.ticketId)).toMatchObject({ cuenta: false, asesor: CELULAR_DEL_LOCAL });
    expect(fila(v5.ticketId)).toMatchObject({ cuenta: false, asesor: BOT_SOLO, queHizo: null });
  });

  it("R-30: sin celular en la factura NO cuenta, aunque el asesor la haya trabajado", () => {
    const ganado = { ticketId: 900, nombre: "Pedro", telefono: "593999000111", total: 500, dia: "2026-12-12", cerradoAt: gye("2026-12-12", "16:00") };
    const con = repartir({
      ventas: [v1],
      ganadosSinComprobar: [ganado],
      hechos: new Map([...todo, [900, hechos({ mensajes: [msj("2026-12-11", "Noemi")] })]]),
    });
    const fila = con.detalle.find((f) => f.ticketId === 900)!;
    expect(fila).toMatchObject({ celularEnFactura: false, cuenta: false, asesor: "Noemi", queHizo: "Seguimiento", venta: 500 });
    expect(fila.motivo).toMatch(/no trae el celular/);
    // No suma arriba: el total sigue siendo el de las comprobadas.
    expect(con.total).toEqual({ ventas: 1, monto: 400 });
    expect(con.porAsesor.find((g) => g.nombre === "Noemi")).toMatchObject({ ventas: 1, monto: 400 });
    expect(con.sinComprobar).toEqual({ ventas: 1, monto: 500 });
  });

  it("un ganado a mano que SÍ tiene factura no sale dos veces", () => {
    const con = repartir({
      ventas: [v1],
      ganadosSinComprobar: [{ ticketId: v1.ticketId, nombre: "Cliente", telefono: v1.telefono, total: 400, dia: "2026-12-10", cerradoAt: gye("2026-12-10") }],
      hechos: todo,
    });
    expect(con.detalle).toHaveLength(1);
    expect(con.sinComprobar.ventas).toBe(0);
  });
});

describe("del cruce al reparto", () => {
  it("el cruce no cambia de forma: mismas ventas y mismo total; solo suma `escribioAsesor`", () => {
    const f = normalizarFactura({
      tipo_documento: "FAC", anulado: false, documento: "002-001-000000777", fecha_emision: "11/08/2026", total: "200",
      cliente: { razon_social: "CLIENTE", telefonos: "0987109790" },
      detalles: [{ producto_nombre: "KENDA 205/55R16 91 V KR203 TL", cantidad: "2", precio: "86.96", porcentaje_descuento: "0" }],
    })!;
    const chat = { id: 1, phone: "593987109790", name: "Ana", primerDia: "2026-08-10", tieneMedida: true, cotizaciones: 1, mensajesCliente: 6, mensajesBot: 10 };
    const [unaVez] = cruzar([f], [{ ...chat, mensajesAsesor: 1 }]).ventas;
    // Lo de siempre sigue igual (lo usan el festejo de ventas y «Para cerrar»)…
    expect(unaVez).toMatchObject({ ticketId: 1, total: 200, atendio: "bot", grupo: "bot" });
    // …y ahora se sabe que una persona escribió.
    expect(unaVez.escribioAsesor).toBe(true);
    expect(cruzar([f], [{ ...chat, mensajesAsesor: 0 }]).ventas[0].escribioAsesor).toBe(false);
  });
});

describe("«Descargar mes» (CSV)", () => {
  const filas = repartir({
    ventas: [
      venta({ ticketId: 1, nombre: "Ana; la de \"Llantas\"", total: 1250.5, dia: "2026-12-10" }),
      venta({ ticketId: 2, nombre: "=HYPERLINK(\"x\")", total: 90, dia: "2026-12-09" }),
    ],
    ganadosSinComprobar: [{ ticketId: 3, nombre: null, telefono: "593 99 900 0111", total: null, dia: "2026-12-08", cerradoAt: gye("2026-12-08", "18:00") }],
    hechos: new Map<number, Hechos>([
      [1, hechos({ mensajes: [msj("2026-12-09", "Noemi", { plantilla: true })] })],
      [3, hechos({ mensajes: [msj("2026-12-07", "Carlos")] })],
    ]),
  }).detalle;
  const csv = csvDeComisiones(filas);
  const lineas = csv.replace(/^\uFEFF/, "").trimEnd().split("\r\n");

  it("lleva BOM, cabecera con las columnas del checklist y una fila por venta", () => {
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(lineas[0]).toBe("Cliente;Celular;Celular en factura;Qué hizo el asesor;Asesor;Venta;Cuenta;Por qué no cuenta;Fecha;Facturas;Ticket");
    expect(lineas).toHaveLength(4);
  });

  it("cada fila dice Sí/Falta, qué hizo, el asesor, la venta y Cuenta/No cuenta", () => {
    expect(lineas[1]).toBe("\"Ana; la de \"\"Llantas\"\"\";593987109790;Sí;Reactivación;Noemi;1250,50;Cuenta;;2026-12-10;002-001-000000123;1");
    expect(lineas[3]).toBe("Sin nombre;593999000111;Falta;Seguimiento;Carlos;;No cuenta;la factura no trae el celular del cliente;2026-12-08;;3");
  });

  it("un nombre que empieza con «=» no llega a Excel como fórmula", () => {
    expect(lineas[2].startsWith("\"'=HYPERLINK(")).toBe(true);
    expect(lineas[2]).toContain(";No cuenta;la vendió el bot solo;");
  });

  it("sin sistema contable la columna se llama «Factura registrada»", () => {
    expect(csvDeComisiones([], "registro")).toContain(";Factura registrada;");
    expect(nombreDelCsv("2026-12")).toBe("comisiones-2026-12.csv");
    expect(nombreDelCsv("todos")).toBe("comisiones-todos.csv");
  });
});

describe("el detalle para comisiones es solo de Depot (Manuel, 24-dic-2026)", () => {
  it("lo declara el perfil de Depot y ningún otro", async () => {
    const { DEPOT } = await import("../src/negocio/negocios/depot.js");
    const otros = await Promise.all([import("../src/negocio/negocios/mundillantas.js"), import("../src/negocio/negocios/ejemplo.js")]);
    expect(DEPOT.comisionesPorAsesor).toBe(true);
    for (const m of otros) {
      for (const perfil of Object.values(m)) {
        if (perfil && typeof perfil === "object" && "id" in perfil) expect((perfil as { comisionesPorAsesor?: boolean }).comisionesPorAsesor ?? false).toBe(false);
      }
    }
  });
});
