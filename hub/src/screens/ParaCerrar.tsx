import { AnimatePresence } from "framer-motion";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { IconX } from "../components/icons";
import { AgregarFactura, CamposCierreGanado, DATOS_VACIOS, faltaParaCerrar } from "../components/venta";
import { EmptyState, MarcaAsesor, MedidaChip, Modal, PageHeader, Segmented, SkeletonRows } from "../components/ui";
import { CONFIRMAR_LLANTA, FALTA_LLANTA, faltaLlanta, localDe, medidaDe, useParaCerrar, valorDe } from "../data/paraCerrar";
import type { AccionParaCerrar, ClienteArchivado, ClienteEmpujando, ClienteParaCerrar, ClientePospuesto, CurvaLlegada, DatosCierreGanado, Temperatura, VentasPendientes } from "../data/types";
import { coincideTelefono, money, relTime, telefonoLegible } from "../lib/format";
import { NombreCliente } from "../components/cliente";
import { navigate } from "../router";
import { source, useHub, useNow } from "../store";

/**
 * PARA CERRAR — a quién empujar hoy para llegar a la venta (Manuel, 24-oct).
 *
 * Para cerrar es un calendario: cada cliente en el día que dijo que viene, y
 * al lado el desglose del día tocado, los que no vinieron y los que no dijeron
 * día (con el tope de 10 por día para el equipo). Empujando (ya les
 * escribieron; se puede ignorar) y el Archivo (14 días sin texto) son listas. Las reglas viven en app/src/domain/paraCerrar.ts.
 *
 * Entra también quien confirmó día sin haber elegido llanta (checklist v3): su
 * tarjeta dice qué falta confirmar y el calendario lo marca «Falta llanta».
 */

type Vista = "cerrar" | "empujando" | "porcompletar" | "archivo";

/** A quién se está por cerrar como ganado: un cliente de la lista o uno que dijo «ya compré». */
interface PorVender { ticketId: number; nombre: string | null; telefono: string; detalle: string }

const MOTIVOS = ["Precio", "Compró en otro lado", "No contestó", "Ya no necesita", "Otro"];

interface Deshacer { texto: string; accion?: () => Promise<void> }

/** A quién se está posponiendo; `hasta` si ya estaba pospuesto (para «Cambiar día»). */
interface PorPosponer { ticketId: number; nombre: string | null; hasta?: string }

export function ParaCerrar() {
  const { datos, error, cargar, decidir } = useParaCerrar();
  const { dataMode, cerrar, deshacerVenta, registroVenta } = useHub();
  const now = useNow();
  const [vista, setVista] = useState<Vista>("cerrar");
  const [vendiendo, setVendiendo] = useState<PorVender | null>(null);
  const [ventaVendido, setVentaVendido] = useState<DatosCierreGanado>(DATOS_VACIOS);
  const [pendientes, setPendientes] = useState<VentasPendientes | null>(null);
  const cargarPendientes = useCallback(async () => {
    try { setPendientes(await source.getVentasPendientes()); } catch { /* la pestaña dice «Cargando…» y se reintenta al volver */ }
  }, []);
  const pideVenta = registroVenta?.confirmarGanado ?? true;
  const venderA = (v: PorVender) => { setVentaVendido(DATOS_VACIOS); setVendiendo(v); };
  const [perdiendo, setPerdiendo] = useState<ClienteParaCerrar | null>(null);
  const [posponiendo, setPosponiendo] = useState<PorPosponer | null>(null);
  const [aviso, setAviso] = useState<Deshacer | null>(null);

  useEffect(() => { if (dataMode === "real") void cargar(); }, [dataMode, cargar]);
  useEffect(() => { if (dataMode === "real") void cargarPendientes(); }, [dataMode, cargarPendientes]);
  useEffect(() => {
    if (!aviso) return;
    const t = setTimeout(() => setAviso(null), 8000);
    return () => clearTimeout(t);
  }, [aviso]);

  const hacer = async (texto: string, ir: () => Promise<void>, volver?: () => Promise<void>) => {
    try {
      await ir();
      setAviso({ texto, accion: volver });
    } catch (e) {
      setAviso({ texto: `No se pudo: ${(e as Error).message}` });
    }
  };
  const accion = (id: number, a: AccionParaCerrar) => () => decidir(id, a);
  const cerrarYRecargar = (id: number, cierre: "ganado" | "perdido", nota?: string, venta?: DatosCierreGanado) => async () => {
    await cerrar(id, cierre, nota, venta);
    await Promise.all([cargar(), cargarPendientes()]);
  };
  // El «Deshacer» del aviso de «Vendido»: vuelve a su día en el calendario.
  const deshacerYRecargar = (id: number) => async () => {
    await deshacerVenta(id);
    await Promise.all([cargar(), cargarPendientes()]);
  };

  const subs: Record<Vista, string> = {
    cerrar: "Aceptaron precio y local, o ya dijeron qué día vienen; el último mensaje es de ellos",
    empujando: "Ya les escribieron. Salen si compran, con la ✕ o a los 14 días",
    porcompletar: "Dijeron «ya compré», o son ganados sin factura: confirma y completa la venta",
    archivo: "14 días sin texto. No salen en ninguna lista, pero aquí siguen",
  };

  if (dataMode !== "real") {
    return (
      <div className="h-full overflow-y-auto">
        <PageHeader titulo="Para cerrar" sub={subs.cerrar} />
        <EmptyState titulo="Para cerrar trabaja con datos reales" detalle="Sale de las cotizaciones, los mensajes y las facturas de Contífico. En el demo no hay nada que mostrar." />
      </div>
    );
  }

  const controles = (
    <>
      <Segmented<Vista>
        id="Lista"
        valor={vista}
        onChange={setVista}
        opciones={[
          { valor: "cerrar", label: "Para cerrar", badge: datos?.paraCerrar.length, tono: "neutral" },
          { valor: "empujando", label: "Empujando", badge: datos?.empujando.length, tono: "neutral" },
          {
            valor: "porcompletar", label: "Por completar",
            badge: pendientes ? pendientes.porConfirmar.length : undefined, tono: "neutral",
          },
        ]}
      />
      <button
        type="button"
        onClick={() => setVista("archivo")}
        aria-pressed={vista === "archivo"}
        className={`h-[34px] rounded-[6px] px-2.5 text-[13px] ${vista === "archivo" ? "font-semibold text-text" : "text-text2 hover:bg-black/[.04] hover:text-text"}`}
      >
        Archivo <span className="tnum font-mono text-[12px]">{datos?.archivo.length ?? ""}</span>
      </button>
    </>
  );

  return (
    <div className="h-full overflow-y-auto">
      <div className="hidden md:block">
        <PageHeader titulo="Para cerrar" sub={subs[vista]}>{controles}</PageHeader>
      </div>
      <div className="flex items-center gap-2 px-4 pt-3 pb-3 md:hidden">{controles}</div>

      <div className="px-5 pb-10 md:px-8">
        {!datos && !error && <SkeletonRows n={6} />}
        {!datos && error && <EmptyState titulo="No se pudo cargar" detalle={error} accion={<button className="btn-quiet h-9 rounded-[6px] px-3.5 text-[13px]" onClick={() => void cargar()}>Reintentar</button>} />}

        {datos && vista === "cerrar" && (
          <VistaCerrar
            lista={datos.paraCerrar}
            empujando={datos.empujando}
            tope={datos.tope}
            contactados={datos.contactadosHoy}
            pospuestos={datos.pospuestosLista ?? []}
            compraron={datos.compraron}
            now={now}
            onSacar={(c) => void hacer(`${c.nombre ?? "Cliente"} salió de Empujando`, accion(c.ticketId, { accion: "sacar" }), accion(c.ticketId, { accion: "devolver" }))}
            onVendido={(c) => venderA({ ticketId: c.ticketId, nombre: c.nombre, telefono: c.telefono, detalle: faltaLlanta(c) ? `${valorDe(c, money)} · ${FALTA_LLANTA.toLowerCase()}` : `${money(c.total)} · ${c.llantas}` })}
            onPerdido={setPerdiendo}
            onPosponer={setPosponiendo}
            onTraer={(c) => void hacer(`${c.nombre ?? "Cliente"} volvió a la lista`, accion(c.ticketId, { accion: "no_posponer" }), accion(c.ticketId, { accion: "posponer", hasta: c.hasta }))}
          />
        )}
        {datos && vista === "empujando" && (
          <VistaEmpujando
            lista={datos.empujando}
            compraron={datos.compraron}
            now={now}
            onSacar={(c) => void hacer(`${c.nombre ?? "Cliente"} salió de Empujando`, accion(c.ticketId, { accion: "sacar" }), accion(c.ticketId, { accion: "devolver" }))}
          />
        )}
        {vista === "porcompletar" && (
          <VistaPorCompletar
            pendientes={pendientes}
            now={now}
            onListo={() => void Promise.all([cargar(), cargarPendientes()])}
            onCompraAca={(p) => venderA({ ticketId: p.conversationId, nombre: p.nombre, telefono: p.telefono, detalle: p.texto ? `Dijo: «${p.texto}»` : "Dijo que ya compró" })}
            onCompraAfuera={(p) => void hacer(`Perdido · ${p.nombre ?? p.telefono} · compró en otro lado`, cerrarYRecargar(p.conversationId, "perdido", "Compró en otro lado"))}
          />
        )}
        {datos && vista === "archivo" && (
          <VistaArchivo
            lista={datos.archivo}
            now={now}
            onRevivir={(c) => void hacer(`${c.nombre ?? "Cliente"} salió del archivo`, accion(c.ticketId, { accion: "revivir" }), accion(c.ticketId, { accion: "no_revivir" }))}
          />
        )}
      </div>

      <AnimatePresence>
        {/* «Vendido» se confirma antes y, si igual fue un error, el aviso trae
            «Deshacer»: vuelve a su etapa y su día (no «reabrir», que empieza
            una visita nueva sin la cotización ni el día). Perdido no tiene. */}
        {vendiendo && (
          <Modal onClose={() => setVendiendo(null)}>
            <Hoja titulo={`¿Vendido a ${vendiendo.nombre ?? "este cliente"}?`} detalle={`${vendiendo.detalle} — el ticket se cierra como ganado.`} onCerrar={() => setVendiendo(null)}>
              {pideVenta && <div className="-mt-3"><CamposCierreGanado datos={ventaVendido} onChange={setVentaVendido} yaCompleta={false} /></div>}
              {pideVenta && faltaParaCerrar(ventaVendido, false) && <p className="-mt-2 text-[12px] text-text2">{faltaParaCerrar(ventaVendido, false)}</p>}
              <div className="flex justify-end gap-2">
                <button className="btn-quiet h-9 rounded-[6px] px-3.5 text-[13px]" onClick={() => setVendiendo(null)}>Cancelar</button>
                <button className="btn-signal h-9 rounded-[6px] px-3.5 text-[13px]" disabled={pideVenta && Boolean(faltaParaCerrar(ventaVendido, false))} onClick={() => {
                  const c = vendiendo; setVendiendo(null);
                  void hacer(`Vendido · ${c.nombre ?? c.telefono}`, cerrarYRecargar(c.ticketId, "ganado", undefined, pideVenta ? ventaVendido : undefined), deshacerYRecargar(c.ticketId));
                }}>Sí, vendido</button>
              </div>
            </Hoja>
          </Modal>
        )}
        {perdiendo && (
          <Modal onClose={() => setPerdiendo(null)}>
            <Hoja titulo={`¿Por qué se perdió ${perdiendo.nombre ?? "este cliente"}?`} detalle="El ticket se cierra como perdido con ese motivo." onCerrar={() => setPerdiendo(null)}>
              <div className="flex flex-wrap gap-2">
                {MOTIVOS.map((m) => (
                  <button key={m} className="btn-quiet h-9 rounded-[6px] px-3.5 text-[13px]" onClick={() => {
                    const c = perdiendo; setPerdiendo(null);
                    void hacer(`Perdido · ${c.nombre ?? c.telefono} · ${m}`, cerrarYRecargar(c.ticketId, "perdido", `Para cerrar: ${m}`));
                  }}>{m}</button>
                ))}
              </div>
            </Hoja>
          </Modal>
        )}
        {posponiendo && (
          <Modal onClose={() => setPosponiendo(null)} ancho={440}>
            <Hoja titulo={`¿Hasta qué día pospones a ${posponiendo.nombre ?? "este cliente"}?`} detalle="Toca el día en el calendario. Ese día aparece en el calendario de Para cerrar; si escribe antes, vuelve solo." onCerrar={() => setPosponiendo(null)}>
              <ElegirDia
                now={now}
                actual={posponiendo.hasta}
                ocupados={ocupadosPorDia(datos)}
                onListo={(hasta) => {
                  const c = posponiendo; setPosponiendo(null);
                  const antes = c.hasta;
                  void hacer(
                    `${c.nombre ?? "Cliente"} vuelve el ${fechaLarga(claveDia(hasta))}`,
                    accion(c.ticketId, { accion: "posponer", hasta: hasta.toISOString() }),
                    antes ? accion(c.ticketId, { accion: "posponer", hasta: antes }) : accion(c.ticketId, { accion: "no_posponer" }),
                  );
                }}
              />
            </Hoja>
          </Modal>
        )}
      </AnimatePresence>

      {aviso && (
        <div role="status" className="fixed bottom-[104px] left-1/2 z-50 flex -translate-x-1/2 items-center gap-4 rounded-[8px] bg-text px-4 py-2.5 text-[13px] text-white shadow-pop md:bottom-6">
          <span>{aviso.texto}</span>
          {aviso.accion && (
            <button className="font-semibold text-[#e8a49b]" onClick={() => { const a = aviso.accion!; setAviso(null); void a(); }}>Deshacer</button>
          )}
        </div>
      )}
    </div>
  );
}

