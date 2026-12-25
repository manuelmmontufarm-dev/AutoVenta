import { AnimatePresence } from "framer-motion";
import { useEffect, useMemo, useState } from "react";
import { NombreCliente } from "../components/cliente";
import { IconX } from "../components/icons";
import { etiquetaDeMes } from "../components/mes";
import { EmptyState, MedidaChip, Modal, PageHeader, Panel, SkeletonRows } from "../components/ui";
import {
  FINALES_DE_REACTIVACION, useReactivacion,
  type AvanceDeReactivacion, type ClienteDeReactivacion, type FinalDeReactivacion,
} from "../data/reactivacion";
import { authHeaders } from "../data/realSource";
import type { Ticket } from "../data/types";
import { clienteConTelefono, money, relTime } from "../lib/format";
import {
  ordenarReactivacion, pasaReactivacion,
  type AntiguedadDeReactivacion, type OrdenDeReactivacion,
} from "../lib/tablero";
import { navigate } from "../router";
import { useHub, useNow } from "../store";
import { CerrarSheet } from "./TicketDetail";

/**
 * REACTIVACIÓN (checklist v3, R-11) — clientes de meses anteriores que
 * recibieron cotización, eligieron local o dijeron qué día venían, y no
 * compraron. Ya no salen en el tablero del mes: se trabajan acá.
 *
 * Arriba, cuánto hay por recuperar y cuánto se recuperó este mes. En cada
 * fila, «Enviar plantilla» (la aprobada `retomar_venta_v1`, que sale aunque la
 * ventana de 24 h esté cerrada) y «Terminar» con sus cuatro finales.
 */

const AVANCE: Record<AvanceDeReactivacion, string> = {
  fecha: "Dijo qué día venía",
  local: "Eligió local",
  cotizacion: "Recibió cotización",
};

const SELECTOR = "h-9 rounded-[6px] border border-line bg-surface px-2.5 text-[13px] outline-none focus:border-signal";

/** Una plantilla cada 24 h como mucho por cliente: más seguido es insistir. */
const ESPERA_ENTRE_PLANTILLAS_MS = 24 * 60 * 60 * 1000;

const diaCorto = (iso: string) =>
  new Date(iso).toLocaleDateString("es-EC", { day: "numeric", month: "short", timeZone: "America/Guayaquil" });

async function pedirTicket(id: number): Promise<Ticket> {
  const r = await fetch(`/api/hub/tickets/${id}`, { headers: authHeaders() });
  const body = (await r.json().catch(() => ({}))) as { ticket?: Ticket; error?: string };
  if (!r.ok || !body.ticket) throw new Error(body.error || `Error HTTP ${r.status}`);
  return body.ticket;
}

function Cifra({ titulo, valor, detalle, tono = "normal" }: { titulo: string; valor: string; detalle: string; tono?: "normal" | "ok" }) {
  return (
    <Panel className="flex min-w-0 flex-1 flex-col gap-1 px-5 py-4">
      <span className="text-[13px] font-semibold">{titulo}</span>
      <span className={`tnum font-mono text-[26px] font-medium tracking-[-0.01em] ${tono === "ok" ? "text-ok" : ""}`}>{valor}</span>
      <span className="text-[12px] text-text2">{detalle}</span>
    </Panel>
  );
}

