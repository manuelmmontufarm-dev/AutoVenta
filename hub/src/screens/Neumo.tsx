import { AnimatePresence, motion } from "framer-motion";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { IconSend } from "../components/icons";
import { GraficoDeControl } from "../components/neumo/GraficoDeControl";
import { LlantaChica, Muneco, type Cara } from "../components/neumo/Muneco";
import { Modal, Panel } from "../components/ui";
import { pedirANeumo, useNeumo, type EstadoDeNeumo, type Hallazgo, type PruebaCorriendo, type ValorDeNeumo } from "../data/neumo";
import { relTime } from "../lib/format";
import { navigate } from "../router";

/**
 * NEUMO — la página para conversar con el organismo que mejora el bot
 * (docs/neumo/README.md). Todo está contado por él, en primera persona. Las
 * pruebas que siguen corriendo muestran cuánto falta y NUNCA quién va ganando:
 * verlo antes de tiempo es la forma más común de elegir mal.
 */

/** Los dos grupos de cada prueba; van siempre con su nombre al lado (validados para daltonismo). */
const NUEVO = "#2f6f9f", ANTES = "#b07a1c";

const comoTexto = (v: ValorDeNeumo): string =>
  v === "" ? "(sin esa frase)" : typeof v === "number" ? (v % 60 ? `${v} minutos` : `${v / 60} ${v === 60 ? "hora" : "horas"}`) : v ?? "Lo de siempre";
const de100 = (c?: { n: number; exitos: number }) => (c?.n ? Math.round((c.exitos / c.n) * 100) : 0);
const fecha = (iso: string) => new Date(iso).toLocaleDateString("es-EC", { day: "numeric", month: "short", timeZone: "America/Guayaquil" });

function saludo(e: EstadoDeNeumo): string {
  if (!e.activo) return "Zzz… Estoy durmiendo. Lo que ya mejoré sigue funcionando, pero no leo chats ni pruebo nada hasta que me despiertes.";
  const resumen = e.diario.find((d) => d.tipo === "resumen" && Date.now() - new Date(d.created_at).getTime() < 36 * 3_600_000);
  if (resumen) return resumen.texto;
  if (e.animo === "aburrido") return "Hoy no me ha escrito nadie. Mis pruebas esperan: mientras no lleguen clientes, no les corre el tiempo.";
  if (!e.conteo.total) return "¡Hola, Manuel! Soy Neumo. Acabo de nacer: en un rato empiezo a leer los chats y te voy contando acá lo que encuentre.";
  return `¡Hola, Manuel! Ya leí ${e.conteo.total} chats${e.corriendo.length ? ` y tengo ${e.corriendo.length} ${e.corriendo.length === 1 ? "prueba corriendo" : "pruebas corriendo"}` : ""}. ¿Qué quieres saber?`;
}

const PREGUNTAS = ["¿Cómo vas?", "¿Qué estás probando?", "¿Qué error se repite más?", "Tengo una idea para probar"];

