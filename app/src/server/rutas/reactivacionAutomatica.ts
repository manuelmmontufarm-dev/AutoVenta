import type { Request, Response, Router } from "express";
import { z } from "zod";
import { emitLiveEvent } from "../../services/liveEvents.js";
import {
  TOPE_MAXIMO,
  barrerReactivacionAutomatica,
  guardarAjusteDeReactivacion,
  resumenDeReactivacion,
} from "../../services/reactivacionAutomatica.js";

/**
 * Las rutas de la reactivación automática (checklist v3, R-27). Ver
 * `services/reactivacionAutomatica.ts`. Ninguna manda un mensaje: prender el
 * interruptor solo deja que el worker lo haga, y la corrida en seco no envía
 * ni guarda nada.
 */

/** Prender o cambiar el tope es del administrador (o de la clave cruda), como los usuarios y los avisos. */
function esAdministrador(req: Request): boolean {
  const usuario = (req as Request & { usuario?: { rol?: string } | null }).usuario;
  return !usuario || usuario.rol === "admin";
}

const error = (res: Response, e: unknown, texto: string) =>
  res.status(500).json({ ok: false, error: e instanceof Error ? e.message : texto });

export function registrar(router: Router): void {
  router.get("/hub/reactivacion-automatica", async (_req, res) => {
    try {
      res.json({ ok: true, ...(await resumenDeReactivacion()) });
    } catch (e) {
      error(res, e, "No se pudo leer la reactivación automática");
    }
  });

  router.put("/hub/reactivacion-automatica", async (req, res) => {
    if (!esAdministrador(req)) {
      return res.status(403).json({ ok: false, error: "Solo un administrador puede cambiar esto" });
    }
    const entrada = z.object({
      activo: z.boolean().optional(),
      topeDiario: z.number().int().min(1).max(TOPE_MAXIMO).optional(),
    }).safeParse(req.body);
    if (!entrada.success) {
      return res.status(400).json({ ok: false, error: `El tope va de 1 a ${TOPE_MAXIMO} por día.` });
    }
    try {
      await guardarAjusteDeReactivacion(entrada.data);
      emitLiveEvent("settings");
      res.json({ ok: true, ...(await resumenDeReactivacion()) });
    } catch (e) {
      error(res, e, "No se pudo guardar");
    }
  });

  // A quién le escribiría ahora mismo, sin mandar ni guardar nada.
  router.post("/hub/reactivacion-automatica/corrida-en-seco", async (_req, res) => {
    try {
      res.json({ ok: true, corrida: await barrerReactivacionAutomatica(new Date(), { enSeco: true }) });
    } catch (e) {
      error(res, e, "No se pudo hacer la corrida en seco");
    }
  });
}
