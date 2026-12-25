/**
 * PRUEBA PAR / IMPAR (checklist v3, 24-dic-2026).
 *
 * Una sola regla para todas las pruebas A/B del bot que se reparten por
 * cliente: el ÚLTIMO DÍGITO del teléfono. Par = variante A (lo de siempre),
 * impar = variante B (lo nuevo). Es estable —el mismo cliente cae siempre en el
 * mismo grupo— y se puede recalcular después desde la base sin haber guardado
 * nada, pero cada pieza que la usa la guarda igual en `metadata.variante` para
 * que medir no dependa de repetir la cuenta.
 *
 * Puro: sin base ni red.
 */
export type Variante = "A" | "B";

/** El último dígito del teléfono, o null si no trae ninguno. */
export function ultimoDigito(telefono: string | null | undefined): number | null {
  const digitos = (telefono ?? "").replace(/\D/g, "");
  return digitos ? Number(digitos[digitos.length - 1]) : null;
}

/**
 * Par → "A" (control), impar → "B". Sin dígitos, "A": ante la duda, lo de
 * siempre.
 */
export function varianteDelTelefono(telefono: string | null | undefined): Variante {
  const digito = ultimoDigito(telefono);
  return digito !== null && digito % 2 === 1 ? "B" : "A";
}

/** Lo prende el freno del laboratorio (services/laboratorio.ts) si el cierre corto hace daño. */
let cierreCortoFrenado = false;
export function ponerFrenoDelCierreCorto(frenado: boolean): void {
  cierreCortoFrenado = frenado;
}

/** El cierre que recibe este teléfono hoy: el de su grupo, o el de siempre si la prueba se frenó. */
export function varianteDelCierre(telefono: string | null | undefined): Variante {
  return cierreCortoFrenado ? "A" : varianteDelTelefono(telefono);
}
