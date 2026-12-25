import { createContext, useContext, useState, type ReactNode } from "react";
import type { Franja, MetricasComprobables, VentasConfirmadas } from "../data/types";
import type { QuienVendio, VentasPorAsesor } from "../data/ventasPorAsesor";
import { money, relTime } from "../lib/format";
import { navigate } from "../router";
import { BarrasDeParte, BarrasPareadas, FunnelChart, LineChart } from "./charts";
import { IconChevronR } from "./icons";
import { BlockTitle, Campo } from "./ui";
import { NombreCliente } from "./cliente";

/*
 * Los cinco bloques de números comprobables de Métricas. Cada cifra sale de
 * una factura de Contífico o de un hecho guardado en la base; ninguna depende
 * de que alguien marque «ganado» a mano en el tablero (Manuel, 23-oct: «que
 * muestren solo lo que se comprueba de forma real»). Y como las ventas son
 * pocas, cada bloque dice sobre cuántas se calcula: un 62 % de 26 ventas no
 * pesa lo mismo que un 62 % de 2.000.
 */

/** Un bloque de Métricas: título, una nota, un gráfico y sus cifras debajo. */
/**
 * En el teléfono Métricas se lee de un vistazo (Manuel, 22-nov): arriba los
 * números grandes y cada bloque de detalle PLEGADO, con su título como botón.
 * El Dashboard prende este contexto; el resto de pantallas no cambia.
 */
export const BloquesPlegados = createContext(false);

export function Bloque({ titulo, nota, children, className = "" }: { titulo: string; nota?: ReactNode; children: ReactNode; className?: string }) {
  const plegable = useContext(BloquesPlegados);
  const [abierto, setAbierto] = useState(false);
  if (!plegable) {
    return (
      <section className={`flex min-w-0 flex-col gap-3.5 rounded-[10px] border border-line bg-surface px-5 pt-[18px] pb-4 ${className}`}>
        <BlockTitle aside={nota}>{titulo}</BlockTitle>
        {children}
      </section>
    );
  }
  return (
    <section className={`flex min-w-0 flex-col rounded-[10px] border border-line bg-surface px-5 md:gap-3.5 md:pt-[18px] md:pb-4 ${className}`}>
      {/* Teléfono: el título es el botón que abre el detalle. */}
      <button
        type="button"
        onClick={() => setAbierto((v) => !v)}
        aria-expanded={abierto}
        className="flex min-h-[52px] items-center justify-between gap-3 text-left md:hidden"
      >
        <span className="text-[14px] font-semibold">{titulo}</span>
        <IconChevronR size={16} className={`shrink-0 text-text2 transition-transform ${abierto ? "rotate-90" : ""}`} />
      </button>
      <div className="hidden md:block"><BlockTitle aside={nota}>{titulo}</BlockTitle></div>
      <div className={`${abierto ? "flex pb-4" : "hidden"} min-w-0 flex-col gap-3.5 md:flex md:pb-0`}>
        {nota && <span className="text-[12px] text-text2 md:hidden">{nota}</span>}
        {children}
      </div>
    </section>
  );
}

/** Las cifras bajo un gráfico: etiqueta / valor, con línea arriba. */
export function Cifras({ children }: { children: ReactNode }) {
  return <div className="grid grid-cols-[minmax(110px,auto)_minmax(0,1fr)] gap-x-4 gap-y-2.5 border-t border-line pt-3 text-[13px]">{children}</div>;
}

export function Cargando() {
  return <div className="skeleton h-[110px] w-full" aria-busy="true" />;
}

const mono = "tnum font-mono";
/**
 * Negocio sin sistema contable conectado (Competimotor con Fénix, 21-nov): las
 * ventas son las registradas con factura y monto. Lo que pide ver TODAS las
 * facturas de la tienda o el detalle de cada una lo dice así, no «Sin Contífico».
 */
export const SIN_SISTEMA_CONTABLE = "Disponible cuando conectemos su sistema contable.";
export const esRegistro = (c: MetricasComprobables | undefined) => c?.fuente === "registro";
const num = (n: number) => n.toLocaleString("es-EC");
/** 14.9 → «14,9»; 50 → «50». */
const dec = (n: number) => n.toLocaleString("es-EC", { maximumFractionDigits: 1 });
const pctDe = (parte: number, total: number) => (total > 0 ? `${dec(Math.round((parte / total) * 1000) / 10)} %` : "—");
/** "2026-10-12" → "12/10". */
const diaCorto = (d: string) => `${Number(d.slice(8, 10))}/${Number(d.slice(5, 7))}`;
const ventasN = (n: number) => `${num(n)} ${n === 1 ? "venta" : "ventas"}`;

export const FRANJA: Record<Franja, { nombre: string; horas: string; corto: string }> = {
  madrugada: { nombre: "Madrugada", horas: "0–6 h", corto: "Madrug." },
  manana: { nombre: "Mañana", horas: "6–11 h", corto: "Mañana" },
  mediodia: { nombre: "Mediodía", horas: "11–14 h", corto: "Mediodía" },
  tarde: { nombre: "Tarde", horas: "14–18 h", corto: "Tarde" },
  noche: { nombre: "Noche", horas: "18–24 h", corto: "Noche" },
};
const DIA = ["Domingo", "Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado"];
const DIA_CORTO = ["dom", "lun", "mar", "mié", "jue", "vie", "sáb"];
/** La semana del negocio arranca el lunes; el contrato numera desde el domingo. */
const LUN_A_DOM = [1, 2, 3, 4, 5, 6, 0];

/**
 * Qué puede decir la pantalla. Mientras no hay números, cada bloque lo dice
 * con palabras y no muestra ceros: un cero inventado se lee igual que un cero
 * de verdad.
 */
export type EstadoComprobables = "cargando" | "listo" | "leyendo" | "sin_contifico" | "sin_servidor";

export function estadoComprobables(c: MetricasComprobables | undefined, vc: VentasConfirmadas | undefined, cargando: boolean): EstadoComprobables {
  if (cargando) return "cargando";
  if (c?.disponible) return "listo";
  // El servidor todavía no entrega el bloque (versión anterior al contrato)
  // pero sí tiene Contífico: no es «sin Contífico», es que falta el cálculo.
  if (!c && vc?.disponible && vc.ultimaSync) return "sin_servidor";
  if (vc?.disponible) return "leyendo";
  return "sin_contifico";
}

function SinDatos({ estado }: { estado: EstadoComprobables }) {
  if (estado === "cargando" || estado === "leyendo") {
    return (
      <div className="flex flex-col gap-2">
        <Cargando />
        {estado === "leyendo" && <p className="text-[13px] text-text2">Leyendo facturas de Contífico…</p>}
      </div>
    );
  }
  if (estado === "sin_servidor") return <p className="text-[13px] text-text2">El servidor todavía no calcula este bloque.</p>;
  return <p className="text-[13px] text-text2">Sin Contífico: no hay facturas contra las cuales comprobar.</p>;
}

/** Un aviso de muestra chica o de cohorte sin madurar: se ve, pero no grita. */
function Aviso({ children }: { children: ReactNode }) {
  return <p className="rounded-[6px] border border-line bg-bg px-3 py-2 text-[12px] leading-relaxed text-warn">{children}</p>;
}

