import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { IconRefresh } from "../components/icons";
import { EmptyState, MedidaChip, Panel } from "../components/ui";
import { NombreCliente } from "../components/cliente";
import { elegirMarca, pedirA, useMarcas } from "../data/marca";
import type { PromocionGuardada } from "../data/promociones";
import { authHeaders } from "../data/realSource";
import { ETAPAS, ETAPA_META, TODOS, type ClienteParaCerrar, type HubMetrics, type ParaCerrar, type Temperatura, type Ticket } from "../data/types";
import { horaLista, money } from "../lib/format";
import { navigate } from "../router";
import { usePermisos } from "../store";

/*
 * LAS DOS MARCAS, TODO JUNTO (3-dic-2026; combinado del todo el 4-dic-2026).
 *
 * Resumen (números y embudo), Inbox, Pipeline, Para cerrar y Promociones de las
 * dos marcas en una sola lista cada uno. Cada chat, tarjeta y promoción lleva
 * el LOGO de su marca: nunca hay que adivinar de cuál es.
 *
 * Es para MIRAR y decidir a cuál entrar: tocar algo cambia el panel a esa marca
 * y lo abre ahí, donde se trabaja (contestar, cotizar, mover, prender) como
 * siempre. Cada marca es su servicio y su base, y los números de chat se
 * repiten entre las dos: por eso no se edita desde acá.
 *
 * Cada marca se pide por separado: si una no contesta, la otra se ve igual.
 */

type Lado = "propia" | "hermana";
type Filtro = "todas" | Lado;

interface DeUnaMarca {
  resumen: HubMetrics["summary"] | null;
  embudo: HubMetrics["funnel"] | null;
  /** Las métricas enteras del período elegido (sección Métricas). */
  metricas: HubMetrics | null;
  tickets: Ticket[];
  botActivo: boolean | null;
  paraCerrar: ParaCerrar | null;
  promociones: PromocionGuardada[] | null;
}

type Estado = { estado: "cargando" } | { estado: "listo"; datos: DeUnaMarca } | { estado: "fallo"; mensaje: string };

async function json<T>(lado: Lado, url: string): Promise<T> {
  const r = await pedirA(lado, url, { headers: authHeaders() });
  const cuerpo = (await r.json().catch(() => ({}))) as T & { error?: string };
  if (!r.ok) throw new Error(cuerpo.error || `El servidor respondió ${r.status}`);
  return cuerpo;
}

async function traer(lado: Lado, conMetricas: boolean, mes: string): Promise<DeUnaMarca> {
  // Los chats son lo que no puede faltar; lo demás acompaña y, si falla, esa parte dice que no llegó.
  const [tickets, metricas, bot, cerrar, promos] = await Promise.all([
    json<{ tickets: Ticket[] }>(lado, "/api/hub/tickets"),
    conMetricas ? json<{ metrics: HubMetrics }>(lado, `/api/hub/metrics${mes ? `?mes=${encodeURIComponent(mes)}` : ""}`).catch(() => null) : null,
    json<{ power: { activo: boolean } }>(lado, "/api/bot-power").catch(() => null),
    json<{ paraCerrar: ParaCerrar }>(lado, "/api/hub/para-cerrar").catch(() => null),
    json<{ promociones: PromocionGuardada[] }>(lado, "/api/promociones").catch(() => null),
  ]);
  return {
    tickets: tickets.tickets ?? [],
    resumen: metricas?.metrics.summary ?? null,
    embudo: metricas?.metrics.funnel ?? null,
    metricas: metricas?.metrics ?? null,
    botActivo: bot?.power.activo ?? null,
    paraCerrar: cerrar?.paraCerrar ?? null,
    promociones: promos?.promociones ?? null,
  };
}

const abiertosDe = (d: DeUnaMarca) => d.tickets.filter((t) => t.estado === "abierto");
const esperanDe = (d: DeUnaMarca) => abiertosDe(d).filter((t) => t.sinLeer > 0).length;

// ── De qué marca es cada cosa ───────────────────────────────────────────────

/** El logo según el nombre de la marca. Una marca sin logo conocido sale con su nombre. */
function logoDe(nombre: string): string | null {
  if (/competi/i.test(nombre)) return "./marcas/competimotor.png";
  if (/mundi/i.test(nombre)) return "./marcas/mundillantas.png";
  return null;
}

