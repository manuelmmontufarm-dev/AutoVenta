import { useEffect, useMemo, useState, type ReactNode } from "react";
import { BillingSection } from "../components/billing";
import { BarChart, LineChart } from "../components/charts";
import {
  Bloque, BloquesPlegados, Cargando, Cifra, Cifras, CuandoEscribenBloque, CuandoSeFacturaBloque, CuantoTardanBloque, DelChatALaFacturaBloque,
  ParteDeLaTiendaBloque, VentasComprobadasBloque, VentasPorAsesorBloque, estadoComprobables,
  SIN_SISTEMA_CONTABLE,
  esRegistro,
} from "../components/comprobables";
import { SelectorDeMes, etiquetaDeMes } from "../components/mes";
import { IconChevronR } from "../components/icons";
import { Campo, PageHeader } from "../components/ui";
import { TODOS } from "../data/types";
import { descargarComisiones, useVentasPorAsesor } from "../data/ventasPorAsesor";
import { money, relTime } from "../lib/format";
import { navigate } from "../router";
import { mesEnCurso, useHub, useNow } from "../store";

const mono = "tnum font-mono";
const pct = (n: number) => `${Math.round(n)} %`;
/** Dólares enteros para los KPIs: en una celda de celular «$11.774,00» no entra. */
const usd = (v: number) => `$${Math.round(v).toLocaleString("es-EC")}`;

