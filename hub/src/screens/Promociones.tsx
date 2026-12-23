import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { IconAlert, IconCheck, IconDoc, IconEtiqueta, IconPlus } from "../components/icons";
import { Panel, Segmented } from "../components/ui";
import { useAros } from "../data/aros";
import { navigate } from "../router";
import { Cuentas, Insignia, Interruptor, SeccionBeneficios, SeccionDiseno, SeccionTemporada, VistaPrevia, usePiezas, type Piezas } from "../components/piezas";
import {
  bajarExcel, cambiar, crear, detalle, leerExcel, listar, quitar,
  type BorradorDePromocion, type EjemploDeBorrador, type Estado, type FocoDeVistaPrevia, type FueraDeLaVista,
  type LlantaDeLaVista, type Parametros, type PromocionGuardada, type TipoDePromocion, type TipoParaElPanel, type Vista,
} from "../data/promociones";

/**
 * PROMOCIONES (24-nov-2026). El negocio arma sus promociones solo, sin pedirle
 * nada a AutoVenta: elige el tipo, le pone nombre, texto y fechas, baja un Excel
 * con su stock y el precio de hoy, lo llena, lo sube, VE cómo queda cada llanta
 * y guarda. Después la prende y la apaga con un interruptor.
 *
 * Las cuentas no viven acá: el servidor calcula el precio, el porcentaje y dice
 * en palabras qué fila no entra y por qué.
 *
 * Desde el mismo 24-nov esta pantalla es también lo que era Ajustes → Piezas
 * (Manuel: «combina el tab de Piezas a que salga junto con el de Promociones»):
 * tres pasos —el precio, lo que incluye, cómo se ve— y a la derecha la
 * cotización tal como le llega al cliente, que cambia con cada toque
 * (`components/piezas.tsx`).
 *
 * 3-dic-2026 — Manuel: «ya está bien, pero no puedo VER lo que estoy armando».
 * La imagen de la derecha ahora sigue a lo que se toca: prender o apagar una
 * promoción la muestra en una de SUS llantas, y «Nueva promoción» la dibuja
 * mientras se llena el formulario, sin guardar nada (la arma el servidor con
 * los mismos renderizadores de la cotización real). Cada promoción lleva su
 * insignia («−25 %», «−$20», «4x3», «Regalo») para no confundir una con otra.
 */

const plata = (n: number) => `$${n.toFixed(2)}`;
const MESES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sept", "oct", "nov", "dic"];
const dia = (d: string) => {
  const [, m, dd] = d.split("-").map(Number);
  return `${dd} ${MESES[m - 1]}`;
};
function fechas(p: { desde: string | null; hasta: string | null }): string {
  if (p.desde && p.hasta) return `Del ${dia(p.desde)} al ${dia(p.hasta)}`;
  if (p.hasta) return `Hasta el ${dia(p.hasta)}`;
  if (p.desde) return `Desde el ${dia(p.desde)}, sin fecha de fin`;
  return "Sin fecha de fin";
}

const ESTADO: Record<Estado, { texto: string; clase: string }> = {
  activa: { texto: "Activa", clase: "bg-ok/10 text-ok" },
  apagada: { texto: "Apagada", clase: "bg-line text-text2" },
  programada: { texto: "Programada", clase: "bg-warn/10 text-warn" },
  vencida: { texto: "Vencida", clase: "bg-line text-text2" },
};

const CAMPO = "h-10 w-full rounded-[6px] border border-line-strong bg-bg px-3 text-[14px] outline-none focus:border-signal";

type Paso = "promociones" | "incluye" | "diseno";
const PASOS: { valor: Paso; label: string }[] = [
  { valor: "promociones", label: "Promociones" },
  { valor: "incluye", label: "Lo que incluye" },
  { valor: "diseno", label: "Diseño" },
];

export function Promociones() {
  const [tipos, setTipos] = useState<TipoParaElPanel[]>([]);
  const [promos, setPromos] = useState<PromocionGuardada[] | null>(null);
  const [llantas, setLlantas] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [creando, setCreando] = useState(false);
  const [paso, setPaso] = useState<Paso>("promociones");
  const piezas = usePiezas();
  const { refrescar } = piezas;

  const cargar = useCallback(async () => {
    try {
      const data = await listar();
      setTipos(data.tipos);
      setPromos(data.promociones);
      setLlantas(data.llantasEnInventario);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudieron leer las promociones");
    }
  }, []);

  useEffect(() => { void cargar(); }, [cargar]);

  // Una promoción que cambia mueve el precio: la vista previa se vuelve a pedir.
  const reemplazar = (p: PromocionGuardada) => {
    setPromos((lista) => (lista ?? []).map((x) => (x.id === p.id ? p : x)));
    refrescar();
  };
  // El interruptor cambia en la pantalla en el mismo toque, sin esperar al
  // servidor. La imagen no se vuelve a pedir todavía: el servidor aún no lo sabe.
  const adelantado = (p: PromocionGuardada) => setPromos((lista) => (lista ?? []).map((x) => (x.id === p.id ? p : x)));

  // Mientras el negocio lee la lista, se va dibujando cada promoción: al tocar
  // «Ver cómo le llega al cliente» o un interruptor, la imagen ya está.
  const { adelantar, cargando: piezasCargando } = piezas;
  const ids = (promos ?? []).map((p) => p.id).join(",");
  useEffect(() => {
    if (piezasCargando || creando || !ids) return;
    return adelantar(ids.split(",").slice(0, 8).map((id) => ({ clase: "promocion" as const, id: Number(id) })));
  }, [ids, piezasCargando, creando, adelantar]);

  // La vista previa se queda SIEMPRE a la derecha, también al armar una
  // promoción nueva: es donde se ve lo que se está armando. (Hasta el 3-dic se
  // escondía mientras se creaba, justo cuando más falta hacía.)
  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto grid max-w-[1360px] items-start gap-4 px-5 pt-3 pb-12 md:px-8 md:pt-0 xl:grid-cols-[minmax(0,1fr)_420px]">
        <div className="flex min-w-0 flex-col gap-4">
          {!creando && (
            <div className="overflow-x-auto">
              <Segmented id="promociones" valor={paso} onChange={setPaso} opciones={PASOS} />
            </div>
          )}

          {error && <Aviso tono="mal">{error}</Aviso>}
          {piezas.error && <Aviso tono="mal">{piezas.error}</Aviso>}

          {paso === "promociones" && (
            <>
              {!creando && (
                <Panel className="flex flex-wrap items-center justify-between gap-3 p-5 md:px-6">
                  <div className="min-w-0">
                    <h2 className="text-[17px] font-semibold tracking-[-0.01em]">Sus promociones</h2>
                    <p className="mt-0.5 text-[13px] text-text2">
                      El bot las cotiza solo, con el precio tachado y el porcentaje. Usted las prende y las apaga, y a la derecha ve cómo le llega al cliente.
                    </p>
                  </div>
                  <button type="button" className="btn-signal inline-flex h-11 items-center gap-2 rounded-[6px] px-5 text-[14px] font-semibold" onClick={() => { piezas.mirar(null); setCreando(true); }} data-testid="nueva-promocion">
                    <IconPlus size={16} /> Nueva promoción
                  </button>
                </Panel>
              )}

              {creando && (
                <Asistente
                  tipos={tipos}
                  llantasEnInventario={llantas}
                  p={piezas}
                  onCancelar={() => { setCreando(false); piezas.mirar(null); }}
                  onGuardada={(nueva) => {
                    setCreando(false);
                    void cargar();
                    refrescar();
                    // Recién guardada: se queda a la vista, ya como promoción de verdad.
                    piezas.mirar({ clase: "promocion", id: nueva.id }, nueva.nombre);
                  }}
                />
              )}

              {promos === null && !error && <Panel className="p-6 text-[13px] text-text2">Leyendo las promociones…</Panel>}

              {promos?.length === 0 && !creando && (
                <Panel className="flex flex-col items-center gap-2 px-6 py-10 text-center">
                  <IconEtiqueta size={28} className="text-text2" />
                  <p className="text-[15px] font-semibold">Todavía no hay promociones</p>
                  <p className="max-w-[46ch] text-[13px] text-text2">
                    Toque «Nueva promoción», elija el tipo y siga los pasos. En unos minutos el bot la está cotizando.
                  </p>
                </Panel>
              )}

              {promos?.map((p) => (
                <Tarjeta
                  key={p.id} promo={p} p={piezas} onCambio={reemplazar} onAdelantado={adelantado}
                  onQuitada={() => {
                    if (piezas.foco && "id" in piezas.foco && piezas.foco.id === p.id) piezas.mirar(null);
                    void cargar();
                    refrescar();
                  }}
                />
              ))}

              {!creando && <ArosEnOferta />}
              {!creando && <SeccionTemporada onError={(e) => setError(e || null)} onCambio={refrescar} />}
            </>
          )}

          {paso === "incluye" && !piezas.cargando && <SeccionBeneficios p={piezas} />}
          {paso === "diseno" && !piezas.cargando && <SeccionDiseno p={piezas} />}
        </div>

        <VistaPrevia p={piezas} />
      </div>
    </div>
  );
}

