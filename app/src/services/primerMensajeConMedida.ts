/**
 * EL PRIMER MENSAJE YA TRAE LA MEDIDA → SALUDO, LÁMINA Y UNA PREGUNTA. SIN MODELO.
 * (Checklist v3 de Depot, R-22 y R-25; reunión Manuel–Joaquín del 24-dic-2026.)
 *
 * Qué pasaba: a «hola necesito 225/70R16» el bot mandaba la presentación larga
 * («…Le cotizo al instante con stock y precios reales, comparo modelos y le
 * armo su cotización para tienda.») y después el vendedor decidía el resto: a
 * veces la lámina con el menú «¿qué prioriza? 1) 2) 3)», a veces una pregunta
 * antes de mostrar nada. Manuel y Joaquín pidieron que, cuando el cliente ya
 * manda la medida, conteste distinto y corto:
 *
 *   «Hola, buenos días 👋 Le saluda Martín, de Depot Tire. En 225/70R16 tengo
 *    estas opciones:» → la lámina → «¿Para qué carro es?»
 *
 * Lo que tiene que pasar siempre no se le pide al modelo: esta ruta lo hace con
 * las MISMAS herramientas del vendedor (`buscar_llanta` + `preparar_opciones`),
 * para que los candados de medida, stock, precios y promociones sigan siendo
 * los mismos. Igual que `mostrarPorAro` y `cotizarLoElegido`.
 *
 * Tres salidas, y las tres cierran con UNA sola pregunta:
 *  · hay stock en su medida  → la lámina y «¿Para qué carro es?»;
 *  · no hay, pero sí la talla de al lado (equivalente de verdad, juez de
 *    `domain/equivalencia.ts`) → se dice que no hay, cuál es la de al lado y en
 *    una frase qué cambia; sale la lámina de esa talla y se pregunta el carro;
 *  · no hay ni talla de al lado → «En este momento no tengo 225/70R16. ¿Qué
 *    carro tiene? Le reviso si hay otra medida que le quede bien.»
 *
 * Y la medida a medias («225 70»): «Me falta un numerito de la medida. ¿Es
 * 225/70R15 o 225/70R16? Si prefiere, mándeme una foto del costado de la
 * llanta.», con las medidas que el catálogo sí tiene.
 *
 * Lo que NO hace:
 *  · con `politica.nuncaDecirNoHay` (Competimotor) no dice «no tengo»: sin stock
 *    devuelve null y contesta el vendedor con las frases que aprobó su dueño;
 *  · con `politica.botonesDeOpciones` (Competimotor) no cambia el cierre: su
 *    lámina ya termina en UNA pregunta con botones («¿Le cotizo la 1, la 2 o la
 *    3?») y se respeta;
 *  · si una herramienta se niega o falla, devuelve null y sigue el vendedor.
 */
import { buildTools, type AgentContext } from "../agent/tools.js";
import { politica } from "../negocio/politica.js";
import { catalogoParaPromociones, ensureCatalogReady, findByCode } from "./catalog.js";
import { appendMessage, logFunnelEvent } from "./conversations.js";
import { sendCustomerText } from "../wa/client.js";
import { extractTireSizes, formatTireSize } from "../domain/tireSize.js";
import { queCambiaConLaEquivalente, tallaDeAlLado } from "../domain/equivalencia.js";
import { CAMPO_EQUIVALENTES, type EquivalenteAMostrar } from "../domain/equivalentesPorMostrar.js";
import {
  introDeOpciones,
  medidaMetricaIncompleta,
  PREGUNTA_DEL_CARRO,
  PREGUNTA_DEL_CARRO_PARA_CONFIRMAR,
  preguntaDeMedidaIncompleta,
  sinStockConTallaDeAlLado,
  sinStockPreguntaElCarro,
} from "../domain/firstContact.js";

export interface PrimerMensajeConMedidaContext {
  conversation: AgentContext["conversation"];
  customerPhone: string;
  customerName?: string;
}

export type SalidaDelPrimerMensaje = "con_stock" | "talla_de_al_lado" | "sin_stock";

export interface RespuestaDelPrimerMensaje {
  /** Lo que queda por decir (la pregunta, o el texto entero si no salió lámina). */
  texto: string;
  salida: SalidaDelPrimerMensaje;
  medida: string;
  /** El texto es una constante del código (no lo escribió nadie): no pasa por el Guardián. */
  textoFijo: boolean;
}

interface ResultadoDeBuscar {
  error?: string;
  resultados?: { code?: string }[];
  [CAMPO_EQUIVALENTES]?: EquivalenteAMostrar[];
}

