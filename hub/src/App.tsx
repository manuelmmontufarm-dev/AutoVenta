import { MotionConfig } from "framer-motion";
import { useEffect, useState, type ReactNode } from "react";
import { ConnectionChip, ConnectionGate, SalirButton, UserChip } from "./components/admin-key";
import { hasAdminKey } from "./data/catalog";
import { Confetti, Toasts } from "./components/overlays";
import { IconAjustes, IconAlert, IconCampana, IconChevronR, IconSliders, IconRefresh, IconChart, IconDiana, IconDoc, IconEtiqueta, IconInbox, IconKanban, IconNeumo, IconPhone, IconPlay, IconSilencio, IconSonido, IconStop, IconTire } from "./components/icons";
import { PageHeader } from "./components/ui";
import { VersionBadge } from "./components/version-badge";
import { setSonidoActivo, sonidoActivo, sonidoBoton } from "./lib/sound";
import { navigate, useRoute, type Route } from "./router";
import { Ajustes } from "./screens/Ajustes";
import { Dashboard } from "./screens/Dashboard";
import { Cotizador } from "./screens/Cotizador";
import { Inbox } from "./screens/Inbox";
import { Inventario } from "./screens/Inventario";
import { Promociones } from "./screens/Promociones";
import { ParaCerrar } from "./screens/ParaCerrar";
import { Neumo } from "./screens/Neumo";
import { Pipeline } from "./screens/Pipeline";
import { Reactivacion } from "./screens/Reactivacion";
import { TicketDetail } from "./screens/TicketDetail";
import { Validar } from "./screens/Validar";
import { Avisos } from "./screens/Avisos";
import { actualizarApp, hayVersionNueva, useVersionNueva } from "./lib/versionNueva";
import { AvisosAlAbrir } from "./components/avisosAlAbrir";
import { avisosNuevos, useAvisos } from "./data/avisos";
import { Settings } from "./screens/Settings";
import { LasDos } from "./screens/LasDos";
import { SelectorDeMarca } from "./components/marca";
import { cargarMarcas, seleccionActual } from "./data/marca";
import { useHub } from "./store";
import { recargarNegocio, useNegocio } from "./data/negocio";
import { useNeumo } from "./data/neumo";
import { faltanHoy, useParaCerrar } from "./data/paraCerrar";
import { fechaDelInventario, horasDelInventario, inventarioViejo, useInventario, type EstadoInventario } from "./data/inventario";

import type { PhaseFlags } from "./data/types";
import type { Permisos } from "./data/realSource";

// Cuatro entradas. Ajustes no es una pestaña: es el engranaje al pie del
// rail (y arriba a la derecha en el teléfono). `requiere`: fase que
// desbloquea cada pantalla (null = núcleo, siempre). «Inventario» solo existe
// en negocios con catálogo por archivo (Competimotor): ver `porArchivo`.
const NAV: readonly { id: string; label: string; icon: typeof IconInbox; requiere: "fase3" | null; soloEscritorio?: boolean; herramienta?: boolean }[] = [
  { id: "inbox", label: "Inbox", icon: IconInbox, requiere: null },
  // El tablero es de escritorio: en el teléfono no entra y nadie arrastra
  // tarjetas con el dedo (Manuel, 22-nov). `soloEscritorio` lo saca de la barra.
  { id: "pipeline", label: "Pipeline", icon: IconKanban, requiere: null, soloEscritorio: true },
  { id: "para-cerrar", label: "Para cerrar", icon: IconDiana, requiere: null },
  // Clientes de meses anteriores que cotizaron y no compraron (checklist v3, R-11).
  { id: "reactivacion", label: "Reactivación", icon: IconRefresh, requiere: null },
  { id: "dashboard", label: "Métricas", icon: IconChart, requiere: "fase3" },
  // Neumo, el que mejora el bot solo. El servidor dice si este negocio y este
  // usuario lo tienen (hoy: Depot y solo Manuel).
  { id: "neumo", label: "Neumo", icon: IconNeumo, requiere: null },
  // ── HERRAMIENTAS (Manuel, 24-nov): lo que no se mira todo el tiempo va al
  // final, dentro de un grupo que se despliega, para que el menú no se aplaste.
  // En el teléfono no hay grupo: de estas solo queda «Validar».
  //
  // Inventario y Promociones son trabajo de Excel: solo en la computadora.
  { id: "inventario", label: "Inventario", icon: IconDoc, requiere: null, soloEscritorio: true, herramienta: true },
  { id: "promociones", label: "Oferta y diseño", icon: IconEtiqueta, requiere: null, soloEscritorio: true, herramienta: true },
  // «Validar»: el vendedor valida el número de un comprador. Solo para quien
  // tiene el permiso en Ajustes → Usuarios (Depot no lo usa).
  { id: "validar", label: "Validar", icon: IconPhone, requiere: null, herramienta: true },
  // En el teléfono se cotiza desde el «+» del chat (opciones, comparación y
  // cotización en PDF): la pestaña queda solo para el escritorio (Manuel, 22-nov).
  { id: "cotizador", label: "Cotizador", icon: IconTire, requiere: "fase3", soloEscritorio: true, herramienta: true },
];

