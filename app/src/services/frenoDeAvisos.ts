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
 *   · el número no tiene WhatsApp (131026) → nada hasta el día siguiente;
 *   · la CUENTA no tiene método de pago (131042) → ninguna plantilla a ningún
 *     asesor durante `ENFRIAR_PAGO_MS` (22-dic-2026: en Mundillantas rebotaban
 *     unas 60 plantillas al día por esto, y no depende de a quién se le mande).
 *
 * Lo que no sale por WhatsApp queda anotado en el aviso («Omitido: …») y en
 * Alertas del bot; la app del teléfono no depende de nada de esto.
 */

/** Tras un 131049, cuánto se espera antes de volver a mandarle una plantilla. */
export const ENFRIAR_PLANTILLA_MS = 12 * 60 * 60 * 1000;
/** Tras un 131026, cuánto se espera antes de volver a probar ese número. */
export const ENFRIAR_NUMERO_MS = 24 * 60 * 60 * 1000;

/**
 * Tras un 131042 (la cuenta no puede pagar), cuánto se espera antes de volver a
 * probar UNA plantilla. Cuando se pone la tarjeta, la siguiente prueba pasa sola.
 */
export const ENFRIAR_PAGO_MS = 12 * 60 * 60 * 1000;
/** El último 131042 de la cuenta: `settings.freno_pago_meta = { ultimo }`. */
const CLAVE_PAGO = "freno_pago_meta";
const MOTIVO_SIN_PAGO = "la cuenta de WhatsApp no tiene método de pago en Meta (131042); las plantillas se vuelven a probar en unas horas";

/** Con lo que empieza el `error` de un aviso que no se llegó a mandar a Meta. */
export const MARCA_OMITIDO = "Omitido";

/**
 * «NO MANDAR AVISOS POR WHATSAPP A NADIE» (checklist v3, R-14, 24-dic-2026).
 *
 * Quien tiene la app activada ya recibe todo por la app. Este interruptor es el
 * paso que falta, y lo da el dueño cuando quiere: con él prendido, a quien NO
 * tiene la app tampoco le sale nada por WhatsApp (ni texto ni plantilla). Nace
 * apagado: mientras nadie lo toque, quien no tiene la app sigue recibiendo por
 * WhatsApp y nadie se queda sin aviso.
 *
 * Vive acá porque esta es la compuerta de TODO lo que sale por WhatsApp a un
 * asesor: `viaParaAsesor`/`textoLlegaA` (textos) y `plantillasSinPago`
 * (plantillas). `settings.avisos_sin_whatsapp = { activo }`.
 */
const CLAVE_SIN_WHATSAPP = "avisos_sin_whatsapp";
export const MOTIVO_SIN_WHATSAPP = "los avisos por WhatsApp están apagados en Ajustes → Avisos y esta persona no los recibió por la app";
const SIN_WHATSAPP_TTL_MS = 15_000;
let cacheSinWhatsapp: { value: boolean; at: number } | null = null;

/** ¿El dueño apagó los avisos por WhatsApp? Un fallo de lectura es «no»: sigue saliendo. */
export async function whatsappApagado(): Promise<boolean> {
  if (cacheSinWhatsapp && Date.now() - cacheSinWhatsapp.at < SIN_WHATSAPP_TTL_MS) return cacheSinWhatsapp.value;
  let value = false;
  try {
    const [fila] = await sql<{ value: { activo?: unknown } | null }[]>`select value from settings where key = ${CLAVE_SIN_WHATSAPP}`;
    value = fila?.value?.activo === true;
  } catch {
    return false;
  }
  cacheSinWhatsapp = { value, at: Date.now() };
  return value;
}

export async function guardarWhatsappApagado(activo: boolean, quien: string | null = null): Promise<boolean> {
  const valor = { activo: activo === true, cambiadoPor: quien, cambiadoEn: new Date().toISOString() };
  await sql`
    insert into settings (key, value) values (${CLAVE_SIN_WHATSAPP}, ${sql.json(valor)})
    on conflict (key) do update set value = excluded.value, updated_at = now()
  `;
  cacheSinWhatsapp = { value: valor.activo, at: Date.now() };
  return valor.activo;
}

/** Solo para pruebas: fuerza a releer el interruptor de la base. */
export function olvidarWhatsappApagado(): void {
  cacheSinWhatsapp = null;
}

