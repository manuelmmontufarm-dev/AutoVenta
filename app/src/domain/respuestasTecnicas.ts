/**
 * DOS PREGUNTAS QUE SE CONTESTAN CON CUENTAS, NO CON EL MODELO, Y ANTES DE VENDER.
 *
 * Pruebas del 23-dic-2026 (Depot, simulador):
 *   «yo tengo 225/60r17 y un amigo me vende unos aros con 235/55r18, m descalibra
 *   el velosimetro o no pasa nada» → dos de tres veces salieron tres llantas con
 *   precio y la pregunta quedó sin contestar.
 *   «y la yanta dice 44 psi max, le pongo eso o cuanto» → la guía de cómo leer la
 *   medida, y ni una palabra de la presión.
 *
 * El diámetro sale de `diametroExteriorMm`, la misma cuenta que decide si una
 * medida es equivalente. Puro: sin base ni catálogo.
 */
import { diametroExteriorMm } from "./equivalencia.js";
import { medidasEnTexto } from "./medidaPedida.js";
import { enmascararMedidas } from "./tireSize.js";

const normal = (t: string | null | undefined): string =>
  (t ?? "").toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").replace(/\s+/g, " ").trim();

/** ¿Además de la pregunta pide precio, llantas o cotización? Entonces la contesta el vendedor, con el dato delante. */
const PIDE_ALGO_MAS =
  /\b(?:precios?|cotiz\w*|proforma|cuanto\s+(?:cuesta|cuestan|vale|valen|sale|salen|me\s+sale)|a\s+como|necesito|nesesito|quiero|busco|quisiera|comprar|tienen?\s+(?:llantas?|disponible|en\s+stock)|donde\s+(?:estan|quedan)|direccion|ubicacion)\b/;

export interface CuentaDelVelocimetro {
  original: string;
  nueva: string;
  originalMm: number;
  nuevaMm: number;
  /** Positivo: la nueva es más grande. */
  porcentaje: number;
}

const VELOCIMETRO = /\bve[lr]o[csz]+i?[mn]?i?me?tr\w*|\bvelo[csz]i\w*|\bodometr\w*|\btacometr\w*|\bcuenta\s*(?:kilometros|km)\b|\bdes(?:calibr|cuadr)\w*/;
const LA_NUEVA = /\b(?:vend\w*|pon\w*|pong\w*|cambi\w*|pas\w+\s+a|sub\w+\s+a|aros?\s+con|quier\w*|ofrec\w*|consegu\w*|compr\w*|mont\w*|meter\w*)\b/;
const LA_QUE_TIENE = /\b(?:tengo|tenia|tiene|uso|usa|usaba|llevo|lleva|trae|traia|original\w*|de\s+fabrica|actual\w*|vino|viene)\b/;

/**
 * La cuenta del velocímetro, si la pregunta: la medida que tiene contra la que
 * quiere poner. Con una sola medida en el mensaje, la que tiene es la de la ficha.
 */
export function cuentaDelVelocimetro(texto: string | null | undefined, ficha?: string | null): CuentaDelVelocimetro | null {
  if (!texto || !VELOCIMETRO.test(normal(enmascararMedidas(texto)))) return null;
  const medidas = medidasEnTexto(texto);
  let original: string | undefined;
  let nueva: string | undefined;
  if (medidas.length === 2) {
    const trozoDe = (medida: string): string =>
      normal(texto.split(/[,;\n]|\s+y\s+|\s+pero\s+|\s+a\s+(?=\d)|\s+por\s+(?=\d)/i).find((t) => medidasEnTexto(t).includes(medida)));
    // «aros con 235/55R18», «quiero poner…» es la nueva; si nada lo dice, la que escribió primero es la suya.
    const primeraEsLaNueva = LA_NUEVA.test(trozoDe(medidas[0])) && !LA_QUE_TIENE.test(trozoDe(medidas[0]))
      && LA_QUE_TIENE.test(trozoDe(medidas[1]));
    [original, nueva] = primeraEsLaNueva ? [medidas[1], medidas[0]] : [medidas[0], medidas[1]];
  } else if (medidas.length === 1) {
    original = medidasEnTexto(ficha ?? "").find((m) => m !== medidas[0]);
    nueva = medidas[0];
  }
  const originalMm = diametroExteriorMm(original);
  const nuevaMm = diametroExteriorMm(nueva);
  if (!original || !nueva || !originalMm || !nuevaMm) return null;
  return { original, nueva, originalMm, nuevaMm, porcentaje: (nuevaMm / originalMm - 1) * 100 };
}

const uno = (n: number): string => Math.abs(n).toFixed(1).replace(/\.0$/, "").replace(".", ",");
const mm = (n: number): string => n.toFixed(1).replace(".", ",");