/** Si el grupo «Herramientas» quedó abierto la última vez (se recuerda en este navegador). */
const HERRAMIENTAS_ABIERTAS = "autoventa.herramientas.abiertas";
function herramientasGuardadas(): boolean {
  try { return window.localStorage.getItem(HERRAMIENTAS_ABIERTAS) === "1"; } catch { return false; }
}

/**
 * Qué permiso del usuario abre cada pantalla. Los interruptores se editan en
 * Ajustes → Usuarios; quien no tiene el permiso no ve la pestaña ni entra por
 * URL. `ticket` cuelga del Inbox.
 */
const PERMISO_DE_VISTA: Record<string, keyof Permisos> = {
  inbox: "verInbox",
  ticket: "verInbox",
  pipeline: "verKanban",
  "para-cerrar": "verKanban",
  reactivacion: "verKanban",
  cotizador: "usarCotizador",
  validar: "validarNumeros",
  // Cambian el precio que cotiza el bot: las maneja quien entra a Ajustes.
  promociones: "verAjustes",
  dashboard: "verMetricas",
  ajustes: "verAjustes",
};

/**
 * ¿La pantalla está permitida con las fases activas y los permisos del usuario?
 * Inventario no pide permiso (lo sube quien esté: Jenny, Carlos, un asesor),
 * solo que el negocio cargue el inventario por archivo.
 */
function pantallaPermitida(vista: string, phases: PhaseFlags, permisos: Permisos, porArchivo = false, conNeumo = false): boolean {
  if (vista === "neumo") return conNeumo;
  if (vista === "inventario") return porArchivo;
  const llave = PERMISO_DE_VISTA[vista];
  if (llave && !permisos[llave]) return false;
  if (vista === "cotizador" || vista === "dashboard") return phases.fase3;
  return true;
}

const TITULOS: Record<string, { titulo: string; sub: string }> = {
  inbox: { titulo: "Inbox", sub: "Lo que escribieron hoy y quién lo atiende" },
  pipeline: { titulo: "Pipeline", sub: "Tickets abiertos, de izquierda a derecha según avanzan" },
  "para-cerrar": { titulo: "Para cerrar", sub: "Ya aceptaron precio y local: a quién escribir hoy" },
  reactivacion: { titulo: "Reactivación", sub: "Cotizaron en meses anteriores y no compraron: a quién volver a escribir" },
  neumo: { titulo: "Neumo", sub: "El que lee los chats y mejora el bot" },
  dashboard: { titulo: "Métricas", sub: "El negocio de un vistazo" },
  ajustes: { titulo: "Ajustes", sub: "Horarios, seguimientos, avisos y usuarios" },
  cotizador: { titulo: "Cotizador", sub: "Inventario y precios reales" },
  avisos: { titulo: "Avisos", sub: "Lo que el bot le avisó al equipo, por día" },
  validar: { titulo: "Validar número", sub: "¿Este comprador vino por WhatsApp? Escriba su número y registre la factura" },
  inventario: { titulo: "Inventario", sub: "El Excel de Fénix con el que el bot cotiza: súbalo cada día" },
  promociones: { titulo: "Oferta y diseño", sub: "Promociones, lo que incluye la compra y cómo se ve la cotización que recibe el cliente" },
  settings: { titulo: "Configuración técnica", sub: "WhatsApp, encendido y manual del bot" },
  "las-dos": { titulo: "Las dos marcas", sub: "Todo lo de las dos junto: cada chat, tarjeta y promoción lleva el logo de su marca" },
  ticket: { titulo: "Conversación", sub: "" },
};

