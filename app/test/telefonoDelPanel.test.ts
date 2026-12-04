import { describe, expect, it } from "vitest";
// El panel no tiene suite propia: su formato de teléfono es puro (sin DOM ni
// React), así que se prueba desde acá, como otras pruebas de app/test que
// importan de fuera de app/src.
import {
  clienteConTelefono,
  coincideTelefono,
  mismoNumero,
  telefonoLegible,
  telefonoParaCopiar,
} from "../../hub/src/lib/format";

describe("telefonoLegible: el número como lo escribe un asesor en Ecuador", () => {
  it("celular ecuatoriano: 0 adelante y grupos 3-3-4", () => {
    expect(telefonoLegible("593991234567")).toBe("099 123 4567");
    expect(telefonoLegible("593987654321")).toBe("098 765 4321");
  });

  it("acepta el wa_id con + o espacios", () => {
    expect(telefonoLegible("+593 99 123 4567")).toBe("099 123 4567");
  });

  it("fijo ecuatoriano: 0 + provincia y 3-4", () => {
    expect(telefonoLegible("59322345678")).toBe("02 234 5678");
  });

  it("ya escrito a la ecuatoriana se agrupa igual", () => {
    expect(telefonoLegible("0991234567")).toBe("099 123 4567");
  });

  it("de otro país: completo y con su +", () => {
    expect(telefonoLegible("573001234567")).toBe("+573001234567");
    expect(telefonoLegible("14155550123")).toBe("+14155550123");
  });

  it("lo que no es número sale tal cual", () => {
    expect(telefonoLegible("demo-cliente-1")).toBe("demo-cliente-1");
    expect(telefonoLegible("123")).toBe("123");
  });

  it("para copiar: lo mismo que se ve, sin espacios", () => {
    expect(telefonoParaCopiar("593991234567")).toBe("0991234567");
    expect(telefonoParaCopiar("573001234567")).toBe("+573001234567");
  });
});

describe("coincideTelefono: el buscador encuentra por número", () => {
  const wa = "593991234567";
  it.each([
    "0991234567",
    "099 123 4567",
    "991234567",
    "99 123 4567",
    "593991234567",
    "+593 99 123 4567",
    "+593-99-123-4567",
    "4567",
    "123 45",
    "099123",
  ])("«%s» encuentra al 593991234567", (q) => {
    expect(coincideTelefono(wa, q)).toBe(true);
  });

  it.each(["0981234567", "Juan", "205/55", "12", ""])("«%s» no", (q) => {
    expect(coincideTelefono(wa, q)).toBe(false);
  });

  it("un número de otro país se encuentra por sus cifras", () => {
    expect(coincideTelefono("573001234567", "+57 300 123")).toBe(true);
  });
});

describe("clienteConTelefono: nombre · número, sin repetir", () => {
  it("con nombre: los dos", () => {
    expect(clienteConTelefono("Juan Pérez", "593991234567")).toBe("Juan Pérez · 099 123 4567");
  });
  it("sin nombre: solo el número, una vez", () => {
    expect(clienteConTelefono(null, "593991234567")).toBe("099 123 4567");
    expect(clienteConTelefono("  ", "593991234567")).toBe("099 123 4567");
  });
  it("si el «nombre» es el mismo número, sale una vez y bien escrito", () => {
    expect(clienteConTelefono("593991234567", "593991234567")).toBe("099 123 4567");
    expect(mismoNumero("0991234567", "593991234567")).toBe(true);
    expect(mismoNumero("Juan 2", "593991234567")).toBe(false);
  });
  it("sin número: solo el nombre", () => {
    expect(clienteConTelefono("Juan", null)).toBe("Juan");
  });
});