export function Neumo() {
  const { datos: e, error, cargar, hacer } = useNeumo();
  const [ocupado, setOcupado] = useState(false);
  const [confirmar, setConfirmar] = useState<{ texto: string; boton: string; ruta: string } | null>(null);
  useEffect(() => {
    void cargar();
    const t = setInterval(() => void cargar(), 60_000);
    return () => clearInterval(t);
  }, [cargar]);
  if (!e) return <div className="grid h-full place-items-center p-8 text-center text-[14px] text-text2">{error ? `No pude despertar a Neumo: ${error}` : "Despertando a Neumo…"}</div>;

  const accion = async (ruta: string, method: string, cuerpo?: object) => { setOcupado(true); await hacer(ruta, method, cuerpo); setOcupado(false); };
  return (
    <div className="h-full overflow-y-auto" data-testid="neumo">
      <div className="mx-auto flex max-w-[1080px] flex-col gap-11 px-5 pt-5 pb-14 md:px-8 md:pt-8">
        <Charla e={e} error={error} dormir={() => void accion("", "PUT", { activo: !e.activo })} ocupado={ocupado} />

        <Seccion titulo="Qué estoy probando" sub="La mitad de los clientes recibe lo nuevo y la otra mitad lo de antes. La carrera es por juntar chats suficientes: que una llanta vaya adelante no quiere decir que vaya ganando.">
          {e.corriendo.length ? (
            <div className="grid gap-4 lg:grid-cols-2">
              {e.corriendo.map((p) => <Carrera key={p.id} p={p} activo={e.activo}
                parar={() => setConfirmar({ texto: `¿Paro la prueba «${p.nombre}»? Todos vuelven a lo de antes y lo que junté no sirve para sacar conclusiones.`, boton: "Sí, párala", ruta: `/pruebas/${encodeURIComponent(p.id)}/parar` })} />)}
            </div>
          ) : <Nada>Ahora mismo no estoy probando nada. En mi próximo latido empiezo.</Nada>}
        </Seccion>

        <Mejora e={e} />

        <Seccion titulo="Lo que aprendí" sub="Cada prueba que terminé, haya salido bien o mal.">
          {e.cambios.length > 0 && (
            <Panel className="mb-4 divide-y divide-line">
              {e.cambios.map((c) => (
                <div key={c.palanca} className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
                  <div className="min-w-0 flex-1 text-[14px]"><b className="font-semibold">{c.nombre}</b> <span className="text-text2">ya es distinto para todos:</span><br />«{comoTexto(c.ahora)}»</div>
                  <button type="button" className="btn-quiet h-9 rounded-[6px] px-3.5 text-[13px]" onClick={() => setConfirmar({ texto: `¿Vuelvo «${c.nombre}» a como era al principio?`, boton: "Sí, vuelve", ruta: `/volver/${c.palanca}` })}>Volver a lo de antes</button>
                </div>
              ))}
            </Panel>
          )}
          {e.cerradas.length ? <div className="flex flex-col gap-2.5">{e.cerradas.map((p) => <Leccion key={p.id} p={p} />)}</div>
            : <Nada>Todavía no termino ninguna prueba. Necesito varias semanas de chats para estar seguro y no engañarme con la suerte.</Nada>}
        </Seccion>

        <Seccion titulo="Errores que se repiten" sub="Los que se arreglan conversando mejor los pruebo yo. Los del programa te los dejo listos para pedirle el arreglo a Claude.">
          {e.hallazgos.length ? <Panel className="divide-y divide-line">{e.hallazgos.map((h) => <ErrorRepetido key={h.clave} h={h} marcar={(estado) => void accion(`/hallazgos/${encodeURIComponent(h.clave)}`, "POST", { estado })} />)}</Panel>
            : <Nada>No tengo ninguno anotado. Todas las noches reviso lo que leí en el día.</Nada>}
        </Seccion>

        <div className="grid gap-11 lg:grid-cols-2 lg:gap-8">
          <Seccion titulo="Mi diario">
            <ol className="flex max-h-[420px] flex-col gap-3.5 overflow-y-auto pr-2">
              {e.diario.map((d) => <li key={d.id} className="text-[14px] leading-relaxed"><span className="block text-[12px] text-text2">{relTime(d.created_at)}{d.tipo === "idea_de_manuel" && " · tu idea"}</span>{d.texto}</li>)}
              {!e.diario.length && <Nada>Está en blanco. Escribo la primera página en mi primer latido.</Nada>}
            </ol>
          </Seccion>
          <Seccion titulo="Los últimos chats que leí">
            <div className="flex max-h-[420px] flex-col overflow-y-auto pr-2">
              {e.lecturas.map((l) => (
                <button key={`${l.chat}-${l.created_at}`} type="button" onClick={() => navigate(`ticket/${l.chat}`)} className="flex gap-3 border-b border-line py-2.5 text-left text-[13px] leading-relaxed hover:bg-black/[.02]">
                  <span className="tnum w-9 shrink-0 font-mono text-[14px] font-medium" title="Mi nota, de 1 a 5">{l.nota}/5</span>
                  <span className="min-w-0">{l.resumen}{l.grave && <span className="mt-0.5 block font-medium text-signal">Error: {l.que_paso}</span>}</span>
                </button>
              ))}
              {!e.lecturas.length && <Nada>Todavía no leo ninguno. Espero a que pasen 3 horas en silencio para leer un chat completo.</Nada>}
            </div>
          </Seccion>
        </div>

        <p className="text-[12px] leading-relaxed text-text2">
          Nací el {fecha(e.nacio)}. {e.ultimoLatido ? `Mi último latido fue ${relTime(e.ultimoLatido)}.` : "Todavía no late."} Pensar me costó ${e.gasto.hoy.toFixed(2)} hoy y ${e.gasto.mes.toFixed(2)} este mes; nunca paso de ${e.gasto.topeDiario.toFixed(2)} al día.
          No toco precios, promociones ni reglas del negocio, y no escribo más mensajes de los que ya salían.
        </p>
      </div>
      <AnimatePresence>
        {confirmar && (
          <Modal onClose={() => setConfirmar(null)}>
            <div className="flex flex-col items-center gap-4 p-6 text-center">
              <Muneco cara="curioso" size={96} />
              <p className="text-[15px] leading-relaxed">{confirmar.texto}</p>
              <div className="flex gap-2">
                <button type="button" className="btn-quiet h-10 rounded-[6px] px-4 text-[14px]" onClick={() => setConfirmar(null)}>No, déjalo</button>
                <button type="button" disabled={ocupado} className="btn-signal h-10 rounded-[6px] px-4 text-[14px] font-semibold" onClick={() => void accion(confirmar.ruta, "POST").then(() => setConfirmar(null))}>{confirmar.boton}</button>
              </div>
            </div>
          </Modal>
        )}
      </AnimatePresence>
    </div>
  );
}