/** Pantallas que ya dibujan su propia cabecera (tienen acciones dentro). */
const CABECERA_PROPIA = new Set<string>(["inbox", "ticket", "pipeline", "para-cerrar", "reactivacion", "dashboard", "avisos", "neumo"]);

function navActivo(route: Route): string {
  return route.vista === "ticket" ? "inbox" : route.vista;
}

/**
 * Mientras llega la lista (abrir desde una notificación entra directo al chat).
 * Si tarda, lo dice y deja reintentar: nunca una pantalla muda.
 */
function AbriendoChat() {
  const [lento, setLento] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setLento(true), 7000);
    return () => clearTimeout(t);
  }, []);
  return (
    <div className="grid h-full place-items-center p-6 text-center text-[14px] text-text2" data-testid="abriendo-chat">
      {lento ? (
        <div className="flex flex-col items-center gap-3">
          <span>El servidor está tardando en contestar. Seguimos intentando…</span>
          <button type="button" className="btn-signal h-11 rounded-[8px] px-6 text-[15px] font-semibold" onClick={() => window.location.reload()}>
            Reintentar
          </button>
        </div>
      ) : "Abriendo la conversación…"}
    </div>
  );
}

export default function App() {
  const route = useRoute();
  const { init, cargando, tickets, demo, dataMode, toggleDemo, phases, conexion, power, usuario, permisos, salir, refrescar } = useHub();
  const movil = useEsMovil();
  // El botón de refrescar del teléfono: gira mientras viaja y medio segundo
  // más, para que se note que se tocó aunque el servidor conteste al instante.
  const [refrescando, setRefrescando] = useState(false);
  // La app instalada no se recarga sola: si hay una versión nueva, se avisa
  // (o se recarga al volver a ella) — ver lib/versionNueva.ts.
  const versionNueva = useVersionNueva();
  const refrescarTodo = async () => {
    if (refrescando) return;
    // Refrescar también trae la versión nueva del panel, si la hay.
    if (await hayVersionNueva()) {
      actualizarApp();
      return;
    }
    setRefrescando(true);
    await Promise.allSettled([refrescar(), new Promise((r) => setTimeout(r, 500))]);
    setRefrescando(false);
  };
  const [audioOn, setAudioOn] = useState(sonidoActivo);
  // El negocio que atiende este panel (R-29): nombre en el rail y en la
  // pestaña. `index.html` dice «AutoVenta» y acá se pone el de verdad.
  const negocio = useNegocio();
  useEffect(() => {
    document.title = `${seleccionActual() === "ambas" ? "Las dos marcas" : negocio.nombre} · Hub`;
  }, [negocio.nombre]);
  // Con la credencial nueva (login o conexión recuperada) se vuelve a pedir:
  // antes del login `/api/negocio` contesta 401 y quedaba el respaldo.
  useEffect(() => {
    if (dataMode === "real" && conexion === "conectada") {
      void recargarNegocio();
      // …y si este usuario puede ver la otra marca (el selector de arriba).
      void cargarMarcas(true);
    }
  }, [dataMode, conexion, usuario?.id]);

  // El inventario por archivo (Competimotor): con Contífico `porArchivo` es
  // false y ni la entrada ni el aviso existen. Se vuelve a pedir cada 10 min
  // para que el aviso de «más de un día» aparezca solo.
  const inventario = useInventario();
  const cargarInventario = useInventario((s) => s.cargar);
  useEffect(() => {
    if (dataMode !== "real" || conexion !== "conectada") return;
    void cargarInventario();
    const t = setInterval(() => void cargarInventario(), 10 * 60_000);
    return () => clearInterval(t);
  }, [dataMode, conexion, usuario?.id, cargarInventario]);
  const porArchivo = inventario.porArchivo === true;
  const neumo = useNeumo((s) => s.disponible);
  const cargarNeumo = useNeumo((s) => s.cargar);
  useEffect(() => {
    if (dataMode === "real" && conexion === "conectada") void cargarNeumo();
  }, [dataMode, conexion, usuario?.id, cargarNeumo]);
  const conNeumo = neumo === true;

  // «Las dos»: se mira el resumen de las dos marcas y nada más. Las pantallas
  // de siempre son de UNA marca; ahí se entra eligiéndola (data/marca.ts).
  const lasDos = dataMode === "real" && seleccionActual() === "ambas";
  const navVisible = lasDos ? [] : NAV.filter((item) =>
    (!item.requiere || phases[item.requiere]) && pantallaPermitida(item.id, phases, permisos, porArchivo, conNeumo));
  const navMovil = navVisible.filter((item) => !item.soloEscritorio);
  // «Herramientas»: Inventario, Promociones, Validar y Cotizador, plegadas al final del rail.
  const herramientas = navVisible.filter((item) => item.herramienta);
  const enHerramienta = herramientas.some((item) => item.id === route.vista);
  const [herramientasAbiertas, setHerramientasAbiertas] = useState(herramientasGuardadas);
  const alternarHerramientas = () => {
    const abrir = !herramientasAbiertas;
    setHerramientasAbiertas(abrir);
    try { window.localStorage.setItem(HERRAMIENTAS_ABIERTAS, abrir ? "1" : "0"); } catch { /* sin almacenamiento: no se recuerda */ }
  };
  // Entrar a una herramienta por enlace (o desde un aviso) abre el grupo: nunca
  // se está en una pantalla que el menú no muestra.
  useEffect(() => {
    if (enHerramienta) setHerramientasAbiertas(true);
  }, [enHerramienta]);
  const faseActiva = phases.fase4 ? 4 : phases.fase3 ? 3 : phases.fase2 ? 2 : 1;
  // El gate solo aplica al producto real; el demo usa fixtures y no tiene clave.
  const bloqueado =
    dataMode === "real" && (conexion === "clave-invalida" || conexion === "sin-conexion");

  // El resumen de las dos solo existe con «Las dos» elegida, y con ella elegida
  // no hay otra pantalla: un enlace a mano no deja el panel a medias.
  useEffect(() => {
    if (lasDos && route.vista !== "las-dos") navigate("las-dos");
    if (!lasDos && route.vista === "las-dos") navigate("inbox");
  }, [lasDos, route.vista]);

  // Si la fase que habilitaba esta pantalla se apaga, se vuelve al Inbox.
  useEffect(() => {
    if (lasDos) return;
    // Mientras no se sabe si el negocio va por archivo, no se echa a nadie de Inventario.
    if (route.vista === "inventario" && inventario.porArchivo === null) return;
    if (route.vista === "neumo" && neumo === null) return;
    if (!pantallaPermitida(route.vista, phases, permisos, porArchivo, conNeumo)) {
      // El refugio es la primera pantalla que este usuario SÍ puede ver.
      const refugio = NAV.find((n) =>
        (!n.requiere || phases[n.requiere]) && pantallaPermitida(n.id, phases, permisos, porArchivo));
      navigate((refugio?.id ?? "inbox") as Parameters<typeof navigate>[0]);
    }
  }, [route.vista, phases, permisos, porArchivo, inventario.porArchivo, neumo, conNeumo]);

  // En el teléfono Pipeline, Cotizador, Inventario y Promociones no existen: un enlace viejo cae en el Inbox.
  useEffect(() => {
    if (movil && NAV.some((n) => n.soloEscritorio && n.id === route.vista)) navigate("inbox");
  }, [movil, route.vista]);

  useEffect(() => {
    void init();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const clickMecanico = (event: MouseEvent) => {
      if (!(event.target instanceof Element)) return;
      const button = event.target.closest("button");
      if (button && !button.disabled) sonidoBoton();
    };
    document.addEventListener("click", clickMecanico);
    return () => document.removeEventListener("click", clickMecanico);
  }, []);

  const abiertos = tickets.filter((t) => t.estado === "abierto").length;
  // Para cerrar se recarga con cada cambio de tickets (los «sync» del bot):
  // así el número del rail baja solo cuando alguien le escribe a un cliente.
  const paraCerrar = useParaCerrar((s) => s.datos);
  const cargarParaCerrar = useParaCerrar((s) => s.cargar);
  useEffect(() => {
    if (dataMode !== "real" || !permisos.verKanban) return;
    const t = setTimeout(() => void cargarParaCerrar(), 800);
    return () => clearTimeout(t);
  }, [tickets, dataMode, permisos.verKanban, cargarParaCerrar]);
  const faltan = faltanHoy(paraCerrar);
  // Avisos: la campana se entera con cada cambio (los «sync» del bot), igual que Para cerrar.
  const cargarAvisos = useAvisos((a) => a.cargar);
  const nuevos = useAvisos(avisosNuevos);
  useEffect(() => {
    if (dataMode !== "real" || conexion !== "conectada") return;
    const t = setTimeout(() => void cargarAvisos(), 1200);
    return () => clearTimeout(t);
  }, [tickets, dataMode, conexion, cargarAvisos]);
  const enAvisos = route.vista === "avisos";
  const meta = TITULOS[route.vista];
  const enTicket = route.vista === "ticket";
  const enAjustes = route.vista === "ajustes" || route.vista === "settings";

  const toggleSonido = () => {
    const next = !audioOn;
    setSonidoActivo(next);
    setAudioOn(next);
  };

  return (
    <MotionConfig reducedMotion="user">
      <div className="flex h-full">
        {/* ── Rail (escritorio) ── */}
        <aside className="hidden w-56 shrink-0 flex-col border-r border-line px-4 pt-[22px] pb-5 md:flex">
          <div className="flex flex-col gap-0.5 px-3 pb-[26px]">
            <SelectorDeMarca nombre={negocio.nombre} />
            <span className="text-[12px] text-text2">Hub de ventas</span>
          </div>
          <nav className="flex flex-col gap-0.5" aria-label="Principal">
            {lasDos && ([
              { sub: "", label: "Resumen", icon: <IconSliders size={18} /> },
              { sub: "metricas", label: "Métricas", icon: <IconChart size={18} /> },
              { sub: "inbox", label: "Inbox", icon: <IconInbox size={18} /> },
              { sub: "pipeline", label: "Pipeline", icon: <IconKanban size={18} /> },
              { sub: "para-cerrar", label: "Para cerrar", icon: <IconDiana size={18} /> },
              { sub: "promociones", label: "Promociones", icon: <IconEtiqueta size={18} /> },
            ] as const).map((x) => (
              <NavItem
                key={x.sub}
                activo={route.vista === "las-dos" && (route.sub ?? "") === x.sub}
                onClick={() => navigate(x.sub ? `las-dos/${x.sub}` : "las-dos")}
                icon={x.icon}
                label={x.label}
              />
            ))}
            {navVisible.filter((item) => !item.herramienta).map((item) => (
              <NavItem
                key={item.id}
                activo={navActivo(route) === item.id}
                onClick={() => navigate(item.id)}
                icon={<item.icon size={18} />}
                label={item.label}
                tour={`nav-${item.id}`}
                aside={item.id === "inbox" && abiertos > 0 ? abiertos : item.id === "para-cerrar" && faltan ? faltan : undefined}
              />
            ))}
            {herramientas.length > 0 && (
              <>
                <button
                  type="button"
                  onClick={alternarHerramientas}
                  aria-expanded={herramientasAbiertas}
                  aria-controls="nav-herramientas"
                  data-testid="nav-herramientas"
                  className={`mt-1.5 flex h-10 items-center gap-3 rounded-[6px] px-3 text-[14px] font-medium transition-colors hover:bg-black/[.03] ${
                    !herramientasAbiertas && enHerramienta ? "bg-signal-tint font-semibold text-signal" : "text-text"
                  }`}
                >
                  <IconSliders size={18} />
                  <span className="flex-1 text-left">Herramientas</span>
                  <IconChevronR size={15} className={`text-text2 transition-transform ${herramientasAbiertas ? "rotate-90" : ""}`} />
                </button>
                {herramientasAbiertas && (
                  <div id="nav-herramientas" className="ml-[21px] flex flex-col gap-0.5 border-l border-line pl-2">
                    {herramientas.map((item) => (
                      <NavItem
                        key={item.id}
                        activo={navActivo(route) === item.id}
                        onClick={() => navigate(item.id)}
                        icon={<item.icon size={16} />}
                        label={item.label}
                        tour={`nav-${item.id}`}
                        className="!h-9 !text-[13px]"
                      />
                    ))}
                  </div>
                )}
              </>
            )}
          </nav>

          <div className="mt-auto flex flex-col gap-0.5">
            {!lasDos && <EstadoBot activo={power.activo} />}
            <button
              type="button"
              onClick={toggleSonido}
              aria-pressed={audioOn}
              className="flex h-9 items-center gap-3 rounded-[6px] px-3 text-[13px] text-text2 transition-colors hover:bg-black/[.03] hover:text-text"
            >
              {audioOn ? <IconSonido size={18} /> : <IconSilencio size={18} />}
              <span className="flex-1 text-left">{audioOn ? "Sonido activado" : "Sonido apagado"}</span>
            </button>
            {dataMode === "real" && !lasDos && (
              <NavItem
                activo={enAvisos}
                onClick={() => navigate("avisos")}
                icon={<IconCampana size={18} />}
                label="Avisos"
                aside={nuevos || undefined}
              />
            )}
            {!lasDos && pantallaPermitida("ajustes", phases, permisos) && (
              <NavItem
                activo={enAjustes}
                onClick={() => navigate("ajustes")}
                icon={<IconAjustes size={18} />}
                label="Ajustes"
                tour="nav-ajustes"
                className="mt-1.5"
              />
            )}

            {/* Sesión y entorno: lo mínimo, en voz baja */}
            <div className="mt-3 flex flex-col gap-2 border-t border-line px-1 pt-3">
              {dataMode === "real" ? (
                <ConnectionChip estado={conexion} fase={faseActiva} onClick={() => navigate("settings")} />
              ) : (
                <button
                  type="button"
                  onClick={toggleDemo}
                  className="btn-quiet flex h-8 items-center justify-center gap-2 rounded-[6px] text-[12px]"
                >
                  {demo ? <IconStop size={12} /> : <IconPlay size={12} />}
                  {demo ? "Detener demo" : "Correr demo"}
                </button>
              )}
              <div className="flex items-center justify-between gap-2">
                {dataMode === "real" && hasAdminKey() ? <UserChip nombre={usuario?.nombre ?? null} /> : <span />}
                <VersionBadge />
              </div>
              {dataMode === "real" && hasAdminKey() && (
                <SalirButton nombre={usuario?.nombre ?? null} onSalir={salir} className="h-8 justify-center text-[12px]" />
              )}
            </div>
          </div>
        </aside>

        {/* ── Contenido ── */}
        <div className="flex min-w-0 flex-1 flex-col">
          {/* Cabecera del teléfono: título, estado del bot, sonido y Ajustes */}
          {!enTicket && (
            <header className="flex items-center justify-between px-5 pt-[calc(14px+env(safe-area-inset-top))] pb-1 md:hidden">
              <div className="flex flex-col gap-0.5">
                {/* Con acceso a las dos marcas: de cuál es lo que se está viendo, y se cambia tocándolo. */}
                {dataMode === "real" && <SelectorDeMarca nombre={negocio.nombre} compacto />}
                <h1 className="text-[20px] font-semibold tracking-[-0.01em]">{meta.titulo}</h1>
                {!lasDos && <EstadoBot activo={power.activo} compacto />}
              </div>
              <div className="flex items-center">
                {dataMode === "real" && !lasDos && (
                  <button type="button" onClick={() => navigate("avisos")} aria-label={nuevos ? `Avisos: ${nuevos} nuevos` : "Avisos"} data-testid="campana" className={`relative grid h-11 w-11 place-items-center ${enAvisos ? "text-signal" : "text-text"}`}>
                    <IconCampana size={20} />
                    {nuevos > 0 && <span className="tnum absolute top-1.5 right-1 grid h-[17px] min-w-[17px] place-items-center rounded-full bg-signal px-1 font-mono text-[10px] font-bold text-white">{nuevos > 9 ? "9+" : nuevos}</span>}
                  </button>
                )}
                {!lasDos && (
                  <button type="button" onClick={() => void refrescarTodo()} aria-label="Refrescar" data-testid="refrescar" className="grid h-11 w-11 place-items-center text-text">
                    <IconRefresh size={20} className={refrescando ? "animate-spin" : ""} />
                  </button>
                )}
                <button type="button" onClick={toggleSonido} aria-pressed={audioOn} aria-label={audioOn ? "Apagar sonidos" : "Activar sonidos"} className="grid h-11 w-11 place-items-center text-text2">
                  {audioOn ? <IconSonido size={20} /> : <IconSilencio size={20} />}
                </button>
                {!lasDos && pantallaPermitida("ajustes", phases, permisos) && (
                  <button type="button" onClick={() => navigate("ajustes")} aria-label="Ajustes" className={`grid h-11 w-11 place-items-center ${enAjustes ? "text-signal" : "text-text"}`}>
                    <IconAjustes size={20} />
                  </button>
                )}
              </div>
            </header>
          )}

          {/* Cabecera de escritorio para las pantallas que aún no dibujan la suya */}
          {!CABECERA_PROPIA.has(route.vista) && (
            <div className="hidden md:block">
              <PageHeader titulo={meta.titulo} sub={meta.sub} />
            </div>
          )}

          {porArchivo && !lasDos && route.vista !== "inventario" && !enTicket && inventarioViejo(inventario.estado) && (
            <AvisoInventarioViejo estado={inventario.estado} movil={movil} />
          )}

          {versionNueva && (
            <button
              type="button"
              onClick={actualizarApp}
              data-testid="version-nueva"
              className="mx-4 mt-2 flex items-center justify-between gap-3 rounded-[8px] bg-text px-4 py-2.5 text-left text-[14px] font-medium text-white md:mx-8 md:mt-4"
            >
              <span>Hay una versión nueva del panel.</span>
              <span className="font-semibold whitespace-nowrap underline underline-offset-[3px]">Actualizar</span>
            </button>
          )}

          <main className={`min-h-0 flex-1 ${enTicket || lasDos ? "" : "pb-[92px] md:pb-0"}`}>
            {/* Cambiar la `key` desmonta la pantalla anterior de inmediato. Sin
                animación de entrada: el producto abre en una tarea, no en una
                coreografía. */}
            <div key={enTicket ? `ticket-${route.id}` : route.vista} className="h-full">
              {route.vista === "inbox" && <Inbox />}
              {route.vista === "pipeline" && <Pipeline />}
              {route.vista === "para-cerrar" && <ParaCerrar />}
              {route.vista === "reactivacion" && <Reactivacion />}
              {route.vista === "dashboard" && phases.fase3 && <Dashboard />}
              {route.vista === "neumo" && conNeumo && <Neumo />}
              {route.vista === "ajustes" && <Ajustes />}
              {route.vista === "cotizador" && phases.fase3 && <Cotizador />}
              {route.vista === "inventario" && <Inventario />}
              {route.vista === "promociones" && <Promociones />}
              {route.vista === "validar" && <Validar />}
              {route.vista === "avisos" && <Avisos />}
              {route.vista === "settings" && <Settings />}
              {route.vista === "las-dos" && <LasDos sub={route.sub} />}
              {route.vista === "ticket" && (cargando
                // Nunca en blanco: abrir desde una notificación entra directo
                // aquí, antes de que llegue la lista.
                ? <AbriendoChat />
                : <TicketDetail id={route.id} />)}
            </div>
          </main>
        </div>

        {/* ── Barra inferior (teléfono). Dentro de una conversación no hay
            tabs, como en cualquier app de mensajes. ── */}
        {!enTicket && !lasDos && (
          <nav
            className="fixed inset-x-0 bottom-0 z-20 grid border-t border-line bg-bg px-2 pt-2 md:hidden"
            style={{ gridTemplateColumns: `repeat(${navMovil.length}, minmax(0, 1fr))`, paddingBottom: "max(12px, env(safe-area-inset-bottom))" }}
            aria-label="Principal"
          >
            {navMovil.map((item) => {
              const activo = navActivo(route) === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => navigate(item.id)}
                  className={`flex h-12 flex-col items-center justify-center gap-1 text-[11px] ${activo ? "font-semibold text-signal" : "font-medium text-text"}`}
                  data-tour={`nav-${item.id}`}
                  aria-current={activo ? "page" : undefined}
                >
                  <item.icon size={22} />
                  {item.label}
                </button>
              );
            })}
          </nav>
        )}

        <AvisosAlAbrir />
        <Toasts />
        <Confetti />
        {bloqueado && <ConnectionGate estado={conexion as "clave-invalida" | "sin-conexion"} />}
      </div>
    </MotionConfig>
  );
}

