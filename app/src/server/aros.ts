/**
 * El panel de AROS (Herramientas → Aros): la lista, los cambios del negocio, la
 * foto y las piezas para mandar a mano. Solo donde `politica.vendeAros`.
 *
 * Un cambio vale para las dos marcas: el panel que lo recibe lo guarda y se lo
 * reenvía a la hermana; el que llega con ?desdeHermana=1 no se reenvía otra vez.
 */
import express from "express";
import { z } from "zod";
import {
  calcesDelVehiculo, dolares, INCLUYE_CON_SERVICIO, INCLUYE_SIN_SERVICIO, lineaDeOpcion, medidaDelAro, perforacionEnTexto, perforacionesDe,
  precioDesde, todosLosArosDeVenta, type AroDeVenta,
} from "../domain/arosDeVenta.js";
import { negocio } from "../negocio/index.js";
import { politica } from "../negocio/politica.js";
import { renderCotizacionDeAros, renderOpcionesDeAros } from "../render/arosPiezas.js";
import { agregarAro, cambiarAro, guardarFotoDeAro, refrescarArosDeVenta } from "../services/arosDeVenta.js";
import { getPiecesConfig } from "../services/settings.js";
import { pngToQuotePdf } from "../services/quotePdf.js";

export type ReenvioALaHermana = (metodo: "POST" | "PATCH", ruta: string, cuerpo: unknown) => Promise<{ ok: boolean; error?: string } | null>;

const hoy = () => new Date().toLocaleDateString("es-EC", { day: "2-digit", month: "2-digit", year: "numeric", timeZone: "America/Guayaquil" });
const mensajeDe = (e: unknown) => e instanceof z.ZodError ? `Revise: ${e.issues.map((i) => i.path.join(".") || i.message).join(", ")}.` : e instanceof Error ? e.message : "No se pudo guardar";

const Pieza = z.object({
  tipo: z.enum(["opciones", "cotizacion"]), ids: z.string().min(1).max(400),
  servicio: z.enum(["completo", "solo_aros"]).default("completo"), juegos: z.coerce.number().int().min(1).max(10).default(1),
  vehiculo: z.string().trim().max(34).optional(), formato: z.enum(["png", "pdf"]).default("png"),
});

