import { useEffect, useMemo, useState } from "react";
import { IconCampana, IconChevronR } from "../components/icons";
import { EmptyState, PageHeader } from "../components/ui";
import { NombreCliente } from "../components/cliente";
import { activarPush, configPush, desactivarPush, esIos, estadoPush, instalada, resumenDeHoy, useAvisos, type Aviso, type ClienteDelResumen, type ConfigPush, type EstadoPush, type ResumenDeSucursal } from "../data/avisos";
import { entregarPdf, traerReporteDelDia, type PdfListo } from "../data/catalog";
import { diaDelChat, horaCorta } from "../lib/format";
import { navigate } from "../router";
import { useHub } from "../store";

/**
 * «Avisos» — todo lo que el bot le avisó al equipo, por día y con su hora, y el
 * interruptor para recibirlos en este teléfono (Manuel, 22-nov).
 *
 * Arriba va la activación; abajo el historial. Cada fila dice por dónde salió:
 * «App» o «WhatsApp». Lo largo (el mensaje completo) queda plegado en la fila.
 */
export function Avisos() {
  const dataMode = useHub((s) => s.dataMode);
  const usuario = useHub((s) => s.usuario);
  const { avisos: todos, hayMios, verReporte, cargado, cargar, marcarVistos } = useAvisos();
  // Se ven los de TODO el equipo (5-dic-2026: lo que no era del nivel de uno no
  // aparecía en la app); «Míos» deja solo los que le salieron a quien mira.
  const [soloLosMios, setSoloLosMios] = useState(false);
  const avisos = useMemo(() => (soloLosMios && hayMios ? todos.filter((a) => a.mio) : todos), [todos, soloLosMios, hayMios]);

  useEffect(() => {
    if (dataMode === "real") void cargar();
  }, [dataMode, cargar]);
  // Abrir la pantalla es haberlos visto: se apaga el punto de la campana.
  useEffect(() => {
    if (cargado) marcarVistos();
  }, [cargado, todos.length, marcarVistos]);

  const porDia = useMemo(() => {
    const dias: { clave: string; avisos: Aviso[] }[] = [];
    for (const a of avisos) {
      const clave = new Date(a.cuando).toDateString();
      const ultimo = dias[dias.length - 1];
      if (ultimo && ultimo.clave === clave) ultimo.avisos.push(a);
      else dias.push({ clave, avisos: [a] });
    }
    return dias;
  }, [avisos]);

  if (dataMode !== "real") {
    return <p className="px-5 pt-6 text-[14px] text-text2">Los avisos funcionan con el panel real, no en el demo.</p>;
  }

  return (
    <div className="flex h-full flex-col">
      <div className="hidden md:block"><PageHeader titulo="Avisos" sub="Lo que el bot le avisó al equipo, por día" /></div>
      <div className="min-h-0 flex-1 overflow-y-auto px-4 pt-3 pb-6 md:px-8">
        <div className="mx-auto flex max-w-[560px] flex-col gap-4">
          <Activacion nombre={usuario?.nombre ?? null} conUsuario={Boolean(usuario)} />
          <ResumenDeHoy />
          {verReporte && <ReporteDelDia />}

          {!cargado ? (
            <div className="skeleton h-[220px] w-full" aria-busy="true" />
          ) : todos.length === 0 ? (
            <EmptyState titulo="Todavía no hay avisos" detalle="Cuando el bot avise de una cotización, una venta o un cliente que pide ayuda, queda anotado aquí." />
          ) : (
            <>
              {hayMios ? (
                <div className="flex gap-2" role="group" aria-label="Qué avisos ver">
                  {([[false, "Todos"], [true, "Míos"]] as const).map(([valor, texto]) => (
                    <button
                      key={texto}
                      type="button"
                      aria-pressed={soloLosMios === valor}
                      data-testid={valor ? "avisos-mios" : "avisos-todos"}
                      onClick={() => setSoloLosMios(valor)}
                      className={`rounded-full px-3 py-1 text-[13px] font-medium ${soloLosMios === valor ? "bg-text text-white" : "border border-line text-text2"}`}
                    >
                      {texto}
                    </button>
                  ))}
                </div>
              ) : (
                <p className="text-[12px] text-text2">Se muestran los avisos de todo el equipo.</p>
              )}
              {avisos.length === 0 && <p className="text-[13px] text-text2">No hay avisos tuyos en estos días.</p>}
              {porDia.map((dia) => (
                <section key={dia.clave} data-testid="avisos-dia">
                  <h2 className="sticky top-0 z-[1] bg-bg py-1.5 text-[13px] font-semibold text-text2">{diaDelChat(dia.avisos[0].cuando)}</h2>
                  <ul className="overflow-hidden rounded-[10px] border border-line bg-surface">
                    {dia.avisos.map((a) => <Fila key={a.id} aviso={a} />)}
                  </ul>
                </section>
              ))}
            </>
          )}
        </div>
      </div>
    </div>
  );
}

