import { useCallback, useEffect, useMemo, useState } from "react";
import { IconRefresh } from "../components/icons";
import { EmptyState, MedidaChip, Panel } from "../components/ui";
import { NombreCliente } from "../components/cliente";
import { elegirMarca, pedirA, useMarcas } from "../data/marca";
import { authHeaders } from "../data/realSource";
import type { HubMetrics, Ticket } from "../data/types";
import { horaLista, money } from "../lib/format";
import { usePermisos } from "../store";

/*
 * LAS DOS MARCAS EN UNA PANTALLA (3-dic-2026).
 *
 * Los números de cada marca lado a lado con su total, y los chats abiertos de
 * las dos en una sola lista. Es para MIRAR: tocar una marca o un chat cambia el
 * panel a esa marca y ahí se trabaja (contestar, cotizar, mover) como siempre.
 *
 * Cada marca se pide por separado: si una no contesta, la otra se ve igual.
 */

type Lado = "propia" | "hermana";

interface DeUnaMarca {
  resumen: HubMetrics["summary"] | null;
  tickets: Ticket[];
  botActivo: boolean | null;
}

type Estado = { estado: "cargando" } | { estado: "listo"; datos: DeUnaMarca } | { estado: "fallo"; mensaje: string };

async function json<T>(lado: Lado, url: string): Promise<T> {
  const r = await pedirA(lado, url, { headers: authHeaders() });
  const cuerpo = (await r.json().catch(() => ({}))) as T & { error?: string };
  if (!r.ok) throw new Error(cuerpo.error || `El servidor respondió ${r.status}`);
  return cuerpo;
}

async function traer(lado: Lado, conMetricas: boolean): Promise<DeUnaMarca> {
  // Los chats son lo que no puede faltar; métricas y estado del bot acompañan.
  const [tickets, metricas, bot] = await Promise.all([
    json<{ tickets: Ticket[] }>(lado, "/api/hub/tickets"),
    conMetricas ? json<{ metrics: HubMetrics }>(lado, "/api/hub/metrics").catch(() => null) : null,
    json<{ power: { activo: boolean } }>(lado, "/api/bot-power").catch(() => null),
  ]);
  return { tickets: tickets.tickets ?? [], resumen: metricas?.metrics.summary ?? null, botActivo: bot?.power.activo ?? null };
}

const abiertosDe = (d: DeUnaMarca) => d.tickets.filter((t) => t.estado === "abierto");
const esperanDe = (d: DeUnaMarca) => abiertosDe(d).filter((t) => t.sinLeer > 0).length;

function Dato({ etiqueta, valor, fuerte = false }: { etiqueta: string; valor: string; fuerte?: boolean }) {
  return (
    <div className="flex items-baseline justify-between gap-3 border-t border-line py-2 first:border-t-0">
      <span className="text-[13px] text-text2">{etiqueta}</span>
      <span className={`tnum font-mono ${fuerte ? "text-[17px] font-bold" : "text-[14px] font-medium"}`}>{valor}</span>
    </div>
  );
}

function Numeros({ abiertos, esperan, resumen, verPlata }: { abiertos: number; esperan: number; resumen: HubMetrics["summary"] | null; verPlata: boolean }) {
  return (
    <div className="mt-2">
      <Dato etiqueta="Chats abiertos" valor={String(abiertos)} fuerte />
      <Dato etiqueta="Esperan respuesta" valor={String(esperan)} />
      {resumen && (
        <>
          <Dato etiqueta="Conversaciones del mes" valor={String(resumen.conversaciones)} />
          <Dato etiqueta="Cotizaciones del mes" valor={String(resumen.cotizaciones)} />
          {verPlata && <Dato etiqueta="Cotizado" valor={money(resumen.cotizado)} />}
          <Dato etiqueta="Ventas del mes" valor={String(resumen.ganados)} />
          {verPlata && <Dato etiqueta="Vendido" valor={money(resumen.vendido)} />}
        </>
      )}
    </div>
  );
}