/** ¿Pantalla de teléfono? El mismo corte que `md:` de Tailwind. */
function useEsMovil(): boolean {
  const [movil, setMovil] = useState(() => window.matchMedia("(max-width: 767px)").matches);
  useEffect(() => {
    const mq = window.matchMedia("(max-width: 767px)");
    const sync = () => setMovil(mq.matches);
    mq.addEventListener("change", sync);
    return () => mq.removeEventListener("change", sync);
  }, []);
  return movil;
}

function NavItem({
  activo,
  onClick,
  icon,
  label,
  aside,
  tour,
  className = "",
}: {
  activo: boolean;
  onClick: () => void;
  icon: ReactNode;
  label: string;
  aside?: number;
  tour?: string;
  className?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-current={activo ? "page" : undefined}
      data-tour={tour}
      className={`flex h-10 items-center gap-3 rounded-[6px] px-3 text-[14px] transition-colors ${
        activo ? "bg-signal-tint font-semibold text-signal" : "font-medium text-text hover:bg-black/[.03]"
      } ${className}`}
    >
      {icon}
      <span className="flex-1 text-left">{label}</span>
      {aside !== undefined && <span className="tnum font-mono text-[12px] font-medium">{aside}</span>}
    </button>
  );
}

/**
 * El estado del bot es una decisión que se olvida, y olvidarla son clientes
 * escribiendo a un número que no responde. Encendido: punto verde. Apagado:
 * punto de la señal y un toque lleva a Ajustes, que es donde se enciende.
 */
