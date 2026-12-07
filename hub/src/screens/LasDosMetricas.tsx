import type { ReactNode } from "react";
import { BarrasPareadas, LineasChart } from "../components/charts";
import { NombreCliente } from "../components/cliente";
import {
  Bloque, BloquesPlegados, Cargando, Cifra, Cifras, ComoSeCuenta, FRANJA, ParteDeLaTiendaBloque, SIN_SISTEMA_CONTABLE, esRegistro,
} from "../components/comprobables";
import { etiquetaDeMes, mesCorto } from "../components/mes";
import { Sello } from "../components/sello";
import { Campo } from "../components/ui";
import { elegirMarca } from "../data/marca";
import { TODOS, type Franja, type HubMetrics, type MetricasComprobables } from "../data/types";
import { money } from "../lib/format";
import { rangoPoisson } from "../lib/poisson";
import { mesEnCurso } from "../store";
import { FilaKpis, Kpi, Seccion, deliveryLabel } from "./Dashboard";

/*
 * MÉTRICAS DE LAS DOS MARCAS (7-dic-2026).
 *
 * La misma pantalla de Métricas que tiene cada marca por dentro (`Dashboard`):
 * las mismas dos secciones, los mismos números grandes y los mismos bloques,
 * con la SUMA de las dos arriba y cada marca en su color (la propia en rojo, la
 * otra en tinta) dentro del mismo gráfico.
 *
 * Y, sobre todo, la MISMA cuenta de ventas: una venta es la que tiene factura
 * (`comprobables.ventas`), no el «ganado» marcado a mano en el tablero. Antes
 * esta pantalla sumaba los ganados, y mostraba una venta que no aparecía en
 * las Métricas de ninguna de las dos marcas (Manuel, 7-dic).
 */

export type Lado = "propia" | "hermana";
const LADOS = ["propia", "hermana"] as const;
const COLOR: Record<Lado, string> = { propia: "var(--color-signal)", hermana: "var(--color-text)" };
const FONDO: Record<Lado, string> = { propia: "bg-signal", hermana: "bg-text" };

const mono = "tnum font-mono";
const num = (n: number) => n.toLocaleString("es-EC");
const dec = (n: number) => n.toLocaleString("es-EC", { maximumFractionDigits: 1 });
const usd = (v: number) => `$${Math.round(v).toLocaleString("es-EC")}`;
const pctDe = (parte: number, total: number) => (total > 0 ? `${dec(Math.round((parte / total) * 1000) / 10)} %` : "—");
const diaCorto = (d: string) => `${Number(d.slice(8, 10))}/${Number(d.slice(5, 7))}`;
const ventasN = (n: number) => `${num(n)} ${n === 1 ? "venta" : "ventas"}`;
/** «Competimotor Online» → «Competimotor»: lo que entra en una leyenda o en un cartel. */
const corto = (nombre: string) => nombre.split(/\s+/)[0] ?? nombre;

const FRANJAS: Franja[] = ["madrugada", "manana", "mediodia", "tarde", "noche"];
const DIA = ["Domingo", "Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado"];
const DIA_CORTO = ["dom", "lun", "mar", "mié", "jue", "vie", "sáb"];
const LUN_A_DOM = [1, 2, 3, 4, 5, 6, 0];

const GRUPOS = [
  { clave: "bot", nombre: "Bot solo" },
  { clave: "bot_y_asesor", nombre: "Bot + asesor" },
  { clave: "asesor", nombre: "Asesor" },
] as const;

/** Este mes y los cinco anteriores, más «todo»: lo que se puede elegir arriba. "" = el mes en curso. */
function periodos(): { clave: string; label: string }[] {
  const [año, mes] = mesEnCurso().split("-").map(Number);
  const lista = Array.from({ length: 6 }, (_, i) => {
    const d = new Date(Date.UTC(año, mes - 1 - i, 1, 12));
    const clave = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
    return { clave: i === 0 ? "" : clave, label: mesCorto(clave) };
  });
  return [...lista, { clave: TODOS, label: "Todos" }];
}

/** El selector de mes, con la misma pinta que el de las Métricas de cada marca. */
function SelectorDePeriodo({ mes, setMes }: { mes: string; setMes: (m: string) => void }) {
  return (
    <div className="inline-flex max-w-full items-center overflow-x-auto rounded-[6px] border border-line bg-bg p-0.5" role="group" aria-label="Mes que se está mirando" data-testid="mes-las-dos">
      {periodos().map((p) => {
        const activo = p.clave === mes;
        return (
          <button
            key={p.clave} type="button" onClick={() => setMes(p.clave)} aria-pressed={activo} data-testid={`mes-${p.clave || "actual"}`}
            className={`flex h-[28px] shrink-0 items-center rounded-[4px] px-2.5 text-[12px] whitespace-nowrap transition-colors ${activo ? "bg-surface font-semibold text-signal shadow-[0_1px_2px_rgba(28,27,25,.08)]" : "font-medium text-text2 hover:text-text"}`}
          >{p.label}</button>
        );
      })}
    </div>
  );
}

function Punto({ lado }: { lado: Lado }) {
  return <span className={`inline-block size-2 shrink-0 rounded-full ${FONDO[lado]}`} aria-hidden />;
}