/** La etiqueta de la marca: su logo sobre blanco y, para quien no lo distinga, el nombre al pasar el cursor. */
function Sello({ nombre, grande = false }: { nombre: string; grande?: boolean }) {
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

/** El borde de color que acompaña al logo: una marca en rojo, la otra en gris oscuro. */
const BORDE: Record<Lado, string> = { propia: "border-l-signal", hermana: "border-l-text" };

function Filtros({ filtro, setFiltro, nombres, cuenta }: {
  filtro: Filtro; setFiltro: (f: Filtro) => void; nombres: Record<Lado, string>; cuenta: Record<Filtro, number>;
}) {
  const opciones: { valor: Filtro; label: string }[] = [
    { valor: "todas", label: "Las dos" }, { valor: "propia", label: nombres.propia }, { valor: "hermana", label: nombres.hermana },
  ];
  return (
    <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="De qué marca">
      {opciones.map((o) => (
        <button
          key={o.valor} type="button" aria-pressed={filtro === o.valor} data-testid={`filtro-${o.valor}`}
          onClick={() => setFiltro(o.valor)}
          className={`flex h-9 items-center gap-1.5 rounded-full border px-3 text-[13px] transition-colors ${filtro === o.valor ? "border-signal bg-signal-tint font-semibold text-signal" : "border-line text-text2 hover:border-line-strong"}`}
        >
          {o.label}
          <span className="tnum font-mono text-[12px]">{cuenta[o.valor]}</span>
        </button>
      ))}
    </div>
  );
}

// ── Resumen ─────────────────────────────────────────────────────────────────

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
        <Sello nombre={nombre} grande />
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

/** El embudo del mes: cada etapa con lo de una marca, lo de la otra y la suma. */
function Embudo({ nombres, datos }: { nombres: Record<Lado, string>; datos: Record<Lado, DeUnaMarca | null> }) {
  const de = (lado: Lado, etapa: string) => datos[lado]?.embudo?.find((f) => f.stage === etapa)?.value ?? null;
  const filas = [...ETAPAS, "ganado" as const].map((etapa) => {
    const a = de("propia", etapa), b = de("hermana", etapa);
    return { etapa, a, b, total: (a ?? 0) + (b ?? 0) };
  });
  const mayor = Math.max(1, ...filas.map((f) => f.total));
  if (!datos.propia?.embudo && !datos.hermana?.embudo) return null;
  return (
    <Panel className="mt-4 p-4" >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <span className="text-[13px] font-semibold">Embudo del mes, las dos juntas</span>
        <span className="flex items-center gap-3 text-[12px] text-text2">
          <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-[2px] bg-signal" />{nombres.propia}</span>
          <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-[2px] bg-text" />{nombres.hermana}</span>
        </span>
      </div>
      <div className="mt-3 flex flex-col gap-2" data-testid="embudo-las-dos">
        {filas.map((f) => (
          <div key={f.etapa} className="grid grid-cols-[minmax(92px,150px)_1fr_auto] items-center gap-3 text-[13px]">
            <span className="truncate text-text2">{ETAPA_META[f.etapa].nombre}</span>
            <span className="flex h-5 overflow-hidden rounded-[4px] bg-bg" title={`${nombres.propia}: ${f.a ?? "—"} · ${nombres.hermana}: ${f.b ?? "—"}`}>
              <span className="h-full bg-signal" style={{ width: `${((f.a ?? 0) / mayor) * 100}%` }} />
              <span className="h-full bg-text" style={{ width: `${((f.b ?? 0) / mayor) * 100}%` }} />
            </span>
            <span className="tnum w-[112px] text-right font-mono">
              <b>{f.total}</b> <span className="text-[12px] text-text2">({f.a ?? "—"} + {f.b ?? "—"})</span>
            </span>
          </div>
        ))}
      </div>
    </Panel>
  );
}

// ── Métricas ────────────────────────────────────────────────────────────────

const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];

/** Este mes y los cinco anteriores, más «todo»: lo que se puede elegir arriba. */
function periodos(): { clave: string; label: string }[] {
  const hoy = new Date();
  const lista = Array.from({ length: 6 }, (_, i) => {
    const d = new Date(hoy.getFullYear(), hoy.getMonth() - i, 1);
    const clave = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
    return { clave: i === 0 ? "" : clave, label: i === 0 ? `Este mes (${MESES[d.getMonth()]})` : `${MESES[d.getMonth()]} ${d.getFullYear()}` };
  });
  return [...lista, { clave: TODOS, label: "Todo el histórico" }];
}

type Formato = "numero" | "plata" | "porciento" | "segundos";

interface Renglon {
  etiqueta: string;
  nota?: string;
  formato: Formato;
  plata?: boolean;
  de: (m: HubMetrics) => number | null | undefined;
  /** Cómo se juntan las dos: se suman, o se recalcula con los totales (un porcentaje no se suma). */
  junto?: (a: HubMetrics, b: HubMetrics) => number | null;
}

const pct = (parte: number, todo: number) => (todo > 0 ? (parte / todo) * 100 : null);

