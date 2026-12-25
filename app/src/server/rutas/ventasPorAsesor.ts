/**
 * Rutas de «Ventas por asesor» (checklist v3, R-28…R-30). Solo lectura:
 *  - GET /hub/ventas-por-asesor?mes=YYYY-MM|todos → el reparto y el detalle;
 *  - GET /hub/ventas-por-asesor.csv?mes=…        → «Descargar mes».
 */
import type express from "express";
import { csvDeComisiones, nombreDelCsv, pagaComisiones, ventasPorAsesor } from "../../services/ventasPorAsesor.js";

const mesDe = (req: express.Request) => (typeof req.query.mes === "string" && req.query.mes ? req.query.mes : null);
const mensaje = (error: unknown) => (error instanceof Error ? error.message : "No se pudo armar el reparto");

export function registrarVentasPorAsesor(router: express.Router): void {
  router.get("/hub/ventas-por-asesor", async (req, res) => {
    try {
      res.json({ ok: true, ventasPorAsesor: await ventasPorAsesor(mesDe(req)) });
    } catch (error) {
      console.error("⚠️  Ventas por asesor:", mensaje(error));
      res.status(500).json({ ok: false, error: mensaje(error) });
    }
  });

  router.get("/hub/ventas-por-asesor.csv", async (req, res) => {
    if (!pagaComisiones()) return res.status(404).json({ ok: false, error: "Este negocio no lleva comisiones" });
    try {
      const datos = await ventasPorAsesor(mesDe(req));
      res.setHeader("Content-Type", "text/csv; charset=utf-8");
      res.setHeader("Content-Disposition", `attachment; filename="${nombreDelCsv(datos.periodo.clave)}"`);
      res.setHeader("Cache-Control", "no-store");
      res.send(csvDeComisiones(datos.detalle, datos.fuente));
    } catch (error) {
      console.error("⚠️  Ventas por asesor (CSV):", mensaje(error));
      res.status(500).json({ ok: false, error: mensaje(error) });
    }
  });
}
