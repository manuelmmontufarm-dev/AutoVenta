/**
 * Lectura de las advertencias de Meta sobre la CUENTA de WhatsApp
 * (`account_update`), 22-dic-2026.
 *
 * El número de Depot quedó bloqueado el 12-dic y nos enteramos porque dejaron
 * de llegar mensajes. Meta avisa por el webhook cuando ve una infracción, pone
 * una restricción o deshabilita la cuenta, pero no estábamos suscritos ni
 * `whatsapp-api-js` despacha ese campo. Esto es puro (sin base ni red); el que
 * avisa y pausa es `services/avisosDeCuentaMeta.ts`.
 */
export interface AvisoDeCuenta {
  /** La cuenta (WABA) de la que habla Meta. */
  waba: string;
  evento: string;
  titulo: string;
  detalle: string;
  /**
   * `pausar`: deja de mandar seguimientos hasta `hasta`. `reanudar`: Meta la
   * devolvió. `avisar`: solo hay que saberlo.
   */
  accion: "pausar" | "reanudar" | "avisar";
  hasta: Date | null;
}

const DIA = 24 * 60 * 60 * 1000;
/** Una infracción sin fecha: tiempo para revisar qué se está mandando. */
export const PAUSA_POR_INFRACCION_MS = 3 * DIA;
/** Una restricción sin vencimiento escrito. */
export const PAUSA_POR_RESTRICCION_MS = 7 * DIA;
/** Deshabilitada: hasta que Meta mande REINSTATE, con este tope por si no llega. */
export const PAUSA_POR_BLOQUEO_MS = 30 * DIA;

interface Valor {
  event?: string;
  violation_info?: { violation_type?: string };
  restriction_info?: { restriction_type?: string; expiration?: number | string; remediation?: string }[];
  ban_info?: { waba_ban_state?: string | string[]; waba_ban_date?: string };
  disconnection_info?: { reason?: string };
}
interface Cuerpo { entry?: { id?: string | number; changes?: { field?: string; value?: Valor }[] }[] }

function leer(rawBody: string): Cuerpo | null {
  try {
    const data = JSON.parse(rawBody) as Cuerpo | null;
    return data && typeof data === "object" ? data : null;
  } catch {
    return null;
  }
}

/** ¿El cuerpo crudo trae alguna advertencia de cuenta? La firma se valida después. */
export function esAvisoDeCuenta(rawBody: string): boolean {
  if (!rawBody.includes("account_update")) return false;
  return (leer(rawBody)?.entry ?? []).some((e) => (e.changes ?? []).some((c) => c.field === "account_update"));
}

/** Meta manda los vencimientos en segundos; por si acaso, también milisegundos. */
function fechaDeMeta(valor: number | string | undefined): Date | null {
  const n = Number(valor);
  if (!Number.isFinite(n) || n <= 0) return null;
  return new Date(n > 1e12 ? n : n * 1000);
}

function interpretar(valor: Valor, ahora: Date): Omit<AvisoDeCuenta, "waba"> {
  const evento = String(valor.event ?? "SIN_EVENTO");
  const en = (ms: number) => new Date(ahora.getTime() + ms);

  if (evento === "ACCOUNT_VIOLATION") {
    return {
      evento, accion: "pausar", hasta: en(PAUSA_POR_INFRACCION_MS),
      titulo: "Meta marcó una infracción en la cuenta de WhatsApp",
      detalle: `Tipo: ${valor.violation_info?.violation_type ?? "no lo dice"}. Revisa Calidad de la cuenta en Meta antes de que pase a una restricción.`,
    };
  }
  if (evento === "ACCOUNT_RESTRICTION") {
    const lista = valor.restriction_info ?? [];
    const vencimientos = lista.map((r) => fechaDeMeta(r.expiration)).filter((f): f is Date => Boolean(f));
    const ultimo = vencimientos.length ? new Date(Math.max(...vencimientos.map((f) => f.getTime()))) : null;
    const tipos = lista.map((r) => r.restriction_type).filter(Boolean).join(", ");
    const remedio = lista.map((r) => r.remediation).find(Boolean);
    return {
      evento, accion: "pausar", hasta: ultimo && ultimo > ahora ? ultimo : en(PAUSA_POR_RESTRICCION_MS),
      titulo: "Meta restringió la cuenta de WhatsApp",
      detalle: `Restricción: ${tipos || "no lo dice"}.${remedio ? ` Meta pide: ${remedio}` : ""}`,
    };
  }
  if (evento === "DISABLED_UPDATE") {
    const estado = [valor.ban_info?.waba_ban_state ?? []].flat().join(", ");
    if (estado.includes("REINSTATE")) {
      return {
        evento, accion: "reanudar", hasta: null,
        titulo: "Meta devolvió la cuenta de WhatsApp",
        detalle: "La cuenta volvió a estar activa y los seguimientos siguen solos.",
      };
    }
    const programado = estado.includes("SCHEDULE_FOR_DISABLE");
    return {
      evento, accion: "pausar", hasta: en(PAUSA_POR_BLOQUEO_MS),
      titulo: programado ? "Meta va a deshabilitar la cuenta de WhatsApp" : "Meta deshabilitó la cuenta de WhatsApp",
      detalle: `Estado: ${estado || "no lo dice"}${valor.ban_info?.waba_ban_date ? `, fecha ${valor.ban_info.waba_ban_date}` : ""}. Pide la revisión en Meta ahora.`,
    };
  }
  if (evento === "ACCOUNT_DELETED" || evento === "PARTNER_REMOVED" || evento === "ACCOUNT_OFFBOARDED") {
    const razon = valor.disconnection_info?.reason;
    return {
      evento, accion: "avisar", hasta: null,
      titulo: "La cuenta de WhatsApp se desconectó del bot",
      detalle: `Meta mandó ${evento}${razon ? ` (${razon})` : ""}. El bot puede dejar de recibir y contestar: hay que volver a conectar el número.`,
    };
  }
  return { evento, accion: "avisar", hasta: null, titulo: "Aviso de Meta sobre la cuenta", detalle: `Meta mandó ${evento}.` };
}

/** Eventos de trámite que no piden nada: se anotan en el log y no suenan. */
const RUTINARIOS = new Set([
  "PARTNER_ADDED", "PARTNER_APP_INSTALLED", "PARTNER_APP_UNINSTALLED", "ACCOUNT_RECONNECTED",
  "BUSINESS_PRIMARY_LOCATION_COUNTRY_UPDATE", "AUTH_INTL_PRICE_ELIGIBILITY_UPDATE",
  "VOLUME_BASED_PRICING_TIER_UPDATE", "MM_LITE_TERMS_SIGNED",
]);
export const esRutinario = (evento: string): boolean => RUTINARIOS.has(evento);

export function extraerAvisosDeCuenta(rawBody: string, ahora: Date): AvisoDeCuenta[] {
  return (leer(rawBody)?.entry ?? []).flatMap((e) =>
    (e.changes ?? [])
      .filter((c) => c.field === "account_update")
      .map((c) => ({ waba: String(e.id ?? ""), ...interpretar(c.value ?? {}, ahora) })));
}
