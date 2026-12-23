import { useEffect, useMemo, useState } from "react";
import { calceDe, enviarArosAlChat, medida, perforacion, sinPrecio, useAros, type Calce } from "../data/aros";
import type { Ticket } from "../data/types";
import { money } from "../lib/format";
import { IconCheck, IconSearch } from "./icons";

const MAXIMO = 4;

/**
 * «Aros» desde el «+» del chat. Se busca por vehículo, rin o código; se marcan
 * hasta cuatro y salen como opciones. Con uno solo marcado también se cotiza.
 */
export function ArosEnChat({ ticket, onClose, onListo }: { ticket: Ticket; onClose: () => void; onListo: (texto: string) => void }) {
  const { aros, error: errorDeLista } = useAros();
  const [query, setQuery] = useState(ticket.vehiculo ?? "");
  const [rin, setRin] = useState<number | null>(null);
  const [calce, setCalce] = useState<Calce | null>(null);
  const [marcados, setMarcados] = useState<string[]>([]);
  const [completo, setCompleto] = useState(true);
  const [ocupado, setOcupado] = useState<"opciones" | "cotizacion" | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let vivo = true;
    const t = setTimeout(() => {
      if (!query.trim()) return setCalce(null);
      calceDe(query, /\b(?:19|20)\d{2}\b/.exec(query)?.[0] ?? "").then((c) => { if (vivo) setCalce(c); }).catch(() => undefined);
    }, 300);
    return () => { vivo = false; clearTimeout(t); };
  }, [query]);

  const visibles = useMemo(() => aros.filter((a) => !a.oculto && a.juegos !== 0), [aros]);
  const rines = useMemo(() => [...new Set(visibles.map((a) => a.diametro))].sort((a, b) => a - b), [visibles]);
  const conVehiculo = Boolean(calce?.perforaciones.length);
  const lista = useMemo(() => {
    const q = query.trim().toLowerCase();
    return visibles
      .filter((a) => rin === null || a.diametro === rin)
      .filter((a) => !q || (conVehiculo
        ? a.perforaciones.some((p) => calce!.perforaciones.some((c) => c.pernos === p.pernos && Math.abs(c.pcd - p.pcd) < 0.5))
        : `${a.codigo} ${a.marca ?? ""} ${a.acabado} ${medida(a)} ${perforacion(a)}`.toLowerCase().includes(q)))
      .sort((a, b) => Number(sinPrecio(a)) - Number(sinPrecio(b)) || a.diametro - b.diametro);
  }, [visibles, rin, query, calce, conVehiculo]);

  function alternar(id: string) {
    setError("");
    if (!marcados.includes(id) && marcados.length >= MAXIMO) return setError(`La imagen lleva máximo ${MAXIMO} aros.`);
    setMarcados(marcados.includes(id) ? marcados.filter((x) => x !== id) : [...marcados, id]);
  }

  const unico = marcados.length === 1 ? aros.find((a) => a.id === marcados[0]) ?? null : null;
  const dosPrecios = unico !== null && unico.precioConServicio !== null && unico.precioSinServicio !== null && unico.precioConServicio !== unico.precioSinServicio;
  const precio = unico ? (completo ? unico.precioConServicio ?? unico.precioSinServicio : unico.precioSinServicio ?? unico.precioConServicio) : null;
  const vehiculo = conVehiculo ? query.trim().slice(0, 34) : undefined;

  async function enviar(tipo: "opciones" | "cotizacion") {
    if (!marcados.length || ocupado) return;
    setOcupado(tipo);
    setError("");
    try {
      const r = await enviarArosAlChat(ticket.id, { tipo, ids: marcados, servicio: completo ? "completo" : "solo_aros", vehiculo });
      onListo(tipo === "cotizacion" ? `Cotización #${r.numero} enviada` : `${marcados.length} ${marcados.length === 1 ? "aro enviado" : "aros enviados"}`);
      onClose();
    } catch (e) {
      setError((e as Error).message);
      setOcupado(null);
    }
  }

  const ficha = (activa: boolean) => `h-10 shrink-0 rounded-[8px] border px-3.5 text-[14px] ${activa ? "border-signal bg-signal text-white" : "border-line bg-bg text-text"}`;

  return (
    <div className="flex flex-col gap-3 p-4" data-testid="aros-chat">
      <label className="flex h-12 items-center gap-2 rounded-[8px] border border-line bg-bg px-3">
        <IconSearch size={16} className="shrink-0 text-text2" />
        <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Vehículo y año, o código" aria-label="Vehículo o código del aro" className="min-w-0 flex-1 bg-transparent outline-none" />
      </label>
      <div className="-mx-4 flex gap-2 overflow-x-auto px-4" role="group" aria-label="Rin">
        <button type="button" onClick={() => setRin(null)} className={ficha(rin === null)}>Todos</button>
        {rines.map((r) => <button key={r} type="button" onClick={() => setRin(r)} className={ficha(rin === r)}>Rin {r}</button>)}
      </div>
      <p className="text-[13px] text-text2">
        {conVehiculo ? `Van en ${query.trim()}: ${calce!.perforaciones.map((p) => `${p.pernos}x${p.pcd}`).join(" o ")}. ` : ""}Marque hasta {MAXIMO} ({marcados.length} de {MAXIMO}).
      </p>
      {lista.length === 0 ? (
        <p className="py-6 text-center text-[14px] text-text2">{errorDeLista ?? "No hay aros con esa búsqueda."}</p>
      ) : (
        <ul className="flex flex-col">
          {lista.map((a) => {
            const marcado = marcados.includes(a.id);
            return (
              <li key={a.id}>
                <button type="button" role="checkbox" aria-checked={marcado} onClick={() => alternar(a.id)} className="flex w-full items-center gap-3 border-b border-line py-2.5 text-left">
                  <span className={`grid h-6 w-6 shrink-0 place-items-center rounded-[6px] border ${marcado ? "border-signal bg-signal text-white" : "border-line-strong bg-surface text-transparent"}`}>
                    <IconCheck size={15} strokeWidth={2.6} />
                  </span>
                  {a.foto && <img src={a.foto} alt="" loading="lazy" className="h-14 w-14 shrink-0 rounded-[6px] object-cover" />}
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[15px] font-semibold">{a.codigo}</span>
                    <span className="tnum block font-mono text-[12px] text-text2">{medida(a)} · {perforacion(a)}</span>
                    <span className="block truncate text-[12px] text-text2">{a.acabado}{a.oferta ? " · En oferta" : ""}</span>
                  </span>
                  <span className="tnum shrink-0 text-right font-mono text-[15px] font-bold">{sinPrecio(a) ? <span className="font-sans text-[12px] font-normal text-text2">Sin precio</span> : money((a.precioConServicio ?? a.precioSinServicio)!)}{!sinPrecio(a) && a.unidad === "aro" && <span className="block font-sans text-[12px] font-normal text-text2">cada uno</span>}</span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
      <div className="sticky bottom-0 -mx-4 -mb-4 flex flex-col gap-2 border-t border-line bg-surface p-4">
        {error && <p role="alert" className="text-[14px] text-signal">{error}</p>}
        {dosPrecios && (
          <div className="grid grid-cols-2 gap-2" role="group" aria-label="Qué incluye la cotización">
            <button type="button" onClick={() => setCompleto(true)} className={`${ficha(completo)} px-1 text-[13px]`}>Con balanceo y alineación</button>
            <button type="button" onClick={() => setCompleto(false)} className={`${ficha(!completo)} px-1 text-[13px]`}>Solo aros</button>
          </div>
        )}
        {unico && precio !== null && (
          <button type="button" onClick={() => void enviar("cotizacion")} disabled={ocupado !== null} className="btn-signal h-[52px] w-full rounded-[8px] text-[16px]">
            {ocupado === "cotizacion" ? "Enviando…" : `Enviar cotización · ${money(precio)}`}
          </button>
        )}
        <button type="button" onClick={() => void enviar("opciones")} disabled={!marcados.length || ocupado !== null} className={`h-[52px] w-full rounded-[8px] text-[16px] ${unico && precio !== null ? "btn-quiet" : "btn-signal"}`}>
          {ocupado === "opciones" ? "Enviando…" : marcados.length ? `Enviar ${marcados.length === 1 ? "la foto" : `${marcados.length} opciones`} a ${ticket.nombre?.split(/\s+/)[0] ?? "el cliente"}` : "Marque al menos un aro"}
        </button>
      </div>
    </div>
  );
}
