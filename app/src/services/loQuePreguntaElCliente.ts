/**
 * LO QUE EL CLIENTE ACABA DE PREGUNTAR Y EL SISTEMA YA SABE CONTESTAR (23-dic-2026).
 *
 * Una sola lectura de sus mensajes para los cuatro que la necesitan: el vendedor
 * (hechos), las herramientas (candados), el Guardián (hechos, para que no borre el
 * dato) y el atajo del texto fijo (que el dato llegue aunque la herramienta cierre el turno).
 * Sale de lo que escribió el CLIENTE, nunca del texto del bot.
 */
import { sql } from "../db/client.js";
import { hechoDeMedidaAjena, medidasAjenas, sinMedidasAjenas } from "../domain/medidaAjena.js";
import { medidasEnTexto, mensajesDeLaVisitaActual } from "../domain/medidaPedida.js";
import { medidasDelMensaje } from "../domain/medidaDelCliente.js";
import { aroDadoPorElCliente } from "../domain/medidaConfirmada.js";
import {
  hechoDeMedidasDelVehiculo, medidasDelVehiculoEnTexto, preguntaLaMedidaDeSuCarro, type MedidasDelVehiculo,
} from "../domain/medidasDelVehiculo.js";
import { hechoDeRespuestaTecnica, respuestaTecnica, type RespuestaTecnica } from "../domain/respuestasTecnicas.js";
import { dijoUsadas, HECHO_CHINAS_NUEVAS, nombraChinas } from "../domain/llantasChinas.js";
import { soloLoDelTurno } from "../pipeline/corteDelTurno.js";

export interface LoQuePregunta {
  /** Medidas de una pregunta anterior: no son las de su carro. */
  ajenas: string[];
  /** Las medidas de fábrica del carro que nombró, si no dio la suya. */
  vehiculo: MedidasDelVehiculo | null;
  /** En ESTE mensaje nombra el carro o pregunta qué medida usa: toca decírselas. */
  tocaDecirMedidas: boolean;
  tecnica: RespuestaTecnica | null;
  /** Compara con chinas y nunca dijo que fueran usadas. */
  chinasNuevas: boolean;
  /** Los hechos, iguales para el vendedor y para el Guardián. */
  hechos: string[];
}

interface Entrante { content: string; metadata?: unknown; created_at: Date }

/** Puro: `entrantes` del más nuevo al más viejo; `texto` es el turno que se contesta. */
export function leerLoQuePregunta(entrantes: readonly Entrante[], texto: string, medidaPrevia?: string | null): LoQuePregunta {
  const ajenas = medidasAjenas(entrantes, medidasEnTexto);
  const visita = mensajesDeLaVisitaActual([...entrantes]);
  const textos = visita.map((m) => m.content);
  const dioSuMedida = medidasEnTexto(texto).length > 0 || visita.some((m) => medidasDelMensaje(m).length > 0);
  let vehiculo: MedidasDelVehiculo | null = null;
  let tocaDecirMedidas = false;
  if (!dioSuMedida) {
    const enElTurno = medidasDelVehiculoEnTexto(texto);
    // «tengo un tucson» y después «es 2021»: el carro puede venir en dos mensajes.
    vehiculo = enElTurno ?? medidasDelVehiculoEnTexto([texto, ...textos.slice(0, 5)].join(" "));
    const aro = aroDadoPorElCliente([...textos].reverse().concat(texto));
    if (vehiculo && aro) {
      const delAro = vehiculo.medidas.filter((m) => m.endsWith(`R${aro}`));
      vehiculo = delAro.length ? { ...vehiculo, medidas: delAro } : null;
    }
    tocaDecirMedidas = Boolean(vehiculo) && (Boolean(enElTurno) || preguntaLaMedidaDeSuCarro(texto) || /\b(?:19|20)\d{2}\b/.test(texto));
  }
  const previa = medidaPrevia
    ?? sinMedidasAjenas(entrantes).filter((m) => m.content !== texto).flatMap((m) => medidasEnTexto(m.content))[0] ?? null;
  const tecnica = respuestaTecnica(texto, previa);
  const chinasNuevas = nombraChinas(texto) && !dijoUsadas([texto, ...textos]);
  return {
    ajenas, vehiculo, tocaDecirMedidas, tecnica, chinasNuevas,
    hechos: [
      ajenas.length ? hechoDeMedidaAjena(ajenas) : null,
      vehiculo ? hechoDeMedidasDelVehiculo(vehiculo, tocaDecirMedidas) : null,
      tecnica ? hechoDeRespuestaTecnica(tecnica) : null,
      chinasNuevas ? HECHO_CHINAS_NUEVAS : null,
    ].filter((h): h is string => Boolean(h)),
  };
}

export async function loQuePreguntaElCliente(conversationId: number, cycle: number, texto: string): Promise<LoQuePregunta> {
  const entrantes = await sql<Entrante[]>`
    select content, metadata, created_at from messages
    where conversation_id=${conversationId} and cycle=${cycle} and direction='inbound'
      and content is not null ${soloLoDelTurno()}
    order by created_at desc, id desc limit 20
  `;
  return leerLoQuePregunta(entrantes, texto);
}
