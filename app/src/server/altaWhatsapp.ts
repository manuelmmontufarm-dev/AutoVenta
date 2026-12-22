/**
 * `/conectar-whatsapp` — la página que abre el cliente para enlazar su número.
 *
 * Pública, sin login: la clave va después del `#`, así que no viaja a los logs
 * del servidor ni a Meta como referrer. La lógica vive en
 * `services/altaWhatsapp.ts`; acá solo el HTTP.
 */
import express from "express";
import path from "node:path";
import { negocio } from "../negocio/index.js";
import { EntradaSchema, ErrorDeAlta, abrirEnlace, conectarConCodigo } from "../services/altaWhatsapp.js";

/**
 * El dominio de ESTE servicio. En Railway sale del entorno y no del `Host` de la
 * petición: con un Host falso, los chats de los clientes se irían a otro lado.
 */
export function dominioPropio(req: express.Request): string {
  const propio = process.env.RAILWAY_PUBLIC_DOMAIN?.trim();
  if (propio) return `https://${propio}`;
  if (process.env.RAILWAY_ENVIRONMENT_ID || process.env.NODE_ENV === "production") {
    throw new ErrorDeAlta("Este servicio no tiene dominio público.", 503);
  }
  return `${req.protocol}://${req.get("host")}`;
}

function responderError(res: express.Response, error: unknown): void {
  if (error instanceof ErrorDeAlta) {
    res.status(error.http).json({ ok: false, error: error.message });
    return;
  }
  console.error("❌ /conectar-whatsapp:", error);
  res.status(500).json({ ok: false, error: "Algo falló de nuestro lado. Intenta otra vez en un minuto." });
}

export function createAltaWhatsappRouter(siteDir: string): express.Router {
  const router = express.Router();
  router.use(express.json({ limit: "20kb" }));
  router.use((_req, res, next) => {
    res.set({ "Cache-Control": "no-store", "Referrer-Policy": "no-referrer", "X-Frame-Options": "DENY" });
    next();
  });

  router.get("/", (_req, res) => {
    res.sendFile(path.join(siteDir, "conectar-whatsapp.html"), { cacheControl: false });
  });

  router.post("/abrir", async (req, res) => {
    try {
      const clave = String((req.body as { clave?: unknown } | null)?.clave ?? "");
      res.json({ ok: true, negocio: negocio.nombre, ...(await abrirEnlace(clave)) });
    } catch (error) {
      responderError(res, error);
    }
  });

  router.post("/conectar", async (req, res) => {
    try {
      const entrada = EntradaSchema.safeParse(req.body);
      if (!entrada.success) throw new ErrorDeAlta("Meta no devolvió todos los datos. Vuelve a intentarlo.");
      const hecho = await conectarConCodigo(entrada.data, `${dominioPropio(req)}/webhook`);
      res.json({ ok: true, ...hecho });
    } catch (error) {
      responderError(res, error);
    }
  });

  return router;
}