function EstadoBot({ activo, compacto = false }: { activo: boolean; compacto?: boolean }) {
  const contenido = (
    <>
      <span className={`pulse-dot ${activo ? "" : "rojo"}`} style={compacto ? { width: 7, height: 7 } : { margin: "0 5px" }} />
      <span className="flex-1 text-left">{activo ? "Bot contestando" : "Bot apagado"}</span>
    </>
  );
  if (compacto) {
    return activo ? (
      <span className="flex items-center gap-1.5 text-[12px] text-text2">{contenido}</span>
    ) : (
      <button type="button" onClick={() => navigate("ajustes")} className="flex items-center gap-1.5 text-[12px] font-semibold text-signal">{contenido}</button>
    );
  }
  return activo ? (
    <div className="flex h-9 items-center gap-3 px-3 text-[13px]">{contenido}</div>
  ) : (
    <button
      type="button"
      onClick={() => navigate("ajustes")}
      title="El bot no está contestando. Toca para encenderlo."
      className="flex h-9 items-center gap-3 rounded-[6px] px-3 text-[13px] font-semibold text-signal hover:bg-signal-tint"
    >
      {contenido}
    </button>
  );
}

/**
 * Arriba de cualquier pantalla, cuando el inventario por archivo tiene más de
 * un día (o no hay ninguno): imposible de no ver, y lleva a subirlo.
 */
