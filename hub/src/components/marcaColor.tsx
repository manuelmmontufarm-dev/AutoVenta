import { useState } from "react";

/*
 * DE QUÉ MARCA ES CADA COSA (pantallas de «Las dos marcas»).
 *
 * Cada marca tiene su logo y su color, y los dos salen del NOMBRE de la marca,
 * no del lado por el que se entró: Competimotor es rojo y Mundillantas es
 * amarillo se mire el panel que se mire.
 */

export type Lado = "propia" | "hermana";
export const LADOS: readonly Lado[] = ["propia", "hermana"];

/** El logo según el nombre de la marca. Una marca sin logo conocido sale con su nombre. */
export function logoDe(nombre: string): string | null {
  if (/competi/i.test(nombre)) return "./marcas/competimotor.png";
  if (/mundi/i.test(nombre)) return "./marcas/mundillantas.png";
  return null;
}

/** El amarillo de Mundillantas, oscurecido lo justo para leerse sobre el fondo crema. */
const AMARILLO = "#d9a406";

/** El color de la marca. Una marca desconocida: rojo si es la propia, tinta si es la otra. */
export function colorDeMarca(nombre: string, lado: Lado): string {
  if (/competi/i.test(nombre)) return "var(--color-signal)";
  if (/mundi/i.test(nombre)) return AMARILLO;
  return lado === "propia" ? "var(--color-signal)" : "var(--color-text)";
}

/** La etiqueta de la marca: su logo sobre blanco y, para quien no lo distinga, el nombre al pasar el cursor. */
export function Sello({ nombre, grande = false }: { nombre: string; grande?: boolean }) {
  const logo = logoDe(nombre);
  const [roto, setRoto] = useState(false);
  const caja = grande ? "h-9 w-[132px] px-2" : "h-7 w-[92px] px-1.5";
  return (
    <span
      title={nombre} aria-label={nombre} data-testid="sello-marca" data-marca={nombre}
      className={`flex shrink-0 items-center justify-center rounded-[6px] border border-line bg-white ${caja}`}
    >
      {logo && !roto
        ? <img src={logo} alt={nombre} onError={() => setRoto(true)} className="max-h-full max-w-full object-contain py-1" />
        : <span className="truncate text-[11px] font-bold tracking-[-0.01em]">{nombre}</span>}
    </span>
  );
}

/** El cuadradito de color de una marca, para leyendas. */
export function Punto({ color }: { color: string }) {
  return <span className="inline-block h-2.5 w-2.5 shrink-0 rounded-[2px]" style={{ background: color }} />;
}
