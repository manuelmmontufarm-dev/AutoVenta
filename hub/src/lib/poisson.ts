/**
 * El rango de Poisson (IC 95 % exacto, Garwood) para `n` ventas observadas.
 *
 * Es la misma cuenta que hace el servidor en `app/src/domain/estadisticaVentas.ts`
 * (`rangoPoisson`). Acá solo hace falta para «Las dos marcas»: cada servicio
 * manda el rango de SUS ventas, y el de la suma no es la suma de los rangos.
 */
function cdfPoisson(k: number, lambda: number): number {
  if (k < 0) return 0;
  if (lambda <= 0) return 1;
  const lnL = Math.log(lambda);
  let lnTermino = -lambda;
  let suma = Math.exp(lnTermino);
  for (let i = 1; i <= k; i += 1) {
    lnTermino += lnL - Math.log(i);
    suma += Math.exp(lnTermino);
  }
  return Math.min(1, suma);
}

function biseccion(f: (lambda: number) => number, objetivo: number, alto: number): number {
  let a = 0;
  let b = alto;
  for (let i = 0; i < 100; i += 1) {
    const m = (a + b) / 2;
    if (f(m) > objetivo) a = m;
    else b = m;
  }
  return (a + b) / 2;
}

export function rangoPoisson(n: number): { bajo: number; alto: number } {
  const techo = n + 20 * Math.sqrt(n + 1) + 20;
  const bajo = n === 0 ? 0 : biseccion((l) => cdfPoisson(n - 1, l), 0.975, techo);
  const alto = biseccion((l) => cdfPoisson(n, l), 0.025, techo);
  return { bajo: Math.round(bajo * 10) / 10, alto: Math.round(alto * 10) / 10 };
}
