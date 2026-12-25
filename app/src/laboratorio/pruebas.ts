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
  /**
   * El número que decide. `cotiza`: de los chats donde el cliente escribió, cuántos cotizan.
   * `visita_tras_cotizar`: de los chats cotizados, cuántos dan día de visita. Un cambio que
   * ocurre DESPUÉS de la cotización no puede mover el primero.
   */
  mide: "cotiza" | "visita_tras_cotizar";
  tipo: TipoDePrueba;
  /** En proporción: 0.05 son 5 puntos. En `superior` es la diferencia que la prueba puede notar. */
  margen: number;
  chatsPorBrazo: number;
  /** Si llega este día sin los chats planeados, se cierra como no concluyente. */
  hasta: string;
  /** Qué apaga el freno del servidor; null si no sabe apagarla. */
  freno: "ab_vendedor" | "cierre_corto" | null;
  estado: "corriendo" | "cerrada";
  /** `decidida_antes`: Manuel eligió sin llegar a los chats planeados; no es un veredicto estadístico. */
  veredicto?: Exclude<Veredicto, "faltan_datos"> | "frenada" | "decidida_antes";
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
    mide: "cotiza",
    tipo: "no_inferior",
    margen: 0.05,
    // Sale de chatsPorBrazo() con la tasa de ese día y 5 puntos. Se fijó el 24-dic, con la prueba empezada: queda dicho en la guía.
    chatsPorBrazo: 1300,
    hasta: "2027-02-28",
    freno: "ab_vendedor",
    estado: "cerrada",
    veredicto: "decidida_antes",
    aprendizaje: "El 24-dic Manuel pasó a todos los teléfonos a Haiku antes de llegar a los chats planeados. Hasta ahí no se veía "
      + "diferencia al cotizar y costaba menos, pero la muestra no alcanzaba para descartar una caída de 5 puntos.",
  },
  {
    id: "2026-12-cierre-corto",
    negocio: "depot",
    hipotesis: "Con un cierre corto después de la cotización, más clientes dan día de visita.",
    cambia: "Solo el mensaje que acompaña la cotización (cierreCortoDeLaCotizacion): sin la invitación ni el motivo del descuento.",
    // Se publicó el 24-dic en la tarde; se cuenta desde que pares e impares usan el mismo modelo.
    desde: "2026-12-25T02:50:00Z",
    digitosNuevo: ["1", "3", "5", "7", "9"],
    mide: "visita_tras_cotizar",
    tipo: "superior",
    margen: 0.1,
    // Fijado antes de la primera cotización con el cierre corto. Para notar 10 puntos.
    chatsPorBrazo: 240,
    hasta: "2027-02-28",
    freno: "cierre_corto",
    estado: "cerrada",
    veredicto: "decidida_antes",
    aprendizaje: "Pasó a Neumo el 25-dic, antes de juntar chats: no hay conclusión. La primera prueba de Neumo parte de la misma idea "
      + "(quitar la invitación) y reparte por mitades al azar. Además arregla una fuga: tres caminos de cotización mandaban siempre el cierre de siempre.",
  },
];

export const pruebaCorriendo = (negocio: string): Prueba | null =>
  PRUEBAS.find((p) => p.negocio === negocio && p.estado === "corriendo") ?? null;
