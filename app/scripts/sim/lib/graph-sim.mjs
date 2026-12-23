/**
 * La Graph API de Meta, de mentira, pero completa.
 *
 * El stub de la prueba de carga (`loadtest/stub-graph.mjs`) solo cuenta lo que
 * salió: de las piezas se queda con el `media_id` y TIRA los bytes. Para el
 * simulador eso no sirve — la imagen de la cotización ES media conversación, y
 * la mitad de los errores de Depot se ven en la pieza, no en el texto.
 *
 * Aquí los bytes se guardan y se sirven, y cada envío queda en una lista
 * ordenada que es la única fuente de verdad de «qué vio el cliente»: no la
 * tabla `messages` (que dice lo que el bot CREYÓ mandar) sino lo que de verdad
 * salió por el cable.
 *
 * No manda nada a ningún lado. Es un servidor HTTP local y nada más.
 */
import { createServer } from "node:http";
import { writeFileSync, mkdirSync } from "node:fs";
import { resolve } from "node:path";

const EXTENSION = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "application/pdf": "pdf",
};

/**
 * @param {{ puerto: number, dirPiezas: string }} opciones
 * @returns {Promise<{ enviados: () => object[], desde: (n:number) => object[], reset: () => void, cerrar: () => Promise<void>, puerto: number }>}
 */