function TarjetaDeMarca({ nombre, estado, verPlata, onEntrar, onReintentar }: {
  nombre: string; estado: Estado; verPlata: boolean; onEntrar: () => void; onReintentar: () => void;
}) {
  return (
    <Panel className="flex flex-col p-4">
      <div className="flex items-center justify-between gap-3">
        <span className="truncate text-[15px] font-semibold">{nombre}</span>
        {estado.estado === "listo" && estado.datos.botActivo !== null && (
          <span className={`flex shrink-0 items-center gap-1.5 text-[12px] font-medium ${estado.datos.botActivo ? "text-ok" : "text-text2"}`}>
            <span className={`h-2 w-2 rounded-full ${estado.datos.botActivo ? "bg-ok" : "bg-[var(--color-line-strong)]"}`} />
            {estado.datos.botActivo ? "Bot encendido" : "Bot apagado"}
          </span>
        )}
      </div>
      {estado.estado === "cargando" && <p className="mt-4 text-[13px] text-text2">Cargando…</p>}
      {estado.estado === "fallo" && (
        <div className="mt-4 flex flex-col items-start gap-2">
          <p className="text-[13px] text-signal">No se pudo cargar: {estado.mensaje}</p>
          <button type="button" onClick={onReintentar} className="btn-quiet h-9 rounded-[6px] px-3 text-[13px] font-semibold">Reintentar</button>
        </div>
      )}
      {estado.estado === "listo" && (
        <Numeros abiertos={abiertosDe(estado.datos).length} esperan={esperanDe(estado.datos)} resumen={estado.datos.resumen} verPlata={verPlata} />
      )}
      <button
        type="button"
        onClick={onEntrar}
        data-testid={`entrar-${nombre}`}
        className="mt-4 h-10 rounded-[8px] border border-line-strong text-[14px] font-semibold transition-colors hover:bg-black/[.03]"
      >
        Entrar a {nombre}
      </button>
    </Panel>
  );
}