/** Junta el saludo (si toca) con lo que sigue, en UN solo mensaje. */
const conSaludo = (saludo: string | null, texto: string) => (saludo ? `${saludo} ${texto}` : texto);

/**
 * Puro: de las llantas con stock, hasta tres para la lámina — la más barata, la
 * del medio y la más cara. Es el mismo criterio «económica, equilibrio,
 * premium» que el vendedor recibe por regla; acá no hay modelo que lo elija.
 */
export function tresParaLaLamina<T extends { code: string; precio: number }>(conStock: readonly T[]): T[] {
  const porPrecio = [...conStock].sort((a, b) => a.precio - b.precio);
  if (porPrecio.length <= 3) return porPrecio;
  return [porPrecio[0], porPrecio[Math.floor((porPrecio.length - 1) / 2)], porPrecio[porPrecio.length - 1]];
}

/**
 * `saludo` es lo que encabeza el primer mensaje («Hola, buenos días 👋 Le
 * saluda Martín, de Depot Tire.» o «Hola, qué gusto saludarle de nuevo.»), o
 * null si el negocio ya se presentó en este turno (salió con la promo).
 */
export async function tryPrimerMensajeConMedida(
  ctx: PrimerMensajeConMedidaContext,
  texto: string,
  medida: string,
  saludo: string | null,
): Promise<RespuestaDelPrimerMensaje | null> {
  const [size] = extractTireSizes(medida);
  if (!size || size.aspect === null) return null;
  const tools = buildTools({
    conversation: ctx.conversation,
    customerPhone: ctx.customerPhone,
    customerName: ctx.customerName,
    currentUserText: texto,
  });
  const buscar = tools.find((t) => t.function.name === "buscar_llanta");
  const preparar = tools.find((t) => t.function.name === "preparar_opciones");
  if (!buscar || !preparar) return null;

  let encontrado: ResultadoDeBuscar;
  try {
    encontrado = JSON.parse(await buscar.execute({ flotacion: null, width: size.width, aspect: size.aspect, rim: size.rim }));
  } catch (error) {
    console.error("❌ Primer mensaje con medida: falló la búsqueda; sigue el vendedor:", error);
    return null;
  }
  if (encontrado.error) return null;

  const conStock = (encontrado.resultados ?? [])
    .map((r) => findByCode(String(r.code ?? "")))
    .filter((item): item is NonNullable<typeof item> => Boolean(item && item.stock > 0));

  /** Manda el encabezado como mensaje propio (va ANTES de la lámina) y lo guarda. */
  const mandarEncabezado = async (encabezado: string): Promise<void> => {
    const sentId = await sendCustomerText(ctx.conversation.id, ctx.customerPhone, encabezado);
    await appendMessage(ctx.conversation.id, "assistant", encabezado, sentId, {
      authorKind: "bot", status: "sent", metadata: { oferta: null, piece: "saludo_con_medida" },
    });
  };
  /** Manda la lámina con las herramientas del vendedor; devuelve su cierre o null si se negó. */
  const mandarLamina = async (codes: string[]): Promise<string | null> => {
    try {
      const salida = JSON.parse(await preparar.execute({
        codes,
        nombre_cliente: ctx.customerName ?? "Cliente",
        // La del medio: equilibrio. Solo se entrega si el cliente la pide.
        recomendado: codes[Math.min(1, codes.length - 1)],
        motivo: "Equilibra precio y rendimiento para el uso diario",
        cantidad: null,
      })) as { mensaje_para_enviar?: string; error?: string };
      if (salida.error || !salida.mensaje_para_enviar) {
        console.log(`↩️ Primer mensaje con medida: la lámina no salió en la conv ${ctx.conversation.id} (${salida.error?.slice(0, 120)}); sigue el vendedor.`);
        return null;
      }
      return salida.mensaje_para_enviar;
    } catch (error) {
      console.error("❌ Primer mensaje con medida: falló la lámina; sigue el vendedor:", error);
      return null;
    }
  };
  const registrar = (salida: SalidaDelPrimerMensaje) =>
    logFunnelEvent(ctx.conversation.id, "respuesta_directa", { route: "primer_mensaje_con_medida", salida, medida })
      .catch(() => undefined);

  if (conStock.length) {
    const codes = tresParaLaLamina(conStock.map((i) => ({ code: i.code, precio: i.minimumPriceWithTax ?? 0 }))).map((i) => i.code);
    await mandarEncabezado(conSaludo(saludo, introDeOpciones(medida)));
    const cierre = await mandarLamina(codes);
    if (cierre === null) return null;
    console.log(`👋 Primer mensaje con medida ${medida} en la conv ${ctx.conversation.id}: lámina con ${codes.join(", ")}.`);
    await registrar("con_stock");
    // Con la lista y sus botones (Competimotor) el cierre ya es UNA pregunta.
    return politica.botonesDeOpciones
      ? { texto: cierre, salida: "con_stock", medida, textoFijo: false }
      : { texto: PREGUNTA_DEL_CARRO, salida: "con_stock", medida, textoFijo: true };
  }

  // Sin stock. Donde el dueño prohibió decir «no tengo», contesta el vendedor.
  if (politica.nuncaDecirNoHay) return null;

  const equivalentes = (encontrado[CAMPO_EQUIVALENTES] ?? []).filter((e) => findByCode(e.code)?.stock);
  const deAlLado = tallaDeAlLado(medida, equivalentes.map((e) => e.medida));
  const queCambia = deAlLado ? queCambiaConLaEquivalente(medida, deAlLado) : null;
  if (deAlLado && queCambia) {
    const codes = equivalentes
      .filter((e) => extractTireSizes(e.medida)[0] && formatTireSize(extractTireSizes(e.medida)[0]) === formatTireSize(extractTireSizes(deAlLado)[0]))
      .map((e) => e.code)
      .slice(0, 3);
    await mandarEncabezado(conSaludo(saludo, sinStockConTallaDeAlLado(medida, formatTireSize(extractTireSizes(deAlLado)[0]), queCambia)));
    const cierre = await mandarLamina(codes);
    if (cierre === null) return null;
    console.log(`👋 Primer mensaje con medida ${medida} sin stock en la conv ${ctx.conversation.id}: talla de al lado ${deAlLado}.`);
    await registrar("talla_de_al_lado");
    return { texto: PREGUNTA_DEL_CARRO_PARA_CONFIRMAR, salida: "talla_de_al_lado", medida, textoFijo: true };
  }

  console.log(`👋 Primer mensaje con medida ${medida} sin stock ni talla de al lado en la conv ${ctx.conversation.id}: se pregunta el carro.`);
  await registrar("sin_stock");
  return { texto: conSaludo(saludo, sinStockPreguntaElCarro(medida)), salida: "sin_stock", medida, textoFijo: true };
}