/** El mismo aviso, chico, al lado del título del bloque. */
function ChipAviso({ children }: { children: ReactNode }) {
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full bg-[rgba(168,115,31,.08)] px-2.5 py-0.5 text-[12px] font-medium text-warn">
      <span className="size-[7px] shrink-0 rounded-full bg-warn" aria-hidden />
      {children}
    </span>
  );
}

/**
 * La letra chica de un bloque: cómo se cuenta lo que está arriba. Plegada,
 * porque se lee una vez y después estorba (DESIGN.md §16.1: el detalle, sólo
 * al pedirlo). El texto de adentro es el mismo de siempre.
 */
export function ComoSeCuenta({ children }: { children: ReactNode }) {
  return (
    <details className="group -mb-1 text-[12px] text-text2">
      <summary className="inline-flex cursor-pointer list-none items-center gap-1 rounded-[4px] py-1 select-none hover:text-text [&::-webkit-details-marker]:hidden">
        <IconChevronR size={12} className="transition-transform duration-150 group-open:rotate-90 motion-reduce:transition-none" aria-hidden />
        Cómo se cuenta
      </summary>
      <div className="flex max-w-[75ch] flex-col gap-1.5 pt-1 pb-1 pl-4 leading-relaxed">{children}</div>
    </details>
  );
}

/** La cifra que importa arriba del bloque: grande, en mono, con su contexto al lado. */
export function Cifra({ valor, children }: { valor: ReactNode; children?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
      <span className="tnum font-mono text-[26px] leading-[1.1] font-medium tracking-[-0.02em]">{valor}</span>
      {children && <span className="text-[13px] text-text2">{children}</span>}
    </div>
  );
}

/* ── Bloque 1 · Ventas comprobadas ─────────────────────────────────────── */

const MOTIVO: Record<NonNullable<VentasConfirmadas["descartes"]>[number]["motivo"], string> = {
  antes_del_chat: "la factura es de antes de escribir: ya era cliente",
  sin_llantas: "facturó otra cosa, no llantas (repuestos, garantía)",
  solo_saludo: "el chat no pasó del saludo: el bot no le vendió",
};

const GRUPOS = [
  { clave: "bot", nombre: "Bot solo", nota: "el asesor no escribió, o escribió una sola vez", tinta: "rgba(180,69,58,1)" },
  { clave: "bot_y_asesor", nombre: "Bot + asesor", nota: "escribieron los dos", tinta: "rgba(180,69,58,.55)" },
  { clave: "asesor", nombre: "Asesor", nota: "solo escribió el asesor, el bot nada", tinta: "rgba(180,69,58,.25)" },
] as const;

/**
 * Lo que de verdad se facturó. El servidor cruza el teléfono del chat con el
 * de las facturas de Contífico cada 10 minutos: es la única venta que no
 * depende de que alguien la marque a mano en el tablero. Arriba el total con
 * y sin IVA y su rango; después quién la atendió; el detalle, plegado.
 */