export function crearRutasDeAros(opciones: { exigirEdicion: express.RequestHandler; reenviar: ReenvioALaHermana; conHermana: () => boolean }): express.Router {
  const r = express.Router();
  r.use((_req, res, next) => {
    if (politica.vendeAros) return next();
    if (_req.method === "GET" && _req.path === "/") return void res.json({ ok: true, habilitada: false, aros: [] });
    res.status(404).json({ ok: false, error: "Este negocio no vende aros." });
  });

  r.get("/", async (_req, res) => {
    await refrescarArosDeVenta();
    res.json({ ok: true, habilitada: true, aros: todosLosArosDeVenta(), conHermana: opciones.conHermana() });
  });

  /** «¿Qué huecos usa un Aveo 2015?», para el asesor que tiene al cliente en frente. */
  r.get("/calce", (req, res) => {
    const texto = String(req.query.vehiculo ?? "").slice(0, 60);
    const anio = Number(req.query.anio) || null;
    const calces = texto.trim() ? calcesDelVehiculo(texto, anio) : [];
    res.json({ ok: true, perforaciones: perforacionesDe(calces), filas: calces.map((c) => ({ vehiculo: `${c.marca} ${c.modelo}`, desde: c.desde, hasta: c.hasta, perforacion: `${c.pernos}x${c.pcd}`, centro: c.centro, confianza: c.confianza, nota: c.nota ?? null })) });
  });

  const elegidos = (ids: string): AroDeVenta[] => ids.split(",").map((id) => todosLosArosDeVenta().find((a) => a.id === id)).filter((a): a is AroDeVenta => Boolean(a));

  r.get("/pieza", async (req, res) => {
    try {
      const p = Pieza.parse(req.query);
      const aros = elegidos(p.ids);
      if (!aros.length) return void res.status(404).json({ ok: false, error: "Elija al menos un aro." });
      const piezas = await getPiecesConfig();
      let png: Buffer;
      if (p.tipo === "opciones") {
        png = await renderOpcionesDeAros({ aros: aros.slice(0, 4), fecha: hoy(), piezas, identidad: negocio.identidadPorDefecto, titulo: p.vehiculo ? `PARA SU ${p.vehiculo.toUpperCase()}` : null });
      } else {
        const [a] = aros;
        const precio = p.servicio === "completo" ? a.precioConServicio ?? a.precioSinServicio : a.precioSinServicio ?? a.precioConServicio;
        if (precio === null) return void res.status(400).json({ ok: false, error: `Primero póngale precio al ${a.codigo}.` });
        png = await renderCotizacionDeAros({
          aro: a, juegos: p.juegos, numero: `COT-${Date.now().toString(36).toUpperCase()}`, fecha: hoy(), total: precio * p.juegos, precioAros: precio * p.juegos,
          incluye: a.unidad === "aro" ? [] : p.servicio === "completo" ? INCLUYE_CON_SERVICIO : INCLUYE_SIN_SERVICIO, llanta: null, piezas,
          identidad: negocio.identidadPorDefecto, vehiculo: p.vehiculo ?? null,
        });
      }
      res.setHeader("cache-control", "no-store");
      if (p.formato === "pdf") return void res.type("application/pdf").send(await pngToQuotePdf(png));
      res.type("png").send(png);
    } catch (e) {
      res.status(e instanceof z.ZodError ? 400 : 500).json({ ok: false, error: mensajeDe(e) });
    }
  });

  /** El texto para copiar y pegar en WhatsApp, el mismo que escribe el bot. */
  r.get("/mensaje", (req, res) => {
    const aros = elegidos(String(req.query.ids ?? ""));
    const total = req.query.tipo === "cotizacion" && aros[0] ? (req.query.servicio === "solo_aros" ? aros[0].precioSinServicio : null) ?? aros[0].precioConServicio ?? precioDesde(aros[0]) : null;
    const texto = req.query.tipo === "cotizacion" && aros[0]
      ? [`*Juego de 4 aros ${aros[0].codigo}*`, `${aros[0].acabado}, ${medidaDelAro(aros[0])}, ${perforacionEnTexto(aros[0])}`,
          `Incluye: ${(req.query.servicio === "solo_aros" ? INCLUYE_SIN_SERVICIO : INCLUYE_CON_SERVICIO).join(", ")}.`, `*Total: ${total === null ? "por confirmar" : dolares(total)}*`,
          "Antes de instalarlos comprobamos en el local que calcen en su vehículo."].join("\n")
      : [...aros.slice(0, 4).map((a, i) => lineaDeOpcion(a, i + 1)), "¿Cuál le cotizo?"].join("\n\n");
    res.json({ ok: true, texto });
  });

  const conReenvio = async (req: express.Request, res: express.Response, metodo: "POST" | "PATCH", ruta: string, hacer: () => Promise<AroDeVenta>) => {
    try {
      const aro = await hacer();
      const hermana = req.query.desdeHermana === "1" ? null : await opciones.reenviar(metodo, `/aros${ruta}?desdeHermana=1`, req.body);
      res.json({ ok: true, aro, hermana });
    } catch (e) {
      res.status(400).json({ ok: false, error: mensajeDe(e) });
    }
  };
  const id = (req: express.Request) => String(req.params.id);
  r.post("/", opciones.exigirEdicion, (req, res) => conReenvio(req, res, "POST", "", () => agregarAro(req.body)));
  r.patch("/:id", opciones.exigirEdicion, (req, res) => conReenvio(req, res, "PATCH", `/${encodeURIComponent(id(req))}`, () => cambiarAro(id(req), req.body)));
  // Tipo propio: el `express.json()` del panel corta en 100 kB.
  r.post("/:id/foto", opciones.exigirEdicion, express.json({ limit: "3mb", type: "application/vnd.autoventa.foto+json" }), (req, res) =>
    conReenvio(req, res, "POST", `/${encodeURIComponent(id(req))}/foto`, async () => {
      await guardarFotoDeAro(id(req), String(req.body?.foto ?? ""));
      return todosLosArosDeVenta().find((a) => a.id === id(req))!;
    }));
  return r;
}
