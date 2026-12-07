import { useState } from "react";

/** El logo según el nombre de la marca. Una marca sin logo conocido sale con su nombre. */
function logoDe(nombre: string): string | null {
  if (/competi/i.test(nombre)) return "./marcas/competimotor.png";
  if (/mundi/i.test(nombre)) return "./marcas/mundillantas.png";
  return null;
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
