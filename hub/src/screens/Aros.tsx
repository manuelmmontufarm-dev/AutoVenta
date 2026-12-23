import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { IconAlert, IconCheck, IconPlus, IconX } from "../components/icons";
import { Panel, Segmented } from "../components/ui";
import {
  calceDe, medida, mensajeDeAros, pendiente, perforacion, piezaDeAros, sinPrecio, useAros,
  type Aro, type AroNuevo, type Calce, type CambioDeAro, type Hermana, type PiezaDeAros,
} from "../data/aros";
import { usePermisos } from "../store";

/**
 * AROS (rines), 22-dic-2026. Todo lo de aros vive en esta pantalla: buscar el
 * que le va a un vehículo, armar las opciones o la cotización para mandarlas a
 * mano, y —quien maneja Ajustes— precio, oferta, juegos y foto. El bot vende
 * con esto mismo: un cambio acá vale desde el siguiente mensaje.
 */

const plata = (n: number) => `$${Number.isInteger(n) ? n : n.toFixed(2)}`;
const CAMPO = "h-10 w-full rounded-[6px] border border-line-strong bg-bg px-3 text-[14px] outline-none focus:border-signal";
const TIPOS: { valor: Aro["tipo"]; label: string }[] = [
  { valor: "auto", label: "Auto" }, { valor: "suv", label: "SUV" }, { valor: "camioneta", label: "Camioneta" }, { valor: "todoterreno", label: "4x4" },
];
type Vista = "todos" | "oferta" | "pendientes" | "ocultos";
const cabe = (a: Aro, ps: { pernos: number; pcd: number }[]) => a.perforaciones.some((x) => ps.some((p) => p.pernos === x.pernos && Math.abs(p.pcd - x.pcd) < 0.5));
const plano = (t: string) => t.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");