/**
 * Puro: las medidas completas que el catálogo tiene con ese ancho y ese perfil,
 * las de más stock primero (hasta `tope`), devueltas en orden de aro.
 */
export function candidatasDeLaMedidaIncompleta(
  incompleta: { ancho: number; perfil: number },
  catalogo: readonly { sizeLabel: string | null; stock: number }[],
  tope = 2,
): string[] {
  const stockPorMedida = new Map<string, { stock: number; aro: number }>();
  for (const item of catalogo) {
    if (item.stock <= 0) continue;
    const [size] = extractTireSizes(item.sizeLabel ?? "");
    if (!size || size.width !== incompleta.ancho || size.aspect !== incompleta.perfil) continue;
    const etiqueta = formatTireSize(size);
    const previo = stockPorMedida.get(etiqueta);
    stockPorMedida.set(etiqueta, { stock: (previo?.stock ?? 0) + item.stock, aro: size.rim });
  }
  return [...stockPorMedida.entries()]
    .sort((a, b) => b[1].stock - a[1].stock)
    .slice(0, tope)
    .sort((a, b) => a[1].aro - b[1].aro)
    .map(([etiqueta]) => etiqueta);
}

/**
 * «225 70» al abrir la conversación: se pregunta cuál de las medidas que sí hay
 * es la suya. Devuelve la pregunta (sin saludo) o null si el mensaje no es una
 * medida a medias.
 */
export async function tryMedidaMetricaIncompleta(
  ctx: { conversation: { id: number } },
  texto: string,
): Promise<string | null> {
  const incompleta = medidaMetricaIncompleta(texto);
  if (!incompleta) return null;
  await ensureCatalogReady();
  const candidatas = candidatasDeLaMedidaIncompleta(incompleta, catalogoParaPromociones().items);
  console.log(`📏 Medida a medias en la conv ${ctx.conversation.id} (${incompleta.ancho}/${incompleta.perfil}): se pregunta ${candidatas.join(" o ") || "el aro"}.`);
  await logFunnelEvent(ctx.conversation.id, "respuesta_directa", { route: "medida_metrica_incompleta" }).catch(() => undefined);
  return preguntaDeMedidaIncompleta(incompleta, candidatas);
}