function AvisoInventarioViejo({ estado, movil = false }: { estado: EstadoInventario | null; movil?: boolean }) {
  const cuando = estado
    ? (() => {
      const dias = Math.floor(horasDelInventario(estado) / 24);
      const dia = new Date(fechaDelInventario(estado)).toLocaleDateString("es-EC", { weekday: "long", day: "numeric", month: "short" });
      return `es del ${dia}${dias >= 1 ? ` (hace ${dias === 1 ? "1 día" : `${dias} días`})` : ""}`;
    })()
    : null;
  return (
    <button
      type="button"
      // En el teléfono no hay pantalla de Inventario (24-nov): el aviso informa y no lleva a ningún lado.
      onClick={() => { if (!movil) navigate("inventario"); }}
      data-testid="aviso-inventario-viejo"
      className="mx-5 mt-2 flex items-center gap-2 rounded-[6px] bg-signal-tint px-3 py-2.5 text-left text-[13px] text-signal md:mx-8 md:mt-4"
    >
      <IconAlert size={16} className="shrink-0" />
      <span className="flex-1">
        {cuando ? <><b>El inventario tiene más de un día</b>: {cuando}.</> : <b>No hay inventario cargado: el bot no tiene llantas para cotizar.</b>}
        {movil && " Se sube desde la computadora."}
      </span>
      {!movil && <span className="font-semibold whitespace-nowrap underline">Subir el de hoy</span>}
    </button>
  );
}