function Seccion({ titulo, sub, children }: { titulo: string; sub?: string; children: ReactNode }) {
  return (
    <section className="min-w-0">
      <h2 className="text-[19px] font-semibold tracking-[-0.01em]">{titulo}</h2>
      {sub && <p className="mt-1 max-w-[68ch] text-[14px] leading-relaxed text-text2">{sub}</p>}
      <div className="mt-4">{children}</div>
    </section>
  );
}
const Nada = ({ children }: { children: ReactNode }) => <p className="rounded-[10px] border border-dashed border-line-strong px-5 py-4 text-[14px] text-text2">{children}</p>;

/** Arriba de todo: él y tú, conversando. */
function Charla({ e, error, dormir, ocupado }: { e: EstadoDeNeumo; error: string | null; dormir: () => void; ocupado: boolean }) {
  const [hilo, setHilo] = useState<{ de: "manuel" | "neumo"; texto: string }[]>([]);
  const [texto, setTexto] = useState("");
  const [pensando, setPensando] = useState(false);
  const fin = useRef<HTMLDivElement>(null), campo = useRef<HTMLInputElement>(null);
  useEffect(() => { if (hilo.length) fin.current?.scrollIntoView({ block: "nearest", behavior: "smooth" }); }, [hilo, pensando]);
  const cara: Cara = pensando ? "pensando" : e.animo;

  const decir = async (t: string) => {
    const mensaje = t.trim();
    if (!mensaje || pensando) return;
    const historia = hilo.slice(-8);
    setHilo((h) => [...h, { de: "manuel", texto: mensaje }]); setTexto(""); setPensando(true);
    try {
      const r = await pedirANeumo<{ respuesta: string; idea: string | null }>("/hablar", "POST", { mensaje, historia });
      setHilo((h) => [...h, { de: "neumo", texto: r.respuesta }]);
      if (r.idea) void useNeumo.getState().cargar();
    } catch (x) {
      setHilo((h) => [...h, { de: "neumo", texto: `No me llegó tu mensaje (${x instanceof Error ? x.message : "sin conexión"}). ¿Me lo mandas otra vez?` }]);
    }
    setPensando(false);
  };
  return (
    <section className="flex flex-col items-center gap-5 md:flex-row md:items-start md:gap-9">
      <div className="flex shrink-0 flex-col items-center gap-2">
        <Muneco cara={cara} size={186} />
        <h1 className="hidden text-[26px] font-semibold tracking-[-0.02em] md:block">Neumo</h1>
        <button type="button" onClick={dormir} disabled={ocupado} className="btn-quiet h-8 rounded-[6px] px-3 text-[12px]">{e.activo ? "Ponerlo a dormir" : "Despertarlo"}</button>
      </div>
      <div className="flex w-full min-w-0 flex-1 flex-col gap-3 md:pt-3">
        <div className="flex max-h-[380px] flex-col gap-3 overflow-y-auto pl-2.5" aria-live="polite">
          <Globo de="neumo" grande>{saludo(e)}</Globo>
          {hilo.map((m, i) => <Globo key={i} de={m.de}>{m.texto}</Globo>)}
          {pensando && <Globo de="neumo"><span className="text-text2">Déjame pensar…</span></Globo>}
          <div ref={fin} />
        </div>
        {!hilo.length && (
          <div className="flex flex-wrap gap-2 pl-2.5">
            {PREGUNTAS.map((p, i) => (
              <button key={p} type="button" className="rounded-full border border-line-strong bg-surface px-3.5 py-1.5 text-[13px] hover:bg-ink3"
                onClick={() => (i === PREGUNTAS.length - 1 ? (setTexto("Prueba "), campo.current?.focus()) : void decir(p))}>{p}</button>
            ))}
          </div>
        )}
        <form className="flex gap-2 pl-2.5" onSubmit={(ev) => { ev.preventDefault(); void decir(texto); }}>
          <input ref={campo} value={texto} onChange={(ev) => setTexto(ev.target.value)} maxLength={1000} placeholder="Pregúntame algo o dame una idea" aria-label="Escríbele a Neumo"
            className="h-11 min-w-0 flex-1 rounded-[8px] border border-line-strong bg-surface px-3.5 text-[16px] outline-none focus:border-signal md:text-[14px]" />
          <button type="submit" disabled={!texto.trim() || pensando} aria-label="Enviar" className="btn-signal grid h-11 w-11 shrink-0 place-items-center rounded-[8px]"><IconSend size={18} /></button>
        </form>
        <p className="pl-2.5 text-[13px] text-text2">
          {e.conteo.hoy} chats leídos en 24 horas · pruebas corriendo: {e.corriendo.length} · mejoras ganadas: {e.cerradas.filter((p) => p.desenlace === "gana_nuevo").length}
          {error && <span className="text-signal"> · {error}</span>}
        </p>
      </div>
    </section>
  );
}