export function Aros() {
  const { aros, habilitada, conHermana, error, cargar } = useAros();
  const edita = usePermisos().verAjustes;
  const [vista, setVista] = useState<Vista>("todos");
  const [rin, setRin] = useState<number | null>(null);
  const [texto, setTexto] = useState("");
  const [vehiculo, setVehiculo] = useState("");
  const [anio, setAnio] = useState("");
  const [calce, setCalce] = useState<Calce | null>(null);
  const [abierto, setAbierto] = useState<string | null>(null);
  const [marcados, setMarcados] = useState<string[]>([]);
  const [agregando, setAgregando] = useState(false);

  useEffect(() => { void cargar(); }, [cargar]);
  // El vehículo se traduce a huecos en el servidor, con la misma tabla del bot.
  useEffect(() => {
    if (vehiculo.trim().length < 2) { setCalce(null); return; }
    let vivo = true;
    const t = setTimeout(() => void calceDe(vehiculo, anio).then((c) => { if (vivo) setCalce(c); }).catch(() => undefined), 300);
    return () => { vivo = false; clearTimeout(t); };
  }, [vehiculo, anio]);

  const rines = useMemo(() => [...new Set(aros.map((a) => a.diametro))].sort((a, b) => a - b), [aros]);
  const cuentas = useMemo(() => {
    const visibles = aros.filter((a) => !a.oculto);
    return { todos: visibles.length, oferta: visibles.filter((a) => a.oferta).length, pendientes: visibles.filter(pendiente).length, ocultos: aros.length - visibles.length };
  }, [aros]);
  const lista = useMemo(() => {
    const q = plano(texto).split(/\s+/).filter(Boolean);
    return aros.filter((a) =>
      (vista === "ocultos" ? a.oculto : !a.oculto)
      && (vista !== "oferta" || a.oferta) && (vista !== "pendientes" || pendiente(a))
      && (rin === null || a.diametro === rin)
      && (!calce?.perforaciones.length || cabe(a, calce.perforaciones))
      && q.every((w) => plano(`${a.codigo} ${a.acabado} ${perforacion(a)} ${a.marca ?? ""} rin ${a.diametro} ${a.seccion}`).includes(w)));
  }, [aros, vista, rin, calce, texto]);

  if (habilitada === false) return <div className="p-8 text-[13px] text-text2">Este negocio no vende aros.</div>;
  const elAbierto = aros.find((a) => a.id === abierto) ?? null;
  const marcar = (id: string) => setMarcados((m) => (m.includes(id) ? m.filter((x) => x !== id) : m.length < 4 ? [...m, id] : m));

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto flex max-w-[1360px] flex-col gap-4 px-5 pt-3 pb-28 md:px-8 md:pt-0">
        {error && <Aviso tono="mal">{error}</Aviso>}
        <Panel className="flex flex-col gap-3 p-4 md:p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <Segmented id="Qué aros ver" valor={vista} onChange={setVista} opciones={[
              { valor: "todos", label: "Todos", badge: cuentas.todos, tono: "neutral" },
              { valor: "oferta", label: "En oferta", badge: cuentas.oferta, tono: "neutral" },
              { valor: "pendientes", label: "Por completar", badge: cuentas.pendientes, tono: "neutral" },
              ...(cuentas.ocultos ? [{ valor: "ocultos" as const, label: "Escondidos", badge: cuentas.ocultos, tono: "neutral" as const }] : []),
            ]} />
            {edita && <button type="button" className="btn-quiet flex h-9 items-center gap-1.5 rounded-[6px] px-3.5 text-[13px] font-semibold" onClick={() => setAgregando(true)}><IconPlus size={15} />Agregar un aro</button>}
          </div>
          <div className="grid gap-2.5 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_110px]">
            <input className={CAMPO} value={texto} onChange={(e) => setTexto(e.target.value)} placeholder="Código, color o huecos (A15.1544, negro, 5x114.3)" aria-label="Buscar aro" />
            <input className={CAMPO} value={vehiculo} onChange={(e) => setVehiculo(e.target.value)} placeholder="Vehículo del cliente (Aveo, D-Max…)" aria-label="Vehículo" />
            <input className={CAMPO} value={anio} onChange={(e) => setAnio(e.target.value.replace(/\D/g, "").slice(0, 4))} placeholder="Año" inputMode="numeric" aria-label="Año" />
          </div>
          {vehiculo.trim().length >= 2 && calce && (
            <p className="text-[13px] text-text2">
              {calce.perforaciones.length === 0 ? "No tenemos ese vehículo en la tabla: cuente los huecos del aro y mida la distancia." : <>
                Usa <b className="text-text">{calce.perforaciones.map((p) => `${p.pernos}x${p.pcd}`).join(" o ")}</b>
                {calce.perforaciones.length > 1 ? ". Cambia según el año: " : ". "}
                {calce.perforaciones.length > 1 && calce.filas.map((f) => `${f.perforacion} ${f.desde ?? ""}${f.hasta ? `–${f.hasta}` : " en adelante"}`).join(", ") + ". "}
                El calce se comprueba siempre en el local.
              </>}
            </p>
          )}
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Número del aro">
            {[null, ...rines].map((r) => (
              <button key={r ?? 0} type="button" aria-pressed={rin === r} onClick={() => setRin(r)}
                className={`h-8 rounded-full border px-3.5 text-[13px] transition-colors ${rin === r ? "border-signal bg-signal-tint font-semibold text-signal" : "border-line text-text2 hover:text-text"}`}>
                {r === null ? "Todos los números" : `Rin ${r}`}
              </button>
            ))}
          </div>
        </Panel>

        {vista === "pendientes" && cuentas.pendientes > 0 && (
          <Aviso tono="ojo">Estos aros ya se le muestran al cliente, pero les falta algo. <b>Sin precio</b>: el bot le avisa al asesor en vez de cotizar. Al completarlo, el bot lo cotiza solo.</Aviso>
        )}
        <p className="text-[12px] text-text2">{lista.length} {lista.length === 1 ? "aro" : "aros"} · precio por juego de 4{conHermana ? " · los cambios valen para las dos marcas" : ""}</p>

        <div className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
          {lista.map((a) => <Tarjeta key={a.id} a={a} marcado={marcados.includes(a.id)} onAbrir={() => setAbierto(a.id)} onMarcar={() => marcar(a.id)} />)}
        </div>
        {lista.length === 0 && aros.length > 0 && <Panel className="p-8 text-center text-[13px] text-text2">Ningún aro cumple con todo eso. Quite un filtro.</Panel>}
      </div>

      {marcados.length > 0 && !elAbierto && (
        <BarraDeOpciones marcados={marcados} vehiculo={vehiculo.trim() && calce?.perforaciones.length === 1 ? vehiculo.trim() : ""} onLimpiar={() => setMarcados([])} />
      )}
      {elAbierto && <Ficha key={elAbierto.id} a={elAbierto} edita={edita} vehiculo={vehiculo.trim()} onCerrar={() => setAbierto(null)} />}
      {agregando && <NuevoAro onCerrar={() => setAgregando(false)} onListo={(id) => { setAgregando(false); setAbierto(id); }} />}
    </div>
  );
}