/** Cuánto de un número es de cada marca: el punto de su color, su nombre y su parte. */
function Reparto({ nombres, a, b }: { nombres: Record<Lado, string>; a: ReactNode; b: ReactNode }) {
  return (
    <span className="flex flex-wrap gap-x-3 gap-y-0.5 text-[12px]" data-testid="reparto">
      {LADOS.map((l) => (
        <span key={l} className="flex min-w-0 flex-wrap items-center gap-x-1.5">
          <Punto lado={l} />
          <span className="text-text2">{corto(nombres[l])}</span>
          <span className={`${mono} font-medium`}>{l === "propia" ? a : b}</span>
        </span>
      ))}
    </span>
  );
}

function LeyendaDeMarcas({ nombres, extra }: { nombres: Record<Lado, string>; extra?: Partial<Record<Lado, string>> }) {
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1 text-[12px] text-text2">
      {LADOS.map((l) => (
        <li key={l} className="flex items-center gap-1.5">
          <span className={`inline-block size-2.5 rounded-[2px] ${FONDO[l]}`} aria-hidden />
          {nombres[l]}{extra?.[l] ? ` · ${extra[l]}` : ""}
        </li>
      ))}
    </ul>
  );
}

/** Una barra partida en dos: la parte de cada marca, en su color. */
function BarraDeDos({ a, b, sobre, titulo }: { a: number; b: number; sobre: number; titulo?: string }) {
  return (
    <span className="flex h-5 overflow-hidden rounded-[3px] bg-black/[.06]" title={titulo}>
      <span className="h-full bg-signal" style={{ width: `${sobre > 0 ? (a / sobre) * 100 : 0}%` }} />
      <span className="h-full bg-text" style={{ width: `${sobre > 0 ? (b / sobre) * 100 : 0}%` }} />
    </span>
  );
}

const SIN = <span className="text-text2">—</span>;