function Globo({ de, grande = false, children }: { de: "manuel" | "neumo"; grande?: boolean; children: ReactNode }) {
  const mio = de === "manuel";
  return (
    <motion.div initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.2 }}
      className={`relative w-fit max-w-[62ch] rounded-[16px] leading-relaxed whitespace-pre-line ${grande ? "px-5 py-4 text-[17px]" : "px-4 py-2.5 text-[15px]"} ${mio ? "self-end bg-text text-white" : "neumo-globo border border-line bg-surface"}`}>
      {children}
    </motion.div>
  );
}

/** Una prueba es una carrera de dos llantas hasta juntar los chats que hacen falta. */
function Carrera({ p, activo, parar }: { p: PruebaCorriendo; activo: boolean; parar: () => void }) {
  const pista = (color: string, nombre: string, n: number) => {
    const avance = Math.min(1, n / p.porBrazo);
    return (
      <div className="grid grid-cols-[84px_1fr] items-center gap-3">
        <span className="text-[12px] text-text2">{nombre}</span>
        <div className="relative h-9" role="progressbar" aria-label={`${nombre}: ${n} de ${p.porBrazo} chats`} aria-valuenow={n} aria-valuemin={0} aria-valuemax={p.porBrazo}>
          <div className="absolute inset-x-0 bottom-[3px] h-px bg-line-strong" />
          <div className="absolute right-0 bottom-0 h-full w-[7px] opacity-70" style={{ background: "repeating-conic-gradient(#1c1b19 0 25%, #fff 0 50%) 0 0/7px 7px" }} title="Meta" />
          <motion.div className="absolute bottom-[4px]" initial={{ left: 0, rotate: 0 }} animate={{ left: `calc((100% - 38px) * ${avance})`, rotate: Math.round(avance * 2) * 360 }} transition={{ duration: 1.1, ease: [0.2, 0, 0, 1] }}>
            <LlantaChica color={color} />
          </motion.div>
        </div>
      </div>
    );
  };
  return (
    <Panel className="flex flex-col gap-4 p-5">
      <div>
        <h3 className="text-[15px] font-semibold">{p.nombre}</h3>
        <p className="mt-1 text-[14px] leading-relaxed">{p.hipotesis}</p>
      </div>
      <div className="flex flex-col gap-1.5">{pista(NUEVO, "Lo nuevo", p.van.nuevo)}{pista(ANTES, "Lo de antes", p.van.control)}</div>
      <p className="tnum text-[13px] text-text2">
        Van {p.van.nuevo} y {p.van.control} chats de {p.porBrazo} que necesito por lado{p.esperando > 0 && `, y ${p.esperando} que todavía pueden contestar`}.{" "}
        {!activo ? "En pausa." : p.diasQueFaltan ? `Al ritmo de hoy me faltan unos ${p.diasQueFaltan} días.` : "Aún es pronto para decir cuánto falta."} No miro quién va ganando hasta entonces.
      </p>
      <details className="text-[13px] leading-relaxed">
        <summary className="cursor-pointer font-medium">Ver qué cambia</summary>
        <dl className="mt-2.5 flex flex-col gap-2.5">
          <div><dt className="flex items-center gap-1.5 text-text2"><i className="h-2.5 w-2.5 rounded-full" style={{ background: NUEVO }} />Lo nuevo</dt><dd className="whitespace-pre-line">{comoTexto(p.nuevo)}</dd></div>
          <div><dt className="flex items-center gap-1.5 text-text2"><i className="h-2.5 w-2.5 rounded-full" style={{ background: ANTES }} />Lo de antes</dt><dd className="whitespace-pre-line">{comoTexto(p.antes)}</dd></div>
          <div><dt className="text-text2">Por qué se me ocurrió</dt><dd>{p.porque}</dd></div>
          <div><dt className="text-text2">Cuándo y qué cuento</dt><dd>Pasa {p.cuando}. Gana el grupo donde más clientes {p.mide}.</dd></div>
        </dl>
        <button type="button" onClick={parar} className="mt-3 text-text2 underline underline-offset-2 hover:text-signal">Parar esta prueba</button>
      </details>
    </Panel>
  );
}

