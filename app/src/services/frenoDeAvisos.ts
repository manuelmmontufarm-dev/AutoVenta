import { sql } from "../db/client.js";

/**
 * Freno de los avisos por WhatsApp a asesores (14-dic-2026).
 *
 * De dónde sale: el 10/12-dic Meta bloqueó la cuenta de WhatsApp de Depot. Al
 * medir qué le mandábamos a Meta apareció que en Competimotor salían unos 190
 * envíos RECHAZADOS al día, casi todos avisos a asesores: el aviso iba como
 * texto aunque ya sabíamos que la ventana de 24 h del asesor estaba cerrada
 * (131047), se reenviaba como plantilla, y Meta frenaba la plantilla (131049,
 * «para mantener sano el ecosistema») porque ya le había mandado demasiadas a
 * esa persona. Cada aviso eran dos rechazos, todo el día, a los mismos números.
 *
 * La ventana ya la guardamos (`advisors.ventana_hasta`) y en producción no
 * falló ni una vez: en 7 días ningún texto llegó con la ventana cerrada. Así
 * que el rechazo se puede saber ANTES de mandarlo:
 *
 *   · ventana abierta            → texto, como siempre;
 *   · ventana cerrada            → directo la plantilla (un envío, no dos);
 *   · Meta frenó la plantilla    → nada por WhatsApp durante `ENFRIAR_PLANTILLA_MS`;
 *   · el número no tiene WhatsApp (131026) → nada hasta el día siguiente.
 *
 * Lo que no sale por WhatsApp queda anotado en el aviso («Omitido: …») y en
 * Alertas del bot; la app del teléfono no depende de nada de esto.
 */

/** Tras un 131049, cuánto se espera antes de volver a mandarle una plantilla. */
export const ENFRIAR_PLANTILLA_MS = 12 * 60 * 60 * 1000;
/** Tras un 131026, cuánto se espera antes de volver a probar ese número. */
export const ENFRIAR_NUMERO_MS = 24 * 60 * 60 * 1000;

/** Con lo que empieza el `error` de un aviso que no se llegó a mandar a Meta. */
export const MARCA_OMITIDO = "Omitido";

export interface EstadoDeEnvio {
  /** `undefined`: el número no figura en `advisors`, no sabemos nada de su ventana. */
  ventanaHasta: Date | null | undefined;
  /** Último 131049 de Meta para este número. */
  ultimoFrenoDePlantilla: Date | null;
  /** Último 131026 de Meta para este número. */
  ultimoNumeroInvalido: Date | null;
}

export type ViaDeAviso =
  | { via: "texto" }
  | { via: "plantilla" }
  | { via: "omitir"; motivo: string };

const hace = (cuando: Date | null, ahora: Date) => (cuando ? ahora.getTime() - cuando.getTime() : Infinity);

/** Decisión pura, para probar los bordes con un reloj fijo. */
export function decidirViaDeAviso(estado: EstadoDeEnvio, ahora: Date): ViaDeAviso {
  if (hace(estado.ultimoNumeroInvalido, ahora) < ENFRIAR_NUMERO_MS) {
    return { via: "omitir", motivo: "Meta dice que ese número no recibe WhatsApp (131026); se vuelve a probar mañana" };
  }
  // Sin fila en `advisors` no hay ventana que mirar: se manda como siempre.
  if (estado.ventanaHasta === undefined) return { via: "texto" };
  if (estado.ventanaHasta && estado.ventanaHasta.getTime() > ahora.getTime()) return { via: "texto" };
  if (hace(estado.ultimoFrenoDePlantilla, ahora) < ENFRIAR_PLANTILLA_MS) {
    return {
      via: "omitir",
      motivo: "ventana de 24 h cerrada y Meta frenó la plantilla (131049) hace menos de 12 h",
    };
  }
  return { via: "plantilla" };
}

const SIN_DATOS: EstadoDeEnvio = { ventanaHasta: undefined, ultimoFrenoDePlantilla: null, ultimoNumeroInvalido: null };

/**
 * Lo que sabemos de un número antes de mandarle algo. Ante cualquier error de
 * base devuelve «no sé nada», que es mandar como siempre: un fallo de lectura
 * no puede dejar a un asesor sin avisos.
 */
export async function estadoDeEnvioA(telefono: string): Promise<EstadoDeEnvio> {
  const numero = telefono.replace(/\D/g, "");
  if (numero.length < 9) return SIN_DATOS;
  try {
    const [asesor] = await sql<{ ventana_hasta: Date | null }[]>`
      select ventana_hasta from advisors
      where right(regexp_replace(telefono, '\D', '', 'g'), 9) = right(${numero}, 9)
      order by ventana_hasta desc nulls last limit 1
    `;
    const [rechazos] = await sql<{ freno: Date | null; invalido: Date | null }[]>`
      select
        max(updated_at) filter (where error like 'Meta 131049%') as freno,
        max(updated_at) filter (where error like 'Meta 131026%') as invalido
      from advisor_notifications
      where right(recipient_phone, 9) = right(${numero}, 9)
        and updated_at > now() - interval '2 days'
        and error like 'Meta 1310%'
    `;
    return {
      ventanaHasta: asesor ? asesor.ventana_hasta : undefined,
      ultimoFrenoDePlantilla: rechazos?.freno ?? null,
      ultimoNumeroInvalido: rechazos?.invalido ?? null,
    };
  } catch (error) {
    console.warn("⚠️ No se pudo leer el freno de avisos:", error instanceof Error ? error.message : error);
    return SIN_DATOS;
  }
}

export async function viaParaAsesor(telefono: string, ahora = new Date()): Promise<ViaDeAviso> {
  return decidirViaDeAviso(await estadoDeEnvioA(telefono), ahora);
}

/** ¿Vale la pena mandarle un TEXTO libre ahora? (reporte del día, avisos globales). */
export async function textoLlegaA(telefono: string, ahora = new Date()): Promise<boolean> {
  return (await viaParaAsesor(telefono, ahora)).via === "texto";
}

/** ¿Meta le frenó una plantilla a este número hace poco? */
export async function plantillaFrenada(telefono: string, ahora = new Date()): Promise<boolean> {
  const estado = await estadoDeEnvioA(telefono);
  return hace(estado.ultimoFrenoDePlantilla, ahora) < ENFRIAR_PLANTILLA_MS;
}