export function MetricasDeLasDos({ nombres, a, b, cargando, mes, setMes, verPlata }: {
  nombres: Record<Lado, string>;
  /** Las métricas de cada marca; `null` si esa marca no contestó o no las devolvió. */
  a: HubMetrics | null;
  b: HubMetrics | null;
  cargando: boolean;
  mes: string;
  setMes: (m: string) => void;
  verPlata: boolean;
}) {
  const m: Record<Lado, HubMetrics | null> = { propia: a, hermana: b };
  const c: Record<Lado, MetricasComprobables | null> = {
    propia: a?.comprobables?.disponible ? a.comprobables : null,
    hermana: b?.comprobables?.disponible ? b.comprobables : null,
  };
  const hayM = Boolean(a || b);
  const hayC = Boolean(c.propia || c.hermana);
  const esperando = cargando && !hayM;

  const clave = mes || mesEnCurso();
  const todos = mes === TODOS;
  const esElMesEnCurso = clave === mesEnCurso();
  const nombreDelMes = etiquetaDeMes(clave);
  const enElPeriodo = todos ? "en todo el histórico" : `en ${nombreDelMes}`;

  /** La suma de las dos de algo de las métricas, y lo de cada una. */
  const deM = (f: (x: HubMetrics) => number | null | undefined) => {
    const x = a ? f(a) ?? 0 : 0, y = b ? f(b) ?? 0 : 0;
    return { a: x, b: y, total: x + y };
  };
  /** Lo mismo, de lo que se comprueba con factura. */
  const deC = (f: (x: MetricasComprobables) => number) => {
    const x = c.propia ? f(c.propia) : 0, y = c.hermana ? f(c.hermana) : 0;
    return { a: x, b: y, total: x + y };
  };
  const plata = (v: number) => (verPlata ? money(v) : "—");
  const plataCorta = (v: number) => (verPlata ? usd(v) : "—");
  const guion = (v: ReactNode) => (hayM ? v : SIN);
  const comprobado = (v: ReactNode) => (hayC ? v : SIN);
  const reparto = (x: { a: number; b: number }, fmt: (v: number) => string = num) =>
    <Reparto nombres={nombres} a={m.propia ? fmt(x.a) : "—"} b={m.hermana ? fmt(x.b) : "—"} />;

  // ── Ventas ──
  const ventas = deC((k) => k.ventas.n);
  const conIva = deC((k) => k.ventas.conIva);
  const sinIva = deC((k) => k.ventas.sinIva);
  const esperadas = deC((k) => k.rezago.porLlegar.esperado);
  const esperadasBajo = deC((k) => k.rezago.porLlegar.bajo);
  const esperadasAlto = deC((k) => k.rezago.porLlegar.alto);
  const chatsVivos = deC((k) => k.rezago.porLlegar.chatsVivos);
  const todasRegistro = LADOS.every((l) => !c[l] || esRegistro(c[l]!));
  const tienda = deC((k) => (esRegistro(k) ? 0 : k.participacion.periodo.llantasTienda));
  const delBot = deC((k) => (esRegistro(k) ? 0 : k.participacion.periodo.delBot));
  // «Ganados» del tablero que no tienen factura: no son ventas, pero alguien los marcó.
  const sinFactura = deM((x) => x.summary.ganadosSinRegistrar);

  // ── General ──
  const conversaciones = deM((x) => x.summary.conversaciones);
  const cotizaciones = deM((x) => x.summary.cotizaciones);
  const cotizado = deM((x) => x.summary.cotizado);
  const enJuego = deM((x) => x.summary.enJuego);
  const conDia = deC((k) => k.embudo.conDiaDeVisita);
  const chatsDelPeriodo = deC((k) => k.embudo.chats);
  const respuestas = LADOS.map((l) => m[l]?.summary.primeraRespuestaSegundos).filter((x): x is number => typeof x === "number" && x > 0);
  const respuesta = respuestas.length ? respuestas.reduce((t, x) => t + x, 0) / respuestas.length : null;
  const seg = (l: Lado) => { const v = m[l]?.summary.primeraRespuestaSegundos; return v ? `${Math.round(v)} s` : "—"; };

  const dias = [...new Set(LADOS.flatMap((l) => (m[l]?.daily ?? []).map((d) => d.day)))].sort();
  const porDia = LADOS.filter((l) => m[l]).map((l) => ({
    nombre: corto(nombres[l]), color: COLOR[l],
    data: dias.map((dia) => {
      const fecha = new Date(`${dia}T12:00:00`);
      return { x: `${fecha.getDate()}/${fecha.getMonth() + 1}`, y: m[l]!.daily.find((d) => d.day === dia)?.value ?? 0 };
    }),
  }));

  const explicacion = todos
    ? "Todo lo que hay en la base de las dos marcas, sin recortar por mes."
    : esElMesEnCurso
      ? `Estos números son solo de ${nombreDelMes}, de las dos marcas juntas. Debajo de cada uno, cuánto es de cada marca.`
      : `Estos números son solo de ${nombreDelMes}, de las dos marcas juntas.`;

  const ir = (id: string) => () => document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });

  return (
    <BloquesPlegados.Provider value={true}>
      <div className="flex flex-col gap-3 md:gap-4" data-testid="metricas-las-dos">
        <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
          <LeyendaDeMarcas nombres={nombres} />
          <div className="flex flex-wrap items-center gap-3.5">
            <nav className="flex gap-3.5 text-[13px]" aria-label="Secciones de Métricas">
              {[["ventas", "Ventas"], ["general", "General"]].map(([id, nombre]) => (
                <button key={id} type="button" onClick={ir(id)} className="border-b border-line-strong text-text2 hover:text-signal">{nombre}</button>
              ))}
            </nav>
            <SelectorDePeriodo mes={mes} setMes={setMes} />
          </div>
        </div>
        <p className="text-[12px] text-text2">{explicacion}</p>

        {/* ── Ventas ── */}
        <Seccion id="ventas" titulo="Ventas" sub="solo ventas que tienen factura, igual que en las Métricas de cada marca" />
        <FilaKpis>
          <Kpi
            nombre="Ventas comprobadas"
            valor={comprobado(<>{num(ventas.total)}{verPlata && <span className="ml-2 text-[15px] tracking-normal whitespace-nowrap text-text2 md:text-[17px]">{usd(conIva.total)}</span>}</>)}
            reparto={<Reparto nombres={nombres} a={c.propia ? `${ventas.a}${verPlata ? ` · ${usd(conIva.a)}` : ""}` : "—"} b={c.hermana ? `${ventas.b}${verPlata ? ` · ${usd(conIva.b)}` : ""}` : "—"} />}
            nota="clientes del chat con factura · con IVA"
          />
          <Kpi
            nombre="Sin IVA" valor={comprobado(plataCorta(sinIva.total))}
            reparto={<Reparto nombres={nombres} a={c.propia ? plataCorta(sinIva.a) : "—"} b={c.hermana ? plataCorta(sinIva.b) : "—"} />}
            nota="el monto de esas mismas ventas, sin IVA"
          />
          <Kpi
            nombre="De lo que vende la tienda, vino del bot"
            valor={comprobado(!todasRegistro && tienda.total > 0 ? pctDe(delBot.total, tienda.total) : "—")}
            reparto={todasRegistro ? undefined : <Reparto nombres={nombres} a={pctDe(delBot.a, tienda.a)} b={pctDe(delBot.b, tienda.b)} />}
            nota={todasRegistro ? SIN_SISTEMA_CONTABLE : `${delBot.total} de ${tienda.total} facturas con llantas`}
          />
          <Kpi
            nombre="Ventas esperadas en 14 días"
            valor={comprobado(<>~{Math.round(esperadas.total)}<span className="ml-2 text-[15px] tracking-normal whitespace-nowrap text-text2 md:text-[17px]">entre {esperadasBajo.total} y {esperadasAlto.total}</span></>)}
            reparto={<Reparto nombres={nombres} a={c.propia ? `~${Math.round(esperadas.a)}` : "—"} b={c.hermana ? `~${Math.round(esperadas.b)}` : "—"} />}
            nota={hayC ? `de los ${num(chatsVivos.total)} chats abiertos que aún no compran` : "de los chats abiertos que aún no compran"}
          />
        </FilaKpis>

        {sinFactura.total > 0 && (
          <p className="rounded-[6px] border border-line bg-bg px-3 py-2 text-[12px] leading-relaxed text-warn" data-testid="ganados-sin-factura">
            Hay {sinFactura.total} {sinFactura.total === 1 ? "chat marcado" : "chats marcados"} como «ganado» en el tablero sin factura registrada
            {" "}({LADOS.filter((l) => (l === "propia" ? sinFactura.a : sinFactura.b) > 0).map((l) => `${corto(nombres[l])} ${l === "propia" ? sinFactura.a : sinFactura.b}`).join(" · ")}).
            {" "}No {sinFactura.total === 1 ? "cuenta" : "cuentan"} como venta hasta que se registre la factura con su monto.
          </p>
        )}

        <div className="grid gap-4 lg:grid-cols-2">
          <VentasBloque nombres={nombres} c={c} m={m} esperando={esperando} enElPeriodo={enElPeriodo} verPlata={verPlata} />
          {todasRegistro
            ? <ParteDeLaTiendaBloque c={c.propia ?? c.hermana ?? undefined} estado={esperando ? "cargando" : hayC ? "listo" : "sin_contifico"} enElPeriodo={enElPeriodo} />
            : (
              <div className="flex min-w-0 flex-col gap-3">
                {LADOS.filter((l) => c[l] && !esRegistro(c[l]!)).map((l) => (
                  <div key={l} className="flex min-w-0 flex-col gap-1.5">
                    <Sello nombre={nombres[l]} />
                    <ParteDeLaTiendaBloque c={c[l]!} estado="listo" enElPeriodo={enElPeriodo} />
                  </div>
                ))}
              </div>
            )}
          <EmbudoBloque nombres={nombres} c={c} esperando={esperando} enElPeriodo={enElPeriodo} />
          <TardanBloque nombres={nombres} c={c} esperando={esperando} />
          <div className="lg:col-span-2"><CuandoSeFacturaBloque nombres={nombres} c={c} esperando={esperando} /></div>
        </div>

        {/* ── General ── */}
        <Seccion id="general" titulo="General" sub="cuánta gente escribe y cómo la atiende el bot" />
        <FilaKpis>
          <Kpi nombre="Conversaciones" valor={guion(num(conversaciones.total))} reparto={reparto(conversaciones)} nota={`chats con algún mensaje ${enElPeriodo}`} />
          <Kpi nombre="Cotizaciones" valor={guion(num(cotizaciones.total))} reparto={reparto(cotizaciones)} nota={`enviadas ${enElPeriodo}`} />
          <Kpi
            nombre="Con día de visita" valor={comprobado(num(conDia.total))}
            reparto={<Reparto nombres={nombres} a={c.propia ? num(conDia.a) : "—"} b={c.hermana ? num(conDia.b) : "—"} />}
            nota={hayC ? `de ${num(chatsDelPeriodo.total)} chats que empezaron ${enElPeriodo}` : "chats que acordaron un día"}
          />
          <Kpi
            nombre="Respuesta del bot" valor={guion(respuesta ? `${Math.round(respuesta)} s` : "—")}
            reparto={<Reparto nombres={nombres} a={seg("propia")} b={seg("hermana")} />}
            nota="lo que suele tardar en contestar el primer mensaje · promedio de las dos"
          />
        </FilaKpis>

        <div className="grid gap-4 lg:grid-cols-3">
          <Bloque className="lg:col-span-2" titulo="Conversaciones por día" nota={todos ? "todo el histórico" : esElMesEnCurso ? `del 1 de ${nombreDelMes} a hoy` : nombreDelMes}>
            {esperando ? <Cargando /> : (
              <>
                <LeyendaDeMarcas nombres={nombres} extra={{ propia: num(conversaciones.a), hermana: num(conversaciones.b) }} />
                <div className="hidden lg:block"><LineasChart ancho={860} alto={220} series={porDia} unidad="conversaciones" etiqueta="Conversaciones por día de cada marca" /></div>
                <div className="lg:hidden"><LineasChart series={porDia} unidad="conversaciones" etiqueta="Conversaciones por día de cada marca" /></div>
              </>
            )}
          </Bloque>
          <Bloque titulo="Dinero cotizado" nota={esElMesEnCurso ? "este mes" : enElPeriodo}>
            <Cifra valor={guion(plata(cotizado.total))}>suma de las cotizaciones enviadas</Cifra>
            <BarraDeDos a={cotizado.a} b={cotizado.b} sobre={cotizado.total} />
            <Cifras>
              {LADOS.map((l) => (
                <Campo key={l} etiqueta={corto(nombres[l])}>
                  <Punto lado={l} /> <span className={mono}>{m[l] ? plata(l === "propia" ? cotizado.a : cotizado.b) : "—"}</span>
                </Campo>
              ))}
              {esElMesEnCurso && (
                <Campo etiqueta="En juego"><span className={mono}>{guion(plata(enJuego.total))}</span> <span className="text-text2">en cotizaciones que siguen abiertas</span></Campo>
              )}
            </Cifras>
          </Bloque>
        </div>

        <CuandoEscribenBloque nombres={nombres} c={c} esperando={esperando} />

        <div className="grid gap-4 lg:grid-cols-3">
          <SeguimientosBloque nombres={nombres} m={m} esperando={esperando} enElPeriodo={enElPeriodo} />
          <EntregasBloque nombres={nombres} m={m} esperando={esperando} />
          <InventarioBloque nombres={nombres} m={m} esperando={esperando} />
        </div>

        <p className="text-[12px] text-text2">
          La cuenta, la facturación y la actividad en vivo son de cada marca: se ven entrando a ella.
        </p>
      </div>
    </BloquesPlegados.Provider>
  );
}