function Aviso({ tono, children }: { tono: "bien" | "mal" | "ojo"; children: ReactNode }) {
  const clase = tono === "bien" ? "border-line bg-bg" : tono === "mal" ? "border-signal/30 bg-signal-tint text-signal" : "border-warn/40 bg-warn/10";
  return (
    <p className={`flex items-start gap-2 rounded-[6px] border p-3 text-[13px] ${clase}`} role={tono === "mal" ? "alert" : "status"}>
      {tono === "bien" ? <IconCheck size={16} className="mt-px shrink-0 text-ok" /> : <IconAlert size={16} className={`mt-px shrink-0 ${tono === "ojo" ? "text-warn" : ""}`} />}<span>{children}</span>
    </p>
  );
}

function Foto({ a, className = "" }: { a: Aro; className?: string }) {
  return (
    <div className={`relative aspect-square shrink-0 overflow-hidden bg-[#eeeff1] ${className}`}>
      {a.foto && <img src={a.foto} alt={`Aro ${a.codigo}, ${a.acabado}`} loading="lazy" className="h-full w-full object-cover" />}
      {a.fotoReferencial && <span className="absolute right-2 bottom-2 rounded-full bg-black/70 px-2 py-0.5 text-[11px] font-semibold text-white">Foto referencial</span>}
      {a.oferta && <span className="absolute top-2 left-2 rounded-[5px] bg-[#ffc93c] px-2 py-0.5 text-[11px] font-bold text-[#211a08]">OFERTA</span>}
    </div>
  );
}

function Precios({ a }: { a: Aro }) {
  if (sinPrecio(a)) return <span className="text-[13px] font-semibold text-warn">Falta el precio</span>;
  const base = a.precioSinServicio ?? a.precioConServicio!;
  return (
    <span className="flex flex-wrap items-baseline gap-x-2">
      <b className="font-mono text-[18px] leading-tight">{plata(base)}</b>
      <span className="text-[12px] text-text2">
        {a.unidad === "aro" ? "1 aro" : a.precioConServicio === null ? "solo aros" : a.precioConServicio === base ? "con todo" : `${plata(a.precioConServicio)} con todo`}
      </span>
    </span>
  );
}

function Tarjeta({ a, marcado, onAbrir, onMarcar }: { a: Aro; marcado: boolean; onAbrir: () => void; onMarcar: () => void }) {
  return (
    <div className={`relative flex flex-col overflow-hidden rounded-[10px] border bg-surface transition-colors ${marcado ? "border-signal" : "border-line hover:border-line-strong"} ${a.oculto || a.juegos === 0 ? "opacity-60" : ""}`}>
      <button type="button" onClick={onAbrir} className="flex flex-1 flex-col text-left" data-testid={`aro-${a.id}`}>
        <Foto a={a} />
        <span className="flex flex-1 flex-col gap-1 p-3">
          <span className="flex items-baseline justify-between gap-2"><b className="text-[13px]">{a.codigo}</b><span className="text-[12px] whitespace-nowrap text-text2">{medida(a)}</span></span>
          <span className="line-clamp-2 min-h-[32px] text-[12px] leading-[16px] text-text2">{a.acabado}</span>
          <span className="text-[12px] text-text2">{perforacion(a)}</span>
          <span className="mt-auto pt-1"><Precios a={a} /></span>
          {a.juegos === 0 && <span className="text-[12px] font-semibold text-signal">Agotado: el bot no lo ofrece</span>}
        </span>
      </button>
      <label className="absolute top-2 right-2 flex h-8 w-8 cursor-pointer items-center justify-center rounded-full bg-white/90 shadow" title="Elegir para mandar opciones">
        <input type="checkbox" checked={marcado} onChange={onMarcar} className="h-4 w-4 accent-[#c8102e]" aria-label={`Elegir ${a.codigo} para mandar opciones`} />
      </label>
    </div>
  );
}