export async function levantarGraphSim({ puerto, dirPiezas }) {
  mkdirSync(dirPiezas, { recursive: true });

  /** Todo lo que el bot intentó enviar, en orden. */
  const enviados = [];
  /** media_id → { archivo, mime, nombre } — lo que el bot MANDÓ. */
  const piezas = new Map();
  /** media_id → { bytes, mime } — lo que el cliente manda (fotos, audios). */
  const entrantes = new Map();
  let contador = 0;
  // Para probar el respaldo: los próximos N mensajes con botones se rechazan
  // como lo haría Meta (400 con su error) y el bot tiene que mandar el mismo
  // texto plano. Se cuenta y se apaga solo, para que un escenario no deje
  // rechazando al siguiente. Se prende desde la pantalla: POST /api/graph.
  let rechazarBotones = 0;

  const server = createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", `http://127.0.0.1:${puerto}`);
    const ruta = url.pathname;

    // --- API del simulador (no es Meta) ---------------------------------
    if (ruta === "/_sim/enviados") {
      const desde = Number(url.searchParams.get("desde") ?? "0");
      return json(res, 200, enviados.filter((e) => e.n > desde));
    }
    // Descarga de media entrante: `downloadMedia` pide primero el metadato a
    // GET /{mediaId} y después baja el `url` que ahí venga. Las dos patas están
    // acá para que la visión y la transcripción del bot corran DE VERDAD sobre
    // la foto o el audio que se adjuntó en la pantalla.
    if (ruta.startsWith("/_sim/descarga/")) {
      const media = entrantes.get(decodeURIComponent(ruta.slice("/_sim/descarga/".length)));
      if (!media) return json(res, 404, { error: "media entrante desconocida" });
      res.writeHead(200, { "Content-Type": media.mime, "Cache-Control": "no-store" });
      return res.end(media.bytes);
    }
    if (req.method === "GET") {
      const id = decodeURIComponent(ruta.replace(/^\//, ""));
      const media = entrantes.get(id);
      if (media) {
        return json(res, 200, {
          id,
          url: `http://127.0.0.1:${puerto}/_sim/descarga/${encodeURIComponent(id)}`,
          mime_type: media.mime,
          file_size: media.bytes.length,
          messaging_product: "whatsapp",
        });
      }
    }

    if (ruta.startsWith("/_sim/pieza/")) {
      const pieza = piezas.get(decodeURIComponent(ruta.slice("/_sim/pieza/".length)));
      if (!pieza) return json(res, 404, { error: "pieza desconocida" });
      res.writeHead(200, { "Content-Type": pieza.mime, "Cache-Control": "no-store" });
      return res.end(pieza.bytes);
    }

    // --- Plantillas (19-nov-2026): el panel pregunta a Meta el estado ------
    // `debug_token` dice qué WABA gestiona el token; `message_templates` lista
    // las plantillas. En el simulador todas están aprobadas como Utilidad, para
    // que el mensaje de la mañana y los seguimientos se puedan ejercitar.
    if (req.method === "GET" && ruta.endsWith("/debug_token")) {
      return json(res, 200, { data: { is_valid: true, granular_scopes: [
        { scope: "whatsapp_business_management", target_ids: ["SIM_WABA"] },
      ] } });
    }
    if (req.method === "GET" && ruta.endsWith("/message_templates")) {
      const nombres = ["avisos_del_dia_v1", "recordatorio_visita_v1", "recordatorio_visita_hoy_v1", "visita_no_llego_v1"];
      return json(res, 200, { data: nombres.map((name, i) => ({
        id: `SIM_TPL_${i + 1}`, name, status: "APPROVED", category: "UTILITY", language: "es",
        components: [{ type: "BODY", text: `Texto de ${name} (simulador)` }],
      })) });
    }

    // --- Diagnóstico de canal: el panel pregunta por el número -----------
    if (req.method === "GET") {
      return json(res, 200, {
        id: "SIM",
        name: "Simulador local",
        display_phone_number: "+593 00 000 0000",
        verified_name: "Depot Tire (simulador)",
        quality_rating: "GREEN",
      });
    }

    // --- Subida de media: aquí SÍ se guardan los bytes -------------------
    if (/\/media\/?$/.test(ruta)) {
      contador += 1;
      const mediaId = `SIM_MEDIA_${contador}`;
      try {
        const bytes = await leerCuerpo(req);
        const form = await new Response(bytes, {
          headers: { "content-type": req.headers["content-type"] ?? "" },
        }).formData();
        const archivo = form.get("file");
        if (archivo && typeof archivo !== "string") {
          const buf = Buffer.from(await archivo.arrayBuffer());
          const mime = archivo.type || "application/octet-stream";
          const nombre = `${mediaId}.${EXTENSION[mime] ?? "bin"}`;
          writeFileSync(resolve(dirPiezas, nombre), buf);
          piezas.set(mediaId, { bytes: buf, mime, nombre });
        }
      } catch (error) {
        console.error(`[graph-sim] no se pudo leer la pieza subida: ${error?.message ?? error}`);
      }
      return json(res, 200, { id: mediaId });
    }

    // --- Envío de mensajes ------------------------------------------------
    const crudo = await leerCuerpo(req);
    const cuerpo = (() => { try { return JSON.parse(crudo.toString("utf8")); } catch { return {}; } })();
    if (rechazarBotones > 0 && cuerpo.type === "interactive") {
      rechazarBotones -= 1;
      return json(res, 400, {
        error: { message: "(#131009) Parameter value is not valid", type: "OAuthException", code: 131009,
          error_data: { details: "simulador: botones rechazados a propósito (POST /api/graph)" } },
      });
    }
    contador += 1;
    const wamid = `wamid.SIM_${contador}`;
    // El «escribiendo…» y el acuse de lectura salen por la misma ruta que un
    // mensaje, sin `type`. Sin distinguirlos, la pantalla los pintaba como una
    // burbuja vacía del bot en cada turno.
    const tipo = cuerpo.type
      ?? (cuerpo.template ? "template"
        : cuerpo.typing_indicator ? "escribiendo"
        : cuerpo.status === "read" ? "lectura"
        : "desconocido");
    const mediaId = cuerpo.image?.id ?? cuerpo.document?.id ?? cuerpo.audio?.id ?? null;

    enviados.push({
      n: enviados.length + 1,
      en: new Date().toISOString(),
      para: cuerpo.to ?? null,
      tipo,
      // Un mensaje con botones trae su texto en `interactive.body`, no en
      // `text.body`: sin esto la pantalla pintaba la burbuja vacía justo en el
      // turno que se quería revisar.
      texto: cuerpo.text?.body ?? cuerpo.interactive?.body?.text ?? null,
      botones: (cuerpo.interactive?.action?.buttons ?? []).map((b) => ({
        id: b.reply?.id ?? null,
        titulo: b.reply?.title ?? null,
      })),
      caption: cuerpo.image?.caption ?? cuerpo.document?.caption ?? null,
      nombreArchivo: cuerpo.document?.filename ?? null,
      mediaId,
      // La URL que la UI puede pintar directamente.
      pieza: mediaId && piezas.has(mediaId) ? `/api/pieza/${mediaId}` : null,
      plantilla: cuerpo.template?.name ?? null,
      wamid,
    });

    return json(res, 200, {
      messaging_product: "whatsapp",
      contacts: [{ input: cuerpo.to ?? "", wa_id: cuerpo.to ?? "" }],
      messages: [{ id: wamid }],
    });
  });

  await new Promise((ok) => server.listen(puerto, "127.0.0.1", ok));

  return {
    puerto,
    enviados: () => enviados,
    desde: (n) => enviados.filter((e) => e.n > n),
    piezaDe: (mediaId) => piezas.get(mediaId) ?? null,
    /** Registra una foto/audio del cliente y devuelve el media_id que verá el bot. */
    registrarEntrante: (bytes, mime) => {
      contador += 1;
      const id = `SIM_IN_MEDIA_${contador}`;
      entrantes.set(id, { bytes, mime });
      return id;
    },
    reset: () => { enviados.length = 0; },
    /** Prende o apaga el rechazo de los mensajes con botones (prueba del respaldo a texto). */
    rechazarBotones: (n) => { rechazarBotones = n === true ? 1 : Math.max(0, Number(n) || 0); return rechazarBotones; },
    /** Los botones del último mensaje con botones que se le mandó a `para`. */
    ultimosBotones: (para) => [...enviados].reverse().find((e) => e.para === para && (e.botones ?? []).length)?.botones ?? null,
    /** El wamid del último mensaje que ofreció ese botón: es el `context.id` que Meta manda al tocarlo. */
    wamidDelBoton: (id) => [...enviados].reverse().find((e) => (e.botones ?? []).some((b) => b.id === id))?.wamid ?? null,
    cerrar: () => new Promise((ok) => server.close(ok)),
  };
}

function json(res, code, data) {
  res.writeHead(code, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
  res.end(JSON.stringify(data));
}

function leerCuerpo(req) {
  return new Promise((ok, fail) => {
    const trozos = [];
    req.on("data", (t) => trozos.push(t));
    req.on("end", () => ok(Buffer.concat(trozos)));
    req.on("error", fail);
  });
}