/** Las ofertas de aros se prenden aro por aro en su pantalla; acá se ve cuáles hay (22-dic-2026). */
function ArosEnOferta() {
  const { habilitada, aros } = useAros();
  if (!habilitada) return null;
  const enOferta = aros.filter((a) => a.oferta && !a.oculto);
  const precio = (n: number | null) => (n === null ? "Sin precio" : `$${n}`);
  return (
    <Panel className="flex flex-col gap-3 p-5 md:px-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-[17px] font-semibold tracking-[-0.01em]">Aros en oferta</h2>
          <p className="mt-0.5 text-[13px] text-text2">{enOferta.length} modelos salen con el sello «OFERTA» y el bot los muestra primero.</p>
        </div>
        <button type="button" className="btn-quiet h-10 rounded-[6px] px-4 text-[13px] font-semibold" onClick={() => navigate("aros")}>Elegir los que van en oferta</button>
      </div>
      <div className="flex gap-2.5 overflow-x-auto pb-1">
        {enOferta.map((a) => (
          <div key={a.id} className="w-[112px] shrink-0 overflow-hidden rounded-[8px] border border-line">
            {a.foto && <img src={a.foto} alt={`Aro ${a.codigo}`} loading="lazy" className="aspect-square w-full bg-[#eeeff1] object-cover" />}
            <div className="p-2">
              <p className="truncate text-[12px] font-semibold">{a.codigo}</p>
              <p className="font-mono text-[12px]">{precio(a.precioSinServicio ?? a.precioConServicio)}</p>
            </div>
          </div>
        ))}
      </div>
    </Panel>
  );
}

// ── Piezas chicas ───────────────────────────────────────────────────────────

function Aviso({ tono, children }: { tono: "bien" | "mal" | "ojo"; children: ReactNode }) {
  const clase = tono === "mal" ? "border-signal/30 bg-signal-tint text-signal" : tono === "ojo" ? "border-warn/40 bg-bg text-text" : "border-line bg-bg text-text";
  const Icono = tono === "bien" ? IconCheck : IconAlert;
  return (
    <div className={`flex items-start gap-2 rounded-[6px] border p-3 text-[13px] ${clase}`} role={tono === "mal" ? "alert" : "status"}>
      <Icono size={16} className={`mt-px shrink-0 ${tono === "bien" ? "text-ok" : tono === "ojo" ? "text-warn" : ""}`} />
      <span className="min-w-0">{children}</span>
    </div>
  );
}

function Etiqueta({ texto, ayuda, children }: { texto: string; ayuda?: string; children: ReactNode }) {
  return (
    <label className="flex min-w-0 flex-col gap-1">
      <span className="text-[12px] font-semibold text-text2">{texto}</span>
      {children}
      {ayuda && <span className="text-[12px] text-text3">{ayuda}</span>}
    </label>
  );
}

function CamposDelTipo({ tipo, valor, onCambio }: { tipo: TipoParaElPanel; valor: Parametros; onCambio: (p: Parametros) => void }) {
  const numero = (v: string) => (v === "" ? undefined : Number(v));
  if (tipo.pide.includes("lleva_paga")) {
    return (
      <div className="grid grid-cols-2 gap-3">
        <Etiqueta texto="Lleva" ayuda="Cuántas llantas se lleva">
          <input className={CAMPO} type="number" min={2} max={12} inputMode="numeric" value={valor.lleva ?? ""} onChange={(e) => onCambio({ ...valor, lleva: numero(e.target.value) })} />
        </Etiqueta>
        <Etiqueta texto="Paga" ayuda="Cuántas paga">
          <input className={CAMPO} type="number" min={1} max={11} inputMode="numeric" value={valor.paga ?? ""} onChange={(e) => onCambio({ ...valor, paga: numero(e.target.value) })} />
        </Etiqueta>
      </div>
    );
  }
  if (tipo.pide.includes("posicion_porcentaje")) {
    return (
      <div className="grid grid-cols-2 gap-3">
        <Etiqueta texto="Qué llanta lleva el descuento" ayuda="2 = cada segunda llanta">
          <select className={CAMPO} value={valor.posicion ?? ""} onChange={(e) => onCambio({ ...valor, posicion: numero(e.target.value) })}>
            <option value="">Elija…</option>
            <option value={2}>La 2.ª</option>
            <option value={3}>La 3.ª</option>
            <option value={4}>La 4.ª</option>
          </select>
        </Etiqueta>
        <Etiqueta texto="% de descuento en esa llanta" ayuda="100 = gratis">
          <input className={CAMPO} type="number" min={1} max={100} inputMode="decimal" value={valor.porcentaje ?? ""} onChange={(e) => onCambio({ ...valor, porcentaje: numero(e.target.value) })} />
        </Etiqueta>
      </div>
    );
  }
  if (tipo.pide.includes("escalones")) {
    const escalones = valor.escalones ?? [];
    const poner = (i: number, cambio: Partial<{ desde: number; porcentaje: number }>) =>
      onCambio({ ...valor, escalones: escalones.map((e, k) => (k === i ? { ...e, ...cambio } : e)) });
    return (
      <div className="flex flex-col gap-2">
        <span className="text-[12px] font-semibold text-text2">Escalones</span>
        {escalones.map((e, i) => (
          <div key={i} className="flex flex-wrap items-center gap-2 text-[13px]">
            Desde
            <input className={`${CAMPO} !w-20`} type="number" min={1} max={40} inputMode="numeric" value={Number.isFinite(e.desde) ? e.desde : ""} onChange={(ev) => poner(i, { desde: Number(ev.target.value) })} />
            llantas:
            <input className={`${CAMPO} !w-20`} type="number" min={1} max={99} inputMode="decimal" value={Number.isFinite(e.porcentaje) ? e.porcentaje : ""} onChange={(ev) => poner(i, { porcentaje: Number(ev.target.value) })} />
            % menos
            <button type="button" className="btn-quiet h-9 rounded-[6px] px-3 text-[12px]" onClick={() => onCambio({ ...valor, escalones: escalones.filter((_, k) => k !== i) })}>Quitar</button>
          </div>
        ))}
        <button type="button" className="btn-quiet h-9 self-start rounded-[6px] px-3 text-[13px]" onClick={() => onCambio({ ...valor, escalones: [...escalones, { desde: escalones.length ? 4 : 2, porcentaje: 5 }] })}>
          + Agregar escalón
        </button>
      </div>
    );
  }
  if (tipo.pide.includes("regalo")) {
    return (
      <Etiqueta texto="Qué se lleva de regalo" ayuda="Sale tal cual en la cotización">
        <input className={CAMPO} maxLength={140} placeholder="Alineación gratis" value={valor.regalo ?? ""} onChange={(e) => onCambio({ ...valor, regalo: e.target.value })} />
      </Etiqueta>
    );
  }
  return null;
}