/* ── Para cerrar: el contador, el mes y el panel del lado ──
   Cada cliente que dijo un día está escrito en ese día del calendario, sin
   «+3 más». El panel de la derecha es el desglose de lo que se toque: un día,
   los que no vinieron en el mes que se mira, o los que no dijeron día. */

type Lado = { tipo: "dia"; dia: string } | { tipo: "novinieron" } | { tipo: "sindia" } | { tipo: "pospuestos" } | { tipo: "estadistica" };
type Cita =
  | { tipo: "cerrar"; c: ClienteParaCerrar; dia: string }
  | { tipo: "empujando"; c: ClienteEmpujando; dia: string }
  /** Pospuesto: va en el día que vuelve a la lista (Manuel, 24-nov). */
  | { tipo: "pospuesto"; c: ClientePospuesto; dia: string };

/** La hora con que se ordena en el día. */
const cuando = (cita: Cita) => (cita.tipo === "pospuesto" ? cita.c.hasta : cita.c.visita ?? "");

const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
const SEMANA = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];
const CORTO = ["Dom", "Lun", "Mar", "Mié", "Jue", "Vie", "Sáb"];

/** «2026-10-25» en la hora del navegador (Quito para Depot). */
function claveDia(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
function desdeClave(k: string): Date {
  const [y, m, d] = k.split("-").map(Number);
  return new Date(y, m - 1, d);
}
/** «jueves 26 de noviembre». */
function fechaLarga(k: string): string {
  const d = desdeClave(k);
  return `${SEMANA[d.getDay()]} ${d.getDate()} de ${MESES[d.getMonth()]}`;
}
/** «Hoy», «Mañana», «Ayer» o «jue 29». */
function diaCorto(k: string, hoy: string): string {
  const n = Math.round((desdeClave(k).getTime() - desdeClave(hoy).getTime()) / 86_400_000);
  if (n === 0) return "Hoy";
  if (n === 1) return "Mañana";
  if (n === -1) return "Ayer";
  const d = desdeClave(k);
  return `${CORTO[d.getDay()]} ${d.getDate()}`;
}

function VistaCerrar({ lista, empujando, tope, contactados, pospuestos, compraron, now, onVendido, onPerdido, onPosponer, onSacar, onTraer }: {
  lista: ClienteParaCerrar[]; empujando: ClienteEmpujando[]; tope: number; contactados: number; pospuestos: ClientePospuesto[]; compraron: number; now: number;
} & Acciones) {
  const hoy = claveDia(new Date(now));
  const [mes, setMes] = useState(() => ({ y: new Date(now).getFullYear(), m: new Date(now).getMonth() }));
  const [lado, setLadoBase] = useState<Lado>({ tipo: "dia", dia: hoy });
  const panel = useRef<HTMLElement>(null);
  // Cuando el panel no está al lado (pantallas angostas), bajar hasta él.
  const setLado = (l: Lado) => {
    setLadoBase(l);
    if (!window.matchMedia("(min-width: 1280px)").matches) {
      requestAnimationFrame(() => panel.current?.scrollIntoView({ behavior: "smooth", block: "start" }));
    }
  };

  const porDia = useMemo(() => {
    const mapa = new Map<string, Cita[]>();
    const poner = (cita: Cita) => { const l = mapa.get(cita.dia); if (l) l.push(cita); else mapa.set(cita.dia, [cita]); };
    for (const c of lista) if (c.visita) poner({ tipo: "cerrar", c, dia: claveDia(new Date(c.visita)) });
    for (const c of empujando) if (c.visita) poner({ tipo: "empujando", c, dia: claveDia(new Date(c.visita)) });
    for (const c of pospuestos) poner({ tipo: "pospuesto", c, dia: claveDia(new Date(c.hasta)) });
    // En el día: primero los que atiende un asesor (que no se pierdan), después
    // la hora; a igual hora, primero a quien le toca escribir.
    for (const l of mapa.values()) l.sort((a, b) => Number(Boolean(b.c.atiendeAsesor)) - Number(Boolean(a.c.atiendeAsesor)) || cuando(a).localeCompare(cuando(b)) || (a.tipo === "cerrar" ? -1 : 1));
    return mapa;
  }, [lista, empujando, pospuestos]);

  const prefijo = `${mes.y}-${String(mes.m + 1).padStart(2, "0")}`;
  const noVinieron = [...porDia.entries()]
    .filter(([d]) => d < hoy && d.startsWith(prefijo))
    .sort(([a], [b]) => b.localeCompare(a))
    .flatMap(([, l]) => l)
    .filter((c) => c.tipo !== "pospuesto");
  const sinDia = lista.filter((c) => !c.visita);
  const quedan = Math.max(0, tope - contactados);
  const irAMes = (delta: number) => setMes((x) => { const d = new Date(x.y, x.m + delta, 1); return { y: d.getFullYear(), m: d.getMonth() }; });
  const acciones = { onVendido, onPerdido, onPosponer, onSacar, onTraer };

  return (
    <div className="flex flex-col gap-5">
      <Contador tope={tope} contactados={contactados} />

      <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_360px] 2xl:grid-cols-[minmax(0,1fr)_420px]">
        <Calendario
          y={mes.y} m={mes.m} hoy={hoy} porDia={porDia}
          seleccionado={lado.tipo === "dia" ? lado.dia : null}
          onDia={(dia) => setLado({ tipo: "dia", dia })}
          onMes={irAMes}
          onHoy={() => { const d = new Date(now); setMes({ y: d.getFullYear(), m: d.getMonth() }); setLadoBase({ tipo: "dia", dia: hoy }); }}
          atajos={
            <>
              <Atajo activo={lado.tipo === "novinieron"} tono="signal" n={noVinieron.length} onClick={() => setLado({ tipo: "novinieron" })}>No vinieron en {MESES[mes.m]}</Atajo>
              <Atajo activo={lado.tipo === "sindia"} tono="warn" n={sinDia.length} onClick={() => setLado({ tipo: "sindia" })}>Sin día</Atajo>
              <Atajo activo={lado.tipo === "pospuestos"} tono="text" n={pospuestos.length} onClick={() => setLado({ tipo: "pospuestos" })}>Pospuestos</Atajo>
              <button
                type="button"
                onClick={() => setLado({ tipo: "estadistica" })}
                aria-pressed={lado.tipo === "estadistica"}
                className={`h-8 rounded-[6px] px-2.5 text-[13px] underline-offset-2 ${lado.tipo === "estadistica" ? "font-semibold text-text underline" : "text-text2 hover:text-text hover:underline"}`}
              >
                ¿Cómo se calcula el color?
              </button>
            </>
          }
        />

        <aside ref={panel} className="scroll-mt-3 rounded-[10px] border border-line bg-surface xl:sticky xl:top-4 xl:max-h-[calc(100vh-32px)] xl:overflow-y-auto">
          {lado.tipo === "dia" && <LadoDia dia={lado.dia} hoy={hoy} citas={porDia.get(lado.dia) ?? []} now={now} {...acciones} />}
          {lado.tipo === "novinieron" && <LadoNoVinieron mes={MESES[mes.m]} citas={noVinieron} hoy={hoy} now={now} {...acciones} />}
          {lado.tipo === "pospuestos" && <LadoPospuestos lista={pospuestos} hoy={hoy} now={now} {...acciones} />}
          {lado.tipo === "sindia" && <LadoSinDia lista={sinDia} quedan={quedan} hoy={hoy} now={now} {...acciones} />}
          {lado.tipo === "estadistica" && <LadoEstadistica now={now} />}
        </aside>
      </div>

      {compraron > 0 && <p className="px-0.5 text-[12px] text-text2">{compraron} ya compraron (factura en Contífico)</p>}
    </div>
  );
}

