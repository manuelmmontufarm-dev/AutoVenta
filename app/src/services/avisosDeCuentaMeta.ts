/**
 * QUÉ SE HACE CUANDO META ADVIERTE ALGO DE LA CUENTA (22-dic-2026).
 *
 * Le avisa a soporte al instante (app y WhatsApp) y, si es una infracción, una
 * restricción o un bloqueo, pausa los seguimientos automáticos: contestarle a
 * quien escribe sigue igual, lo que para es escribirle a quien no contestó. La
 * pausa vive en `settings.pausa_por_meta` y se vence sola; también la quita un
 * REINSTATE de Meta o soporte (`DELETE /hub/soporte/pausa-meta`).
 *
 * Competimotor y Mundillantas comparten la app de Meta, así que una advertencia
 * de una puede llegar al webhook de la otra. Si la cuenta no es la de este
 * servicio, el lote se reenvía tal cual, con su firma, al de la marca hermana.
 */
import { sql } from "../db/client.js";
import { firmaValida } from "../domain/echoPayload.js";
import { esAvisoDeCuenta, esRutinario, extraerAvisosDeCuenta, type AvisoDeCuenta } from "../domain/avisoDeCuenta.js";
import { negocio } from "../negocio/index.js";
import { getChannelConfig } from "./channel.js";
import { configDelPuente } from "./puenteConfig.js";

const CLAVE = "pausa_por_meta";
/** Marca el lote que ya pasó por la otra marca: no se vuelve a reenviar (sería un ping-pong). */
export const CABECERA_REENVIADO = "x-autoventa-reenviado";

export interface PausaPorMeta { evento: string; motivo: string; desde: string; hasta: string }

/** La pausa vigente, o null. Si la base no contesta, no hay pausa. */
export async function pausaPorMeta(ahora = new Date()): Promise<PausaPorMeta | null> {
  try {
    const [fila] = await sql<{ value: PausaPorMeta | null }[]>`select value from settings where key = ${CLAVE}`;
    const pausa = fila?.value;
    return pausa?.hasta && new Date(pausa.hasta) > ahora ? pausa : null;
  } catch (error) {
    console.error("⚠️ No se pudo leer la pausa por aviso de Meta:", error instanceof Error ? error.message : error);
    return null;
  }
}

export async function quitarPausaPorMeta(): Promise<boolean> {
  const filas = await sql`delete from settings where key = ${CLAVE} returning key`;
  return filas.length > 0;
}

/** Pausa, o alarga la que ya había: un aviso leve no acorta un bloqueo. */
async function pausar(aviso: AvisoDeCuenta, ahora: Date): Promise<Date> {
  const actual = await pausaPorMeta(ahora);
  const pedida = aviso.hasta ?? ahora;
  if (actual && new Date(actual.hasta) >= pedida) return new Date(actual.hasta);
  const pausa: PausaPorMeta = {
    evento: aviso.evento, motivo: `${aviso.titulo}. ${aviso.detalle}`, desde: ahora.toISOString(), hasta: pedida.toISOString(),
  };
  await sql`
    insert into settings (key, value) values (${CLAVE}, ${sql.json(pausa as never)})
    on conflict (key) do update set value = excluded.value, updated_at = now()
  `;
  return pedida;
}

const enFecha = (f: Date) => f.toLocaleString("es-EC", {
  timeZone: "America/Guayaquil", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit",
});

async function atender(aviso: AvisoDeCuenta, propia: boolean, ahora: Date): Promise<void> {
  console.warn(`🚨 Meta (${aviso.waba}): ${aviso.evento} — ${aviso.titulo}. ${aviso.detalle}`);
  if (esRutinario(aviso.evento)) return;
  let efecto = "";
  if (propia && aviso.accion === "pausar") {
    efecto = ` Pausé los seguimientos hasta el ${enFecha(await pausar(aviso, ahora))}; el bot sigue contestando a quien escribe.`;
  } else if (propia && aviso.accion === "reanudar") {
    await quitarPausaPorMeta();
  }
  // Se importa acá: avisosASoporte arrastra wa/client, que arrastra medio bot.
  const { avisarASoporte } = await import("./avisosASoporte.js");
  await avisarASoporte({
    clase: "cuenta_meta",
    texto: {
      titulo: `🚨 ${propia ? negocio.nombre : `Cuenta ${aviso.waba}`}: ${aviso.titulo}`,
      cuerpo: `${aviso.detalle}${efecto}`,
    },
  });
}

/** Para pruebas: en vez de salir a internet, el reenvío se entrega a esta función. */
let reenviar: ((url: string, cuerpo: string, firma: string) => Promise<boolean>) | null = null;
export function _usarReenvio(fn: typeof reenviar): void {
  reenviar = fn;
}

async function reenviarPorRed(url: string, cuerpo: string, firma: string): Promise<boolean> {
  const r = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-hub-signature-256": firma, [CABECERA_REENVIADO]: "1" },
    body: cuerpo,
    signal: AbortSignal.timeout(8_000),
  });
  return r.ok;
}

/** Devuelve `handled:false` si el lote no es de `account_update`: sigue a `handle_post`. */
export async function handleCuentaWebhook(
  rawBody: string,
  firma: string | undefined,
  opciones: { reenviado?: boolean; ahora?: Date } = {},
): Promise<{ handled: boolean; status: number }> {
  if (!esAvisoDeCuenta(rawBody)) return { handled: false, status: 200 };
  const canal = await getChannelConfig();
  if (!canal.appSecret || !firmaValida(rawBody, firma, canal.appSecret)) {
    console.error("🚨 Aviso de cuenta de Meta sin firma válida: descartado.");
    return { handled: true, status: 401 };
  }
  const ahora = opciones.ahora ?? new Date();
  // La del canal: la del alta por enlace y, sin ella, WHATSAPP_WABA_ID.
  const propiaWaba = canal.wabaId;
  const avisos = extraerAvisosDeCuenta(rawBody, ahora);
  const esPropia = (a: AvisoDeCuenta) => !propiaWaba || a.waba === propiaWaba;

  // Primero lo ajeno: si todo el lote era de la otra marca y allá lo tomaron,
  // acá no queda nada que hacer.
  const ajenos = avisos.filter((a) => !esPropia(a));
  let entregadoALaHermana = false;
  const puente = configDelPuente();
  if (ajenos.length && puente && !opciones.reenviado) {
    entregadoALaHermana = await (reenviar ?? reenviarPorRed)(`${puente.url}/webhook`, rawBody, firma ?? "")
      .catch((error) => {
        console.error("⚠️ No se pudo pasar el aviso de Meta a la otra marca:", error instanceof Error ? error.message : error);
        return false;
      });
  }
  for (const aviso of avisos) {
    const propia = esPropia(aviso);
    // Si la otra marca no lo tomó, se avisa desde acá (sin pausar nada).
    if (!propia && entregadoALaHermana) continue;
    await atender(aviso, propia, ahora);
  }
  return { handled: true, status: 200 };
}
