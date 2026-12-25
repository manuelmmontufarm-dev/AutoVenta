import type { Request, Response, Router } from "express";
import { z } from "zod";
import { PALANCAS, type PalancaId } from "../../domain/neumo.js";
import { cancelarPrueba, estadoDeNeumo, hablar, marcarHallazgo, pausar, volverALoDeSiempre } from "../../services/neumo.js";
import { esUsuarioDeSoporte } from "../../services/avisosASoporte.js";

/**
 * Las rutas de Neumo (docs/neumo/README.md). Son solo de Manuel (soporte): la
 * página muestra errores del bot, pruebas a medias y lo que gasta en IA, y sus
 * botones cambian lo que el bot les dice a los clientes. Para los demás
 * usuarios del panel Neumo no existe y la pestaña no aparece.
 */
const esManuel = (req: Request): boolean => {
  const usuario = (req as Request & { usuario?: { id: string } | null }).usuario;
  return !usuario || esUsuarioDeSoporte(usuario.id);
};
function soloManuel(req: Request, res: Response, next: () => void): void {
  if (esManuel(req)) return next();
  res.status(403).json({ ok: false, error: "Esto solo lo puede hacer Manuel" });
}

const charla = z.object({
  mensaje: z.string().trim().min(1).max(1000),
  historia: z.array(z.object({ de: z.enum(["manuel", "neumo"]), texto: z.string().max(1500) })).max(20).default([]),
});
const esPalanca = (id: unknown): id is PalancaId => PALANCAS.some((p) => p.id === id);

export function registrar(router: Router): void {
  const contestar = (hacer: (req: Request) => Promise<object | null>, siNo: string) => async (req: Request, res: Response) => {
    try {
      const r = await hacer(req);
      if (!r) return void res.status(404).json({ ok: false, error: siNo });
      res.setHeader("Cache-Control", "no-store");
      res.json({ ok: true, ...r });
    } catch (e) {
      console.error("⚠️ Neumo:", e instanceof Error ? e.message : e);
      res.status(500).json({ ok: false, error: "Neumo no pudo contestar" });
    }
  };
  const conEstado = async (hizo: boolean | void) => (hizo === false ? null : { ...(await estadoDeNeumo()) });

  router.get("/hub/neumo", contestar(async (req) => (esManuel(req) ? estadoDeNeumo() : { disponible: false }), "No hay datos"));
  router.put("/hub/neumo", soloManuel, contestar(async (req) => {
    const activo = (req.body as { activo?: unknown } | null)?.activo;
    return typeof activo === "boolean" ? conEstado(await pausar(activo)) : null;
  }, "Falta decir si queda despierto o dormido"));
  router.post("/hub/neumo/hablar", soloManuel, contestar(async (req) => {
    const e = charla.safeParse(req.body);
    return e.success ? hablar(e.data.mensaje, e.data.historia) : null;
  }, "Escríbele algo (hasta 1000 letras)"));
  router.post("/hub/neumo/pruebas/:id/parar", soloManuel, contestar(
    async (req) => conEstado(await cancelarPrueba(req.params.id)), "Esa prueba ya terminó"));
  router.post("/hub/neumo/volver/:palanca", soloManuel, contestar(
    async (req) => (esPalanca(req.params.palanca) ? conEstado(await volverALoDeSiempre(req.params.palanca)) : null), "Eso no existe"));
  router.post("/hub/neumo/hallazgos/:clave", soloManuel, contestar(async (req) => {
    const estado = (req.body as { estado?: unknown } | null)?.estado;
    return estado === "resuelto" || estado === "descartado" ? conEstado(await marcarHallazgo(req.params.clave, estado)) : null;
  }, "Ese hallazgo ya no está abierto"));
}
