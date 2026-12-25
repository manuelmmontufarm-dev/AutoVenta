import { describe, expect, it } from "vitest";

process.env.OPENAI_API_KEY ||= "test";
process.env.WHATSAPP_TOKEN ||= "test";
process.env.WHATSAPP_APP_SECRET ||= "test";
process.env.WHATSAPP_VERIFY_TOKEN ||= "test";
process.env.WHATSAPP_PHONE_ID ||= "test";
process.env.DATABASE_URL ||= "postgresql://localhost/no_se_usa";

const {
  GRUPOS, MARGEN_DIAS, TOPE_MAXIMO, TOPE_POR_DEFECTO, ajusteSaneado, evaluarCliente, grupoDelTelefono, leConviene,
} = await import("../src/services/reactivacionAutomatica.js");
type Cliente = import("../src/services/reactivacionAutomatica.js").ClienteQueCotizo;

/**
 * Reactivación automática (checklist v3, R-27): las reglas que no necesitan
 * base. Quién cae en qué grupo, a quién le toca y a quién no, y que el ajuste
 * nace apagado diga lo que diga la base.
 */
const AHORA = new Date("2026-12-28T15:00:00.000Z");
const hace = (dias: number) => new Date(AHORA.getTime() - dias * 86_400_000);

function cliente(cambio: Partial<Cliente> = {}): Cliente {
  return {
    id: 1, phone: "593990000002", name: "María José", cycle: 1, ultimaCotizacion: hace(8),
    medida: "205/55R16", total: 320, ultimoMensaje: hace(8), baja: false, molesto: false,
    comproSegunElPanel: false, yaReactivado: false, asesorAtendiendo: false,
    etapa: "seguimiento_venta", dioDia: false, eligioLocal: false, ...cambio,
  };
}
const nadie = new Set<number>();

describe("los grupos por último dígito", () => {
  it("0-1 son el grupo de control (sin mensaje), 2-5 esperan 7 días y 6-9 esperan 14", () => {
    const g = (ultimo: number) => grupoDelTelefono(`59399000000${ultimo}`);
    expect([0, 1].map((d) => g(d)?.envia)).toEqual([false, false]);
    expect([2, 3, 4, 5].map((d) => [g(d)?.dias, g(d)?.envia])).toEqual([[7, true], [7, true], [7, true], [7, true]]);
    expect([6, 7, 8, 9].map((d) => [g(d)?.dias, g(d)?.envia])).toEqual([[14, true], [14, true], [14, true], [14, true]]);
  });

  it("los diez dígitos tienen grupo y ninguno está en dos", () => {
    const todos = GRUPOS.flatMap((g) => g.digitos);
    expect([...todos].sort()).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
  });

  it("mira el último dígito aunque el teléfono venga con signos; sin dígitos no hay grupo", () => {
    expect(grupoDelTelefono("+593 99 000-0007")?.grupo).toBe("dias_14");
    expect(grupoDelTelefono("")).toBeNull();
    expect(grupoDelTelefono(null)).toBeNull();
  });
});

describe("a quién le conviene escribirle (Manuel, 24-dic-2026: solo a los que estadísticamente vuelven)", () => {
  it("a quien está en «seguimiento de venta», dio día de visita o eligió local", () => {
    expect(leConviene({ etapa: "seguimiento_venta", dioDia: false, eligioLocal: false })).toBe(true);
    expect(leConviene({ etapa: "cotizacion_enviada", dioDia: true, eligioLocal: false })).toBe(true);
    expect(leConviene({ etapa: "cotizacion_enviada", dioDia: false, eligioLocal: true })).toBe(true);
  });

  it("a quien cotizó y no dio ninguna señal, no: ni aunque le toque por fecha", () => {
    for (const etapa of ["nuevo", "medida_confirmada", "seleccionando", "cotizacion_enviada"]) {
      expect(leConviene({ etapa, dioDia: false, eligioLocal: false }), etapa).toBe(false);
      expect(evaluarCliente(cliente({ etapa }), AHORA, nadie).motivo, etapa).toBe("no_conviene");
    }
  });
});

