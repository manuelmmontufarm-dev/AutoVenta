/** Las herramientas del carril de aros. Todo dato, precio o aviso que sale al cliente nace acá. */
import { z } from "zod";
import { business } from "../../config.js";
import { sql } from "../../db/client.js";
import {
  arosDeVenta, aroPorCodigo, buscarArosDeVenta, calcesDelVehiculo, coloresPedidos, dolares, elegirParaLamina, INCLUYE_CON_SERVICIO,
  INCLUYE_SIN_SERVICIO, lineaDeOpcion, LLANTA_IDEAL_POR_ANCHO, llantaVaEnAro, medidaDelAro, perforacionEnTexto, perforacionesDe,
  precioDesde, precioEnTexto, servicioIncluido, type AroDeVenta, type CalceDeVehiculo, type FiltroDeAros,
} from "../../domain/arosDeVenta.js";
import type { CatalogItem } from "../../domain/catalog.js";
import { diametroExteriorMm, TOLERANCIA_DIAMETRO } from "../../domain/equivalencia.js";
import { lookupFitment } from "../../domain/fitment.js";
import { politica } from "../../negocio/politica.js";
import { findByCode, llantasParaVender } from "../../services/catalog.js";
import { appendMessage, logQuote, logQuoteArtifact, setStage, updateConversationFacts } from "../../services/conversations.js";
import { notifyAdvisor } from "../../services/advisorNotifications.js";
import { createBotAlert } from "../../services/followUps.js";
import { getPiecesConfig } from "../../services/settings.js";
import { buildQuote, type QuoteLine } from "../../services/quotePdf.js";
import { renderCotizacionDeAros, renderOpcionesDeAros } from "../../render/arosPiezas.js";
import { buildTools, defineTool, identidadDelChat, sendVisual, type AgentContext, type AgentTool } from "../tools.js";
import { comoLinea, lineaCotizada } from "../../services/piezasDeAros.js";
import type { EstadoDeAros } from "./estado.js";

/** Lo que el turno va dejando hecho; con esto el carril compone la respuesta. */
export interface TrabajoDeAros {
  estado: EstadoDeAros;
  /** Bloques fijos que salen detrás del texto del modelo. */
  bloques: string[];
  /** La pregunta con la que cierra el turno, si la pone el código. */
  cierre: string | null;
  botones: { posicion: number; titulo: string }[];
  aviso: boolean;
  pasarALlantas: boolean;
}

const fecha = () => new Date().toLocaleDateString("es-EC", { day: "2-digit", month: "2-digit", year: "numeric", timeZone: "America/Guayaquil" });
const J = JSON.stringify;

/** El aro como lo ve el modelo: todo lo que le pueden preguntar y nada que no esté confirmado. */
export function fichaParaElModelo(a: AroDeVenta) {
  const ideal = a.ancho ? LLANTA_IDEAL_POR_ANCHO[String(a.ancho)] : null;
  return {
    codigo: a.codigo, medida: medidaDelAro(a), huecos: perforacionEnTexto(a), et: a.et ?? "lo confirma el asesor", centro: a.cb ?? "lo confirma el asesor",
    acabado: a.acabado, precio: precioEnTexto(a), oferta: a.oferta, garantia: a.marca === "RW" ? "RW: 1 año por defecto de fábrica" : "la confirma el asesor",
    ...(ideal ? { llantas_que_mejor_le_van: `de ${ideal[0]} a ${ideal[1]} de ancho` } : {}),
    ...(a.nota ? { nota: a.nota } : {}), ...(a.condicion === "usado" ? { condicion: "USADO: dilo siempre" } : {}),
    ...(a.unidad === "aro" ? { unidad: "se vende de a UN aro, para emergencia" } : {}),
    ...(a.porConfirmar.length ? { por_confirmar_con_asesor: true } : {}),
  };
}