export interface EstadoDeEnvio {
  /** `undefined`: el número no figura en `advisors`, no sabemos nada de su ventana. */
  ventanaHasta: Date | null | undefined;
  /** Último 131049 de Meta para este número. */
  ultimoFrenoDePlantilla: Date | null;
  /** Último 131026 de Meta para este número. */
  ultimoNumeroInvalido: Date | null;
  /** Último 131042 de la CUENTA (no de este número). Sin el dato: nunca. */
  ultimoFrenoDePago?: Date | null;
  /** El dueño prendió «No mandar avisos por WhatsApp a nadie» (R-14). */
  whatsappApagado?: boolean;
}

export type ViaDeAviso =
  | { via: "texto" }
  | { via: "plantilla" }
  | { via: "omitir"; motivo: string };

const hace = (cuando: Date | null, ahora: Date) => (cuando ? ahora.getTime() - cuando.getTime() : Infinity);

/** Decisión pura, para probar los bordes con un reloj fijo. */
export function decidirViaDeAviso(estado: EstadoDeEnvio, ahora: Date): ViaDeAviso {
  if (estado.whatsappApagado) return { via: "omitir", motivo: MOTIVO_SIN_WHATSAPP };
  if (hace(estado.ultimoNumeroInvalido, ahora) < ENFRIAR_NUMERO_MS) {
    return { via: "omitir", motivo: "Meta dice que ese número no recibe WhatsApp (131026); se vuelve a probar mañana" };
  }
  // Sin fila en `advisors` no hay ventana que mirar: se manda como siempre.
  if (estado.ventanaHasta === undefined) return { via: "texto" };
  if (estado.ventanaHasta && estado.ventanaHasta.getTime() > ahora.getTime()) return { via: "texto" };
  if (hace(estado.ultimoFrenoDePago ?? null, ahora) < ENFRIAR_PAGO_MS) {
    return { via: "omitir", motivo: `ventana de 24 h cerrada y ${MOTIVO_SIN_PAGO}` };
  }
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
  // El interruptor va primero y por fuera del `try`: vale aunque del número no
  // se sepa nada.
  const apagado = await whatsappApagado();
  const estado = await estadoDelNumero(telefono);
  return apagado ? { ...estado, whatsappApagado: true } : estado;
}

async function estadoDelNumero(telefono: string): Promise<EstadoDeEnvio> {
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
      ultimoFrenoDePago: await ultimoFrenoDePago(),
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

/** El último 131042 de la cuenta, o null. Un fallo de lectura es «no hay freno». */
async function ultimoFrenoDePago(): Promise<Date | null> {
  try {
    const [fila] = await sql<{ value: { ultimo?: string } | null }[]>`select value from settings where key = ${CLAVE_PAGO}`;
    const cuando = fila?.value?.ultimo ? new Date(fila.value.ultimo) : null;
    return cuando && !Number.isNaN(cuando.getTime()) ? cuando : null;
  } catch {
    return null;
  }
}

/** Meta rechazó algo con 131042: desde ahora no salen plantillas a asesores. Nunca lanza. */
export async function anotarFaltaDePago(cuando = new Date()): Promise<void> {
  try {
    await sql`
      insert into settings (key, value) values (${CLAVE_PAGO}, ${sql.json({ ultimo: cuando.toISOString() })})
      on conflict (key) do update set value = excluded.value, updated_at = now()
    `;
  } catch (error) {
    console.warn("⚠️ No se pudo anotar la falta de pago de Meta:", error instanceof Error ? error.message : error);
  }
}

/**
 * La puerta de TODAS las plantillas a asesores (`sendAdvisorTemplate`): el
 * motivo por el que no vale la pena mandarla ahora, o null si puede salir.
 */
export async function plantillasSinPago(ahora = new Date()): Promise<string | null> {
  if (await whatsappApagado()) return `${MARCA_OMITIDO}: ${MOTIVO_SIN_WHATSAPP}`;
  return hace(await ultimoFrenoDePago(), ahora) < ENFRIAR_PAGO_MS ? `${MARCA_OMITIDO}: ${MOTIVO_SIN_PAGO}` : null;
}

/** ¿Meta le frenó una plantilla a este número hace poco? */
export async function plantillaFrenada(telefono: string, ahora = new Date()): Promise<boolean> {
  const estado = await estadoDeEnvioA(telefono);
  return estado.whatsappApagado === true
    || hace(estado.ultimoFrenoDePlantilla, ahora) < ENFRIAR_PLANTILLA_MS
    || hace(estado.ultimoFrenoDePago ?? null, ahora) < ENFRIAR_PAGO_MS;
}