const RENGLONES: { titulo: string; filas: Renglon[] }[] = [
  {
    titulo: "Ventas",
    filas: [
      { etiqueta: "Conversaciones", formato: "numero", de: (m) => m.summary.conversaciones },
      { etiqueta: "Cotizaciones enviadas", formato: "numero", de: (m) => m.summary.cotizaciones },
      { etiqueta: "Cotizado", formato: "plata", plata: true, de: (m) => m.summary.cotizado },
      { etiqueta: "Ventas", formato: "numero", de: (m) => m.summary.ganados },
      { etiqueta: "Vendido", formato: "plata", plata: true, de: (m) => m.summary.vendido },
      { etiqueta: "Facturado", nota: "suma de las facturas registradas", formato: "plata", plata: true, de: (m) => m.summary.facturado },
      {
        etiqueta: "De cotización a venta", nota: "ventas ÷ cotizaciones", formato: "porciento",
        de: (m) => pct(m.summary.ganados, m.summary.cotizaciones),
        junto: (a, b) => pct(a.summary.ganados + b.summary.ganados, a.summary.cotizaciones + b.summary.cotizaciones),
      },
      {
        etiqueta: "Venta promedio", formato: "plata", plata: true,
        de: (m) => (m.summary.ganados > 0 ? m.summary.vendido / m.summary.ganados : null),
        junto: (a, b) => (a.summary.ganados + b.summary.ganados > 0 ? (a.summary.vendido + b.summary.vendido) / (a.summary.ganados + b.summary.ganados) : null),
      },
    ],
  },
  {
    titulo: "Hoy",
    filas: [
      { etiqueta: "Chats abiertos", formato: "numero", de: (m) => m.summary.abiertos },
      { etiqueta: "En juego", nota: "cotizaciones que siguen abiertas", formato: "plata", plata: true, de: (m) => m.summary.enJuego },
      { etiqueta: "Dijeron «ya compré», por confirmar", formato: "numero", de: (m) => m.summary.porConfirmar },
      { etiqueta: "Coordinaron la visita", nota: "llegaron a la última etapa", formato: "numero", de: (m) => m.reachedFinal?.total },
    ],
  },
  {
    titulo: "Atención y seguimientos",
    filas: [
      {
        etiqueta: "Primera respuesta", nota: "promedio; el de las dos es el promedio simple", formato: "segundos",
        de: (m) => m.summary.primeraRespuestaSegundos,
        junto: (a, b) => {
          const v = [a.summary.primeraRespuestaSegundos, b.summary.primeraRespuestaSegundos].filter((x): x is number => typeof x === "number");
          return v.length ? v.reduce((n, x) => n + x, 0) / v.length : null;
        },
      },
      { etiqueta: "Seguimientos enviados", formato: "numero", de: (m) => m.followUps?.sent },
      { etiqueta: "Seguimientos respondidos", formato: "numero", de: (m) => m.followUps?.responded },
      { etiqueta: "Ventas tras un seguimiento", formato: "numero", de: (m) => m.followUps?.converted },
      { etiqueta: "Descuentos ofrecidos", formato: "numero", de: (m) => m.discounts?.offered },
      { etiqueta: "Descuento entregado", formato: "plata", plata: true, de: (m) => m.discounts?.totalDiscount },
    ],
  },
];

function escribir(v: number | null | undefined, formato: Formato): string {
  if (typeof v !== "number" || !Number.isFinite(v)) return "—";
  if (formato === "plata") return money(v);
  if (formato === "porciento") return `${v.toFixed(1).replace(".", ",")} %`;
  if (formato === "segundos") return v >= 90 ? `${Math.round(v / 60)} min` : `${Math.round(v)} s`;
  return String(Math.round(v));
}

function PorDia({ nombres, a, b }: { nombres: Record<Lado, string>; a: HubMetrics | null; b: HubMetrics | null }) {
  const dias = [...new Set([...(a?.daily ?? []), ...(b?.daily ?? [])].map((d) => d.day))].sort();
  if (dias.length === 0) return null;
  const de = (m: HubMetrics | null, dia: string) => m?.daily.find((d) => d.day === dia)?.value ?? 0;
  const mayor = Math.max(1, ...dias.map((d) => de(a, d) + de(b, d)));
  return (
    <Panel className="mt-4 p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <span className="text-[13px] font-semibold">Conversaciones por día, las dos juntas</span>
        <span className="flex items-center gap-3 text-[12px] text-text2">
          <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-[2px] bg-signal" />{nombres.propia}</span>
          <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-[2px] bg-text" />{nombres.hermana}</span>
        </span>
      </div>
      <div className="mt-4 flex h-[150px] items-end gap-[3px]" data-testid="por-dia-las-dos">
        {dias.map((dia) => {
          const x = de(a, dia), y = de(b, dia);
          return (
            <div key={dia} className="flex h-full min-w-0 flex-1 flex-col justify-end" title={`${dia}: ${x + y} (${nombres.propia} ${x} + ${nombres.hermana} ${y})`}>
              <span className="w-full rounded-t-[2px] bg-text" style={{ height: `${(y / mayor) * 100}%` }} />
              <span className={`w-full bg-signal ${y ? "" : "rounded-t-[2px]"}`} style={{ height: `${(x / mayor) * 100}%` }} />
            </div>
          );
        })}
      </div>
      <div className="mt-1.5 flex justify-between font-mono text-[11px] text-text2">
        <span>{dias[0].slice(5)}</span>
        <span>el día más alto: {mayor}</span>
        <span>{dias[dias.length - 1].slice(5)}</span>
      </div>
    </Panel>
  );
}