export function Dashboard() {
  const { feed, metrics } = useHub();
  const mesElegido = useHub((s) => s.mes);
  const now = useNow();

  // Mientras no llegan los números del mes elegido, la pantalla no inventa
  // ninguno: un guion dice «todavía no sé»; un número equivocado dice una
  // mentira con la misma tipografía que la verdad.
  const cargando = metrics === null;

  const periodo = useMemo(() => {
    const clave = metrics?.periodo?.clave ?? mesElegido;
    const todos = metrics?.periodo?.todos ?? clave === TODOS;
    return {
      todos,
      esElMesEnCurso: clave === mesEnCurso(),
      mes: etiquetaDeMes(clave),
      proximo: todos ? "" : etiquetaDeMes(claveDelMesSiguiente(clave)),
    };
  }, [metrics, mesElegido]);

  const s = metrics?.summary;
  const enElPeriodo = periodo.todos ? "en todo el histórico" : `en ${periodo.mes}`;

  // Sólo números comprobables (Manuel, 23-oct): las ventas salen de facturas
  // de Contífico, no del «ganado» marcado a mano en el tablero. Por eso ya no
  // están acá el embudo por etapas, «Hasta dónde llega el bot», el impacto de
  // descuentos ni lo «vendido» del Kanban.
  const c = metrics?.comprobables;
  const vc = metrics?.ventasConfirmadas;
  const estado = estadoComprobables(c, vc, cargando);
  const listo = estado === "listo" && c ? c : null;
  /** Sin sistema contable: las ventas son las registradas con factura (Competimotor, 21-nov). */
  const registro = esRegistro(c);

  // Ventas por asesor (checklist v3): su propia consulta, del mismo mes que
  // Métricas. Se vuelve a pedir con cada tanda de números nuevos.
  const mesDelReparto = metrics?.periodo?.clave ?? mesElegido;
  const repartoGuardado = useVentasPorAsesor();
  const cargarReparto = repartoGuardado.cargar;
  useEffect(() => { void cargarReparto(mesDelReparto); }, [cargarReparto, mesDelReparto, metrics]);
  const reparto = repartoGuardado.mes === mesDelReparto ? repartoGuardado.datos : null;

  // Un punto por día. El rótulo es la fecha corta: «12/9».
  const porDia = useMemo(
    () => (metrics?.daily ?? []).map((d) => {
      const fecha = new Date(`${d.day}T12:00:00`);
      return { x: `${fecha.getDate()}/${fecha.getMonth() + 1}`, y: d.value };
    }),
    [metrics],
  );

  const fu = metrics?.followUps;
  const inv = metrics?.inventory;
  const piezas = metrics?.visualPieces ?? [];
  const piezasFallidas = piezas.reduce((t, p) => t + p.failed, 0);

  const guion = (v: ReactNode) => (cargando ? <span className="text-text2">—</span> : v);
  /** Lo que sale de Contífico: guion también mientras no hay facturas leídas. */
  const comprobado = (v: (c: NonNullable<typeof listo>) => ReactNode) => (listo ? v(listo) : <span className="text-text2">—</span>);

  // Dos secciones en la misma pantalla (Manuel, 23-oct): arriba lo que se
  // mueve todos los días (cuánta gente escribe y cómo se la atiende); abajo
  // solo lo que Contífico comprueba con una factura.
  const fmtPct = (v: number) => `${v.toLocaleString("es-EC", { maximumFractionDigits: 1 })} %`;
  const saltos = <SaltoDeSeccion />;

  return (
    <div className="flex h-full flex-col">
      <div className="hidden md:block">
        <PageHeader titulo="Métricas" sub="El negocio de un vistazo">{saltos}<SelectorDeMes /></PageHeader>
      </div>
      <div className="flex flex-col gap-2 px-4 pt-3 md:hidden"><SelectorDeMes className="max-w-full" /></div>

      <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-6 md:px-8 md:pb-8">
        <BloquesPlegados.Provider value={true}>
        <div className="flex flex-col gap-3 pt-3 md:gap-4 md:pt-0">
          {(() => {
            const explicacion = periodo.todos
              ? "Todo lo que hay en la base, sin recortar por mes."
              : periodo.esElMesEnCurso
                ? `Estos números son solo de ${periodo.mes}: el 1 de ${periodo.proximo} vuelven a cero. Los meses anteriores se eligen arriba.`
                : `Estos números son solo de ${periodo.mes}.`;
            return (
              <>
                <p className="hidden text-[12px] text-text2 md:block">{explicacion}</p>
                {/* Teléfono: la explicación existe, pero plegada (Manuel, 22-nov). */}
                <details className="group text-[12px] text-text2 md:hidden">
                  <summary className="inline-flex cursor-pointer list-none items-center gap-1 select-none [&::-webkit-details-marker]:hidden">
                    Cómo se leen estos números
                    <IconChevronR size={12} className="transition-transform group-open:rotate-90" />
                  </summary>
                  <p className="mt-1.5">{explicacion} Toque cualquier número para ver qué cuenta, y cada título de abajo para ver su detalle.</p>
                </details>
              </>
            );
          })()}

          {/* ── Ventas ── */}
          <Seccion id="ventas" titulo="Ventas" sub={registro ? "ventas registradas con factura" : "solo ventas que tienen factura en Contífico"} />
          <FilaKpis>
            <Kpi
              nombre="Ventas comprobadas"
              valor={guion(comprobado((k) => <>{k.ventas.n}<span className="ml-2 text-[15px] tracking-normal whitespace-nowrap text-text2 md:text-[17px]">{usd(k.ventas.conIva)}</span></>))}
              nota={registro
                ? `clientes del chat con factura registrada · con IVA${(s?.ganadosSinRegistrar ?? 0) > 0 ? ` · y ${s!.ganadosSinRegistrar} sin factura, que no ${s!.ganadosSinRegistrar === 1 ? "cuenta" : "cuentan"}` : ""}`
                : "clientes del chat que ya tienen factura · con IVA"}
            />
            <Kpi nombre="Sin IVA" valor={guion(comprobado((k) => usd(k.ventas.sinIva)))} nota={registro ? "el monto de esas mismas ventas, sin IVA" : "subtotal de esas mismas facturas"} />
            <Kpi
              nombre="De lo que vende la tienda, vino del bot"
              valor={guion(comprobado((k) => (k.participacion.periodo.llantasTienda > 0 ? fmtPct(k.participacion.periodo.pct) : "—")))}
              nota={registro ? SIN_SISTEMA_CONTABLE : listo ? `${listo.participacion.periodo.delBot} de ${listo.participacion.periodo.llantasTienda} facturas con llantas` : "de las facturas con llantas"}
            />
            <Kpi
              nombre="Ventas esperadas en 14 días"
              valor={guion(comprobado((k) => <>~{Math.round(k.rezago.porLlegar.esperado)}<span className="ml-2 text-[15px] tracking-normal whitespace-nowrap text-text2 md:text-[17px]">entre {k.rezago.porLlegar.bajo} y {k.rezago.porLlegar.alto}</span></>))}
              nota={listo ? `de los ${listo.rezago.porLlegar.chatsVivos.toLocaleString("es-EC")} chats abiertos que aún no compran` : "de los chats abiertos que aún no compran"}
            />
          </FilaKpis>

          <div className="grid gap-4 lg:grid-cols-2">
            <VentasComprobadasBloque c={c} vc={vc} estado={estado} enElPeriodo={enElPeriodo} now={now} sinFactura={s?.ganadosSinRegistrar ?? 0} reparto={reparto} />
            <ParteDeLaTiendaBloque c={c} estado={estado} enElPeriodo={enElPeriodo} />
            {/* A lo ancho: el detalle para comisiones es una tabla de seis columnas. */}
            <div className="lg:col-span-2">
              <VentasPorAsesorBloque
                reparto={reparto}
                error={repartoGuardado.error}
                cargando={cargando}
                enElPeriodo={enElPeriodo}
                onDescargar={() => descargarComisiones(mesDelReparto)}
              />
            </div>
            <DelChatALaFacturaBloque c={c} estado={estado} periodoTexto={enElPeriodo} />
            <CuantoTardanBloque c={c} estado={estado} />
            <div className="lg:col-span-2"><CuandoSeFacturaBloque c={c} estado={estado} /></div>
          </div>

          {/* ── General ── */}
          <Seccion id="general" titulo="General" sub="cuánta gente escribe y cómo la atiende el bot" />
          <FilaKpis>
            <Kpi nombre="Conversaciones" valor={guion(s?.conversaciones ?? 0)} nota={`chats con algún mensaje ${enElPeriodo}`} />
            <Kpi nombre="Cotizaciones" valor={guion(s?.cotizaciones ?? 0)} nota={`enviadas ${enElPeriodo}`} />
            <Kpi
              nombre="Con día de visita"
              valor={guion(comprobado((k) => k.embudo.conDiaDeVisita))}
              nota={listo ? `de ${listo.embudo.chats.toLocaleString("es-EC")} chats que empezaron ${enElPeriodo}` : "chats que acordaron un día"}
            />
            <Kpi
              nombre="Respuesta del bot"
              valor={guion(s?.primeraRespuestaSegundos ? `${Math.round(s.primeraRespuestaSegundos)} s` : "—")}
              nota="lo que suele tardar en contestar el primer mensaje"
            />
          </FilaKpis>

          {/* La serie por día pide ancho; lo cotizado son dos cifras y se dicen
              como cifras (un gráfico de dos barras no informa más que ellas). */}
          <div className="grid gap-4 lg:grid-cols-3">
            <Bloque className="lg:col-span-2" titulo="Conversaciones por día" nota={periodo.todos ? "todo el histórico" : periodo.esElMesEnCurso ? `del 1 de ${periodo.mes} a hoy` : periodo.mes}>
              {cargando ? <Cargando /> : (
                <>
                  {/* Dos proporciones: en dos tercios de pantalla el lienzo ancho;
                      en celular el de siempre, o los rótulos quedan ilegibles. */}
                  <div className="hidden lg:block"><LineChart ancho={860} alto={220} data={porDia} unidad="conversaciones" etiqueta="Conversaciones por día" /></div>
                  <div className="lg:hidden"><LineChart data={porDia} unidad="conversaciones" etiqueta="Conversaciones por día" /></div>
                </>
              )}
            </Bloque>
            {/* Lo cotizado sí es un hecho (cada cotización queda guardada); lo
                «vendido» del Kanban se marcaba a mano y ahora vive en Ventas. */}
            <Bloque titulo="Dinero cotizado" nota={periodo.esElMesEnCurso ? "este mes" : enElPeriodo}>
              <Cifra valor={guion(money(s?.cotizado ?? 0))}>suma de las cotizaciones enviadas</Cifra>
              {periodo.esElMesEnCurso && (
                <Cifras>
                  <Campo etiqueta="En juego"><span className={mono}>{guion(money(s?.enJuego ?? 0))}</span> <span className="text-text2">en cotizaciones que siguen abiertas</span></Campo>
                </Cifras>
              )}
            </Bloque>
          </div>

          <CuandoEscribenBloque c={c} estado={estado} />

          <div className="grid gap-4 lg:grid-cols-3">
            <Bloque titulo="Plantillas de seguimiento" nota={enElPeriodo}>
              {cargando ? <Cargando /> : !fu ? <p className="text-[13px] text-text2">Sin datos todavía</p> : (
                <Cifra valor={`${fu.responded} de ${fu.sent}`}>respondidos · {pct(fu.sent ? (fu.responded / fu.sent) * 100 : 0)} de los enviados</Cifra>
              )}
              <Cifras>
                <Campo etiqueta="Programados"><span className={mono}>{guion(fu?.scheduled ?? 0)}</span></Campo>
                <Campo etiqueta="Entregadas · leídas"><span className={mono}>{guion(`${fu?.template_delivered ?? 0} · ${fu?.template_read ?? 0}`)}</span></Campo>
                <Campo etiqueta="Cancelados: el cliente respondió antes"><span className={mono}>{guion(fu?.cancelled_by_reply ?? 0)}</span></Campo>
                <Campo etiqueta="No salieron: se cerró la ventana de 24 h"><span className={mono}>{guion(fu?.missed_windows ?? 0)}</span></Campo>
                <Campo etiqueta="Pidieron que no les escriban"><span className={mono}>{guion(fu?.opt_outs ?? 0)}</span></Campo>
                <Campo etiqueta="Clientes molestos"><span className={mono}>{guion(fu?.negative ?? 0)}</span></Campo>
                <Campo etiqueta="Tardan en responder"><span className={mono}>{guion(fu?.avg_response_seconds == null ? "—" : `${Math.round(fu.avg_response_seconds / 60)} min`)}</span></Campo>
              </Cifras>
            </Bloque>
            <Bloque titulo="Estados de entrega" nota="lo que WhatsApp confirmó">
              {cargando ? <Cargando /> : (
                <BarChart
                  ancho={420} alto={200} unidad="mensajes" etiqueta="Mensajes por estado de entrega"
                  data={(metrics?.deliveries ?? []).map((d) => ({ x: deliveryLabel(d.status), y: d.value }))}
                />
              )}
              {piezas.length > 0 && (
                <Cifras>
                  {piezas.map((p) => (
                    <Campo key={p.piece} etiqueta={p.label}>
                      <span className={mono}>{p.sent} enviadas</span>
                      {p.failed > 0 && <span className="text-signal"> · {p.failed} fallidas</span>}
                      {p.renderErrors > 0 && <span className="text-text2"> · {p.renderErrors} con error de render</span>}
                    </Campo>
                  ))}
                  {piezasFallidas > 0 && <p className="col-span-2 text-[12px] text-text2">Una pieza fallida deja al cliente con el mensaje en texto.</p>}
                </Cifras>
              )}
            </Bloque>

            <Bloque titulo="Inventario real" nota={inv?.lastSync ? `${inv.source ?? "catálogo"} · ${relTime(inv.lastSync, now)}` : "sin sincronizar"}>
              {cargando ? <Cargando /> : !inv ? <p className="text-[13px] text-text2">Sin datos todavía</p> : (
                <Cifra valor={`${inv.available} de ${inv.total}`}>modelos disponibles</Cifra>
              )}
              <Cifras>
                <Campo etiqueta="Por confirmar"><span className={mono}>{guion(inv?.check ?? 0)}</span></Campo>
                <Campo etiqueta="Agotados"><span className={mono}>{guion(inv?.out ?? 0)}</span></Campo>
                <Campo etiqueta="Marcas"><span className={mono}>{guion(inv?.brands ?? 0)}</span></Campo>
                <Campo etiqueta="Con imagen"><span className={mono}>{guion(`${inv?.withImage ?? 0} de ${inv?.total ?? 0} · ${pct(inv?.imageCoverage ?? 0)}`)}</span></Campo>
              </Cifras>
            </Bloque>

          </div>

          {fu && fu.byStageAndType.length > 0 && (
            <Bloque titulo="Seguimientos por etapa y tipo" nota="detalle">
              {/* Plegado: ocupa media pantalla y casi nunca se mira (Manuel, 23-oct). */}
              <details className="group">
                <summary className="inline-flex cursor-pointer list-none items-center rounded-[6px] border border-line-strong px-3 py-1.5 text-[13px] font-medium select-none hover:bg-bg [&::-webkit-details-marker]:hidden">
                  <span className="group-open:hidden">Ver el desglose · {fu.byStageAndType.length} filas</span>
                  <span className="hidden group-open:inline">Ocultar el desglose</span>
                </summary>
              <div className="mt-3 overflow-x-auto">
                <table className="w-full text-left text-[13px]">
                  <thead className="text-[12px] font-medium text-text2">
                    <tr><th className="py-2">Etapa</th><th>Tipo</th><th className="text-right">Total</th><th className="text-right">Enviados</th></tr>
                  </thead>
                  <tbody>
                    {fu.byStageAndType.map((row) => (
                      <tr key={`${row.stage}-${row.type}`} className="border-t border-line">
                        <td className="py-2">{row.stage}</td><td className="text-text2">{row.type}</td>
                        <td className={`${mono} text-right`}>{row.total}</td><td className={`${mono} text-right`}>{row.sent}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              </details>
            </Bloque>
          )}

          {/* Cuenta (ocupa dos columnas por su cuenta) · actividad */}
          <div className="grid gap-4 lg:grid-cols-3">
            <PlegadoEnMovil titulo="Cuenta y facturación"><BillingSection /></PlegadoEnMovil>
            <Bloque titulo="Actividad en vivo" nota="lo último que pasó">
              <ul className="flex flex-col">
                {feed.slice(0, 9).map((item) => (
                  <li key={item.id}>
                    <button
                      onClick={() => item.ticketId && navigate(`ticket/${item.ticketId}`)}
                      className="flex w-full items-baseline gap-3 border-b border-line py-2.5 text-left text-[13px] last:border-0 hover:bg-bg"
                    >
                      <span className="min-w-0 flex-1 truncate">{item.texto}</span>
                      <span className="tnum shrink-0 font-mono text-[11px] text-text2">{relTime(item.hora, now)}</span>
                    </button>
                  </li>
                ))}
                {feed.length === 0 && <li className="py-3 text-[13px] text-text2">Todavía no pasó nada hoy.</li>}
              </ul>
            </Bloque>
          </div>
        </div>
        </BloquesPlegados.Provider>
      </div>
    </div>
  );
}

/**
 * Para lo que no es un `Bloque` (la cuenta): en el teléfono queda detrás de su
 * título; en escritorio el envoltorio desaparece (`contents`) y la grilla sigue igual.
 */
function PlegadoEnMovil({ titulo, children }: { titulo: string; children: ReactNode }) {
  const [abierto, setAbierto] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={() => setAbierto((v) => !v)}
        aria-expanded={abierto}
        className="flex min-h-[52px] items-center justify-between gap-3 rounded-[10px] border border-line bg-surface px-5 text-left md:hidden"
      >
        <span className="text-[14px] font-semibold">{titulo}</span>
        <IconChevronR size={16} className={`shrink-0 text-text2 transition-transform ${abierto ? "rotate-90" : ""}`} />
      </button>
      <div className={abierto ? "contents" : "hidden md:contents"}>{children}</div>
    </>
  );
}

/** Título de una sección de Métricas: más fuerte que el de un bloque, con una raya de tinta debajo. */
export function Seccion({ id, titulo, sub }: { id: string; titulo: string; sub: string }) {
  return (
    <div id={id} className="mt-3 flex scroll-mt-3 flex-wrap items-baseline gap-x-3 gap-y-0.5 border-b-2 border-text pb-1.5">
      <h2 className="text-[18px] font-semibold tracking-[-0.01em]">{titulo}</h2>
      <span className="hidden text-[13px] text-text2 md:inline">{sub}</span>
    </div>
  );
}

/**
 * Los dos saltos de sección. No son enlaces de ancla de verdad: el panel usa
 * el hash para la ruta (#/dashboard) y un «#ventas» lo sacaría de Métricas;
 * se desplaza el contenedor con scroll hasta la sección.
 */
function SaltoDeSeccion() {
  const ir = (id: string) => (e: React.MouseEvent) => {
    e.preventDefault();
    document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });
  };
  return (
    <nav className="flex gap-3.5 text-[13px]" aria-label="Secciones de Métricas">
      {[["ventas", "Ventas"], ["general", "General"]].map(([id, nombre]) => (
        <a key={id} href={`#/dashboard`} onClick={ir(id)} className="border-b border-line-strong text-text2 hover:text-signal">{nombre}</a>
      ))}
    </nav>
  );
}

