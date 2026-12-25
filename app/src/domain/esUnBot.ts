/**
 * «¿ERES UN BOT?» SE CONTESTA CON LA VERDAD (checklist v3, R-23, 24-dic-2026).
 *
 * Hasta hoy la pregunta estaba en la lista de «pide un asesor»
 * (`domain/pideAsesor.ts`): el bot contestaba «Listo, ya le avisé a un asesor
 * para que le escriba por aquí 🤝» y se callaba. Eso no niega que es un bot,
 * pero tampoco lo dice, y le quita el chat a un cliente que solo tenía
 * curiosidad: cada «¿es un bot?» era un aviso de «Necesita asesor» para alguien
 * que no pidió una persona.
 *
 * Ahora la respuesta es fija y va en código, no en el prompt: dice que sí, que
 * es el asistente virtual del negocio, qué puede hacer y cómo pedir una
 * persona. El nombre sale del perfil. Quien además PIDE la persona («¿eres un
 * bot? quiero hablar con alguien», «no quiero hablar con un robot») sigue
 * yendo al asesor: eso lo decide `pideUnAsesor`, y quien llama pregunta allá
 * primero.
 *
 * Puro: sin base ni modelo.
 */
import { negocio, fraseDePresentacion } from "../negocio/index.js";

const normalizar = (texto: string) =>
  (texto ?? "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");

const BOT = "(?:bot|robot|maquina|ia|inteligencia\\s+artificial|chatbot|asistente\\s+virtual|contestadora|grabacion)";

const PREGUNTA_SI_ES_UN_BOT = new RegExp(
  // «¿eres un bot?», «es un robot?», «esto es una máquina?»
  `\\b(?:eres|sos|es|seras|sera)\\s+(?:un[ao]?\\s+)?${BOT}\\b`
  // «¿hablo con un bot?», «estoy hablando con una máquina o con una persona?»
  + `|\\b(?:hablo|hablando|converso|conversando|chateo|chateando|escribo|escribiendo)\\s+con\\s+(?:un[ao]?\\s+)?${BOT}\\b`
  // «¿bot o persona?», «¿persona o robot?»
  + `|\\b${BOT}\\s+o\\s+(?:una\\s+)?(?:persona|humano)\\b|\\b(?:persona|humano)\\s+o\\s+(?:un[ao]?\\s+)?${BOT}\\b`,
);

/** ¿El cliente pregunta si lo atiende un bot? */
export function preguntaSiEsUnBot(mensajeDelCliente: string | null | undefined): boolean {
  return PREGUNTA_SI_ES_UN_BOT.test(normalizar(mensajeDelCliente ?? ""));
}

/** La respuesta fija: la verdad, lo que sabe hacer y cómo pedir una persona. */
export function respuestaDeQueEsUnBot(): string {
  return `Sí, soy el asistente virtual de ${fraseDePresentacion(negocio)} 🤖 Le ayudo con medidas, precios y cotizaciones al momento. `
    + "Si prefiere que le atienda una persona, escríbame «quiero un asesor» y le aviso enseguida.";
}
