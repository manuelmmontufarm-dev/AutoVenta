/**
 * EL CARRIL DE AROS: quien pide aros (rines) lo atiende este agente, no el de
 * llantas (22-dic-2026, Competimotor y Mundillantas).
 *
 * Va aparte a propósito. El vendedor de llantas entiende «15» como una medida
 * de llanta, tiene veinte candados sobre medidas y pares, y su prompt está
 * medido: enseñarle otro producto lo empeoraba para lo que ya hace. Acá hay un
 * prompt corto, herramientas propias y, después del modelo, controles por
 * código (`controlesDeAros.ts`). Con `politica.vendeAros` apagado (Depot) este
 * archivo no corre nunca.
 *
 * Devuelve null = «esto no es de aros»: el turno sigue por el camino de siempre.
 */
import type { ChatCompletionMessageParam } from "openai/resources/chat/completions";
import { config } from "../../config.js";
import type { BloqueConBotones } from "../../domain/botones.js";
import { medidaDelAro, perforacionEnTexto, perforacionesDe, calcesDelVehiculo, todosLosArosDeVenta } from "../../domain/arosDeVenta.js";
import { preguntamosElDia, respondeAlDiaDeLaVisita } from "../../domain/customerCommitment.js";
import { preguntamosElLocal } from "../../domain/storeSelection.js";
import { getHistory, logAiRun } from "../../services/conversations.js";
import { nuevoClienteOpenAI } from "../openaiCliente.js";
import { esfuerzoDelVendedor, modeloCanary } from "../canary.js";
import { completarChat, marcaDelRespaldo, modeloQueAtendio, tokensEscritosEnCache, tokensEscritosEnCache1h } from "../chat.js";
import type { AgentContext } from "../tools.js";
import { correccionDeAros, montosDe, oraciones, quitarFrases, revisarTextoDeAros } from "./controlesDeAros.js";
import { ESTADO_VACIO, type EstadoDeAros } from "./estado.js";
import { avisarAsesorDeAros, herramientasDelCarril, type TrabajoDeAros } from "./herramientas.js";
import { promptDeAros } from "./prompt.js";

const RONDAS = 6;

export interface RespuestaDeAros {
  bloques: string[];
  estado: EstadoDeAros;
  /** Los botones de la lámina («1 · A15.1544»). Null = los de siempre (local, día) si tocan. */
  botones: BloqueConBotones | null;
}

/** Lo que el código ya sabe de la conversación, para que el modelo no lo vuelva a preguntar. */
function hechos(ctx: AgentContext, e: EstadoDeAros): string {
  const aro = (id: string) => todosLosArosDeVenta().find((a) => a.id === id);
  const calces = e.vehiculo ? perforacionesDe(calcesDelVehiculo(e.vehiculo, e.anio ?? null)) : [];
  return [
    `Hoy es ${new Date().toLocaleDateString("es-EC", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "America/Guayaquil" })}.`,
    ctx.customerName ? `Nombre en WhatsApp: ${ctx.customerName.slice(0, 40)}.` : null,
    e.vehiculo ? `Vehículo: ${e.vehiculo}${e.anio ? ` ${e.anio}` : ""}${calces.length ? ` (usa ${calces.map((p) => `${p.pernos}x${p.pcd}`).join(" o ")})` : ""}.` : "Vehículo: todavía no lo dijo.",
    e.mostrados.length
      ? `Última lámina que vio: ${e.mostrados.map((id, i) => { const a = aro(id); return a ? `${i + 1} = ${a.codigo} (${a.acabado}, ${medidaDelAro(a)}, ${perforacionEnTexto(a)})` : `${i + 1} = ya no está`; }).join("; ")}.`
      : "Todavía no ha visto modelos.",
    e.cotizado ? `Ya le enviaste la cotización ${e.numero ?? ""} del ${aro(e.cotizado)?.codigo ?? "aro"}. No la vuelvas a generar salvo que cambie de modelo, de servicio o quiera llantas.` : null,
  ].filter(Boolean).join("\n");
}