describe("a quién le toca", () => {
  it("le toca al cumplir los días de su grupo, no antes", () => {
    expect(evaluarCliente(cliente({ ultimaCotizacion: hace(6), ultimoMensaje: hace(6) }), AHORA, nadie).motivo).toBe("aun_no_le_toca");
    expect(evaluarCliente(cliente({ ultimaCotizacion: hace(7), ultimoMensaje: hace(7) }), AHORA, nadie))
      .toMatchObject({ motivo: null, grupo: "dias_7", dias: 7, diasDesdeCotizacion: 7 });
  });

  it("el mismo cliente con teléfono terminado en 8 espera 14 días", () => {
    expect(evaluarCliente(cliente({ phone: "593990000008" }), AHORA, nadie).motivo).toBe("aun_no_le_toca");
    expect(evaluarCliente(cliente({ phone: "593990000008", ultimaCotizacion: hace(15), ultimoMensaje: hace(15) }), AHORA, nadie))
      .toMatchObject({ motivo: null, grupo: "dias_14" });
  });

  it("al grupo de control también «le toca» a los 7 días: ahí se lo anota, sin mensaje", () => {
    expect(evaluarCliente(cliente({ phone: "593990000001" }), AHORA, nadie)).toMatchObject({ motivo: null, grupo: "control", dias: 7 });
  });

  it("a quien cotizó hace demasiado no se le escribe solo: queda para el asesor", () => {
    const viejo = hace(7 + MARGEN_DIAS);
    expect(evaluarCliente(cliente({ ultimaCotizacion: viejo, ultimoMensaje: viejo }), AHORA, nadie).motivo).toBe("fuera_de_plazo");
  });

  it("ni a quien pidió la baja, ni al molesto, ni a quien compró, ni a quien ya se reactivó", () => {
    expect(evaluarCliente(cliente({ baja: true }), AHORA, nadie).motivo).toBe("baja");
    expect(evaluarCliente(cliente({ molesto: true }), AHORA, nadie).motivo).toBe("molesto");
    expect(evaluarCliente(cliente({ comproSegunElPanel: true }), AHORA, nadie).motivo).toBe("compro");
    expect(evaluarCliente(cliente({ id: 7 }), AHORA, new Set([7])).motivo).toBe("compro");
    expect(evaluarCliente(cliente({ yaReactivado: true }), AHORA, nadie).motivo).toBe("ya_reactivado");
  });

  it("ni con mensajes en los últimos tres días, ni con un asesor atendiendo, ni sin medida", () => {
    expect(evaluarCliente(cliente({ ultimoMensaje: hace(2) }), AHORA, nadie).motivo).toBe("mensaje_reciente");
    expect(evaluarCliente(cliente({ asesorAtendiendo: true }), AHORA, nadie).motivo).toBe("asesor_atendiendo");
    expect(evaluarCliente(cliente({ medida: "  " }), AHORA, nadie).motivo).toBe("sin_medida");
  });

  it("la baja gana aunque le toque por fecha", () => {
    expect(evaluarCliente(cliente({ baja: true, ultimaCotizacion: hace(7) }), AHORA, nadie).motivo).toBe("baja");
  });
});

describe("el ajuste", () => {
  it("sin nada guardado está apagado y con tope 10", () => {
    expect(ajusteSaneado(undefined)).toEqual({ activo: false, topeDiario: TOPE_POR_DEFECTO });
    expect(TOPE_POR_DEFECTO).toBe(10);
  });

  it("solo `true` lo prende; un tope raro vuelve a 10 y uno enorme se recorta", () => {
    expect(ajusteSaneado({ activo: "si", topeDiario: 0 })).toEqual({ activo: false, topeDiario: 10 });
    expect(ajusteSaneado({ activo: true, topeDiario: 5000 })).toEqual({ activo: true, topeDiario: TOPE_MAXIMO });
    expect(ajusteSaneado({ activo: true, topeDiario: 4 })).toEqual({ activo: true, topeDiario: 4 });
  });
});
