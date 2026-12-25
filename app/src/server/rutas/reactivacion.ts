/**
 * Rutas de la pestaña Reactivación (checklist v3, R-11).
 *
 * Solo lectura. «Enviar plantilla» y los cuatro finales usan las rutas que ya
 * existen en `admin.ts`, para que queden con el mismo nombre, la misma
 * política de envío y el mismo historial que cuando se hacen desde el chat.
 */
import type { Router } from "express";
import { leerReactivacion } from "../../services/reactivacion.js";
import { ajusteDeReactivacion } from "../../services/reactivacionAutomatica.js";

export function registrarReactivacion(router: Router): void {
  router.get("/hub/reactivacion", async (_req, res) => {
    try {
      // Con la automática prendida el panel esconde la pestaña: ya no hace falta que alguien entre a escribirles.
      const [reactivacion, ajuste] = await Promise.all([leerReactivacion(), ajusteDeReactivacion()]);
      res.json({ ok: true, reactivacion: { ...reactivacion, automatica: ajuste.activo } });
    } catch (error) {
      console.error("❌ reactivacion:", error);
      res.status(500).json({ ok: false, error: "No se pudo leer la lista de reactivación" });
    }
  });
}