// ── Los bloques ─────────────────────────────────────────────────────────────

type DeCada<T> = Record<Lado, T | null>;
interface PropsDeBloque { nombres: Record<Lado, string>; c: DeCada<MetricasComprobables>; esperando: boolean }

function SinVentasTodavia({ esperando }: { esperando: boolean }) {
  return esperando ? <Cargando /> : <p className="text-[13px] text-text2">Ninguna de las dos marcas devolvió sus ventas comprobadas.</p>;
}

interface VentaDeMarca {
  lado: Lado;
  ticketId: number;
  nombre: string | null;
  telefono?: string;
  facturas: { numero: string; dia: string }[];
  total: number;
  dia: string;
  grupo?: MetricasComprobables["registradas"][number]["grupo"];
}

/** Las ventas del período de una marca, vengan del registro (sin sistema contable) o de las facturas. */
function ventasDe(lado: Lado, k: MetricasComprobables | null, m: HubMetrics | null): VentaDeMarca[] {
  if (!k) return [];
  if (esRegistro(k)) {
    return k.registradas.map((r) => ({
      lado, ticketId: r.ticketId, nombre: r.nombre, telefono: r.telefono, total: r.total, dia: r.dia, grupo: r.grupo,
      facturas: r.facturas.map((f) => ({ numero: f.numero, dia: f.dia })),
    }));
  }
  return (m?.ventasConfirmadas?.detalle ?? []).map((v) => ({
    lado, ticketId: v.ticketId, nombre: v.nombre, telefono: v.telefono, total: v.total, dia: v.dia, grupo: v.grupo,
    facturas: v.facturas.map((f) => ({ numero: f.documento.slice(-6).replace(/^0+/, ""), dia: f.dia })),
  }));
}