function Mejora({ e }: { e: EstadoDeNeumo }) {
  const { acumulado: a, grafico: g } = e;
  const testigo = a.testigo, seguro = a.alcanza && (a.bajo > 0 || a.alto < 0);
  const despues = g.puntos.filter((p) => p.dia >= g.nacio).length;
  const barra = (color: string, nombre: string, c: { n: number; exitos: number }) => (
    <div className="grid grid-cols-[110px_1fr_auto] items-center gap-3 text-[13px]">
      <span>{nombre}</span>
      <span className="h-3 rounded-r-[4px]" style={{ background: color, width: `${Math.max(1, de100(c))}%` }} />
      <span className="tnum font-mono">{de100(c)} de cada 100 <span className="text-text2">({c.n} chats)</span></span>
    </div>
  );
  return (
    <Seccion titulo="Cómo he mejorado" sub={`${testigo} de cada 100 clientes nunca reciben mis cambios. Comparo a los demás con ellos, y así sé si la mejora es mía o si solo fue una buena semana.`}>
      <Panel className="flex flex-col gap-6 p-5">
        <div>
          <p className="max-w-[64ch] text-[17px] leading-relaxed">
            {!a.alcanza ? `Todavía no puedo presumir: del grupo sin mis cambios llevo ${a.control.n} chats y necesito al menos 80.`
              : !seguro ? "Hasta ahora los dos grupos van parecidos. La diferencia todavía puede ser pura suerte."
                : a.bajo > 0 ? `Con mis cambios, ${Math.round(a.diferencia * 100)} clientes más de cada 100 dicen qué día vienen.` : `Voy peor que lo original: ${Math.round(-a.diferencia * 100)} clientes menos de cada 100. Conviene ponerme a dormir y revisarme.`}
          </p>
          {a.alcanza && <div className="mt-3 flex flex-col gap-2">{barra(NUEVO, "Con mis cambios", a.nuevo)}{barra(ANTES, "Sin mis cambios", a.control)}<p className="text-[12px] text-text2">Clientes que dieron día de visita, desde que nací.</p></div>}
        </div>
        <div className="border-t border-line pt-5">
          <h3 className="text-[14px] font-semibold">De los que reciben cotización, cuántos dicen qué día vienen</h3>
          <p className="mt-1 mb-3 max-w-[72ch] text-[13px] leading-relaxed text-text2">
            <b className="font-semibold text-text">Qué estás viendo.</b>{" "}
            {g.centro === null ? "Cada punto es un día. Muestra insuficiente para límites: faltan días antes de mi nacimiento para saber qué es lo normal."
              : `Cada punto es un día. La línea es lo normal antes de mí y las punteadas marcan hasta dónde llega la suerte. Un punto rojo, u 8 días seguidos del mismo lado, sí es un cambio de verdad. ${!despues ? "Todavía no hay días míos: cuento cada día cuando pasan 3, para que la gente alcance a contestar." : g.senales.length ? `Señales: ${g.senales.join("; ")}.` : "Por ahora todo está dentro de lo normal."}`}
          </p>
          <GraficoDeControl g={g} />
        </div>
      </Panel>
    </Seccion>
  );
}

