/**
 * ELEGIR ES COTIZAR — Y LA COTIZACIÓN SALE DE AQUÍ, NO DEL MODELO.
 *
 * Conv 3 de Manuel, 7-sep-2026, y su réplica en el simulador ese mismo día:
 * con la lámina en pantalla, «deme la premium», «cotizeme la winrun», «deme
 * la r380» y el «1» del menú recibieron la orden determinística de llamar
 * generar_cotizacion con el código exacto… y el modelo igual buscó de nuevo,
 * reenvió una lámina de Winrun o pidió «la medida exacta». Es la misma
 * lección de `recotizar.ts`: lo que tiene que pasar sí o sí no se le pide al
 * modelo. Cuando el cliente señala una llanta de la última lámina —por
 * número, escalón, marca o modelo—, la cotización se genera acá con la MISMA
 * herramienta del agente (precio Interbot, descuento, stock corto, alerta y
 * artefacto salen de un solo lugar), y el agente no corre.
 *
 * Lo que NO hace: cotizar con la medida deducida por el VEHÍCULO (regla del
 * 1-sep, conv 13862) — ahí sigue el agente, que pide la medida. Con el aro
 * dado por el cliente sí se cotiza: cada opción de la lámina lleva su medida.
 *
 * Si la herramienta se niega (stock, otra medida, equivalente sin su sí), la
 * pregunta que ella misma propone («¿Le cotizo la X en MEDIDA?») sale tal
 * cual; si no propone ninguna, sigue el agente, que sabe explicar el motivo.
 */
import { anotarExposicion } from "./neumoPlan.js";
import { sql } from "../db/client.js";
import { buildTools, type AgentContext } from "../agent/tools.js";
import { getAgentSalesFacts } from "../agent/agent.js";
import { cantidadValidaDeLaFicha, conLaCantidadDicha } from "../domain/cantidadGrande.js";
import { type OpcionDeVitrina } from "../domain/eleccionDeVitrina.js";
import { mencionaVehiculo } from "../domain/vehiculoEnTexto.js";
import { cantidadDelTexto } from "../domain/salesIntent.js";
import { confirmacionDeLaOpcion } from "../domain/listaDeOpciones.js";
import { decirPrecioDeLaLinea, precioDelProducto } from "../domain/promocionDeTemporada.js";
import { cantidadDelCliente, lineaCotizadaDe } from "./lineasConPromo.js";
import { politica } from "../negocio/politica.js";
import { findByCode } from "./catalog.js";
import { buildStoreLinksBlockOnce } from "./storeLinks.js";
import { buildBenefitsBlockOnce } from "./benefits.js";
import { efectivoDeLaLlanta } from "../domain/preciosPorPago.js";
import { preguntamosElLocal } from "../domain/storeSelection.js";
import { composeBlocks, invitacionConMapas } from "./quoteMessages.js";
import { porQueNoPasaPorElLocal } from "./dondeEstaElCliente.js";
import { cierreSinVisita } from "../domain/compraADistancia.js";
import { logFunnelEvent, updateConversationFacts } from "./conversations.js";
import {
  codigoDeLoOfrecido, menuDeCotizarAbierto, ofertaDeCotizacionAceptada,
} from "../domain/ofertaAceptada.js";
import { ultimoTurnoDelBot } from "../domain/cotizarLaUnica.js";
import { aceptaLaOferta, opcionesDelMenuAbierto, siConPedidoDeFoto, type OfertaDeCotizar } from "../domain/ofertaVigente.js";
import { leerOfertaVigente } from "./ofertaVigente.js";
import { soloLoDelTurno } from "../pipeline/corteDelTurno.js";

export interface CotizarLoElegidoContext {
  conversation: AgentContext["conversation"];
  customerPhone: string;
  customerName?: string;
  previousOutbound: string | null;
  mensajeCitado?: string | null;
  /** Dónde anotar la oferta que este camino hace (se guarda como hecho al enviar). */
  registro?: Pick<AgentContext, "ofertaDelTurno" | "toolTrace" | "fotoDelProducto">;
}

// LA DECISIÓN DE «QUÉ ELIGIÓ EL CLIENTE» vive en `domain/eleccionDelCliente.ts`
// (dueño único, puro). Se reexporta para los que ya la importaban de acá.
import { loQueEligio, type Escalones, type OpcionListada } from "../domain/eleccionDelCliente.js";
import { huellaDeLaFoto, lineaDeLaFoto, nombreParaLaFoto, type FotoDelProducto } from "../domain/fotoDelProducto.js";
import { cargarFotoPropia } from "./fotoDelProducto.js";
export { loQueEligio };

