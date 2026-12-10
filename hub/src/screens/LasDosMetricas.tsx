import { useMemo, type ReactNode } from "react";
import { NombreCliente } from "../components/cliente";
import { Bloque, Cargando, Cifra, ComoSeCuenta, FRANJA } from "../components/comprobables";
import { LADOS, Punto, Sello, colorDeMarca, type Lado } from "../components/marcaColor";
import { MedidaChip } from "../components/ui";
import { elegirMarca } from "../data/marca";
import { TODOS, type Franja, type HubMetrics, type Ticket } from "../data/types";
import { money } from "../lib/format";
import { clientesEnLasDos, veredictoDeLaDiferencia } from "../lib/lasDos";
import { FilaKpis, Seccion } from "./Dashboard";
import { Embudo, type DeUnaMarca, type Estado } from "./LasDos";

/*
 * MÉTRICAS DE LAS DOS MARCAS (10-dic-2026).
 *
 * Manuel: «que el tab de métricas de las dos tenga el mismo UX que cuando vas a
 * una individual, solo que puedas ver con colores qué viene de qué, o dónde
 * aplica solo la estadística combinada».
 *
 * Tres reglas de lectura, las mismas en toda la pantalla:
 *  · el número grande es la SUMA de las dos marcas;
 *  · la barra de dos colores de abajo dice cuánto puso cada una (el color sale
 *    del nombre de la marca: `components/marca.tsx`);
 *  · lo que lleva la etiqueta «solo juntas» no existe en el panel de una marca
 *    sola: el reparto, la comparación y los clientes que escribieron a las dos.
 *
 * Las VENTAS son las mismas que en Métricas de cada marca: las comprobadas con
 * factura (`comprobables.ventas`). Antes esta pantalla contaba los tickets
 * cerrados como ganados, con o sin factura, y por eso decía «2» donde el panel
 * de Competimotor decía «0». Las registradas sin factura salen aparte.
 */

type Par<T> = Record<Lado, T>;

const mono = "tnum font-mono";
const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];

/** Este mes y los cinco anteriores, más «todo»: lo que se puede elegir arriba. */
function periodos(): { clave: string; label: string; corto: string }[] {
  const hoy = new Date();
  const lista = Array.from({ length: 6 }, (_, i) => {
    const d = new Date(hoy.getFullYear(), hoy.getMonth() - i, 1);
    const clave = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
    const corto = `${MESES[d.getMonth()]} de ${d.getFullYear()}`;
    return { clave: i === 0 ? "" : clave, label: i === 0 ? `Este mes (${MESES[d.getMonth()]})` : `${MESES[d.getMonth()]} ${d.getFullYear()}`, corto };
  });
  return [...lista, { clave: TODOS, label: "Todo el histórico", corto: "todo el histórico" }];
}

// ── Cuentas ─────────────────────────────────────────────────────────────────

const num = (v: number | null | undefined): number => (typeof v === "number" && Number.isFinite(v) ? v : 0);
const entero = (v: number) => Math.round(v).toLocaleString("es-EC");
const usd = (v: number) => `$${Math.round(v).toLocaleString("es-EC")}`;
const porciento = (v: number | null) => (v == null ? "—" : `${v.toLocaleString("es-EC", { maximumFractionDigits: 1 })} %`);
const tasa = (parte: number, todo: number): number | null => (todo > 0 ? (parte / todo) * 100 : null);
const segundos = (v: number | null | undefined) => (typeof v !== "number" ? "—" : v >= 90 ? `${Math.round(v / 60)} min` : `${Math.round(v)} s`);

// ── Piezas ──────────────────────────────────────────────────────────────────

interface Marcas { nombres: Par<string>; colores: Par<string> }

function SoloJuntas() {
  return (
    <span className="shrink-0 rounded-full bg-text px-2 py-[2px] text-[10.5px] leading-none font-semibold tracking-[.02em] text-white" data-testid="solo-juntas">
      solo juntas
    </span>
  );
}

/** La barra de dos colores: cuánto puso cada marca. Con `leyenda`, los dos números debajo. */
function Reparto({ marcas, valores, fmt = entero, leyenda = true, alto = "h-1.5" }: {
  marcas: Marcas; valores: Par<number>; fmt?: (v: number) => string; leyenda?: boolean; alto?: string;
}) {
  const total = valores.propia + valores.hermana;
  return (
    <span className="flex flex-col gap-1.5" data-testid="reparto">
      <span className={`flex ${alto} overflow-hidden rounded-full bg-bg`} title={LADOS.map((l) => `${marcas.nombres[l]}: ${fmt(valores[l])}`).join(" · ")}>
        {total > 0 && LADOS.map((l) => (
          <span key={l} className="h-full" style={{ width: `${(valores[l] / total) * 100}%`, background: marcas.colores[l] }} />
        ))}
      </span>
      {leyenda && (
        <span className="flex flex-wrap gap-x-3 gap-y-0.5 text-[12px] text-text2">
          {LADOS.map((l) => (
            <span key={l} className="flex items-center gap-1.5">
              <Punto color={marcas.colores[l]} />
              {marcas.nombres[l]} <span className={`${mono} text-text`}>{fmt(valores[l])}</span>
            </span>
          ))}
        </span>
      )}
    </span>
  );
}

