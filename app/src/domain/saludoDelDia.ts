/**
 * EL SALUDO, EN UN SOLO MENSAJE Y SEGÚN LA HORA (checklist v3, R-20).
 *
 * Reunión Manuel–Joaquín del 24-dic-2026: el bot «se siente demasiado bloque,
 * demasiado párrafo». La apertura era «¡Hola! 👋 Soy Martín, de Depot Tire. Le
 * cotizo al instante con stock y precios reales, comparo modelos y le armo su
 * cotización para tienda.» más dos párrafos pidiendo la medida. Ahora es una
 * línea que saluda como saluda la gente —buenos días, buenas tardes, buenas
 * noches, con la hora de Ecuador— y dice quién habla.
 *
 * Son tres versiones que rotan para que dos clientes seguidos (o el mismo en
 * otra visita) no reciban el mismo calco. Las tres llevan la firma «Le saluda
 * <vendedor>, de <negocio>»: por esa frase reconoce `domain/saludo.ts` que el
 * negocio ya se presentó.
 *
 * Puro: la firma y la hora entran por parámetro; sin base, sin perfil.
 */

const HORA_DE_ECUADOR = new Intl.DateTimeFormat("en-US", {
  hour: "numeric", hourCycle: "h23", timeZone: "America/Guayaquil",
});

/** La hora del día en Ecuador (0–23). */
export function horaDeEcuador(ahora: Date): number {
  return Number(HORA_DE_ECUADOR.format(ahora)) % 24;
}

/** «buenos días» de 5:00 a 11:59, «buenas tardes» hasta las 18:59, «buenas noches» el resto. */
export function saludoDeLaHora(ahora: Date): "buenos días" | "buenas tardes" | "buenas noches" {
  const hora = horaDeEcuador(ahora);
  if (hora >= 5 && hora < 12) return "buenos días";
  if (hora >= 12 && hora < 19) return "buenas tardes";
  return "buenas noches";
}

/** Cuántas versiones del saludo rotan. */
export const VERSIONES_DEL_SALUDO = 3;

const conMayuscula = (texto: string) => texto[0].toUpperCase() + texto.slice(1);

/**
 * La línea que saluda y presenta: «Hola, buenos días 👋 Le saluda Martín, de
 * Depot Tire.»
 *
 * `firma` es «Le saluda <vendedor>, de <negocio>» (sale del perfil).
 * `version` elige cuál de las tres sale; cualquier entero sirve (se toma el
 * resto), así quien llama puede pasar el id de la conversación.
 * `quien` es el nombre de pila ya validado del cliente, si lo hay.
 */
export function cabeceraDelSaludo(input: {
  ahora: Date;
  firma: string;
  version?: number;
  quien?: string | null;
}): string {
  const momento = saludoDeLaHora(input.ahora);
  const quien = input.quien ? `, ${input.quien}` : "";
  const version = (((input.version ?? 0) % VERSIONES_DEL_SALUDO) + VERSIONES_DEL_SALUDO) % VERSIONES_DEL_SALUDO;
  if (version === 1) return `${conMayuscula(momento)}${quien} 👋 ${input.firma}.`;
  // Sin «¿cómo está?»: el turno que abre con medida cierra con UNA pregunta, y
  // un signo de pregunta en el saludo ya serían dos (simulador, 24-dic).
  if (version === 2) return `Hola${quien}, muy ${momento} 👋 ${input.firma}.`;
  return `Hola${quien}, ${momento} 👋 ${input.firma}.`;
}