/**
 * ¿HAY QUE CONFIRMAR LA MEDIDA ANTES DE FIRMAR?
 *
 * Devuelve la medida que hay que confirmar, o `null` si se puede cotizar
 * derecho.
 *
 * Conv 18684 (10-sep-2026). El cliente escribió «para un nissan Qashqai 2020
 * rin 17», pidió deportivas, la lámina salió con tres medidas distintas del
 * aro 17 y él contestó «Falken por favor el juego 4 llantas». Se firmó una
 * cotización de 4 × 215/45R17 por $642.24. La medida de fábrica de ese carro es
 * 225/60R17 — él lo dijo dos minutos después: «pero si le entran a las medidas
 * originales».
 *
 * Lo que el cliente eligió ahí fue una MARCA, no una medida: con tres medidas
 * en pantalla, «la Falken» no distingue ninguna. Y había un carro sobre la
 * mesa, o sea una medida de fábrica concreta que el bot nunca comprobó.
 *
 * Las tres condiciones tienen que darse juntas, porque cada una sola describe
 * un caso que ya funciona bien:
 *
 *  · Con la medida escrita por el cliente no hay nada que confirmar.
 *  · Con una sola medida en pantalla, elegir SÍ dice cuál es.
 *  · Sin carro en la ficha —el «rin 14» del 7-sep que Manuel aprobó— el
 *    cliente dio un aro y nada más, y cualquier medida de ese aro es la
 *    apuesta que él acepta al elegir. Ahí se firma, como pidió.
 */
export function medidaPorConfirmarAntesDeCotizar(input: {
  vitrina: readonly OpcionDeVitrina[];
  codigoElegido: string;
  medidaConfirmadaPorCliente: boolean;
  /**
   * El carro, de la ficha O de lo que el cliente escribió en este ciclo. Las
   * dos puertas hacen falta: `vehicle` solo se guarda cuando corre
   * `fitment_vehiculo`, y el caso del 18684 entró por la ruta del aro, así que
   * el Qashqai vivía únicamente en el texto del cliente.
   */
  vehiculo: string | null;
}): string | null {
  if (input.medidaConfirmadaPorCliente) return null;
  if (!input.vehiculo) return null;
  const medidas = new Set(input.vitrina.map((o) => o.medida).filter((m): m is string => Boolean(m)));
  if (medidas.size <= 1) return null;
  const elegida = input.vitrina.find((o) => o.codigo === input.codigoElegido)?.medida ?? null;
  return elegida;
}

/**
 * LA CONFIRMACIÓN PIDE LEER EL COSTADO, NO DECIR QUE SÍ.
 *
 * 12-sep (conv 3, 17:39), Qashqai 2020 rin 17: «¿Su llanta dice 215/40R17?».
 * Un Qashqai no usa perfil 40, y una pregunta de sí o no sobre la medida de la
 * lámina invita a contestar «sí» sin mirar. Se dice de qué medida es la que
 * eligió, porque es un dato, y se pregunta qué dice SU llanta.
 */
export function preguntaDeMedidaPorConfirmar(input: { nombre: string; medida: string }): string {
  return `Para no cotizarle una medida que no es la suya: la *${input.nombre}* que eligió viene en *${input.medida}*, y en ese aro hay varias medidas.`
    + "\n---\n¿Qué medida dice en el costado de su llanta? Con ese dato le armo la cotización. 🤝";
}

/**
 * «4 llantas *$400.20* en efectivo o transferencia · $441.60 con tarjeta»: el
 * precio de la cotización dicho igual que la línea de la lista de Santo Domingo.
 * Null si falta uno de los dos o el efectivo no es más bajo (va un solo precio).
 */
export function precioConDosPrecios(input: { tarjeta: number; efectivo: number; cantidad: number }): string | null {
  const { tarjeta, efectivo } = input;
  const c = Number.isInteger(input.cantidad) && input.cantidad >= 1 ? input.cantidad : 4;
  if (!(tarjeta > 0) || !(efectivo > 0) || efectivo >= tarjeta) return null;
  const total = (v: number) => "$" + (Math.round(v * c * 100) / 100).toFixed(2);
  const cuantas = c > 1 ? `${c} llantas ` : "";
  return `${cuantas}*${total(efectivo)}* en efectivo o transferencia · ${total(tarjeta)} con tarjeta`;
}