const FINAL: Record<string, { nombre: string; tono: string }> = {
  gana_nuevo: { nombre: "Funcionó", tono: "text-ok" }, gana_control: { nombre: "No funcionó", tono: "text-signal" },
  frenada: { nombre: "La paré a tiempo", tono: "text-signal" }, sin_diferencia: { nombre: "Dio lo mismo", tono: "text-text2" }, cancelada: { nombre: "Cancelada", tono: "text-text2" },
};
function Leccion({ p }: { p: EstadoDeNeumo["cerradas"][number] }) {
  const f = FINAL[p.desenlace] ?? FINAL.sin_diferencia;
  return (
    <details className="rounded-[10px] border border-line bg-surface px-5 py-3.5 text-[14px]">
      <summary className="cursor-pointer leading-relaxed"><b className={`font-semibold ${f.tono}`}>{f.nombre}.</b> {p.nombre} <span className="text-[12px] text-text2">· {fecha(p.cerrada)}</span></summary>
      <p className="mt-2 leading-relaxed">{p.aprendizaje}</p>
      <p className="mt-2 text-[13px] leading-relaxed whitespace-pre-line text-text2">Probé: «{comoTexto(p.nuevo)}»{"\n"}Contra: «{comoTexto(p.antes)}»</p>
    </details>
  );
}

const QUIEN_LO_ARREGLA = { indicacion: "Lo pruebo yo", codigo: "Hay que arreglar el programa", negocio: "Lo decides tú" } as const;
function ErrorRepetido({ h, marcar }: { h: Hallazgo; marcar: (estado: "resuelto" | "descartado") => void }) {
  const [copiado, setCopiado] = useState(false);
  const copiar = async () => {
    try { await navigator.clipboard.writeText(h.encargo ?? ""); setCopiado(true); setTimeout(() => setCopiado(false), 2500); } catch { /* sin permiso para copiar: el botón no cambia */ }
  };
  return (
    <div className="flex flex-col gap-2 px-5 py-4 text-[14px] leading-relaxed">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4"><h3 className="font-semibold">{h.titulo}</h3><span className="text-[12px] text-text2">{QUIEN_LO_ARREGLA[h.arreglo]} · visto en {h.chats.length} chats · {relTime(h.visto_ultimo)}</span></div>
      <p className="max-w-[78ch]">{h.explicacion}</p>
      <p className="max-w-[78ch] text-[13px] text-text2">Creo que pasa por esto: {h.causa}</p>
      <div className="flex flex-wrap items-center gap-2 text-[13px]">
        {h.chats.slice(0, 4).map((c) => <button key={c} type="button" onClick={() => navigate(`ticket/${c}`)} className="tnum underline underline-offset-2">chat {c}</button>)}
        <span className="flex-1" />
        {h.encargo && <button type="button" onClick={() => void copiar()} className="btn-signal h-8 rounded-[6px] px-3 font-medium">{copiado ? "Copiado" : "Copiar para Claude"}</button>}
        <button type="button" onClick={() => marcar("resuelto")} className="btn-quiet h-8 rounded-[6px] px-3">Ya está arreglado</button>
        <button type="button" onClick={() => marcar("descartado")} className="btn-quiet h-8 rounded-[6px] px-3">No es un error</button>
      </div>
    </div>
  );
}