/** ¿Faltan parámetros? Devuelve qué falta, en palabras, o null. */
function faltaDelTipo(tipo: TipoParaElPanel, p: Parametros): string | null {
  if (tipo.pide.includes("lleva_paga")) {
    if (!p.lleva || !p.paga) return "Diga cuántas lleva y cuántas paga.";
    if (p.paga >= p.lleva) return "«Paga» tiene que ser menor que «lleva».";
  }
  if (tipo.pide.includes("posicion_porcentaje") && (!p.posicion || !p.porcentaje)) return "Elija qué llanta lleva el descuento y de cuánto.";
  if (tipo.pide.includes("escalones") && !(p.escalones ?? []).length) return "Agregue al menos un escalón.";
  if (tipo.pide.includes("regalo") && !(p.regalo ?? "").trim()) return "Escriba qué se lleva de regalo.";
  return null;
}

/** Bajar el Excel, llenarlo, subirlo. Devuelve la vista previa a quien lo usa. */
function ExcelDeIdaYVuelta({ tipo, parametros, bajar, onVista, bloqueado }: {
  tipo: TipoDePromocion;
  parametros: Parametros;
  bajar: () => Promise<void>;
  onVista: (v: Vista | null) => void;
  bloqueado?: string | null;
}) {
  const [ocupado, setOcupado] = useState<"bajando" | "subiendo" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [archivo, setArchivo] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);

  const bajarlo = async () => {
    setOcupado("bajando");
    setError(null);
    try { await bajar(); } catch (e) { setError(e instanceof Error ? e.message : "No se pudo bajar el Excel"); } finally { setOcupado(null); }
  };
  const subir = async (f: File) => {
    setOcupado("subiendo");
    setError(null);
    onVista(null);
    try {
      onVista(await leerExcel(tipo, parametros, f));
      setArchivo(f.name);
    } catch (e) {
      setArchivo(null);
      setError(e instanceof Error ? e.message : "No se pudo leer el archivo");
    } finally {
      setOcupado(null);
      if (input.current) input.current.value = "";
    }
  };

  return (
    <div className="flex flex-col gap-3">
      {bloqueado && <Aviso tono="ojo">{bloqueado}</Aviso>}
      <div className="grid gap-3 md:grid-cols-2">
        <div className="flex flex-col gap-2 rounded-[8px] border border-line p-4">
          <p className="text-[13px] font-semibold">1. Baje el Excel</p>
          <p className="text-[12px] text-text2">Trae todas sus llantas con el stock y el precio de hoy. Llene solo las columnas amarillas.</p>
          <button type="button" disabled={Boolean(bloqueado) || ocupado !== null} className="btn-quiet mt-auto inline-flex h-11 items-center justify-center gap-2 rounded-[6px] px-4 text-[14px] font-semibold" onClick={() => void bajarlo()} data-testid="bajar-excel">
            <IconDoc size={16} /> {ocupado === "bajando" ? "Preparando…" : "Bajar el Excel"}
          </button>
        </div>
        <div className="flex flex-col gap-2 rounded-[8px] border border-line p-4">
          <p className="text-[13px] font-semibold">2. Súbalo lleno</p>
          <p className="text-[12px] text-text2">Antes de guardar va a ver cómo queda cada llanta. Lo que deje vacío queda fuera.</p>
          <button type="button" disabled={Boolean(bloqueado) || ocupado !== null} className="btn-signal mt-auto inline-flex h-11 items-center justify-center rounded-[6px] px-4 text-[14px] font-semibold" onClick={() => input.current?.click()} data-testid="subir-excel">
            {ocupado === "subiendo" ? "Leyendo…" : archivo ? "Subir otro archivo" : "Subir el Excel lleno"}
          </button>
          <input
            ref={input}
            type="file"
            accept=".xls,.xlsx,.csv,text/csv,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            className="hidden"
            onChange={(e) => { const f = e.target.files?.[0]; if (f) void subir(f); }}
          />
        </div>
      </div>
      {error && <Aviso tono="mal">{error}</Aviso>}
    </div>
  );
}