export function LasDos() {
  const marcas = useMarcas();
  const permisos = usePermisos();
  const [propia, setPropia] = useState<Estado>({ estado: "cargando" });
  const [hermana, setHermana] = useState<Estado>({ estado: "cargando" });
  const [cargando, setCargando] = useState(false);
  const [ahora, setAhora] = useState(Date.now());

  const cargar = useCallback(async () => {
    setCargando(true);
    const una = async (lado: Lado, poner: (e: Estado) => void) => {
      try {
        poner({ estado: "listo", datos: await traer(lado, permisos.verMetricas) });
      } catch (e) {
        poner({ estado: "fallo", mensaje: e instanceof Error ? e.message : "sin conexión" });
      }
    };
    await Promise.all([una("propia", setPropia), una("hermana", setHermana)]);
    setAhora(Date.now());
    setCargando(false);
  }, [permisos.verMetricas]);

  useEffect(() => {
    if (!marcas?.hermana) return;
    void cargar();
    const t = setInterval(() => void cargar(), 30_000);
    return () => clearInterval(t);
  }, [cargar, marcas?.hermana]);

  const chats = useMemo(() => {
    const de = (lado: Lado, e: Estado) => (e.estado === "listo" ? abiertosDe(e.datos).map((ticket) => ({ lado, ticket })) : []);
    return [...de("propia", propia), ...de("hermana", hermana)]
      .sort((a, b) => b.ticket.ultimaActividad.localeCompare(a.ticket.ultimaActividad));
  }, [propia, hermana]);

  if (!marcas) return <div className="p-6 text-[14px] text-text2">Cargando las marcas…</div>;
  if (!marcas.hermana) {
    return <EmptyState titulo="Sin acceso a la otra marca" detalle="Pídele a soporte que te lo active en Ajustes → Usuarios." />;
  }
  const nombres: Record<Lado, string> = { propia: marcas.propia.nombre, hermana: marcas.hermana.nombre };

  const listos = [propia, hermana].flatMap((e) => (e.estado === "listo" ? [e.datos] : []));
  const total = listos.length === 2 ? {
    abiertos: listos.reduce((n, d) => n + abiertosDe(d).length, 0),
    esperan: listos.reduce((n, d) => n + esperanDe(d), 0),
    resumen: listos.every((d) => d.resumen) ? listos.map((d) => d.resumen!).reduce((a, b) => ({
      ...a,
      conversaciones: a.conversaciones + b.conversaciones,
      cotizaciones: a.cotizaciones + b.cotizaciones,
      cotizado: a.cotizado + b.cotizado,
      ganados: a.ganados + b.ganados,
      vendido: a.vendido + b.vendido,
    })) : null,
  } : null;

  return (
    <div className="h-full overflow-y-auto px-4 pb-10 md:px-8" data-testid="las-dos">
      <div className="mb-3 flex items-center justify-between gap-3">
        <p className="text-[13px] text-text2">Para trabajar un chat, tócalo: el panel cambia a esa marca.</p>
        <button type="button" onClick={() => void cargar()} aria-label="Refrescar" className="grid h-10 w-10 shrink-0 place-items-center rounded-[6px] text-text2 hover:bg-black/[.04]">
          <IconRefresh size={18} className={cargando ? "animate-spin" : ""} />
        </button>
      </div>

      <div className="grid gap-3 md:grid-cols-3">
        <TarjetaDeMarca nombre={nombres.propia} estado={propia} verPlata={permisos.verFinanzas} onEntrar={() => elegirMarca("propia")} onReintentar={() => void cargar()} />
        <TarjetaDeMarca nombre={nombres.hermana} estado={hermana} verPlata={permisos.verFinanzas} onEntrar={() => elegirMarca("hermana")} onReintentar={() => void cargar()} />
        <Panel className="bg-bg p-4">
          <span className="text-[15px] font-semibold">Las dos juntas</span>
          {total
            ? <Numeros abiertos={total.abiertos} esperan={total.esperan} resumen={total.resumen} verPlata={permisos.verFinanzas} />
            : <p className="mt-4 text-[13px] text-text2">{propia.estado === "fallo" || hermana.estado === "fallo" ? "Falta una marca para sumar." : "Sumando…"}</p>}
        </Panel>
      </div>

      {permisos.verInbox && (
        <Panel className="mt-4 overflow-hidden">
          <div className="flex items-baseline justify-between gap-3 px-4 py-3">
            <span className="text-[13px] font-semibold">Chats abiertos de las dos</span>
            <span className="tnum font-mono text-[12px] text-text2">{chats.length}</span>
          </div>
          {chats.length === 0 ? (
            <p className="border-t border-line px-4 py-6 text-center text-[13px] text-text2">
              {propia.estado === "cargando" || hermana.estado === "cargando" ? "Cargando…" : "No hay chats abiertos."}
            </p>
          ) : chats.slice(0, 80).map(({ lado, ticket }) => {
            const espera = ticket.sinLeer > 0;
            return (
              <button
                key={`${lado}-${ticket.id}`}
                type="button"
                onClick={() => elegirMarca(lado, `#/ticket/${ticket.id}`)}
                className={`flex w-full items-center gap-3 border-t border-line px-4 py-3 text-left transition-colors hover:bg-black/[.03] ${espera ? "bg-signal-tint" : ""}`}
              >
                <span className={`w-[104px] shrink-0 truncate rounded-full px-2 py-0.5 text-center text-[11px] font-semibold ${lado === "propia" ? "bg-text text-white" : "border border-line-strong text-text"}`}>
                  {nombres[lado]}
                </span>
                <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <span className="flex min-w-0 items-center gap-2">
                    <NombreCliente nombre={ticket.nombre} telefono={ticket.telefono} enFila className={`text-[14px] ${espera ? "font-semibold" : "font-medium"}`} />
                    {ticket.medida && <span className="hidden shrink-0 sm:inline"><MedidaChip medida={ticket.medida} size="sm" /></span>}
                  </span>
                  <span className="truncate text-[12.5px] text-text2">{ticket.ultimoMensaje}</span>
                </span>
                <span className="flex shrink-0 flex-col items-end gap-0.5">
                  <span className={`tnum font-mono text-[12px] ${espera ? "font-bold text-signal" : "text-text2"}`}>{horaLista(ticket.ultimaActividad, ahora)}</span>
                  {espera && <span className="text-[11px] font-semibold whitespace-nowrap text-signal">Espera respuesta</span>}
                </span>
              </button>
            );
          })}
        </Panel>
      )}
    </div>
  );
}
