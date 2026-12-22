/**
 * Ajustes → WhatsApp: el enlace para que el cliente conecte su número solo.
 *
 * Solo lo ve soporte (el servidor responde 403 a los demás y la tarjeta no se
 * pinta). La clave del enlace se muestra una única vez: si se pierde, se crea
 * otro, y el anterior deja de servir.
 */
import { useCallback, useEffect, useState } from "react";
import { authHeaders } from "../data/realSource";

interface Enlace {
  numero: string;
  venceAt: string;
  estado: "pendiente" | "conectando" | "conectado";
  ultimoError: string | null;
  conectadoAt: string | null;
  nombre: string | null;
  tokenVenceAt: string | null;
}

const fecha = (iso: string) =>
  new Date(iso).toLocaleString("es-EC", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

function estadoEnTexto(e: Enlace): { texto: string; tono: string } {
  if (e.estado === "conectado") {
    return { texto: `Conectado${e.conectadoAt ? ` el ${fecha(e.conectadoAt)}` : ""}. El bot queda apagado hasta que lo enciendas arriba.`, tono: "text-ok" };
  }
  if (e.estado === "conectando") return { texto: "El cliente lo está conectando ahora.", tono: "text-text2" };
  if (new Date(e.venceAt).getTime() < Date.now()) return { texto: "Venció sin usarse. Crea otro.", tono: "text-text2" };
  return { texto: `Esperando al cliente. Vence el ${fecha(e.venceAt)}`, tono: "text-text2" };
}

export function EnlaceWhatsApp() {
  const [visible, setVisible] = useState(false);
  const [disponible, setDisponible] = useState(true);
  const [enlace, setEnlace] = useState<Enlace | null>(null);
  const [numero, setNumero] = useState("");
  const [url, setUrl] = useState("");
  const [creando, setCreando] = useState(false);
  const [error, setError] = useState("");
  const [copiado, setCopiado] = useState<"" | "enlace" | "mensaje">("");

  const leer = useCallback(async () => {
    const r = await fetch("/api/channel/enlace", { headers: authHeaders() }).catch(() => null);
    if (!r?.ok) return;
    const j = (await r.json()) as { disponible: boolean; enlace: Enlace | null };
    setDisponible(j.disponible);
    setEnlace(j.enlace);
    setVisible(true);
  }, []);

  useEffect(() => { void leer(); }, [leer]);

  // Mientras el cliente está en eso, la tarjeta se actualiza sola.
  const esperando = enlace !== null && enlace.estado !== "conectado";
  useEffect(() => {
    if (!esperando) return;
    const reloj = setInterval(() => void leer(), 10_000);
    return () => clearInterval(reloj);
  }, [esperando, leer]);

  if (!visible) return null;

  async function crear() {
    setCreando(true);
    setError("");
    try {
      const r = await fetch("/api/channel/enlace", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...authHeaders() },
        body: JSON.stringify({ numero }),
      });
      const j = (await r.json().catch(() => ({}))) as { url?: string; error?: string };
      if (!r.ok || !j.url) throw new Error(j.error ?? `Error ${r.status}`);
      setUrl(j.url);
      setNumero("");
      await leer();
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo crear el enlace");
    } finally {
      setCreando(false);
    }
  }

  async function copiar(que: "enlace" | "mensaje") {
    const mensaje = `Hola, este es el enlace para conectar el WhatsApp del negocio. Ahí están los pasos, toma unos 10 minutos. Ábrelo en una computadora y ten a la mano el celular con ese número:\n\n${url}\n\nSirve una sola vez y vence en 3 días. Cualquier cosa me escribes por aquí`;
    try {
      await navigator.clipboard.writeText(que === "enlace" ? url : mensaje);
      setCopiado(que);
      setTimeout(() => setCopiado(""), 1800);
    } catch {
      setError("El navegador no dejó copiar. Selecciona el enlace y cópialo a mano.");
    }
  }

  const estado = enlace ? estadoEnTexto(enlace) : null;

  return (
    <section className="rounded-[10px] border border-line bg-surface p-6">
      <p className="microlabel">Conectar con un enlace</p>
      <h2 className="serif mt-2 text-[18px]">Que el cliente conecte su WhatsApp solo</h2>
      <p className="mt-2 max-w-xl text-[14px] leading-relaxed text-text2">
        Escribe el número del negocio, crea el enlace y mándaselo. La página le explica cada paso
        y al terminar el número queda conectado aquí, con el bot apagado.
      </p>

      {!disponible ? (
        <p className="mt-4 rounded-[8px] bg-bg px-4 py-3 text-[13px]">
          Falta configurar nuestra app de Meta en este servicio. Los pasos están en docs/ENLACE_WHATSAPP.md.
        </p>
      ) : (
        <form className="mt-4 flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); void crear(); }}>
          <label className="block">
            <span className="microlabel mb-1.5 block">Número del negocio</span>
            <input
              inputMode="tel"
              className="settings-input max-w-64 font-mono text-[13px]"
              placeholder="0991234567"
              value={numero}
              onChange={(e) => setNumero(e.target.value)}
            />
          </label>
          <button
            type="submit"
            disabled={creando || numero.replace(/\D/g, "").length < 10}
            className="rounded-[8px] bg-signal px-5 py-3 text-[13px] font-semibold text-white disabled:opacity-50"
          >
            {creando ? "Creando…" : enlace ? "Crear uno nuevo" : "Crear enlace"}
          </button>
        </form>
      )}
      {enlace && enlace.estado !== "conectado" && disponible && (
        <p className="mt-2 text-[12px] text-text2">Si creas uno nuevo, el anterior deja de servir.</p>
      )}
      {error && <p role="alert" className="mt-3 text-[13px] font-semibold text-signal">{error}</p>}

      {url && (
        <div className="mt-4 rounded-[8px] bg-bg px-4 py-3">
          <p className="font-mono text-[12px] break-all select-all">{url}</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" onClick={() => void copiar("mensaje")} className="rounded-[8px] bg-text px-4 py-2.5 text-[13px] font-semibold text-white">
              {copiado === "mensaje" ? "Copiado" : "Copiar mensaje para el cliente"}
            </button>
            <button type="button" onClick={() => void copiar("enlace")} className="rounded-[8px] border border-line bg-surface px-4 py-2.5 text-[13px] font-semibold">
              {copiado === "enlace" ? "Copiado" : "Copiar solo el enlace"}
            </button>
          </div>
          <p className="mt-2 text-[12px] text-text2">Cópialo ahora: al salir de esta pantalla no se vuelve a mostrar.</p>
        </div>
      )}

      {enlace && estado && (
        <div className="mt-4 border-t border-line pt-4 text-[13px]">
          <p><b>+{enlace.numero}</b>{enlace.nombre ? ` · ${enlace.nombre}` : ""}</p>
          <p className={`mt-0.5 ${estado.tono}`}>{estado.texto}</p>
          {enlace.ultimoError && enlace.estado !== "conectado" && (
            <p className="mt-1 text-signal">Último intento: {enlace.ultimoError}</p>
          )}
          {enlace.estado === "conectado" && enlace.tokenVenceAt && (
            <p className="mt-1 font-semibold text-signal">
              Este permiso vence el {fecha(enlace.tokenVenceAt)}: la configuración de Meta que se usó no es la permanente.
            </p>
          )}
        </div>
      )}
    </section>
  );
}