const posicionOCodigo = (ref: string, e: EstadoDeAros): AroDeVenta | null => {
  const n = /^\s*(?:la|el|opcion|opción|#)?\s*([1-4])\s*$/i.exec(ref);
  const id = n ? e.mostrados[Number(n[1]) - 1] : null;
  return id ? arosDeVenta().find((a) => a.id === id) ?? null : aroPorCodigo(ref);
};

export async function avisarAsesorDeAros(ctx: AgentContext, titulo: string, motivo: string, accion: string, clave: string): Promise<void> {
  const base = { conversationId: ctx.conversation.id, cycle: ctx.conversation.current_cycle };
  const dedupeKey = `${base.conversationId}:${base.cycle}:aros:${clave}`;
  await createBotAlert({ ...base, type: "caso_sin_resolver", priority: "high", summary: titulo, exactReason: motivo, suggestedAction: accion, dedupeKey });
  await notifyAdvisor({ ...base, eventType: "caso_sin_resolver", dedupeKey, title: titulo, reason: motivo, action: accion });
}

/**
 * Las alturas (diámetro exterior, mm) que el vehículo usa: la llanta que tiene hoy
 * y las de fábrica. Que una llanta entre en el ANCHO del aro no dice que entre en
 * el carro: en el simulador (22-dic) a un Kia Rio le salió una 215/75R15, 13 % más alta.
 */
export function alturasDelVehiculo(medidaDelCliente: string | null, vehiculo: string | null | undefined, anio: number | null | undefined): number[] {
  const marcas = vehiculo ? [...new Set(calcesDelVehiculo(vehiculo, anio ?? null).map((c) => c.marca))] : [];
  const deFabrica = marcas.flatMap((m) => lookupFitment(m, vehiculo!, anio)?.sizes ?? []);
  return [medidaDelCliente, ...deFabrica].map(diametroExteriorMm).filter((d): d is number => d !== null);
}

/** ±3 % de alguna altura del vehículo; las camionetas aguantan subir hasta 6 %. Sin altura conocida, un auto no pasa de 660 mm. */
export function respetaLaAltura(medida: string | null, a: AroDeVenta, alturas: readonly number[]): boolean {
  const d = diametroExteriorMm(medida);
  if (d === null) return false;
  if (!alturas.length) return a.tipo !== "auto" || d <= 660;
  return alturas.some((r) => d >= r * (1 - TOLERANCIA_DIAMETRO) && d <= r * (1 + (a.tipo === "auto" ? TOLERANCIA_DIAMETRO : 0.06)));
}

/** Llantas en stock que van en ese aro y en ese vehículo. Si ya se sabe la medida del cliente y es de ese número, primero esa. */
export function llantasParaAro(a: AroDeVenta, medidaDelCliente: string | null, items: readonly CatalogItem[], alturas: readonly number[] = []): CatalogItem[] {
  const ideal = a.ancho ? LLANTA_IDEAL_POR_ANCHO[String(a.ancho)] : null;
  const ancho = (i: CatalogItem) => Number(/(\d{3})\s*\//.exec(i.sizeLabel ?? "")?.[1] ?? 0);
  const plana = (s: string | null | undefined) => (s ?? "").replace(/[^0-9]/g, "").slice(0, 7);
  return items
    .filter((i) => (i.stock ?? 0) >= 4 && i.minimumPriceWithTax && llantaVaEnAro(i.sizeLabel ?? "", a) === true && respetaLaAltura(i.sizeLabel, a, alturas))
    .map((i) => ({
      i,
      p: (medidaDelCliente && plana(i.sizeLabel) === plana(medidaDelCliente) ? 0 : 10)
        + (ideal && ancho(i) >= ideal[0] && ancho(i) <= ideal[1] ? 0 : 5),
    }))
    .sort((x, y) => x.p - y.p || (x.i.minimumPriceWithTax ?? 0) - (y.i.minimumPriceWithTax ?? 0)).map((x) => x.i);
}

const calceEnTexto = (calces: readonly CalceDeVehiculo[]) => perforacionesDe(calces).map((p) => `${p.pernos}x${p.pcd}`).join(" o ");

export function herramientasDelCarril(ctx: AgentContext, t: TrabajoDeAros): AgentTool[] {
  const conv = ctx.conversation.id;

  const mostrar = defineTool({
    name: "mostrar_aros",
    description:
      "Envía al cliente la foto de hasta 4 modelos de aros con precio y escribe la lista numerada debajo. Úsala apenas sepas el número del aro o el vehículo, y cuando pida ver más, otro color, ofertas o algo más barato. Pasa todo lo que el cliente haya dicho en la conversación. Tú solo escribes una o dos frases cortas: la lista, los precios y la pregunta final los pone el sistema.",
    schema: z.object({
      vehiculo: z.string().nullable().default(null).describe("Marca y modelo como lo dijo: «Aveo family», «D-Max 4x4». Null si no lo dijo."),
      anio: z.number().int().min(1960).max(2030).nullable().default(null),
      diametros: z.array(z.number().int().min(12).max(24)).max(3).default([]).describe("El número del aro (13 a 20). Varios solo si pidió ver varios: «rin 14 y 15» = [14, 15]. Vacío si no lo dijo."),
      pernos: z.number().int().min(3).max(10).nullable().default(null).describe("Cuántos huecos tiene, si lo dijo."),
      pcd: z.number().nullable().default(null).describe("La manzana si la dijo: 100, 114.3, 139.7…"),
      color: z.string().nullable().default(null).describe("Color o acabado en palabras del cliente: «todo negro», «plateado»."),
      solo_ofertas: z.boolean().default(false),
      presupuesto_maximo: z.number().nullable().default(null),
      otros_modelos: z.boolean().default(false).describe("true si pide ver más o distintos a los que ya vio."),
    }),
    run: async (args) => {
      const yaVioOtra = t.estado.mostrados.length > 0;
      const numeros = args.diametros.length ? args.diametros : [];
      const a = { ...args, diametro: numeros.length === 1 ? numeros[0] : null };
      const vehiculo = a.vehiculo ?? t.estado.vehiculo ?? null;
      const anio = a.anio ?? t.estado.anio ?? null;
      const calces = vehiculo ? calcesDelVehiculo(vehiculo, anio) : [];
      const perforaciones = a.pernos ? [] : perforacionesDe(calces);
      const base: FiltroDeAros = {
        diametro: a.diametro, pernos: a.pernos, pcd: a.pcd, perforaciones, color: a.color, soloOferta: a.solo_ofertas,
        presupuestoMaximo: a.presupuesto_maximo, sinIds: a.otros_modelos ? t.estado.vistos : [],
      };
      // Se afloja de a un filtro y SIEMPRE se dice cuál. Los huecos no se aflojan: es lo que decide si entra.
      const intentos: Array<[string | null, FiltroDeAros]> = [
        [null, base],
        ["presupuesto", { ...base, presupuestoMaximo: null }],
        ["color", { ...base, presupuestoMaximo: null, color: null }],
        ["oferta", { ...base, presupuestoMaximo: null, color: null, soloOferta: false }],
        ["ya_los_vio", { ...base, presupuestoMaximo: null, color: null, soloOferta: false, sinIds: [] }],
        ["numero_del_aro", { ...base, presupuestoMaximo: null, color: null, soloOferta: false, diametro: null, sinIds: [] }],
      ];
      let aflojado: string | null = null;
      let hallados: AroDeVenta[] = [];
      for (const [que, f] of intentos) {
        hallados = buscarArosDeVenta(f).filter((x) => que === "numero_del_aro" || numeros.length < 2 || numeros.includes(x.diametro));
        if (hallados.length) { aflojado = que; break; }
      }
      // «Todo negro» y los que hay no tienen precio en la lista: se completa con negros que sí lo tienen.
      if (aflojado === null && a.color && !hallados.some((x) => precioDesde(x) !== null)) {
        const parecidos = coloresPedidos(a.color).flatMap((c) => buscarArosDeVenta({ ...base, color: c }))
          .filter((x) => precioDesde(x) !== null && !hallados.includes(x) && (numeros.length < 2 || numeros.includes(x.diametro)));
        if (parecidos.length) { hallados = [...new Set([...parecidos, ...hallados])]; aflojado = "color_exacto"; }
      }
      if (aflojado === "numero_del_aro" && numeros.length) {
        const lejos = (x: AroDeVenta) => Math.min(...numeros.map((n) => Math.abs(x.diametro - n)));
        hallados.sort((x, y) => lejos(x) - lejos(y));
        hallados = hallados.filter((x) => x.diametro === hallados[0].diametro);
      }
      Object.assign(t.estado, { vehiculo, anio, diametro: numeros[0] ?? t.estado.diametro ?? null, color: a.color ?? t.estado.color ?? null });
      if (vehiculo) await updateConversationFacts(conv, { vehicle: vehiculo, ...(anio ? { vehicleYear: anio } : {}) });
      const pedido = [vehiculo, anio, numeros.length ? `rin ${numeros.join(" y ")}` : null, a.pernos ? `${a.pernos} huecos` : null, a.pcd, a.color].filter(Boolean).join(", ");
      if (!hallados.length) {
        await avisarAsesorDeAros(ctx, "Busca aros que no están en la lista", `Pidió: ${pedido || "aros"}`, "Vea si se los puede conseguir y escríbale.", `conseguir:${pedido}`);
        t.aviso = true;
        return J({ enviado: false, regla: "Dile que para ese vehículo el asesor le busca opciones y que ya le avisaste (el aviso ya salió). No digas que no hay. Pregúntale qué color o estilo le gusta." });
      }
      // Varios números: dos de cada uno, para que vea los dos tamaños en la misma lámina.
      const elegidos = numeros.length > 1 && aflojado !== "numero_del_aro"
        ? numeros.flatMap((n) => elegirParaLamina(hallados.filter((x) => x.diametro === n), numeros.length === 2 ? 2 : 1))
        : elegirParaLamina(hallados, 3);
      const nombre = `Aros-${business.name.replace(/\s/g, "")}-${Date.now().toString(36)}.png`;
      const visual = await sendVisual(conv, ctx.customerPhone, async () => renderOpcionesDeAros({
        aros: elegidos, fecha: fecha(), identidad: await identidadDelChat(conv), piezas: await getPiecesConfig(),
        titulo: vehiculo && perforaciones.length ? `PARA SU ${vehiculo.toUpperCase()}`.slice(0, 34) : null,
      }), "Modelos de aros 🛞", nombre, "opciones de aros");
      t.estado.mostrados = elegidos.map((x) => x.id);
      t.estado.vistos = [...new Set([...t.estado.vistos, ...t.estado.mostrados])];
      await appendMessage(conv, "assistant", `Lámina de aros: ${elegidos.map((x) => x.codigo).join(", ")}`, visual.providerId, {
        type: "image", authorKind: "bot", status: visual.ok ? "sent" : "failed",
        metadata: { piece: "aros_opciones", filename: nombre, codigos: elegidos.map((x) => x.codigo), aros: t.estado, ...(visual.error ? { renderError: visual.error } : {}) },
      });
      await logQuoteArtifact({ conversationId: conv, kind: "options", products: elegidos.map(comoLinea), filename: nombre, providerId: visual.providerId });
      await setStage(conv, "medida_confirmada", { actor: "customer", reason: "Vio opciones de aros" }).catch(() => undefined);
      const variasMedidas = perforaciones.length > 1;
      const sinCalce = !a.pernos && !perforaciones.length;
      t.bloques = [elegidos.map((x, i) => lineaDeOpcion(x, i + 1)).join("\n\n")];
      t.botones = [];
      if (sinCalce) {
        t.cierre = vehiculo ? `¿De qué año es su ${vehiculo} y cuántos huecos tiene el aro? Así vemos cuál le va.` : "¿Para qué vehículo son? Dígame marca, modelo y año y le digo cuáles van con sus huecos 🚗";
      } else if (variasMedidas) {
        t.cierre = /d[\s-]?max/i.test(vehiculo ?? "")
          ? "¿Su D-Max es la nueva (2025 en adelante) o la anterior? Cambia la medida de los huecos."
          : `¿De qué año es su ${vehiculo}? Según el año cambia la medida de los huecos.`;
      } else if (elegidos.length === 1) {
        t.cierre = "¿Le preparo la cotización de este juego?";
      } else {
        const n = elegidos.map((_, i) => `la ${i + 1}`);
        const lista = `${n.slice(0, -1).join(", ")} o ${n[n.length - 1]}`;
        // Al que ya vio otra lámina no se le repite la misma pregunta palabra por palabra.
        t.cierre = yaVioOtra ? `¿Le gusta ${lista}? Con el número se lo cotizo.` : `¿Cuál le cotizo, ${lista}?`;
        t.botones = elegidos.map((x, i) => ({ posicion: i + 1, titulo: `${i + 1} · ${x.codigo}` }));
      }
      const baja = calces.some((c) => c.confianza === "baja");
      return J({
        enviado: true, imagen_salio: visual.ok, mostrados: elegidos.map(fichaParaElModelo), hay_mas_modelos: hallados.length > elegidos.length,
        ...(calces.length ? { huecos_de_su_vehiculo: calceEnTexto(calces), ...(baja ? { ojo: "Dato por confirmar: dilo como «normalmente usa»." } : {}) } : {}),
        ...(aflojado ? { no_se_pudo_cumplir: aflojado, dilo: "Cuéntale con naturalidad qué cambió frente a lo que pidió (sin decir «no hay»)." } : {}),
        regla: "La foto, la lista con precios y la pregunta final YA salen solas. Escribe solo una o dos frases que respondan lo que preguntó o digan por qué estos modelos. Sin precios, sin lista y sin pregunta.",
      });
    },
  });

  const consultar = defineTool({
    name: "datos_del_aro",
    description: "Todos los datos de un aro (medida, huecos, ET, centro, precio, garantía) para contestar una pregunta sin mandar nada. Acepta un código o la posición de la última lámina («2»).",
    schema: z.object({ aro: z.string() }),
    run: async ({ aro }) => {
      const x = posicionOCodigo(aro, t.estado);
      return x ? J(fichaParaElModelo(x)) : J({ error: "Ese código no está en la lista. Pregúntale cuál de los que vio le interesa, o usa mostrar_aros." });
    },
  });

  const llantas = defineTool({
    name: "llantas_para_aro",
    description: "Las llantas en stock que van en un aro, con precio por las 4, y si la llanta que el cliente YA TIENE sirve en ese aro. Úsala cuando quiera aros con llantas, pregunte qué llanta ponerle o si le sirven las suyas.",
    schema: z.object({ aro: z.string().describe("Código o posición de la lámina."), medida_del_cliente: z.string().nullable().default(null).describe("La medida de su llanta actual, ej. 185/65R14.") }),
    run: async ({ aro, medida_del_cliente }) => {
      const x = posicionOCodigo(aro, t.estado);
      if (!x) return J({ error: "No sé de qué aro habla. Pregúntale cuál de los modelos le gusta." });
      const [ficha] = await sql<{ tire_size: string | null }[]>`select tire_size from conversations where id=${conv}`;
      const medida = medida_del_cliente ?? ficha?.tire_size ?? null;
      const alturas = alturasDelVehiculo(medida, t.estado.vehiculo, t.estado.anio);
      const opciones = llantasParaAro(x, medida, llantasParaVender(), alturas).slice(0, 3);
      const sirve = medida ? llantaVaEnAro(medida, x) : null;
      if (!opciones.length) {
        await avisarAsesorDeAros(ctx, "Quiere aros con llantas", `Aro ${x.codigo} (${medidaDelAro(x)}) y llantas para ese aro.`, "Armarle el combo con la llanta que va en ese ancho.", `combo:${x.id}`);
        t.aviso = true;
      }
      return J({
        aro: x.codigo, medida_del_aro: medidaDelAro(x),
        ...(medida ? { su_llanta: medida, sirve_en_este_aro: sirve === null ? "lo confirma el asesor" : sirve ? "sí, por medida" : `no: ese aro de ${x.ancho ?? "?"} pulgadas pide otra llanta` } : {}),
        llantas_en_stock: opciones.map((i) => ({ codigo: i.code, llanta: `${i.brand} ${i.design} ${i.sizeLabel}`, precio_por_las_4: dolares(Math.round(i.minimumPriceWithTax! * 400) / 100) })),
        ...(precioDesde(x) !== null && opciones.length ? { totales_aros_mas_llantas: opciones.map((i) => ({ codigo: i.code, total: dolares(totalDelCombo(x, i)) })) } : {}),
        regla: !alturas.length && opciones.length
          ? "No sé qué altura de llanta usa su vehículo: da máximo 3 opciones con su total y dile que el asesor confirma que la medida sea la de su carro. Pregúntale qué medida usa hoy."
          : opciones.length
          ? "El total del combo ya incluye enllantaje, válvulas, tuercas, balanceo y alineación (van sin costo con las 4 llantas). Di máximo 3 opciones con su total y pregunta cuál le cotiza. Que la rueda no roce se comprueba en el local."
          : "El asesor le arma el combo; el aviso ya salió. Díselo.",
      });
    },
  });

  const cotizar = defineTool({
    name: "cotizar_aros",
    description: "Genera y ENVÍA la cotización formal (imagen con número) de un juego de aros, con o sin llantas. Úsala apenas el cliente elija un modelo o pida la cotización. Acepta el código o la posición de la última lámina.",
    schema: z.object({
      aro: z.string().describe("Código («A15.1544») o posición («2»)."),
      servicio: z.enum(["completo", "solo_aros"]).default("completo").describe("completo = con balanceo y alineación (lo normal). solo_aros si el cliente dijo que no los quiere."),
      codigo_de_llanta: z.string().nullable().default(null).describe("Código que devolvió llantas_para_aro, si quiere aros con llantas."),
      juegos: z.number().int().min(1).max(10).default(1),
    }),
    run: async ({ aro, servicio, codigo_de_llanta, juegos }) => {
      const x = posicionOCodigo(aro, t.estado);
      if (!x) return J({ error: "No sé cuál eligió. Pregúntale cuál de los modelos le cotizas." });
      if (precioDesde(x) === null) {
        await avisarAsesorDeAros(ctx, `Precio de aros ${x.codigo}`, `Quiere cotizar el juego ${x.codigo} (${medidaDelAro(x)}, ${perforacionEnTexto(x)}, ${x.acabado}). En la lista figura «preguntar».`,
          "Confirmar el precio y escribirle. Si lo carga en Herramientas → Aros, el bot ya lo cotiza solo.", `precio:${x.id}`);
        t.aviso = true;
        t.estado.cotizado = null;
        return J({ enviada: false, regla: `El precio de ${x.codigo} lo da el asesor y el aviso YA salió. Dile que el asesor le confirma el precio por aquí en un momento, y ofrécele mientras tanto uno parecido con precio.` });
      }
      const llanta = codigo_de_llanta ? findByCode(codigo_de_llanta) ?? null : null;
      const [deLaFicha] = codigo_de_llanta ? await sql<{ tire_size: string | null }[]>`select tire_size from conversations where id=${conv}` : [];
      const altura = alturasDelVehiculo(deLaFicha?.tire_size ?? null, t.estado.vehiculo, t.estado.anio);
      if (codigo_de_llanta && (!llanta || llantaVaEnAro(llanta.sizeLabel ?? "", x) !== true || !respetaLaAltura(llanta.sizeLabel, x, altura))) {
        return J({ error: "Esa llanta no va en ese aro. Usa llantas_para_aro y ofrécele una de esas." });
      }
      // Con las 4 llantas el balanceo y la alineación van sin costo (política del negocio): los aros entran al precio de solo aros.
      const completo = servicio === "completo" || Boolean(llanta);
      const precioAros = llanta ? precioDesde(x)! : completo ? x.precioConServicio ?? x.precioSinServicio! : x.precioSinServicio ?? x.precioConServicio!;
      const lineas: QuoteLine[] = [lineaCotizada(x, juegos, precioAros, completo)];
      if (llanta) {
        const unit = llanta.minimumPriceWithTax!;
        lineas.push({ code: llanta.code, description: `${llanta.brand} ${llanta.design} ${llanta.sizeLabel}`, brand: llanta.brand, design: llanta.design, sizeLabel: llanta.sizeLabel,
          quantity: 4 * juegos, unitPrice: unit / (1 + business.taxRate), salePriceWithTax: unit, listPriceWithTax: unit, availability: llanta.availability, imageUrl: llanta.imageUrl ?? null });
      }
      const quote = buildQuote(lineas, ctx.customerName ?? "Cliente", ctx.customerPhone);
      const venta = `AV-${quote.number.replace(/^COT-/, "")}`;
      const incluye = completo ? INCLUYE_CON_SERVICIO : INCLUYE_SIN_SERVICIO;
      const nombre = `Cotizacion-${business.name.replace(/\s/g, "")}-${quote.number}.png`;
      const visual = await sendVisual(conv, ctx.customerPhone, async () => renderCotizacionDeAros({
        aro: x, juegos, numero: quote.number, fecha: fecha(), total: quote.total, precioAros: precioAros * juegos, incluye: x.unidad === "aro" ? [] : incluye,
        llanta: llanta ? { item: llanta, cantidad: 4 * juegos, total: Math.round(llanta.minimumPriceWithTax! * 400 * juegos) / 100 } : null,
        identidad: await identidadDelChat(conv), piezas: await getPiecesConfig(), vehiculo: t.estado.vehiculo ?? null,
      }), "Cotización lista 🛞", nombre, `cotización ${quote.number}`);
      Object.assign(t.estado, { cotizado: x.id, llanta: llanta?.code ?? null, numero: quote.number });
      await appendMessage(conv, "assistant", `Cotización ${quote.number} enviada por $${quote.total.toFixed(2)}`, visual.providerId, {
        type: "image", authorKind: "bot", status: visual.ok ? "sent" : "failed",
        metadata: { piece: "quote", filename: nombre, quoteNumber: quote.number, preciosMostrados: [precioAros, quote.total], aros: t.estado, ...(visual.error ? { renderError: visual.error } : {}) },
      });
      const quoteId = await logQuote(conv, quote.lines, quote.subtotal, quote.tax, quote.total, quote.number, venta);
      await logQuoteArtifact({ conversationId: conv, quoteId, kind: "quote", products: quote.lines, filename: nombre, providerId: visual.providerId });
      await setStage(conv, "cotizacion_enviada", { actor: "customer", reason: "Cliente eligió un juego de aros" });
      const que = `${juegos > 1 ? `${juegos} juegos de` : x.unidad === "aro" ? "1 aro" : "Juego de 4 aros"} ${x.codigo} ${medidaDelAro(x)} ${perforacionEnTexto(x)}${llanta ? ` + ${4 * juegos} × ${llanta.brand} ${llanta.design} ${llanta.sizeLabel}` : ""}`;
      const base = { conversationId: conv, cycle: ctx.conversation.current_cycle, dedupeKey: `${conv}:${ctx.conversation.current_cycle}:quote_created:${quote.number}` };
      const dudas = x.porConfirmar.length ? ` OJO, por confirmar: ${x.porConfirmar.join("; ")}.` : "";
      const accion = `Confirmar que el juego esté en bodega y que calce en ${t.estado.vehiculo ?? "su vehículo"} antes de que venga.${dudas}`;
      await createBotAlert({ ...base, type: "quote_created", priority: "medium", summary: `Nueva cotización de aros ${quote.number} por $${quote.total.toFixed(2)}`, exactReason: que, suggestedAction: accion });
      await notifyAdvisor({ ...base, eventType: "quote_created", title: `Nueva cotización de AROS ${quote.number}`, reason: que, action: accion,
        details: [`💵 Total: $${quote.total.toFixed(2)}`, `🔖 Número de venta: ${venta}`, t.estado.vehiculo ? `🚗 ${t.estado.vehiculo}${t.estado.anio ? ` ${t.estado.anio}` : ""}` : ""] });
      const alterna = !llanta && !servicioIncluido(x) && x.precioSinServicio !== null && x.precioConServicio !== null
        ? completo ? `Si solo quiere los aros instalados, sin balanceo ni alineación, queda en ${dolares(x.precioSinServicio * juegos)}.` : `Con balanceo y alineación queda en ${dolares(x.precioConServicio * juegos)}.`
        : null;
      const cierre = await cierreDeVisita(ctx);
      t.bloques = [[
        `*Cotización ${quote.number}*`, `${que}${x.condicion === "usado" ? " (usados)" : ""}`, x.unidad === "juego" ? `Incluye: ${incluye.join(", ")}.` : null,
        `*Total: ${dolares(quote.total)}*`, alterna, x.nota,
      ].filter(Boolean).join("\n"), ...cierre.bloques];
      t.cierre = cierre.pregunta;
      t.botones = [];
      return J({ enviada: true, numero: quote.number, total: dolares(quote.total), imagen_salio: visual.ok,
        regla: "La cotización, su detalle y la pregunta del día YA salen solos y el asesor ya fue avisado. Escribe solo una frase breve (o contesta lo que haya preguntado), sin repetir precios y sin pregunta. No hables del local ni del envío: eso también sale solo." });
    },
  });

  const reenviar = defineTool({
    name: "reenviar_cotizacion",
    description: "Vuelve a mandar la imagen de la última cotización, sin cambiarla. Úsala si pide que se la mande otra vez o dice que no le llegó.",
    schema: z.object({}),
    run: async () => {
      const { resendLatestQuoteImage } = await import("../../services/directSalesRoutes.js");
      const texto = await resendLatestQuoteImage(conv, ctx.customerPhone).catch(() => null);
      return J(texto ? { enviada: true, regla: "Ya salió. Díselo en una frase." } : { enviada: false, regla: "No se pudo reenviar: usa cotizar_aros con el mismo aro." });
    },
  });

  const avisar = defineTool({
    name: "avisar_asesor",
    description: "Avisa de verdad a un asesor para que le escriba al cliente. Úsala para: precio de un aro sin precio, confirmar calce o ET, descuento, garantía, conseguir otro modelo, aros usados en parte de pago, reparación, costo de envío.",
    schema: z.object({ motivo: z.string().min(4).max(200).describe("Qué necesita, con el código del aro y el vehículo si se saben.") }),
    run: async ({ motivo }) => {
      await avisarAsesorDeAros(ctx, "Consulta de aros", motivo, "Escribirle al cliente por este chat.", motivo.toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 60));
      t.aviso = true;
      return J({ avisado: true, regla: "Dile que el asesor le escribe por aquí. No prometas en cuánto tiempo." });
    },
  });

  const pasar = defineTool({
    name: "pasar_a_llantas",
    description: "El cliente en realidad busca LLANTAS (no aros), o ya terminó con los aros y ahora pregunta por llantas para otra cosa. Devuelve el chat al vendedor de llantas, que contesta este mismo mensaje.",
    schema: z.object({}),
    run: async () => { t.pasarALlantas = true; return J({ ok: true }); },
  });

  const compartidas = new Set(["agendar_visita", "ubicacion_locales", "local_mas_cercano"]);
  return [mostrar, consultar, llantas, cotizar, reenviar, avisar, pasar,
    ...(buildTools(ctx) as AgentTool[]).filter((h) => compartidas.has(h.function.name))];
}

export function totalDelCombo(x: AroDeVenta, i: CatalogItem): number {
  return Math.round((precioDesde(x)! + i.minimumPriceWithTax! * 4) * 100) / 100;
}

/** El cierre después de cotizar: dónde queda y qué día viene (o, si no viene, que el asesor coordina). */
async function cierreDeVisita(ctx: AgentContext): Promise<{ bloques: string[]; pregunta: string | null }> {
  const { porQueNoPasaPorElLocal } = await import("../../services/dondeEstaElCliente.js");
  const { buildStoreChoiceBlocks, preguntaHoyOCita } = await import("../../services/quoteMessages.js");
  const motivo = await porQueNoPasaPorElLocal(ctx.conversation.id, ctx.conversation.current_cycle, ctx.currentUserText);
  if (motivo) {
    return { bloques: [politica.envioAlClienteDeOtraCiudad?.replace("las llantas", "los aros") ?? "El asesor le coordina el pago y el envío por aquí."], pregunta: "¿A qué dirección se los enviaríamos? Con eso el asesor le confirma el costo del envío." };
  }
  const [ficha] = await sql<{ nearest_store: string | null }[]>`select nearest_store from conversations where id=${ctx.conversation.id}`;
  const c = buildStoreChoiceBlocks();
  const ubicaciones = c.ubicaciones.replace(/a verlas y probarlas en su veh[ií]culo/, "a verlos y comprobamos que calcen en su vehículo");
  return ficha?.nearest_store ? { bloques: [], pregunta: preguntaHoyOCita(new Date()) } : { bloques: [ubicaciones], pregunta: c.pregunta };
}
