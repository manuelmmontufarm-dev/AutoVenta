/**
 * El plan de Neumo contra la base, y el registro de quién pasó por cada prueba.
 * Nada de esto puede tumbar un turno: si la base falla, el bot sigue con el
 * último plan que leyó. Guía: docs/neumo/README.md.
 */
import { sql } from "../db/client.js";
import { palanca as defPalanca, type PalancaId, type Valor } from "../domain/neumo.js";
import { asignacion, ponerPlan, type PlanDeNeumo } from "../domain/neumoPlan.js";
import { politica } from "../negocio/politica.js";

export const LLAVE_NEUMO = "neumo";
export const LLAVE_VIGENTES = "neumo_vigentes";
export interface AjusteDeNeumo { activo: boolean; pausadoDesde?: string | null }

const VIGENCIA_MS = 30_000;
let leidoA = 0;
let leyendo: Promise<void> | null = null;

export async function ajusteDeNeumo(): Promise<AjusteDeNeumo> {
  const [f] = await sql<{ value: AjusteDeNeumo }[]>`select value from settings where key = ${LLAVE_NEUMO}`;
  return { activo: f?.value?.activo !== false, pausadoDesde: f?.value?.pausadoDesde ?? null };
}

export async function vigentesDeNeumo(): Promise<PlanDeNeumo["vigentes"]> {
  const [f] = await sql<{ value: PlanDeNeumo["vigentes"] }[]>`select value from settings where key = ${LLAVE_VIGENTES}`;
  return f?.value ?? {};
}

async function leer(): Promise<void> {
  const [ajuste, vigentes, pruebas] = await Promise.all([
    ajusteDeNeumo(), vigentesDeNeumo(),
    sql<{ id: string; palanca: PalancaId; nuevo: Valor; control: Valor }[]>`
      select id, palanca, valor_nuevo as nuevo, valor_control as control from neumo_pruebas where estado = 'corriendo'`,
  ]);
  ponerPlan({ probando: ajuste.activo, vigentes, pruebas });
}

/** Refresca el plan si tiene más de medio minuto. Se espera al empezar cada turno. */
export async function planAlDia(forzar = false): Promise<void> {
  if (politica.neumo !== true) return;
  if (!forzar && Date.now() - leidoA < VIGENCIA_MS) return;
  leyendo ??= leer()
    .catch((error) => console.warn("⚠️ Neumo: no se pudo leer el plan:", error instanceof Error ? error.message : error))
    .finally(() => { leidoA = Date.now(); leyendo = null; });
  await leyendo;
}

/**
 * El cliente llegó al punto que se está probando: se anota en los DOS grupos,
 * no solo en el que recibe lo nuevo, o la comparación no vale. Una vez por chat.
 * Quien ya dio su día no entra a una prueba que busca justamente eso.
 *
 * `cuando` futuro: la prueba de la espera cuenta al cliente en el primer momento
 * en que los dos grupos se separan, y solo si hasta ahí siguió callado.
 */
export async function anotarExposicion(
  palanca: PalancaId, conversationId: number, telefono: string | null | undefined,
  tramo?: { desde: Date; cuando: Date },
): Promise<void> {
  const { prueba, brazo } = asignacion(palanca, telefono);
  if (!prueba || !brazo) return;
  const ahora = new Date();
  try {
    await sql`
      insert into neumo_exposiciones (prueba_id, conversation_id, brazo, desde, created_at)
      select ${prueba.id}, c.id, ${brazo}, ${tramo?.desde ?? ahora}::timestamptz, ${tramo?.cuando ?? ahora}::timestamptz from conversations c
      where c.id = ${conversationId} and (${defPalanca(palanca).mide !== "visita"} or c.visit_date is null or c.visit_date < now() - interval '12 hours')
      on conflict (prueba_id, conversation_id) do update set desde = excluded.desde, created_at = excluded.created_at
        where neumo_exposiciones.created_at > now()`;
  } catch (error) {
    console.warn(`⚠️ Neumo: no se anotó la exposición de la conv ${conversationId}:`, error instanceof Error ? error.message : error);
  }
}