/** El WhatsApp trae emojis y un enlace; en la app sobran: quedan las líneas con contenido. */
function lineas(mensaje: string): string[] {
  return mensaje
    .split("\n")
    .slice(1) // la primera es la cabecera, que ya es el título
    .map((l) => l.replace(/\*/g, "").trim())
    .filter((l) => l && !l.startsWith("🔗"));
}

/** «🔥 QUIERE COMPRAR» → «Quiere comprar»: en la lista las mayúsculas gritan. */
function enFrase(titulo: string): string {
  const limpio = titulo.replace(/^[^\p{L}\p{N}]+/u, "").toLowerCase();
  return limpio.charAt(0).toUpperCase() + limpio.slice(1);
}

function Fila({ aviso }: { aviso: Aviso }) {
  const [abierta, setAbierta] = useState(false);
  const detalle = lineas(aviso.mensaje);
  const resumen = detalle[0] ?? "";
  return (
    <li className="border-b border-line last:border-0" data-testid="aviso">
      <button type="button" onClick={() => setAbierta((v) => !v)} aria-expanded={abierta} className="flex w-full items-start gap-3 px-4 py-3 text-left">
        <span className="tnum w-11 shrink-0 pt-0.5 font-mono text-[13px] text-text2">{horaCorta(aviso.cuando)}</span>
        <span className="min-w-0 flex-1">
          <span className="block text-[14px] font-semibold">{enFrase(aviso.titulo)}</span>
          {/* El cliente en su propia línea, con el número entero: compartiendo
              renglón con el resumen, en el teléfono el nombre quedaba en «Carl…». */}
          {aviso.cliente && (
            <span className="flex min-w-0 text-[13px]">
              <NombreCliente nombre={aviso.cliente} telefono={aviso.telefono} enFila className="font-medium text-text" />
            </span>
          )}
          {resumen && <span className="block truncate text-[13px] text-text2">{resumen}</span>}
        </span>
        <span className="mt-0.5 flex shrink-0 flex-col items-end gap-1">
          {aviso.atendidoPor && (
            <span className="rounded-full bg-ok/15 px-2 py-0.5 text-[11px] font-medium text-ok" data-testid="aviso-atendido">Lo atiende {aviso.atendidoPor.split(/\s+/)[0]}</span>
          )}
          <span className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${aviso.sinSonar || aviso.canal !== "app" ? "border border-line text-text2" : "bg-text text-white"}`}>
            {aviso.sinSonar ? "Sin sonar" : aviso.canal === "app" ? "App" : aviso.estado === "failed" ? "No salió" : "WhatsApp"}
          </span>
        </span>
        <IconChevronR size={14} className={`mt-1 shrink-0 text-text3 transition-transform ${abierta ? "rotate-90" : ""}`} />
      </button>
      {abierta && (
        <div className="flex flex-col gap-2 px-4 pb-3 pl-[72px] text-[13px] text-text2">
          {detalle.map((l, i) => <p key={i}>{l}</p>)}
          {aviso.conversationId && (
            <button type="button" onClick={() => navigate(`ticket/${aviso.conversationId}`)} className="self-start font-semibold text-text underline underline-offset-[3px]">
              Abrir el chat
            </button>
          )}
        </div>
      )}
    </li>
  );
}

const plata = (n: number): string => `$${Number.isInteger(n) ? n : n.toFixed(2)}`;

/**
 * El resumen de las 8:30 (checklist v3, R-18): por sucursal, quién viene hoy,
 * quién podría venir y a cuántos nadie del equipo les ha escrito. Es lo mismo
 * que llega en la notificación de la mañana, y se ve aunque no se tenga la app.
 */
function ResumenDeHoy() {
  const [sucursales, setSucursales] = useState<ResumenDeSucursal[] | null>(null);
  useEffect(() => {
    void resumenDeHoy().then((r) => setSucursales(r.sucursales)).catch(() => setSucursales([]));
  }, []);
  const conAlgo = (sucursales ?? []).filter((s) => s.vienenHoy.length || s.podrianVenir.length);
  if (!conAlgo.length) return null;
  return (
    <div className="rounded-[12px] border border-line bg-surface p-4" data-testid="resumen-de-hoy">
      <p className="text-[15px] font-semibold">Resumen de hoy</p>
      <div className="mt-2 flex flex-col gap-3">
        {conAlgo.map((s) => (
          <section key={s.local?.slug ?? "todo"} data-testid="resumen-sucursal">
            {s.local && (sucursales?.length ?? 0) > 1 && <h3 className="text-[13px] font-semibold">{s.local.nombre}</h3>}
            <ListaDelResumen titulo={`Vienen hoy (${s.vienenHoy.length})`} clientes={s.vienenHoy} vacio="Nadie confirmó visita para hoy." />
            <ListaDelResumen titulo={`Podrían venir (${s.podrianVenir.length})`} clientes={s.podrianVenir} />
            {s.sinIntentos > 0 && (
              <p className="mt-1 text-[13px] font-medium text-signal">{s.sinIntentos} {s.sinIntentos === 1 ? "sigue" : "siguen"} con 0 intentos: nadie del equipo les ha escrito.</p>
            )}
          </section>
        ))}
      </div>
    </div>
  );
}

function ListaDelResumen({ titulo, clientes, vacio }: { titulo: string; clientes: ClienteDelResumen[]; vacio?: string }) {
  const [todos, setTodos] = useState(false);
  if (!clientes.length) return vacio ? <p className="mt-1 text-[13px] text-text2">{vacio}</p> : null;
  const visibles = todos ? clientes : clientes.slice(0, 4);
  return (
    <div className="mt-1">
      <p className="text-[12px] font-semibold text-text2">{titulo}</p>
      <ul>
        {visibles.map((c) => (
          <li key={c.conversationId}>
            <button type="button" onClick={() => navigate(`ticket/${c.conversationId}`)} className="flex w-full items-baseline gap-2 py-1 text-left text-[13px]">
              <span className="min-w-0 flex-1 truncate font-medium">{c.cliente}</span>
              <span className="tnum shrink-0 text-text2">
                {[c.medida, c.monto != null ? plata(c.monto) : "sin valor aún", c.hora, c.intentos === 0 ? "0 intentos" : null].filter(Boolean).join(" · ")}
              </span>
            </button>
          </li>
        ))}
      </ul>
      {clientes.length > visibles.length && (
        <button type="button" onClick={() => setTodos(true)} className="text-[13px] font-semibold underline underline-offset-[3px]">Ver los {clientes.length}</button>
      )}
    </div>
  );
}

/**
 * El reporte del día (22-dic-2026: llega por la app, no por WhatsApp). Son dos
 * toques a propósito: armar el PDF tarda unos segundos y el iPhone solo deja
 * abrir la hoja de compartir justo después de un toque.
 */
function ReporteDelDia() {
  const [pdf, setPdf] = useState<PdfListo | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState("");

  async function tocar() {
    setOcupado(true);
    setError("");
    try {
      if (pdf) await entregarPdf(pdf);
      else setPdf(await traerReporteDelDia());
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setOcupado(false);
    }
  }

  return (
    <div className="rounded-[12px] border border-line bg-surface p-4" data-testid="reporte-del-dia">
      <div className="flex items-center gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-[15px] font-semibold">Reporte del día</p>
          <p className="text-[13px] text-text2">{pdf ? "Listo: toca Abrir para verlo o compartirlo." : "Sale todos los días a las 8 de la noche."}</p>
        </div>
        <button type="button" onClick={() => void tocar()} disabled={ocupado} className={`${pdf ? "btn-signal" : "btn-quiet"} h-11 shrink-0 rounded-[8px] px-4 text-[14px]`}>
          {ocupado ? "Preparando…" : pdf ? "Abrir PDF" : "Ver reporte"}
        </button>
      </div>
      {error && <p role="alert" className="mt-2 text-[13px] text-signal">{error}</p>}
    </div>
  );
}

/** La tarjeta de arriba: activar (o apagar) las notificaciones en este teléfono. */
function Activacion({ nombre, conUsuario }: { nombre: string | null; conUsuario: boolean }) {
  const [estado, setEstado] = useState<EstadoPush | null>(null);
  const [config, setConfig] = useState<ConfigPush | null>(null);
  const [eligiendo, setEligiendo] = useState(false);
  const [telefono, setTelefono] = useState<string>("");
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    void estadoPush().then(setEstado);
    void configPush().then((c) => {
      setConfig(c);
      // «¿Cuál eres tú?»: lo que ya dijo antes, o el asesor que se llama igual que el usuario.
      const mio = c.miTelefono
        ?? c.asesores.find((a) => nombre && a.nombre.trim().toLowerCase().split(/\s+/)[0] === nombre.trim().toLowerCase().split(/\s+/)[0])?.telefono
        ?? "";
      setTelefono(mio);
    }).catch(() => undefined);
  }, [nombre]);

  async function activar() {
    setOcupado(true);
    setError("");
    try {
      await activarPush(telefono || null);
      setEstado("activo");
      setEligiendo(false);
    } catch (e) {
      setError((e as Error).message);
      setEstado(await estadoPush());
    } finally {
      setOcupado(false);
    }
  }

  async function apagar() {
    setOcupado(true);
    try {
      await desactivarPush();
      setEstado("apagado");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setOcupado(false);
    }
  }

  if (estado === null) return null;
  const caja = "rounded-[12px] border border-line bg-surface p-4";

  if (estado === "activo") {
    return (
      <div className={`${caja} flex items-center gap-3`} data-testid="push-activo">
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-text text-white"><IconCampana size={18} /></span>
        <div className="min-w-0 flex-1">
          <p className="text-[15px] font-semibold">Notificaciones activadas</p>
          <Detalle>
            Todos tus avisos te llegan por aquí y ya ninguno por WhatsApp: un cliente que pide un asesor, tu cliente que respondió,
            el que confirmó el día y el resumen de la mañana. Las cotizaciones enviadas y las ventas no suenan: quedan abajo, en la lista.
          </Detalle>
        </div>
        <button type="button" onClick={() => void apagar()} disabled={ocupado} className="btn-quiet h-9 shrink-0 rounded-[6px] px-3 text-[13px]">Apagar</button>
      </div>
    );
  }

  if (estado === "no-soportado") {
    return (
      <div className={caja} data-testid="push-no-soportado">
        <p className="text-[15px] font-semibold">Para recibir notificaciones, instala la app</p>
        <p className="mt-1 text-[13px] text-text2">
          {esIos() && !instalada()
            ? "En Safari toca Compartir y elige «Agregar a inicio». Después abre AutoVenta desde el ícono y vuelve a esta pantalla."
            : "Este navegador no permite notificaciones. Mientras tanto los avisos te siguen llegando por WhatsApp."}
        </p>
      </div>
    );
  }

  if (estado === "bloqueado") {
    return (
      <div className={caja} data-testid="push-bloqueado">
        <p className="text-[15px] font-semibold">Las notificaciones están bloqueadas</p>
        <p className="mt-1 text-[13px] text-text2">Actívalas para AutoVenta en los ajustes del teléfono y vuelve aquí. Mientras tanto los avisos te llegan por WhatsApp.</p>
      </div>
    );
  }

  return (
    <div className={caja} data-testid="push-apagado">
      <p className="text-[15px] font-semibold">Recibe los avisos en este teléfono</p>
      <Detalle>
        Al activarlas, todos tus avisos te llegan por la app y dejan de llegarte por WhatsApp. Si las apagas, vuelven a salir por WhatsApp.
      </Detalle>
      {!conUsuario ? (
        <p className="mt-3 text-[13px] text-signal">Entra con tu usuario (no con la clave administrativa) para activarlas.</p>
      ) : eligiendo ? (
        <div className="mt-3 flex flex-col gap-2">
          <label className="text-[13px] font-semibold" htmlFor="push-asesor">¿Cuál es tu WhatsApp de asesor?</label>
          <select id="push-asesor" value={telefono} onChange={(e) => setTelefono(e.target.value)} className="h-12 rounded-[8px] border border-line bg-bg px-3">
            <option value="">No recibo avisos por WhatsApp</option>
            {(config?.asesores ?? []).map((a) => <option key={a.telefono} value={a.telefono}>{a.nombre} · {a.telefono.slice(-4).padStart(a.telefono.length, "•").slice(-8)}</option>)}
          </select>
          <button type="button" onClick={() => void activar()} disabled={ocupado} className="btn-signal h-12 rounded-[8px] text-[15px]">
            {ocupado ? "Activando…" : "Activar"}
          </button>
        </div>
      ) : (
        <button type="button" onClick={() => setEligiendo(true)} className="btn-signal mt-3 flex h-12 w-full items-center justify-center gap-2 rounded-[8px] text-[15px]" data-testid="push-activar">
          <IconCampana size={17} /> Activar notificaciones
        </button>
      )}
      {error && <p role="alert" className="mt-2 text-[13px] text-signal">{error}</p>}
    </div>
  );
}

/** La explicación, plegada: en el teléfono manda el título. */
function Detalle({ children }: { children: React.ReactNode }) {
  return (
    <details className="mt-0.5 text-[13px] text-text2">
      <summary className="cursor-pointer select-none">Qué cambia</summary>
      <p className="mt-1.5">{children}</p>
    </details>
  );
}