export async function tryCotizarLoElegido(ctx: CotizarLoElegidoContext, texto: string): Promise<string | null> {
  const [pieza] = await sql<{ metadata: Record<string, unknown> | null }[]>`
    select metadata from messages
    where conversation_id=${ctx.conversation.id} and cycle=${ctx.conversation.current_cycle}
      and metadata->>'piece'='options'
    order by created_at desc limit 1
  `;
  const codigos = Array.isArray(pieza?.metadata?.codes) ? pieza.metadata.codes.map(String) : [];
  if (!codigos.length) return null;
  const vitrina: OpcionDeVitrina[] = codigos
    .map((c) => findByCode(c))
    .filter((p): p is NonNullable<typeof p> => Boolean(p))
    .map((p) => ({ codigo: p.code, marca: p.brand ?? "", diseno: p.design ?? "", medida: p.sizeLabel ?? null }));
  const escalones = (pieza?.metadata?.escalones ?? null) as Escalones | null;
  // QUÉ SE OFRECIÓ SE LEE DEL HECHO guardado al enviar la oferta (regla del
  // 20-oct, `domain/ofertaVigente.ts`), no del texto del bot.
  // EL SÍ A LA OFERTA DE UNA LLANTA COTIZA ESA LLANTA (auditoría 19-oct,
  // familia 1): «Si, por favor» a «…FALKEN WILDPEAK A/T TRAIL… ¿Se la cotizo?»
  // firma la Falken, aquí, sin que el modelo vuelva a buscar (chat 29029).
  const leida = await leerOfertaVigente(ctx.conversation.id, ctx.conversation.current_cycle);
  let menuAbierto: number;
  let ofrecido: string | null;
  if (leida.fuente === "hecho") {
    menuAbierto = opcionesDelMenuAbierto(leida);
    ofrecido = aceptaLaOferta(leida, texto) ? leida.oferta?.codigo ?? null : null;
  } else {
    // Respaldo para hilos anteriores al deploy: la lectura vieja del texto.
    const recientes = await sql<{ role: string; content: string | null }[]>`
      select role, content from messages
      where conversation_id=${ctx.conversation.id} and cycle=${ctx.conversation.current_cycle} ${soloLoDelTurno()}
      order by created_at desc, id desc limit 16
    `;
    const enOrden = [...recientes].reverse();
    menuAbierto = menuDeCotizarAbierto(enOrden);
    while (enOrden.length > 1 && enOrden.at(-1)?.role === "user" && enOrden.at(-2)?.role === "user") enOrden.pop();
    const turnoDelBot = ultimoTurnoDelBot(enOrden);
    ofrecido = ofertaDeCotizacionAceptada(ctx.previousOutbound, texto, turnoDelBot)
      ? codigoDeLoOfrecido(turnoDelBot, vitrina)
      : null;
  }
  const [ultimaCotizada] = await sql<{ marca: string | null }[]>`
    select items->0->>'brand' as marca from quotes
    where conversation_id=${ctx.conversation.id} and cycle=${ctx.conversation.current_cycle}
    order by created_at desc, id desc limit 1
  `;
  const listaVista = Array.isArray(pieza?.metadata?.lista) ? (pieza.metadata.lista as OpcionListada[]) : null;
  const elegido = loQueEligio(
    texto, ctx.previousOutbound, ctx.mensajeCitado, vitrina, escalones, menuAbierto, ultimaCotizada?.marca ?? null, listaVista,
  )
    ?? (ofrecido ? { codigo: ofrecido, etiqueta: null } : null);
  // «Si y foto de la llanta» (Competimotor, chat 2979; Manuel, 10-dic-2026): el sí
  // cotiza la llanta del HECHO de la oferta y además sale la foto real de ESA
  // llanta, después del texto (index.ts). Ver domain/fotoDelProducto.ts.
  let fotoPedida = false;
  if (ofrecido && elegido && "codigo" in elegido && elegido.codigo === ofrecido) {
    fotoPedida = leida.oferta?.clase === "una" && siConPedidoDeFoto(texto);
    // Depot sigue como hoy: el sí con pedido de foto lo atiende el agente.
    if (fotoPedida && !politica.casosSueltosF06) {
      console.log(`📷 Sí a la oferta con pedido de foto en la conv ${ctx.conversation.id}: lo atiende el agente (autorizado a cotizar ${ofrecido}).`);
      return null;
    }
    console.log(`✅ Sí a la oferta de una llanta en la conv ${ctx.conversation.id}: se cotiza ${ofrecido}${fotoPedida ? " y se manda su foto" : ""}.`);
  }
  if (!elegido) return null;
  if ("respuesta" in elegido) return elegido.respuesta;
  if ("pregunta" in elegido && elegido.menuSinElegir) {
    console.log(`🔢 Menú sin elegir en la conv ${ctx.conversation.id}: «${texto.slice(0, 40)}» no dice cuál; se pregunta.`);
    if (elegido.cantidad) await updateConversationFacts(ctx.conversation.id, { selectedQuantity: elegido.cantidad });
    if (ctx.registro) {
      ctx.registro.ofertaDelTurno = {
        tipo: "oferta_de_cotizar", clase: "menu", opciones: menuAbierto, sinElegir: true,
        ...(elegido.cantidad ? { cantidad: elegido.cantidad } : {}),
      };
    }
    await logFunnelEvent(ctx.conversation.id, "respuesta_directa", { route: "menu_sin_elegir" }).catch(() => undefined);
    return elegido.pregunta;
  }
  if ("pregunta" in elegido) {
    console.log(`🔎 Señaló una llanta con dos medidas en la conv ${ctx.conversation.id}: se pregunta cuál.`);
    return elegido.pregunta;
  }
  // La medida deducida por el vehículo no se firma (1-sep): sigue el agente.
  const facts = await getAgentSalesFacts(ctx.conversation.id);
  if (facts.medidaConfirmadaPorCliente === false && !facts.aroDelCliente) return null;

  // Con un carro sobre la mesa y varias medidas en pantalla, elegir es elegir
  // una MARCA: antes de firmar se confirma la medida en una línea (conv 18684).
  const entrantes = await sql<{ content: string }[]>`
    select content from messages
    where conversation_id=${ctx.conversation.id} and cycle=${ctx.conversation.current_cycle}
      and direction='inbound' ${soloLoDelTurno()}
    order by created_at desc limit 12
  `;
  const carroEnElTexto = [texto, ...entrantes.map((m) => m.content)].find((t) => mencionaVehiculo(t)) ?? null;
  const porConfirmar = medidaPorConfirmarAntesDeCotizar({
    vitrina,
    codigoElegido: elegido.codigo,
    medidaConfirmadaPorCliente: facts.medidaConfirmadaPorCliente !== false,
    vehiculo: facts.vehicle ?? carroEnElTexto,
  });
  if (porConfirmar) {
    const cual = vitrina.find((o) => o.codigo === elegido.codigo);
    const nombre = cual ? `${cual.marca} ${cual.diseno}`.trim() : "esa";
    console.log(`🛑 Varias medidas en pantalla y un carro en la ficha (conv ${ctx.conversation.id}): se confirma ${porConfirmar} antes de cotizar.`);
    return preguntaDeMedidaPorConfirmar({ nombre, medida: porConfirmar });
  }

  const producto = findByCode(elegido.codigo);
  if (!producto) return null;
  // El número que eligió el escalón no es una cantidad (chat 18134).
  // La cantidad la dice el CLIENTE: este mensaje, la ficha o —con la ficha vacía— lo que dijo antes
  // en el ciclo (40137: «tres llantas» junto a la medida, el agente respondió sin `preparar_opciones`
  // y la ficha quedó en NULL; «La 2» cotizaba 4 después de que el bot dijo 3). Un lector, el de
  // `cantidadDelCliente`, que ya ignora el «2» que contesta un menú.
  const delTexto = cantidadDelTexto(texto, ctx.previousOutbound, ctx.mensajeCitado);
  const lecturaDelCliente = delTexto !== null ? null : await cantidadDelCliente(ctx.conversation.id, texto, ctx.mensajeCitado);
  // Solo lo que el cliente dijo en ESTE turno o después de la última pieza se vuelve a escribir en la
  // ficha; el valor de la ficha misma no se copia, ni un valor del historial viejo (que el lector ya
  // no deja ganarle a la ficha).
  const dichaPorElCliente = delTexto ?? (lecturaDelCliente && (lecturaDelCliente.origen === "turno" || lecturaDelCliente.origen === "historial") ? lecturaDelCliente.cantidad : null);
  // La cantidad que la OFERTA nombró («¿Le cotizo 8 llantas…?», chat 2605) manda
  // sobre la ficha cuando el cliente acepta esa oferta sin decir otra.
  const cantidadOfrecida = ofrecido && elegido.codigo === ofrecido && delTexto === null && leida.oferta?.clase === "una"
    ? leida.oferta.cantidad ?? null
    : null;
  const cantidad = dichaPorElCliente ?? cantidadOfrecida ?? lecturaDelCliente?.cantidad ?? 4;
  // Lo que el cliente dijo y la ficha no tenía (o tenía distinto) se registra: es el dato que el candado de la
  // cotización lee para saber que la cantidad fue declarada (y los demás lectores, después).
  if (dichaPorElCliente !== null && cantidadValidaDeLaFicha(facts.selectedQuantity) !== dichaPorElCliente) {
    await updateConversationFacts(ctx.conversation.id, { selectedQuantity: dichaPorElCliente });
  }
  const contextoDeHerramienta: AgentContext = {
    conversation: ctx.conversation,
    customerPhone: ctx.customerPhone,
    customerName: ctx.customerName,
    currentUserText: texto,
    mensajeCitado: ctx.mensajeCitado,
    // Elegir de la lámina ES la autorización (misma señal que el agente pone).
    aceptoCotizacion: true,
    recomendacionEntregada: true,
    descartaElTexto: true,
  };
  const tools = buildTools(contextoDeHerramienta);
  const tool = tools.find((t) => t.function.name === "generar_cotizacion");
  if (!tool) return null;
  let salida: { enviada?: boolean; error?: string; siguiente_paso?: string } & Record<string, unknown>;
  try {
    salida = JSON.parse(await tool.execute({ items: [{ code: producto.code, cantidad }], nombre_cliente: null }));
  } catch (error) {
    console.error("❌ Cotizar lo elegido falló; sigue el agente:", error);
    return null;
  }
  if (!salida.enviada || salida.error) {
    // La herramienta ya sabe qué preguntar («¿Le cotizo la X en MEDIDA?»):
    // esa pregunta sale sola, sin que el modelo la reescriba.
    const pregunta = /«([^»]*¿[^»]*cotizo[^»]*\?)»/i.exec(salida.siguiente_paso ?? "")?.[1];
    if (pregunta) {
      console.log(`🛑 Lo elegido necesita su sí en la conv ${ctx.conversation.id}: ${salida.error?.slice(0, 120)}`);
      // La herramienta declaró qué llanta pregunta (equivalente o marca): eso se guarda.
      if (ctx.registro && contextoDeHerramienta.ofertaDelTurno) ctx.registro.ofertaDelTurno = contextoDeHerramienta.ofertaDelTurno;
      return pregunta;
    }
    console.log(`↩️ Lo elegido no se pudo cotizar directo en la conv ${ctx.conversation.id} (${salida.error?.slice(0, 120)}); sigue el agente.`);
    return null;
  }
  console.log(`✅ Cotización directa de lo elegido en la conv ${ctx.conversation.id}: ${cantidad} × ${producto.code} (${producto.brand} ${producto.design})`);
  await logFunnelEvent(ctx.conversation.id, "respuesta_directa", { route: "cotizar_lo_elegido" }).catch(() => undefined);
  // El precio se dice como la cotización que ACABA de firmarse (se lee lo
  // guardado, no se recalcula con el catálogo en memoria): la cuenta si la línea
  // lleva Black Friday, el «c/u» firmado si no. Caso 39909 (7-nov): el borrador
  // decía «$188.69 c/u» —el precio de hoy— y la cotización era 2 × $251.59 + 2 × $100.64.
  const firmada = await lineaCotizadaDe(ctx.conversation.id, ctx.conversation.current_cycle, producto.code).catch(() => null);
  let precioDicho = firmada?.salePriceWithTax
    ? decirPrecioDeLaLinea(
        { hoyConIva: Number(firmada.salePriceWithTax), cantidad: Number(firmada.quantity) || cantidad, segunda: firmada.segundaLlanta ?? null },
        { negrita: true },
      )
    : producto.minimumPriceWithTax
      ? precioDelProducto(politica.promocionDeTemporada, producto, cantidad, { negrita: true }).texto
      : null;
  // DOS PRECIOS, COMO LA LISTA (Santo Domingo, `politica.ventaConDosPrecios`):
  // la ruta directa decía solo «$158.70 c/u» con tarjeta y el cliente había visto
  // efectivo y tarjeta (Sprint 1, auditoría 9-dic). El efectivo es el que la
  // lámina le mostró; si no está, el del catálogo. Depot no cambia.
  const cantidadFirmada = Number(firmada?.quantity) || cantidad;
  const dosPrecios = politica.ventaConDosPrecios === true && !firmada?.segundaLlanta
    ? precioConDosPrecios({
        tarjeta: Number(firmada?.salePriceWithTax) || Number(producto.minimumPriceWithTax) || 0,
        efectivo: Number(listaVista?.find((o) => o.codigo === producto.code)?.efectivo_con_iva)
          || efectivoDeLaLlanta(producto) || 0,
        cantidad: cantidadFirmada,
      })
    : null;
  if (dosPrecios) precioDicho = dosPrecios;
  const precio = precioDicho ? ` — ${precioDicho}` : "";
  // Sin visita (compra a distancia o fuera de Quito), ni mapas ni invitación:
  // la misma decisión que el cierre de generar_cotizacion.
  const sinVisita = await porQueNoPasaPorElLocal(ctx.conversation.id, ctx.conversation.current_cycle, texto);
  const mapas = sinVisita || preguntamosElLocal(ctx.previousOutbound) ? "" : await buildStoreLinksBlockOnce(ctx.conversation.id);
  // La cantidad que multiplica el total se NOMBRA cuando no es el juego (1, 2, 3 o más de 8):
  // la misma regla del aviso de `generar_cotizacion`. Esta ruta arma su propio texto y no lo
  // traía, así que el menú de UNA llanta se cotizaba sin decir «1 llanta» (chat 39519, 9-nov).
  const confirmacion = conLaCantidadDicha(
    elegido.posicion
      ? confirmacionDeLaOpcion(elegido.posicion, `${producto.brand} ${producto.design}`, precioDicho)
      : elegido.etiqueta
      ? `La opción ${elegido.etiqueta} es la *${producto.brand} ${producto.design}*${precio}. Le dejo la cotización 👍`
      : `Listo, le cotizo la *${producto.brand} ${producto.design}*${precio} 👍`,
    // La FIRMADA, no la pedida: el candado de `generar_cotizacion` puede haberla cambiado a 4.
    cantidadFirmada,
  );
  // EL INCLUYE VA CON LA COTIZACIÓN, una vez por ciclo (Santo Domingo,
  // `politica.encabezadoDelIncluye`): salió del turno de opciones en el Sprint 1
  // y esta ruta, por donde salen casi todas las cotizaciones de allá, no lo
  // escribía. Depot no lo lleva aquí (la pieza de la cotización ya lo muestra).
  const incluye = politica.encabezadoDelIncluye
    ? await buildBenefitsBlockOnce(
        ctx.conversation.id, ctx.conversation.current_cycle,
        { brands: [producto.brand], quantity: cantidadFirmada },
      ).catch(() => "")
    : "";
  let lineaFoto: string | null = null;
  if (fotoPedida) {
    const foto: FotoDelProducto = {
      codigo: producto.code,
      nombre: nombreParaLaFoto(producto),
      estado: (await cargarFotoPropia(producto)) ? "se_envia" : "sin_foto_propia",
    };
    lineaFoto = lineaDeLaFoto(foto);
    if (ctx.registro) {
      ctx.registro.toolTrace = [...(ctx.registro.toolTrace ?? []), huellaDeLaFoto(foto)];
      if (foto.estado === "se_envia") ctx.registro.fotoDelProducto = producto.code;
    }
    console.log(`📷 Conv ${ctx.conversation.id}: foto de ${producto.code} → ${foto.estado}.`);
  }
  if (mapas) await anotarExposicion("invitacion", ctx.conversation.id, ctx.customerPhone);
  return composeBlocks(
    confirmacion,
    lineaFoto,
    incluye || null,
    mapas ? invitacionConMapas(mapas) : null,
    ...(sinVisita ? cierreSinVisita(sinVisita) : []),
  );
}
