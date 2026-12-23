/**
 * EL CLIENTE ESPERA A UN ASESOR Y NADIE LE ESCRIBE (22-dic-2026).
 *
 * Del 11 al 22-dic el bot les dijo a 103 clientes de Santo Domingo «un asesor
 * ya se la está revisando» y después de eso solo a 5 les escribió una persona.
 * El aviso quedaba en el panel y nadie se enteraba. Manuel: que le salten en la app.
 *
 * Aquí vive lo puro: qué frase deja al cliente esperando, cuándo ya esperó
 * demasiado y qué dice el aviso. La base y el envío, en `services/casosSinAsesor.ts`.
 */
import { afirmaQueAviso, prometeConsultar } from "./avisoAlAsesor.js";
import type { TextoDeAviso } from "./falloDelBot.js";
import { isWithinBusinessHours, type FollowUpPolicy } from "./followUps.js";

/** Cuánto puede esperar el cliente, contado dentro del horario de atención. */
export const ESPERA_MAXIMA_MIN = 60;

/** Más viejo que esto ya no se avisa: al desplegar no salen los casos de semanas. */
export const CASO_VIGENTE_HORAS = 48;

/** Hasta cuántos avisos sueltos por vuelta; con más, uno solo que los junta. */
export const AVISOS_SUELTOS_MAX = 3;

const normalizar = (t: string): string => t.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "");

/** Las dos frases del negocio cuando no hay stock (`domain/sinNoHay.ts`), que el modelo a veces varía. */
const FRASES_SIN_STOCK = /\basesor ya se l[ao] esta revisando\b|\bya le estoy revisando el valor promocional\b/;

/** ¿Este mensaje del bot deja al cliente esperando a una persona? */
export function prometeUnAsesor(texto: string | null | undefined): boolean {
  if (!texto) return false;
  return FRASES_SIN_STOCK.test(normalizar(texto)) || afirmaQueAviso(texto) || prometeConsultar(texto);
}

/**
 * ¿Ya toca avisar? Una hora de espera, y esa hora entera dentro del horario: al
 * que pidió de noche no se le cuenta la noche, se le cuenta desde que abren.
 */
export function esperoDemasiado(esperaDesde: Date, ahora: Date, politica: FollowUpPolicy | null): boolean {
  const limite = new Date(ahora.getTime() - ESPERA_MAXIMA_MIN * 60_000);
  if (esperaDesde > limite) return false;
  if (ahora.getTime() - esperaDesde.getTime() > CASO_VIGENTE_HORAS * 3_600_000) return false;
  if (!politica) return true;
  return isWithinBusinessHours(ahora, politica) && isWithinBusinessHours(limite, politica);
}

export interface CasoEnEspera {
  conversationId: number;
  cliente: string;
  esperaDesde: Date;
  ultimoDelCliente: string | null;
}

const enUnaLinea = (t: string, max: number): string => {
  const limpio = t.replace(/\s+/g, " ").trim();
  return limpio.length > max ? `${limpio.slice(0, max - 1).trimEnd()}…` : limpio;
};

/** «desde las 10:32», o con el día si no es de hoy. */
function desdeCuando(desde: Date, ahora: Date, zona: string): string {
  const dia = (d: Date) => new Intl.DateTimeFormat("es-EC", { timeZone: zona, weekday: "long", day: "numeric" }).format(d);
  const hora = new Intl.DateTimeFormat("es-EC", { timeZone: zona, hour: "2-digit", minute: "2-digit", hour12: false }).format(desde);
  return dia(desde) === dia(ahora) ? `las ${hora}` : `el ${dia(desde).replace(",", "")} a las ${hora}`;
}

export function textoDeUnCaso(caso: CasoEnEspera, negocio: string, ahora: Date, zona: string): TextoDeAviso {
  const dijo = caso.ultimoDelCliente?.trim() ? ` Lo último que escribió: «${enUnaLinea(caso.ultimoDelCliente, 90)}».` : "";
  return {
    titulo: "⏰ Un cliente espera a un asesor",
    cuerpo: `${negocio}: ${enUnaLinea(caso.cliente, 40)} espera desde ${desdeCuando(caso.esperaDesde, ahora, zona)} y nadie le ha escrito.${dijo}`,
  };
}

export function textoDeVariosCasos(casos: readonly CasoEnEspera[], negocio: string, ahora: Date, zona: string): TextoDeAviso {
  const nombrados = casos.slice(0, 4).map((c) => `${enUnaLinea(c.cliente, 24)} (${desdeCuando(c.esperaDesde, ahora, zona)})`);
  const resto = casos.length - nombrados.length;
  return {
    titulo: `⏰ ${casos.length} clientes esperan a un asesor`,
    cuerpo: `${negocio}: ${nombrados.join(", ")}${resto > 0 ? ` y ${resto} más` : ""}. Nadie les ha escrito.`,
  };
}