export function FilaKpis({ children }: { children: ReactNode }) {
  return <div className="grid grid-cols-2 overflow-hidden rounded-[10px] border border-line bg-surface lg:grid-cols-4">{children}</div>;
}

/**
 * Un número grande con su nombre. En el teléfono la nota (qué cuenta ese
 * número) queda plegada y aparece al tocar la celda; en escritorio va siempre.
 */
export function Kpi({ nombre, valor, nota }: { nombre: string; valor: ReactNode; nota: string }) {
  const [abierta, setAbierta] = useState(false);
  return (
    <div
      className="flex min-w-0 cursor-pointer flex-col gap-1.5 border-line px-4 pt-3.5 pb-4 md:cursor-default md:px-5 md:pt-[18px] md:pb-5 [&:nth-child(-n+2)]:border-b [&:nth-child(odd)]:border-r lg:border-r lg:[&:nth-child(-n+2)]:border-b-0 lg:last:border-r-0"
      onClick={() => setAbierta((v) => !v)}
      data-testid="kpi"
    >
      <span className="flex items-start justify-between gap-1.5 text-[13px] font-semibold">
        {nombre}
        <IconChevronR size={13} className={`mt-0.5 shrink-0 text-text3 transition-transform md:hidden ${abierta ? "rotate-90" : ""}`} />
      </span>
      <span className="tnum font-mono text-[28px] leading-[1.1] font-medium tracking-[-0.02em] md:text-[32px]">{valor}</span>
      <span className={`text-[12px] text-text2 ${abierta ? "" : "hidden md:inline"}`}>{nota}</span>
    </div>
  );
}

/** "2026-09" → "2026-10". Para decir cuándo vuelve a empezar el conteo. */
function claveDelMesSiguiente(clave: string): string {
  const [año, mes] = clave.split("-").map(Number);
  if (!año || !mes) return clave;
  return mes === 12 ? `${año + 1}-01` : `${año}-${String(mes + 1).padStart(2, "0")}`;
}

function deliveryLabel(status: string): string {
  const labels: Record<string, string> = {
    queued: "En cola",
    sent: "Enviados",
    delivered: "Entregados",
    read: "Leídos",
    failed: "Fallidos",
    unknown: "Sin confirmar",
  };
  return labels[status.toLowerCase()] ?? status;
}
