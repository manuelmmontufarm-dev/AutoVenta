/**
 * Rutas del laboratorio de pruebas, para la tarea programada en la nube:
 *  - GET  /laboratorio/resumen → la prueba que corre y los gráficos;
 *  - GET  /laboratorio/chats?dias=7&limite=40&cotizo=no → chats sin datos personales;
 *  - POST /laboratorio/frenar → apaga la prueba solo si está haciendo daño.
 *
 * Tienen su propia clave (`LABORATORIO_KEY`), que no abre nada más del panel:
 * la ADMIN_KEY puede cambiar precios y prompts, y no debe vivir en la nube.
 */
import { createHash, timingSafeEqual } from "node:crypto";
import type express from "express";
import { chatsDelLaboratorio, frenarPrueba, resumenDelLaboratorio, TOPE_DE_CHATS } from "../../services/laboratorio.js";

const huella = (s: string) => createHash("sha256").update(s).digest();

function exigirClave(req: express.Request, res: express.Response, next: express.NextFunction) {
  const clave = process.env.LABORATORIO_KEY?.trim();
  if (!clave) return res.status(503).json({ ok: false, error: "El laboratorio está apagado: falta LABORATORIO_KEY" });
  // El secreto de la nube se llena a mano: también vale en `Authorization`, con o sin «Bearer», que es lo que trae el formulario.
  const dada = (req.header("x-laboratorio-key") ?? req.header("authorization") ?? "").replace(/^Bearer\b/i, "").trim();
  if (!dada) return res.status(401).json({ ok: false, error: "No llegó ninguna clave del laboratorio" });
  if (!timingSafeEqual(huella(dada), huella(clave))) return res.status(401).json({ ok: false, error: "La clave del laboratorio llegó pero no coincide con LABORATORIO_KEY" });
  res.setHeader("Cache-Control", "no-store");
  next();
}

const entero = (v: unknown, defecto: number, max: number) => {
  const n = Number(v);
  return Number.isInteger(n) && n >= 1 ? Math.min(n, max) : defecto;
};

export function registrarLaboratorio(router: express.Router): void {
  const contestar = (hacer: (req: express.Request) => Promise<object>) => async (req: express.Request, res: express.Response) => {
    try {
      res.json({ ok: true, ...(await hacer(req)) });
    } catch (error) {
      console.error("⚠️  Laboratorio:", error instanceof Error ? error.message : error);
      res.status(500).json({ ok: false, error: "No se pudo leer el laboratorio" });
    }
  };
  router.get("/laboratorio/resumen", exigirClave, contestar(() => resumenDelLaboratorio()));
  router.get("/laboratorio/chats", exigirClave, contestar(async (req) => ({
    chats: await chatsDelLaboratorio({
      dias: entero(req.query.dias, 7, 31), limite: entero(req.query.limite, 40, TOPE_DE_CHATS),
      cotizo: req.query.cotizo === "si" ? true : req.query.cotizo === "no" ? false : undefined,
    }),
  })));
  router.post("/laboratorio/frenar", exigirClave, contestar(() => frenarPrueba()));
}