function VentasBloque({ nombres, c, esperando, enElPeriodo, verPlata, m }: PropsDeBloque & { enElPeriodo: string; verPlata: boolean; m?: DeCada<HubMetrics> }) {
  const titulo = "Ventas comprobadas con factura";
  if (!c.propia && !c.hermana) return <Bloque titulo={titulo}><SinVentasTodavia esperando={esperando} /></Bloque>;
  const n = { a: c.propia?.ventas.n ?? 0, b: c.hermana?.ventas.n ?? 0 };
  const total = n.a + n.b;
  const iva = (l: Lado) => c[l]?.ventas.conIva ?? 0;
  const sin = (c.propia?.ventas.sinIva ?? 0) + (c.hermana?.ventas.sinIva ?? 0);
  const rango = rangoPoisson(total);
  const detalle = LADOS.flatMap((l) => ventasDe(l, c[l], m?.[l] ?? null)).sort((x, y) => y.dia.localeCompare(x.dia));
  const plata = (v: number) => (verPlata ? money(v) : "—");
  return (
    <Bloque titulo={titulo} nota="las dos marcas">
      <Cifra valor={verPlata ? `${num(total)} · ${money(iva("propia") + iva("hermana"))}` : num(total)}>
        {total === 1 ? "venta" : "ventas"} con IVA {enElPeriodo}{verPlata && <> · <span className={mono}>{money(sin)}</span> sin IVA</>}
      </Cifra>
      <p className="text-[13px] text-text2">
        Todavía son pocas ventas para sacar conclusiones. A este ritmo, un período igual podría cerrar con entre{" "}
        <span className={`${mono} text-text`}>{Math.round(rango.bajo)}</span> y <span className={`${mono} text-text`}>{Math.round(rango.alto)}</span> ventas entre las dos:
        una venta más o una menos es suerte, no una tendencia.
      </p>
      {total > 0 && <BarraDeDos a={n.a} b={n.b} sobre={total} titulo={`${nombres.propia}: ${n.a} · ${nombres.hermana}: ${n.b}`} />}
      <Cifras>
        {LADOS.map((l) => (
          <Campo key={l} etiqueta={corto(nombres[l])}>
            <Punto lado={l} />{" "}
            <span className={mono}>{c[l] ? `${c[l]!.ventas.n} · ${plata(iva(l))}` : "—"}</span>
          </Campo>
        ))}
        {GRUPOS.map((g) => {
          const x = c.propia?.ventas.grupos[g.clave].n ?? 0, y = c.hermana?.ventas.grupos[g.clave].n ?? 0;
          return (
            <Campo key={g.clave} etiqueta={g.nombre}>
              <span className={mono}>{x + y}</span> <span className="text-text2">({corto(nombres.propia)} {x} + {corto(nombres.hermana)} {y})</span>
            </Campo>
          );
        })}
      </Cifras>
      {detalle.length > 0 ? (
        <details className="group">
          <summary className="inline-flex cursor-pointer list-none items-center gap-2 rounded-[6px] border border-line-strong px-3 py-1.5 text-[13px] font-medium select-none hover:bg-bg [&::-webkit-details-marker]:hidden">
            <span className="group-open:hidden">Ver quiénes compraron · {ventasN(detalle.length)}</span>
            <span className="hidden group-open:inline">Ocultar {detalle.length === 1 ? "la venta" : "las ventas"}</span>
          </summary>
          <div className="mt-2 overflow-x-auto">
            <table className="w-full min-w-[520px] text-left text-[13px]" data-testid="ventas-las-dos">
              <thead className="text-[12px] font-medium text-text2">
                <tr><th className="py-2">Marca</th><th>Cliente</th><th>Factura</th><th className="pr-4 text-right">Monto</th><th>Atendió</th></tr>
              </thead>
              <tbody>
                {detalle.map((v) => (
                  <tr
                    key={`${v.lado}-${v.ticketId}`} className="cursor-pointer border-t border-line hover:bg-bg" data-lado={v.lado}
                    onClick={() => elegirMarca(v.lado, `#/ticket/${v.ticketId}`)}
                  >
                    <td className="py-2 pr-3"><Sello nombre={nombres[v.lado]} /></td>
                    <td className="py-2 pr-3"><NombreCliente nombre={v.nombre} telefono={v.telefono} enFila sinNombre={`Ticket ${v.ticketId}`} className="font-medium" /></td>
                    <td className={`${mono} pr-3 text-[12px] whitespace-nowrap`}>{v.facturas.map((f) => <div key={f.numero}>{f.numero} · {diaCorto(f.dia)}</div>)}</td>
                    <td className={`${mono} pr-4 text-right whitespace-nowrap`}>{plata(v.total)}</td>
                    <td className="pr-3">{GRUPOS.find((g) => g.clave === v.grupo)?.nombre ?? "Bot"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      ) : (
        <p className="text-[13px] text-text2">Ningún chat de las dos marcas terminó en una venta con factura {enElPeriodo} todavía.</p>
      )}
      <ComoSeCuenta>
        <p>Es la misma cuenta que en las Métricas de cada marca: una venta cuenta cuando tiene su factura y el monto pagado. Un chat marcado como «ganado» en el tablero sin factura no entra. Tocar una venta abre ese chat en su marca.</p>
      </ComoSeCuenta>
    </Bloque>
  );
}

function EmbudoBloque({ nombres, c, esperando, enElPeriodo }: PropsDeBloque & { enElPeriodo: string }) {
  const titulo = "Del chat a la factura";
  if (!c.propia && !c.hermana) return <Bloque titulo={titulo} nota="chats del período"><SinVentasTodavia esperando={esperando} /></Bloque>;
  const de = (f: (e: MetricasComprobables["embudo"]) => number) => ({ a: c.propia ? f(c.propia.embudo) : 0, b: c.hermana ? f(c.hermana.embudo) : 0 });
  const pasos = [
    { label: "Chats", ...de((e) => e.chats) },
    { label: "Con medida", ...de((e) => e.conMedida) },
    { label: "Cotizados", ...de((e) => e.cotizados) },
    { label: "Día de visita", ...de((e) => e.conDiaDeVisita) },
    { label: "Compraron", ...de((e) => e.compraron) },
  ];
  const mayor = Math.max(1, ...pasos.map((p) => p.a + p.b));
  const conDia = { chats: de((e) => e.porDia.conDia.chats), compraron: de((e) => e.porDia.conDia.compraron) };
  const sinDia = { chats: de((e) => e.porDia.sinDia.chats), compraron: de((e) => e.porDia.sinDia.compraron) };
  const t = (x: { a: number; b: number }) => x.a + x.b;
  const madura = LADOS.every((l) => !c[l] || c[l]!.embudo.madura);
  return (
    <Bloque titulo={titulo} nota={`chats que empezaron ${enElPeriodo}, aunque hayan comprado después`}>
      <LeyendaDeMarcas nombres={nombres} />
      <div className="flex flex-col gap-2.5" role="img" aria-label="Embudo por etapa de las dos marcas" data-testid="embudo-las-dos">
        {pasos.map((p, i) => {
          const antes = i > 0 ? pasos[i - 1].a + pasos[i - 1].b : null;
          return (
            <div key={p.label} className="grid grid-cols-[96px_minmax(0,1fr)_auto_40px] items-center gap-3 text-[13px]">
              <span className="truncate text-text2">{p.label}</span>
              <BarraDeDos a={p.a} b={p.b} sobre={mayor} titulo={`${nombres.propia}: ${p.a} · ${nombres.hermana}: ${p.b}`} />
              <span className={`${mono} text-right`}><b>{p.a + p.b}</b> <span className="text-[11px] text-text2">({p.a} + {p.b})</span></span>
              <span className={`${mono} text-right text-[11px] text-text2`}>{antes ? `${Math.round(((p.a + p.b) / Math.max(1, antes)) * 100)} %` : ""}</span>
            </div>
          );
        })}
      </div>
      {!madura && (
        <p className="rounded-[6px] border border-line bg-bg px-3 py-2 text-[12px] leading-relaxed text-warn">
          Este número todavía va a subir: hay chats de menos de 14 días.
        </p>
      )}
      <Cifras>
        <Campo etiqueta="Con día de visita"><span className={mono}>{t(conDia.compraron)} de {num(t(conDia.chats))} compraron · {pctDe(t(conDia.compraron), t(conDia.chats))}</span></Campo>
        <Campo etiqueta="Sin día de visita"><span className={mono}>{t(sinDia.compraron)} de {num(t(sinDia.chats))} compraron · {pctDe(t(sinDia.compraron), t(sinDia.chats))}</span></Campo>
      </Cifras>
      <ComoSeCuenta><p>Cada paso sale de un dato guardado, no de una estimación: la medida anotada en la ficha, una cotización enviada, un día de visita acordado y una venta con su factura. Entre paréntesis, lo de cada marca.</p></ComoSeCuenta>
    </Bloque>
  );
}

function TardanBloque({ nombres, c, esperando }: PropsDeBloque) {
  const titulo = "Cuánto tardan en comprar";
  if (!c.propia && !c.hermana) return <Bloque titulo={titulo} nota="del primer mensaje a la factura"><SinVentasTodavia esperando={esperando} /></Bloque>;
  const con = LADOS.filter((l) => c[l] && c[l]!.rezago.n > 0 && c[l]!.rezago.medianaDias != null);
  return (
    <Bloque titulo={titulo} nota="todas las ventas desde el inicio · no cambia con el mes">
      {con.length === 0 ? (
        <p className="text-[13px] text-text2">Sin ventas comprobadas todavía en ninguna de las dos.</p>
      ) : (
        <>
          <LeyendaDeMarcas nombres={nombres} extra={{ propia: c.propia ? ventasN(c.propia.rezago.n) : undefined, hermana: c.hermana ? ventasN(c.hermana.rezago.n) : undefined }} />
          <LineasChart
            alto={200} unidad="% de las ventas" fmt={(v) => `${Math.round(v)} %`} etiqueta="Porcentaje de ventas facturadas hasta cada día desde el primer mensaje, por marca"
            series={con.map((l) => ({ nombre: corto(nombres[l]), color: COLOR[l], data: c[l]!.rezago.acumulado.map((x) => ({ x: `≤${x.dias} d`, y: x.pct })) }))}
          />
          <Cifras>
            {LADOS.map((l) => {
              const r = c[l]?.rezago;
              return (
                <Campo key={l} etiqueta={corto(nombres[l])}>
                  <Punto lado={l} />{" "}
                  {r && r.n > 0 && r.medianaDias != null
                    ? <><span className={mono}>{dec(r.medianaDias)} {r.medianaDias === 1 ? "día" : "días"}</span> <span className="text-text2">la mitad de sus {ventasN(r.n)} se facturó en ese tiempo o menos</span></>
                    : <span className="text-text2">sin ventas comprobadas todavía</span>}
                </Campo>
              );
            })}
          </Cifras>
          <ComoSeCuenta><p>Cada marca con sus propias ventas, contando desde el primer mensaje hasta la factura. La mitad de una y de otra no se promedian: son clientes distintos.</p></ComoSeCuenta>
        </>
      )}
    </Bloque>
  );
}

function CuandoSeFacturaBloque({ nombres, c, esperando }: PropsDeBloque) {
  const titulo = "Cuándo se factura";
  if (!c.propia && !c.hermana) return <Bloque titulo={titulo} nota="hora de Quito"><SinVentasTodavia esperando={esperando} /></Bloque>;
  const franja = (l: Lado, f: Franja) => c[l]?.cuando.facturanPorFranja.find((x) => x.franja === f)?.bot ?? 0;
  const dia = (l: Lado, d: number) => c[l]?.cuando.facturanPorDia.find((x) => x.dia === d)?.bot ?? 0;
  const total = (l: Lado) => c[l]?.cuando.ventasTotales ?? 0;
  const A = corto(nombres.propia), B = corto(nombres.hermana);
  return (
    <Bloque titulo={titulo} nota={`desde el inicio · ${ventasN(total("propia") + total("hermana"))} entre las dos`}>
      <div className="grid gap-x-6 gap-y-4 lg:grid-cols-2">
        <div className="flex min-w-0 flex-col gap-1.5">
          <h3 className="text-[13px] font-medium">Por horario <span className="font-normal text-text2">· hora de Quito</span></h3>
          <BarrasPareadas
            colores={[COLOR.propia, COLOR.hermana]} unidad="ventas" etiqueta="Ventas por franja horaria, por marca"
            data={FRANJAS.map((f) => ({ x: FRANJA[f].corto, a: franja("propia", f), b: franja("hermana", f), detalle: `${FRANJA[f].nombre}: ${A} ${franja("propia", f)} · ${B} ${franja("hermana", f)}` }))}
          />
        </div>
        <div className="flex min-w-0 flex-col gap-1.5">
          <h3 className="text-[13px] font-medium">Por día de la semana</h3>
          <BarrasPareadas
            colores={[COLOR.propia, COLOR.hermana]} unidad="ventas" etiqueta="Ventas por día de la semana, por marca"
            data={LUN_A_DOM.map((d) => ({ x: DIA_CORTO[d], a: dia("propia", d), b: dia("hermana", d), detalle: `${DIA[d]}: ${A} ${dia("propia", d)} · ${B} ${dia("hermana", d)}` }))}
          />
        </div>
      </div>
      <LeyendaDeMarcas nombres={nombres} extra={{ propia: ventasN(total("propia")), hermana: ventasN(total("hermana")) }} />
      <ComoSeCuenta><p>Es la hora en que quedó la venta con su factura. Siempre muestra todas las ventas desde el inicio, aunque arriba se elija otro mes.</p></ComoSeCuenta>
    </Bloque>
  );
}

function CuandoEscribenBloque({ nombres, c, esperando }: PropsDeBloque) {
  const titulo = "Cuándo escriben";
  if (!c.propia && !c.hermana) return <Bloque titulo={titulo} nota="hora de Quito"><SinVentasTodavia esperando={esperando} /></Bloque>;
  const franja = (l: Lado, f: Franja) => c[l]?.cuando.escribenPorFranja.find((x) => x.franja === f) ?? { chats: 0, ventas: 0 };
  const dia = (l: Lado, d: number) => c[l]?.cuando.escribenPorDia.find((x) => x.dia === d) ?? { chats: 0, ventas: 0 };
  const A = corto(nombres.propia), B = corto(nombres.hermana);
  const cartel = (titulo: string, x: { chats: number; ventas: number }, y: { chats: number; ventas: number }) =>
    `${titulo}: ${A} ${num(x.chats)} chats, ${x.ventas} v · ${B} ${num(y.chats)} chats, ${y.ventas} v`;
  return (
    <Bloque titulo={titulo} nota="desde el inicio · chats por la hora y el día del primer mensaje">
      <div className="grid gap-x-6 gap-y-4 lg:grid-cols-2">
        <div className="flex min-w-0 flex-col gap-1.5">
          <h3 className="text-[13px] font-medium">Por horario <span className="font-normal text-text2">· hora de Quito</span></h3>
          <BarrasPareadas
            colores={[COLOR.propia, COLOR.hermana]} unidad="chats" etiqueta="Chats por franja de inicio, por marca"
            data={FRANJAS.map((f) => ({ x: FRANJA[f].corto, a: franja("propia", f).chats, b: franja("hermana", f).chats, detalle: cartel(FRANJA[f].nombre, franja("propia", f), franja("hermana", f)) }))}
          />
        </div>
        <div className="flex min-w-0 flex-col gap-1.5">
          <h3 className="text-[13px] font-medium">Por día de la semana</h3>
          <BarrasPareadas
            colores={[COLOR.propia, COLOR.hermana]} unidad="chats" etiqueta="Chats por día de la semana, por marca"
            data={LUN_A_DOM.map((d) => ({ x: DIA_CORTO[d], a: dia("propia", d).chats, b: dia("hermana", d).chats, detalle: cartel(DIA[d], dia("propia", d), dia("hermana", d)) }))}
          />
        </div>
      </div>
      <LeyendaDeMarcas nombres={nombres} />
      <ComoSeCuenta><p>Cada barra es cuántos chats de esa marca empezaron en ese horario o día. Al pasar el cursor se ve cuántos de esos compraron («v»).</p></ComoSeCuenta>
    </Bloque>
  );
}

interface PropsDeMetricas { nombres: Record<Lado, string>; m: DeCada<HubMetrics>; esperando: boolean }

/** «12 (Competimotor 9 + Mundillantas 3)». */
function Sumado({ nombres, x, y }: { nombres: Record<Lado, string>; x: number | null; y: number | null }) {
  return (
    <>
      <span className={mono}>{(x ?? 0) + (y ?? 0)}</span>{" "}
      <span className="text-text2">({corto(nombres.propia)} {x ?? "—"} + {corto(nombres.hermana)} {y ?? "—"})</span>
    </>
  );
}

function SeguimientosBloque({ nombres, m, esperando, enElPeriodo }: PropsDeMetricas & { enElPeriodo: string }) {
  const fu = { propia: m.propia?.followUps ?? null, hermana: m.hermana?.followUps ?? null };
  type Fu = NonNullable<HubMetrics["followUps"]>;
  const de = (f: (x: Fu) => number | null | undefined) => ({ x: fu.propia ? f(fu.propia) ?? 0 : null, y: fu.hermana ? f(fu.hermana) ?? 0 : null });
  const enviados = de((x) => x.sent), respondidos = de((x) => x.responded);
  const tE = (enviados.x ?? 0) + (enviados.y ?? 0), tR = (respondidos.x ?? 0) + (respondidos.y ?? 0);
  const fila = (etiqueta: string, f: (x: Fu) => number | null | undefined) => {
    const v = de(f);
    return <Campo key={etiqueta} etiqueta={etiqueta}><Sumado nombres={nombres} x={v.x} y={v.y} /></Campo>;
  };
  return (
    <Bloque titulo="Plantillas de seguimiento" nota={enElPeriodo}>
      {esperando ? <Cargando /> : !fu.propia && !fu.hermana ? <p className="text-[13px] text-text2">Sin datos todavía</p> : (
        <Cifra valor={`${tR} de ${tE}`}>respondidos · {tE ? Math.round((tR / tE) * 100) : 0} % de los enviados</Cifra>
      )}
      <Cifras>
        {fila("Enviados", (x) => x.sent)}
        {fila("Respondidos", (x) => x.responded)}
        {fila("Programados", (x) => x.scheduled)}
        {fila("Cancelados: el cliente respondió antes", (x) => x.cancelled_by_reply)}
        {fila("No salieron: se cerró la ventana de 24 h", (x) => x.missed_windows)}
        {fila("Pidieron que no les escriban", (x) => x.opt_outs)}
        {fila("Clientes molestos", (x) => x.negative)}
      </Cifras>
    </Bloque>
  );
}

function EntregasBloque({ nombres, m, esperando }: PropsDeMetricas) {
  const estados = [...new Set(LADOS.flatMap((l) => (m[l]?.deliveries ?? []).map((d) => d.status)))];
  const de = (l: Lado, estado: string) => m[l]?.deliveries.find((d) => d.status === estado)?.value ?? 0;
  const A = corto(nombres.propia), B = corto(nombres.hermana);
  return (
    <Bloque titulo="Estados de entrega" nota="lo que WhatsApp confirmó">
      {esperando ? <Cargando /> : estados.length === 0 ? <p className="text-[13px] text-text2">Sin datos todavía</p> : (
        <>
          <BarrasPareadas
            ancho={420} alto={200} colores={[COLOR.propia, COLOR.hermana]} unidad="mensajes" etiqueta="Mensajes por estado de entrega, por marca"
            data={estados.map((e) => ({ x: deliveryLabel(e), a: de("propia", e), b: de("hermana", e), detalle: `${deliveryLabel(e)}: ${A} ${num(de("propia", e))} · ${B} ${num(de("hermana", e))}` }))}
          />
          <LeyendaDeMarcas nombres={nombres} />
        </>
      )}
    </Bloque>
  );
}

function InventarioBloque({ nombres, m, esperando }: PropsDeMetricas) {
  return (
    <Bloque titulo="Inventario real" nota="el de cada marca">
      {esperando ? <Cargando /> : (
        <Cifras>
          {LADOS.map((l) => {
            const inv = m[l]?.inventory;
            return (
              <Campo key={l} etiqueta={corto(nombres[l])}>
                <Punto lado={l} />{" "}
                {inv
                  ? <><span className={mono}>{num(inv.available)} de {num(inv.total)}</span> <span className="text-text2">modelos disponibles · {inv.check} por confirmar · {inv.out} agotados · {inv.brands} marcas</span></>
                  : <span className="text-text2">sin datos</span>}
              </Campo>
            );
          })}
        </Cifras>
      )}
    </Bloque>
  );
}
