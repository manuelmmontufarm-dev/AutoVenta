/**
 * LA LISTA SE GUARDA EN EL ORDEN EN QUE EL CLIENTE LA VIO.
 *
 * Competimotor, chat 3246 (5-dic-2026, 07:11): la lista escrita salió
 * «1 WINRUN, 2 SUMAXX, 3 KENDA» (WINRUN y SUMAXX empatan en $136.85) y el
 * botón «2 · SUMAXX…» cotizó la WINRUN. Con tres opciones la pieza guardaba
 * solo los escalones; las posiciones se rearmaban desde ellos (económica,
 * equilibrada, premium) y, con el empate, el orden estable de esa entrada
 * ponía la SUMAXX primero. El botón decía 2 y la posición 2 rearmada era otra.
 *
 * Ahora la pieza guarda SIEMPRE `lista` con las opciones en el mismo orden de
 * entrada que usó la lista escrita (`armarLista` ordena por precio de forma
 * estable: misma entrada, mismo orden). `listaDeLaPieza` la prefiere a los
 * escalones, y «la N» lee la misma fila que el cliente tuvo en pantalla.
 */
export interface ProductoMostrado {
  code: string;
  brand?: string | null;
  design?: string | null;
  minimumPriceWithTax?: number | null;
  sizeLabel?: string | null;
}

export function metadataDeLaListaMostrada<P extends ProductoMostrado>(
  productos: readonly P[],
  /** Lo que la puerta agrega por opción (2.ª llanta, efectivo, promo): lo mismo que la lista escrita. */
  extras: (p: P) => Record<string, unknown> = () => ({}),
): { lista: Record<string, unknown>[] } {
  return {
    lista: productos.map((p) => ({
      codigo: p.code,
      nombre: `${p.brand ?? ""} ${p.design ?? ""}`.trim(),
      precio_con_iva: p.minimumPriceWithTax,
      ...extras(p),
      ...(p.sizeLabel ? { medida: p.sizeLabel } : {}),
    })),
  };
}