export function VentasComprobadasBloque({ c, vc, estado, enElPeriodo, now, sinFactura = 0, reparto = null }: {
  /** Ventas registradas a las que les falta la factura o el monto: no cuentan, y el bloque lo dice. */
  sinFactura?: number;
  /**
   * El reparto por asesor (checklist v3). Cuando ya llegó, quién atendió se
   * lee de ahí —con nombre— y la barra vieja «Bot solo / Bot + asesor / Asesor»
   * no sale: decía «Bot solo» de una venta en la que el asesor escribió una vez.
   */
  reparto?: VentasPorAsesor | null;
  c: MetricasComprobables | undefined;
  vc: VentasConfirmadas | undefined;
  estado: EstadoComprobables;
  enElPeriodo: string;
  now: number;
}) {
  const detalle = vc?.detalle ?? [];
  const descartes = (vc?.descartes ?? []).filter((d) => d.motivo !== "antes_del_chat");
  const ultimaSync = c?.ultimaSync ?? vc?.ultimaSync ?? null;
  const nota = estado === "cargando"
    ? undefined
    : estado === "sin_contifico"
      ? "sin Contífico"
      : ultimaSync
        ? `actualizado ${relTime(ultimaSync, now)}${vc?.ultimaFactura ? ` · última factura ${diaCorto(vc.ultimaFactura)}` : ""}`
        : "leyendo facturas de Contífico…";

  const asesorDe = asesorPorTicket(reparto);
  if (estado === "listo" && c && esRegistro(c)) return <VentasRegistradasBloque c={c} enElPeriodo={enElPeriodo} now={now} sinFactura={sinFactura} asesorDe={asesorDe} />;

  let cuerpo: ReactNode;
  if (estado === "cargando") cuerpo = <Cargando />;
  else if (!vc?.disponible && estado !== "listo") cuerpo = <SinDatos estado={estado} />;
  else if (estado !== "listo" && !vc?.ultimaSync) cuerpo = vc?.error
    ? <p className="text-[13px] text-signal">No se pudo leer Contífico: {vc.error}</p>
    : <SinDatos estado="leyendo" />;
  else {
    const v = c?.ventas;
    cuerpo = (
      <>
        {v ? (
          <>
            <Cifra valor={`${num(v.n)} · ${money(v.conIva)}`}>
              {v.n === 1 ? "venta" : "ventas"} con IVA {enElPeriodo} · <span className={mono}>{money(v.sinIva)}</span> sin IVA
            </Cifra>
            <p className="text-[13px] text-text2">
              Todavía son pocas ventas para sacar conclusiones. A este ritmo, un período igual podría cerrar con entre{" "}
              <span className={`${mono} text-text`}>{Math.round(v.rango.bajo)}</span> y <span className={`${mono} text-text`}>{Math.round(v.rango.alto)}</span> ventas:
              una venta más o una menos es suerte, no una tendencia.
            </p>
            {asesorDe ? <VerElReparto /> : <Grupos grupos={v.grupos} n={v.n} />}
          </>
        ) : (
          // Servidor sin el contrato nuevo: la tarjeta de siempre, que también sale de Contífico.
          <Cifras>
            <Campo etiqueta="Vendido"><span className={`${mono} text-[15px] font-medium`}>{money(vc?.monto ?? 0)}</span> <span className="text-text2">en {ventasN(vc?.ventas ?? 0)} {enElPeriodo}</span></Campo>
            <Campo etiqueta="Las cerró el bot"><span className={mono}>{vc?.delBot?.ventas ?? 0} · {money(vc?.delBot?.monto ?? 0)}</span></Campo>
            <Campo etiqueta="Las cerró un asesor"><span className={mono}>{vc?.delAsesor?.ventas ?? 0} · {money(vc?.delAsesor?.monto ?? 0)}</span> <span className="text-text2">el asesor escribió más que el bot</span></Campo>
          </Cifras>
        )}
        {vc?.error && <p className="text-[12px] text-signal">La última lectura falló ({vc.error}); se muestran las facturas de la anterior.</p>}
        {detalle.length > 0 ? (
          // Plegada: la tarjeta es un resumen; el detalle se abre a pedido
          // (Manuel, 28-sep: «que no sea grande, solo si aplastas»). Con pinta
          // de botón: como texto gris no lo encontró (23-oct).
          <details className="group">
            <summary className="inline-flex cursor-pointer list-none items-center gap-2 rounded-[6px] border border-line-strong px-3 py-1.5 text-[13px] font-medium select-none hover:bg-bg [&::-webkit-details-marker]:hidden">
              <span className="group-open:hidden">Ver quiénes compraron · {detalle.length === 1 ? "1 venta" : `${detalle.length} ventas`}</span>
              <span className="hidden group-open:inline">Ocultar {detalle.length === 1 ? "la venta" : "las ventas"}</span>
            </summary>
            <div className="mt-2 overflow-x-auto">
              <table className="w-full min-w-[640px] text-left text-[13px]">
                <thead className="text-[12px] font-medium text-text2">
                  <tr><th className="py-2">Cliente</th><th>Factura</th><th className="pr-4 text-right">Monto</th><th>Llantas</th><th>Local</th><th>Atendió</th></tr>
                </thead>
                <tbody>
                  {detalle.map((v) => (
                    <tr key={v.ticketId} className="cursor-pointer border-t border-line hover:bg-bg" onClick={() => navigate(`ticket/${v.ticketId}`)}>
                      <td className="py-2 pr-3">
                        <NombreCliente nombre={v.nombre} telefono={v.telefono} enFila className="font-medium" />
                        {v.cliente && v.cliente.toLowerCase() !== (v.nombre ?? "").toLowerCase() && <div className="text-[12px] text-text2">facturó {v.cliente}</div>}
                      </td>
                      <td className={`${mono} pr-3 text-[12px] whitespace-nowrap`}>
                        {v.facturas.map((f) => <div key={f.documento}>{f.documento.slice(-6).replace(/^0+/, "")} · {diaCorto(f.dia)}</div>)}
                      </td>
                      <td className={`${mono} pr-4 text-right whitespace-nowrap`}>{money(v.total)}</td>
                      <td className="max-w-[260px] truncate pr-3 text-text2" title={v.llantas}>{v.llantas}</td>
                      <td className="pr-3 whitespace-nowrap">{[...new Set(v.facturas.map((f) => f.local))].join(" · ")}</td>
                      <td className="pr-3 whitespace-nowrap">{asesorDe?.get(v.ticketId) ?? GRUPOS.find((g) => g.clave === v.grupo)?.nombre ?? (v.atendio === "bot" ? "Bot" : "Asesor")}{!v.cotizado && <span className="text-text2"> · sin cotización</span>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>
        ) : v && v.n > 0 ? (
          <p className="text-[13px] text-text2">Cargando el detalle de las {v.n} ventas…</p>
        ) : (
          <p className="text-[13px] text-text2">Ningún chat terminó en factura {enElPeriodo} todavía.</p>
        )}
        {descartes.length > 0 && (
          <details className="text-[12px] text-text2">
            <summary className="cursor-pointer">{descartes.length === 1 ? "1 factura tiene el teléfono de un chat pero no cuenta como venta del bot" : `${descartes.length} facturas tienen el teléfono de un chat pero no cuentan como venta del bot`}</summary>
            <ul className="mt-2 flex flex-col gap-1">
              {descartes.map((d) => (
                <li key={d.ticketId}>
                  <span className="inline-flex max-w-full align-baseline"><NombreCliente nombre={d.nombre} telefono={d.telefono} onAbrir={() => navigate(`ticket/${d.ticketId}`)} /></span>
                  {" "}· {money(d.total)} · {diaCorto(d.dia)} — {MOTIVO[d.motivo]}
                </li>
              ))}
            </ul>
          </details>
        )}
        <ComoSeCuenta>
        <p>Una venta cuenta cuando Contífico tiene una factura de llantas con el mismo teléfono del chat, emitida después de que el cliente escribió. Si el cliente factura con otro número o a nombre de otra persona, acá no aparece. «Sin IVA» es el subtotal de la factura.</p>
        {vc?.lectura && (
          <p className="tnum font-mono text-[11px]">
            Leídas {vc.lectura.facturas} facturas{vc.lectura.primerDia && vc.lectura.ultimoDia ? ` del ${diaCorto(vc.lectura.primerDia)} al ${diaCorto(vc.lectura.ultimoDia)}` : ""} · {vc.lectura.conTelefono} con teléfono · {vc.lectura.paginas} {vc.lectura.paginas === 1 ? "página" : "páginas"} · llave {vc.lectura.llave === "facturas" ? "de facturas" : "del catálogo"}
          </p>
        )}
        </ComoSeCuenta>
      </>
    );
  }

  return <Bloque titulo="Ventas comprobadas en Contífico" nota={nota}>{cuerpo}</Bloque>;
}

/**
 * El mismo bloque para un negocio sin sistema contable: las ventas son los
 * tickets con factura y monto registrados en el panel o en /venta. El detalle
 * dice el número de factura y quién la registró; no hay llantas ni local
 * porque eso está en la factura, que todavía no leemos.
 */
function VentasRegistradasBloque({ c, enElPeriodo, now, sinFactura, asesorDe }: { c: MetricasComprobables; enElPeriodo: string; now: number; sinFactura: number; asesorDe: Map<number, string> | null }) {
  const v = c.ventas;
  const detalle = c.registradas;
  return (
    <Bloque titulo="Ventas comprobadas con factura registrada" nota={c.ultimaSync ? `actualizado ${relTime(c.ultimaSync, now)}` : undefined}>
      <Cifra valor={`${num(v.n)} · ${money(v.conIva)}`}>
        {v.n === 1 ? "venta" : "ventas"} con IVA {enElPeriodo} · <span className={mono}>{money(v.sinIva)}</span> sin IVA
      </Cifra>
      <p className="text-[13px] text-text2">
        Todavía son pocas ventas para sacar conclusiones. A este ritmo, un período igual podría cerrar con entre{" "}
        <span className={`${mono} text-text`}>{Math.round(v.rango.bajo)}</span> y <span className={`${mono} text-text`}>{Math.round(v.rango.alto)}</span> ventas:
        una venta más o una menos es suerte, no una tendencia.
      </p>
      {asesorDe ? <VerElReparto /> : <Grupos grupos={v.grupos} n={v.n} />}
      {sinFactura > 0 && (
        // Una venta marcada sin factura no es «0 ventas»: es una venta a medio
        // registrar (Carlos, 8-dic). Se dice acá para que no parezca que se perdió.
        <div className="rounded-[8px] border border-warn/40 bg-bg p-3 text-[13px]" data-testid="ventas-sin-factura">
          <b>{sinFactura === 1 ? "Hay 1 venta registrada sin factura" : `Hay ${sinFactura} ventas registradas sin factura`} {enElPeriodo}.</b>{" "}
          No {sinFactura === 1 ? "cuenta" : "cuentan"} arriba hasta que alguien le escriba el número de factura y el monto pagado.{" "}
          <button type="button" className="font-semibold underline underline-offset-2" onClick={() => navigate("para-cerrar")}>Completar en Para cerrar</button>
        </div>
      )}
      {detalle.length > 0 ? (
        <details className="group">
          <summary className="inline-flex cursor-pointer list-none items-center gap-2 rounded-[6px] border border-line-strong px-3 py-1.5 text-[13px] font-medium select-none hover:bg-bg [&::-webkit-details-marker]:hidden">
            <span className="group-open:hidden">Ver quiénes compraron · {detalle.length === 1 ? "1 venta" : `${detalle.length} ventas`}</span>
            <span className="hidden group-open:inline">Ocultar {detalle.length === 1 ? "la venta" : "las ventas"}</span>
          </summary>
          <div className="mt-2 overflow-x-auto">
            <table className="w-full min-w-[520px] text-left text-[13px]">
              <thead className="text-[12px] font-medium text-text2">
                <tr><th className="py-2">Cliente</th><th>Factura</th><th className="pr-4 text-right">Monto</th><th>Registró</th><th>Atendió</th></tr>
              </thead>
              <tbody>
                {detalle.map((r) => (
                  <tr key={r.ticketId} className="cursor-pointer border-t border-line hover:bg-bg" onClick={() => navigate(`ticket/${r.ticketId}`)}>
                    <td className="py-2 pr-3"><NombreCliente nombre={r.nombre} telefono={r.telefono} enFila sinNombre={`Ticket ${r.ticketId}`} className="font-medium" /></td>
                    <td className={`${mono} pr-3 text-[12px] whitespace-nowrap`}>
                      {r.facturas.map((f) => <div key={f.numero}>{f.numero} · {diaCorto(f.dia)}</div>)}
                    </td>
                    <td className={`${mono} pr-4 text-right whitespace-nowrap`}>{money(r.total)}</td>
                    <td className="pr-3 whitespace-nowrap">{[...new Set(r.facturas.map((f) => f.vendedor))].join(" · ")}</td>
                    <td className="pr-3">{asesorDe?.get(r.ticketId) ?? GRUPOS.find((g) => g.clave === r.grupo)?.nombre ?? "Bot"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      ) : (
        <p className="text-[13px] text-text2">Ningún chat terminó en una venta registrada {enElPeriodo} todavía.</p>
      )}
      <ComoSeCuenta>
        <p>Una venta cuenta cuando alguien la registra con su número de factura y el monto pagado: el asesor al cerrar el ticket como ganado en el panel, o el vendedor en /venta con el número del cliente que escribió al bot. Si el ticket tiene varias facturas, se suman. «Sin IVA» es el monto sin el IVA. El día y la hora son los del registro.</p>
        <p>{SIN_SISTEMA_CONTABLE.replace(/\.$/, "")}: ahí se van a ver las llantas de cada factura y las ventas que nadie registró.</p>
      </ComoSeCuenta>
    </Bloque>
  );
}

/** Quién atendió las ventas: una barra partida en tres y la cifra de cada parte. */
function Grupos({ grupos, n }: { grupos: MetricasComprobables["ventas"]["grupos"]; n: number }) {
  return (
    <div className="flex flex-col gap-2.5">
      <div className="flex h-3 overflow-hidden rounded-[3px] bg-black/[.06]" role="img" aria-label={GRUPOS.map((g) => `${g.nombre}: ${grupos[g.clave].n}`).join(", ")}>
        {n > 0 && GRUPOS.map((g) => <div key={g.clave} style={{ width: `${(grupos[g.clave].n / n) * 100}%`, background: g.tinta }} />)}
      </div>
      <div className="grid grid-cols-[minmax(110px,auto)_minmax(0,1fr)] gap-x-4 gap-y-2 text-[13px]">
        {GRUPOS.map((g) => (
          <Campo key={g.clave} etiqueta={g.nombre}>
            <span className="inline-block size-2.5 translate-y-[1px] rounded-[2px]" style={{ background: g.tinta }} aria-hidden />{" "}
            <span className={mono}>{grupos[g.clave].n} · {money(grupos[g.clave].conIva)}</span>{" "}
            <span className="text-text2">{g.nota}</span>
          </Campo>
        ))}
      </div>
    </div>
  );
}

/* ── Ventas por asesor y detalle para comisiones (checklist v3) ────────── */

/** ticket → a quién se le cuenta; `null` mientras el reparto no llegó (se usa lo de antes). */
function asesorPorTicket(reparto: VentasPorAsesor | null | undefined): Map<number, string> | null {
  if (!reparto?.disponible) return null;
  return new Map(reparto.detalle.filter((f) => f.celularEnFactura).map((f) => [f.ticketId, f.asesor]));
}

function VerElReparto() {
  return <p className="text-[13px] text-text2">A quién se le cuenta cada una está en «Ventas por asesor».</p>;
}

const NOTA_DE_QUIEN: Record<QuienVendio, string> = {
  asesor: "escribió desde su perfil antes de la factura",
  celular: "se escribió desde el celular, sin nombre: no comisiona",
  admin: "se escribió con la clave de administrador, sin usuario: no comisiona",
  bot: "nadie del equipo escribió antes de la factura",
};

/** Los asesores en el rojo de la casa, de más a menos; lo que no comisiona, en gris. */
function tintaDe(quien: QuienVendio, puesto: number): string {
  if (quien === "bot") return "rgba(0,0,0,.14)";
  if (quien !== "asesor") return "rgba(0,0,0,.32)";
  return `rgba(180,69,58,${Math.max(0.3, 1 - puesto * 0.22)})`;
}

/**
 * A quién se le cuenta cada venta comprobada (R-28, R-29) y el detalle con el
 * que se paga la comisión (R-30). El total es el mismo de «Ventas comprobadas»:
 * acá solo cambia el reparto. Una venta es del asesor que escribió desde su
 * perfil aunque haya sido una sola vez; sin celular en la factura, no cuenta.
 */
export function VentasPorAsesorBloque({ reparto, error, cargando, enElPeriodo, onDescargar }: {
  reparto: VentasPorAsesor | null;
  error: string | null;
  cargando: boolean;
  enElPeriodo: string;
  /** Baja el CSV del período que se está mirando. */
  onDescargar: () => Promise<void>;
}) {
  const [bajando, setBajando] = useState(false);
  const [falloAlBajar, setFalloAlBajar] = useState<string | null>(null);
  const registro = reparto?.fuente === "registro";
  const columnaCelular = registro ? "Factura registrada" : "Celular en factura";

  let cuerpo: ReactNode;
  if (!reparto) cuerpo = error && !cargando ? <p className="text-[13px] text-signal">No se pudo cargar el reparto: {error}</p> : <Cargando />;
  else if (!reparto.disponible) cuerpo = <p className="text-[13px] text-text2">Leyendo facturas…</p>;
  else {
    const { total, porAsesor, detalle, sinComprobar } = reparto;
    const comisionan = detalle.filter((f) => f.cuenta);
    const montoQueCuenta = comisionan.reduce((s, f) => s + (f.venta ?? 0), 0);
    let puesto = 0;
    const filas = porAsesor.map((g) => ({ ...g, tinta: tintaDe(g.quien, g.quien === "asesor" ? puesto++ : 0) }));
    const descargar = async () => {
      setBajando(true);
      setFalloAlBajar(null);
      try { await onDescargar(); } catch (e) { setFalloAlBajar(e instanceof Error ? e.message : "No se pudo descargar"); } finally { setBajando(false); }
    };
    cuerpo = (
      <>
        <Cifra valor={`${num(comisionan.length)} de ${num(total.ventas)}`}>
          {total.ventas === 1 ? "venta" : "ventas"} {enElPeriodo} {comisionan.length === 1 ? "cuenta" : "cuentan"} para un asesor · <span className={mono}>{money(montoQueCuenta)}</span> de <span className={mono}>{money(total.monto)}</span>
        </Cifra>
        <div className="flex flex-col gap-2.5" data-testid="ventas-por-asesor">
          <div className="flex h-3 overflow-hidden rounded-[3px] bg-black/[.06]" role="img" aria-label={filas.map((g) => `${g.nombre}: ${g.ventas}`).join(", ")}>
            {total.ventas > 0 && filas.map((g) => <div key={`${g.quien}:${g.nombre}`} style={{ width: `${(g.ventas / total.ventas) * 100}%`, background: g.tinta }} />)}
          </div>
          <div className="grid grid-cols-[minmax(110px,auto)_minmax(0,1fr)] gap-x-4 gap-y-2 text-[13px]">
            {filas.map((g) => (
              <Campo key={`${g.quien}:${g.nombre}`} etiqueta={g.nombre}>
                <span className="inline-block size-2.5 translate-y-[1px] rounded-[2px]" style={{ background: g.tinta }} aria-hidden />{" "}
                <span className={mono}>{g.ventas} · {money(g.monto)}</span>{" "}
                <span className="text-text2">{NOTA_DE_QUIEN[g.quien]}</span>
              </Campo>
            ))}
          </div>
        </div>
        {sinComprobar.ventas > 0 && (
          <Aviso>
            {sinComprobar.ventas === 1 ? "Hay 1 venta marcada como ganada" : `Hay ${sinComprobar.ventas} ventas marcadas como ganadas`} {enElPeriodo} que no {sinComprobar.ventas === 1 ? "cuenta" : "cuentan"}:{" "}
            {registro ? "falta registrar la factura." : "la factura no trae el celular del cliente."}{reparto.conComisiones ? ` ${sinComprobar.ventas === 1 ? "Está" : "Están"} en el detalle, como «Falta».` : ""}
          </Aviso>
        )}
        {/* El botón va arriba a la derecha, en la línea del título del detalle: abierto o cerrado, se ve. */}
        {reparto.conComisiones && <div className="relative">
          <details className="group min-w-0" data-testid="detalle-comisiones">
            <summary className="inline-flex cursor-pointer list-none items-center gap-2 rounded-[6px] border border-line-strong px-3 py-1.5 text-[13px] font-medium select-none hover:bg-bg [&::-webkit-details-marker]:hidden">
              <span className="group-open:hidden">Detalle para comisiones · {detalle.length === 1 ? "1 venta" : `${detalle.length} ventas`}</span>
              <span className="hidden group-open:inline">Ocultar el detalle</span>
            </summary>
            {detalle.length > 0 ? (
              <div className="mt-2 overflow-x-auto">
                <table className="w-full min-w-[640px] text-left text-[13px]">
                  <thead className="text-[12px] font-medium text-text2">
                    <tr><th className="py-2 pr-3">Cliente</th><th className="pr-3">{columnaCelular}</th><th className="pr-3">Qué hizo</th><th className="pr-3">Asesor</th><th className="pr-4 text-right">Venta</th><th>Comisión</th></tr>
                  </thead>
                  <tbody>
                    {detalle.map((f) => (
                      <tr key={f.ticketId} className="cursor-pointer border-t border-line hover:bg-bg" onClick={() => navigate(`ticket/${f.ticketId}`)}>
                        <td className="py-2 pr-3"><NombreCliente nombre={f.cliente} telefono={f.telefono} enFila className="font-medium" /></td>
                        <td className={`pr-3 whitespace-nowrap ${f.celularEnFactura ? "" : "font-medium text-warn"}`}>{f.celularEnFactura ? "Sí" : "Falta"}</td>
                        <td className="pr-3">{f.queHizo ?? <span className="text-text2">—</span>}</td>
                        <td className="pr-3">{f.asesor}</td>
                        <td className={`${mono} pr-4 text-right whitespace-nowrap`}>{f.venta == null ? <span className="text-text2">sin monto</span> : money(f.venta)}</td>
                        <td className="min-w-[130px] py-1.5">
                          <span className={f.cuenta ? "font-medium" : "text-text2"}>{f.cuenta ? "Cuenta" : "No cuenta"}</span>
                          {!f.cuenta && f.motivo && <div className="text-[12px] text-text2">{f.motivo}</div>}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="mt-2 text-[13px] text-text2">Ninguna venta {enElPeriodo} todavía.</p>
            )}
          </details>
          <button
            type="button"
            onClick={() => void descargar()}
            disabled={bajando}
            className="absolute top-0 right-0 inline-flex items-center rounded-[6px] border border-line-strong bg-surface px-3 py-1.5 text-[13px] font-medium hover:bg-bg disabled:opacity-60"
          >
            {bajando ? "Descargando…" : reparto.periodo.todos ? "Descargar todo" : "Descargar mes"}
          </button>
          {falloAlBajar && <p className="mt-1.5 text-[12px] text-signal">{falloAlBajar}</p>}
        </div>}
        <ComoSeCuenta>
          <p>La venta se le cuenta al último asesor que le escribió al cliente desde su perfil del panel antes de la factura, aunque haya escrito una sola vez. Lo que se escribe desde el celular del local no tiene nombre y no le comisiona a nadie. Si nadie escribió, es «Bot solo».</p>
          <p>{registro
            ? "Solo cuentan las ventas registradas con su número de factura y el monto pagado."
            : "Solo cuentan las ventas cuya factura trae el celular con el que el cliente escribió: sin el celular en la factura no hay cómo comprobar que es el mismo cliente."}</p>
          <p>«Necesita asesor»: el cliente pidió un asesor antes de que le escribiera. «Reactivación»: el asesor escribió con la ventana de 24 h cerrada (plantilla) o más de 30 días después de la cotización. Lo demás es «Seguimiento».</p>
        </ComoSeCuenta>
      </>
    );
  }

  return <Bloque titulo="Ventas por asesor" nota="a quién se le cuenta cada venta comprobada">{cuerpo}</Bloque>;
}

/* ── Bloque 2 · Parte de las llantas de la tienda ──────────────────────── */

export function ParteDeLaTiendaBloque({ c, estado, enElPeriodo }: { c: MetricasComprobables | undefined; estado: EstadoComprobables; enElPeriodo: string }) {
  if (estado !== "listo" || !c) {
    return <Bloque titulo="De las llantas que vende la tienda, cuántas vienen del bot" nota="facturas con llantas"><SinDatos estado={estado} /></Bloque>;
  }
  if (esRegistro(c)) {
    return (
      <Bloque titulo="De las llantas que vende la tienda, cuántas vienen del bot" nota="facturas con llantas">
        <p className="text-[13px] text-text2">{SIN_SISTEMA_CONTABLE} Para esto hay que ver todas las facturas de la tienda, no solo las de los chats.</p>
      </Bloque>
    );
  }
  const { periodo, semanas } = c.participacion;
  const suma = (filtro: (s: (typeof semanas)[number]) => boolean) => semanas.filter(filtro).reduce(
    (t, s) => ({ semanas: t.semanas + 1, tienda: t.tienda + s.llantasTienda, bot: t.bot + s.delBot }),
    { semanas: 0, tienda: 0, bot: 0 },
  );
  const con = suma((s) => s.anuncios === "si");
  const sin = suma((s) => s.anuncios === "no");
  const ultima = semanas[semanas.length - 1];

  return (
    <Bloque titulo="De las llantas que vende la tienda, cuántas vienen del bot" nota="facturas con llantas de toda la tienda · últimas 12 semanas">
      <Cifra valor={periodo.llantasTienda > 0 ? `${dec(periodo.pct)} %` : "—"}>
        {num(periodo.delBot)} de {num(periodo.llantasTienda)} facturas con llantas {enElPeriodo} salieron de un chat del bot
      </Cifra>
      <Leyenda items={[
        { muestra: <span className="inline-block size-2.5 rounded-[2px] bg-[#d9d6cf]" />, texto: "facturas con llantas de la tienda" },
        { muestra: <span className="inline-block size-2.5 rounded-[2px] bg-signal" />, texto: "las que vinieron del bot" },
        { muestra: <span className="inline-block h-[3px] w-3 bg-ok" />, texto: "semana con anuncios" },
      ]} />
      <BarrasDeParte
        unidad="facturas" etiqueta="Facturas de llantas de la tienda por semana, la parte del bot y si hubo anuncios"
        data={semanas.map((s) => ({
          x: diaCorto(s.lunes), total: s.llantasTienda, parte: s.delBot, marca: s.anuncios, encima: s.delBot > 0 ? String(s.delBot) : undefined,
          // «Sin dato» no es un estado: la semana es de antes de que el bot guardara el anuncio y no se dice nada.
          detalle: `Semana del ${diaCorto(s.lunes)}: ${s.delBot} de ${s.llantasTienda} facturas con llantas vinieron del bot${s.anuncios === "si" ? " · con anuncios" : s.anuncios === "no" ? " · sin anuncios" : ""}`,
        }))}
      />
      <Cifras>
        <Campo etiqueta="Con anuncios"><span className={mono}>{con.bot} de {con.tienda} · {pctDe(con.bot, con.tienda)}</span> <span className="text-text2">en {con.semanas} {con.semanas === 1 ? "semana" : "semanas"}</span></Campo>
        <Campo etiqueta="Sin anuncios"><span className={mono}>{sin.bot} de {sin.tienda} · {pctDe(sin.bot, sin.tienda)}</span> <span className="text-text2">en {sin.semanas} {sin.semanas === 1 ? "semana" : "semanas"}</span></Campo>
        {ultima && <Campo etiqueta="Esta semana"><span className={mono}>{ultima.delBot} de {ultima.llantasTienda}</span> <span className="text-text2">desde el lunes {diaCorto(ultima.lunes)} · {num(ultima.chats)} chats</span></Campo>}
      </Cifras>
      <ComoSeCuenta><p>Este gráfico siempre muestra las últimas 12 semanas, aunque arriba se elija otro mes. Una semana cuenta como «con anuncios» si tuvo al menos 10 chats y el 30 % o más llegó desde un anuncio de Meta. Que una semana con anuncios venda más no prueba que haya sido por los anuncios.</p></ComoSeCuenta>
    </Bloque>
  );
}

function Leyenda({ items }: { items: Array<{ muestra: ReactNode; texto: string }> }) {
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1 text-[12px] text-text2">
      {items.map((it) => <li key={it.texto} className="flex items-center gap-1.5">{it.muestra}{it.texto}</li>)}
    </ul>
  );
}

/* ── Bloque 3 · Del chat a la factura ──────────────────────────────────── */

export function DelChatALaFacturaBloque({ c, estado, periodoTexto }: { c: MetricasComprobables | undefined; estado: EstadoComprobables; periodoTexto: string }) {
  if (estado !== "listo" || !c) {
    return <Bloque titulo="Del chat a la factura" nota="chats del período"><SinDatos estado={estado} /></Bloque>;
  }
  const e = c.embudo;
  const { conDia, sinDia } = e.porDia;
  return (
    <Bloque titulo="Del chat a la factura" nota={`chats que empezaron ${periodoTexto}, aunque hayan comprado después`}>
      <FunnelChart pasos={[
        { label: "Chats", valor: e.chats },
        { label: "Con medida", valor: e.conMedida },
        { label: "Cotizados", valor: e.cotizados },
        { label: "Día de visita", valor: e.conDiaDeVisita },
        { label: "Compraron", valor: e.compraron },
      ]} />
      {!e.madura && (
        <Aviso>
          Este número todavía va a subir: hay chats de menos de 14 días{c.rezago.medianaDias != null ? `, y la mitad de los clientes tarda más de ${dec(c.rezago.medianaDias)} ${c.rezago.medianaDias === 1 ? "día" : "días"} en comprar` : ""}.
        </Aviso>
      )}
      <Cifras>
        <Campo etiqueta="Con día de visita"><span className={mono}>{conDia.compraron} de {num(conDia.chats)} compraron · {pctDe(conDia.compraron, conDia.chats)}</span></Campo>
        <Campo etiqueta="Sin día de visita"><span className={mono}>{sinDia.compraron} de {num(sinDia.chats)} compraron · {pctDe(sinDia.compraron, sinDia.chats)}</span></Campo>
      </Cifras>
      <ComoSeCuenta><p>Cada paso sale de un dato guardado, no de una estimación: la medida anotada en la ficha, una cotización enviada, un día de visita acordado y {esRegistro(c) ? "una venta registrada con su número de factura" : "una factura en Contífico"}.</p></ComoSeCuenta>
    </Bloque>
  );
}

/* ── Bloque 4 · Cuánto tardan en comprar ───────────────────────────────── */

export function CuantoTardanBloque({ c, estado }: { c: MetricasComprobables | undefined; estado: EstadoComprobables }) {
  if (estado !== "listo" || !c) {
    return <Bloque titulo="Cuánto tardan en comprar" nota="del primer mensaje a la factura"><SinDatos estado={estado} /></Bloque>;
  }
  const r = c.rezago;
  const en = (dias: number) => r.acumulado.find((a) => a.dias === dias)?.pct;
  const unDia = en(1);
  const semana = en(7);
  return (
    <Bloque titulo="Cuánto tardan en comprar" nota="todas las ventas desde el inicio · no cambia con el mes">
      {r.n === 0 || r.medianaDias == null ? (
        <p className="text-[13px] text-text2">Sin ventas comprobadas todavía.</p>
      ) : (
        <>
          <Cifra valor={`${dec(r.medianaDias)} ${r.medianaDias === 1 ? "día" : "días"}`}>
            la mitad de las {num(r.n)} ventas se facturó en este tiempo o menos, contando desde el primer mensaje
          </Cifra>
          <LineChart
            alto={200} unidad="% de las ventas" fmt={(v) => `${Math.round(v)} %`} etiqueta="Porcentaje de ventas facturadas hasta cada día desde el primer mensaje"
            data={r.acumulado.map((a) => ({ x: `≤${a.dias} d`, y: a.pct }))}
          />
          <Cifras>
            {unDia != null && <Campo etiqueta="En un día o menos"><span className={mono}>{dec(unDia)} %</span></Campo>}
            {semana != null && <Campo etiqueta="En una semana o menos"><span className={mono}>{dec(semana)} %</span></Campo>}
            <Campo etiqueta="Ventas esperadas en 14 días">
              <span className={mono}>~{Math.round(r.porLlegar.esperado)}</span> <span className="text-text2">(entre {num(r.porLlegar.bajo)} y {num(r.porLlegar.alto)}), de los {num(r.porLlegar.chatsVivos)} chats abiertos que aún no compran</span>
            </Campo>
          </Cifras>
          <ComoSeCuenta><p>Calculado con {ventasN(r.n)}{esRegistro(c) ? ", contando hasta el día en que se registró la factura" : ""}. Las ventas esperadas son una estimación: se basa en cuántos chats viejos terminaron comprando y en cuánto suelen tardar. Es un rango, no una promesa.</p></ComoSeCuenta>
        </>
      )}
    </Bloque>
  );
}

/* ── Bloque 5 · Cuándo escriben (General) y cuándo se factura (Ventas) ── */

/** Con menos de 40 ventas el reparto por franja y día todavía puede darse vuelta. */
function avisoMuestra(k: MetricasComprobables["cuando"]) {
  return k.suficiente ? undefined : <ChipAviso>{ventasN(k.ventasTotales)}: todavía pocas para confiar en el patrón</ChipAviso>;
}

const porDiaLunADom = <T extends { dia: number }>(xs: T[]) => LUN_A_DOM.map((d) => xs.find((x) => x.dia === d)).filter((x): x is T => !!x);

/**
 * Chats y ventas por la hora y el día del primer mensaje: la barra es cuántos
 * escriben; el número encima, cuántos de esos compraron. Una franja con
 * cientos de chats y cero ventas (la noche, el sábado) es justo lo que hay que ver.
 */
export function CuandoEscribenBloque({ c, estado }: { c: MetricasComprobables | undefined; estado: EstadoComprobables }) {
  if (estado !== "listo" || !c) {
    return <Bloque titulo="Cuándo escriben" nota="hora de Quito"><SinDatos estado={estado} /></Bloque>;
  }
  const k = c.cuando;
  const sinVentas = k.escribenPorFranja.filter((f) => f.ventas === 0 && f.chats > 0);
  const sabado = k.escribenPorDia.find((d) => d.dia === 6);
  // La barra alta engaña: la tarde recibe más chats y compra menos. La tasa
  // (ventas por chat) es lo que decide qué horas y días pautar (Manuel, 23-oct).
  const tasa = (ventas: number, chats: number) => (chats > 0 ? ventas / chats : 0);
  const mejor = <T extends { ventas: number; chats: number }>(xs: T[]) =>
    xs.filter((x) => x.chats >= 30 && x.ventas > 0).reduce<T | null>((m, x) => (tasa(x.ventas, x.chats) > tasa(m?.ventas ?? 0, m?.chats ?? 1) ? x : m), null);
  const mejorFranja = mejor(k.escribenPorFranja);
  const mejorDia = mejor(k.escribenPorDia);
  return (
    <Bloque titulo="Cuándo escriben" nota={avisoMuestra(k) ?? `desde el inicio · ${ventasN(k.ventasTotales)}`}>
      {/* Lado a lado: el bloque ocupa el ancho entero, igual que «Cuándo se factura». */}
      <div className="grid gap-x-6 gap-y-4 lg:grid-cols-2">
        <div className="flex min-w-0 flex-col gap-1.5">
          <h3 className="text-[13px] font-medium">Por horario <span className="font-normal text-text2">· hora de Quito</span></h3>
          <BarrasDeParte
            alto={200} unidad="chats" etiqueta="Chats por franja de inicio, con las ventas comprobadas encima"
            data={k.escribenPorFranja.map((f) => ({
              x: FRANJA[f.franja].corto, total: f.chats, encima: f.ventas > 0 ? `${f.ventas} v` : "0",
              detalle: `${FRANJA[f.franja].nombre} ${FRANJA[f.franja].horas}: ${f.ventas} de ${num(f.chats)} chats compraron · ${pctDe(f.ventas, f.chats)}`,
            }))}
          />
        </div>
        <div className="flex min-w-0 flex-col gap-1.5">
          <h3 className="text-[13px] font-medium">Por día de la semana</h3>
          <BarrasDeParte
            alto={200} unidad="chats" etiqueta="Chats por día de la semana, con las ventas comprobadas encima"
            data={porDiaLunADom(k.escribenPorDia).map((d) => ({
              x: DIA_CORTO[d.dia], total: d.chats, encima: d.ventas > 0 ? `${d.ventas} v` : "0",
              detalle: `${DIA[d.dia]}: ${d.ventas} de ${num(d.chats)} chats compraron · ${pctDe(d.ventas, d.chats)}`,
            }))}
          />
        </div>
      </div>
      {(mejorFranja || mejorDia) && (
        <Cifras>
          {mejorFranja && <Campo etiqueta="Horario que más compra"><span className={mono}>{FRANJA[mejorFranja.franja].nombre} {FRANJA[mejorFranja.franja].horas}</span> <span className="text-text2">{mejorFranja.ventas} de {num(mejorFranja.chats)} chats compraron · {pctDe(mejorFranja.ventas, mejorFranja.chats)}</span></Campo>}
          {mejorDia && <Campo etiqueta="Día que más compra"><span className={mono}>{DIA[mejorDia.dia]}</span> <span className="text-text2">{mejorDia.ventas} de {num(mejorDia.chats)} chats compraron · {pctDe(mejorDia.ventas, mejorDia.chats)}</span></Campo>}
        </Cifras>
      )}
      {/* El hallazgo queda a la vista; lo que explica cómo leer el gráfico, plegado. */}
      {(sinVentas.length > 0 || (sabado && sabado.chats > 0 && sabado.ventas === 0)) && (
        <p className="max-w-[75ch] text-[13px] leading-relaxed">
          {sinVentas.length > 0 && `${sinVentas.map((f) => `${FRANJA[f.franja].nombre} (${FRANJA[f.franja].horas}): ${num(f.chats)} chats y ninguno compró`).join("; ")}.`}
          {sabado && sabado.chats > 0 && sabado.ventas === 0 && ` Sábado: ${num(sabado.chats)} chats y ninguno compró.`}
        </p>
      )}
      <ComoSeCuenta><p>Cada barra es cuántos chats empezaron en ese horario o día. El número de encima («10 v») es cuántos de esos compraron. La barra más alta no es la mejor: lo que importa es qué porcentaje compra, y eso está abajo y al pasar el cursor.</p></ComoSeCuenta>
    </Bloque>
  );
}

/**
 * A qué hora y qué día se emiten las facturas del bot, contra las de toda la
 * tienda, cada una en % de su propio total: 26 contra 174 no se comparan en
 * cantidades.
 */
export function CuandoSeFacturaBloque({ c, estado }: { c: MetricasComprobables | undefined; estado: EstadoComprobables }) {
  if (estado !== "listo" || !c) {
    return <Bloque titulo="Cuándo se factura" nota="hora de Quito"><SinDatos estado={estado} /></Bloque>;
  }
  const k = c.cuando;
  if (esRegistro(c)) return <CuandoSeRegistraBloque k={k} />;
  // El bot se mide sobre sus ventas (el contrato trae el total); la tienda, sobre
  // la serie de cada gráfico, por si una factura sin hora cae en una y no en otra.
  const botTotal = k.ventasTotales;
  const tiendaTotal = k.facturanPorFranja.reduce((t, f) => t + f.tienda, 0);
  const tiendaDia = k.facturanPorDia.reduce((t, d) => t + d.tienda, 0);
  const p = (n: number, t: number) => (t > 0 ? Math.round((n / t) * 1000) / 10 : 0);
  const picoBot = k.facturanPorFranja.reduce<(typeof k.facturanPorFranja)[number] | null>((m, f) => (f.bot > (m?.bot ?? 0) ? f : m), null);
  const fmtPct = (v: number) => `${Math.round(v)} %`;
  return (
    <Bloque titulo="Cuándo se factura" nota={avisoMuestra(k) ?? `desde el inicio · ${ventasN(k.ventasTotales)}`}>
      <div className="grid gap-x-6 gap-y-4 lg:grid-cols-2">
        <div className="flex min-w-0 flex-col gap-1.5">
          <h3 className="text-[13px] font-medium">Por horario <span className="font-normal text-text2">· % de facturas con llantas</span></h3>
          <BarrasPareadas
            unidad="% de facturas" fmt={fmtPct} etiqueta="Facturas por franja horaria: porcentaje del bot contra porcentaje de la tienda"
            data={k.facturanPorFranja.map((f) => ({
              x: FRANJA[f.franja].corto, a: p(f.bot, botTotal), b: p(f.tienda, tiendaTotal),
              detalle: `bot ${f.bot} de ${botTotal} · tienda ${f.tienda} de ${tiendaTotal}`,
            }))}
          />
        </div>
        <div className="flex min-w-0 flex-col gap-1.5">
          <h3 className="text-[13px] font-medium">Por día de la semana <span className="font-normal text-text2">· % de facturas con llantas</span></h3>
          <BarrasPareadas
            unidad="% de facturas" fmt={fmtPct} etiqueta="Facturas por día de la semana: porcentaje del bot contra porcentaje de la tienda"
            data={porDiaLunADom(k.facturanPorDia).map((d) => ({
              x: DIA_CORTO[d.dia], a: p(d.bot, botTotal), b: p(d.tienda, tiendaDia),
              detalle: `bot ${d.bot} de ${botTotal} · tienda ${d.tienda} de ${tiendaDia}`,
            }))}
          />
        </div>
      </div>
      <Leyenda items={[
        { muestra: <span className="inline-block size-2.5 rounded-[2px] bg-signal" />, texto: `Bot (${num(botTotal)} facturas)` },
        { muestra: <span className="inline-block size-2.5 rounded-[2px] bg-[#d9d6cf]" />, texto: `Tienda (${num(tiendaTotal)} facturas con llantas, incluidas las del bot)` },
      ]} />
      <Cifras>
        {picoBot && <Campo etiqueta="Cuándo factura más el bot"><span className={mono}>{FRANJA[picoBot.franja].nombre} {FRANJA[picoBot.franja].horas}</span> <span className="text-text2">{picoBot.bot} de {botTotal} facturas del bot · {pctDe(picoBot.bot, botTotal)}</span></Campo>}
        {picoBot && <Campo etiqueta="La tienda en ese horario"><span className={mono}>{pctDe(k.facturanPorFranja.find((f) => f.franja === picoBot.franja)?.tienda ?? 0, tiendaTotal)}</span> <span className="text-text2">de sus facturas con llantas</span></Campo>}
      </Cifras>
    </Bloque>
  );
}

/**
 * «Cuándo se factura» sin sistema contable: la hora y el día en que se
 * REGISTRÓ cada venta del bot. No hay facturas de la tienda para comparar.
 */
function CuandoSeRegistraBloque({ k }: { k: MetricasComprobables["cuando"] }) {
  const total = k.ventasTotales;
  const pico = k.facturanPorFranja.reduce<(typeof k.facturanPorFranja)[number] | null>((m, f) => (f.bot > (m?.bot ?? 0) ? f : m), null);
  return (
    <Bloque titulo="Cuándo se factura" nota={avisoMuestra(k) ?? `desde el inicio · ${ventasN(total)}`}>
      <div className="grid gap-x-6 gap-y-4 lg:grid-cols-2">
        <div className="flex min-w-0 flex-col gap-1.5">
          <h3 className="text-[13px] font-medium">Por horario <span className="font-normal text-text2">· hora de Quito</span></h3>
          <BarrasDeParte
            alto={200} unidad="ventas" etiqueta="Ventas del bot por franja horaria del registro"
            data={k.facturanPorFranja.map((f) => ({
              x: FRANJA[f.franja].corto, total: f.bot, encima: String(f.bot),
              detalle: `${FRANJA[f.franja].nombre} ${FRANJA[f.franja].horas}: ${f.bot} de ${total} ventas · ${pctDe(f.bot, total)}`,
            }))}
          />
        </div>
        <div className="flex min-w-0 flex-col gap-1.5">
          <h3 className="text-[13px] font-medium">Por día de la semana</h3>
          <BarrasDeParte
            alto={200} unidad="ventas" etiqueta="Ventas del bot por día de la semana del registro"
            data={porDiaLunADom(k.facturanPorDia).map((d) => ({
              x: DIA_CORTO[d.dia], total: d.bot, encima: String(d.bot),
              detalle: `${DIA[d.dia]}: ${d.bot} de ${total} ventas · ${pctDe(d.bot, total)}`,
            }))}
          />
        </div>
      </div>
      <Cifras>
        {pico && <Campo etiqueta="Cuándo factura más el bot"><span className={mono}>{FRANJA[pico.franja].nombre} {FRANJA[pico.franja].horas}</span> <span className="text-text2">{pico.bot} de {total} ventas · {pctDe(pico.bot, total)}</span></Campo>}
        <Campo etiqueta="La tienda"><span className="text-text2">{SIN_SISTEMA_CONTABLE}</span></Campo>
      </Cifras>
      <ComoSeCuenta><p>Es la hora en que se registró la venta con su factura (en el panel o en /venta), no la hora de emisión de la factura. Siempre muestra todas las ventas desde el inicio, aunque arriba se elija otro mes.</p></ComoSeCuenta>
    </Bloque>
  );
}
