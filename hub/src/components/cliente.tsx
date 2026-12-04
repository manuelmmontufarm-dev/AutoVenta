import { useEffect, useRef, useState, type MouseEvent } from "react";
import { mismoNumero, telefonoLegible, telefonoParaCopiar } from "../lib/format";

/*
 * El cliente como lo nombra el panel: su nombre y, al lado, su número
 * (Manuel, 3-dic-2026: «en cualquier lado donde salga el nombre del cliente,
 * al lado tiene que salir el número»). Los asesores no tienen guardados a los
 * clientes: en su WhatsApp los buscan por número, no por nombre.
 *
 * Un solo componente para todo el panel, así el número sale igual en todas
 * partes: el nombre manda (se corta con «…» si no cabe), el número va detrás,
 * más chico, gris y con cifras tabulares, y nunca se corta. Sin nombre, el
 * título ES el número y no se repite. Tocar el número lo copia —sin abrir el
 * chat aunque esté dentro de una fila que lo abre— y por un momento dice
 * «Copiado» en el mismo lugar, sin mover nada.
 */

async function copiar(texto: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(texto);
    return true;
  } catch {
    // Sin permiso de portapapeles (http, iframe): el camino viejo.
    try {
      const area = document.createElement("textarea");
      area.value = texto;
      area.setAttribute("readonly", "");
      area.style.position = "fixed";
      area.style.opacity = "0";
      document.body.appendChild(area);
      area.select();
      const ok = document.execCommand("copy");
      area.remove();
      return ok;
    } catch {
      return false;
    }
  }
}

/**
 * Solo el número, en segundo plano. `enFila`: va dentro de algo que ya es un
 * botón (la fila del Inbox, la tarjeta del Pipeline), así que no puede ser otro
 * botón; el toque se queda en el número y no llega a la fila.
 */
export function TelefonoCliente({ telefono, enFila = false, className = "text-[12px]" }: {
  telefono: string;
  enFila?: boolean;
  className?: string;
}) {
  const [copiado, setCopiado] = useState(false);
  const reloj = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(reloj.current), []);
  const legible = telefonoLegible(telefono);

  const alTocar = (e: MouseEvent) => {
    e.stopPropagation();
    e.preventDefault();
    void copiar(telefonoParaCopiar(telefono)).then((ok) => {
      if (!ok) return;
      setCopiado(true);
      window.clearTimeout(reloj.current);
      reloj.current = window.setTimeout(() => setCopiado(false), 1400);
    });
  };

  // Los dos textos en la misma celda: el ancho lo fija el número y «Copiado»
  // se pinta encima, así la fila no salta.
  const contenido = (
    <>
      <span className={copiado ? "invisible" : undefined}>{legible}</span>
      {copiado && <span className="absolute inset-0 text-left font-sans font-medium text-ok">Copiado</span>}
    </>
  );
  const clases = `tnum relative shrink-0 cursor-copy font-mono whitespace-nowrap text-text2 hover:text-text ${className}`;
  const titulo = `Copiar ${legible}`;

  return enFila ? (
    <span className={clases} onClick={alTocar} title={titulo}>{contenido}</span>
  ) : (
    <button type="button" className={`${clases} text-left`} onClick={alTocar} title={titulo} aria-label={titulo}>{contenido}</button>
  );
}

/**
 * Nombre + número. `className` es el del nombre (tamaño, peso). `apilado`
 * pone el número en su propia línea debajo, para tarjetas angostas como las
 * del Pipeline o la cabecera del chat en el teléfono (como WhatsApp pone el
 * «en línea» bajo el nombre). `onAbrir` hace del nombre un botón (las tarjetas de Para
 * cerrar), con el número afuera de ese botón.
 */
export function NombreCliente({
  nombre,
  telefono,
  className = "",
  telClassName,
  apilado = false,
  enFila = false,
  onAbrir,
  sinNombre = "Sin nombre",
  partir = false,
}: {
  nombre: string | null | undefined;
  telefono: string | null | undefined;
  className?: string;
  telClassName?: string;
  /** true: el número debajo; "movil": debajo solo en el teléfono, al lado desde md. */
  apilado?: boolean | "movil";
  enFila?: boolean;
  onAbrir?: () => void;
  /** Lo que se muestra si no hay ni nombre ni número. */
  sinNombre?: string;
  /** El nombre puede ocupar dos líneas en vez de cortarse (tarjetas con espacio). */
  partir?: boolean;
}) {
  const tel = telefono?.trim() || null;
  // Un «nombre» que en realidad es el número cuenta como sin nombre: el título
  // es el número (bien escrito) y no se repite.
  const n = nombre?.trim() && !(tel && mismoNumero(nombre, tel)) ? nombre.trim() : null;
  const conNumero = Boolean(n && tel);
  const titulo = n ?? (tel ? telefonoLegible(tel) : sinNombre);
  const corte = partir ? "break-words" : "truncate";
  const claseNombre = `min-w-0 max-w-full ${corte} ${n ? "" : "tnum"} ${className}`;
  const elNombre = onAbrir ? (
    <button type="button" onClick={onAbrir} className={`${claseNombre} text-left hover:underline`}>{titulo}</button>
  ) : (
    <span className={claseNombre}>{titulo}</span>
  );

  return (
    <span className={`flex min-w-0 ${
      apilado === "movil" ? "flex-col items-start md:flex-row md:items-baseline md:gap-2.5"
        : apilado ? "flex-col items-start gap-0.5" : "items-baseline gap-2"}`}>
      {elNombre}
      {conNumero && <TelefonoCliente telefono={tel!} enFila={enFila} className={telClassName} />}
    </span>
  );
}