export function Reactivacion() {
  const { datos, error, cargar, enviarPlantilla } = useReactivacion();
  const { dataMode, cerrar, tickets } = useHub();
  const now = useNow();
  const [orden, setOrden] = useState<OrdenDeReactivacion>("reciente");
  const [antiguedad, setAntiguedad] = useState<AntiguedadDeReactivacion>("todo");
  const [montoMinimo, setMontoMinimo] = useState(0);
  const [enviando, setEnviando] = useState<number | null>(null);
  const [terminando, setTerminando] = useState<ClienteDeReactivacion | null>(null);
  const [ganando, setGanando] = useState<{ ticket: Ticket; nota: string } | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [aviso, setAviso] = useState<string | null>(null);
  const [verRecuperados, setVerRecuperados] = useState(false);

  // Al entrar, siempre fresca; después, con cada «sync» del hub si ya pasó un minuto.
  useEffect(() => { if (dataMode === "real") void cargar(); }, [dataMode, cargar]);
  useEffect(() => { if (dataMode === "real") void cargar({ siHaceFalta: true }); }, [dataMode, cargar, tickets]);
  useEffect(() => {
    if (!aviso) return;
    const t = setTimeout(() => setAviso(null), 8000);
    return () => clearTimeout(t);
  }, [aviso]);

  const lista = useMemo(
    () => ordenarReactivacion((datos?.clientes ?? []).filter((c) => pasaReactivacion(c, antiguedad, montoMinimo, now)), orden),
    [datos, antiguedad, montoMinimo, orden, now],
  );

  const mandar = async (c: ClienteDeReactivacion) => {
    setEnviando(c.ticketId);
    try {
      await enviarPlantilla(c.ticketId);
      setAviso(`Plantilla enviada a ${clienteConTelefono(c.nombre, c.telefono)}. Si contesta, vuelve al tablero.`);
    } catch (e) {
      setAviso(`No se pudo enviar: ${(e as Error).message}`);
    } finally {
      setEnviando(null);
    }
  };

  const terminar = async (c: ClienteDeReactivacion, final: FinalDeReactivacion) => {
    setOcupado(true);
    try {
      if (final.cierre === "ganado") {
        // «Compró» pide factura y monto como cualquier ganado: se abre la hoja de cierre de siempre.
        const ticket = tickets.find((t) => t.id === c.ticketId) ?? await pedirTicket(c.ticketId);
        setTerminando(null);
        setGanando({ ticket, nota: final.nota });
        return;
      }
      await cerrar(c.ticketId, "perdido", final.nota);
      setTerminando(null);
      setAviso(`${clienteConTelefono(c.nombre, c.telefono)}: ${final.etiqueta.toLowerCase()}. Sale de la lista.`);
      await cargar();
    } catch (e) {
      setAviso(`No se pudo: ${(e as Error).message}`);
    } finally {
      setOcupado(false);
    }
  };

  const mes = datos ? etiquetaDeMes(datos.mes, { corta: true }) : "el mes";
  const sub = "Cotizaron, eligieron local o dijeron día en meses anteriores y no compraron";

  return (
    <div className="flex h-full flex-col overflow-y-auto">
      <PageHeader titulo="Reactivación" sub={sub}>
        <button onClick={() => navigate("pipeline")} className="btn-quiet hidden h-9 rounded-[6px] px-3 text-[13px] md:block">Volver al tablero</button>
      </PageHeader>

      <div className="flex flex-col gap-4 px-4 pb-8 md:px-8">
        {error && !datos && <p className="text-[13px] text-signal" role="alert">No se pudo cargar la lista: {error}</p>}
        {!datos && !error && <SkeletonRows n={6} />}

        {datos && (
          <>
            <div className="flex flex-col gap-3 sm:flex-row" data-reactivacion-cifras>
              <Cifra
                titulo="Por recuperar"
                valor={money(datos.porRecuperar.monto)}
                detalle={`${datos.porRecuperar.clientes} cliente${datos.porRecuperar.clientes === 1 ? "" : "s"}${datos.porRecuperar.sinValor > 0 ? ` · ${datos.porRecuperar.sinValor} sin valor aún` : ""}`}
              />
              <Cifra
                titulo={`Recuperado en ${mes}`}
                tono="ok"
                valor={money(datos.recuperado.monto)}
                detalle={!datos.facturasAlDia
                  ? "Las facturas todavía no bajaron: se llena solo"
                  : datos.recuperado.ventas === 0
                    ? "Ventas con factura de clientes a los que un asesor les volvió a escribir"
                    : `${datos.recuperado.ventas} venta${datos.recuperado.ventas === 1 ? "" : "s"} con factura, después de que un asesor les volvió a escribir`}
              />
            </div>
            {datos.recuperado.ventas > 0 && (
              <div className="-mt-2">
                <button onClick={() => setVerRecuperados((v) => !v)} className="text-[12px] font-medium text-signal underline underline-offset-[3px]">
                  {verRecuperados ? "Ocultar las ventas recuperadas" : "Ver las ventas recuperadas"}
                </button>
                {verRecuperados && (
                  <div className="mt-2 flex flex-col">
                    {datos.recuperado.detalle.map((v) => (
                      <button key={`${v.ticketId}-${v.dia}`} onClick={() => navigate(`ticket/${v.ticketId}`)} className="flex items-baseline justify-between gap-4 border-b border-line py-2 text-left text-[13px] hover:bg-bg">
                        <NombreCliente nombre={v.nombre} telefono={v.telefono} enFila className="font-medium" />
                        <span className="tnum shrink-0 font-mono text-[12px] text-text2">{diaCorto(`${v.dia}T12:00:00-05:00`)} · {money(v.total)}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Orden y filtros de la lista">
              <select className={SELECTOR} aria-label="Ordenar" value={orden} onChange={(e) => setOrden(e.target.value as OrdenDeReactivacion)}>
                <option value="reciente">Más recientes primero</option>
                <option value="antiguo">Más antiguos primero</option>
                <option value="monto_mayor">Mayor monto primero</option>
                <option value="monto_menor">Menor monto primero</option>
              </select>
              <select className={SELECTOR} aria-label="Filtrar por fecha" value={antiguedad} onChange={(e) => setAntiguedad(e.target.value as AntiguedadDeReactivacion)}>
                <option value="todo">Fecha: cualquiera</option>
                <option value="hasta30">Escribió hace 30 días o menos</option>
                <option value="30a60">Hace 1 a 2 meses</option>
                <option value="mas60">Hace más de 2 meses</option>
              </select>
              <select className={SELECTOR} aria-label="Filtrar por monto" value={montoMinimo} onChange={(e) => setMontoMinimo(Number(e.target.value))}>
                <option value={0}>Monto: cualquiera</option>
                <option value={200}>$200 o más</option>
                <option value={500}>$500 o más</option>
                <option value={1000}>$1.000 o más</option>
              </select>
              <span className="tnum ml-auto text-[12px] text-text2">{lista.length} de {datos.clientes.length}</span>
            </div>

            {aviso && <p className="rounded-[6px] border border-line bg-surface px-3 py-2 text-[13px]" role="status">{aviso}</p>}

            {lista.length === 0 ? (
              <EmptyState
                titulo={datos.clientes.length === 0 ? "Nadie por reactivar" : "Nadie con esos filtros"}
                detalle={datos.clientes.length === 0
                  ? "Aquí aparecen los clientes de meses anteriores que cotizaron y no compraron."
                  : "Pruebe con otra fecha u otro monto."}
              />
            ) : (
              <div className="flex flex-col gap-2" data-reactivacion-lista>
                {lista.map((c) => {
                  const reciente = c.ultimaPlantilla != null && now - Date.parse(c.ultimaPlantilla) < ESPERA_ENTRE_PLANTILLAS_MS;
                  return (
                    <Panel key={c.ticketId} className="flex flex-col gap-3 px-4 py-3.5 lg:flex-row lg:items-center lg:gap-5">
                      <button onClick={() => navigate(`ticket/${c.ticketId}`)} className="flex min-w-0 flex-1 flex-col gap-1.5 text-left" title="Abrir el chat">
                        <span className="flex min-w-0 flex-wrap items-baseline gap-x-3 gap-y-1">
                          <NombreCliente nombre={c.nombre} telefono={c.telefono} enFila className="text-[14px] font-semibold" telClassName="text-[12.5px]" />
                          {!c.abierto && <span className="rounded-[4px] bg-black/[.06] px-1.5 py-0.5 text-[11px] font-medium text-text2">Cerrado sin venta</span>}
                        </span>
                        <span className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[12.5px] text-text2">
                          {c.medida ? <MedidaChip medida={c.medida} size="sm" /> : <span>Sin medida</span>}
                          <span className="font-medium text-text">{AVANCE[c.avance]}</span>
                          {c.local && <span>{c.local}</span>}
                          {c.visita && <span>iba el {diaCorto(c.visita)}</span>}
                          <span>última vez {relTime(c.ultimaSenal, now)}</span>
                        </span>
                      </button>
                      <div className="flex shrink-0 items-center justify-between gap-5 lg:justify-end">
                        <span className="flex flex-col items-start lg:items-end">
                          <span className="tnum font-mono text-[15px] font-medium">{c.total != null ? money(c.total) : "sin valor aún"}</span>
                          <span className="tnum text-[11.5px] text-text2">
                            {c.intentos} intento{c.intentos === 1 ? "" : "s"}
                            {c.ultimaPlantilla && ` · plantilla ${relTime(c.ultimaPlantilla, now)}`}
                          </span>
                        </span>
                        <span className="flex items-center gap-2">
                          {c.abierto ? (
                            <button
                              onClick={() => void mandar(c)}
                              disabled={enviando !== null || reciente}
                              title={reciente ? "Ya se le mandó la plantilla en las últimas 24 h" : "Manda la plantilla aprobada para retomar la venta"}
                              className="btn-signal h-9 rounded-[6px] px-3.5 text-[13px]"
                            >
                              {enviando === c.ticketId ? "Enviando…" : reciente ? "Plantilla enviada" : "Enviar plantilla"}
                            </button>
                          ) : (
                            <button onClick={() => navigate(`ticket/${c.ticketId}`)} className="btn-quiet h-9 rounded-[6px] px-3.5 text-[13px]" title="El ticket está cerrado: se reabre desde el chat">
                              Abrir chat
                            </button>
                          )}
                          {c.abierto && (
                            <button onClick={() => setTerminando(c)} className="btn-quiet h-9 rounded-[6px] px-3.5 text-[13px]">Terminar</button>
                          )}
                        </span>
                      </div>
                    </Panel>
                  );
                })}
              </div>
            )}
          </>
        )}
      </div>

      <AnimatePresence>
        {terminando && (
          <Modal onClose={() => setTerminando(null)} ancho={420}>
            <div className="p-5">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-[15px] font-semibold">¿Cómo terminó?</p>
                  <p className="mt-0.5 truncate text-[13px] text-text2">
                    {clienteConTelefono(terminando.nombre, terminando.telefono)}
                    {terminando.total != null && ` · ${money(terminando.total)}`}
                  </p>
                </div>
                <button onClick={() => setTerminando(null)} className="text-text2" aria-label="Cancelar"><IconX size={17} /></button>
              </div>
              <div className="mt-4 flex flex-col gap-1.5">
                {FINALES_DE_REACTIVACION.map((final) => (
                  <button
                    key={final.id}
                    disabled={ocupado}
                    onClick={() => void terminar(terminando, final)}
                    className="rounded-[8px] border border-line bg-surface px-4 py-3 text-left text-[14px] font-medium hover:bg-bg"
                  >
                    {final.etiqueta}
                  </button>
                ))}
              </div>
              <p className="mt-3 text-[12px] text-text2">«Compró» pide la factura y el monto. Los otros tres cierran el ticket como perdido, con ese motivo.</p>
            </div>
          </Modal>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {ganando && (
          <CerrarSheet
            ticket={ganando.ticket}
            cierreInicial="ganado"
            notaInicial={ganando.nota}
            onCerrar={async (cierre, nota, venta) => {
              await cerrar(ganando.ticket.id, cierre, nota, venta);
              setGanando(null);
              await cargar();
            }}
            onCancelar={() => setGanando(null)}
          />
        )}
      </AnimatePresence>
    </div>
  );
}
