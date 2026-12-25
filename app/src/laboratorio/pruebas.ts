/**
 * REGISTRO DE PRUEBAS. Una prueba se escribe acá ANTES de empezar: qué cambia,
 * qué número decide, cuántos chats necesita y hasta cuándo. Después de empezar
 * no se tocan `margen`, `chatsPorBrazo` ni `tipo`: cambiarlos viendo los datos
 * es elegir el resultado. Cómo se llena: docs/laboratorio/README.md.
 *
 * El repo es público: acá van el diseño y el veredicto, no las cifras de ventas.
 */
import type { TipoDePrueba, Veredicto } from "../domain/laboratorio.js";

export interface Prueba {
  id: string;
  /** Perfil de `NEGOCIO` donde corre. Una sola prueba `corriendo` por negocio. */
  negocio: string;
  hipotesis: string;
  cambia: string;
  desde: string;
  /** Último dígito del teléfono de quienes reciben lo nuevo; el resto es el control. */
  digitosNuevo: string[];
  tipo: TipoDePrueba;
  /** En proporción: 0.05 son 5 puntos de % de chats que cotizan. */
  margen: number;
  chatsPorBrazo: number;
  /** Si llega este día sin los chats planeados, se cierra como no concluyente. */
  hasta: string;
  /** `ab_vendedor`: el freno del servidor sabe apagarla. */
  freno: "ab_vendedor" | null;
  estado: "corriendo" | "cerrada";
  veredicto?: Exclude<Veredicto, "faltan_datos"> | "frenada";
  aprendizaje?: string;
}

export const PRUEBAS: Prueba[] = [
  {
    id: "2026-11-vendedor-haiku",
    negocio: "depot",
    hipotesis: "Con Haiku 5.5 de vendedor se cotiza igual que con Sonnet 5.5, y cuesta bastante menos.",
    cambia: "Solo el modelo (y su esfuerzo) del vendedor: AI_AB_VENDEDOR_*.",
    desde: "2026-11-29T00:16:30Z",
    digitosNuevo: ["1", "3", "5", "7", "9"],
    tipo: "no_inferior",
    margen: 0.05,
    // Sale de chatsPorBrazo() con la tasa de ese día y 5 puntos. Se fijó el 24-dic, con la prueba empezada: queda dicho en la guía.
    chatsPorBrazo: 1300,
    hasta: "2027-02-28",
    freno: "ab_vendedor",
    estado: "corriendo",
  },
];

export const pruebaCorriendo = (negocio: string): Prueba | null =>
  PRUEBAS.find((p) => p.negocio === negocio && p.estado === "corriendo") ?? null;