/** Sin asteriscos dobles, títulos ni guiones de lista: esto es WhatsApp. */
const limpiar = (t: string) => t.replace(/\*\*/g, "*").replace(/^#+\s*/gm, "").replace(/^\s*-{3,}\s*$/gm, "").replace(/\n{3,}/g, "\n\n").trim();

/** Con la pregunta del código detrás, la del modelo sobra. */
export function sinPreguntas(texto: string): string {
  return texto.split("\n").map((l) => oraciones(l).filter((o) => !/\?\W*$/.test(o)).join(" ")).join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

export async function atenderAros(ctx: AgentContext, texto: string, previo: EstadoDeAros): Promise<RespuestaDeAros | null> {
  const inicio = Date.now();
  const t: TrabajoDeAros = { estado: { ...ESTADO_VACIO, ...structuredClone(previo) }, bloques: [], cierre: null, botones: [], aviso: false, pasarALlantas: false };
  const historia = await getHistory(ctx.conversation.id, 24, ctx.recibidoHasta ?? null);
  const ultimoDelBot = [...historia].reverse().find((m) => m.role === "assistant")?.content ?? null;
  ctx.respondiendoAlDia = respondeAlDiaDeLaVisita({
    texto, preguntamosElDia: preguntamosElDia(ultimoDelBot), preguntamosElLocal: preguntamosElLocal(ultimoDelBot),
  });
  // Los montos que ya circularon en el chat se pueden repetir; los demás tienen que salir de una herramienta de este turno.
  const montos = new Set(historia.flatMap((m) => montosDe(m.content)));
  const mensajes: ChatCompletionMessageParam[] = [
    { role: "system", content: promptDeAros() },
    { role: "system", content: `<lo_que_ya_sabemos>\n${hechos(ctx, t.estado)}\n</lo_que_ya_sabemos>` },
    ...historia.map((m) => ({ role: m.role, content: m.content })),
  ];
  const ultimo = mensajes[mensajes.length - 1];
  if (ultimo.role !== "user") mensajes.push({ role: "user", content: texto });
  else if (!String(ultimo.content).includes(texto) && texto.includes("[")) ultimo.content = texto;

  const tools = herramientasDelCarril(ctx, t);
  const definiciones = tools.map(({ type, function: f }) => ({ type, function: f }));
  const openai = nuevoClienteOpenAI();
  let modelo = modeloCanary("vendedor", ctx.customerPhone, config.openai.model);
  const usadas: string[] = [];
  const uso = { inputTokens: 0, outputTokens: 0, cachedInputTokens: 0, cacheWriteTokens: 0, cacheWrite1hTokens: 0, iterations: 0 };
  const llamar = async (conHerramientas: boolean) => {
    const gpt5 = modelo.startsWith("gpt-5");
    const r = await completarChat(openai, {
      model: modelo, messages: mensajes, tools: definiciones, tool_choice: conHerramientas ? "auto" : "none", parallel_tool_calls: false,
      max_completion_tokens: config.openai.maxTokens,
      ...(gpt5 ? { reasoning_effort: "none" as const, verbosity: "low" as const } : {}),
    }, { esfuerzo: esfuerzoDelVendedor(modelo), cache: "vendedor" });
    modelo = modeloQueAtendio(r, modelo);
    const respaldo = marcaDelRespaldo(r);
    if (respaldo && !usadas.includes(respaldo)) usadas.push(respaldo);
    uso.inputTokens += r.usage?.prompt_tokens ?? 0;
    uso.outputTokens += r.usage?.completion_tokens ?? 0;
    uso.cachedInputTokens += r.usage?.prompt_tokens_details?.cached_tokens ?? 0;
    uso.cacheWriteTokens += tokensEscritosEnCache(r);
    uso.cacheWrite1hTokens += tokensEscritosEnCache1h(r);
    uso.iterations += 1;
    return r.choices[0]?.message;
  };
  const registrar = (error?: string) => logAiRun({
    conversationId: ctx.conversation.id, stage: ctx.conversation.stage, model: modelo, latencyMs: Date.now() - inicio, ...uso, route: "aros", tools: usadas, error,
  }).catch(() => undefined);

  let respuesta = "";
  let fallo: string | undefined;
  const yaEnviadas = new Set<string>();
  ctx.toolTrace = [];
  try {
    for (let ronda = 0; ronda < RONDAS; ronda += 1) {
      const m = await llamar(ronda < RONDAS - 1);
      if (!m) break;
      if (!m.tool_calls?.length) { respuesta = limpiar(m.content ?? ""); break; }
      mensajes.push(m);
      for (const llamada of m.tool_calls) {
        if (llamada.type !== "function") continue;
        const { name, arguments: crudo } = llamada.function;
        usadas.push(name);
        let resultado: string;
        // Una lámina y una cotización por turno: repetirla es mandarle la misma foto dos veces.
        if (yaEnviadas.has(name)) resultado = JSON.stringify({ error: "Eso ya salió en este turno. Escribe tu mensaje." });
        else {
          let args: unknown = {};
          try { args = JSON.parse(crudo || "{}"); } catch { /* execute contesta con el error de forma */ }
          resultado = (await tools.find((h) => h.function.name === name)?.execute(args)) ?? JSON.stringify({ error: "Esa herramienta no existe." });
          if (/"enviad[oa]":true/.test(resultado)) yaEnviadas.add(name);
        }
        for (const monto of montosDe(resultado)) montos.add(monto);
        ctx.toolTrace.push({ herramienta: name, argumentos: crudo, resultado: resultado.slice(0, 1500) });
        mensajes.push({ role: "tool", tool_call_id: llamada.id, content: resultado });
      }
      // Si ya le mandó una lámina, el turno es de aros aunque el modelo dude.
      if (t.pasarALlantas && !yaEnviadas.size) { void registrar(); return null; }
    }
    if (respuesta) {
      let problemas = revisarTextoDeAros(respuesta, montos, t.aviso);
      const reescribibles = problemas.filter((p) => p.tipo !== "aviso");
      if (reescribibles.length) {
        console.warn(`🛞 Conv ${ctx.conversation.id}: se reescribe el mensaje de aros (${reescribibles.map((p) => p.tipo).join(", ")}).`);
        mensajes.push({ role: "assistant", content: respuesta }, { role: "user", content: `[Nota interna, no es del cliente] ${correccionDeAros(reescribibles)}` });
        usadas.push(`correccion:${reescribibles[0].tipo}`);
        const m = await llamar(false).catch(() => undefined);
        if (m?.content) respuesta = limpiar(m.content);
        problemas = revisarTextoDeAros(respuesta, montos, t.aviso);
        respuesta = quitarFrases(respuesta, problemas.filter((p) => p.tipo !== "aviso").map((p) => p.frase));
      }
      // Dijo que avisó y no avisó: se avisa de verdad, que es lo que el cliente espera.
      if (problemas.some((p) => p.tipo === "aviso")) {
        await avisarAsesorDeAros(ctx, "Consulta de aros", texto.slice(0, 200), "Escribirle al cliente por este chat.", `pregunta:${ctx.recibidoHasta?.getTime() ?? inicio}`);
        t.aviso = true;
      }
    }
  } catch (error) {
    fallo = error instanceof Error ? error.message.slice(0, 300) : String(error);
    console.error(`❌ Carril de aros, conv ${ctx.conversation.id}:`, error);
  }

  if (t.cierre && respuesta) respuesta = sinPreguntas(respuesta);
  const bloques = [respuesta, ...t.bloques, t.cierre ?? ""].map((b) => b.trim()).filter(Boolean);
  if (!bloques.length) {
    // Ni modelo ni piezas: que un asesor lo atienda, avisado de verdad.
    ctx.turnoFallido = Boolean(fallo);
    await avisarAsesorDeAros(ctx, "Pregunta de aros sin contestar", texto.slice(0, 200), "Contestarle al cliente por este chat.", `sin-respuesta:${inicio}`).catch(() => undefined);
    bloques.push("Déjeme confirmar eso con un asesor y le escribe por aquí 🙌");
  }
  await registrar(fallo);
  const ultimoBloque = bloques[bloques.length - 1];
  return {
    bloques, estado: t.estado,
    botones: t.botones.length >= 2 && t.botones.length <= 3 && ultimoBloque === t.cierre
      ? { cuerpo: ultimoBloque, botones: t.botones.map((b) => ({ id: `opcion:${b.posicion}:c${ctx.conversation.current_cycle}`, titulo: b.titulo.slice(0, 20) })) }
      : null,
  };
}
