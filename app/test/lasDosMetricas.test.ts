import { describe, expect, it } from "vitest";
import { clientesEnLasDos, veredictoDeLaDiferencia } from "../../hub/src/lib/lasDos";
import type { Ticket } from "../../hub/src/data/types";

const ticket = (id: number, telefono: string, ultimaActividad: string): Ticket =>
  ({ id, telefono, nombre: null, ultimaActividad } as unknown as Ticket);

describe("Las dos marcas: clientes que escribieron a las dos", () => {
  it("cruza por los últimos 9 dígitos, aunque el teléfono venga escrito distinto", () => {
    const cruces = clientesEnLasDos(
      [ticket(1, "593987000111", "2026-12-09T10:00:00Z"), ticket(2, "593987000222", "2026-12-08T10:00:00Z")],
      [ticket(11, "0987000111", "2026-12-07T10:00:00Z"), ticket(12, "593999999999", "2026-12-09T10:00:00Z")],
    );
    expect(cruces).toHaveLength(1);
    expect(cruces[0].propia.id).toBe(1);
    expect(cruces[0].hermana.id).toBe(11);
  });

  it("un cliente con varios chats en una marca cuenta una vez, con el más reciente", () => {
    const cruces = clientesEnLasDos(
      [ticket(1, "593987000111", "2026-12-01T10:00:00Z"), ticket(5, "593987000111", "2026-12-09T10:00:00Z")],
      [ticket(11, "593987000111", "2026-12-07T10:00:00Z")],
    );
    expect(cruces).toHaveLength(1);
    expect(cruces[0].propia.id).toBe(5);
  });

  it("un teléfono incompleto no cruza con nadie", () => {
    expect(clientesEnLasDos([ticket(1, "1234", "2026-12-01T10:00:00Z")], [ticket(2, "1234", "2026-12-01T10:00:00Z")])).toHaveLength(0);
  });
});

describe("Las dos marcas: ¿la diferencia es real o es suerte?", () => {
  it("con menos de 10 casos en una marca no opina", () => {
    expect(veredictoDeLaDiferencia(5, 9, 50, 100)).toBe("pocos");
  });
  it("14 % contra 32 % con 148 y 34 chats puede ser suerte (no pasa de tres sigmas)", () => {
    expect(veredictoDeLaDiferencia(21, 148, 11, 34)).toBe("suerte");
  });
  it("una diferencia grande con muchos casos es real", () => {
    expect(veredictoDeLaDiferencia(100, 1000, 300, 1000)).toBe("real");
  });
  it("si ninguna de las dos tiene casos, no divide por cero", () => {
    expect(veredictoDeLaDiferencia(0, 50, 0, 50)).toBe("suerte");
  });
});
