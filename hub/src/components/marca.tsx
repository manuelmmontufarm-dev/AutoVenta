import { useEffect, useRef, useState } from "react";
import { elegirMarca, seleccionActual, useMarcas, type Seleccion } from "../data/marca";
import { IconChevronR } from "./icons";

/**
 * El nombre del negocio, arriba. Para quien tiene el acceso «Ver las dos
 * marcas» es un botón: abre la lista —esta marca, la otra, las dos— y elegir
 * una cambia TODO el panel a esa marca. Para los demás es el texto de siempre.
 */
export function SelectorDeMarca({ nombre, compacto = false }: { nombre: string; compacto?: boolean }) {
  const marcas = useMarcas();
  const [abierto, setAbierto] = useState(false);
  const caja = useRef<HTMLDivElement>(null);
  const actual = seleccionActual();

  useEffect(() => {
    if (!abierto) return;
    const fuera = (e: MouseEvent) => {
      if (caja.current && e.target instanceof Node && !caja.current.contains(e.target)) setAbierto(false);
    };
    const tecla = (e: KeyboardEvent) => { if (e.key === "Escape") setAbierto(false); };
    document.addEventListener("mousedown", fuera);
    document.addEventListener("keydown", tecla);
    return () => {
      document.removeEventListener("mousedown", fuera);
      document.removeEventListener("keydown", tecla);
    };
  }, [abierto]);

  const titulo = actual === "ambas" ? "Las dos marcas" : nombre;

  if (!marcas?.hermana) {
    // Sin acceso (o sin otra marca): en el teléfono no se pinta nada nuevo; en
    // el escritorio, el nombre como estaba.
    return compacto ? null : <span className="text-[15px] font-semibold tracking-[-0.01em]">{nombre}</span>;
  }

  const opciones: { valor: Seleccion; label: string }[] = [
    { valor: "propia", label: marcas.propia.nombre },
    { valor: "hermana", label: marcas.hermana.nombre },
    { valor: "ambas", label: "Las dos" },
  ];

  return (
    <div ref={caja} className="relative">
      <button
        type="button"
        onClick={() => setAbierto((x) => !x)}
        aria-haspopup="listbox"
        aria-expanded={abierto}
        data-testid="selector-marca"
        className={compacto
          ? "-my-1 flex h-9 max-w-[46vw] items-center gap-1 text-[13px] font-semibold text-text2"
          : "-mx-2 flex max-w-full items-center gap-1 rounded-[6px] px-2 py-1 text-left text-[15px] font-semibold tracking-[-0.01em] transition-colors hover:bg-black/[.04]"}
      >
        <span className="truncate">{titulo}</span>
        <IconChevronR size={compacto ? 13 : 14} className={`shrink-0 text-text2 transition-transform ${abierto ? "-rotate-90" : "rotate-90"}`} />
      </button>
      {abierto && (
        <div
          role="listbox"
          aria-label="Qué marca ver"
          className="absolute top-full left-0 z-40 mt-1.5 w-56 overflow-hidden rounded-[10px] border border-line-strong bg-surface py-1 shadow-[0_12px_32px_rgba(0,0,0,.14)]"
        >
          <p className="px-3 pt-1.5 pb-1 text-[11px] font-semibold tracking-[.06em] text-text2 uppercase">Ver</p>
          {opciones.map((o) => {
            const elegida = o.valor === actual;
            return (
              <button
                key={o.valor}
                type="button"
                role="option"
                aria-selected={elegida}
                data-testid={`marca-${o.valor}`}
                onClick={() => {
                  setAbierto(false);
                  if (!elegida) elegirMarca(o.valor);
                }}
                className={`flex h-11 w-full items-center justify-between gap-3 px-3 text-left text-[14px] transition-colors hover:bg-black/[.04] ${elegida ? "font-semibold text-signal" : "font-medium text-text"}`}
              >
                <span className="truncate">{o.label}</span>
                {elegida && <span aria-hidden className="text-[13px]">✓</span>}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
