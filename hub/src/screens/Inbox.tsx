import { useMemo, useState } from "react";
import { DETALLE_VENTA, ETAPA_META, estadoDeLaVenta, type Ticket } from "../data/types";
import { coincideTelefono, horaLista, telefonoLegible } from "../lib/format";
import { navigate } from "../router";
import { useHub, useNow } from "../store";
import { IconSearch } from "../components/icons";
import { IconAsesor } from "../components/icons";
import { NombreCliente } from "../components/cliente";
import { AtiendePill, CierreBadge, EmptyState, MarcaAsesor, MedidaChip, PageHeader, SkeletonRows, StageBadge, primeroElAsesor } from "../components/ui";

/**
 * Una sola lista. Sin pestañas de Abiertos / Cerrados ni «Alertas del bot»:
 * había demasiados para que la distinción importara (DESIGN.md §17).
 *
 * Orden: por última actividad, lo más reciente arriba. Y nada más. Antes los
 * que esperaban respuesta iban primero, y al abrir uno dejaba de esperar y
 * saltaba de grupo: la fila se movía justo cuando el asesor volvía a buscarla.
 * Abrir un chat solo lo pone blanco; su lugar lo decide el último mensaje.
 *
 * La única excepción: los que atiende un asesor van en su propio grupo, arriba
 * (Manuel, 21-nov: «que no se les pierda»). Ese grupo no salta al abrir un chat:
 * cambia solo cuando alguien toma la conversación o se la devuelve al bot.
 */
function ordenar(a: Ticket, b: Ticket): number {
  return new Date(b.ultimaActividad).getTime() - new Date(a.ultimaActividad).getTime();
}

// Cliente · medida · etapa · hora · quién atiende. La etapa dice dónde está la
// venta, que es lo que el asesor necesita para decidir; el último mensaje no.
const COLUMNAS = "minmax(200px,1.4fr) 130px minmax(0,1fr) 88px 130px";

function Fila({ ticket, now }: { ticket: Ticket; now: number }) {
  const espera = ticket.estado === "abierto" && ticket.sinLeer > 0;
  const cerrado = ticket.estado === "cerrado";
  const hora = horaLista(ticket.ultimaActividad, now);

  const asesor = !cerrado && ticket.atiende === "humano";

  // Con asesor manda la marca aunque espere respuesta: la fila ya va teñida y
  // con la hora en rojo, y lo que no se puede perder es de quién es el chat.
  const atiende = cerrado && ticket.cierre ? (
    <CierreBadge cierre={ticket.cierre} detalle={DETALLE_VENTA[estadoDeLaVenta(ticket) ?? "completa"]} />
  ) : asesor ? (
    <MarcaAsesor />
  ) : espera ? (
    <span className="text-[13px] font-semibold whitespace-nowrap text-signal">Espera respuesta</span>
  ) : (
    <AtiendePill atiende={ticket.atiende} />
  );

  return (
    <button
      type="button"
      onClick={() => navigate(`ticket/${ticket.id}`)}
      className={`block w-full border-b border-line text-left transition-colors hover:bg-black/[.03] ${espera ? "bg-signal-tint" : ""} ${asesor ? "shadow-[inset_3px_0_0_var(--color-text)]" : ""}`}
    >
      {/* Escritorio: una fila de tabla */}
      <div className="hidden h-14 items-center gap-5 px-5 md:grid" style={{ gridTemplateColumns: COLUMNAS }}>
        <NombreCliente nombre={ticket.nombre} telefono={ticket.telefono} enFila className={`text-[14px] ${espera ? "font-semibold" : "font-medium"}`} />
        <span>{ticket.medida ? <MedidaChip medida={ticket.medida} /> : <span className="text-[13px] text-text2">Sin medida</span>}</span>
        <span className={`truncate text-[13px] ${espera ? "font-medium text-text" : "text-text2"}`}>{ETAPA_META[ticket.etapa].nombre}</span>
        <span className={`tnum text-right font-mono text-[12px] whitespace-nowrap ${espera ? "font-bold text-signal" : "font-medium text-text2"}`}>{hora}</span>
        <span>{atiende}</span>
      </div>

      {/* Teléfono: la misma fila, apilada */}
      <div className="flex flex-col gap-1.5 px-4 py-3 md:hidden">
        <div className="flex items-baseline justify-between gap-2.5">
          <NombreCliente nombre={ticket.nombre} telefono={ticket.telefono} enFila className={`text-[15px] ${espera ? "font-semibold" : "font-medium"}`} />
          <span className={`tnum shrink-0 font-mono text-[12px] ${espera ? "font-bold text-signal" : "font-medium text-text2"}`}>{hora}</span>
        </div>
        <div className="flex items-center gap-3">
          {ticket.medida ? <MedidaChip medida={ticket.medida} /> : <span className="text-[13px] text-text2">Sin medida</span>}
          {atiende}
          {asesor && espera && <span className="text-[12px] font-semibold whitespace-nowrap text-signal">Espera respuesta</span>}
        </div>
        <StageBadge etapa={ticket.etapa} />
      </div>
    </button>
  );
}

