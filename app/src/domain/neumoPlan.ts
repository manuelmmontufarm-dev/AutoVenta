/**
 * EL PLAN DE NEUMO EN MEMORIA: qué texto le toca a cada teléfono ahora mismo.
 *
 * Los textos del bot se arman en funciones sin base ni espera, así que el plan
 * vive acá y `services/neumoPlan.ts` lo refresca. Sin plan (otro negocio, base
 * caída, prueba suelta) todo devuelve `null`: el bot dice lo de siempre.
 */
import { AsyncLocalStorage } from "node:async_hooks";
import { brazoDe, esTestigo, type PalancaId, type Valor } from "./neumo.js";

export interface PruebaViva { id: string; palanca: PalancaId; nuevo: Valor; control: Valor }
export interface PlanDeNeumo {
  /** En pausa no prueba nada; lo que ya ganó se queda. */
  probando: boolean;
  vigentes: Partial<Record<PalancaId, Valor>>;
  pruebas: readonly PruebaViva[];
}
const LO_DE_SIEMPRE: PlanDeNeumo = { probando: false, vigentes: {}, pruebas: [] };
let plan = LO_DE_SIEMPRE;
export const ponerPlan = (nuevo: PlanDeNeumo | null): void => { plan = nuevo ?? LO_DE_SIEMPRE; };
export const planDeNeumo = (): PlanDeNeumo => plan;

export interface Asignacion { valor: Valor; prueba: PruebaViva | null; brazo: "nuevo" | "control" | null }

export function asignacion(palanca: PalancaId, telefono: string | null | undefined): Asignacion {
  if (esTestigo(telefono)) return { valor: null, prueba: null, brazo: null };
  const prueba = plan.probando ? plan.pruebas.find((p) => p.palanca === palanca) ?? null : null;
  if (!prueba) return { valor: plan.vigentes[palanca] ?? null, prueba: null, brazo: null };
  const brazo = brazoDe(telefono, prueba.id)!;
  return { valor: brazo === "nuevo" ? prueba.nuevo : prueba.control, prueba, brazo };
}

const turno = new AsyncLocalStorage<string | null>();
/** Corre `fn` como un turno de este cliente. Lo llama `conElTelefonoDelTurno`. */
export const conNeumo = <T>(telefono: string | null | undefined, fn: () => T): T => turno.run(telefono ?? null, fn);

/** El texto que le toca al cliente del turno, o `null` si es el de siempre. */
export function textoDeNeumo(palanca: PalancaId): string | null {
  const { valor } = asignacion(palanca, turno.getStore());
  return typeof valor === "string" ? valor : null;
}

/** Todos los textos que hoy puede estar mandando una palanca, para que los detectores los reconozcan. */
export function textosEnUso(palanca: PalancaId): string[] {
  return [plan.vigentes[palanca], ...plan.pruebas.filter((p) => p.palanca === palanca).flatMap((p) => [p.nuevo, p.control])]
    .filter((v): v is string => typeof v === "string" && v !== "");
}