/** Un número grande de las dos juntas, con su barra de reparto. Misma celda que el Kpi de una marca. */
function KpiDos({ nombre, valor, nota, children, soloJuntas = false }: { nombre: string; valor: ReactNode; nota: string; children?: ReactNode; soloJuntas?: boolean }) {
  return (
    <div
      className="flex min-w-0 flex-col gap-1.5 border-line px-4 pt-3.5 pb-4 md:px-5 md:pt-[18px] md:pb-5 [&:nth-child(-n+2)]:border-b [&:nth-child(odd)]:border-r lg:border-r lg:[&:nth-child(-n+2)]:border-b-0 lg:last:border-r-0"
      data-testid="kpi-las-dos"
    >
      <span className="flex items-start justify-between gap-2 text-[13px] font-semibold">{nombre}{soloJuntas && <SoloJuntas />}</span>
      <span className={`${mono} text-[28px] leading-[1.1] font-medium tracking-[-0.02em] md:text-[32px]`}>{valor}</span>
      {children}
      <span className="text-[12px] text-text2">{nota}</span>
    </div>
  );
}

const chico = "ml-2 text-[15px] tracking-normal whitespace-nowrap text-text2 md:text-[17px]";

/** Barras apiladas de las dos marcas (por día del mes, por día de la semana, por franja). */
function Apiladas({ marcas, filas, testid }: { marcas: Marcas; filas: Array<{ x: string; titulo?: string; v: Par<number> }>; testid: string }) {
  const mayor = Math.max(1, ...filas.map((f) => f.v.propia + f.v.hermana));
  const pocos = filas.length <= 8;
  return (
    <div>
      <div className={`flex h-[150px] items-end ${pocos ? "gap-3" : "gap-[3px]"}`} data-testid={testid}>
        {filas.map((f) => (
          <div
            key={f.x} className="flex h-full min-w-0 flex-1 flex-col justify-end"
            title={`${f.titulo ?? f.x}: ${f.v.propia + f.v.hermana} (${marcas.nombres.propia} ${f.v.propia} + ${marcas.nombres.hermana} ${f.v.hermana})`}
          >
            {pocos && <span className={`${mono} pb-1 text-center text-[11px] text-text2`}>{f.v.propia + f.v.hermana}</span>}
            <span className="w-full rounded-t-[2px]" style={{ height: `${(f.v.hermana / mayor) * 100}%`, background: marcas.colores.hermana }} />
            <span className={`w-full ${f.v.hermana ? "" : "rounded-t-[2px]"}`} style={{ height: `${(f.v.propia / mayor) * 100}%`, background: marcas.colores.propia }} />
          </div>
        ))}
      </div>
      {pocos ? (
        <div className="mt-1.5 flex gap-3 font-mono text-[11px] text-text2">
          {filas.map((f) => <span key={f.x} className="min-w-0 flex-1 truncate text-center">{f.x}</span>)}
        </div>
      ) : (
        <div className="mt-1.5 flex justify-between font-mono text-[11px] text-text2">
          <span>{filas[0]?.x}</span>
          <span>el día más alto: {mayor}</span>
          <span>{filas[filas.length - 1]?.x}</span>
        </div>
      )}
    </div>
  );
}

function Leyenda({ marcas }: { marcas: Marcas }) {
  return (
    <span className="flex flex-wrap items-center gap-x-3.5 gap-y-1 text-[12px] text-text2" data-testid="leyenda-las-dos">
      {LADOS.map((l) => <span key={l} className="flex items-center gap-1.5"><Punto color={marcas.colores[l]} />{marcas.nombres[l]}</span>)}
      <span className="flex items-center gap-1.5"><SoloJuntas /> solo existe al juntarlas</span>
    </span>
  );
}

// ── Bloques ─────────────────────────────────────────────────────────────────

