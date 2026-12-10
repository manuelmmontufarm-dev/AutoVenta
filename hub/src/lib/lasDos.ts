/*
 * Las cuentas de «Las dos marcas» que no pintan nada: se prueban solas
 * (`app/test/lasDosMetricas.test.ts`).
 */
import type { Ticket } from "../data/types";

type Par<T> = Record<"propia" | "hermana", T>;

/**
 * ¿La diferencia entre dos proporciones es más grande que el ruido? Prueba de
 * dos proporciones con el límite de tres sigmas de los gráficos de control:
 * dentro de ±3σ es suerte, no «mejor» ni «peor».
 */
export function veredictoDeLaDiferencia(x1: number, n1: number, x2: number, n2: number): "real" | "suerte" | "pocos" {
  if (n1 < 10 || n2 < 10) return "pocos";
  const p = (x1 + x2) / (n1 + n2);
  const error = Math.sqrt(p * (1 - p) * (1 / n1 + 1 / n2));
  if (!(error > 0)) return "suerte";
  return Math.abs((x1 / n1 - x2 / n2) / error) >= 3 ? "real" : "suerte";
}

const tel9 = (telefono: string) => telefono.replace(/\D/g, "").slice(-9);

/** Los clientes que tienen chat en las dos marcas: se cruzan por los últimos 9 dígitos del teléfono. */
export function clientesEnLasDos(propia: readonly Ticket[], hermana: readonly Ticket[]): Array<Par<Ticket>> {
  const masReciente = (lista: readonly Ticket[]) => {
    const porTel = new Map<string, Ticket>();
    for (const t of lista) {
      const k = tel9(t.telefono);
      if (k.length < 9) continue;
      const ya = porTel.get(k);
      if (!ya || t.ultimaActividad > ya.ultimaActividad) porTel.set(k, t);
    }
    return porTel;
  };
  const a = masReciente(propia), b = masReciente(hermana);
  const ambos: Array<Par<Ticket>> = [];
  for (const [k, t] of a) {
    const otro = b.get(k);
    if (otro) ambos.push({ propia: t, hermana: otro });
  }
  const ultima = (p: Par<Ticket>) => (p.propia.ultimaActividad > p.hermana.ultimaActividad ? p.propia.ultimaActividad : p.hermana.ultimaActividad);
  return ambos.sort((x, y) => ultima(y).localeCompare(ultima(x)));
}