function Contador({ tope, contactados }: { tope: number; contactados: number }) {
  const quedan = Math.max(0, tope - contactados);
  const listo = quedan === 0;
  return (
    <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-5 gap-y-2 rounded-[10px] border border-line bg-surface px-5 py-4">
      <div>
        <span className="text-[14px] font-semibold">Hoy: {contactados} de {tope} contactados</span>
        <span className="ml-2 text-[13px] text-text2">
          {listo ? "Listo por hoy." : `Faltan ${quedan}. Cuenta lo que cualquiera del equipo escribe hoy a estos clientes.`}
        </span>
      </div>
      <span className={`tnum row-span-2 font-mono text-[26px] font-medium ${listo ? "text-ok" : "text-signal"}`}>{contactados}/{tope}</span>
      <div className="h-1 overflow-hidden rounded-full bg-line">
        <div className={`h-full ${listo ? "bg-ok" : "bg-signal"}`} style={{ width: `${Math.min(100, (contactados / tope) * 100)}%` }} />
      </div>
    </div>
  );
}

function Atajo({ activo, tono, n, onClick, children }: { activo: boolean; tono: "signal" | "warn" | "text"; n: number; onClick: () => void; children: React.ReactNode }) {
  const color = tono === "signal" ? "text-signal" : tono === "warn" ? "text-warn" : "text-text2";
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={activo}
      className={`flex h-8 items-center gap-2 rounded-[6px] border px-3 text-[13px] font-medium transition-colors ${activo ? "border-text bg-text text-white" : "border-line bg-surface hover:border-line-strong"}`}
    >
      {children}
      <span className={`tnum font-mono text-[12px] font-bold ${activo ? "text-white" : color}`}>{n}</span>
    </button>
  );
}

/* ── El mes ── */