export function respuestaDelVelocimetro(c: CuentaDelVelocimetro): string {
  const p = Math.abs(c.porcentaje);
  if (p < 0.3) {
    return `No se descalibra: la *${c.nueva}* mide casi lo mismo de alto que su *${c.original}* (${mm(c.nuevaMm)} contra ${mm(c.originalMm)} mm).`;
  }
  const grande = c.porcentaje > 0;
  const real = Math.round(100 * (c.nuevaMm / c.originalMm));
  const sobre = p <= 3
    ? `Sí cambia, pero poquito: la *${c.nueva}* es *${uno(p)} % más ${grande ? "alta" : "baja"}* que su *${c.original}* (${mm(c.nuevaMm)} contra ${mm(c.originalMm)} mm). Está dentro del 3 % que se acepta.`
    : `Sí se nota: la *${c.nueva}* es *${uno(p)} % más ${grande ? "alta" : "baja"}* que su *${c.original}* (${mm(c.nuevaMm)} contra ${mm(c.originalMm)} mm), y lo recomendable es no pasar del 3 %.`;
  return `${sobre}\nEl velocímetro le va a marcar un poco *${grande ? "menos" : "más"}* de la velocidad real: cuando marque 100, irá a unos *${real} km/h*.`;
}

export const CIERRE_DEL_VELOCIMETRO = "Antes de cambiar, haga comprobar que el aro calce en su carro y que la llanta no roce. ¿Le paso precio en alguna de las dos medidas?";

/** «44 psi», «35 libras»: la presión que menciona, si menciona alguna. */
export interface PreguntaDePresion { psi: number | null; esElMaximo: boolean }

export function preguntaDePresion(texto: string | null | undefined): PreguntaDePresion | null {
  const n = normal(enmascararMedidas(texto ?? ""));
  if (!n) return null;
  // «cuántas libras aguanta» es la carga, no el aire.
  if (/\b(?:carga|peso|aguanta\w*|soporta\w*|toneladas?|kilos?)\b/.test(n) && !/\bpsi\b|\bpresion\b/.test(n)) return null;
  const habla = /\bpsi\b|\bpresion\b|\blibras\b|\binfl\w+|\bcuanto\s+(?:de\s+)?aire\b/.test(n);
  if (!habla) return null;
  const pregunta = /\?/.test(texto ?? "") || /\b(?:cuant[ao]s?|que\s+presion|le\s+pongo|les\s+pongo|pongo\s+eso|se\s+(?:le\s+)?pone|debo|tengo\s+que|esta\s+bien|recomienda\w*|deberia)\b/.test(n);
  if (!pregunta) return null;
  const psi = Number(n.match(/\b(\d{2})\s*(?:psi|libras|lbs?)\b/)?.[1] ?? n.match(/\bpsi\s*(?:max\w*)?\s*(\d{2})\b/)?.[1] ?? 0) || null;
  return { psi, esElMaximo: /\bmax\w*/.test(n) || (/\b(?:dice|marca|viene|trae)\b/.test(n) && psi !== null) };
}

export function respuestaDePresion(p: PreguntaDePresion): string {
  const lugar = "la que dice el *adhesivo de la puerta del conductor* (o el manual del carro), con las llantas frías";
  return p.psi && p.esElMaximo
    ? `No le ponga ${p.psi}: *${p.psi} psi es el máximo* que aguanta la llanta, no la presión para andar.\nLa correcta es ${lugar}.`
    : `La presión correcta es ${lugar}. El número que trae la llanta en el costado es el *máximo* que aguanta, no el que se le pone.`;
}

export const CIERRE_DE_PRESION = "¿Anda buscando llantas? Con la medida o su vehículo le paso opciones 🤝";

export interface RespuestaTecnica {
  tema: "velocimetro" | "presion";
  texto: string;
  cierre: string;
  /** Solo pregunta eso: se contesta sin modelo. Si pide algo más, el dato va por delante. */
  solaPregunta: boolean;
  /** Lo que tiene que estar en la respuesta para darla por contestada. */
  contestada: (respuesta: string) => boolean;
  /** La medida que sí es la de su carro (velocímetro). */
  medidaDelCarro?: string;
}

export function respuestaTecnica(texto: string | null | undefined, ficha?: string | null): RespuestaTecnica | null {
  const solaPregunta = !PIDE_ALGO_MAS.test(normal(texto));
  const cuenta = cuentaDelVelocimetro(texto, ficha);
  if (cuenta) {
    return {
      tema: "velocimetro", texto: respuestaDelVelocimetro(cuenta), cierre: CIERRE_DEL_VELOCIMETRO, solaPregunta,
      medidaDelCarro: cuenta.original,
      contestada: (r) => /\d\s*%/.test(r) && /veloc[ií]metro/i.test(r) && (Math.abs(cuenta.porcentaje) < 0.3 || (cuenta.porcentaje > 0 ? /\bmenos\b/i : /\bm[aá]s\b/i).test(r)),
    };
  }
  const presion = preguntaDePresion(texto);
  if (presion) {
    return {
      tema: "presion", texto: respuestaDePresion(presion), cierre: CIERRE_DE_PRESION, solaPregunta,
      contestada: (r) => /puerta|manual/i.test(r) && /m[aá]xim/i.test(r),
    };
  }
  return null;
}

export const hechoDeRespuestaTecnica = (r: RespuestaTecnica): string =>
  `RESPUESTA CALCULADA A SU PREGUNTA (${r.tema === "velocimetro" ? "velocímetro" : "presión"}): «${r.texto.replace(/\n/g, " ")}» Es un dato comprobado por el sistema: va PRIMERO en el mensaje, sin cambiar las cifras, y recién después se habla de llantas o precios. Quitarla o dejar la pregunta sin contestar es un error.`;