function MetricasJuntas({ nombres, estados, mes, setMes, verPlata }: {
  nombres: Record<Lado, string>; estados: Record<Lado, Estado>; mes: string; setMes: (m: string) => void; verPlata: boolean;
}) {
  const de = (l: Lado) => { const e = estados[l]; return e.estado === "listo" ? e.datos.metricas : null; };
  const a = de("propia"), b = de("hermana");
  const esperando = estados.propia.estado === "cargando" || estados.hermana.estado === "cargando";
  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <label className="text-[13px] text-text2" htmlFor="mes-las-dos">Período</label>
        <select
          id="mes-las-dos" value={mes} onChange={(e) => setMes(e.target.value)} data-testid="mes-las-dos"
          className="h-9 rounded-[6px] border border-line bg-surface px-2 text-[13px]"
        >
          {periodos().map((p) => <option key={p.clave} value={p.clave}>{p.label}</option>)}
        </select>
      </div>
      {(["propia", "hermana"] as const).filter((l) => estados[l].estado === "listo" && !de(l)).map((l) => (
        <p key={l} className="mt-3 text-[13px] text-warn">{nombres[l]} no devolvió sus métricas: la columna «Las dos» queda sin sumar.</p>
      ))}
      <Panel className="mt-4 overflow-x-auto">
        <table className="w-full min-w-[560px] text-[13px]" data-testid="metricas-las-dos">
          <thead>
            <tr className="text-right">
              <th className="px-4 py-3 text-left font-semibold">{esperando && !a && !b ? "Cargando…" : ""}</th>
              <th className="px-4 py-2"><span className="flex justify-end"><Sello nombre={nombres.propia} /></span></th>
              <th className="px-4 py-2"><span className="flex justify-end"><Sello nombre={nombres.hermana} /></span></th>
              <th className="bg-bg px-4 py-3 font-semibold">Las dos</th>
            </tr>
          </thead>
          <tbody>
            {RENGLONES.map((grupo) => {
              const filas = grupo.filas.filter((f) => verPlata || !f.plata);
              if (filas.length === 0) return null;
              return [
                <tr key={grupo.titulo} className="border-t border-line">
                  <td colSpan={4} className="px-4 pt-4 pb-1 text-[11px] font-semibold tracking-[.06em] text-text2 uppercase">{grupo.titulo}</td>
                </tr>,
                ...filas.map((f) => {
                  const x = a ? f.de(a) : null, y = b ? f.de(b) : null;
                  const junto = a && b
                    ? (f.junto ? f.junto(a, b) : typeof x === "number" || typeof y === "number" ? (x ?? 0) + (y ?? 0) : null)
                    : null;
                  return (
                    <tr key={f.etiqueta} className="border-t border-line">
                      <td className="px-4 py-2.5">
                        {f.etiqueta}
                        {f.nota && <span className="block text-[11.5px] text-text2">{f.nota}</span>}
                      </td>
                      <td className="tnum px-4 py-2.5 text-right font-mono">{escribir(x, f.formato)}</td>
                      <td className="tnum px-4 py-2.5 text-right font-mono">{escribir(y, f.formato)}</td>
                      <td className="tnum bg-bg px-4 py-2.5 text-right font-mono font-bold">{escribir(junto, f.formato)}</td>
                    </tr>
                  );
                }),
              ];
            })}
          </tbody>
        </table>
      </Panel>
      <PorDia nombres={nombres} a={a} b={b} />
      <Embudo nombres={nombres} datos={{ propia: estados.propia.estado === "listo" ? estados.propia.datos : null, hermana: estados.hermana.estado === "listo" ? estados.hermana.datos : null }} />
    </>
  );
}

// ── Las listas combinadas ───────────────────────────────────────────────────

interface DeMarca<T> { lado: Lado; cosa: T }

function juntar<T>(estados: Record<Lado, Estado>, sacar: (d: DeUnaMarca) => T[] | null): DeMarca<T>[] {
  return (["propia", "hermana"] as const).flatMap((lado) => {
    const e = estados[lado];
    return e.estado === "listo" ? (sacar(e.datos) ?? []).map((cosa) => ({ lado, cosa })) : [];
  });
}