function Calendario({ y, m, hoy, porDia, seleccionado, onDia, onMes, onHoy, atajos }: {
  y: number; m: number; hoy: string; porDia: Map<string, Cita[]>; seleccionado: string | null;
  onDia: (dia: string) => void; onMes: (delta: number) => void; onHoy: () => void; atajos: React.ReactNode;
}) {
  const primero = new Date(y, m, 1);
  const inicio = new Date(y, m, 1 - ((primero.getDay() + 6) % 7)); // el lunes de esa semana
  const semanas = Math.ceil(((primero.getDay() + 6) % 7 + new Date(y, m + 1, 0).getDate()) / 7);
  const dias = Array.from({ length: semanas * 7 }, (_, i) => new Date(inicio.getFullYear(), inicio.getMonth(), inicio.getDate() + i));
  const enElMes = [...porDia.entries()].filter(([d]) => d.startsWith(`${y}-${String(m + 1).padStart(2, "0")}`)).reduce((a, [, l]) => a + l.length, 0);

  return (
    <section className="overflow-hidden rounded-[10px] border border-line bg-surface">
      <div className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-3">
        <h2 className="mr-auto text-[16px] font-semibold capitalize">
          {MESES[m]} {y}
          <span className="ml-2.5 text-[12px] font-normal normal-case text-text2">{enElMes} {enElMes === 1 ? "cita" : "citas"}</span>
        </h2>
        <button type="button" onClick={() => onMes(-1)} aria-label="Mes anterior" className="btn-quiet grid h-8 w-8 place-items-center rounded-[6px] text-[15px]">‹</button>
        <button type="button" onClick={onHoy} className="btn-quiet h-8 rounded-[6px] px-3 text-[13px]">Hoy</button>
        <button type="button" onClick={() => onMes(1)} aria-label="Mes siguiente" className="btn-quiet grid h-8 w-8 place-items-center rounded-[6px] text-[15px]">›</button>
      </div>
      <div className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-2.5">
        {atajos}
        <span className="ml-auto hidden items-center gap-3.5 text-[12px] text-text2 lg:flex">
          <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-ok" />viene</span>
          <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-warn" />escribir hoy</span>
          <span className="flex items-center gap-1.5 text-text3 line-through decoration-text3"><span className="h-2 w-2 rounded-full bg-text3/60" />ya no viene</span>
          <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full border-[1.5px] border-text3" />ya le escribieron</span>
          <span className="flex items-center gap-1.5"><MarcaPospuesto />pospuesto: vuelve ese día</span>
        </span>
      </div>
      <div className="grid grid-cols-7 border-b border-line">
        {["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"].map((d) => (
          <span key={d} className="px-2 py-1.5 text-[11px] font-medium text-text2">{d}</span>
        ))}
      </div>
      <div className="grid grid-cols-7">
        {dias.map((d, i) => {
          const k = claveDia(d);
          const citas = porDia.get(k) ?? [];
          const fuera = d.getMonth() !== m;
          const esHoy = k === hoy;
          const sel = k === seleccionado;
          return (
            <button
              key={k}
              type="button"
              onClick={() => onDia(k)}
              aria-pressed={sel}
              aria-label={`${SEMANA[d.getDay()]} ${d.getDate()}: ${citas.length} ${citas.length === 1 ? "cliente" : "clientes"}${citas.some((x) => faltaLlanta(x.c)) ? `, ${citas.filter((x) => faltaLlanta(x.c)).length} sin llanta elegida` : ""}`}
              className={`flex min-h-[56px] min-w-0 flex-col items-stretch gap-0.5 border-line px-1 pt-1.5 pb-2 text-left transition-colors md:min-h-[92px] ${i % 7 < 6 ? "border-r" : ""} ${i < dias.length - 7 ? "border-b" : ""} ${fuera ? "bg-black/[.018]" : ""} ${sel ? "bg-signal-tint shadow-[inset_0_0_0_2px_var(--color-signal)]" : "hover:bg-signal-tint"}`}
            >
              <span className="flex items-center justify-between px-1 pb-0.5">
                <span className={`tnum font-mono text-[12px] ${esHoy ? "rounded-full bg-signal px-1.5 font-bold text-white" : fuera ? "text-text3" : "text-text2"}`}>{d.getDate()}</span>
                {citas.length > 0 && <span className="tnum font-mono text-[10.5px] text-text2">{citas.length}</span>}
              </span>
              {/* Escritorio: todos los nombres. Teléfono: un punto por cliente. */}
              <span className="hidden flex-col gap-px md:flex">
                {citas.map((cita) => <Renglon key={`${cita.tipo}-${cita.c.ticketId}`} cita={cita} tenue={fuera} />)}
              </span>
              <span className="flex flex-wrap justify-center gap-0.5 md:hidden">
                {citas.map((cita) => <Punto key={`${cita.tipo}-${cita.c.ticketId}`} cita={cita} />)}
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
}

/* Temperatura (app/src/domain/paraCerrar.ts): verde viene, ámbar escribir hoy,
   gris ya no viene. Lleno = te toca escribir; hueco = ya le escribieron. */
const LLENO: Record<Temperatura, string> = { caliente: "bg-ok", ultima: "bg-warn", fria: "bg-text3/60" };
const HUECO: Record<Temperatura, string> = { caliente: "border-ok", ultima: "border-warn", fria: "border-text3/60" };

/** Pospuesto: un rombo, para que no se confunda con los puntos de temperatura. */
function MarcaPospuesto({ grande = false }: { grande?: boolean }) {
  return <span className={`${grande ? "h-2.5 w-2.5" : "h-2 w-2"} shrink-0 rotate-45 rounded-[1.5px] bg-[#6b5bd6]`} />;
}

function Punto({ cita, grande = false }: { cita: Cita; grande?: boolean }) {
  if (cita.tipo === "pospuesto") return <MarcaPospuesto grande={grande} />;
  const t = cita.c.temperatura;
  const tam = grande ? "h-2.5 w-2.5" : "h-1.5 w-1.5";
  return cita.tipo === "empujando"
    ? <span className={`${tam} shrink-0 rounded-full ${grande ? "border-[1.5px]" : "border"} ${HUECO[t]}`} />
    : <span className={`${tam} shrink-0 rounded-full ${LLENO[t]}`} />;
}

function Renglon({ cita, tenue }: { cita: Cita; tenue: boolean }) {
  if (cita.tipo === "pospuesto") {
    return (
      <span className={`grid grid-cols-[8px_minmax(0,1fr)] items-center gap-x-1.5 rounded-[4px] bg-[#6b5bd6]/[.08] px-1 py-[2px] ${tenue ? "opacity-60" : ""}`}>
        <MarcaPospuesto />
        <span className="min-w-0 text-[12px] leading-[1.25] font-medium break-words text-[#4b3fb0]">{cita.c.nombre ?? telefonoLegible(cita.c.telefono)}</span>
        <span className="col-start-2 truncate font-mono text-[10.5px] text-text2">vuelve</span>
      </span>
    );
  }
  return (
    <span className={`grid grid-cols-[8px_minmax(0,1fr)] items-center gap-x-1.5 rounded-[4px] px-1 py-[2px] ${tenue ? "opacity-60" : ""}`}>
      <Punto cita={cita} />
      {/* Tachado solo si ya no viene (gris): mientras los datos digan que todavía
          puede llegar, se ve con su color aunque su día ya haya pasado. */}
      <span className={`min-w-0 text-[12px] leading-[1.25] font-medium break-words ${cita.c.temperatura === "fria" ? "text-text3 line-through decoration-text3 decoration-[1.5px]" : cita.tipo === "empujando" ? "text-text2" : ""}`}>
        {cita.c.atiendeAsesor && <span className="mr-1 inline-block align-[-3px]"><MarcaAsesor solo /></span>}
        {cita.c.nombre ?? telefonoLegible(cita.c.telefono)}
      </span>
      {cita.c.visitaHora && <span className="col-start-2 truncate font-mono text-[10.5px] text-text2">{cita.c.visitaHora}</span>}
      {faltaLlanta(cita.c) && <span className="col-start-2 truncate text-[10.5px] font-semibold text-warn">{FALTA_LLANTA}</span>}
    </span>
  );
}

/* ── El panel del lado ── */

type Acciones = {
  onVendido: (c: ClienteParaCerrar) => void; onPerdido: (c: ClienteParaCerrar) => void;
  onPosponer: (c: PorPosponer) => void; onSacar: (c: ClienteEmpujando) => void;
  /** Saca un pospuesto antes de tiempo: vuelve ya a la lista. */
  onTraer: (c: ClientePospuesto) => void;
};

function CabezaLado({ titulo, n, tono = "signal", detalle }: { titulo: string; n?: number; tono?: "signal" | "warn" | "text"; detalle: string }) {
  const color = tono === "signal" ? "text-signal" : tono === "warn" ? "text-warn" : "text-text";
  return (
    <div className="px-5 pt-5 pb-3">
      <div className="flex items-baseline justify-between gap-3">
        <h3 className="text-[17px] font-semibold tracking-[-0.01em] first-letter:uppercase">{titulo}</h3>
        {n !== undefined && <span className={`tnum font-mono text-[26px] font-medium ${color}`}>{n}</span>}
      </div>
      <p className="mt-1 text-[13px] text-text2">{detalle}</p>
    </div>
  );
}

function ListaCitas({ citas, hoy, now, ...acciones }: { citas: Cita[]; hoy: string; now: number } & Acciones) {
  return (
    <div className="flex flex-col gap-2.5 px-4 pb-4">
      {citas.map((cita) => <TarjetaCita key={`${cita.tipo}-${cita.c.ticketId}`} cita={cita} hoy={hoy} now={now} {...acciones} />)}
    </div>
  );
}

function LadoDia({ dia, hoy, citas, now, ...acciones }: { dia: string; hoy: string; citas: Cita[]; now: number } & Acciones) {
  const d = desdeClave(dia);
  const rel = diaCorto(dia, hoy);
  const fecha = `${SEMANA[d.getDay()]} ${d.getDate()} de ${MESES[d.getMonth()]}`;
  const titulo = rel === "Hoy" ? "Vienen hoy" : ["Mañana", "Ayer"].includes(rel) ? `${rel} · ${fecha}` : fecha;
  const detalle = dia === hoy ? "Confirmar que llegan y que la llanta está lista."
    : dia < hoy ? "Ese día ya pasó: los que siguen aquí no compraron. Reagendar."
    : citas.some((x) => faltaLlanta(x.c)) ? "Dijeron que vienen este día. Con los de «Falta llanta», confirmar antes cuál vienen a buscar."
    : "Dijeron que vienen este día.";
  return (
    <>
      <CabezaLado titulo={titulo} n={citas.length} tono={dia < hoy ? "text" : "signal"} detalle={detalle} />
      {citas.length === 0
        ? <p className="px-5 pb-6 text-[13px] text-text2">Nadie dijo que viene este día, y nadie está pospuesto para este día.</p>
        : <ListaCitas citas={citas} hoy={hoy} now={now} {...acciones} />}
    </>
  );
}

function LadoNoVinieron({ mes, citas, hoy, now, ...acciones }: { mes: string; citas: Cita[]; hoy: string; now: number } & Acciones) {
  const dias = [...new Set(citas.map((c) => c.dia))];
  return (
    <>
      <CabezaLado titulo={`No vinieron en ${mes}`} n={citas.length} tono="text" detalle="Dijeron un día que ya pasó y no hay factura. Son los más fáciles de recuperar: reagendar." />
      {citas.length === 0
        ? <p className="px-5 pb-6 text-[13px] text-text2">Nadie quedó mal este mes.</p>
        : dias.map((dia) => (
          <div key={dia}>
            <p className="px-5 pt-1 pb-2 text-[12px] font-semibold text-text2 first-letter:uppercase">{diaCorto(dia, hoy)}</p>
            <ListaCitas citas={citas.filter((c) => c.dia === dia)} hoy={hoy} now={now} {...acciones} />
          </div>
        ))}
    </>
  );
}

function LadoSinDia({ lista, quedan, hoy, now, ...acciones }: { lista: ClienteParaCerrar[]; quedan: number; hoy: string; now: number } & Acciones) {
  const [verMas, setVerMas] = useState(false);
  // Ya vienen ordenados por puntaje: los primeros son los del tope de hoy.
  // Los grises (ya no vienen) nunca ocupan un lugar del tope.
  const arriba = lista.filter((c) => c.temperatura !== "fria").slice(0, Math.max(quedan, 0));
  const abajo = lista.filter((c) => !arriba.includes(c));
  const citas = (l: ClienteParaCerrar[]): Cita[] => l.map((c) => ({ tipo: "cerrar", c, dia: "" }));
  return (
    <>
      <CabezaLado titulo="Sin día" n={lista.length} tono="warn" detalle={quedan > 0 ? `Aceptaron precio y local; falta que digan cuándo. Primero estos ${arriba.length}: más plata y conversación fresca.` : "Aceptaron precio y local; falta que digan cuándo."} />
      {lista.length === 0 && <p className="px-5 pb-6 text-[13px] text-text2">Todos dijeron un día.</p>}
      <ListaCitas citas={citas(arriba)} hoy={hoy} now={now} {...acciones} />
      {abajo.length > 0 && (verMas
        ? <>
            <p className="px-5 pb-2 text-[12px] font-semibold text-text2">Debajo del tope</p>
            <ListaCitas citas={citas(abajo)} hoy={hoy} now={now} {...acciones} />
            <div className="px-4 pb-4"><button className="w-full rounded-[8px] border border-dashed border-line-strong py-2.5 text-[13px] text-text2 hover:text-text" onClick={() => setVerMas(false)}>Esconder los {abajo.length} de abajo</button></div>
          </>
        : <div className="px-4 pb-4"><button className="w-full rounded-[8px] border border-dashed border-line-strong py-2.5 text-[13px] text-text2 hover:text-text" onClick={() => setVerMas(true)}>+{abajo.length} más debajo del tope</button></div>
      )}
    </>
  );
}

function LadoPospuestos({ lista, hoy, now, ...acciones }: { lista: ClientePospuesto[]; hoy: string; now: number } & Acciones) {
  const citas: Cita[] = lista.map((c) => ({ tipo: "pospuesto", c, dia: claveDia(new Date(c.hasta)) }));
  const dias = [...new Set(citas.map((c) => c.dia))];
  return (
    <>
      <CabezaLado titulo="Pospuestos" n={lista.length} tono="text" detalle="Les dieron «Posponer». Cada uno vuelve a la lista el día marcado, o antes si escribe." />
      {lista.length === 0
        ? <p className="px-5 pb-6 text-[13px] text-text2">No hay nadie pospuesto.</p>
        : dias.map((dia) => (
          <div key={dia}>
            <p className="px-5 pt-1 pb-2 text-[12px] font-semibold text-text2 first-letter:uppercase">Vuelve {diaCorto(dia, hoy).toLowerCase()} · {fechaLarga(dia)}</p>
            <ListaCitas citas={citas.filter((c) => c.dia === dia)} hoy={hoy} now={now} {...acciones} />
          </div>
        ))}
    </>
  );
}

/* ── La tarjeta del panel ── */

function TarjetaPospuesto({ c, dia, hoy, now, onPosponer, onTraer }: { c: ClientePospuesto; dia: string; hoy: string; now: number } & Acciones) {
  const abrir = () => navigate(`ticket/${c.ticketId}`);
  return (
    <article className={`flex flex-col gap-2 rounded-[8px] border border-[#6b5bd6]/25 bg-[#6b5bd6]/[.04] px-4 py-3 ${c.atiendeAsesor ? "shadow-[inset_3px_0_0_var(--color-text)]" : ""}`}>
      <div className="flex items-center gap-2.5">
        <MarcaPospuesto grande />
        <NombreCliente nombre={c.nombre} telefono={c.telefono} onAbrir={abrir} partir apilado className="text-[15px] leading-tight font-semibold" telClassName="text-[12.5px]" />
        {c.atiendeAsesor && <MarcaAsesor />}
        <span className="tnum ml-auto shrink-0 font-mono text-[13px] text-text2">{valorDe(c, money)}</span>
      </div>
      <LlantaDeLaTarjeta c={c} />
      <div className="flex flex-wrap items-baseline gap-x-2 text-[13px]">
        <span className="font-mono font-bold text-[#4b3fb0]">Vuelve {diaCorto(dia, hoy).toLowerCase()}</span>
        <span className={c.local ? "" : "text-text2"}>{localDe(c)}</span>
      </div>
      <div className="flex flex-wrap gap-1.5">
        <span className="whitespace-nowrap rounded-[5px] bg-[#6b5bd6]/10 px-2 py-0.5 text-[12px] font-semibold text-[#4b3fb0]">Pospuesto</span>
        {c.pospuestoEn && <Etiqueta>Lo pospusieron {relTime(c.pospuestoEn, now)}</Etiqueta>}
      </div>
      <div className="flex flex-wrap gap-1.5 pt-0.5">
        <button className="btn-quiet h-8 rounded-[6px] px-3 text-[13px]" onClick={abrir}>Abrir chat</button>
        <button className="btn-quiet h-8 rounded-[6px] px-3 text-[13px]" onClick={() => onPosponer({ ticketId: c.ticketId, nombre: c.nombre, hasta: c.hasta })}>Cambiar día</button>
        <button className="h-8 rounded-[6px] px-2 text-[13px] text-text2 hover:bg-black/[.04] hover:text-text" onClick={() => onTraer(c)}>Traer ya</button>
      </div>
    </article>
  );
}

/**
 * Qué llanta viene a buscar. Si confirmó día sin elegirla, lo que hay que
 * hacer antes de que llegue: confirmarla (Joaquín, 22-dic).
 */
function LlantaDeLaTarjeta({ c }: { c: ClienteParaCerrar | ClienteEmpujando | ClientePospuesto }) {
  if (faltaLlanta(c)) {
    return (
      <div className="flex min-w-0 items-start gap-2 border-t border-line pt-2">
        {c.medida && <MedidaChip medida={c.medida} size="sm" />}
        <span className="text-[12.5px] leading-snug font-semibold text-warn">{CONFIRMAR_LLANTA}</span>
      </div>
    );
  }
  return (
    <div className="flex min-w-0 items-center gap-2 border-t border-line pt-2">
      {c.medida && <MedidaChip medida={c.medida} size="sm" />}
      <span className="truncate text-[12px] text-text2">{c.llantas}</span>
    </div>
  );
}

function TarjetaCita({ cita, hoy, now, ...acciones }: { cita: Cita; hoy: string; now: number } & Acciones) {
  if (cita.tipo === "pospuesto") return <TarjetaPospuesto c={cita.c} dia={cita.dia} hoy={hoy} now={now} {...acciones} />;
  return <TarjetaActiva cita={cita} hoy={hoy} now={now} {...acciones} />;
}

function TarjetaActiva({ cita, hoy, now, onVendido, onPerdido, onPosponer, onSacar }: { cita: Exclude<Cita, { tipo: "pospuesto" }>; hoy: string; now: number } & Acciones) {
  const c = cita.c;
  const dia = c.visita ? claveDia(new Date(c.visita)) : null;
  const paso = Boolean(dia && dia < hoy);
  const abrir = () => navigate(`ticket/${c.ticketId}`);
  const t = c.temperatura;

  return (
    <article className={`flex flex-col gap-2 rounded-[8px] border border-line px-4 py-3 ${cita.tipo === "empujando" || t === "fria" ? "bg-bg/60" : "bg-surface"} ${t === "fria" ? "opacity-80" : ""} ${c.atiendeAsesor ? "shadow-[inset_3px_0_0_var(--color-text)]" : ""}`}>
      <div className="flex items-center gap-2.5">
        <Punto cita={cita} grande />
        <NombreCliente nombre={c.nombre} telefono={c.telefono} onAbrir={abrir} partir apilado className="text-[15px] leading-tight font-semibold" telClassName="text-[12.5px]" />
        {c.atiendeAsesor && <MarcaAsesor />}
        <span className="tnum ml-auto shrink-0 font-mono text-[13px] text-text2">{valorDe(c, money)}</span>
      </div>
      <LlantaDeLaTarjeta c={c} />
      <div className="flex flex-wrap items-baseline gap-x-2 text-[13px]">
        <span className={`font-mono font-bold ${dia === hoy ? "text-signal" : paso ? (t === "ultima" ? "text-warn" : "text-text3") : dia ? "" : "text-text2"}`}>
          {dia ? `${diaCorto(dia, hoy)}${c.visitaHora ? ` · ${c.visitaHora}` : ""}` : "Sin día"}
        </span>
        <span className={c.local ? "" : "text-text2"}>{localDe(c)}</span>
      </div>
      <div className="flex flex-wrap gap-1.5">
        {faltaLlanta(c) && <Etiqueta tono="warn">{FALTA_LLANTA}</Etiqueta>}
        <EtiquetaTemperatura c={c} />
        {cita.tipo === "empujando" ? (
          <Etiqueta>Le escribieron {relTime(cita.c.ultimoAsesor, now)}</Etiqueta>
        ) : (
          <>
            {cita.c.volvio && <Etiqueta tono="ok">Volvió: respondió</Etiqueta>}
            {!dia && t !== "fria" && <Etiqueta tono="warn">Falta día</Etiqueta>}
            {!cita.c.ventanaAbierta && <Etiqueta>Ventana cerrada · plantilla</Etiqueta>}
            {cita.c.ultimoCliente && <Etiqueta>Escribió {relTime(cita.c.ultimoCliente, now)}</Etiqueta>}
          </>
        )}
      </div>
      <div className="flex flex-wrap gap-1.5 pt-0.5">
        {cita.tipo === "empujando" ? (
          <>
            <button className="btn-quiet h-8 rounded-[6px] px-3 text-[13px]" onClick={abrir}>Abrir chat</button>
            <button className="flex h-8 items-center gap-1 rounded-[6px] px-2 text-[13px] text-text2 hover:bg-signal-tint hover:text-signal" onClick={() => onSacar(cita.c)}><IconX size={13} />Sacar</button>
          </>
        ) : (
          <>
            <button className="btn-signal h-8 rounded-[6px] px-3 text-[13px]" onClick={abrir}>Escribir</button>
            <button className="btn-quiet h-8 rounded-[6px] px-3 text-[13px]" onClick={() => onVendido(cita.c)}>Vendido</button>
            <button className="btn-quiet h-8 rounded-[6px] px-3 text-[13px]" onClick={() => onPerdido(cita.c)}>Perdido</button>
            <button className="h-8 rounded-[6px] px-2 text-[13px] text-text2 hover:bg-black/[.04] hover:text-text" onClick={() => onPosponer({ ticketId: cita.c.ticketId, nombre: cita.c.nombre })}>Posponer</button>
          </>
        )}
      </div>
    </article>
  );
}

const pct = (p: number) => (p < 0.01 ? "<1 %" : `${Math.round(p * 100)} %`);
const enDias = (n: number) => (n === 1 ? "1 día" : `${n} días`);

/**
 * Por qué está de ese color, con el número de la curva de llegada que lo
 * respalda (se recalcula con cada factura; ver «¿Cómo se calcula el color?»).
 */
function EtiquetaTemperatura({ c }: { c: ClienteParaCerrar | ClienteEmpujando }) {
  const est = useParaCerrar((s) => s.datos?.estadistica);
  const curva = est?.[c.reloj];
  const punto = curva?.curva[Math.min(c.dias, curva.curva.length - 1)];
  if (c.temperatura === "ultima") {
    // Sin ventas suficientes la curva no dice nada: no se inventa un porcentaje.
    const conDato = Boolean(curva?.suficiente);
    const chance = conDato ? `${pct(c.probabilidad)} todavía ${c.reloj === "fecha" ? "llega" : "compra"}` : "escribir hoy";
    const titulo = conDato && punto ? `De ${punto.quedaban} que llegaron a ${enDias(c.dias)} ${c.reloj === "fecha" ? "de su fecha sin venir" : "callados"}, ${punto.compraron} compraron después.` : undefined;
    return (
      <Etiqueta tono="warn" titulo={titulo}>
        {c.reloj === "fecha"
          ? `Su día fue ${c.dias === 1 ? "ayer" : `hace ${enDias(c.dias)}`} · ${chance}`
          : `Callado ${enDias(c.dias)} · ${chance}`}
      </Etiqueta>
    );
  }
  if (c.temperatura === "fria") {
    const titulo = curva
      ? curva.suficiente
        ? `El que más tarde llegó lo hizo ${enDias(curva.corteMedido - 1)} después; con 1 día de margen, desde el día ${curva.corte} ya no viene.`
        : `Todavía hay pocas ventas (${curva.compradores}): se usa el corte por defecto de ${enDias(curva.corte)}.`
      : undefined;
    return <Etiqueta tono="fria" titulo={titulo}>Ya no viene · nadie llegó tan tarde</Etiqueta>;
  }
  return null;
}

/* ── «¿Cómo se calcula el color?»: las dos curvas, con sus números ── */

function LadoEstadistica({ now }: { now: number }) {
  const est = useParaCerrar((s) => s.datos?.estadistica);
  if (!est) return null;
  return (
    <>
      <CabezaLado
        titulo="Cómo se calcula el color"
        detalle={`Sale de las ventas reales: cada factura de Contífico se cruza con el chat por el teléfono. Se recalcula solo${est.ultimaFactura ? `; última bajada de facturas ${relTime(est.ultimaFactura, now)}` : ""}.`}
      />
      <div className="flex flex-col gap-6 px-5 pb-6">
        <BloqueCurva titulo="Los que dijeron un día" desde="su fecha" curva={est.fecha} />
        <BloqueCurva titulo="Los que no dieron día" desde="su último mensaje" curva={est.silencio} />
        <p className="text-[12px] leading-relaxed text-text2">
          La probabilidad es de los que llegaron a esos días sin comprar, cuántos compraron después (suavizada: 0 de 80 se lee como &lt;1 %, no como imposible). «Ya no viene» empieza el día siguiente al último en que alguien llegó, más 1 día de margen. Si mañana entra una venta más tardía, el corte se corre solo.
        </p>
      </div>
    </>
  );
}

function BloqueCurva({ titulo, desde, curva }: { titulo: string; desde: string; curva: CurvaLlegada }) {
  const tarde = Object.entries(curva.despuesPorDia).sort(([a], [b]) => Number(a) - Number(b)).map(([d, n]) => `${n} a ${enDias(Number(d))}`).join(", ");
  const tope = Math.max(...curva.curva.map((p) => p.probabilidad), 0.0001);
  return (
    <section className="flex flex-col gap-2.5">
      <h4 className="text-[14px] font-semibold">{titulo}</h4>
      <p className="text-[13px] text-text2">
        <span className="tnum font-mono text-text">{curva.n}</span> clientes · <span className="tnum font-mono text-text">{curva.compradores}</span> compraron:{" "}
        {curva.antes} antes, {curva.mismoDia} el mismo día, {curva.despues} después{tarde ? ` (${tarde})` : ""}.
      </p>
      {/* P(todavía compra) según los días desde {desde}; el color es el que toma el cliente ese día. */}
      {!curva.suficiente ? (
        <p className="rounded-[6px] bg-bg px-3 py-2.5 text-[12px] text-text2">Todavía no hay ventas suficientes para dibujar la curva ({curva.compradores} de 5). Mientras tanto se usa el corte por defecto: día {curva.corte}.</p>
      ) : (
      <div className="flex h-[92px] items-end gap-1" role="img" aria-label={`Probabilidad de compra por día desde ${desde}`}>
        {curva.curva.map((p) => {
          const t: Temperatura = p.k === 0 ? "caliente" : p.k < curva.corte ? "ultima" : "fria";
          return (
            <div key={p.k} className="flex min-w-0 flex-1 flex-col items-center gap-1" title={`Día ${p.k}: ${p.compraron} de ${p.quedaban} compraron (${pct(p.probabilidad)})`}>
              <span className="tnum font-mono text-[9.5px] text-text2">{pct(p.probabilidad).replace(" ", "")}</span>
              <div className={`w-full rounded-t-[3px] ${LLENO[t]}`} style={{ height: `${Math.max(2, (p.probabilidad / tope) * 56)}px` }} />
              <span className={`tnum font-mono text-[10px] ${p.k === curva.corte ? "font-bold text-text" : "text-text3"}`}>{p.k}</span>
            </div>
          );
        })}
      </div>
      )}
      <p className="text-[12px] text-text2">
        Días desde {desde}.{" "}
        {curva.suficiente
          ? <>El más tardío llegó al día {curva.corteMedido - 1}; con 1 día de margen, desde el día <b className="text-text">{curva.corte}</b> se marca «ya no viene».</>
          : <>Todavía hay pocas ventas ({curva.compradores} de 5): se usa el corte por defecto, día <b className="text-text">{curva.corte}</b>.</>}
      </p>
    </section>
  );
}

function Etiqueta({ tono, titulo, children }: { tono?: "ok" | "warn" | "signal" | "fria"; titulo?: string; children: React.ReactNode }) {
  const estilo = tono === "fria" ? "bg-black/[.05] font-semibold text-text2"
    : tono === "ok" ? "bg-ok/10 font-semibold text-ok"
    : tono === "warn" ? "bg-warn/10 font-semibold text-warn"
    : tono === "signal" ? "bg-signal-tint font-semibold text-signal"
    : "bg-bg text-text2";
  return <span title={titulo} className={`whitespace-nowrap rounded-[5px] px-2 py-0.5 text-[12px] ${estilo}`}>{children}</span>;
}

/* ── Empujando: lista llana, para ignorar ── */

function VistaEmpujando({ lista, compraron, now, onSacar }: {
  lista: ClienteEmpujando[]; compraron: number; now: number; onSacar: (c: ClienteEmpujando) => void;
}) {
  return (
    <div className="flex flex-col gap-3">
      <p className="max-w-[70ch] px-0.5 text-[13px] text-text2">
        Si el cliente contesta, vuelve solo a Para cerrar. Si su número aparece en una factura de Contífico, sale solo
        {compraron > 0 && <> (<span className="font-semibold text-ok">{compraron} ya compraron</span>)</>}.
      </p>
      {lista.length === 0 ? (
        <EmptyState titulo="No están empujando a nadie" />
      ) : (
        <Tabla cabeza={["Cliente", "Medida", "Monto", "Local", "Les escribieron", "Se archiva en", ""]} numericas={[2, 5]}>
          {lista.map((c) => (
            <tr key={c.ticketId} className="border-b border-line last:border-0 hover:bg-bg/60">
              <Celda>
                <span className="flex items-center gap-2">
                  <span className={`h-2 w-2 shrink-0 rounded-full border-[1.5px] ${HUECO[c.temperatura]}`} title={c.temperatura === "fria" ? "Ya no viene" : c.temperatura === "ultima" ? "Escribir hoy" : "Viene"} />
                  <NombreCliente nombre={c.nombre} telefono={c.telefono} onAbrir={() => navigate(`ticket/${c.ticketId}`)} className={c.temperatura === "fria" ? "text-text3" : ""} />
                  {c.atiendeAsesor && <MarcaAsesor />}
                </span>
              </Celda>
              <Celda mono>{medidaDe(c)}</Celda>
              <Celda mono derecha>{valorDe(c, money)}</Celda>
              <Celda tenue>{localDe(c)}</Celda>
              <Celda tenue>{relTime(c.ultimoAsesor, now)}</Celda>
              <Celda mono derecha clase={c.seArchivaEn <= 2 ? "text-signal" : "text-text2"}>{c.seArchivaEn} {c.seArchivaEn === 1 ? "día" : "días"}</Celda>
              <Celda>
                <button className="grid h-7 w-7 place-items-center rounded-[6px] text-text3 hover:bg-signal-tint hover:text-signal" onClick={() => onSacar(c)} aria-label={`Sacar a ${c.nombre ?? "este cliente"}`} title="Sacar de la lista">
                  <IconX size={15} />
                </button>
              </Celda>
            </tr>
          ))}
        </Tabla>
      )}
    </div>
  );
}

/* ── Archivo: buscar y sacar de ahí ── */

function VistaArchivo({ lista, now, onRevivir }: { lista: ClienteArchivado[]; now: number; onRevivir: (c: ClienteArchivado) => void }) {
  const [q, setQ] = useState("");
  const filtrada = useMemo(() => {
    const t = q.trim().toLowerCase();
    if (!t) return lista;
    return lista.filter((c) => (c.nombre ?? "").toLowerCase().includes(t) || (c.medida ?? "").toLowerCase().includes(t) || coincideTelefono(c.telefono, t));
  }, [q, lista]);

  return (
    <div className="flex flex-col gap-3">
      <input
        id="buscar-archivo"
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder="Buscar por nombre, medida o teléfono"
        aria-label="Buscar en el archivo"
        className="h-9 w-full max-w-[340px] rounded-[6px] border border-line bg-surface px-3 text-[13px]"
      />
      {filtrada.length === 0 ? (
        <EmptyState titulo={q ? "Nada con esa búsqueda" : "El archivo está vacío"} />
      ) : (
        <Tabla cabeza={["Cliente", "Medida", "Monto", "Último texto", ""]} numericas={[2]}>
          {filtrada.map((c) => (
            <tr key={c.ticketId} className="border-b border-line last:border-0 hover:bg-bg/60">
              <Celda>
                <span className="flex items-baseline gap-2">
                  <NombreCliente nombre={c.nombre} telefono={c.telefono} onAbrir={() => navigate(`ticket/${c.ticketId}`)} />
                  {c.sacado && <span className="text-[11px] text-text3">sacado</span>}
                </span>
              </Celda>
              <Celda mono>{medidaDe(c)}</Celda>
              <Celda mono derecha>{valorDe(c, money)}</Celda>
              <Celda tenue>{c.ultimoTexto ? relTime(c.ultimoTexto, now) : "—"}</Celda>
              <Celda><button className="h-7 rounded-[6px] px-2 text-[13px] text-text2 hover:bg-black/[.04] hover:text-text" onClick={() => onRevivir(c)}>Sacar del archivo</button></Celda>
            </tr>
          ))}
        </Tabla>
      )}
    </div>
  );
}

/* ── Piezas ── */

function Tabla({ cabeza, numericas, children }: { cabeza: string[]; numericas: number[]; children: React.ReactNode }) {
  return (
    <div className="overflow-x-auto rounded-[8px] border border-line bg-surface">
      <table className="w-full border-collapse text-[13px]">
        <thead>
          <tr className="border-b border-line">
            {cabeza.map((h, i) => (
              <th key={i} className={`whitespace-nowrap px-4 py-2.5 text-[12px] font-medium text-text2 ${numericas.includes(i) ? "text-right" : "text-left"}`}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}

function Celda({ children, mono = false, tenue = false, derecha = false, clase = "" }: { children: React.ReactNode; mono?: boolean; tenue?: boolean; derecha?: boolean; clase?: string }) {
  return <td className={`whitespace-nowrap px-4 py-2.5 ${mono ? "tnum font-mono" : ""} ${tenue ? "text-text2" : ""} ${derecha ? "text-right" : ""} ${clase}`}>{children}</td>;
}

function Hoja({ titulo, detalle, onCerrar, children }: { titulo: string; detalle?: string; onCerrar: () => void; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-4 p-6">
      <div className="flex items-start justify-between gap-4">
        <h3 className="text-[17px] font-semibold tracking-[-0.01em]">{titulo}</h3>
        <button onClick={onCerrar} className="text-text2 hover:text-text" aria-label="Cancelar"><IconX size={17} /></button>
      </div>
      {detalle && <p className="-mt-2 text-[13px] text-text2">{detalle}</p>}
      {children}
    </div>
  );
}

/** Cuántos clientes hay ya en cada día (citas + pospuestos), para verlo al elegir. */
function ocupadosPorDia(d: { paraCerrar: ClienteParaCerrar[]; empujando: ClienteEmpujando[]; pospuestosLista?: ClientePospuesto[] } | null): Map<string, number> {
  const m = new Map<string, number>();
  const sumar = (iso: string | null) => { if (iso) { const k = claveDia(new Date(iso)); m.set(k, (m.get(k) ?? 0) + 1); } };
  if (!d) return m;
  d.paraCerrar.forEach((c) => sumar(c.visita));
  d.empujando.forEach((c) => sumar(c.visita));
  (d.pospuestosLista ?? []).forEach((c) => sumar(c.hasta));
  return m;
}

/** Atajos de «Posponer»: marcan el día en el calendario, no posponen solos. */
function atajosPosponer(now: number): Array<{ label: string; dia: string }> {
  const a = (dias: number) => { const d = new Date(now); d.setDate(d.getDate() + dias); return claveDia(d); };
  const hoy = new Date(now);
  const lunes = (8 - hoy.getDay()) % 7 || 7;
  const finDeMes = new Date(hoy.getFullYear(), hoy.getMonth() + 1, 0);
  const quincena = hoy.getDate() < 15 ? new Date(hoy.getFullYear(), hoy.getMonth(), 15) : finDeMes;
  const lista = [
    { label: "Mañana", dia: a(1) },
    { label: "En 3 días", dia: a(3) },
    { label: "El lunes", dia: a(lunes) },
    { label: hoy.getDate() < 15 ? "Quincena (15)" : `Fin de mes (${finDeMes.getDate()})`, dia: claveDia(quincena) },
  ];
  const hoyK = claveDia(hoy);
  // Sin repetidos (el lunes puede caer en fin de mes) y nunca hoy.
  return lista.filter((o, i) => o.dia > hoyK && lista.findIndex((x) => x.dia === o.dia) === i);
}

/**
 * «Posponer» con un calendario (Manuel, 24-nov): se toca el día, se ve
 * cuántos clientes ya hay ese día, y un solo botón confirma. Vuelve a las 08:00.
 */
function ElegirDia({ now, actual, ocupados, onListo }: { now: number; actual?: string; ocupados: Map<string, number>; onListo: (hasta: Date) => void }) {
  const hoy = claveDia(new Date(now));
  const [elegido, setElegido] = useState<string | null>(actual ? claveDia(new Date(actual)) : null);
  const base = desdeClave(elegido ?? hoy);
  const [mes, setMes] = useState({ y: base.getFullYear(), m: base.getMonth() });
  const elegir = (k: string) => { setElegido(k); const d = desdeClave(k); setMes({ y: d.getFullYear(), m: d.getMonth() }); };

  const primero = new Date(mes.y, mes.m, 1);
  const vacios = (primero.getDay() + 6) % 7;
  const largo = new Date(mes.y, mes.m + 1, 0).getDate();
  const esteMes = new Date(now);
  const puedeAtras = mes.y > esteMes.getFullYear() || (mes.y === esteMes.getFullYear() && mes.m > esteMes.getMonth());
  const irA = (delta: number) => setMes((x) => { const d = new Date(x.y, x.m + delta, 1); return { y: d.getFullYear(), m: d.getMonth() }; });

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap gap-1.5">
        {atajosPosponer(now).map((o) => (
          <button
            key={o.label}
            type="button"
            onClick={() => elegir(o.dia)}
            aria-pressed={elegido === o.dia}
            className={`h-8 rounded-full border px-3 text-[13px] transition-colors ${elegido === o.dia ? "border-text bg-text text-white" : "border-line hover:border-line-strong"}`}
          >
            {o.label}
          </button>
        ))}
      </div>

      <div className="rounded-[8px] border border-line">
        <div className="flex items-center gap-1 border-b border-line px-2 py-1.5">
          <button type="button" onClick={() => irA(-1)} disabled={!puedeAtras} aria-label="Mes anterior" className="grid h-8 w-8 place-items-center rounded-[6px] text-[15px] hover:bg-black/[.04] disabled:opacity-30">‹</button>
          <span className="flex-1 text-center text-[14px] font-semibold capitalize">{MESES[mes.m]} {mes.y}</span>
          <button type="button" onClick={() => irA(1)} aria-label="Mes siguiente" className="grid h-8 w-8 place-items-center rounded-[6px] text-[15px] hover:bg-black/[.04]">›</button>
        </div>
        <div className="grid grid-cols-7 px-1.5 pt-1.5 text-center">
          {["Lu", "Ma", "Mi", "Ju", "Vi", "Sá", "Do"].map((d) => <span key={d} className="py-1 text-[11px] font-medium text-text2">{d}</span>)}
        </div>
        <div className="grid grid-cols-7 gap-1 px-1.5 pb-2">
          {Array.from({ length: vacios }, (_, i) => <span key={`v${i}`} />)}
          {Array.from({ length: largo }, (_, i) => {
            const k = claveDia(new Date(mes.y, mes.m, i + 1));
            const pasado = k <= hoy;
            const sel = k === elegido;
            const n = ocupados.get(k) ?? 0;
            return (
              <button
                key={k}
                type="button"
                disabled={pasado}
                onClick={() => setElegido(k)}
                aria-pressed={sel}
                aria-label={`${fechaLarga(k)}${n ? `: ya hay ${n}` : ""}`}
                className={`flex h-11 flex-col items-center justify-center rounded-[8px] text-[14px] transition-colors ${sel ? "bg-signal font-bold text-white" : pasado ? "text-text3/60" : "hover:bg-signal-tint"} ${k === hoy && !sel ? "font-bold text-signal" : ""}`}
              >
                <span className="tnum font-mono leading-none">{i + 1}</span>
                <span className={`mt-1 h-1 w-1 rounded-full ${n === 0 ? "bg-transparent" : sel ? "bg-white" : "bg-text3"}`} />
              </button>
            );
          })}
        </div>
      </div>
      <p className="-mt-2 text-[12px] text-text2">El puntito debajo de un día = ya hay clientes ese día.</p>

      <button
        type="button"
        disabled={!elegido}
        onClick={() => { if (elegido) { const d = desdeClave(elegido); d.setHours(8, 0, 0, 0); onListo(d); } }}
        className="btn-signal h-11 rounded-[8px] px-4 text-[14px] font-semibold first-letter:uppercase disabled:opacity-40"
      >
        {elegido ? `Posponer hasta el ${fechaLarga(elegido)}` : "Toca un día"}
      </button>
    </div>
  );
}

/* ── Por completar: lo que falta para que «ganado» sea venta (Manuel, 21-nov) ──
   Dos grupos: los que dijeron «ya compré» (el bot ya no los cierra solo: el
   asesor decide acá o en otro lado) y los ganados sin factura (viejos, o un
   /venta que se quedó en el paso 1). Las mismas acciones están en la ficha. */

function VistaPorCompletar({ pendientes, now, onListo, onCompraAca, onCompraAfuera }: {
  pendientes: VentasPendientes | null;
  now: number;
  onListo: () => void;
  onCompraAca: (p: VentasPendientes["porConfirmar"][number]) => void;
  onCompraAfuera: (p: VentasPendientes["porConfirmar"][number]) => void;
}) {
  const [verViejos, setVerViejos] = useState(false);
  if (!pendientes) return <SkeletonRows n={4} />;
  const { porConfirmar, sinFactura } = pendientes;
  const titulo = (texto: string, n: number, detalle: string) => (
    <div className="mb-2 flex items-baseline justify-between gap-3 border-b border-line pb-2">
      <span className="text-[14px] font-semibold">{texto} <span className="tnum font-mono text-[12px] text-text2">{n}</span></span>
      <span className="text-right text-[12px] text-text2">{detalle}</span>
    </div>
  );
  const nombre = (id: number, n: string | null, tel: string) => (
    <NombreCliente nombre={n} telefono={tel} onAbrir={() => navigate(`ticket/${id}`)} className="font-medium" />
  );
  return (
    <div className="flex max-w-[860px] flex-col gap-8 pt-2">
      <section>
        {titulo("Dicen que ya compraron", porConfirmar.length, "El bot no los cierra: ¿compró acá o en otro lado?")}
        {porConfirmar.length === 0 && <p className="py-3 text-[13px] text-text2">Nadie por confirmar.</p>}
        {porConfirmar.map((p) => (
          <div key={p.conversationId} className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-line py-3 text-[13px]">
            <div className="flex min-w-[220px] flex-1 flex-col">
              {nombre(p.conversationId, p.nombre, p.telefono)}
              <span className="text-[12px] text-text2">
                {p.texto ? `«${p.texto}»` : "Dijo que ya compró"} · {relTime(p.dijoEn, now)}{p.cotizado != null ? ` · cotizado ${money(p.cotizado)}` : ""}
              </span>
            </div>
            <div className="flex gap-2">
              <button className="btn-signal h-9 rounded-[6px] px-3.5 text-[13px]" onClick={() => onCompraAca(p)}>Compró acá</button>
              <button className="btn-quiet h-9 rounded-[6px] px-3.5 text-[13px]" onClick={() => onCompraAfuera(p)}>Compró en otro lado</button>
            </div>
          </div>
        ))}
      </section>

      <section>
        {titulo("Ganados sin factura", sinFactura.length, "De antes de que el cierre pidiera la factura. Se completan igual")}
        {!verViejos ? (
          <button className="btn-quiet h-9 rounded-[6px] px-3.5 text-[13px]" onClick={() => setVerViejos(true)} disabled={sinFactura.length === 0}>
            {sinFactura.length === 0 ? "No hay ganados sin factura" : `Ver los ${sinFactura.length} más recientes`}
          </button>
        ) : (
          sinFactura.map((p) => (
            <div key={`${p.conversationId}-${p.cycle}`} className="flex flex-col gap-2 border-b border-line py-3 text-[13px]">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                {nombre(p.conversationId, p.nombre, p.telefono)}
                <span className="text-[12px] text-text2">Ganado {relTime(p.cerradoEn, now)}{p.cotizado != null ? ` · cotizado ${money(p.cotizado)}` : ""}</span>
              </div>
              <AgregarFactura ticketId={p.conversationId} cycle={p.cycle} onListo={onListo} compacto />
            </div>
          ))
        )}
      </section>
    </div>
  );
}
