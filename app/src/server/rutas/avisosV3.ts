import type express from "express";
import {
  asesoresActivos, avisarClienteRespondio, reavisarPedidosSinAtender, retirarAvisoDeAsesor,
} from "../../services/advisorNotifications.js";
import { esUsuarioDeSoporte } from "../../services/avisosASoporte.js";
import { asesoresConApp } from "../../services/avisosEnLaApp.js";
import { tel9 } from "../../services/fuentes/contifico.js";
import { guardarWhatsappApagado, whatsappApagado } from "../../services/frenoDeAvisos.js";
import { subscribeLiveEvents } from "../../services/liveEvents.js";
import {
  enviarResumenDeLaManana, getResumenManana, leerResumenDeLaManana, saveResumenManana, ultimoResultadoResumenManana,
} from "../../services/resumenDeLaManana.js";
import { asesorDelUsuario } from "../../services/ventanaDelAsesor.js";

/**
 * AVISOS POR LA APP — checklist v3 de Depot (R-14…R-19, 24-dic-2026).
 *
 * Las rutas nuevas del panel y el enganche de lo que no tiene dónde más vivir
 * sin tocar `index.ts`: el retiro del «necesita asesor» cuando alguien entra al
 * chat, el re-aviso a los 10 minutos, «tu cliente respondió» y el resumen de
 * las 8:30.
 */

const mensaje = (error: unknown, respaldo: string): string => (error instanceof Error && error.message ? error.message : respaldo);

/** Abrir el chat o tomarlo: eso es «entrar» (R-15). */
const ENTRAR_AL_CHAT = /^\/hub\/tickets\/(\d+)\/(read|assignee)\/?$/;

/**
 * Mira pasar las peticiones del panel y, cuando un usuario con nombre entra a
 * un chat, retira el «necesita asesor» del resto. No toca la respuesta ni
 * espera: el chat se abre igual aunque esto falle. Soporte de AutoVenta no
 * cuenta: entra a mirar, no a atender al cliente.
 */
export function alEntrarAlChat(req: express.Request, _res: express.Response, next: express.NextFunction): void {
  const m = (req.method === "POST" || req.method === "PATCH") ? ENTRAR_AL_CHAT.exec(req.path) : null;
  const usuario = req.usuario;
  if (m && usuario && !esUsuarioDeSoporte(usuario.id)) {
    const conversationId = Number(m[1]);
    void (async () => {
      const asesor = await asesorDelUsuario({ id: usuario.id, nombre: usuario.nombre }).catch(() => null);
      await retirarAvisoDeAsesor({ conversationId, quien: usuario.nombre, telefonoDeQuien: asesor?.telefono ?? null });
    })();
  }
  next();
}

/** Para las pruebas y el apagado: detiene los vigilantes. */
let detener: (() => void) | null = null;

/**
 * Los tres vigilantes. Corren en el mismo proceso que el panel; lo que impide
 * avisos dobles con dos instancias o tras un reinicio no es este ritmo sino la
 * base (clave única por aviso, candado por día).
 */
export function iniciarVigilantesDeAvisos(opciones: { cadaMs?: number } = {}): () => void {
  detener?.();
  // «Tu cliente respondió»: con cada mensaje que entra o sale de un chat.
  const soltar = subscribeLiveEvents((evento) => {
    if (evento.type === "message" && evento.conversationId) void avisarClienteRespondio(evento.conversationId);
  });
  let ocupado = false;
  const barrer = async (): Promise<void> => {
    if (ocupado) return;
    ocupado = true;
    try {
      const otraVez = await reavisarPedidosSinAtender();
      if (otraVez > 0) console.log(`🔔 ${otraVez} «necesita asesor» sin atender en 10 min: sonó otra vez`);
      const r = await enviarResumenDeLaManana();
      if (r) console.log(`☀️ Resumen de la mañana: ${r.sucursales.map((s) => `${s.local ?? "todo"} → ${s.telefonosAvisados} teléfono(s)`).join(", ")}`);
    } catch (error) {
      console.warn("⚠️ Vigilantes de avisos:", mensaje(error, "fallaron"));
    } finally {
      ocupado = false;
    }
  };
  const reloj = setInterval(() => void barrer(), opciones.cadaMs ?? 60_000);
  reloj.unref();
  detener = () => { clearInterval(reloj); soltar(); detener = null; };
  return detener;
}

export function registrarAvisosV3(router: express.Router): void {
  router.use(alEntrarAlChat);
  // En las pruebas nadie quiere un reloj corriendo contra la base.
  if (!process.env.VITEST) iniciarVigilantesDeAvisos();

  const soloAdmin = (req: express.Request, res: express.Response, next: express.NextFunction): void => {
    if (!req.usuario || req.usuario.rol === "admin") { next(); return; }
    res.status(403).json({ ok: false, error: "Solo un administrador puede cambiar esto" });
  };

  // Ajustes → Avisos: quién tiene la app, y el interruptor «No mandar avisos
  // por WhatsApp a nadie» (R-14). Nace apagado.
  router.get("/hub/avisos-v3/estado", async (_req, res) => {
    try {
      const [asesores, conApp, sinWhatsapp, resumen, ultimoResumen] = await Promise.all([
        asesoresActivos(), asesoresConApp(), whatsappApagado(), getResumenManana(), ultimoResultadoResumenManana(),
      ]);
      const lista = asesores.map((a) => ({ nombre: a.nombre, conApp: conApp.has(tel9(a.telefono) ?? "") }));
      res.json({
        ok: true,
        sinWhatsapp,
        asesores: lista,
        sinApp: lista.filter((a) => !a.conApp).map((a) => a.nombre),
        resumen,
        ultimoResumen,
      });
    } catch (error) {
      res.status(500).json({ ok: false, error: mensaje(error, "No se pudo leer el estado de los avisos") });
    }
  });

  router.put("/hub/avisos-v3/sin-whatsapp", soloAdmin, async (req, res) => {
    if (typeof req.body?.activo !== "boolean") {
      res.status(400).json({ ok: false, error: "Falta decir si se prende o se apaga" });
      return;
    }
    try {
      res.json({ ok: true, sinWhatsapp: await guardarWhatsappApagado(req.body.activo, req.usuario?.nombre ?? null) });
    } catch (error) {
      res.status(500).json({ ok: false, error: mensaje(error, "No se pudo guardar") });
    }
  });

  // El resumen de las 8:30 (R-18): lo de hoy, por sucursal, para la pantalla de
  // Avisos. Se calcula al pedirlo: quien no tiene la app lo ve igual.
  router.get("/hub/avisos-v3/resumen", async (_req, res) => {
    try {
      res.json({ ok: true, sucursales: await leerResumenDeLaManana(), config: await getResumenManana() });
    } catch (error) {
      res.status(500).json({ ok: false, error: mensaje(error, "No se pudo armar el resumen") });
    }
  });

  router.put("/hub/avisos-v3/resumen", soloAdmin, async (req, res) => {
    try {
      res.json({ ok: true, config: await saveResumenManana(req.body) });
    } catch (error) {
      res.status(400).json({ ok: false, error: mensaje(error, "Hora inválida") });
    }
  });

  // «Enviar ahora»: para probar que llega, sin esperar a mañana.
  router.post("/hub/avisos-v3/resumen/enviar", soloAdmin, async (_req, res) => {
    try {
      res.json({ ok: true, resultado: await enviarResumenDeLaManana({ forzar: true }) });
    } catch (error) {
      res.status(500).json({ ok: false, error: mensaje(error, "No se pudo enviar el resumen") });
    }
  });
}