/** Quiénes compraron, de las dos marcas en una lista; y las registradas a las que les falta la factura. */
function VentasDeLasDos({ marcas, m, sinFactura, verPlata, enElPeriodo }: {
  marcas: Marcas; m: Par<HubMetrics | null>; sinFactura: Par<number>; verPlata: boolean; enElPeriodo: string;
}) {
  const ventas = LADOS.flatMap((lado) => (m[lado]?.comprobables?.registradas ?? []).map((v) => ({ lado, v })))
    .sort((a, b) => b.v.dia.localeCompare(a.v.dia));
  const n = { propia: num(m.propia?.comprobables?.ventas.n), hermana: num(m.hermana?.comprobables?.ventas.n) };
  const plata = { propia: num(m.propia?.comprobables?.ventas.conIva), hermana: num(m.hermana?.comprobables?.ventas.conIva) };
  const faltan = sinFactura.propia + sinFactura.hermana;
  return (
    <Bloque titulo="Ventas comprobadas, las dos marcas" nota="con factura registrada">
      <Cifra valor={verPlata ? `${entero(n.propia + n.hermana)} · ${money(plata.propia + plata.hermana)}` : entero(n.propia + n.hermana)}>
        {n.propia + n.hermana === 1 ? "venta" : "ventas"} con factura {enElPeriodo}
      </Cifra>
      <Reparto marcas={marcas} valores={n} />
      {faltan > 0 && (
        <div className="rounded-[8px] border border-warn/40 bg-bg p-3 text-[13px]" data-testid="sin-factura-las-dos">
          <b>{faltan === 1 ? "Hay 1 venta registrada sin factura" : `Hay ${faltan} ventas registradas sin factura`} {enElPeriodo}.</b>{" "}
          No {faltan === 1 ? "cuenta" : "cuentan"} arriba hasta que alguien le escriba el número de factura y el monto pagado.
          <span className="mt-2 flex flex-wrap gap-2">
            {LADOS.filter((l) => sinFactura[l] > 0).map((l) => (
              <button
                key={l} type="button" onClick={() => elegirMarca(l, "#/para-cerrar")}
                className="btn-quiet flex h-8 items-center gap-1.5 rounded-[6px] px-2.5 text-[12.5px] font-semibold"
              >
                <Punto color={marcas.colores[l]} /> Completar {sinFactura[l] === 1 ? "la" : `las ${sinFactura[l]}`} de {marcas.nombres[l]}
              </button>
            ))}
          </span>
        </div>
      )}
      {ventas.length > 0 ? (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[460px] text-left text-[13px]" data-testid="ventas-las-dos">
            <thead className="text-[12px] font-medium text-text2">
              <tr><th className="py-2">Marca</th><th>Cliente</th><th>Factura</th>{verPlata && <th className="text-right">Monto</th>}</tr>
            </thead>
            <tbody>
              {ventas.map(({ lado, v }) => (
                <tr key={`${lado}-${v.ticketId}`} className="cursor-pointer border-t border-line hover:bg-bg" onClick={() => elegirMarca(lado, `#/ticket/${v.ticketId}`)}>
                  <td className="py-2 pr-3"><Sello nombre={marcas.nombres[lado]} /></td>
                  <td className="pr-3"><NombreCliente nombre={v.nombre} telefono={v.telefono} enFila sinNombre={`Ticket ${v.ticketId}`} className="font-medium" /></td>
                  <td className={`${mono} pr-3 text-[12px] whitespace-nowrap`}>{v.facturas.map((f) => <div key={f.numero}>{f.numero} · {f.dia.slice(8)}/{f.dia.slice(5, 7)}</div>)}</td>
                  {verPlata && <td className={`${mono} text-right whitespace-nowrap`}>{money(v.total)}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="text-[13px] text-text2">Ningún chat de las dos marcas terminó en una venta con factura {enElPeriodo} todavía.</p>
      )}
      <ComoSeCuenta>
        <p>Es la misma cuenta que en Métricas de cada marca: una venta cuenta cuando alguien la registra con su número de factura y el monto pagado. Una venta marcada sin esos dos datos queda aparte, como «registrada sin factura», hasta que se complete.</p>
      </ComoSeCuenta>
    </Bloque>
  );
}

/** El camino del chat a la venta, una marca al lado de la otra, cada una en % de SUS chats. */
function CaminoALaVenta({ marcas, m, periodoTexto }: { marcas: Marcas; m: Par<HubMetrics | null>; periodoTexto: string }) {
  const e = { propia: m.propia?.comprobables?.embudo, hermana: m.hermana?.comprobables?.embudo };
  if (!e.propia && !e.hermana) return null;
  const pasos: Array<{ nombre: string; de: (x: NonNullable<typeof e.propia>) => number }> = [
    { nombre: "Chats que empezaron", de: (x) => x.chats },
    { nombre: "Dieron la medida", de: (x) => x.conMedida },
    { nombre: "Recibieron cotización", de: (x) => x.cotizados },
    { nombre: "Acordaron día de visita", de: (x) => x.conDiaDeVisita },
    { nombre: "Compraron", de: (x) => x.compraron },
  ];
  return (
    <Bloque titulo="Del chat a la venta, marca contra marca" nota={<SoloJuntas />}>
      <p className="text-[13px] text-text2">De los chats que empezaron {periodoTexto}: cada barra es el porcentaje de los chats de <b className="font-medium text-text">esa</b> marca que llegó a ese paso. Así se comparan aunque una reciba muchos más chats.</p>
      <div className="flex flex-col gap-3" data-testid="camino-las-dos">
        {pasos.map((p) => (
          <div key={p.nombre} className="grid grid-cols-[minmax(110px,170px)_1fr] items-center gap-x-3 gap-y-1 text-[13px]">
            <span className="text-text2">{p.nombre}</span>
            <span className="flex flex-col gap-1">
              {LADOS.map((l) => {
                const x = e[l];
                const valor = x ? p.de(x) : 0;
                const pct = x ? tasa(valor, x.chats) : null;
                return (
                  <span key={l} className="grid grid-cols-[1fr_92px] items-center gap-2" title={marcas.nombres[l]}>
                    <span className="flex h-2.5 overflow-hidden rounded-full bg-bg">
                      <span className="h-full rounded-full" style={{ width: `${Math.min(100, pct ?? 0)}%`, background: marcas.colores[l] }} />
                    </span>
                    <span className={`${mono} text-right text-[12px]`}>{x ? entero(valor) : "—"} <span className="text-text2">· {pct == null ? "—" : `${Math.round(pct)} %`}</span></span>
                  </span>
                );
              })}
            </span>
          </div>
        ))}
      </div>
    </Bloque>
  );
}

/** De cada 100, cuántos son de cada marca. */
function RepartoDeTodo({ marcas, m, verPlata }: { marcas: Marcas; m: Par<HubMetrics | null>; verPlata: boolean }) {
  const de = (f: (x: HubMetrics) => number | null | undefined): Par<number> => ({ propia: num(m.propia ? f(m.propia) : 0), hermana: num(m.hermana ? f(m.hermana) : 0) });
  const filas: Array<{ nombre: string; v: Par<number>; plata?: boolean }> = [
    { nombre: "Conversaciones", v: de((x) => x.summary.conversaciones) },
    { nombre: "Cotizaciones", v: de((x) => x.summary.cotizaciones) },
    { nombre: "Dinero cotizado", v: de((x) => x.summary.cotizado), plata: true },
    { nombre: "Chats abiertos hoy", v: de((x) => x.summary.abiertos) },
    { nombre: "En juego hoy", v: de((x) => x.summary.enJuego), plata: true },
    { nombre: "Ventas comprobadas", v: de((x) => x.comprobables?.ventas.n) },
  ];
  return (
    <Bloque titulo="De cada 100, cuántos son de cada marca" nota={<SoloJuntas />}>
      <div className="flex flex-col gap-3" data-testid="reparto-de-todo">
        {filas.filter((f) => verPlata || !f.plata).map((f) => {
          const total = f.v.propia + f.v.hermana;
          return (
            <div key={f.nombre} className="grid grid-cols-[minmax(110px,160px)_1fr_auto] items-center gap-3 text-[13px]">
              <span className="text-text2">{f.nombre}</span>
              <Reparto marcas={marcas} valores={f.v} fmt={f.plata ? usd : entero} leyenda={false} alto="h-3" />
              <span className={`${mono} w-[96px] text-right text-[12px]`}>
                {total > 0 ? LADOS.map((l) => `${Math.round((f.v[l] / total) * 100)} %`).join(" · ") : "—"}
              </span>
            </div>
          );
        })}
      </div>
      <p className="text-[12px] text-text2">El primer porcentaje es de {marcas.nombres.propia}; el segundo, de {marcas.nombres.hermana}.</p>
    </Bloque>
  );
}

const VEREDICTO = {
  real: { texto: "diferencia real", clase: "border-text bg-text text-white" },
  suerte: { texto: "puede ser suerte", clase: "border-line text-text2" },
  pocos: { texto: "pocos casos", clase: "border-line text-text2" },
} as const;

/** Qué marca aprovecha mejor lo que le llega, con un veredicto: ¿la diferencia es real o es ruido? */
function Comparacion({ marcas, m, verPlata }: { marcas: Marcas; m: Par<HubMetrics | null>; verPlata: boolean }) {
  type Fila = { nombre: string; nota: string; texto: Par<string>; veredicto?: keyof typeof VEREDICTO };
  const proporcion = (nombre: string, nota: string, f: (x: HubMetrics) => [number, number] | null): Fila => {
    const a = m.propia ? f(m.propia) : null, b = m.hermana ? f(m.hermana) : null;
    const escribir = (x: [number, number] | null) => (x && x[1] > 0 ? `${porciento(tasa(x[0], x[1]))}` : "—");
    return { nombre, nota, texto: { propia: escribir(a), hermana: escribir(b) }, veredicto: a && b ? veredictoDeLaDiferencia(a[0], a[1], b[0], b[1]) : undefined };
  };
  const filas: Fila[] = [
    proporcion("Chats que reciben cotización", "de los chats que empezaron en el período", (x) => (x.comprobables?.embudo ? [x.comprobables.embudo.cotizados, x.comprobables.embudo.chats] : null)),
    proporcion("Chats que acuerdan día de visita", "de los chats que empezaron en el período", (x) => (x.comprobables?.embudo ? [x.comprobables.embudo.conDiaDeVisita, x.comprobables.embudo.chats] : null)),
    proporcion("Cotizados que compran", "con factura registrada", (x) => (x.comprobables?.embudo ? [x.comprobables.embudo.compraron, x.comprobables.embudo.cotizados] : null)),
    proporcion("Seguimientos que el cliente responde", "de los seguimientos enviados", (x) => (x.followUps ? [x.followUps.responded, x.followUps.sent] : null)),
    ...(verPlata ? [{
      nombre: "Cotización promedio", nota: "dinero cotizado ÷ cotizaciones",
      texto: {
        propia: m.propia && m.propia.summary.cotizaciones > 0 ? money(m.propia.summary.cotizado / m.propia.summary.cotizaciones) : "—",
        hermana: m.hermana && m.hermana.summary.cotizaciones > 0 ? money(m.hermana.summary.cotizado / m.hermana.summary.cotizaciones) : "—",
      },
    }] : []),
    { nombre: "Primera respuesta del bot", nota: "lo que suele tardar", texto: { propia: segundos(m.propia?.summary.primeraRespuestaSegundos), hermana: segundos(m.hermana?.summary.primeraRespuestaSegundos) } },
  ];
  return (
    <Bloque titulo="Qué marca aprovecha mejor sus chats" nota={<SoloJuntas />}>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[440px] text-[13px]" data-testid="comparacion-las-dos">
          <thead>
            <tr className="text-right text-[12px] font-medium text-text2">
              <th className="py-2 text-left font-medium" />
              {LADOS.map((l) => <th key={l} className="px-2 font-medium"><span className="inline-flex items-center gap-1.5"><Punto color={marcas.colores[l]} />{marcas.nombres[l]}</span></th>)}
              <th className="pl-2 font-medium">¿Es real?</th>
            </tr>
          </thead>
          <tbody>
            {filas.map((f) => (
              <tr key={f.nombre} className="border-t border-line">
                <td className="py-2 pr-2">{f.nombre}<span className="block text-[11.5px] text-text2">{f.nota}</span></td>
                {LADOS.map((l) => <td key={l} className={`${mono} px-2 text-right whitespace-nowrap`}>{f.texto[l]}</td>)}
                <td className="pl-2 text-right">
                  {f.veredicto
                    ? <span className={`inline-block rounded-full border px-2 py-[2px] text-[11px] whitespace-nowrap ${VEREDICTO[f.veredicto].clase}`}>{VEREDICTO[f.veredicto].texto}</span>
                    : <span className="text-text2">—</span>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <ComoSeCuenta>
        <p>«Diferencia real» sale cuando la distancia entre las dos marcas pasa de tres sigmas, el mismo límite de los gráficos de control. «Puede ser suerte»: con estos casos, la misma marca podría salir arriba o abajo el mes que viene sin que nada haya cambiado. «Pocos casos»: alguna de las dos tiene menos de 10.</p>
      </ComoSeCuenta>
    </Bloque>
  );
}

/** Los clientes que le escribieron a las dos marcas: el mismo teléfono con chat en cada una. */
function EnLasDos({ marcas, tickets, verPlata }: { marcas: Marcas; tickets: Par<Ticket[] | null>; verPlata: boolean }) {
  const cruces = useMemo(() => (tickets.propia && tickets.hermana ? clientesEnLasDos(tickets.propia, tickets.hermana) : null), [tickets.propia, tickets.hermana]);
  if (!cruces) return null;
  const cotizadosEnLasDos = cruces.filter((c) => c.propia.cotizacion && c.hermana.cotizacion).length;
  return (
    <Bloque className="lg:col-span-2" titulo="Clientes que escribieron a las dos marcas" nota={<SoloJuntas />}>
      <Cifra valor={entero(cruces.length)}>
        {cruces.length === 1 ? "cliente tiene" : "clientes tienen"} chat en las dos · a <span className={`${mono} text-text`}>{cotizadosEnLasDos}</span> se {cotizadosEnLasDos === 1 ? "le" : "les"} cotizó en las dos
      </Cifra>
      <p className="text-[13px] text-text2">Es el mismo teléfono en un panel y en el otro. Sirve para no cotizarle dos precios distintos a la misma persona y para ver cuánta gente llega a las dos por la pauta. Cuenta los chats que hoy están en cada panel, no solo los del período.</p>
      {cruces.length > 0 && (
        <details className="group" open={cruces.length <= 6}>
          <summary className="inline-flex cursor-pointer list-none items-center rounded-[6px] border border-line-strong px-3 py-1.5 text-[13px] font-medium select-none hover:bg-bg [&::-webkit-details-marker]:hidden">
            <span className="group-open:hidden">Ver quiénes son · {cruces.length}</span>
            <span className="hidden group-open:inline">Ocultar la lista</span>
          </summary>
          <ul className="mt-2 flex flex-col" data-testid="clientes-en-las-dos">
            {cruces.slice(0, 40).map((c) => (
              <li key={c.propia.telefono} className="flex flex-wrap items-center gap-x-3 gap-y-1.5 border-t border-line py-2 text-[13px]">
                <span className="min-w-[160px] flex-1"><NombreCliente nombre={c.propia.nombre ?? c.hermana.nombre} telefono={c.propia.telefono} enFila sinNombre="Sin nombre" className="font-medium" /></span>
                {LADOS.map((l) => (
                  <button
                    key={l} type="button" onClick={() => elegirMarca(l, `#/ticket/${c[l].id}`)} title={`Abrir en ${marcas.nombres[l]}`}
                    className="flex h-8 items-center gap-1.5 rounded-[6px] border border-line px-2 text-[12px] hover:border-line-strong"
                  >
                    <Punto color={marcas.colores[l]} />
                    {c[l].medida ? <MedidaChip medida={c[l].medida!} size="sm" /> : <span className="text-text2">sin medida</span>}
                    {c[l].cotizacion
                      ? <span className={mono}>{verPlata ? money(c[l].cotizacion!.total) : "cotizado"}</span>
                      : <span className="text-text2">sin cotizar</span>}
                  </button>
                ))}
              </li>
            ))}
          </ul>
          {cruces.length > 40 && <p className="mt-2 text-[12px] text-text2">Se muestran los 40 más recientes.</p>}
        </details>
      )}
    </Bloque>
  );
}

const LUN_A_DOM = [1, 2, 3, 4, 5, 6, 0] as const;
const DIA_CORTO = ["dom", "lun", "mar", "mié", "jue", "vie", "sáb"];
const FRANJAS: Franja[] = ["madrugada", "manana", "mediodia", "tarde", "noche"];

/** Cuándo escribe la gente, sumando las dos marcas (todo el histórico). */
function CuandoEscriben({ marcas, m }: { marcas: Marcas; m: Par<HubMetrics | null> }) {
  const k = { propia: m.propia?.comprobables?.cuando, hermana: m.hermana?.comprobables?.cuando };
  if (!k.propia && !k.hermana) return null;
  const porDia = LUN_A_DOM.map((d) => ({
    x: DIA_CORTO[d],
    v: { propia: num(k.propia?.escribenPorDia.find((x) => x.dia === d)?.chats), hermana: num(k.hermana?.escribenPorDia.find((x) => x.dia === d)?.chats) },
  }));
  const porFranja = FRANJAS.map((f) => ({
    x: FRANJA[f].corto, titulo: `${FRANJA[f].nombre} (${FRANJA[f].horas})`,
    v: { propia: num(k.propia?.escribenPorFranja.find((x) => x.franja === f)?.chats), hermana: num(k.hermana?.escribenPorFranja.find((x) => x.franja === f)?.chats) },
  }));
  return (
    <Bloque className="lg:col-span-2" titulo="Cuándo escriben, las dos juntas" nota="todo el histórico · por cuándo empezó el chat">
      <div className="grid gap-6 md:grid-cols-2">
        <div><p className="mb-2 text-[12px] text-text2">Por día de la semana</p><Apiladas marcas={marcas} filas={porDia} testid="cuando-dia-las-dos" /></div>
        <div><p className="mb-2 text-[12px] text-text2">Por hora del día</p><Apiladas marcas={marcas} filas={porFranja} testid="cuando-franja-las-dos" /></div>
      </div>
    </Bloque>
  );
}

// ── La tabla de siempre, plegada ────────────────────────────────────────────

type Formato = "numero" | "plata" | "porciento" | "segundos";
interface Renglon {
  etiqueta: string; nota?: string; formato: Formato; plata?: boolean;
  de: (m: HubMetrics) => number | null | undefined;
  /** Cómo se juntan las dos: se suman, o se recalcula con los totales (un porcentaje no se suma). */
  junto?: (a: HubMetrics, b: HubMetrics) => number | null;
}
const ventasDe = (m: HubMetrics) => num(m.comprobables?.ventas.n);
const facturadoDe = (m: HubMetrics) => num(m.comprobables?.ventas.conIva);

const RENGLONES: { titulo: string; filas: Renglon[] }[] = [
  {
    titulo: "Ventas",
    filas: [
      { etiqueta: "Conversaciones", formato: "numero", de: (m) => m.summary.conversaciones },
      { etiqueta: "Cotizaciones enviadas", formato: "numero", de: (m) => m.summary.cotizaciones },
      { etiqueta: "Cotizado", formato: "plata", plata: true, de: (m) => m.summary.cotizado },
      { etiqueta: "Ventas comprobadas", nota: "con factura registrada", formato: "numero", de: ventasDe },
      { etiqueta: "Facturado", nota: "suma de las facturas registradas, con IVA", formato: "plata", plata: true, de: facturadoDe },
      { etiqueta: "Registradas sin factura", nota: "no cuentan hasta completarlas", formato: "numero", de: (m) => m.summary.ganadosSinRegistrar },
      {
        etiqueta: "De cotización a venta", nota: "ventas comprobadas ÷ cotizaciones", formato: "porciento",
        de: (m) => tasa(ventasDe(m), m.summary.cotizaciones),
        junto: (a, b) => tasa(ventasDe(a) + ventasDe(b), a.summary.cotizaciones + b.summary.cotizaciones),
      },
      {
        etiqueta: "Venta promedio", formato: "plata", plata: true,
        de: (m) => (ventasDe(m) > 0 ? facturadoDe(m) / ventasDe(m) : null),
        junto: (a, b) => (ventasDe(a) + ventasDe(b) > 0 ? (facturadoDe(a) + facturadoDe(b)) / (ventasDe(a) + ventasDe(b)) : null),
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
        etiqueta: "Primera respuesta", nota: "el de las dos es el promedio simple", formato: "segundos",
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
  if (formato === "segundos") return segundos(v);
  return String(Math.round(v));
}

function TablaCompleta({ marcas, a, b, verPlata }: { marcas: Marcas; a: HubMetrics | null; b: HubMetrics | null; verPlata: boolean }) {
  return (
    <details className="group rounded-[10px] border border-line bg-surface" data-testid="tabla-las-dos">
      <summary className="flex min-h-[52px] cursor-pointer list-none items-center justify-between gap-3 px-5 text-[14px] font-semibold select-none [&::-webkit-details-marker]:hidden">
        Todos los números en una tabla
        <span className="text-[12px] font-normal text-text2 group-open:hidden">ver</span>
        <span className="hidden text-[12px] font-normal text-text2 group-open:inline">ocultar</span>
      </summary>
      <div className="overflow-x-auto border-t border-line">
        <table className="w-full min-w-[560px] text-[13px]" data-testid="metricas-las-dos">
          <thead>
            <tr className="text-right">
              <th className="px-4 py-3 text-left font-semibold" />
              <th className="px-4 py-2"><span className="flex justify-end"><Sello nombre={marcas.nombres.propia} /></span></th>
              <th className="px-4 py-2"><span className="flex justify-end"><Sello nombre={marcas.nombres.hermana} /></span></th>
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
                      <td className="px-4 py-2.5">{f.etiqueta}{f.nota && <span className="block text-[11.5px] text-text2">{f.nota}</span>}</td>
                      <td className={`${mono} px-4 py-2.5 text-right`}>{escribir(x, f.formato)}</td>
                      <td className={`${mono} px-4 py-2.5 text-right`}>{escribir(y, f.formato)}</td>
                      <td className={`${mono} bg-bg px-4 py-2.5 text-right font-bold`}>{escribir(junto, f.formato)}</td>
                    </tr>
                  );
                }),
              ];
            })}
          </tbody>
        </table>
      </div>
    </details>
  );
}

// ── La pantalla ─────────────────────────────────────────────────────────────

export function MetricasJuntas({ nombres, estados, mes, setMes, verPlata, verChats }: {
  nombres: Par<string>; estados: Par<Estado>; mes: string; setMes: (m: string) => void; verPlata: boolean; verChats: boolean;
}) {
  const datos = (l: Lado): DeUnaMarca | null => { const e = estados[l]; return e.estado === "listo" ? e.datos : null; };
  const m: Par<HubMetrics | null> = { propia: datos("propia")?.metricas ?? null, hermana: datos("hermana")?.metricas ?? null };
  const marcas: Marcas = useMemo(
    () => ({ nombres, colores: { propia: colorDeMarca(nombres.propia, "propia"), hermana: colorDeMarca(nombres.hermana, "hermana") } }),
    [nombres],
  );
  const esperando = (estados.propia.estado === "cargando" || estados.hermana.estado === "cargando") && !m.propia && !m.hermana;
  const periodo = periodos().find((p) => p.clave === mes) ?? periodos()[0];
  const todos = mes === TODOS;
  const enElPeriodo = todos ? "en todo el histórico" : `en ${periodo.corto}`;

  const par = (f: (x: HubMetrics) => number | null | undefined): Par<number> => ({ propia: num(m.propia ? f(m.propia) : 0), hermana: num(m.hermana ? f(m.hermana) : 0) });
  const suma = (v: Par<number>) => v.propia + v.hermana;
  const guion = (v: ReactNode) => (esperando ? <span className="text-text2">—</span> : v);

  const ventas = par((x) => x.comprobables?.ventas.n);
  const conIva = par((x) => x.comprobables?.ventas.conIva);
  const sinIva = par((x) => x.comprobables?.ventas.sinIva);
  const sinFactura = par((x) => x.summary.ganadosSinRegistrar);
  const esperadas = par((x) => x.comprobables?.rezago.porLlegar.esperado);
  const chatsVivos = par((x) => x.comprobables?.rezago.porLlegar.chatsVivos);
  const conversaciones = par((x) => x.summary.conversaciones);
  const cotizaciones = par((x) => x.summary.cotizaciones);
  const conDia = par((x) => x.comprobables?.embudo.conDiaDeVisita);
  const cotizado = par((x) => x.summary.cotizado);
  const enJuego = par((x) => x.summary.enJuego);

  const dias = [...new Set(LADOS.flatMap((l) => (m[l]?.daily ?? []).map((d) => d.day)))].sort();
  const porDia = dias.map((dia) => ({
    x: `${Number(dia.slice(8))}/${Number(dia.slice(5, 7))}`,
    v: { propia: num(m.propia?.daily.find((d) => d.day === dia)?.value), hermana: num(m.hermana?.daily.find((d) => d.day === dia)?.value) },
  }));

  return (
    <div className="flex flex-col gap-3 md:gap-4" data-testid="metricas-juntas">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <label className="text-[13px] text-text2" htmlFor="mes-las-dos">Período</label>
          <select
            id="mes-las-dos" value={mes} onChange={(e) => setMes(e.target.value)} data-testid="mes-las-dos"
            className="h-9 rounded-[6px] border border-line bg-surface px-2 text-[13px]"
          >
            {periodos().map((p) => <option key={p.clave} value={p.clave}>{p.label}</option>)}
          </select>
        </div>
        <Leyenda marcas={marcas} />
      </div>
      <p className="text-[12px] text-text2">
        {todos ? "Todo lo que hay en las dos bases, sin recortar por mes." : `Estos números son solo de ${periodo.corto}.`}{" "}
        El número grande es la suma de las dos marcas; la barra de colores dice cuánto puso cada una.
      </p>
      {LADOS.filter((l) => estados[l].estado === "listo" && !m[l]).map((l) => (
        <p key={l} className="text-[13px] text-warn">{nombres[l]} no devolvió sus métricas: lo que se ve es solo de la otra marca.</p>
      ))}

      {/* ── Ventas ── */}
      <Seccion id="ventas" titulo="Ventas" sub="ventas registradas con factura, las mismas que en Métricas de cada marca" />
      <FilaKpis>
        <KpiDos
          nombre="Ventas comprobadas"
          valor={guion(<>{entero(suma(ventas))}{verPlata && <span className={chico}>{usd(suma(conIva))}</span>}</>)}
          nota="clientes del chat con factura registrada · con IVA"
        >
          <Reparto marcas={marcas} valores={ventas} />
        </KpiDos>
        <KpiDos
          nombre="Registradas sin factura"
          valor={guion(entero(suma(sinFactura)))}
          nota="marcadas como venta, pero sin número de factura ni monto: no cuentan todavía"
        >
          <Reparto marcas={marcas} valores={sinFactura} />
        </KpiDos>
        {verPlata && (
          <KpiDos nombre="Sin IVA" valor={guion(usd(suma(sinIva)))} nota="el monto de esas mismas ventas, sin IVA">
            <Reparto marcas={marcas} valores={sinIva} fmt={usd} />
          </KpiDos>
        )}
        <KpiDos
          nombre="Ventas esperadas en 14 días"
          valor={guion(<>~{Math.round(suma(esperadas))}</>)}
          nota={`de los ${entero(suma(chatsVivos))} chats abiertos que aún no compran`}
        >
          <Reparto marcas={marcas} valores={esperadas} fmt={(v) => `~${Math.round(v)}`} />
        </KpiDos>
      </FilaKpis>

      <div className="grid gap-4 lg:grid-cols-2">
        {esperando ? <Bloque titulo="Ventas comprobadas, las dos marcas"><Cargando /></Bloque> : (
          <VentasDeLasDos marcas={marcas} m={m} sinFactura={sinFactura} verPlata={verPlata} enElPeriodo={enElPeriodo} />
        )}
        <CaminoALaVenta marcas={marcas} m={m} periodoTexto={enElPeriodo} />
      </div>

      {/* ── General ── */}
      <Seccion id="general" titulo="General" sub="cuánta gente escribe a las dos y cómo se la atiende" />
      <FilaKpis>
        <KpiDos nombre="Conversaciones" valor={guion(entero(suma(conversaciones)))} nota={`chats con algún mensaje ${enElPeriodo}`}>
          <Reparto marcas={marcas} valores={conversaciones} />
        </KpiDos>
        <KpiDos nombre="Cotizaciones" valor={guion(entero(suma(cotizaciones)))} nota={`enviadas ${enElPeriodo}`}>
          <Reparto marcas={marcas} valores={cotizaciones} />
        </KpiDos>
        <KpiDos nombre="Con día de visita" valor={guion(entero(suma(conDia)))} nota={`chats que empezaron ${enElPeriodo} y acordaron un día`}>
          <Reparto marcas={marcas} valores={conDia} />
        </KpiDos>
        <KpiDos
          nombre="Respuesta del bot"
          valor={guion(
            <span className="flex flex-wrap items-baseline gap-x-3 text-[22px] md:text-[24px]">
              {LADOS.map((l) => <span key={l} className="flex items-baseline gap-1.5"><Punto color={marcas.colores[l]} />{segundos(m[l]?.summary.primeraRespuestaSegundos)}</span>)}
            </span>,
          )}
          nota="lo que suele tardar el primer mensaje, cada marca por su lado: un tiempo no se suma"
        />
      </FilaKpis>

      <div className="grid gap-4 lg:grid-cols-3">
        <Bloque className="lg:col-span-2" titulo="Conversaciones por día" nota={todos ? "todo el histórico" : periodo.corto}>
          {esperando ? <Cargando /> : porDia.length > 0
            ? <Apiladas marcas={marcas} filas={porDia} testid="por-dia-las-dos" />
            : <p className="text-[13px] text-text2">Sin conversaciones {enElPeriodo}.</p>}
        </Bloque>
        {verPlata && (
          <Bloque titulo="Dinero cotizado" nota={enElPeriodo}>
            <Cifra valor={guion(money(suma(cotizado)))}>suma de las cotizaciones enviadas por las dos</Cifra>
            <Reparto marcas={marcas} valores={cotizado} fmt={usd} />
            <div className="flex flex-col gap-2 border-t border-line pt-3 text-[13px]">
              <span><span className="text-text2">En juego hoy</span> <span className={mono}>{guion(money(suma(enJuego)))}</span> <span className="text-text2">en cotizaciones que siguen abiertas</span></span>
              <Reparto marcas={marcas} valores={enJuego} fmt={usd} />
            </div>
          </Bloque>
        )}
      </div>

      {/* ── Solo juntas ── */}
      <Seccion id="solo-juntas" titulo="Una marca al lado de la otra" sub="lo que solo se ve juntando las dos" />
      <div className="grid gap-4 lg:grid-cols-2">
        <RepartoDeTodo marcas={marcas} m={m} verPlata={verPlata} />
        <Comparacion marcas={marcas} m={m} verPlata={verPlata} />
        {verChats && <EnLasDos marcas={marcas} tickets={{ propia: datos("propia")?.tickets ?? null, hermana: datos("hermana")?.tickets ?? null }} verPlata={verPlata} />}
        <CuandoEscriben marcas={marcas} m={m} />
      </div>

      <Embudo nombres={nombres} datos={{ propia: datos("propia"), hermana: datos("hermana") }} />
      <TablaCompleta marcas={marcas} a={m.propia} b={m.hermana} verPlata={verPlata} />
    </div>
  );
}