function FilaDeChat({ lado, ticket, nombres, ahora }: { lado: Lado; ticket: Ticket; nombres: Record<Lado, string>; ahora: number }) {
  const espera = ticket.sinLeer > 0;
  return (
    <button
      type="button"
      onClick={() => elegirMarca(lado, `#/ticket/${ticket.id}`)}
      data-testid="chat-las-dos" data-lado={lado}
      className={`flex w-full items-center gap-3 border-t border-l-[3px] border-line px-4 py-3 text-left transition-colors hover:bg-black/[.03] ${BORDE[lado]} ${espera ? "bg-signal-tint" : ""}`}
    >
      <Sello nombre={nombres[lado]} />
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
}

function Inbox({ chats, nombres, ahora, cargando, limite }: {
  chats: DeMarca<Ticket>[]; nombres: Record<Lado, string>; ahora: number; cargando: boolean; limite?: number;
}) {
  const [soloEsperan, setSoloEsperan] = useState(false);
  const vistos = soloEsperan ? chats.filter((c) => c.cosa.sinLeer > 0) : chats;
  return (
    <Panel className="mt-4 overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
        <span className="text-[13px] font-semibold">Chats abiertos <span className="tnum ml-1 font-mono text-[12px] font-normal text-text2">{vistos.length}</span></span>
        <label className="flex cursor-pointer items-center gap-2 text-[13px] text-text2">
          <input type="checkbox" checked={soloEsperan} onChange={(e) => setSoloEsperan(e.target.checked)} data-testid="solo-esperan" />
          Solo los que esperan respuesta
        </label>
      </div>
      {vistos.length === 0 ? (
        <p className="border-t border-line px-4 py-6 text-center text-[13px] text-text2">{cargando ? "Cargando…" : "No hay chats abiertos."}</p>
      ) : vistos.slice(0, limite ?? 200).map(({ lado, cosa }) => (
        <FilaDeChat key={`${lado}-${cosa.id}`} lado={lado} ticket={cosa} nombres={nombres} ahora={ahora} />
      ))}
      {limite && vistos.length > limite && (
        <button type="button" onClick={() => navigate("las-dos/inbox")} className="w-full border-t border-line px-4 py-3 text-center text-[13px] font-semibold text-signal hover:bg-black/[.03]">
          Ver los {vistos.length} chats
        </button>
      )}
    </Panel>
  );
}

function Pipeline({ chats, nombres, ahora, verPlata }: { chats: DeMarca<Ticket>[]; nombres: Record<Lado, string>; ahora: number; verPlata: boolean }) {
  return (
    <div className="mt-4 overflow-x-auto pb-2">
      <div className="flex min-w-max gap-3" data-testid="pipeline-las-dos">
        {ETAPAS.map((etapa) => {
          const deLaEtapa = chats.filter((c) => c.cosa.etapa === etapa);
          const plata = deLaEtapa.reduce((n, c) => n + (c.cosa.cotizacion?.total ?? 0), 0);
          return (
            <section key={etapa} className="flex w-[272px] shrink-0 flex-col rounded-[10px] border border-line bg-bg">
              <header className="flex items-center justify-between gap-2 border-b border-line px-3 py-2.5">
                <span className="flex min-w-0 items-center gap-2 text-[13px] font-semibold">
                  <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: ETAPA_META[etapa].color }} />
                  <span className="truncate">{ETAPA_META[etapa].nombre}</span>
                </span>
                <span className="tnum shrink-0 font-mono text-[12px] text-text2">
                  {deLaEtapa.length}{verPlata && plata > 0 ? ` · ${money(plata)}` : ""}
                </span>
              </header>
              <div className="flex flex-col gap-2 p-2">
                {deLaEtapa.length === 0 && <p className="px-1 py-4 text-center text-[12px] text-text2">Nadie aquí</p>}
                {deLaEtapa.slice(0, 40).map(({ lado, cosa }) => (
                  <button
                    key={`${lado}-${cosa.id}`} type="button" data-testid="tarjeta-las-dos" data-lado={lado}
                    onClick={() => elegirMarca(lado, `#/ticket/${cosa.id}`)}
                    className={`flex flex-col gap-1.5 rounded-[8px] border border-l-[3px] border-line bg-surface p-2.5 text-left transition-colors hover:border-line-strong ${BORDE[lado]}`}
                  >
                    <span className="flex items-center justify-between gap-2">
                      <Sello nombre={nombres[lado]} />
                      <span className="tnum font-mono text-[11px] text-text2">{horaLista(cosa.ultimaActividad, ahora)}</span>
                    </span>
                    <NombreCliente nombre={cosa.nombre} telefono={cosa.telefono} enFila className="text-[13px] font-semibold" />
                    <span className="flex items-center justify-between gap-2">
                      {cosa.medida ? <MedidaChip medida={cosa.medida} size="sm" /> : <span className="text-[12px] text-text2">Sin medida</span>}
                      {verPlata && cosa.cotizacion && <span className="tnum font-mono text-[12px] font-semibold">{money(cosa.cotizacion.total)}</span>}
                    </span>
                    {cosa.sinLeer > 0 && <span className="text-[11px] font-semibold text-signal">Espera respuesta</span>}
                  </button>
                ))}
                {deLaEtapa.length > 40 && <p className="px-1 py-1 text-center text-[12px] text-text2">y {deLaEtapa.length - 40} más</p>}
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
}

const TEMPERATURA: Record<Temperatura, { texto: string; clase: string }> = {
  caliente: { texto: "Caliente", clase: "bg-ok" },
  ultima: { texto: "Última oportunidad", clase: "bg-warn" },
  fria: { texto: "Fría", clase: "bg-text3/60" },
};

function ParaCerrarJuntas({ estados, nombres, filtro, verPlata }: {
  estados: Record<Lado, Estado>; nombres: Record<Lado, string>; filtro: Filtro; verPlata: boolean;
}) {
  const lados = (["propia", "hermana"] as const).filter((l) => filtro === "todas" || filtro === l);
  const sinDatos = lados.filter((l) => { const e = estados[l]; return e.estado === "listo" && !e.datos.paraCerrar; });
  const clientes = juntar<ClienteParaCerrar>(estados, (d) => d.paraCerrar?.paraCerrar ?? null)
    .filter((c) => lados.includes(c.lado))
    .sort((a, b) => b.cosa.puntaje - a.cosa.puntaje);
  const suma = (f: (p: ParaCerrar) => number) =>
    lados.reduce((n, l) => { const e = estados[l]; return n + (e.estado === "listo" && e.datos.paraCerrar ? f(e.datos.paraCerrar) : 0); }, 0);
  return (
    <>
      <div className="mt-4 grid gap-3 sm:grid-cols-4">
        {[
          { etiqueta: "Para cerrar hoy", valor: clientes.length },
          { etiqueta: "Contactados hoy", valor: suma((p) => p.contactadosHoy) },
          { etiqueta: "El bot los empuja", valor: suma((p) => p.empujando.length) },
          { etiqueta: "Ya compraron", valor: suma((p) => p.compraron) },
        ].map((x) => (
          <Panel key={x.etiqueta} className="p-3">
            <p className="text-[12px] text-text2">{x.etiqueta}</p>
            <p className="tnum font-mono text-[20px] font-bold">{x.valor}</p>
          </Panel>
        ))}
      </div>
      {sinDatos.map((l) => (
        <p key={l} className="mt-3 text-[13px] text-warn">{nombres[l]} no devolvió su lista de «Para cerrar»: lo que se ve es solo de la otra marca.</p>
      ))}
      <Panel className="mt-4 overflow-hidden" >
        <div className="px-4 py-3 text-[13px] font-semibold">A quién escribirle primero, de las dos</div>
        {clientes.length === 0 ? (
          <p className="border-t border-line px-4 py-6 text-center text-[13px] text-text2">Nadie por cerrar ahora.</p>
        ) : clientes.map(({ lado, cosa }) => (
          <button
            key={`${lado}-${cosa.ticketId}`} type="button" data-testid="cerrar-las-dos" data-lado={lado}
            onClick={() => elegirMarca(lado, `#/ticket/${cosa.ticketId}`)}
            className={`flex w-full items-center gap-3 border-t border-l-[3px] border-line px-4 py-3 text-left transition-colors hover:bg-black/[.03] ${BORDE[lado]}`}
          >
            <Sello nombre={nombres[lado]} />
            <span className="flex min-w-0 flex-1 flex-col gap-0.5">
              <span className="flex min-w-0 items-center gap-2">
                <NombreCliente nombre={cosa.nombre} telefono={cosa.telefono} enFila className="text-[14px] font-semibold" />
                {cosa.medida && <span className="hidden shrink-0 sm:inline"><MedidaChip medida={cosa.medida} size="sm" /></span>}
              </span>
              <span className="truncate text-[12.5px] text-text2">
                {[cosa.llantas, cosa.local, cosa.visita ? `visita ${cosa.visita}${cosa.visitaHora ? ` ${cosa.visitaHora}` : ""}` : null, cosa.compromiso].filter(Boolean).join(" · ")}
              </span>
            </span>
            <span className="flex shrink-0 flex-col items-end gap-1">
              {verPlata && <span className="tnum font-mono text-[13px] font-bold">{money(cosa.total)}</span>}
              <span className="flex items-center gap-1.5 text-[11px] text-text2">
                <span className={`h-2 w-2 rounded-full ${TEMPERATURA[cosa.temperatura].clase}`} />
                {TEMPERATURA[cosa.temperatura].texto}{cosa.atiendeAsesor ? " · asesor" : ""}
              </span>
            </span>
          </button>
        ))}
      </Panel>
    </>
  );
}

const ESTADO_PROMO: Record<PromocionGuardada["estado"], { texto: string; clase: string }> = {
  activa: { texto: "Activa", clase: "text-ok" },
  programada: { texto: "Programada", clase: "text-text2" },
  apagada: { texto: "Apagada", clase: "text-text2" },
  vencida: { texto: "Vencida", clase: "text-warn" },
};
const ORDEN_PROMO: Record<PromocionGuardada["estado"], number> = { activa: 0, programada: 1, apagada: 2, vencida: 3 };

function PromocionesJuntas({ estados, nombres, filtro }: { estados: Record<Lado, Estado>; nombres: Record<Lado, string>; filtro: Filtro }) {
  const lados = (["propia", "hermana"] as const).filter((l) => filtro === "todas" || filtro === l);
  const sinDatos = lados.filter((l) => { const e = estados[l]; return e.estado === "listo" && !e.datos.promociones; });
  const promos = juntar<PromocionGuardada>(estados, (d) => d.promociones)
    .filter((p) => lados.includes(p.lado))
    .sort((a, b) => ORDEN_PROMO[a.cosa.estado] - ORDEN_PROMO[b.cosa.estado] || a.cosa.nombre.localeCompare(b.cosa.nombre));
  return (
    <>
      {sinDatos.map((l) => (
        <p key={l} className="mt-3 text-[13px] text-warn">{nombres[l]} no devolvió sus promociones: lo que se ve es solo de la otra marca.</p>
      ))}
      <Panel className="mt-4 overflow-hidden">
        <div className="flex items-baseline justify-between gap-3 px-4 py-3">
          <span className="text-[13px] font-semibold">Promociones de las dos</span>
          <span className="text-[12px] text-text2">{promos.filter((p) => p.cosa.estado === "activa").length} activas de {promos.length}</span>
        </div>
        {promos.length === 0 ? (
          <p className="border-t border-line px-4 py-6 text-center text-[13px] text-text2">Ninguna promoción guardada.</p>
        ) : promos.map(({ lado, cosa }) => (
          <button
            key={`${lado}-${cosa.id}`} type="button" data-testid="promo-las-dos" data-lado={lado}
            onClick={() => elegirMarca(lado, "#/promociones")}
            className={`flex w-full items-center gap-3 border-t border-l-[3px] border-line px-4 py-3 text-left transition-colors hover:bg-black/[.03] ${BORDE[lado]} ${cosa.estado === "activa" ? "" : "opacity-70"}`}
          >
            <Sello nombre={nombres[lado]} />
            <span className="grid h-9 min-w-[64px] shrink-0 place-items-center rounded-[6px] bg-bg px-2 font-mono text-[13px] font-bold">{cosa.insignia}</span>
            <span className="flex min-w-0 flex-1 flex-col gap-0.5">
              <span className="truncate text-[14px] font-semibold">{cosa.nombre}</span>
              <span className="truncate text-[12.5px] text-text2">
                {[cosa.tipoNombre, cosa.resumen, cosa.parametros.todas ? "todas las llantas" : `${cosa.entranHoy} llantas hoy`, cosa.hasta ? `hasta ${cosa.hasta}` : "sin fecha de fin"].filter(Boolean).join(" · ")}
              </span>
            </span>
            <span className={`shrink-0 text-[12px] font-semibold ${ESTADO_PROMO[cosa.estado].clase}`}>{ESTADO_PROMO[cosa.estado].texto}</span>
          </button>
        ))}
      </Panel>
    </>
  );
}

// ── La pantalla ─────────────────────────────────────────────────────────────

const SECCIONES = [
  { sub: "", label: "Resumen" },
  { sub: "metricas", label: "Métricas" },
  { sub: "inbox", label: "Inbox" },
  { sub: "pipeline", label: "Pipeline" },
  { sub: "para-cerrar", label: "Para cerrar" },
  { sub: "promociones", label: "Promociones" },
] as const;

const AYUDA: Record<string, string> = {
  "": "Los números del mes de cada marca y la suma.",
  metricas: "Cada número de una marca, de la otra y de las dos juntas.",
  inbox: "Todos los chats abiertos, el más reciente arriba.",
  pipeline: "En qué etapa está cada cliente de las dos marcas.",
  "para-cerrar": "A quién escribirle primero para cerrar la venta.",
  promociones: "Qué promociones tiene cada marca y cuáles están activas.",
};

export function LasDos({ sub }: { sub?: string }) {
  const marcas = useMarcas();
  const permisos = usePermisos();
  const [propia, setPropia] = useState<Estado>({ estado: "cargando" });
  const [hermana, setHermana] = useState<Estado>({ estado: "cargando" });
  const [cargando, setCargando] = useState(false);
  const [ahora, setAhora] = useState(Date.now());
  const [filtro, setFiltro] = useState<Filtro>("todas");
  /** El período de las métricas: "" = el mes en curso. */
  const [mes, setMes] = useState("");
  const seccion = SECCIONES.some((s) => s.sub === sub) ? sub! : "";

  const cargar = useCallback(async () => {
    setCargando(true);
    const una = async (lado: Lado, poner: (e: Estado) => void) => {
      try {
        poner({ estado: "listo", datos: await traer(lado, permisos.verMetricas, mes) });
      } catch (e) {
        poner({ estado: "fallo", mensaje: e instanceof Error ? e.message : "sin conexión" });
      }
    };
    await Promise.all([una("propia", setPropia), una("hermana", setHermana)]);
    setAhora(Date.now());
    setCargando(false);
  }, [permisos.verMetricas, mes]);

  useEffect(() => {
    if (!marcas?.hermana) return;
    void cargar();
    const t = setInterval(() => void cargar(), 30_000);
    return () => clearInterval(t);
  }, [cargar, marcas?.hermana]);

  const estados = useMemo(() => ({ propia, hermana }), [propia, hermana]);
  const abiertos = useMemo(
    () => juntar<Ticket>(estados, abiertosDe).sort((a, b) => b.cosa.ultimaActividad.localeCompare(a.cosa.ultimaActividad)),
    [estados],
  );
  const chats = filtro === "todas" ? abiertos : abiertos.filter((c) => c.lado === filtro);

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

  const cuenta = (lista: DeMarca<unknown>[]): Record<Filtro, number> => ({
    todas: lista.length, propia: lista.filter((x) => x.lado === "propia").length, hermana: lista.filter((x) => x.lado === "hermana").length,
  });
  const cuentaDeLaSeccion: Record<Filtro, number> | null =
    seccion === "inbox" || seccion === "pipeline" ? cuenta(abiertos)
      : seccion === "para-cerrar" ? cuenta(juntar(estados, (d) => d.paraCerrar?.paraCerrar ?? null))
        : seccion === "promociones" ? cuenta(juntar(estados, (d) => d.promociones))
          : null;
  const caidas = (["propia", "hermana"] as const).filter((l) => estados[l].estado === "fallo");
  const esperando = propia.estado === "cargando" || hermana.estado === "cargando";

  let cuerpo: ReactNode;
  if (seccion === "") {
    cuerpo = (
      <>
        <div className="grid gap-3 md:grid-cols-3">
          <TarjetaDeMarca nombre={nombres.propia} estado={propia} verPlata={permisos.verFinanzas} onEntrar={() => elegirMarca("propia")} onReintentar={() => void cargar()} />
          <TarjetaDeMarca nombre={nombres.hermana} estado={hermana} verPlata={permisos.verFinanzas} onEntrar={() => elegirMarca("hermana")} onReintentar={() => void cargar()} />
          <Panel className="bg-bg p-4">
            <span className="flex h-9 items-center text-[15px] font-semibold">Las dos juntas</span>
            {total
              ? <Numeros abiertos={total.abiertos} esperan={total.esperan} resumen={total.resumen} verPlata={permisos.verFinanzas} />
              : <p className="mt-4 text-[13px] text-text2">{caidas.length ? "Falta una marca para sumar." : "Sumando…"}</p>}
          </Panel>
        </div>
        {permisos.verMetricas && (
          <Embudo nombres={nombres} datos={{ propia: propia.estado === "listo" ? propia.datos : null, hermana: hermana.estado === "listo" ? hermana.datos : null }} />
        )}
        {permisos.verInbox && <Inbox chats={abiertos} nombres={nombres} ahora={ahora} cargando={esperando} limite={12} />}
      </>
    );
  } else if (seccion === "metricas") {
    cuerpo = permisos.verMetricas
      ? <MetricasJuntas nombres={nombres} estados={estados} mes={mes} setMes={setMes} verPlata={permisos.verFinanzas} />
      : <EmptyState titulo="Sin acceso a las métricas" detalle="Tu usuario no ve Métricas." />;
  } else if (!permisos.verInbox && seccion !== "promociones") {
    cuerpo = <EmptyState titulo="Sin acceso a los chats" detalle="Tu usuario no ve el Inbox." />;
  } else if (seccion === "inbox") {
    cuerpo = <Inbox chats={chats} nombres={nombres} ahora={ahora} cargando={esperando} />;
  } else if (seccion === "pipeline") {
    cuerpo = <Pipeline chats={chats} nombres={nombres} ahora={ahora} verPlata={permisos.verFinanzas} />;
  } else if (seccion === "para-cerrar") {
    cuerpo = <ParaCerrarJuntas estados={estados} nombres={nombres} filtro={filtro} verPlata={permisos.verFinanzas} />;
  } else {
    cuerpo = <PromocionesJuntas estados={estados} nombres={nombres} filtro={filtro} />;
  }

  return (
    <div className="h-full overflow-y-auto px-4 pb-10 md:px-8" data-testid="las-dos">
      {/* Las secciones, también en el teléfono (en el escritorio están además en el menú de la izquierda). */}
      <div className="mb-3 flex items-center justify-between gap-3">
        <div className="-mx-1 flex min-w-0 gap-1 overflow-x-auto px-1" role="tablist" aria-label="Qué ver de las dos marcas">
          {SECCIONES.map((s) => (
            <button
              key={s.sub} type="button" role="tab" aria-selected={seccion === s.sub} data-testid={`seccion-${s.sub || "resumen"}`}
              onClick={() => navigate(s.sub ? `las-dos/${s.sub}` : "las-dos")}
              className={`h-9 shrink-0 rounded-full px-3 text-[13px] transition-colors ${seccion === s.sub ? "bg-text font-semibold text-white" : "text-text2 hover:bg-black/[.04]"}`}
            >{s.label}</button>
          ))}
        </div>
        <button type="button" onClick={() => void cargar()} aria-label="Refrescar" className="grid h-10 w-10 shrink-0 place-items-center rounded-[6px] text-text2 hover:bg-black/[.04]">
          <IconRefresh size={18} className={cargando ? "animate-spin" : ""} />
        </button>
      </div>

      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <p className="text-[13px] text-text2">{AYUDA[seccion]} Para trabajar algo, tócalo: el panel cambia a su marca.</p>
        {cuentaDeLaSeccion && <Filtros filtro={filtro} setFiltro={setFiltro} nombres={nombres} cuenta={cuentaDeLaSeccion} />}
      </div>

      {seccion !== "" && caidas.map((l) => (
        <p key={l} className="mb-3 rounded-[8px] border border-warn/40 bg-bg p-3 text-[13px]" role="alert">
          <b>{nombres[l]} no contestó.</b> Lo que se ve es solo de la otra marca.{" "}
          <button type="button" className="underline underline-offset-2" onClick={() => void cargar()}>Reintentar</button>
        </p>
      ))}

      {cuerpo}
    </div>
  );
}