function descargar(b: Blob, nombre: string) {
  const url = URL.createObjectURL(b);
  const enlace = document.createElement("a");
  enlace.href = url; enlace.download = nombre; enlace.click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

/** Bajar la imagen, el PDF o copiar el texto de una pieza. */
function useEnviar() {
  const [ocupado, setOcupado] = useState<string | null>(null);
  const [aviso, setAviso] = useState<{ tono: "bien" | "mal"; texto: string } | null>(null);
  const hacer = async (que: string, trabajo: () => Promise<string>) => {
    setOcupado(que); setAviso(null);
    try { setAviso({ tono: "bien", texto: await trabajo() }); } catch (e) { setAviso({ tono: "mal", texto: e instanceof Error ? e.message : "No se pudo" }); } finally { setOcupado(null); }
  };
  return {
    ocupado, aviso,
    imagen: (p: PiezaDeAros, nombre: string) => hacer("imagen", async () => { descargar(await piezaDeAros(p), `${nombre}.png`); return "Imagen descargada."; }),
    pdf: (p: PiezaDeAros, nombre: string) => hacer("pdf", async () => { descargar(await piezaDeAros({ ...p, formato: "pdf" }), `${nombre}.pdf`); return "PDF descargado."; }),
    copiar: (p: PiezaDeAros) => hacer("copiar", async () => { await navigator.clipboard.writeText(await mensajeDeAros(p)); return "Texto copiado: péguelo en WhatsApp."; }),
  };
}

function BarraDeOpciones({ marcados, vehiculo, onLimpiar }: { marcados: string[]; vehiculo: string; onLimpiar: () => void }) {
  const e = useEnviar();
  const p: PiezaDeAros = { tipo: "opciones", ids: marcados, vehiculo: vehiculo || undefined };
  return (
    <div className="fixed inset-x-0 bottom-5 z-30 flex justify-center px-4 md:pl-56">
      <div className="flex flex-wrap items-center gap-3 rounded-[10px] border border-line-strong bg-surface px-4 py-3 shadow-[0_10px_30px_rgba(28,27,25,.18)]">
        <span className="text-[13px]"><b>{marcados.length} de 4</b> {marcados.length === 1 ? "elegido" : "elegidos"}</span>
        <button type="button" disabled={e.ocupado !== null} onClick={() => void e.imagen(p, "Opciones-de-aros")} className="btn-signal h-9 rounded-[6px] px-4 text-[13px] font-semibold disabled:opacity-60">{e.ocupado === "imagen" ? "Armando…" : "Bajar imagen de opciones"}</button>
        <button type="button" disabled={e.ocupado !== null} onClick={() => void e.copiar(p)} className="btn-quiet h-9 rounded-[6px] px-4 text-[13px]">Copiar texto</button>
        <button type="button" onClick={onLimpiar} className="text-[13px] text-text2 underline">Quitar</button>
        {e.aviso && <span className={`text-[12px] ${e.aviso.tono === "mal" ? "text-signal" : "text-ok"}`} role="status">{e.aviso.texto}</span>}
      </div>
    </div>
  );
}

function Hoja({ titulo, onCerrar, children }: { titulo: string; onCerrar: () => void; children: ReactNode }) {
  useEffect(() => {
    const t = (e: KeyboardEvent) => { if (e.key === "Escape") onCerrar(); };
    window.addEventListener("keydown", t);
    return () => window.removeEventListener("keydown", t);
  }, [onCerrar]);
  return (
    <div className="fixed inset-0 z-40 flex justify-end bg-black/35" onClick={onCerrar}>
      <div role="dialog" aria-modal="true" aria-label={titulo} className="flex h-full w-full max-w-[460px] flex-col overflow-y-auto bg-surface" onClick={(e) => e.stopPropagation()}>
        <div className="sticky top-0 z-10 flex items-center justify-between border-b border-line bg-surface px-5 py-3">
          <h2 className="text-[16px] font-semibold">{titulo}</h2>
          <button type="button" onClick={onCerrar} className="grid h-9 w-9 place-items-center text-text2" aria-label="Cerrar"><IconX size={17} /></button>
        </div>
        {children}
      </div>
    </div>
  );
}

const Campo = ({ etiqueta, children }: { etiqueta: string; children: ReactNode }) => (
  <label className="flex flex-col gap-1 text-[12px] text-text2">{etiqueta}{children}</label>
);
const numero = (t: string): number | null => { const n = Number(t.replace(",", ".")); return t.trim() && Number.isFinite(n) ? n : null; };
const enTexto = (n: number | null) => (n === null ? "" : String(n));
const avisoDeHermana = (h: Hermana) => (h === null ? "" : h.ok ? " También en la otra marca." : ` No llegó a la otra marca (${h.error ?? "no contestó"}): cámbielo también desde ese panel.`);

function Ficha({ a, edita, vehiculo, onCerrar }: { a: Aro; edita: boolean; vehiculo: string; onCerrar: () => void }) {
  const { guardar, subirFoto } = useAros();
  const [sin, setSin] = useState(enTexto(a.precioSinServicio));
  const [con, setCon] = useState(enTexto(a.precioConServicio));
  const [juegos, setJuegos] = useState(enTexto(a.juegos));
  const [servicio, setServicio] = useState<"completo" | "solo_aros">("completo");
  const [aviso, setAviso] = useState<{ tono: "bien" | "mal"; texto: string } | null>(null);
  const [guardando, setGuardando] = useState(false);
  const entrada = useRef<HTMLInputElement>(null);
  const e = useEnviar();
  const pieza: PiezaDeAros = { tipo: "cotizacion", ids: [a.id], servicio, vehiculo: vehiculo || undefined };
  const cambiado = numero(sin) !== a.precioSinServicio || numero(con) !== a.precioConServicio || numero(juegos) !== a.juegos;
  const hacer = async (trabajo: () => Promise<Hermana>, listo: string) => {
    setGuardando(true); setAviso(null);
    try { const h = await trabajo(); setAviso({ tono: h && !h.ok ? "mal" : "bien", texto: listo + avisoDeHermana(h) }); }
    catch (err) { setAviso({ tono: "mal", texto: err instanceof Error ? err.message : "No se pudo guardar" }); }
    finally { setGuardando(false); }
  };
  const cambiar = (c: CambioDeAro, listo: string) => hacer(() => guardar(a.id, c), listo);
  const datos: [string, string][] = [
    ["Medida", medida(a)], ["Huecos", perforacion(a)], ["ET (offset)", a.et === null ? "Sin dato" : String(a.et)], ["Centro", a.cb === null ? "Sin dato" : `${a.cb} mm`],
    ["Marca", a.marca === "RW" ? "RW · 1 año de garantía de fábrica" : a.marca ?? "Sin identificar"], ["En el Excel", a.seccion],
  ];
  return (
    <Hoja titulo={a.codigo} onCerrar={onCerrar}>
      <Foto a={a} />
      <div className="flex flex-col gap-5 p-5">
        <div className="flex flex-col gap-2">
          <p className="text-[15px] font-semibold">{a.acabado}{a.condicion === "usado" ? " · usado" : ""}</p>
          <dl className="grid grid-cols-[104px_minmax(0,1fr)] gap-x-3 gap-y-1.5 text-[13px]">{datos.map(([k, v]) => <div key={k} className="contents"><dt className="text-text2">{k}</dt><dd>{v}</dd></div>)}</dl>
          {a.nota && <p className="text-[13px] text-text2">{a.nota}</p>}
        </div>
        {a.porConfirmar.length > 0 && (
          <div className="flex flex-col gap-2 rounded-[6px] border border-warn/40 bg-warn/10 p-3 text-[13px]">
            <b>Por confirmar</b>
            <ul className="list-disc pl-4">{a.porConfirmar.map((x) => <li key={x}>{x}</li>)}</ul>
            {edita && <button type="button" disabled={guardando} className="btn-quiet h-8 self-start rounded-[6px] px-3 text-[12px]" onClick={() => void cambiar({ porConfirmar: [] }, "Confirmado.")}>Ya lo revisé, está bien</button>}
          </div>
        )}

        {edita && (
          <section className="flex flex-col gap-3 border-t border-line pt-4">
            <h3 className="text-[13px] font-semibold">Precio y disponibilidad</h3>
            <div className="grid grid-cols-3 gap-2.5">
              <Campo etiqueta="Solo aros"><input className={CAMPO} inputMode="decimal" value={sin} onChange={(x) => setSin(x.target.value)} placeholder="Falta" /></Campo>
              <Campo etiqueta="Con todo"><input className={CAMPO} inputMode="decimal" value={con} onChange={(x) => setCon(x.target.value)} placeholder="Falta" /></Campo>
              <Campo etiqueta="Juegos"><input className={CAMPO} inputMode="numeric" value={juegos} onChange={(x) => setJuegos(x.target.value.replace(/\D/g, ""))} placeholder="Sin contar" /></Campo>
            </div>
            <p className="text-[12px] text-text2">«Solo aros» lleva válvulas, tuercas y enllantaje. «Con todo» suma balanceo y alineación. Con 0 juegos el bot deja de ofrecerlo.</p>
            <button type="button" disabled={!cambiado || guardando} onClick={() => void cambiar({ precioSinServicio: numero(sin), precioConServicio: numero(con), juegos: numero(juegos) }, "Guardado: el bot ya usa este precio.")}
              className="btn-signal h-10 rounded-[6px] text-[14px] font-semibold disabled:opacity-50">{guardando ? "Guardando…" : "Guardar"}</button>
            <div className="flex flex-wrap gap-2">
              <button type="button" disabled={guardando} className="btn-quiet h-9 rounded-[6px] px-3.5 text-[13px]" onClick={() => void cambiar({ oferta: !a.oferta }, a.oferta ? "Ya no está en oferta." : "En oferta: sale con el sello y entre los primeros.")}>{a.oferta ? "Quitar de oferta" : "Poner en oferta"}</button>
              <button type="button" disabled={guardando} className="btn-quiet h-9 rounded-[6px] px-3.5 text-[13px]" onClick={() => entrada.current?.click()}>Cambiar foto</button>
              <button type="button" disabled={guardando} className="btn-quiet h-9 rounded-[6px] px-3.5 text-[13px]" onClick={() => void cambiar({ oculto: !a.oculto }, a.oculto ? "El bot lo vuelve a ofrecer." : "Escondido: el bot ya no lo ofrece.")}>{a.oculto ? "Volver a mostrar" : "Esconder"}</button>
              <input ref={entrada} type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={(x) => { const f = x.target.files?.[0]; x.target.value = ""; if (f) void hacer(() => subirFoto(a.id, f), "Foto cambiada."); }} />
            </div>
          </section>
        )}
        {aviso && <Aviso tono={aviso.tono}>{aviso.texto}</Aviso>}

        <section className="flex flex-col gap-3 border-t border-line pt-4">
          <h3 className="text-[13px] font-semibold">Cotizar a mano</h3>
          {sinPrecio(a) ? <p className="text-[13px] text-text2">Póngale precio para poder cotizarlo.</p> : <>
            {a.unidad === "juego" && a.precioSinServicio !== a.precioConServicio && a.precioSinServicio !== null && a.precioConServicio !== null && (
              <Segmented id="Servicio" valor={servicio} onChange={setServicio} opciones={[{ valor: "completo", label: `Con todo ${plata(a.precioConServicio)}` }, { valor: "solo_aros", label: `Solo aros ${plata(a.precioSinServicio)}` }]} />
            )}
            <div className="flex flex-wrap gap-2">
              <button type="button" disabled={e.ocupado !== null} className="btn-quiet h-9 rounded-[6px] px-3.5 text-[13px] font-semibold" onClick={() => void e.imagen(pieza, `Cotizacion-${a.codigo}`)}>{e.ocupado === "imagen" ? "Armando…" : "Bajar imagen"}</button>
              <button type="button" disabled={e.ocupado !== null} className="btn-quiet h-9 rounded-[6px] px-3.5 text-[13px]" onClick={() => void e.pdf(pieza, `Cotizacion-${a.codigo}`)}>{e.ocupado === "pdf" ? "Armando…" : "Bajar PDF"}</button>
              <button type="button" disabled={e.ocupado !== null} className="btn-quiet h-9 rounded-[6px] px-3.5 text-[13px]" onClick={() => void e.copiar(pieza)}>Copiar texto</button>
            </div>
          </>}
          {e.aviso && <Aviso tono={e.aviso.tono}>{e.aviso.texto}</Aviso>}
        </section>
      </div>
    </Hoja>
  );
}

function NuevoAro({ onCerrar, onListo }: { onCerrar: () => void; onListo: (id: string) => void }) {
  const agregar = useAros((s) => s.agregar);
  const [f, setF] = useState({ codigo: "", diametro: "15", ancho: "", huecos: "4x100", et: "", cb: "", acabado: "", sin: "", con: "" });
  const [tipo, setTipo] = useState<Aro["tipo"]>("auto");
  const [error, setError] = useState<string | null>(null);
  const [guardando, setGuardando] = useState(false);
  const campo = (k: keyof typeof f, etiqueta: string, ejemplo = "") => (
    <Campo etiqueta={etiqueta}><input className={CAMPO} value={f[k]} placeholder={ejemplo} onChange={(e) => setF({ ...f, [k]: e.target.value })} /></Campo>
  );
  const crear = async () => {
    const perforaciones = [...f.huecos.matchAll(/(\d{1,2})\s*x\s*(\d{2,3}(?:[.,]\d)?)/gi)].map((m) => ({ pernos: Number(m[1]), pcd: Number(m[2].replace(",", ".")) }));
    if (!f.codigo.trim() || !f.acabado.trim() || !numero(f.diametro)) return setError("Faltan el código, el número o el color.");
    if (!perforaciones.length) return setError("Escriba los huecos así: 4x100, o 4x100 y 4x114.3.");
    setGuardando(true); setError(null);
    try {
      const nuevo: AroNuevo = { codigo: f.codigo.trim(), diametro: numero(f.diametro)!, ancho: numero(f.ancho), perforaciones, et: numero(f.et), cb: numero(f.cb), acabado: f.acabado.trim(), tipo, precioSinServicio: numero(f.sin), precioConServicio: numero(f.con), oferta: false };
      onListo((await agregar(nuevo)).aro.id);
    } catch (e) { setError(e instanceof Error ? e.message : "No se pudo agregar"); setGuardando(false); }
  };
  return (
    <Hoja titulo="Agregar un aro" onCerrar={onCerrar}>
      <div className="flex flex-col gap-3 p-5">
        {campo("codigo", "Código", "A16.900")}
        <div className="grid grid-cols-2 gap-2.5">{campo("diametro", "Número del aro", "15")}{campo("ancho", "Ancho (pulgadas)", "7")}</div>
        {campo("huecos", "Huecos", "4x100 y 4x114.3")}
        <div className="grid grid-cols-2 gap-2.5">{campo("et", "ET (offset)", "35")}{campo("cb", "Centro (mm)", "73.1")}</div>
        {campo("acabado", "Color, como lo diría al cliente", "Negro con borde pulido")}
        <Segmented id="Para qué vehículo" valor={tipo} onChange={setTipo} opciones={TIPOS} />
        <div className="grid grid-cols-2 gap-2.5">{campo("sin", "Precio solo aros (los 4)", "300")}{campo("con", "Precio con todo", "315")}</div>
        <p className="text-[12px] text-text2">Después podrá subirle la foto. Mientras tanto sale una de un aro parecido, marcada como «Foto referencial».</p>
        {error && <Aviso tono="mal">{error}</Aviso>}
        <button type="button" disabled={guardando} onClick={() => void crear()} className="btn-signal h-10 rounded-[6px] text-[14px] font-semibold disabled:opacity-60">{guardando ? "Guardando…" : "Agregar"}</button>
      </div>
    </Hoja>
  );
}