function TablaDeLlantas({ entran, noEntran, sinLlenar, onElegir, elegida }: {
  entran: LlantaDeLaVista[]; noEntran: FueraDeLaVista[]; sinLlenar?: number;
  /** Tocar una llanta la dibuja a la derecha. */
  onElegir?: (codigo: string) => void;
  /** La que se está viendo a la derecha. */
  elegida?: string | null;
}) {
  const [todas, setTodas] = useState(false);
  const esLaElegida = (codigo: string) => Boolean(elegida) && elegida!.trim().toLowerCase() === codigo.trim().toLowerCase();
  const visibles = todas ? entran : entran.slice(0, 12);
  const conAviso = entran.filter((l) => l.advertencias.length).length;
  const porCantidad = entran.some((l) => l.porCantidad);
  return (
    <div className="flex flex-col gap-3" data-testid="vista-previa">
      {entran.length > 0 ? (
        <Aviso tono="bien">
          <b>{entran.length} {entran.length === 1 ? "llanta entra" : "llantas entran"} en la promoción.</b>
          {noEntran.length > 0 && ` ${noEntran.length} no ${noEntran.length === 1 ? "entra" : "entran"} (abajo dice por qué).`}
          {sinLlenar ? ` ${sinLlenar} quedaron sin llenar y siguen a precio normal.` : ""}
        </Aviso>
      ) : (
        <Aviso tono="mal"><b>Ninguna llanta entra en la promoción.</b> Revise el Excel: abajo dice qué pasó con cada fila.</Aviso>
      )}
      {conAviso > 0 && (
        <Aviso tono="ojo"><b>Revise {conAviso === 1 ? "esta llanta" : `estas ${conAviso} llantas`} antes de guardar:</b> están marcadas abajo. Si están bien, puede guardar igual.</Aviso>
      )}

      {entran.length > 0 && onElegir && (
        <p className="text-[12px] text-text2">Toque una llanta para ver a la derecha cómo le llega al cliente.</p>
      )}
      {entran.length > 0 && (
        <div className="overflow-x-auto rounded-[6px] border border-line">
          <table className="w-full min-w-[520px] text-left text-[13px]">
            <thead className="bg-bg text-[12px] text-text2">
              <tr>
                <th className="px-3 py-2 font-semibold">Llanta</th>
                <th className="px-3 py-2 text-right font-semibold">Hoy</th>
                <th className="px-3 py-2 text-right font-semibold">{porCantidad ? "Con 4 llantas" : "Con la promo"}</th>
                <th className="px-3 py-2 text-right font-semibold">Descuento</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {visibles.map((l) => (
                <tr
                  key={l.codigo}
                  onClick={onElegir ? () => onElegir(l.codigo) : undefined}
                  data-testid={`llanta-${l.codigo}`}
                  className={`${esLaElegida(l.codigo) ? "bg-signal-tint" : l.advertencias.length ? "bg-warn/5" : ""} ${onElegir ? "cursor-pointer hover:bg-bg" : ""}`}
                >
                  <td className="px-3 py-2">
                    {onElegir ? (
                      <button type="button" className="text-left font-semibold underline-offset-2 hover:underline" aria-pressed={esLaElegida(l.codigo)} onClick={(e) => { e.stopPropagation(); onElegir(l.codigo); }}>
                        {l.nombre}
                      </button>
                    ) : <span className="font-semibold">{l.nombre}</span>} <span className="text-text2">{l.medida}</span>
                    {esLaElegida(l.codigo) && <span className="ml-1.5 rounded-full bg-signal px-1.5 py-px text-[11px] font-semibold text-white">a la derecha</span>}
                    <span className="block text-[12px] text-text3">
                      {l.codigo} · stock {l.stock}
                      {l.regla ? ` · ${l.regla}` : ""}
                    </span>
                    {l.porCantidad && (
                      <span className="block text-[12px] text-text2">
                        {l.porCantidad.filter((c) => c.unidad !== null).map((c) => `${c.cantidad} ${c.cantidad === 1 ? "llanta" : "llantas"}: ${plata(c.total)}`).join(" · ") || "Sin rebaja hasta 4 llantas"}
                      </span>
                    )}
                    {l.advertencias.map((a) => (
                      <span key={a} className="mt-0.5 flex items-start gap-1 text-[12px] font-semibold text-warn"><IconAlert size={13} className="mt-px shrink-0" />{a}</span>
                    ))}
                  </td>
                  {/* Tachado solo si hay un precio nuevo al lado: en un regalo el precio de hoy sigue valiendo. */}
                  <td className={`px-3 py-2 text-right font-mono text-text2 ${l.precioPromo !== null ? "line-through" : ""}`}>{plata(l.precioHoy)}</td>
                  <td className="px-3 py-2 text-right font-mono font-semibold">{l.precioPromo !== null ? plata(l.precioPromo) : "—"}</td>
                  <td className="px-3 py-2 text-right font-mono">{l.porcentaje !== null ? `−${l.porcentaje}%` : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {entran.length > 12 && (
            <button type="button" className="w-full border-t border-line px-3 py-2 text-[13px] text-text2 hover:text-text" onClick={() => setTodas(!todas)}>
              {todas ? "Ver menos" : `Ver las ${entran.length} llantas`}
            </button>
          )}
        </div>
      )}

      {noEntran.length > 0 && (
        <div>
          <p className="mb-2 text-[13px] font-semibold">No entran</p>
          <ul className="flex flex-col divide-y divide-line rounded-[6px] border border-line">
            {noEntran.slice(0, 40).map((f, i) => (
              <li key={`${f.codigo}-${i}`} className="px-3 py-2 text-[13px]">
                <span className="font-semibold">{f.nombre ?? f.codigo}</span>
                <span className="text-text2"> — {f.motivo}</span>
                <span className="block text-[12px] text-text3">{f.fila ? `Fila ${f.fila} del Excel · ` : ""}código {f.codigo}</span>
              </li>
            ))}
            {noEntran.length > 40 && <li className="px-3 py-2 text-[12px] text-text2">…y {noEntran.length - 40} más.</li>}
          </ul>
        </div>
      )}
    </div>
  );
}

// ── Nueva promoción, paso a paso ────────────────────────────────────────────

/** Los tipos, agrupados por lo que mueven: así «porcentaje» y «4x3» no se leen como lo mismo. */
const GRUPOS: { id: TipoParaElPanel["grupo"]; titulo: string }[] = [
  { id: "precio", titulo: "Baja el precio de cada llanta" },
  { id: "cantidad", titulo: "El precio depende de cuántas llantas lleva" },
  { id: "regalo", titulo: "No cambia el precio" },
];

/** Los tipos cuyo valor va llanta por llanta en el Excel: mientras no hay Excel, se prueba con uno de ejemplo. */
const CON_EJEMPLO: TipoDePromocion[] = ["precio_nuevo", "porcentaje", "monto", "por_llanta", "juego"];

/**
 * Con qué números nace cada tipo al elegirlo (4-dic-2026): los mismos de su
 * insignia. Así elegir «4x3» ya ES un 4x3 —se dibuja a la derecha en el mismo
 * toque— y el negocio solo cambia el número si quiere otro.
 */
const PARAMETROS_INICIALES: Partial<Record<TipoDePromocion, Parametros>> = {
  nxm: { lleva: 4, paga: 3 },
  enesima: { posicion: 2, porcentaje: 50 },
  escalonado: { escalones: [{ desde: 4, porcentaje: 10 }] },
};

/** El nombre que lleva la promoción si el negocio no escribe uno: lo que es, dicho corto. */
function nombreSugerido(tipo: TipoParaElPanel, p: Parametros): string {
  if (tipo.id === "nxm" && p.lleva && p.paga) return `${p.lleva}x${p.paga}`;
  if (tipo.id === "enesima" && p.posicion && p.porcentaje) return p.porcentaje >= 100 ? `La ${p.posicion}.ª llanta gratis` : `${p.porcentaje} % en la ${p.posicion}.ª llanta`;
  if (tipo.id === "regalo") return "Regalo con su compra";
  if (tipo.id === "escalonado") return "Descuento por cantidad";
  return "Promoción";
}

/** Qué va a pasar, en una frase, con los números que hay en el formulario. */
function enPalabras(tipo: TipoParaElPanel, p: Parametros): string {
  switch (tipo.id) {
    case "nxm":
      return p.lleva && p.paga && p.paga < p.lleva
        ? `Quien lleve ${p.lleva} llantas paga ${p.paga}: ${p.lleva - p.paga === 1 ? "una le sale gratis" : `${p.lleva - p.paga} le salen gratis`}. Con menos de ${p.lleva}, precio normal.`
        : "Diga cuántas llantas lleva el cliente y cuántas paga.";
    case "enesima":
      return p.posicion && p.porcentaje
        ? `Cada ${p.posicion}.ª llanta va ${p.porcentaje >= 100 ? "gratis" : `con ${p.porcentaje} % menos`}; las demás, a precio normal. Con menos de ${p.posicion} llantas no hay descuento.`
        : "Elija qué llanta lleva el descuento y de cuánto.";
    case "escalonado": {
      const e = [...(p.escalones ?? [])].filter((x) => x.desde && x.porcentaje).sort((a, b) => a.desde - b.desde);
      return e.length
        ? `${e.map((x) => `Desde ${x.desde} ${x.desde === 1 ? "llanta" : "llantas"}, ${x.porcentaje} % menos en todas`).join(". ")}. Con menos, precio normal.`
        : "Agregue al menos un escalón.";
    }
    case "regalo":
      return `El precio no cambia. Abajo en la cotización, en «Incluido con tu compra», sale ${(p.regalo ?? "").trim() ? `«${p.regalo!.trim()}»` : "lo que usted escriba"} con el nombre de la promoción.`;
    case "precio_nuevo": return "Cada llanta que usted marque sale a su precio nuevo. El de hoy va tachado y el bot calcula el porcentaje solo.";
    case "porcentaje": return "Cada llanta que usted marque baja el porcentaje que le ponga. El precio de hoy va tachado al lado.";
    case "monto": return "Cada llanta que usted marque baja los dólares que le ponga. El precio de hoy va tachado al lado.";
    case "por_llanta": return "La 1.ª, la 2.ª, la 3.ª y la 4.ª llanta pueden tener cada una su precio. La que deje vacía va a precio normal.";
    case "juego": return "El par y/o el juego de 4 salen por un precio cerrado. Con otra cantidad, precio normal.";
    default: return tipo.queHace;
  }
}

const numeroDe = (v: string): number | undefined => (v.trim() === "" || !Number.isFinite(Number(v)) ? undefined : Number(v));

/**
 * El valor con el que se dibuja la promoción mientras no hay Excel. No se
 * guarda: el de verdad lo pone el negocio llanta por llanta. Vacío, el servidor
 * usa uno razonable para la llanta de ejemplo y lo devuelve (va de sugerencia).
 */
function CamposDeEjemplo({ tipo, valor, sugerido, onCambio }: {
  tipo: TipoDePromocion; valor: EjemploDeBorrador; sugerido: EjemploDeBorrador | undefined; onCambio: (e: EjemploDeBorrador) => void;
}) {
  const sug = (n: number | null | undefined) => (typeof n === "number" ? String(n) : "");
  const campo = (rotulo: string, actual: number | null | undefined, sugerencia: string, poner: (n: number | undefined) => EjemploDeBorrador, ayuda?: string, testid?: string) => (
    <Etiqueta texto={rotulo} ayuda={ayuda}>
      <input
        className={CAMPO} type="number" min={0} step="any" inputMode="decimal" data-testid={testid}
        value={actual ?? ""} placeholder={sugerencia}
        onChange={(e) => onCambio(poner(numeroDe(e.target.value)))}
      />
    </Etiqueta>
  );
  let campos: ReactNode = null;
  if (tipo === "precio_nuevo") campos = campo("Precio de promoción ($)", valor.precio, sug(sugerido?.precio), (n) => ({ ...valor, precio: n }), "Tiene que ser menor que el precio de hoy", "ejemplo-precio");
  if (tipo === "porcentaje") campos = campo("% de descuento", valor.porcentaje, sug(sugerido?.porcentaje), (n) => ({ ...valor, porcentaje: n }), "Sobre el precio de hoy", "ejemplo-porcentaje");
  if (tipo === "monto") campos = campo("Dólares menos por llanta", valor.monto, sug(sugerido?.monto), (n) => ({ ...valor, monto: n }), undefined, "ejemplo-monto");
  if (tipo === "por_llanta") {
    const lista = [0, 1, 2, 3].map((k) => valor.porLlanta?.[k] ?? null);
    campos = (
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {lista.map((v, k) => (
          <div key={k}>
            {campo(`Precio de la ${k + 1}.ª ($)`, v, sug(sugerido?.porLlanta?.[k]) || "normal", (n) => ({ ...valor, porLlanta: lista.map((x, q) => (q === k ? n ?? null : x)) }), undefined, `ejemplo-llanta-${k + 1}`)}
          </div>
        ))}
      </div>
    );
  }
  if (tipo === "juego") {
    campos = (
      <div className="grid grid-cols-2 gap-3">
        {campo("El par por ($)", valor.juego2, sug(sugerido?.juego2) || "normal", (n) => ({ ...valor, juego2: n ?? null }), undefined, "ejemplo-juego2")}
        {campo("El juego de 4 por ($)", valor.juego4, sug(sugerido?.juego4) || "normal", (n) => ({ ...valor, juego4: n ?? null }), undefined, "ejemplo-juego4")}
      </div>
    );
  }
  if (!campos) return null;
  return (
    <div className="flex flex-col gap-2 rounded-[8px] border border-dashed border-line-strong p-4" data-testid="ejemplo">
      <p className="text-[13px] font-semibold">Pruebe un valor y véalo a la derecha</p>
      <p className="text-[12px] text-text2">
        Es solo para la imagen. En la promoción de verdad cada llanta lleva el valor que usted escriba en el Excel del paso 4.
      </p>
      {campos}
    </div>
  );
}

function Asistente({ tipos, llantasEnInventario, p, onCancelar, onGuardada }: {
  tipos: TipoParaElPanel[];
  llantasEnInventario: number;
  p: Piezas;
  onCancelar: () => void;
  onGuardada: (nueva: PromocionGuardada) => void;
}) {
  const [tipo, setTipo] = useState<TipoParaElPanel | null>(null);
  const [nombre, setNombre] = useState("");
  const [texto, setTexto] = useState("");
  const [desde, setDesde] = useState("");
  const [hasta, setHasta] = useState("");
  const [parametros, setParametros] = useState<Parametros>({});
  const [ejemplo, setEjemplo] = useState<EjemploDeBorrador>({});
  const [vista, setVista] = useState<Vista | null>(null);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { actualizarFoco, setCantidad, setCodigo, tecla } = p;

  // El nombre no frena nada: sin uno escrito, la promoción se llama como lo que es («4x3»).
  const sugerido = tipo ? nombreSugerido(tipo, parametros) : "";
  const nombreFinal = nombre.trim() || sugerido;
  const falta = !tipo ? null
    : desde && hasta && desde > hasta ? "La fecha de fin es anterior a la de inicio."
    : faltaDelTipo(tipo, parametros);

  // Lo que hay en el formulario AHORA, sin guardar: el servidor lo monta sobre
  // una llanta y lo dibuja. Cada cambio vuelve a pedir la imagen.
  const subida = vista?.subida ?? null;
  const foco = useMemo<FocoDeVistaPrevia | null>(() => {
    if (!tipo) return null;
    const borrador: BorradorDePromocion = { tipo: tipo.id, nombre: nombreFinal, textoExtra: texto, desde: desde || null, hasta: hasta || null, parametros, ejemplo };
    return { clase: "borrador", borrador, subida };
  }, [tipo, nombreFinal, texto, desde, hasta, parametros, ejemplo, subida]);
  useEffect(() => { actualizarFoco(foco, nombreFinal || "Promoción nueva"); }, [foco, nombreFinal, actualizarFoco]);
  // Otro tipo u otro Excel: la cantidad y la llanta de la imagen se vuelven a elegir solas.
  useEffect(() => { setCantidad(null); setCodigo(null); }, [tipo, subida, setCantidad, setCodigo]);

  const guardar = async (activa: boolean) => {
    if (!tipo || !vista?.subida) return;
    setGuardando(true);
    setError(null);
    try {
      const r = await crear({ nombre: nombreFinal, tipo: tipo.id, textoExtra: texto, desde: desde || null, hasta: hasta || null, parametros, activa, subida: vista.subida });
      onGuardada(r.promocion);
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo guardar la promoción");
      setGuardando(false);
    }
  };

  /** «Lleva N, paga M» en todas las llantas: se guarda sin Excel. */
  const guardarParaTodas = async (activa: boolean) => {
    if (!tipo || tipo.id !== "nxm" || falta) return;
    setGuardando(true);
    setError(null);
    try {
      const r = await crear({ nombre: nombreFinal, tipo: tipo.id, textoExtra: texto, desde: desde || null, hasta: hasta || null, parametros: { ...parametros, todas: true }, activa });
      onGuardada(r.promocion);
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo guardar la promoción");
      setGuardando(false);
    }
  };

  const conEjemplo = tipo !== null && CON_EJEMPLO.includes(tipo.id) && !vista;
  const alcance = p.foco?.clase === "borrador" ? p.info?.alcance : undefined;

  // Se abre desde cualquier punto de la página: que empiece a la vista, no a media pantalla.
  const inicio = useRef<HTMLDivElement>(null);
  useEffect(() => { inicio.current?.scrollIntoView({ block: "start" }); }, []);

  return (
    <Panel className="flex flex-col gap-5 p-5 md:p-6" >
      <div ref={inicio} className="flex scroll-mt-4 items-start justify-between gap-3">
        <div>
          <h2 className="text-[17px] font-semibold tracking-[-0.01em]">Nueva promoción</h2>
          <p className="mt-0.5 text-[13px] text-text2">
            Mientras la llena, a la derecha ve cómo le llegaría al cliente. Nada cambia para los clientes hasta que usted guarde.
          </p>
        </div>
        <button type="button" className="btn-quiet h-9 shrink-0 rounded-[6px] px-3 text-[13px]" onClick={onCancelar}>Cancelar</button>
      </div>

      <section className="flex flex-col gap-3">
        <p className="text-[13px] font-semibold">1. ¿Qué tipo de promoción es?</p>
        <div className="flex flex-col gap-3" role="radiogroup" aria-label="Tipo de promoción">
          {GRUPOS.map((g) => {
            const delGrupo = tipos.filter((t) => (t.grupo ?? "precio") === g.id);
            if (!delGrupo.length) return null;
            return (
              <div key={g.id} className="flex flex-col gap-1.5">
                <p className="text-[12px] font-semibold text-text2">{g.titulo}</p>
                <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                  {delGrupo.map((t) => {
                    const elegido = tipo?.id === t.id;
                    return (
                      <button
                        key={t.id}
                        type="button"
                        role="radio"
                        aria-checked={elegido}
                        data-testid={`tipo-${t.id}`}
                        onClick={() => { setTipo(t); setParametros(PARAMETROS_INICIALES[t.id] ?? {}); setEjemplo({}); setVista(null); }}
                        className={`flex flex-col items-start gap-1.5 rounded-[8px] border p-3 text-left transition-colors ${elegido ? "border-signal bg-signal-tint ring-1 ring-signal" : "border-line hover:border-line-strong"}`}
                      >
                        {t.insignia && <Insignia texto={t.insignia} grande apagada={!elegido} />}
                        <span className="text-[14px] font-semibold">{t.nombre}</span>
                        <span className="text-[12px] text-text2">{t.queHace}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {tipo && (
        <section className="flex flex-col gap-3">
          <p className="text-[13px] font-semibold">2. {tipo.pide.length ? "Los números de la promoción" : "Cómo funciona"}</p>
          <CamposDelTipo tipo={tipo} valor={parametros} onCambio={(v) => { tecla(); setParametros(v); setVista(null); }} />
          {/* Lo que va a pasar, dicho en palabras y en plata, antes de tocar nada más. */}
          <div className="rounded-[8px] border border-line bg-bg p-4 text-[13px]" data-testid="que-va-a-pasar">
            <p className="font-semibold">Qué va a pasar</p>
            <p className="mt-1 text-text2">{enPalabras(tipo, parametros)}</p>
            {p.foco?.clase === "borrador" && p.info?.llanta && (p.info.cuentas ?? []).some((c) => c.antes - c.total > 0.005) && (
              <>
                <p className="mt-2 text-[12px] text-text3">Por ejemplo, en la {p.info.llanta}{p.info.ejemplo && !vista ? " (con el valor de prueba de abajo)" : ""}. Toque una cantidad para verla a la derecha:</p>
                <Cuentas info={p.info} elegida={p.cantidad ?? p.info.cantidad} onElegir={setCantidad} />
              </>
            )}
            <p className="mt-2 text-[12px] text-text3">
              {tipo.id === "regalo"
                ? "A la derecha está la cotización tal como la recibe el cliente, en imagen y en PDF."
                : "A la derecha está la cotización tal como la recibe el cliente, en imagen y en PDF: el nombre de la promoción, el precio de antes tachado y cuánto ahorra."}
            </p>
          </div>
          {conEjemplo && (
            <CamposDeEjemplo
              tipo={tipo.id} valor={ejemplo}
              sugerido={p.foco?.clase === "borrador" ? p.info?.ejemplo : undefined}
              onCambio={(v) => { tecla(); setEjemplo(v); }}
            />
          )}
          {tipo.id === "regalo" && (
            <div className="rounded-[8px] border border-dashed border-line-strong p-4 text-[13px]" data-testid="regalo-quien">
              <p><b>Dónde sale:</b> abajo en la cotización, en «Incluido con tu compra», con el nombre de la promoción al lado. El precio no cambia.</p>
              <p className="mt-1">
                <b>Quién lo recibe:</b>{" "}
                {alcance
                  ? `quien cotice cualquiera de las ${alcance.llantas} ${alcance.llantas === 1 ? "llanta" : "llantas"} que marcó en el Excel${alcance.marcas.length ? ` (${alcance.marcas.join(", ")})` : ""}. Las demás llantas no lo llevan.`
                  : "quien cotice una de las llantas que usted marque en el Excel del paso 4. Las demás llantas no lo llevan."}
              </p>
            </div>
          )}
          <button
            type="button" className="btn-quiet h-9 self-start rounded-[6px] px-3 text-[13px] xl:hidden"
            onClick={() => document.getElementById("vista-previa")?.scrollIntoView({ behavior: "smooth", block: "start" })}
          >
            Ver cómo le llegaría al cliente ↓
          </button>
        </section>
      )}

      {tipo && (
        <section className="flex flex-col gap-3">
          <p className="text-[13px] font-semibold">3. Nombre y fechas <span className="font-normal text-text2">(opcional)</span></p>
          <div className="grid gap-3 md:grid-cols-2">
            <Etiqueta texto="Nombre" ayuda={`Sale en la cotización. Si lo deja vacío se llama «${sugerido}».`}>
              <input className={CAMPO} maxLength={40} value={nombre} onChange={(e) => { tecla(); setNombre(e.target.value); }} placeholder={sugerido} data-testid="promo-nombre" />
            </Etiqueta>
            <Etiqueta texto="Texto extra" ayuda="Una frase que acompaña al nombre">
              <input className={CAMPO} maxLength={140} value={texto} onChange={(e) => { tecla(); setTexto(e.target.value); }} placeholder="Incluye alineación y balanceo" />
            </Etiqueta>
            <Etiqueta texto="Empieza" ayuda="Vacío = desde hoy">
              <input className={CAMPO} type="date" value={desde} onChange={(e) => setDesde(e.target.value)} />
            </Etiqueta>
            <Etiqueta texto="Termina" ayuda="Ese día es el último. Vacío = hasta que la apague">
              <input className={CAMPO} type="date" value={hasta} onChange={(e) => setHasta(e.target.value)} data-testid="promo-hasta" />
            </Etiqueta>
          </div>
        </section>
      )}

      {tipo && (
        <section className="flex flex-col gap-3">
          <p className="text-[13px] font-semibold">4. En qué llantas va</p>
          {tipo.id === "nxm" && !vista && (
            <div className="rounded-[8px] border border-dashed border-line-strong p-4" data-testid="nxm-para-todas">
              <p className="text-[13px]"><b>¿Va en todas las llantas?</b> Guárdela así, sin Excel. Si es solo para algunas, baje el Excel de abajo y marque cuáles.</p>
              <div className="mt-3 flex flex-wrap gap-2">
                <button type="button" disabled={guardando || Boolean(falta)} className="btn-signal h-10 rounded-[6px] px-4 text-[14px] font-semibold" onClick={() => void guardarParaTodas(true)} data-testid="guardar-para-todas">
                  {guardando ? "Guardando…" : "Guardar para todas y prender"}
                </button>
                <button type="button" disabled={guardando || Boolean(falta)} className="btn-quiet h-10 rounded-[6px] px-4 text-[14px]" onClick={() => void guardarParaTodas(false)}>
                  Guardar apagada
                </button>
              </div>
              {error && <p className="mt-2 text-[13px] text-warn">{error}</p>}
            </div>
          )}
          {llantasEnInventario === 0 ? (
            <Aviso tono="mal">Todavía no hay inventario cargado: sin llantas no se puede armar el Excel.</Aviso>
          ) : (
            <ExcelDeIdaYVuelta
              tipo={tipo.id}
              parametros={parametros}
              bloqueado={falta}
              bajar={() => bajarExcel({ tipo: tipo.id, nombre: nombreFinal })}
              onVista={setVista}
            />
          )}
        </section>
      )}

      {tipo && vista && (
        <section className="flex flex-col gap-3">
          <p className="text-[13px] font-semibold">5. Así queda</p>
          <TablaDeLlantas
            entran={vista.entran} noEntran={vista.noEntran} sinLlenar={vista.sinLlenar}
            onElegir={vista.subida ? setCodigo : undefined}
            elegida={p.foco?.clase === "borrador" ? p.info?.codigo : null}
          />
          {error && <Aviso tono="mal">{error}</Aviso>}
          {vista.subida && (
            <div className="flex flex-wrap gap-2">
              <button type="button" disabled={guardando || Boolean(falta)} className="btn-signal h-11 rounded-[6px] px-5 text-[14px] font-semibold" onClick={() => void guardar(true)} data-testid="guardar-prendida">
                {guardando ? "Guardando…" : "Guardar y prender"}
              </button>
              <button type="button" disabled={guardando || Boolean(falta)} className="btn-quiet h-11 rounded-[6px] px-5 text-[14px]" onClick={() => void guardar(false)}>
                Guardar apagada
              </button>
            </div>
          )}
        </section>
      )}
    </Panel>
  );
}

// ── Una promoción guardada ──────────────────────────────────────────────────

/** El día de hoy en Ecuador (UTC−5, sin horario de verano), «YYYY-MM-DD». */
const hoyEnEcuador = () => new Date(Date.now() - 5 * 60 * 60_000).toISOString().slice(0, 10);

/** El estado que va a devolver el servidor para este interruptor: se muestra ya, sin esperarlo. */
function estadoCon(promo: PromocionGuardada, activa: boolean): Estado {
  if (!activa) return "apagada";
  const hoy = hoyEnEcuador();
  if (promo.hasta && promo.hasta < hoy) return "vencida";
  if (promo.desde && promo.desde > hoy) return "programada";
  return "activa";
}

function Tarjeta({ promo, p, onCambio, onAdelantado, onQuitada }: {
  promo: PromocionGuardada; p: Piezas;
  /** El servidor confirmó el cambio. */
  onCambio: (p: PromocionGuardada) => void;
  /** El cambio tal como va a quedar, puesto en pantalla antes de que el servidor conteste. */
  onAdelantado: (p: PromocionGuardada) => void;
  onQuitada: () => void;
}) {
  const [ocupado, setOcupado] = useState(false);
  /**
   * El interruptor se puede tocar varias veces seguidas. Al servidor va UN
   * cambio a la vez y siempre el último que se pidió: tres toques rápidos
   * llegaban en desorden y el panel quedaba diciendo «prendida» con la
   * promoción apagada en la base (visto en la prueba del 4-dic).
   */
  const pedido = useRef<{ quiere: boolean; enviando: boolean }>({ quiere: promo.activa, enviando: false });
  const prender = (activa: boolean) => {
    setError(null);
    ver();
    onAdelantado({ ...promo, activa, estado: estadoCon(promo, activa) });
    pedido.current.quiere = activa;
    if (pedido.current.enviando) return;
    pedido.current.enviando = true;
    void (async () => {
      let confirmada: PromocionGuardada = promo;
      try {
        while (confirmada.activa !== pedido.current.quiere) {
          confirmada = (await cambiar(promo.id, { activa: pedido.current.quiere })).promocion;
        }
        onCambio(confirmada);
      } catch (e) {
        // Vuelve a lo último que el servidor sí confirmó, y lo dice.
        pedido.current.quiere = confirmada.activa;
        onCambio(confirmada);
        setError(e instanceof Error ? `No se pudo ${activa ? "prender" : "apagar"}: ${e.message}` : "No se pudo completar");
      } finally {
        pedido.current.enviando = false;
      }
    })();
  };
  const [error, setError] = useState<string | null>(null);
  const [abierto, setAbierto] = useState<"llantas" | "editar" | "excel" | "quitar" | null>(null);
  const [llantas, setLlantas] = useState<{ entran: LlantaDeLaVista[]; noEntran: FueraDeLaVista[] } | null>(null);
  const [vista, setVista] = useState<Vista | null>(null);
  const [nombre, setNombre] = useState(promo.nombre);
  const [texto, setTexto] = useState(promo.textoExtra ?? "");
  const [desde, setDesde] = useState(promo.desde ?? "");
  const [hasta, setHasta] = useState(promo.hasta ?? "");

  const hacer = async (trabajo: () => Promise<PromocionGuardada | void>) => {
    setOcupado(true);
    setError(null);
    try {
      const p = await trabajo();
      if (p) onCambio(p);
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo completar");
      return false;
    } finally {
      setOcupado(false);
    }
  };

  // ¿Es esta la que se está viendo a la derecha? (Ella misma, o su Excel nuevo sin guardar.)
  const enFoco = p.foco?.clase === "promocion" && p.foco.id === promo.id;
  const conExcelNuevo = p.foco?.clase === "borrador" && p.foco.reemplaza === promo.id;
  const ver = () => p.mirar({ clase: "promocion", id: promo.id }, promo.nombre);
  /** El Excel recién subido, sin guardar: se dibuja en lugar de la versión guardada. */
  const verExcelNuevo = (subida: string) => p.mirar({
    clase: "borrador", subida, reemplaza: promo.id,
    borrador: { tipo: promo.tipo, nombre: promo.nombre, textoExtra: promo.textoExtra ?? "", desde: promo.desde, hasta: promo.hasta, parametros: promo.parametros },
  }, `${promo.nombre}, con el Excel nuevo`);

  const abrir = (cual: typeof abierto) => {
    const nuevo = abierto === cual ? null : cual;
    setAbierto(nuevo);
    setVista(null);
    if (conExcelNuevo) ver();
    if (nuevo === "llantas") {
      setLlantas(null);
      void detalle(promo.id).then((d) => setLlantas({ entran: d.entran, noEntran: d.noEntran })).catch((e) => setError(e instanceof Error ? e.message : "No se pudo leer"));
    }
  };

  const estado = ESTADO[promo.estado];
  const vencida = promo.estado === "vencida";
  const paraTodas = promo.parametros.todas === true;
  const deTemporada = promo.parametros.temporada === true;
  const sinExcel = paraTodas || deTemporada;

  return (
    <Panel className={`flex flex-col gap-3 p-5 md:px-6 ${enFoco || conExcelNuevo ? "ring-1 ring-signal" : ""}`} >
      <div className="flex items-start justify-between gap-3" data-testid={`promo-${promo.id}`}>
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            {promo.insignia && <Insignia texto={promo.insignia} apagada={promo.estado !== "activa"} />}
            <h3 className="text-[16px] font-semibold tracking-[-0.01em]">{promo.nombre}</h3>
            <span className={`rounded-full px-2 py-0.5 text-[12px] font-semibold ${estado.clase}`}>{estado.texto}</span>
          </div>
          <p className="mt-1 text-[13px] text-text2">
            {promo.tipoNombre}{promo.resumen ? ` · ${promo.resumen}` : ""} · {fechas(promo)}
          </p>
          {promo.textoExtra && <p className="mt-0.5 text-[13px] text-text2">«{promo.textoExtra}»</p>}
          {paraTodas && promo.tipo === "nxm" ? (
            <p className="mt-1 text-[13px]">
              Va en <b>todas</b> las llantas ({promo.entranHoy} hoy), sobre el precio de lista. La cotización lo explica llanta por llanta
              («llanta 1, 2 y 3 a su precio, la 4.ª gratis»). No se suma con otras promociones: con cada cantidad gana la que deja la compra más barata.
            </p>
          ) : paraTodas ? (
            <p className="mt-1 text-[13px]">
              Va en <b>todas</b> las llantas ({promo.entranHoy} hoy): es el precio de hoy de la cotización.
              No se suma con las demás promociones: cada una se cuenta sola sobre el precio de lista y gana la que deja la llanta más barata. Apagada, se cotiza al precio de lista.
            </p>
          ) : deTemporada ? (
            <p className="mt-1 text-[13px]">
              Va en las llantas {(promo.parametros.marcas ?? []).map((m) => m.charAt(0) + m.slice(1).toLowerCase()).join(" y ")} ({promo.entranHoy} hoy):
              con 2 o 4 llantas, las pares van con el descuento sobre el precio de lista y las impares a precio de lista.
              Si así sale más caro que el precio de hoy (1 o 3 llantas), no se aplica. Se suma a la pieza, el PDF y el saludo de temporada.
            </p>
          ) : (
            <p className="mt-1 text-[13px]">
              <b>{promo.entranHoy}</b> {promo.entranHoy === 1 ? "llanta la tiene" : "llantas la tienen"} hoy
              {promo.noEntranHoy > 0 && <span className="text-warn"> · {promo.noEntranHoy} no {promo.noEntranHoy === 1 ? "entra" : "entran"} con el inventario de hoy</span>}
            </p>
          )}
          {vencida && (
            <p className="mt-1 text-[12px] font-semibold text-warn">
              Ya pasó su fecha de fin{promo.hasta ? ` (${dia(promo.hasta)})` : ""}: aunque esté prendida, ningún cliente la recibe.{" "}
              <button type="button" className="underline underline-offset-2 hover:text-text" onClick={() => { if (abierto !== "editar") abrir("editar"); }} data-testid={`fecha-nueva-${promo.id}`}>
                Ponerle fecha nueva
              </button>
            </p>
          )}
          {promo.estado === "programada" && <p className="mt-1 text-[12px] text-text2">Empieza sola el {dia(promo.desde!)}.</p>}
        </div>
        <div className="flex shrink-0 flex-col items-end gap-1">
          <Interruptor
            prendido={promo.activa}
            etiqueta={`${promo.activa ? "Apagar" : "Prender"} ${promo.nombre}`}
            onCambio={prender}
          />
          <span className="text-[12px] text-text2">{promo.activa ? "Prendida" : "Apagada"}</span>
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        <button
          type="button" aria-pressed={enFoco} data-testid={`ver-promo-${promo.id}`}
          className={`h-9 rounded-[6px] px-3 text-[13px] ${enFoco ? "border border-signal bg-signal-tint font-semibold text-signal" : "btn-quiet"}`}
          onClick={() => (enFoco ? p.mirar(null) : ver())}
        >
          {enFoco ? "Viéndola a la derecha" : "Ver cómo le llega al cliente"}
        </button>
        {!sinExcel && <button type="button" className="btn-quiet h-9 rounded-[6px] px-3 text-[13px]" onClick={() => abrir("llantas")}>{abierto === "llantas" ? "Ocultar llantas" : "Ver llantas"}</button>}
        <button type="button" className="btn-quiet h-9 rounded-[6px] px-3 text-[13px]" onClick={() => abrir("editar")}>Nombre y fechas</button>
        {!sinExcel && <button type="button" className="btn-quiet h-9 rounded-[6px] px-3 text-[13px]" onClick={() => abrir("excel")}>Cambiar llantas o precios</button>}
        <button type="button" className="btn-quiet h-9 rounded-[6px] px-3 text-[13px]" onClick={() => abrir("quitar")}>Quitar</button>
      </div>

      {error && <Aviso tono="mal">{error}</Aviso>}

      {abierto === "llantas" && (llantas
        ? (
          <TablaDeLlantas
            entran={llantas.entran} noEntran={llantas.noEntran}
            onElegir={(codigo) => { if (!enFoco) ver(); p.setCodigo(codigo); }}
            elegida={enFoco ? p.info?.codigo : null}
          />
        )
        : <p className="text-[13px] text-text2">Leyendo las llantas…</p>)}

      {abierto === "editar" && (
        <div className="flex flex-col gap-3 rounded-[8px] border border-line p-4">
          <div className="grid gap-3 md:grid-cols-2">
            <Etiqueta texto="Nombre"><input className={CAMPO} maxLength={40} value={nombre} onChange={(e) => setNombre(e.target.value)} /></Etiqueta>
            <Etiqueta texto="Texto extra"><input className={CAMPO} maxLength={140} value={texto} onChange={(e) => setTexto(e.target.value)} /></Etiqueta>
            <Etiqueta texto="Empieza"><input className={CAMPO} type="date" value={desde} onChange={(e) => setDesde(e.target.value)} /></Etiqueta>
            <Etiqueta texto="Termina" ayuda="Ese día es el último"><input className={CAMPO} type="date" value={hasta} onChange={(e) => setHasta(e.target.value)} /></Etiqueta>
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              disabled={ocupado}
              className="btn-signal h-10 rounded-[6px] px-4 text-[13px] font-semibold"
              onClick={() => void hacer(async () => (await cambiar(promo.id, { nombre, textoExtra: texto, desde: desde || null, hasta: hasta || null })).promocion).then((ok) => { if (ok) { setAbierto(null); p.mirar({ clase: "promocion", id: promo.id }, nombre.trim() || promo.nombre); } })}
            >
              {ocupado ? "Guardando…" : "Guardar cambios"}
            </button>
            <button type="button" className="btn-quiet h-10 rounded-[6px] px-4 text-[13px]" onClick={() => setAbierto(null)}>Cancelar</button>
          </div>
        </div>
      )}

      {abierto === "excel" && (
        <div className="flex flex-col gap-3 rounded-[8px] border border-line p-4">
          <p className="text-[13px] text-text2">El Excel baja con lo que ya tiene la promoción. Cámbielo, súbalo y revise antes de guardar.</p>
          <ExcelDeIdaYVuelta
            tipo={promo.tipo} parametros={promo.parametros} bajar={() => bajarExcel({ id: promo.id })}
            onVista={(v) => { setVista(v); if (v?.subida) verExcelNuevo(v.subida); }}
          />
          {vista && (
            <TablaDeLlantas
              entran={vista.entran} noEntran={vista.noEntran} sinLlenar={vista.sinLlenar}
              onElegir={vista.subida ? p.setCodigo : undefined}
              elegida={conExcelNuevo ? p.info?.codigo : null}
            />
          )}
          {vista?.subida && (
            <button
              type="button"
              disabled={ocupado}
              className="btn-signal h-10 self-start rounded-[6px] px-4 text-[13px] font-semibold"
              onClick={() => void hacer(async () => (await cambiar(promo.id, { subida: vista.subida! })).promocion).then((ok) => { if (ok) { setAbierto(null); ver(); } })}
            >
              {ocupado ? "Guardando…" : "Guardar estas llantas"}
            </button>
          )}
        </div>
      )}

      {abierto === "quitar" && (
        <div className="flex flex-col gap-3 rounded-[8px] border border-signal/30 bg-signal-tint p-4 text-[13px]">
          <span><b>¿Quitar «{promo.nombre}»?</b> Deja de aplicarse y desaparece de esta lista. Si solo quiere pausarla, apáguela con el interruptor.</span>
          <div className="flex gap-2">
            <button type="button" disabled={ocupado} className="btn-signal h-9 rounded-[6px] px-4 text-[13px] font-semibold" onClick={() => void hacer(async () => { await quitar(promo.id); }).then((ok) => ok && onQuitada())}>
              Sí, quitarla
            </button>
            <button type="button" className="btn-quiet h-9 rounded-[6px] px-4 text-[13px]" onClick={() => setAbierto(null)}>No</button>
          </div>
        </div>
      )}
    </Panel>
  );
}