/** Cabecera de grupo dentro de la lista: se queda pegada arriba al bajar. */
function Grupo({ asesor = false, titulo, n, detalle }: { asesor?: boolean; titulo: string; n: number; detalle?: string }) {
  return (
    <div className="sticky top-0 z-[1] flex h-9 items-center gap-2 border-b border-line bg-bg px-4 text-[12px] md:px-5">
      {asesor && <span className="inline-grid h-5 w-5 place-items-center rounded-full bg-text text-white"><IconAsesor size={12} strokeWidth={2.2} /></span>}
      <span className="font-semibold text-text">{titulo}</span>
      <span className="tnum font-mono font-medium text-text2">{n}</span>
      {detalle && <span className="hidden truncate text-text2 md:inline">· {detalle}</span>}
    </div>
  );
}

export function Inbox() {
  const { tickets, cargando, power } = useHub();
  const now = useNow();
  const [q, setQ] = useState("");

  const abiertos = useMemo(() => tickets.filter((t) => t.estado === "abierto").sort(ordenar), [tickets]);
  const esperan = abiertos.filter((t) => t.sinLeer > 0).length;
  const delAsesor = useMemo(() => abiertos.filter((t) => t.atiende === "humano"), [abiertos]);
  const delBot = useMemo(() => abiertos.filter((t) => t.atiende !== "humano"), [abiertos]);

  // Sin búsqueda: los abiertos. Con búsqueda: todo, cerrados incluidos — un
  // cliente que ya compró tiene que poder encontrarse por su nombre o medida.
  const visibles = useMemo(() => {
    const texto = q.trim().toLowerCase();
    if (!texto) return abiertos;
    const hallados = [...tickets].sort(ordenar).filter((t) => {
      // El número como lo escribe un asesor —«099 123 4567», «0991234567»,
      // «991234567», «+593 99…»— encuentra al 593991234567 (helper en lib/format).
      if (coincideTelefono(t.telefono, texto)) return true;
      const blob = `${t.nombre ?? ""} ${telefonoLegible(t.telefono)} ${t.medida ?? ""} ${t.vehiculo ?? ""}`.toLowerCase();
      return blob.includes(texto);
    });
    // Buscando también: los abiertos de un asesor primero.
    return primeroElAsesor(hallados, (t) => t.estado === "abierto" && t.atiende === "humano");
  }, [tickets, abiertos, q]);

  const resumen = cargando
    ? ""
    : `${abiertos.length} ${abiertos.length === 1 ? "conversación abierta" : "conversaciones abiertas"} · ${esperan} ${esperan === 1 ? "espera" : "esperan"} respuesta${delAsesor.length > 0 ? ` · ${delAsesor.length} con asesor` : ""}`;

  const buscador = (
    <label className="flex h-10 items-center gap-2 rounded-[6px] border border-line bg-surface px-3 md:h-10 md:w-[360px]">
      <IconSearch size={16} className="shrink-0 text-text2" />
      <input
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder="Nombre, número, medida o vehículo"
        aria-label="Buscar conversaciones"
        // 16 px en el teléfono: por debajo iOS hace zoom al enfocar y la pantalla queda corrida.
        className="min-w-0 flex-1 bg-transparent text-[16px] outline-none md:text-[13px]"
      />
    </label>
  );

  return (
    <div className="flex h-full flex-col">
      <div className="hidden md:block">
        <PageHeader titulo="Inbox" sub={resumen}>{buscador}</PageHeader>
      </div>
      <div className="px-4 pt-3 pb-3 md:hidden">{buscador}</div>

      <div className="mx-4 mb-4 flex min-h-0 flex-1 flex-col overflow-hidden rounded-[10px] border border-line bg-surface md:mx-8 md:mb-8">
        <div className="hidden h-10 items-center gap-5 border-b border-line px-5 text-[12px] font-medium text-text2 md:grid" style={{ gridTemplateColumns: COLUMNAS }}>
          <span>Cliente</span><span>Medida</span><span>Etapa</span><span className="text-right">Hora</span><span>Atiende</span>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto">
          {cargando ? (
            <SkeletonRows n={8} />
          ) : visibles.length === 0 ? (
            q.trim() ? (
              <EmptyState titulo={`Nada coincide con «${q.trim()}»`} detalle="Probá con el nombre, el teléfono, la medida o el vehículo." />
            ) : (
              <EmptyState
                titulo="Sin conversaciones abiertas"
                // Con el bot apagado, «el bot está atento» sería mentira justo
                // en la pantalla donde el dueño comprueba si algo entra.
                detalle={
                  power.activo
                    ? "Cuando un cliente escriba, su conversación aparece aquí sola."
                    : "El bot está apagado: los mensajes van a seguir llegando aquí, pero nadie contesta hasta que lo enciendas o respondas a mano."
                }
              />
            )
          ) : q.trim() || delAsesor.length === 0 ? (
            visibles.map((t) => <Fila key={t.id} ticket={t} now={now} />)
          ) : (
            <>
              <Grupo asesor titulo="Los atiende un asesor" n={delAsesor.length} detalle="el bot no contesta: no los dejes sin respuesta" />
              {delAsesor.map((t) => <Fila key={t.id} ticket={t} now={now} />)}
              {delBot.length > 0 && <Grupo titulo="Los atiende el bot" n={delBot.length} />}
              {delBot.map((t) => <Fila key={t.id} ticket={t} now={now} />)}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
