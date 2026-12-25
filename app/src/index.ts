/**
 * AutoVenta — bot de ventas de llantas por WhatsApp.
 * Punto de entrada: conecta webhook → pipeline → agente → WhatsApp.
 */
import { MARCADOR_DE_ARCHIVO, marcadorDeAudio, marcadorDeFoto } from "./domain/medioDelCliente.js";
import { sembrar4x3DeAjustes, sembrarDescuentoDeSiempre, sembrarPromocionDeLaPolitica, sembrarPromocionDeTemporada } from "./services/promociones.js";
import { business, config } from "./config.js";
import { validarCanaryAlArrancar } from "./agent/canary.js";
import { recuperarFrenoDelLaboratorio } from "./services/laboratorio.js";
import { planAlDia } from "./services/neumoPlan.js";
import { conElTelefonoDelTurno, instalarCompuertaDeTemporada } from "./services/temporadaDelTurno.js";
import { anotarExposicion } from "./services/neumoPlan.js";
import { mensajeDeTemporadaParaElSaludo } from "./services/hechosDeTemporada.js";
import { anuncioDelSaludo } from "./domain/anuncioDelSaludo.js";
import { getActiveBenefits } from "./services/benefits.js";
import { createServer } from "./server/webhook.js";

// Las rutas async del panel (admin.ts) corren sin try/catch y Express 4 no
// captura sus promesas rechazadas: un ECONNRESET de Postgres en medio de una
// consulta (p. ej. listFollowUpBoard) se volvía unhandledRejection y Node ≥15
// mataba el proceso entero — así se cayó Depot Tire el 20-ago. El bot debe
// sobrevivir a un corte puntual de red con la base; la request afectada se
// pierde, el proceso no.
process.on("unhandledRejection", (reason) => {
  console.error(
    "🧯 Promesa rechazada sin capturar (el proceso sigue vivo):",
    reason instanceof Error ? reason.stack ?? reason.message : reason,
  );
});
import { tryVariasMedidas } from "./services/variasMedidas.js";
import { loQuePreguntaElCliente } from "./services/loQuePreguntaElCliente.js";
import { soltarMedidaAjena } from "./services/medidaAjena.js";
import { entranteMudo } from "./domain/entranteMudo.js";
import { guardarEntranteMudo } from "./services/entrantesMudos.js";
import { initWa, setWaHandlers, sendAdvisorText, sendCustomerText, sendCustomerButtons, showTyping, downloadMedia } from "./wa/client.js";
import { describirFotoDeLlanta } from "./services/vision.js";
import { bajarYGuardarMedio, guardarMedio } from "./services/mediosDelChat.js";
import { transcribirAudio } from "./services/transcripcion.js";
import { conResumenDeLinks } from "./services/linkPreview.js";
import { getPublicChannelConfig } from "./services/channel.js";
import { getPhaseFlags, activeLevel } from "./services/phases.js";
import { InboundPipeline, type InboundHandler } from "./pipeline/inbound.js";
import { corteDelTurno, enElTurno, ultimoEntranteDe } from "./pipeline/corteDelTurno.js";
import { runAgent } from "./agent/agent.js";
import type { AgentContext } from "./agent/tools.js";
import { classifyStage } from "./agent/classifier.js";
import { startCatalogSync } from "./services/catalog.js";
import { startVentasConfirmadasSync } from "./services/ventasConfirmadas.js";
import { crearIndicesEnSegundoPlano, ensureSchema } from "./db/schema.js";
import {
  appendMessage,
  getOrCreateConversation,
  lastOutboundText,
  ultimoSalienteDeOtroCiclo,
  outboundTextByWaMessageId,
  logFunnelEvent,
  recordMessageStatus,
  setStage,
  setExplicitStore,
  registrarCompromisoDeVisita,
  previousInboundText,
  updateConversationFacts,
  reiniciarConversacion,
  reiniciarSiLaMemoriaVencio,
  yaProcesado,
} from "./services/conversations.js";
import { emitLiveEvent } from "./services/liveEvents.js";
import { registrarMensajeDeAsesor } from "./services/advisorWindow.js";
import { esComandoAsesor, nombreDelAsesor, respuestaAlAsesor } from "./services/ventanaDelAsesor.js";
import { BOTON_LISTO } from "./services/avisoDeLaManana.js";
import { BOTON_VER_AVISO, entregarAvisosCompletos } from "./services/avisoPorPlantilla.js";
import { contestaAunApagado, isBotActive } from "./services/botPower.js";
import { textoParaMensajeQueNoSeLee } from "./domain/mensajeQueNoSeLee.js";
import { medidaQueConfirmoAlAsesor } from "./domain/medidaQueConfirmoAlAsesor.js";
import { anuncioDelReferral, type Anuncio } from "./domain/anuncio.js";
import { medidaCanonica } from "./domain/tireSize.js";
import { medidaEscritaEnElMensaje } from "./domain/medidaDelCliente.js";
import {
  extractVehicleYear,
  esRespuestaDelMenuDePreferencia,
  traeMarcaDelMenu,
} from "./domain/salesIntent.js";
import { opcionEnDigitos } from "./domain/opcionEnLetras.js";
import { getHubMetrics } from "./services/hubData.js";
import {
  cancelPendingFollowUps,
  createBotAlert,
  handleInboundFollowUpState,
  scheduleConversationFollowUps,
} from "./services/followUps.js";
import { markDiscountNoticeSent } from "./services/discountOffers.js";
import { preguntamosElDia, respondeAlDiaDeLaVisita } from "./domain/customerCommitment.js";
import { leerVisita } from "./domain/fechaDeVisita.js";
import { politica } from "./negocio/politica.js";
import { avisarVisitaComprometida } from "./services/visitAlerts.js";
import { emitirCuponDeConfirmacion, enviarTicketDeCupon } from "./services/coupons.js";
import { authorizeConversationOutbound, OutboundPolicyError } from "./services/whatsappPolicy.js";
import { preguntaHoyOCita, splitBlocks } from "./services/quoteMessages.js";
import { prepararSalida, type ContextoDeSalida } from "./services/prepararSalida.js";
import { metadataDeOferta } from "./services/ofertaVigente.js";
import { aceptaLaCita, bloqueDeLaOferta, respondeALaCita } from "./domain/ofertaVigente.js";
import { AVISO_DE_TRASPASO, ofreceAsesor } from "./domain/pideAsesor.js";
import { flagRepetitiveConversation } from "./services/conversationQuality.js";
import { notifyPendingHumanRequests } from "./services/advisorNotifications.js";
import { startEmbeddedFollowUpWorker } from "./workers/embeddedFollowUpWorker.js";
import { extractExplicitStore, preguntamosElLocal } from "./domain/storeSelection.js";
import { localPorLaZonaDicha } from "./domain/locations.js";
import { tryDirectSalesRoute } from "./services/directSalesRoutes.js";
import { tryRutaOtroDia } from "./services/rutaOtroDia.js";
import { tryCotizarLoElegido } from "./services/cotizarLoElegido.js";
import { enviarFotoDelProducto } from "./services/fotoDelProducto.js";
import { tryMostrarPorAro } from "./services/mostrarPorAro.js";
import { tryRecotizarPorCantidad } from "./services/recotizar.js";
import { tryReenviarOpciones } from "./services/reenviarOpciones.js";
import { tryMedidaIncompleta } from "./services/medidaIncompleta.js";
import { tryRecomendarConLaPieza } from "./services/recomendarConLaPieza.js";
import { tryMasOpcionesPorMarca } from "./services/masOpcionesPorMarca.js";
import { PREGUNTA_TRAS_NO_GRACIAS, tryOtraOpcionTrasNoGracias } from "./services/otraOpcionTrasNoGracias.js";
import {
  cabeceraDePrimerContacto, firstContactReply, isGenericFirstContact, medidaMetricaIncompleta, medidaSolaDelPrimerMensaje,
  pedidoDeMedidaDelPrimerContacto, SALUDO_AL_QUE_VUELVE, SALUDO_CORTO_AL_QUE_VUELVE, yaHabiaEscritoAntes,
} from "./domain/firstContact.js";
import { esAperturaDeAnuncio, respuestaDeUbicacionDeEntrada, vistaDeApertura } from "./services/aperturaCorta.js";
import { despedidaQueCorresponde } from "./domain/cierrePerdido.js";
import { botonesParaBloque, recortarTitulo, textoDeBoton, type BloqueConBotones } from "./domain/botones.js";
import { esComandoDeReinicio, MENSAJE_DE_REINICIO } from "./domain/reinicio.js";
import { leerFichaDelCicloAnterior } from "./services/fichaDelCicloAnterior.js";
import { esClienteQueVuelve } from "./domain/clienteQueVuelve.js";
import { esSoloPregunta } from "./domain/preguntaSola.js";
import { sql } from "./db/client.js";
import { presentacionDeApertura } from "./domain/saludo.js";
import { tryMedidaMetricaIncompleta, tryPrimerMensajeConMedida } from "./services/primerMensajeConMedida.js";
import { preguntaSiEsUnBot, respuestaDeQueEsUnBot } from "./domain/esUnBot.js";
import { manejadoresDeLlamada } from "./wa/llamadas.js";
import { bloqueDelSaludoFijoVigente, clienteEscribioDespuesDe } from "./services/saludoFijo.js";
import { contieneElPedidoDeMedida } from "./domain/firstContact.js";
import { esHoraExacta, getStoreHours, localAbre, localAtiendeALaHora } from "./services/settings.js";
import { negocio, localPorNombre } from "./negocio/index.js";
import {
  esPlazoDeDecision, etapaDelCierreDelTurno, respuestaDeCierreDelTurno, respuestaDePlazoDeDecision, tipoDeCierreDelTurno,
} from "./domain/cierreTurno.js";
import { esAcuseSimple, esPreguntaCualLeCotizo } from "./domain/ofertaAceptada.js";
import { respuestaDirectaDeUbicacionFueraDeCobertura } from "./domain/visitaImposible.js";
import { dondeEstaElCliente } from "./domain/fueraDeCobertura.js";
import { puedeSaludarComoPrimerContacto } from "./domain/turnoDelHumano.js";
import { decidirQuienContesta, vaAContestarElBot } from "./services/turnoDelHumano.js";
import { quiereComprarADistancia } from "./domain/compraADistancia.js";
import { registrarDondeEstaElCliente } from "./services/dondeEstaElCliente.js";
import { avisarCompraADistancia } from "./services/compraADistancia.js";
import { avisarPrecioPorVolumen } from "./services/avisoAlAsesor.js";
import { reportarBotResponde, reportarFalloDelBot } from "./services/avisosASoporte.js";
import { iniciarVigilanciaDelSaldo } from "./services/saldoDeIA.js";
import { conVigilanciaDelTurno } from "./services/vigilanciaDelTurno.js";

/** Pausa entre bloques: suficiente para que se lean como mensajes seguidos y no como spam. */
const PAUSA_ENTRE_BLOQUES_MS = 900;

const esperar = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function atenderTurno(
  { from, name, text: textoRecibido, waMessageIds, quotedWaMessageId, receivedAt }: Parameters<InboundHandler>[0],
): Promise<void> {
  let text = textoRecibido;
  // Desde aquí cuenta «este turno»: lo que se registre para el asesor a partir
  // de ahora es lo único que autoriza a decir «ya avisé» (sin_aviso_inventado).
  const inicioDelTurno = new Date();
  // El mensaje ya quedó guardado en recibirMensaje(), antes de responderle 200
  // a Meta. Aquí solo se elabora la respuesta sobre el texto ya agrupado.
  // UN «👍» SOBRE UNA VENTA CERRADA NO LA REABRE (auditoría 2-6 sep, conv
  // 16277): «No me interesa» cerró como perdida, el cliente contestó «👍» a la
  // despedida, y el ciclo nuevo saludó y cotizó. Un acuse sin pedido no es una
  // oportunidad nueva: se guarda y no se contesta. Cualquier otro mensaje
  // reabre como siempre.
  const conversation = await getOrCreateConversation(from, name, !esAcuseSimple(text));
  if (conversation.status === "closed") {
    console.log(`🤫 Acuse sobre una venta cerrada en la conv ${conversation.id}: no se reabre ni se contesta.`);
    return;
  }
  const inboundSafety = await handleInboundFollowUpState(conversation.id, text);
  // La medida puede venir métrica (205/55R16) o en pulgadas (30x9.5R15). Sin
  // esta segunda, el bot no registraba nada y terminaba diciendo que no había.
  // `medidaCanonica` es el único dueño de «texto → medida»: la misma llave con
  // la que el catálogo guarda la llanta (familia 1-A, 28-sep-2026). Con dos
  // medidas en el mensaje va a la ficha la ÚLTIMA que escribió («tengo
  // 205/55R16 pero quiero 215/55R16»): la misma regla que usa el agente al
  // anotar el hecho (`domain/medidaDelCliente.ts`).
  const medidaDelTexto = medidaEscritaEnElMensaje(text);
  const parsedVehicleYear = extractVehicleYear(text);
  // Lo que el cliente le confirma al ASESOR también cuenta (conv 19706): si el
  // último saliente es del asesor preguntando por una medida y el cliente dice
  // que sí, esa es su medida. Ver domain/medidaQueConfirmoAlAsesor.ts.
  const [ultimoSaliente] = await sql<{ content: string | null; author_kind: string | null }[]>`
    select content, author_kind from messages
    where conversation_id=${conversation.id} and direction='outbound' and type <> 'note'
    order by created_at desc limit 1
  `;
  const medidaDelAsesor = ultimoSaliente?.author_kind === "owner"
    ? medidaQueConfirmoAlAsesor(ultimoSaliente.content, text)
    : null;
  if (medidaDelAsesor) {
    await updateConversationFacts(conversation.id, { tireSize: medidaDelAsesor });
    text = `${text}\n(confirma la medida ${medidaDelAsesor} que le preguntó el asesor)`;
    console.log(`📏 Conv ${conversation.id}: el cliente le confirmó al asesor la medida ${medidaDelAsesor}.`);
  }
  const previousOutbound = await lastOutboundText(conversation.id);
  // El mensaje al que le hizo reply, ya resuelto a texto. Null cuando no citó
  // nada, cuando citó un mensaje suyo o cuando lo citado es de otro ciclo:
  // en los tres casos se sigue con la heurística de `previousOutbound`.
  const mensajeCitado = await outboundTextByWaMessageId(conversation.id, quotedWaMessageId);
  // «UNO», «LA DOS», «OPCIÓN TRES» (Competimotor, 20-nov-2026): la posición
  // escrita con letras se pasa a dígito ANTES de que la lean los de siempre
  // (agente, `generar_cotizacion`, rutas directas). La palabra pelada solo con
  // el menú arriba, igual que el «2» pelado. Ver `domain/opcionEnLetras.ts`.
  text = opcionEnDigitos(text, { menuAbierto: traeMarcaDelMenu(mensajeCitado ?? previousOutbound) });
  // El último mensaje del cliente que este turno está contestando. Si mientras
  // redactamos entra otro, el cierre de ESTE turno ya no corresponde.
  const [ultimoEntranteDelTurno] = await sql<{ id: number }[]>`
    select max(id) as id from messages
    where conversation_id=${conversation.id} and direction='inbound'
  `;
  // Con el corte del turno, lo que llegó mientras arrancaba ya cuenta como
  // «escribió de nuevo» (chat 29847): es del turno siguiente.
  const idEntranteAlEmpezar = corteDelTurno() ?? Number(ultimoEntranteDelTurno?.id ?? 0);
  // «Al sur me resulta más fácil» solo es elección de local si acabamos de
  // preguntar el local — la misma lógica contextual que el día de visita.
  const respondiendoAlLocal = preguntamosElLocal(previousOutbound);
  const explicitStore = extractExplicitStore(text, { respondiendoAlLocal });
  const storePorZona = !explicitStore && respondiendoAlLocal
    ? localPorLaZonaDicha(business.stores, text)
    : null;
  // El día de la visita llega casi siempre como respuesta seca ("el sábado")
  // a la pregunta que el bot hace tras cotizar. Sin mirar lo que preguntamos
  // antes, esa respuesta no era un compromiso para nadie.
  // Haber preguntado el LOCAL también abre la puerta al día. Desde el 26-ago el
  // turno de la cotización pregunta solo el local (Joaquín: primero a cuál va,
  // después qué día), así que nuestro último mensaje ya no nombra ningún día —
  // y sin esto un «al sur el viernes» registraba el local y tiraba el viernes,
  // que el bot volvía a preguntar en el turno siguiente. Los dos nombres de
  // local en nuestro mensaje son señal suficiente de que estamos planificando
  // la visita: un día suelto en la respuesta es sobre eso.
  // EL «1» DEL MENÚ NO ES EL DÍA 1 (simulador, 7-sep): «1» tras el menú de
  // preferencia se leyó como «jueves 1 de octubre», la ruta de visita lo
  // registró y el cliente nunca recibió su cotización.
  // El último turno (más nuevo primero) con el hecho `ofrece_cita`: lo leen la
  // visita («sí, mañana») y el «sí» a secas (`aceptaLaCita`). Solo Competimotor.
  const turnoDelBot = politica.casosSueltosF06 ? await turnoReciente(conversation.id) : [];
  const commitmentLeido = esRespuestaDelMenuDePreferencia(text, previousOutbound, mensajeCitado)
    ? null
    // El lector único de la visita (`domain/fechaDeVisita.ts`): el mismo que
    // usa `agendar_visita`, para que las dos puertas no lean fechas distintas.
    : leerVisita(text, receivedAt, {
        // «Voy a estar en Quito» no entra por la puerta del local (simulador, 12-sep).
        respondiendoAlDia: respondeAlDiaDeLaVisita({
          texto: text,
          // «Sí, mañana» a «¿Le agendo una cita?» (F-06): la cita ofrecida es pregunta del día.
          preguntamosElDia: preguntamosElDia(previousOutbound) || respondeALaCita(turnoDelBot),
          preguntamosElLocal: respondiendoAlLocal,
        }),
      });
  // UN DÍA CERRADO NO SE AGENDA (Sprint Final, 26-oct, simulador): con domingo
  // cerrado en Ajustes, «paso el domingo» entraba por esta puerta —no por
  // `agendar_visita`—, registraba la visita del domingo y avisaba al asesor,
  // mientras el texto decía «los domingos estamos cerrados». Misma regla que
  // la herramienta: se mira el horario real del local elegido (o de cualquiera).
  const commitment = await (async () => {
    if (!commitmentLeido?.visitDate) return commitmentLeido;
    // «ESTOY. DE QUITTO» NO ES «VOY HOY» (F-06, simulador 27-nov, chat 1142):
    // contestando «¿Qué día cree que puede ir?», el «Estoy» se leyó como visita
    // de hoy y se le avisó al asesor. Quien en el mismo mensaje dice que está en
    // otra ciudad (y no que viene) no agenda. Solo Competimotor.
    if (politica.casosSueltosF06 && dondeEstaElCliente(text)?.estado === "fuera") {
      console.log(`📅 Conv ${conversation.id}: visita NO registrada: el mismo mensaje dice que está en otra ciudad.`);
      return null;
    }
    const hours = await getStoreHours();
    const [ficha] = await sql<{ nearest_store: string | null }[]>`
      select nearest_store from conversations where id=${conversation.id}
    `;
    const nombreLocal = explicitStore ?? ficha?.nearest_store ?? null;
    const clave = nombreLocal ? localPorNombre(negocio, nombreLocal)?.claveHorario ?? null : null;
    if (!localAbre(hours, clave, commitmentLeido.visitDate)) {
      console.log(`📅 Conv ${conversation.id}: visita del ${commitmentLeido.visitDate.toISOString().slice(0, 10)} NO registrada: ${nombreLocal ?? "el local"} cierra ese día.`);
      return null;
    }
    // Ni a una hora en que el local ya cerró (simulador Competimotor 18-nov,
    // CM20: sábado 5:30 pm con cierre a las 16:00). Solo con hora exacta.
    if (esHoraExacta(commitmentLeido.visitTimeLabel) && !localAtiendeALaHora(hours, clave, commitmentLeido.visitDate)) {
      console.log(`📅 Conv ${conversation.id}: visita ${commitmentLeido.visitTimeLabel} NO registrada: ${nombreLocal ?? "el local"} no atiende a esa hora.`);
      return null;
    }
    return commitmentLeido;
  })();
  await updateConversationFacts(conversation.id, {
    ...(medidaDelTexto ? { tireSize: medidaDelTexto } : {}),
    ...(parsedVehicleYear ? { vehicleYear: parsedVehicleYear } : {}),
  });
  // «No sé qué medida usa mi Tucson» suelta la medida de la pregunta anterior,
  // antes de que la lea cualquier ruta (23-dic-2026, domain/medidaAjena.ts).
  await soltarMedidaAjena(conversation.id, conversation.current_cycle)
    .catch((error) => console.error("⚠️ No se pudo soltar la medida ajena:", error));
  // Dónde está el cliente es un hecho de la ficha, como la medida: se guarda
  // cuando lo dice y `porQueNoPasaPorElLocal` lo lee de ahí (familia 7-A).
  await registrarDondeEstaElCliente(conversation.id, conversation.current_cycle, text);
  // La visita va aparte porque hay que JUNTARLA con lo dicho antes: la hora
  // suele llegar en un mensaje y el día en el siguiente.
  const visitaRegistrada = commitment
    ? await registrarCompromisoDeVisita(conversation.id, {
        texto: commitment.text,
        visitDate: commitment.visitDate,
        visitTimeLabel: commitment.visitTimeLabel,
      })
    : null;
  if (explicitStore) await setExplicitStore(conversation.id, explicitStore);
  if (storePorZona) {
    await updateConversationFacts(conversation.id, {
      nearestStore: storePorZona.name,
      locationLabel: `Zona indicada por el cliente: ${text.trim().slice(0, 120)}`,
    });
    console.log(`📍 Conv ${conversation.id}: la zona dicha resolvió ${storePorZona.name}.`);
  }
  // El aviso va aunque el bot esté apagado: apagado significa que contesta una
  // persona, y esa persona es justo la que tiene que enterarse de que este
  // cliente dijo cuándo viene. En segundo plano para no demorar la respuesta.
  if (commitment) {
    void avisarVisitaComprometida({
      conversationId: conversation.id,
      cycle: conversation.current_cycle,
      texto: commitment.text,
      visitDate: visitaRegistrada?.visitDate,
      visitTimeLabel: visitaRegistrada?.visitTimeLabel,
    }).catch((error) => console.error("⚠️ No se pudo avisar la visita comprometida:", error));
  }
  // QUIEN COMPRA A DISTANCIA ES UNA VENTA PARA EL ASESOR (conv 21766, 20-sep):
  // «Lo compro x este medio me cotiza lo cancelo comfirma y me envia». El bot
  // no cobra ni confirma pagos: el que cierra es una persona, y se entera con
  // una alerta alta aunque el modelo no llame a `notificar_vendedor`. Igual
  // que la visita: va aunque el bot esté apagado. Ver services/compraADistancia.ts.
  if (quiereComprarADistancia(text)) {
    void avisarCompraADistancia(conversation, text)
      .catch((error) => console.error("⚠️ No se pudo avisar la compra a distancia:", error));
  }
  // PRECIO POR VOLUMEN DE UNA COMPRA GRANDE: lo da un asesor, y el aviso lo
  // registra el código (simulador Competimotor 18-nov, CM35: «lo confirma un
  // asesor» sin aviso, 3/3). Esperado: así el Guardián ve el aviso REGISTRADO.
  await avisarPrecioPorVolumen(conversation, text)
    .catch((error) => { console.error("⚠️ No se pudo avisar el precio por volumen:", error); return false; });
  // Cupón de confirmación: se emite en el MISMO turno en que el cliente dice
  // cuándo viene, para que el código llegue pegado a esa confirmación y no en
  // un mensaje suelto que se lee sin contexto. Devuelve null mientras el cupón
  // esté apagado, que es el estado por defecto hasta la luz verde de Depot.
  // Esperado (no `void`): el ticket con QR sale DESPUÉS de la respuesta de
  // abajo (`enviarTicketDeCupon`), y solo el emitido en este turno.
  // `solo_hora` no cobra cupón: el texto dice «por confirmar su visita» y en
  // caja se paga de verdad. Quien dijo «de 4 a 5» y todavía no el día no
  // confirmó ninguna visita — se le anota y se le pregunta la fecha.
  // Con margen: `issued_at` lo pone el reloj de Postgres, no el de Node.
  const cuponesDesde = new Date(inicioDelTurno.getTime() - 30_000);
  if (commitment && commitment.tipo !== "solo_hora") {
    await emitirCuponDeConfirmacion({
      conversationId: conversation.id,
      cycle: conversation.current_cycle,
      motivo: "visita",
    });
  }
  emitLiveEvent("message", conversation.id);
  emitLiveEvent("sync", conversation.id);

  // Opt-out o molestia detienen el bot antes de typing, IA o cualquier envío.
  //
  // ESTE es el corte de verdad cuando el cliente pide un asesor: pasa acá,
  // antes de `isBotPaused` y antes de la política. Por eso el pedido salía MUDO
  // — el cliente no sabía si su mensaje había llegado ni cuándo le iban a
  // contestar. En la auditoría del 27-ago eso les pasó a 151 clientes, muchos
  // preguntando un precio o poniendo el día de la visita.
  if (inboundSafety.optedOut || inboundSafety.negative || inboundSafety.requestedHuman) {
    await avisarTraspasoSiLoPidio(conversation.id, from, inboundSafety);
    return;
  }

  if (conversation.stage === "nuevo") {
    await logFunnelEvent(conversation.id, "primer_mensaje");
    // La tarjeta no avanza porque el bot respondió: avanza únicamente cuando
    // el contenido del cliente demuestra una nueva sección comercial.
    await logFunnelEvent(conversation.id, "cliente_respondio");
  }

  // Interruptor global (Ajustes → apagar el bot). Va DESPUÉS de guardar el
  // mensaje: apagado el bot no contesta, pero el dueño sigue viendo todo lo que
  // le escriben y puede responder a mano desde el panel.
  // Excepción: el teléfono de pruebas del dueño sigue recibiendo respuesta
  // aun con el bot apagado (ver contestaAunApagado en botPower).
  if (!(await isBotActive()) && !(await contestaAunApagado(from))) return;

  // Handoff: si el chat es de una persona —pausa vigente, o la última palabra
  // la dijo ella y nadie se lo devolvió al bot— el bot calla y el asesor recibe
  // la alerta. Si la pausa venció y el último fue el bot, el chat vuelve al bot
  // (decisión del 8-ago). La regla entera vive en domain/turnoDelHumano.ts.
  const turno = await decidirQuienContesta(conversation.id, text);
  if (turno.contesta === "humano") {
    await contestarDemoraDelAsesor(conversation.id, from, text);
    return;
  }

  // ¿Podríamos siquiera ENVIAR la respuesta? Preguntarlo antes de escribirla.
  //
  // El 8-ago Manuel lo describió exacto: «en la página sale como si responde
  // pero en vida real no». La cadena era esta: un asesor toma el chat
  // (assigned_to='human' + pausa de BOT_PAUSE_HOURS). Pasan esas horas, la
  // pausa vence pero `assigned_to` sigue en 'human' — nadie lo devuelve al bot.
  // Desde ahí, cada mensaje del cliente disparaba un turno COMPLETO del modelo
  // (herramientas, catálogo, a veces visión) y recién al final `sendCustomerText`
  // lo bloqueaba por política `human_control`. La respuesta se guardaba como
  // fallida y el panel la pintaba con doble check: plata gastada, mensaje que
  // nadie recibió, y un chat que parecía atendido.
  //
  // La misma comprobación ya existía en `resumeBotIfUnanswered`; faltaba justo
  // en el camino por el que entra el 100% de los mensajes.
  const permiso = await authorizeConversationOutbound({
    conversationId: conversation.id,
    contentType: "text",
    actor: "bot",
  });
  if (!permiso.allowed) {
    console.log(
      `🤐 El bot no responde en la conversación ${conversation.id}: ${permiso.code}. ` +
        "El mensaje del cliente quedó guardado; contesta un humano desde el panel.",
    );
    return;
  }

  // Recién aquí se sabe que el bot va a responder: "escribiendo…" honesto.
  void showTyping(waMessageIds[waMessageIds.length - 1]).catch(() => {});

  // Los links se abren AQUÍ, no en el webhook.
  //
  // Hacerlo antes de pipeline.push() invertía el orden de la conversación: el
  // debounce es de 5 s y un link se lleva hasta 10, así que el «¿cuánto cuesta?»
  // que el cliente escribe un segundo después entraba al buffer primero, se
  // respondía solo, y el mensaje del link llegaba tarde y provocaba un segundo
  // turno. Aquí el push ya ocurrió con el texto crudo (orden y agrupación
  // intactos) y la espera cae sobre el turno, después del showTyping — el
  // cliente ve "escribiendo…" durante toda la lectura del link.
  //
  // Efecto colateral asumido: en la base queda lo que el cliente escribió de
  // verdad (la URL cruda), no el resumen. El dato que vende —la medida— sí
  // persiste, porque se guarda en los HECHOS de la conversación aquí abajo.
  const textoConLinks = await conResumenDeLinks(text, from);
  if (textoConLinks !== text && !medidaDelTexto) {
    const medidaDelLink = medidaCanonica(textoConLinks);
    if (medidaDelLink) await updateConversationFacts(conversation.id, { tireSize: medidaDelLink });
  }

  const agentContext: AgentContext = { conversation, customerPhone: from, customerName: name,
    currentUserText: textoConLinks, mensajeCitado, recibidoHasta: receivedAt };
  // El saludo genérico de los anuncios no necesita gastar un turno de IA. Esta
  // respuesta fija deja claro que la medida es la vía rápida, no la única: el
  // bot también puede arrancar por vehículo, aro o uso. Si el cliente ya dio
  // cualquier dato concreto, sigue al agente completo para que lo aproveche.
  // El aviso del /restart no cuenta como conversación previa: si cuenta, el
  // siguiente «hola» pierde la bienvenida (producción, 31-ago 17:30 y 17:36).
  // Y NUNCA DESPUÉS DE UNA PERSONA (conv 15426, 22-sep): para el cliente la
  // conversación con el asesor sigue, aunque el ciclo sea nuevo.
  // Sprint 3 (F-04, Competimotor): con `politica.aperturaCorta` la
  // auto-respuesta de WhatsApp Business no cuenta como saliente — con ella
  // adentro salía la apertura larga (guía + «sin ese dato no le puedo
  // asegurar…») en vez del saludo corto. Con Depot devuelve lo de siempre.
  const apertura = await vistaDeApertura(conversation.id, {
    previousOutbound, autorDelUltimoSaliente: ultimoSaliente?.author_kind,
  });
  const saludoPermitido = puedeSaludarComoPrimerContacto(apertura.autorDelUltimoSaliente);
  // EL CLIENTE QUE VUELVE NO RECIBE LA PRESENTACIÓN OTRA VEZ (CM31, simulador
  // Competimotor 18-nov): un ciclo nuevo tras una compra cerrada no es «abrirse
  // la conversación». Su «hola» lo contesta el agente, que tiene el contexto.
  // Y QUIEN YA COMPRÓ TAMPOCO (conv 469, Competimotor, 21-nov): con una venta
  // ganada en la ficha del ciclo anterior, la bienvenida y la guía de medida
  // del primer contacto le pedirían la medida de lo que ya compró. Su mensaje
  // lo contesta el agente, con la ficha (domain/fichaDelCicloAnterior.ts).
  const yaComproAntes = (await leerFichaDelCicloAnterior(conversation.id).catch(() => null))?.resultado === "ganado";
  const salienteDeOtroCiclo = await ultimoSalienteDeOtroCiclo(conversation.id);
  const clienteQueVuelve = yaComproAntes || esClienteQueVuelve(salienteDeOtroCiclo);
  // CHECKLIST V3 (24-dic-2026), R-20 a R-22. El saludo es UNA línea, con buenos
  // días / tardes / noches de Ecuador y tres versiones que rotan por conversación
  // y ciclo (`domain/saludoDelDia.ts`). Quien ya había escrito antes —aunque haya
  // pasado una semana— no recibe la presentación otra vez (R-21); el `/restart`
  // sí la devuelve, que para eso se pide empezar de cero.
  const opcionesDelSaludo = { ahora: new Date(), version: conversation.id + conversation.current_cycle };
  const aperturaDelCiclo = apertura.previousOutbound === null || apertura.previousOutbound === MENSAJE_DE_REINICIO;
  const yaHabiaEscrito = !yaComproAntes && apertura.previousOutbound !== MENSAJE_DE_REINICIO
    && yaHabiaEscritoAntes(salienteDeOtroCiclo);
  const esSaludoPelado = isGenericFirstContact(textoConLinks) || esAperturaDeAnuncio(textoConLinks);
  const isFirstGenericMessage = conversation.stage === "nuevo"
    && !clienteQueVuelve && !yaHabiaEscrito
    && aperturaDelCiclo
    && saludoPermitido
    && esSaludoPelado;
  // R-21: el «hola» de quien ya nos conoce → «qué gusto saludarle de nuevo».
  const saludoDeVuelta = conversation.stage === "nuevo" && yaHabiaEscrito
    && apertura.previousOutbound === null && saludoPermitido && esSaludoPelado;
  // R-22: el primer mensaje ya trae la medida (sola, con o sin saludo): saludo +
  // lámina + UNA pregunta, sin modelo. O la trae a medias («225 70»): se pregunta
  // cuál de las que hay. Ver services/primerMensajeConMedida.ts.
  const entradaConDato = conversation.stage === "nuevo" && saludoPermitido && !clienteQueVuelve;
  const medidaDeEntrada = entradaConDato && aperturaDelCiclo ? medidaSolaDelPrimerMensaje(textoConLinks) : null;
  const medidaAMediasDeEntrada = entradaConDato
    && (aperturaDelCiclo || contieneElPedidoDeMedida(apertura.previousOutbound ?? ""))
    && medidaMetricaIncompleta(textoConLinks) !== null;
  /** El turno abre la conversación con una respuesta fija que ya trae su saludo. */
  const abreConSaludoFijo = isFirstGenericMessage || Boolean(medidaDeEntrada) || (medidaAMediasDeEntrada && aperturaDelCiclo);
  // Al abrirse la conversación el negocio se presenta ANTES de ponerse a
  // trabajar (decisión de Manuel, 31-ago). Va como mensaje propio y va aquí,
  // antes del agente, porque las herramientas mandan sus piezas —las opciones,
  // la cotización— mientras el agente corre: pegarle la presentación al texto
  // final la dejaba DETRÁS de una imagen, y el cliente veía llantas antes de
  // saber con quién habla (simulador, 31-ago: «Opciones disponibles 🏁» salió
  // primero). Cuando el turno es un saludo pelado no hace falta: la bienvenida
  // de `firstContactReply` ya es la presentación entera.
  //
  // PROMO DE TEMPORADA EN EL SALUDO (Manuel, 6-nov): mientras corre (y está
  // abierta para este chat en Ajustes), detrás de la presentación va un segundo
  // mensaje con la lista corta de la promo. Va por aquí y no por la salida del
  // turno: es texto fijo de la política y el guardián no tiene nada que
  // corregirle. Con un saludo pelado, la presentación sale aquí también y el
  // turno solo pide la medida.
  const promoDelSaludo = saludoPermitido && (apertura.previousOutbound === null || apertura.previousOutbound === MENSAJE_DE_REINICIO)
    ? mensajeDeTemporadaParaElSaludo()
      // Sin promo de temporada: el anuncio del saludo del negocio, si su
      // beneficio sigue vigente en el panel (Competimotor, sorteo navideño,
      // 13-dic). Si la base no contesta, el saludo sale sin anuncio.
      ?? (politica.anuncioDelSaludo
        ? anuncioDelSaludo(await getActiveBenefits().catch(() => []), politica.anuncioDelSaludo, negocio.identidadPorDefecto)
        : null)
    : null;
  const presentadoAntes = saludoPermitido && !clienteQueVuelve && !yaHabiaEscrito
    && ((!abreConSaludoFijo && apertura.previousOutbound === null) || (abreConSaludoFijo && Boolean(promoDelSaludo)));
  // «Dónde las consigo» como primer mensaje (conv 902): el local y después la
  // pregunta de la medida, sin guía (Sprint 3, solo con la apertura corta).
  const ubicacionDeEntrada = conversation.stage === "nuevo" && !clienteQueVuelve && saludoPermitido
    && apertura.previousOutbound === null
    ? respuestaDeUbicacionDeEntrada(textoConLinks)
    : null;
  if (presentadoAntes) {
    const presentacion = presentacionDeApertura(name, opcionesDelSaludo);
    try {
      const sentId = await sendCustomerText(conversation.id, from, presentacion);
      await appendMessage(conversation.id, "assistant", presentacion, sentId, {
        authorKind: "bot", status: "sent", metadata: { oferta: null },
      });
      await esperar(PAUSA_ENTRE_BLOQUES_MS);
      if (promoDelSaludo) {
        const promoId = await sendCustomerText(conversation.id, from, promoDelSaludo);
        await appendMessage(conversation.id, "assistant", promoDelSaludo, promoId, {
          authorKind: "bot", status: "sent", metadata: { oferta: null, piece: mensajeDeTemporadaParaElSaludo() ? "promo_de_temporada" : "anuncio_del_saludo" },
        });
        await esperar(PAUSA_ENTRE_BLOQUES_MS);
      }
    } catch (error) {
      // Que falle la presentación no puede costarle al cliente su respuesta.
      console.error(`❌ No se pudo presentar el bot a ${from}:`, error);
    }
  }
  // Conv 11818, 27-ago-2026: «Ya Ise el pedido aquí en Ibarra gracias» terminó
  // recibiendo los mapas. El candado de `prepararSalida` sí cambiaba el texto
  // final por una despedida, pero una herramienta ya había mandado el mapa (y
  // en el simulador, la guía de medida) antes de que ese candado pudiera verlo.
  // Una salida terminal se reconoce aquí: las herramientas sirven para vender,
  // y cuando el cliente ya compró en otro lado no deben ejecutarse siquiera.
  const cierreAntesDeHerramientas = despedidaQueCorresponde(textoConLinks);
  const cierreLeido = cierreAntesDeHerramientas
    ? null
    : tipoDeCierreDelTurno(
        textoConLinks,
        await previousInboundText(conversation.id),
        // Sprint 4 (Competimotor, 538): «Ok» tras «yo le aviso» es el acuse del plazo.
        { plazoCierraElAcuse: Boolean(politica.seguimientos?.respetarPlazoDelCliente) },
      );
  // «No gracias» a secas tras una lámina o una cotización es «esa no», no una
  // despedida (Manuel, 20-nov): con `politica.noGraciasPideOtraOpcion`
  // (Competimotor) sale la lámina con las que no vio o la pregunta de qué
  // busca, y el turno sigue como uno de mostrar. Ver services/otraOpcionTrasNoGracias.ts.
  const otraOpcionTrasNoGracias = cierreLeido === "rechazo_suave"
    ? await tryOtraOpcionTrasNoGracias({ conversation, customerPhone: from, customerName: name }, textoConLinks)
    : null;
  if (otraOpcionTrasNoGracias) agentContext.faseOperativa = "medida_confirmada";
  const cierreDelTurno = otraOpcionTrasNoGracias ? null : cierreLeido;
  const plazoDeDecision = !cierreAntesDeHerramientas && !cierreDelTurno
    && esPlazoDeDecision(textoConLinks);
  // Conv 22625: si en el mismo mensaje dice que está fuera de Quito y pide
  // dirección, responder antes del agente evita que una tool mande mapas que
  // el candado final deba borrar. Al ser texto fijo, tampoco necesita que el
  // Ángel Guardián lo reescriba.
  const ubicacionFueraDeCobertura = !cierreAntesDeHerramientas && !cierreDelTurno
    ? respuestaDirectaDeUbicacionFueraDeCobertura(textoConLinks)
    : null;
  // Un cambio de cantidad NO se contesta con palabras: sale la pieza nueva.
  // El 27-ago (conv 3) el modelo prometió el ajuste dos turnos seguidos sin
  // llamar una sola herramienta, y el cliente nunca supo cuánto costaban 3
  // llantas. Va ANTES de la ruta de visita porque «deme solo 3» no es una
  // respuesta sobre el local ni sobre el día. Ver services/recotizar.ts.
  // «SÍ» A «¿LE AGENDO UNA CITA?» ES SÍ A LA VISITA (F-06, revisión final): el
  // 2.º seguimiento de Competimotor guarda `ofrece_cita` al enviarse; el «sí» a
  // secas se contesta con la pregunta del día (hoy o cita), sin lámina ni
  // cotización. Si dio el día («sí, mañana»), lo registra el camino de siempre.
  const citaAceptada = politica.casosSueltosF06 === true
    && aceptaLaCita(text, turnoDelBot, Boolean(commitment?.visitDate));
  // DOS PREGUNTAS CON CUENTA HECHA (23-dic-2026): si el velocímetro se descalibra
  // con otra medida, y qué presión lleva. Se contestan antes de vender y sin
  // modelo; si el mensaje pide algo más, el dato le llega al vendedor como hecho.
  const tecnica = cierreAntesDeHerramientas || cierreDelTurno
    ? null
    : (await loQuePreguntaElCliente(conversation.id, conversation.current_cycle, textoConLinks)
        .catch((error) => { console.error("⚠️ No se pudo leer la pregunta técnica:", error); return null; }))?.tecnica ?? null;
  const preguntaTecnica = tecnica?.solaPregunta ? tecnica : null;
  if (preguntaTecnica) {
    console.log(`🧮 Conv ${conversation.id}: pregunta de ${preguntaTecnica.tema} contestada con la cuenta del sistema.`);
    agentContext.faseOperativa = "medida_confirmada";
    // La medida de los aros ajenos no es la suya: en la ficha queda la que trae su carro.
    if (preguntaTecnica.medidaDelCarro) await updateConversationFacts(conversation.id, { tireSize: preguntaTecnica.medidaDelCarro });
    await logFunnelEvent(conversation.id, "respuesta_directa", { route: `pregunta_${preguntaTecnica.tema}` }).catch(() => undefined);
  }
  if (citaAceptada) console.log(`📅 Conv ${conversation.id}: «sí» a «¿Le agendo una cita?»: se pregunta el día.`);
  // «¿ERES UN BOT?» (checklist v3, R-23): la verdad y cómo pedir una persona,
  // texto fijo. Si además pidió el asesor, el turno ya se cortó arriba.
  const preguntaPorElBot = !cierreAntesDeHerramientas && !cierreDelTurno && preguntaSiEsUnBot(textoConLinks);
  // El saludo que encabeza las respuestas fijas de entrada (R-22): nada si el
  // negocio ya se presentó en este turno (con la promo), el «de nuevo» si ya
  // nos conocía, o el del día.
  const saludoDeEntrada = presentadoAntes
    ? null
    : yaHabiaEscrito ? SALUDO_CORTO_AL_QUE_VUELVE : cabeceraDePrimerContacto(opcionesDelSaludo);
  /** Una de las respuestas fijas de entrada salió: no pasa por el Guardián. */
  let respuestaFijaDeEntrada = false;
  const primerMensajeConMedida = async (): Promise<string | null> => {
    if (!medidaDeEntrada) return null;
    const respuesta = await tryPrimerMensajeConMedida(
      { conversation, customerPhone: from, customerName: name }, textoConLinks, medidaDeEntrada, saludoDeEntrada,
    );
    if (!respuesta) return null;
    // La lámina recién salió: el turno está en «mostrar», no en cierre.
    agentContext.faseOperativa = "medida_confirmada";
    respuestaFijaDeEntrada = respuesta.textoFijo;
    return respuesta.texto;
  };
  const medidaAMedias = async (): Promise<string | null> => {
    if (!medidaAMediasDeEntrada) return null;
    const pregunta = await tryMedidaMetricaIncompleta({ conversation }, textoConLinks);
    if (!pregunta) return null;
    agentContext.faseOperativa = "medida_confirmada";
    respuestaFijaDeEntrada = true;
    return aperturaDelCiclo && saludoDeEntrada ? `${saludoDeEntrada} ${pregunta}` : pregunta;
  };
  let preciosDeVarias = false;
  const directReply = cierreAntesDeHerramientas || cierreDelTurno
    ? null
    : preguntaTecnica
      ? `${preguntaTecnica.texto}\n---\n${preguntaTecnica.cierre}`
    : citaAceptada
      ? preguntaHoyOCita(receivedAt)
    : otraOpcionTrasNoGracias
      ? otraOpcionTrasNoGracias
    : plazoDeDecision
      ? respuestaDePlazoDeDecision()
      : ubicacionFueraDeCobertura
        ? ubicacionFueraDeCobertura
      : ubicacionDeEntrada
        ? ubicacionDeEntrada
      : preguntaPorElBot
        ? respuestaDeQueEsUnBot()
      : saludoDeVuelta
        ? SALUDO_AL_QUE_VUELVE
      : isFirstGenericMessage
      ? await anotarExposicion("pedido_medida", conversation.id, from).then(() => presentadoAntes ? pedidoDeMedidaDelPrimerContacto() : firstContactReply(opcionesDelSaludo))
      // R-22: la medida sola en el primer mensaje, o a medias. Sin modelo.
      : await primerMensajeConMedida()
        ?? await medidaAMedias()
      // Media medida en pulgadas («MT 30.5 r15»): se pregunta el ancho, sin
      // modelo (12-sep). Va primero: no es una elección ni una cantidad.
        ?? (await tryMedidaIncompleta({ conversation }, textoConLinks).then((respuesta) => {
          // Es un turno de medir, no de cierre: sin esto el candado del final le
          // pegaba «¿a cuál local?» detrás de la pregunta del ancho.
          if (respuesta) agentContext.faseOperativa = "medida_confirmada";
          return respuesta;
        }))
        // «2 de 205/55R16 y 2 de 265/70R16»: los precios de las dos y, con su sí, UNA
        // proforma. Va antes de las rutas que leen una sola llanta. Ver services/variasMedidas.ts.
        ?? await tryVariasMedidas({ conversation, customerPhone: from, customerName: name }, textoConLinks)
          .then((respuesta) => {
            if (respuesta && !respuesta.cotizada) {
              agentContext.faseOperativa = "medida_confirmada";
              preciosDeVarias = true;
            }
            return respuesta?.texto ?? null;
          })
        // Competimotor: «qué más tiene» con la lámina por marca en pantalla →
        // la lámina con las que no vio, sin modelo (18-nov). Ver services/masOpcionesPorMarca.ts.
        ?? await tryMasOpcionesPorMarca({ conversation, customerPhone: from, customerName: name }, textoConLinks)
          .then((lamina) => {
            if (lamina) agentContext.faseOperativa = "medida_confirmada";
            return lamina;
          })
        ?? (await tryCotizarLoElegido(
          { conversation, customerPhone: from, customerName: name, previousOutbound, mensajeCitado, registro: agentContext },
          textoConLinks,
        ).then((respuesta) => {
          // «¿Cuál le cotizo, la 1, la 2 o la 3?»: el cliente sigue eligiendo,
          // no es cierre — sin esto el candado del final le pegaba «¿a cuál local?».
          if (esPreguntaCualLeCotizo(respuesta)) agentContext.faseOperativa = "medida_confirmada";
          return respuesta;
        }))
        // «Déjeme ver las opciones otra vez»: la lámina, no la cotización (12-sep).
        // Ver services/reenviarOpciones.ts.
        ?? await tryReenviarOpciones({ conversation, customerPhone: from, customerName: name }, textoConLinks)
        // Un número distinto al cotizado recotiza. Ver services/recotizar.ts.
        ?? await tryRecotizarPorCantidad(
          { conversation, customerPhone: from, customerName: name, previousOutbound, mensajeCitado },
          textoConLinks,
        )
        // Pedir recomendación o contar el uso con la pieza ya enviada: sale
        // la pieza con la recomendada, no un texto. Ver domain/recomendacionConPieza.ts.
        ?? await tryRecomendarConLaPieza(
          { conversation, customerPhone: from, customerName: name },
          textoConLinks,
        )
        // «Otro día» → «¿qué día le queda bien?», siempre y sin modelo (7-sep).
        ?? await tryRutaOtroDia(conversation, textoConLinks)
        // Solo el aro → la lámina de ese aro, sin modelo (8-sep). Ver services/mostrarPorAro.ts.
        ?? await tryMostrarPorAro({ conversation, customerPhone: from, customerName: name, previousOutbound }, textoConLinks)
          .then((lamina) => {
            // La lámina recién salió: el turno está en «mostrar», no en cierre.
            // Sin esto, el candado del final leía la pieza como compromiso y
            // pegaba «¿a cuál local?» detrás del menú (simulador, 8-sep).
            if (lamina) agentContext.faseOperativa = "medida_confirmada";
            return lamina;
          })
        ?? await tryDirectSalesRoute(
          { conversation, customerPhone: from, explicitStore, commitment },
          textoConLinks,
        );
  if (isFirstGenericMessage) {
    await logFunnelEvent(conversation.id, "respuesta_directa", { route: "first_contact" });
  }
  if (saludoDeVuelta && directReply === SALUDO_AL_QUE_VUELVE) {
    await logFunnelEvent(conversation.id, "respuesta_directa", { route: "saludo_de_vuelta" }).catch(() => undefined);
  }
  const reply = cierreAntesDeHerramientas
    ?? (cierreDelTurno ? respuestaDeCierreDelTurno(cierreDelTurno) : null)
    ?? directReply
    ?? await runAgent(agentContext, textoConLinks);
  await flagRepetitiveConversation(conversation.id, reply);

  // Toda la cadena de candados vive en services/prepararSalida.ts, para que
  // valga igual por las cuatro puertas por las que el bot le habla a un cliente
  // —esta, `resumeBot` y `followUpProcessor`— y no solo por esta. El orden y su
  // porqué están allí, en `PASOS`.
  const contextoDeSalida: ContextoDeSalida = {
    conversation, tipo: "respuesta", huella: agentContext.toolTrace ?? [],
    textoDelCliente: textoConLinks, faseOperativa: agentContext.faseOperativa, inicioDelTurno,
    // El saludo de primer contacto también es una constante: pasarla por el
    // Guardián no corrige nada (en el 7-nov aprobó todas) y alarga 3-4 s la
    // ventana en la que el cliente puede escribir antes del pedido de medida.
    suprimirEmpujeComercial: Boolean(
      cierreAntesDeHerramientas || cierreDelTurno || plazoDeDecision || ubicacionFueraDeCobertura
        || ubicacionDeEntrada || isFirstGenericMessage
        // Checklist v3: el saludo al que vuelve, la medida de entrada con su
        // pregunta única y «sí, soy un asistente virtual» también son constantes.
        || saludoDeVuelta || respuestaFijaDeEntrada || preguntaPorElBot
        // La pregunta de qué busca tras el «no gracias» también es una constante.
        || otraOpcionTrasNoGracias === PREGUNTA_TRAS_NO_GRACIAS
        || citaAceptada
        // Una cuenta del sistema tampoco se revisa con IA.
        || preguntaTecnica
        // Los precios de varias medidas salen del catálogo, ya sumados.
        || preciosDeVarias,
    ),
    consultaFueraDeCatalogo: agentContext.consultaFueraDeCatalogo,
    // Lo que la puerta ya sabe que ofreció (la equivalente, el menú, «¿Cuál…?»).
    ofertaDelTurno: agentContext.ofertaDelTurno ?? null,
    medidaSinConfirmar: agentContext.medidaSinConfirmar,
  };
  const salida = await prepararSalida(reply, contextoDeSalida);
  if (!salida.texto) return;
  // LA OFERTA SE GUARDA COMO HECHO AL ENVIARLA (regla del 20-oct): el «sí» del
  // turno siguiente la lee de acá, no del texto. Va en el último bloque enviado.
  const metadatoDeOferta = await metadataDeOferta(
    conversation.id, conversation.current_cycle, salida.texto, contextoDeSalida.ofertaDelTurno,
  );

  // Varios mensajes cortos en vez de uno largo: es como escribe el vendedor
  // humano de los chats que el cliente puso de ejemplo. Los bloques los separa
  // el agente con '---'; sin separadores esto envía un solo mensaje, igual que antes.
  //
  // Envío con red de seguridad: si Meta rechaza, la respuesta queda guardada
  // como "failed" y visible en el hub — nunca se pierde en silencio.
  const bloques = splitBlocks(salida.texto);
  // El hecho va en el bloque que CONTIENE la oferta, no siempre en el último.
  const indiceDeLaOferta = metadatoDeOferta.oferta ? bloqueDeLaOferta(bloques) : -1;
  // Los botones van SOLO en el último bloque: son la pregunta con la que cierra
  // el turno, y dos mensajes con botones seguidos se leen como formulario.
  // `null` es la respuesta normal — la mayoría de los turnos no terminan en una
  // pregunta de conjunto cerrado y salen como texto, igual que siempre.
  const conBotones = await botonesDelUltimoBloque(conversation, bloques, textoConLinks);
  /**
   * ¿El cliente escribió otra cosa mientras redactábamos?
   *
   * Producción, 31-ago 20:07 (Manuel probando): mandó «y en llantas 185/70R15
   * qué cuesta» mientras salía el turno anterior, y el bot siguió con la
   * cotización y «¿a cuál local le queda mejor?» — cerrando un turno que el
   * cliente ya había dejado atrás. Su mensaje sí se atendió después, pero para
   * él el bot lo ignoró y le habló de otra cosa.
   *
   * Lo ya dicho no se puede desdecir, pero lo que FALTA por decir sí se puede
   * callar: si entró un mensaje nuevo, los bloques que quedan y son solo una
   * pregunta de cierre no salen. El turno siguiente los vuelve a plantear si
   * todavía hacen falta.
   */
  const clienteYaEscribioDeNuevo = (): Promise<boolean> =>
    clienteEscribioDespuesDe(conversation.id, idEntranteAlEmpezar);
  /** Al menos un bloque le llegó al cliente: es lo que cierra un incidente de envío. */
  let salioAlgo = false;
  for (const [indice, bloqueDelTurno] of bloques.entries()) {
    if (indice > 0) await esperar(PAUSA_ENTRE_BLOQUES_MS);
    let bloque = bloqueDelTurno;
    if (indice > 0 && esSoloPregunta(bloque) && await clienteYaEscribioDeNuevo()) {
      console.log(
        `⏭️ Bloque de cierre omitido en la conv ${conversation.id}: el cliente ya escribió otra cosa`,
      );
      break;
    }
    // El saludo fijo es de texto que no mira el chat: si el cliente ya escribió
    // otra cosa mientras salían la presentación y la promo, el pedido de medida
    // no sale (chats 39899, 40017… del 7-nov). Ver services/saludoFijo.ts.
    if (isFirstGenericMessage) {
      const vigente = await bloqueDelSaludoFijoVigente(conversation.id, idEntranteAlEmpezar, bloque);
      // El log solo cuando de verdad se calló el pedido: `sinElPedidoDeMedida`
      // también recorta espacios de un bloque que no era el pedido.
      if (vigente !== bloque && contieneElPedidoDeMedida(bloque)) {
        console.log(
          `⏭️ Pedido de medida del saludo omitido en la conv ${conversation.id}: el cliente ya escribió otra cosa`,
        );
      }
      if (vigente === null) continue;
      bloque = vigente;
    }
    try {
      const botones = indice === bloques.length - 1 ? conBotones : null;
      // Se GUARDA el bloque completo, no el cuerpo recortado: los detectores
      // del dominio leen los últimos salientes para entender la respuesta del
      // cliente, y tienen que ver la misma pregunta que se hizo.
      const { sentId, conBotones: salieronBotones } = await enviarBloque(conversation.id, from, bloque, botones);
      salioAlgo = true;
      const metadataDelBloque = {
        ...(indice === indiceDeLaOferta ? metadatoDeOferta : { oferta: null }),
        // LA OFERTA DE ASESOR TAMBIÉN ES UN HECHO (F-06, chat 720): «¿Desea que le
        // ayude a validar disponibilidad con un asesor?» → «Sí» se lee de acá,
        // nunca releyendo el texto del bot. Ver domain/pideAsesor.ts.
        ...(ofreceAsesor(bloque) ? { ofrece_asesor: true } : {}),
      };
      await appendMessage(conversation.id, "assistant", bloque, sentId, {
        authorKind: "bot",
        status: "sent",
        // Todos los bloques llevan la clave (el hecho, en el de la oferta): una
        // fila del bot sin ella se lee como anterior al deploy (ver ofertaVigente).
        // Los botones que de verdad salieron quedan anotados para que el hub
        // los pinte debajo del texto (el asesor ve lo mismo que el cliente).
        metadata: salieronBotones
          ? { ...metadataDelBloque, botones: salieronBotones.botones.map((b) => ({ id: b.id, titulo: b.titulo })) }
          : metadataDelBloque,
      });
    } catch (sendError) {
      console.error(`❌ No se pudo enviar la respuesta a ${from}:`, sendError);
      // El cliente acaba de escribir, así que la ventana está abierta: si
      // WhatsApp rechaza la respuesta es un fallo de verdad (token vencido,
      // Meta caído) y soporte se entera en el momento. La política de envío
      // (chat en manos de un asesor, baja del cliente) no es un fallo.
      if (!(sendError instanceof OutboundPolicyError)) {
        void reportarFalloDelBot({
          causa: "envio_rechazado", error: sendError, conversationId: conversation.id, puerta: "envío",
        });
      }
      // Si un bloque no sale, los siguientes tampoco van a salir (ventana
      // cerrada, token vencido…). Se guardan todos como fallidos para que el
      // hub muestre la respuesta completa que el cliente nunca recibió.
      for (const restante of bloques.slice(indice)) {
        await appendMessage(conversation.id, "assistant", restante, undefined, {
          authorKind: "bot",
          status: "failed",
          metadata: { oferta: null },
        });
      }
      break;
    }
  }
  // El mensaje le llegó al cliente y no era la disculpa de un turno fallido:
  // si había un incidente de envío o de turno abierto, se cierra y soporte
  // recibe el «volvió a responder» (services/avisosASoporte.ts).
  if (salioAlgo && !agentContext.turnoFallido) void reportarBotResponde("turno");
  // La foto de la llanta que aceptó va DESPUÉS de la confirmación (chat 2979).
  if (salioAlgo && agentContext.fotoDelProducto) {
    await esperar(PAUSA_ENTRE_BLOQUES_MS);
    await enviarFotoDelProducto(conversation.id, from, agentContext.fotoDelProducto);
  }
  // El ticket del cupón va al final y aparte: es lo que el cliente va a buscar
  // días después en el chat. Cubre los dos sitios que emiten en este turno —el
  // compromiso de arriba y la herramienta `agendar_visita`— y no sale si el
  // cliente ya tenía cupón (no se emitió uno nuevo).
  await enviarTicketDeCupon({
    conversationId: conversation.id,
    cycle: conversation.current_cycle,
    to: from,
    emitidoDesde: cuponesDesde,
  });
  if (agentContext.discountNotice) {
    await markDiscountNoticeSent(agentContext.discountNotice.source, agentContext.discountNotice.id);
  }
  emitLiveEvent("message", conversation.id);
  emitLiveEvent("sync", conversation.id);

  // «No gracias» cierra el empuje de ESTA visita sin falsear una venta
  // perdida ni borrar el historial. También cancela lo ya agendado: respetar
  // el no solo durante treinta segundos y escribirle mañana sería insistir.
  if (cierreDelTurno) {
    // Una compra explícitamente terminada («ya compré») queda POR CONFIRMAR:
    // el clasificador la marca (sin llamada de IA) y el asesor decide si fue
    // acá (ganado, con factura) o en otro lado (perdido). Nunca ganado solo.
    // La etapa que deja cada cierre tiene una sola fuente:
    // `etapaDelCierreDelTurno` (domain/cierreTurno.ts). «No gracias» + «ya
    // compré» compró en OTRO lado (CM30) y es perdida; el «no gracias» solo
    // no lo es en ningún negocio (Manuel, 20-nov).
    const etapaDelCierre = etapaDelCierreDelTurno(cierreDelTurno);
    if (etapaDelCierre === "clasificar") {
      await classifyStage(conversation, text, reply);
    } else if (etapaDelCierre === "perdido") {
      await setStage(conversation.id, "perdido", {
        actor: "customer",
        reason: "Cliente dijo que ya compró, justo después de rechazar la oferta (compra en otro lado)",
      }).catch((error) => console.error("⚠️ No se pudo cerrar como perdida tras compra ajena:", error));
    }
    await cancelPendingFollowUps(
      conversation.id,
      `cierre_comercial_del_turno:${cierreDelTurno}`,
      conversation.current_cycle,
    ).catch((error) => console.error("⚠️ No se pudo cancelar seguimiento tras cierre:", error));
    return;
  }

  // Post-turno: primero consolida la etapa y luego agenda contra ese estado.
  // Los seguimientos (Oportunidades) solo se agendan si la Fase 4 está activa.
  const consolidateStage = directReply
    ? Promise.resolve()
    : classifyStage(conversation, text, reply);
  void consolidateStage
    .then(async () => {
      const ph = await getPhaseFlags();
      if (ph.fase4) await scheduleConversationFollowUps(conversation.id);
    })
    .catch((error) => console.error("⚠️ No se pudo programar seguimiento:", error));
}

// UN TURNO VE SOLO LO QUE ATIENDE (chats 29847 y 26561): lo que el cliente
// escribió mientras este turno corría es del siguiente. Ver pipeline/corteDelTurno.ts.
// La promo de temporada mira el teléfono del turno (services/temporadaDelTurno.ts).
// Y lo que reviente o se cuelgue acá adentro le llega a soporte al teléfono
// (services/vigilanciaDelTurno.ts): antes solo quedaba un console.error.
const pipeline = new InboundPipeline(async (job) =>
  conVigilanciaDelTurno(job.from, async () =>
    enElTurno(await ultimoEntranteDe(job.waMessageIds), () => conElTelefonoDelTurno(job.from, () => atenderTurno(job)))));

/**
 * EL PEDIDO DE ASESOR NO SE CONTESTA CON SILENCIO.
 *
 * Se llama desde el ÚNICO sitio que de verdad corta este turno: el corte por
 * `inboundSafety`, que pasa antes de `isBotPaused` y antes de la política. Lo
 * probé primero en esas dos puertas de más abajo y el aviso no salía nunca,
 * porque el turno ya había muerto arriba.
 *
 * Sin esto, el turno donde el cliente pide una persona sale MUDO: no sabe si su
 * mensaje llegó ni cuándo le contestan. En la auditoría del 27-ago eso les pasó
 * a 151 clientes. Ver `domain/pideAsesor.ts`.
 */
async function avisarTraspasoSiLoPidio(
  conversationId: number,
  telefono: string,
  inboundSafety: { requestedHuman: boolean; optedOut: boolean },
): Promise<void> {
  if (!inboundSafety.requestedHuman || inboundSafety.optedOut) return;
  // Con `politica.casosSueltosF06` el aviso sale con su actor propio: el chat ya
  // quedó en manos del asesor y como «bot» lo frenaba `human_control` (F-06,
  // simulador 27-nov: «Asesor» y «Un asesor» quedaban sin respuesta). Depot:
  // como siempre (anotado en el cuadro del sprint para que Manuel decida).
  const providerId = await sendCustomerText(conversationId, telefono, AVISO_DE_TRASPASO,
    politica.casosSueltosF06 ? "handoff_notice" : "bot")
    .catch((error) => { console.warn(`⚠️ Aviso de traspaso no enviado en la conv ${conversationId}:`, error instanceof Error ? error.message : error); return null; });
  await appendMessage(conversationId, "assistant", AVISO_DE_TRASPASO, providerId ?? undefined, {
    authorKind: "bot", status: providerId ? "sent" : "failed", metadata: { oferta: null },
  }).catch(() => undefined);
  console.log(`🤝 Traspaso avisado en la conv ${conversationId}: el cliente pidió un asesor.`);
}

/** Los últimos mensajes del chat (más nuevo primero) con el hecho `ofrece_cita`; lo decide `aceptaLaCita`. */
async function turnoReciente(conversationId: number): Promise<{ direction: string; cita: boolean | null }[]> {
  return sql<{ direction: string; cita: boolean | null }[]>`
    select direction, (metadata->>'ofrece_cita')::boolean as cita from messages
    where conversation_id=${conversationId} and type <> 'note' and (direction='inbound' or author_kind='bot')
    order by created_at desc, id desc limit 12
  `;
}

/**
 * «¿QUÉ TIEMPO DEMORA?» JUSTO DESPUÉS DEL TRASPASO ES POR EL ASESOR (F-06, chat
 * 469, 20-nov: «Un asesor» → «Que tiempo demora» → el bot contestó la hora y
 * media de la instalación). Con la pausa `pidio_asesor` vigente el bot calla,
 * salvo esta pregunta, que se contesta en una línea fija: no hay nada del
 * modelo que decir y el cliente no queda sin respuesta. Solo Competimotor.
 */
async function contestarDemoraDelAsesor(conversationId: number, telefono: string, texto: string): Promise<void> {
  if (!politica.casosSueltosF06) return;
  const n = texto.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  if (!/\b(?:que\s+tiempo|cuanto\s+(?:tiempo|se\s+demora|demora|tarda)|se\s+demora|demora|a\s+que\s+hora\s+me\s+(?:escribe|contesta|llama)|cuando\s+me\s+(?:escribe|contesta|llama))\b/.test(n)) return;
  const [conv] = await sql<{ motivo: string | null; pausa: Date | null }[]>`
    select bot_paused_reason as motivo, bot_paused_until as pausa from conversations where id=${conversationId}
  `;
  if (conv?.motivo !== "pidio_asesor" || !conv.pausa || conv.pausa < new Date()) return;
  const respuesta = "El asesor ya tiene su caso y le escribe por aquí en unos minutos 🤝";
  const providerId = await sendCustomerText(conversationId, telefono, respuesta, "handoff_notice").catch(() => null);
  await appendMessage(conversationId, "assistant", respuesta, providerId ?? undefined, {
    authorKind: "bot", status: providerId ? "sent" : "failed", metadata: { oferta: null },
  }).catch(() => undefined);
  console.log(`⏱️ Conv ${conversationId}: preguntó cuánto demora el asesor; se le contestó.`);
}

// Handlers del webhook: se registran una vez y se re-aplican solos cada vez que
// la instancia de WhatsApp se reconstruye (token pegado desde el panel).
/**
 * Guarda el mensaje del cliente ANTES de que el webhook responda 200, y recién
 * después lo pasa al agrupador.
 *
 * El orden importa: Meta entrega at-least-once y solo reintenta lo que no
 * recibió 200. Si se responde 200 con el mensaje todavía en un buffer en
 * memoria, un reinicio lo borra y Meta nunca lo reenvía — el cliente escribió y
 * nadie se entera. Persistir primero también le da a cada mensaje su propia
 * fila con su wa_message_id, que es lo que permite que la deduplicación
 * definitiva sea la de la base (unique) y no un Map que muere con el proceso.
 */
/**
 * Los botones del último bloque, o null si esa pregunta no es de conjunto
 * cerrado. Nunca lanza: un botón es un atajo, y ningún atajo puede impedir que
 * la respuesta salga como texto.
 */
async function botonesDelUltimoBloque(
  conversation: { id: number; current_cycle: number },
  bloques: readonly string[],
  mensajeDelCliente: string,
): Promise<BloqueConBotones | null> {
  const ultimo = bloques[bloques.length - 1];
  if (!ultimo) return null;
  try {
    const hours = await getStoreHours();
    // El local que ya eligió: en un feriado puede abrir uno y cerrar el otro.
    const [ficha] = await sql<{ nearest_store: string | null }[]>`
      select nearest_store from conversations where id=${conversation.id}
    `;
    const clave = ficha?.nearest_store ? localPorNombre(negocio, ficha.nearest_store)?.claveHorario ?? null : null;
    const propuesta = botonesParaBloque(ultimo, {
      ciclo: conversation.current_cycle,
      mensajeDelCliente,
      bloquesAnteriores: bloques.slice(0, -1),
      estaAbierto: (fecha) => localAbre(hours, clave, fecha),
    });
    if (!propuesta || propuesta.botones.length < 2) return null;
    return {
      ...propuesta,
      botones: propuesta.botones.map((b) => ({ ...b, titulo: recortarTitulo(b.titulo) })),
    };
  } catch (error) {
    console.warn("⚠️ No se pudieron armar los botones; sale como texto:", error);
    return null;
  }
}

/**
 * Manda un bloque del turno: con botones si los hay, y si Meta los rechaza,
 * el MISMO texto plano de siempre. Un botón es un atajo; el cliente nunca se
 * puede quedar sin la pregunta porque el atajo falló (formato, título largo,
 * cuenta sin interactivos…). Si el texto también falla, el error sube como
 * antes y el bloque queda «failed» en el hub.
 */
async function enviarBloque(
  conversationId: number,
  telefono: string,
  bloque: string,
  botones: BloqueConBotones | null,
): Promise<{ sentId: string | undefined; conBotones: BloqueConBotones | null }> {
  if (botones) {
    try {
      return { sentId: await sendCustomerButtons(conversationId, telefono, botones.cuerpo, botones.botones), conBotones: botones };
    } catch (error) {
      console.warn(`⚠️ Meta rechazó los botones en la conv ${conversationId}; sale como texto:`, error);
    }
  }
  return { sentId: await sendCustomerText(conversationId, telefono, bloque), conBotones: null };
}

/**
 * Los botones de las plantillas de visita, como los habría escrito el cliente
 * (19-nov-2026). «Cambiar día» a secas, en el simulador, el bot lo leyó como
 * «sí, el día de siempre» y confirmó la misma fecha: la frase completa dice lo
 * que el cliente quiso decir. Un botón que no está acá entra tal cual.
 */
const FRASE_DE_BOTON: Record<string, string> = {
  "Cambiar día": "No voy a poder ir ese día, quiero cambiar el día de la visita",
  "Agendar otro día": "No pude ir, quiero agendar otro día para ir",
  "Ya no las necesito": "Ya no necesito las llantas",
};

export function textoDeBotonDePlantilla(texto: string): string {
  return FRASE_DE_BOTON[texto] ?? texto;
}

async function recibirMensaje(
  from: string,
  name: string | undefined,
  texto: string,
  waMessageId: string,
  receivedAt: Date,
  /**
   * Id del mensaje NUESTRO que el cliente citó con el reply de WhatsApp
   * (`message.context.id`). Es la única señal que dice, sin adivinar, a qué
   * pregunta está contestando — ver `outboundTextByWaMessageId`.
   */
  quotedWaMessageId: string | null = null,
  /** El anuncio desde el que se abrió el chat, si Meta lo mandó. Ver `domain/anuncio.ts`. */
  anuncio: Anuncio | null = null,
  /**
   * El botón que tocó, si fue un toque: el texto guardado es la traducción
   * («la 2») y el hub muestra además lo que el cliente vio («2 · KENDA KR29»).
   */
  boton: { id: string; titulo: string } | null = null,
): Promise<void> {
  // Si escribe un asesor, su ventana de 24 h se reabre. No lo desvía del
  // pipeline a propósito: un asesor probando el bot tiene que ver que contesta.
  void registrarMensajeDeAsesor(from, receivedAt).catch((error) =>
    console.warn("⚠️ No se pudo refrescar la ventana del asesor:", error),
  );
  // UN «👍» SOBRE UNA VENTA CERRADA NO LA REABRE (auditoría 2-6 sep, conv
  // 16277): «No me interesa» cerró como perdida, el cliente contestó «👍» a la
  // despedida, y el ciclo nuevo saludó y cotizó $511.72. Un acuse sin pedido
  // se guarda en el ciclo cerrado y no se contesta; cualquier otro mensaje
  // reabre como siempre.
  const creada = await getOrCreateConversation(from, name, !esAcuseSimple(texto));
  if (creada.status === "closed") {
    await appendMessage(creada.id, "user", texto, waMessageId, { occurredAt: receivedAt });
    emitLiveEvent("message", creada.id);
    console.log(`🤫 Acuse sobre una venta cerrada en la conv ${creada.id}: se guarda y no se reabre.`);
    return;
  }
  // Chat frío (>15 h sin mensajes de nadie): ciclo nuevo ANTES de guardar este
  // mensaje, para que caiga en la conversación que empieza y no en la que se
  // archiva — y para que el silencio se mida contra el mensaje anterior, no
  // contra este. Ver `reiniciarSiLaMemoriaVencio`.
  const conversation = await reiniciarSiLaMemoriaVencio(creada, receivedAt);
  const metadataEntrante = { ...(anuncio ? { anuncio } : {}), ...(boton ? { boton } : {}) };
  const esNuevo = await appendMessage(conversation.id, "user", texto, waMessageId, {
    occurredAt: receivedAt,
    ...(Object.keys(metadataEntrante).length ? { metadata: metadataEntrante } : {}),
  });
  if (!esNuevo) return; // reentrega de Meta: ya estaba guardado
  emitLiveEvent("message", conversation.id);

  // `/restart`: empezar de cero sin esperar. El mensaje del cliente ya quedó
  // guardado ARRIBA, en el ciclo que se va a archivar, así que el reinicio no
  // pierde el rastro de quién lo pidió. No entra al pipeline: no hay nada que
  // contestarle al agente y hacerlo correr sería gastar un turno de modelo.
  if (esComandoDeReinicio(texto)) {
    // El aviso de reinicio se manda y se guarda ANTES de rotar el ciclo: es la
    // despedida del ciclo que se archiva. Guardado después (como estaba hasta el
    // 31-ago), caía en el ciclo NUEVO y el candado del primer contacto veía «ya
    // hubo saliente»: el «hola» siguiente se iba al agente con herramientas en
    // vez de recibir el saludo — justo lo que el /restart quería probar.
    try {
      const sentId = await sendCustomerText(conversation.id, from, MENSAJE_DE_REINICIO, "owner");
      // Como SYSTEM, no como bot: si cuenta como saliente del vendedor, el
      // siguiente «hola» ya no es primer contacto y se queda sin bienvenida
      // (producción, 31-ago 17:30 y 17:36 — dos veces seguidas).
      await appendMessage(conversation.id, "assistant", MENSAJE_DE_REINICIO, sentId, {
        authorKind: "system", status: "sent", metadata: { oferta: null },
      });
    } catch (error) {
      console.error(`❌ No se pudo avisar del reinicio a ${from}:`, error);
    }
    const reiniciada = await reiniciarConversacion(conversation.id);
    console.log(`🔄 Reinicio manual en la conv ${conversation.id}: ciclo ${reiniciada?.current_cycle ?? "?"}`);
    emitLiveEvent("message", conversation.id);
    emitLiveEvent("sync", conversation.id);
    return;
  }

  // «ESCRIBIENDO…» A LOS 3 SEGUNDOS (Manuel, 17-nov): antes salía recién al
  // terminar de agrupar los mensajes (5 s de espera) y los chequeos, y el
  // cliente sentía que nadie lo leía. La respuesta sale igual que siempre; solo
  // se adelanta la señal. Mismas condiciones que el «escribiendo…» del turno:
  // bot encendido y chat del bot. Un timer por mensaje es inofensivo: Meta lo
  // trata como un solo indicador.
  const conversacionId = conversation.id;
  setTimeout(() => {
    void (async () => {
      if (!(await isBotActive()) && !(await contestaAunApagado(from))) return;
      if (!(await vaAContestarElBot(conversacionId))) return;
      await showTyping(waMessageId);
    })().catch(() => {});
  }, ESCRIBIENDO_TEMPRANO_MS);

  pipeline.push(from, waMessageId, texto, name, receivedAt, quotedWaMessageId);
}

/**
 * «/asesor» (22-nov-2026): lo manda un asesor desde el botón de la app para
 * reabrir su ventana de 24 h. No es un cliente: no entra al pipeline, se le
 * confirma y se le entregan los avisos que tenía pendientes. Un número que no
 * está en la lista de asesores recibe una explicación en vez de una venta.
 */
async function atenderComandoAsesor(from: string, receivedAt: Date): Promise<void> {
  const nombre = await nombreDelAsesor(from).catch(() => null);
  if (nombre && (await registrarMensajeDeAsesor(from, receivedAt))) {
    const pendientes = await entregarAvisosCompletos(from)
      .catch((error) => { console.warn("⚠️ No se pudieron entregar los avisos pendientes:", error); return 0; });
    await sendAdvisorText(respuestaAlAsesor(nombre, pendientes), from)
      .catch((error) => console.warn("⚠️ No se pudo confirmar el /asesor:", error));
    return;
  }
  await sendAdvisorText(
    "Este número no está en la lista de asesores que reciben avisos. Pídele al administrador que lo agregue en el panel: Ajustes → Avisos.",
    from,
  ).catch((error) => console.warn("⚠️ No se pudo contestar el /asesor:", error));
}

/** Cuánto después del mensaje del cliente aparece el «escribiendo…». */
const ESCRIBIENDO_TEMPRANO_MS = 3_000;

setWaHandlers({
  call: manejadoresDeLlamada, // llamada entrante → se contesta por chat (R-26)
  message: async ({ from, name, message, received }) => {
    // Solo marca como leído. El "escribiendo…" se muestra en el pipeline cuando
    // el bot de verdad va a responder (pausado = ni typing ni respuesta).
    void received().catch(() => {});

    const receivedAt = new Date(Number(message.timestamp) * 1000);
    // EL REPLY DE WHATSAPP, que hasta hoy se tiraba a la basura. `context.id` es
    // el id del mensaje citado; un «2» que cita el menú de preferencia es el
    // escalón 2, y el mismo «2» citando la vitrina son dos llantas. Sin este
    // dato el bot tenía que adivinarlo por el texto de los últimos salientes, y
    // el 31-ago 14:04 adivinó mal.
    const citado = message.context?.id ?? null;

    // Reentrega de Meta: se corta ANTES de gastar (16-ago). El deduplicado real
    // sigue estando en `appendMessage`, pero llega al final: para una foto o un
    // audio, la reentrega ya había bajado el media y pagado la llamada a la
    // visión antes de descubrir que el mensaje estaba repetido. Meta reintrega
    // en cuanto el 200 tarda, que es justo lo que pasa mientras se procesa una
    // foto — así que era el caso normal, no el raro.
    if (await yaProcesado(message.id)) {
      console.log(`↩️ Reentrega de Meta ignorada: ${message.id}`);
      return;
    }

    // LO QUE NO SE CONTESTA TAMBIÉN SE GUARDA (25-nov-2026). Una reacción, un
    // `unsupported`, un pedido del catálogo o un aviso de sistema se cortaban
    // con un `break`: ni fila ni log, y después no había forma de saber si el
    // cliente había escrito. Siguen sin despertar al bot, pero el asesor los
    // lee en la app. Ver `domain/entranteMudo.ts`.
    const mudo = entranteMudo(message);
    if (mudo) {
      const convDelMudo = await guardarEntranteMudo(from, name, message.id, mudo, receivedAt);
      if (convDelMudo) emitLiveEvent("message", convDelMudo);
      return;
    }

    switch (message.type) {
      case "text":
        // «/asesor» lo manda un asesor desde la app: no es un cliente (ver abajo).
        if (esComandoAsesor(message.text.body)) { await atenderComandoAsesor(from, receivedAt); break; }
        // El texto entra TAL CUAL y sin esperar a nada: el agrupador (debounce)
        // necesita ver los mensajes en el orden en que llegaron. Los links que
        // traiga se abren después, dentro del pipeline, con el "escribiendo…" ya
        // encendido.
        await recibirMensaje(from, name, message.text.body, message.id, receivedAt, citado,
          anuncioDelReferral((message as { referral?: unknown }).referral));
        break;
      case "interactive": {
        // UN TOQUE ES UN MENSAJE DE TEXTO.
        //
        // Se traduce al texto que el cliente habría escrito y entra por el
        // MISMO pipeline: el agente, los candados y los parsers de siempre.
        // Así el bot no tiene un camino nuevo que mantener, y un cliente que
        // ignora los botones y escribe recorre exactamente el mismo flujo.
        // La unión de la librería discrimina por la clave presente, así que se
        // estrecha con `in`: un `interactive` que no sea respuesta a un botón
        // ni a una lista (un flow, por ejemplo) se ignora sin romper nada.
        const inter = message.interactive;
        const respuesta = "button_reply" in inter
          ? inter.button_reply
          : "list_reply" in inter
            ? inter.list_reply
            : null;
        if (!respuesta) break;
        const conv = await getOrCreateConversation(from, name);
        await recibirMensaje(
          from,
          name,
          textoDeBoton(respuesta.id, respuesta.title, conv.current_cycle),
          message.id,
          receivedAt,
          citado,
          null,
          { id: respuesta.id, titulo: respuesta.title },
        );
        break;
      }
      // TOQUE A UN BOTÓN DE PLANTILLA (19-nov-2026). Meta no lo manda como
      // `interactive` sino como `button` (`{ text, payload }`), y hasta hoy se
      // perdía. Dos casos:
      // - El «Listo» del aviso de la mañana: es de un asesor. Su ventana ya se
      //   reabre con el toque; se le confirma y NO entra al pipeline (el bot de
      //   ventas no tiene nada que contestarle a «Listo»).
      // - Un cliente tocando «Sí voy» / «Cambiar día» de un seguimiento: entra
      //   como si lo hubiera escrito, igual que los botones interactivos.
      case "button": {
        const boton = (message as unknown as { button?: { text?: string; payload?: string } }).button;
        const texto = boton?.text?.trim() || boton?.payload?.trim();
        if (!texto) break;
        if (texto === BOTON_LISTO && (await registrarMensajeDeAsesor(from, receivedAt))) {
          await sendAdvisorText("✅ Listo. Hoy te llegan los avisos de clientes del bot.", from)
            .catch((error) => console.warn("⚠️ No se pudo confirmar el «Listo» del asesor:", error));
          break;
        }
        // «Ver aviso» (20-nov): el aviso le llegó como plantilla porque su
        // ventana estaba cerrada. El toque la reabre: se le mandan completos.
        if (texto === BOTON_VER_AVISO && (await registrarMensajeDeAsesor(from, receivedAt))) {
          const n = await entregarAvisosCompletos(from)
            .catch((error) => { console.warn("⚠️ No se pudieron entregar los avisos completos:", error); return 0; });
          if (!n) {
            await sendAdvisorText("✅ Listo. Desde ahora te llegan los avisos del bot.", from)
              .catch((error) => console.warn("⚠️ No se pudo confirmar el «Ver aviso» del asesor:", error));
          }
          break;
        }
        await recibirMensaje(from, name, textoDeBotonDePlantilla(texto), message.id, receivedAt, citado);
        break;
      }
      case "location":
        await recibirMensaje(
          from,
          name,
          `[El cliente compartió su ubicación: lat ${message.location.latitude}, lng ${message.location.longitude}]`,
          message.id,
          receivedAt,
        );
        break;
      case "image": {
        // La foto se transcribe y entra como texto normal: el debounce la junta
        // con lo que el cliente escriba alrededor y extractTireSizes le saca la
        // medida sola. El ack a Meta ya salió arriba (received()), así que el
        // await de la descarga+visión no arriesga un reintento del webhook.
        const media = await downloadMedia(message.image.id);
        // El archivo se guarda para que el asesor lo abra en el panel (039).
        await guardarMedio({ waMessageId: message.id, kind: "image", waMediaId: message.image.id, mime: media?.mimeType, bytes: media?.bytes });
        const caption = message.image.caption?.trim();
        const visionConversation = await getOrCreateConversation(from, name);
        const leido = media ? await describirFotoDeLlanta(media.bytes, media.mimeType, caption, {
          conversationId: visionConversation.id,
          stage: visionConversation.stage,
        }) : null;
        // El caption es lo que el cliente ESCRIBIÓ junto a la foto («Esa llanta
        // mi amigo, a como me da») — perderlo era perder la pregunta.
        // El marcador es un HECHO del sistema, no palabras del cliente: lo arma y
        // lo lee un solo dueño (`domain/medioDelCliente.ts`, Sprint 3 9-dic).
        const cuerpo = marcadorDeFoto(leido);
        await recibirMensaje(
          from,
          name,
          caption ? `${cuerpo}\n${caption}` : cuerpo,
          message.id,
          receivedAt,
          citado,
        );
        break;
      }
      case "audio": {
        // La nota de voz se transcribe y entra como texto normal: el debounce la
        // junta con lo que el cliente escriba alrededor y extractTireSizes le
        // saca la medida sola. El ack a Meta ya salió arriba (received()), así
        // que el await de la descarga+transcripción no arriesga un reintento del
        // webhook.
        const media = await downloadMedia(message.audio.id);
        await guardarMedio({ waMessageId: message.id, kind: "audio", waMediaId: message.audio.id, mime: media?.mimeType, bytes: media?.bytes });
        const dicho = media ? await transcribirAudio(media.bytes, media.mimeType) : null;
        const cuerpo = marcadorDeAudio(dicho);
        await recibirMensaje(from, name, cuerpo, message.id, receivedAt);
        break;
      }
      case "document": {
        // Mucha gente manda la foto del costado con la opción «Documento» de
        // WhatsApp, para que no se comprima: llega como `document` con mime
        // image/*, no como `image`. Antes caía en el `default` y se descartaba
        // sin dejar rastro — sin fila en `messages`, sin evento en el panel, sin
        // seguimiento y sin respuesta. Desde fuera parecía el bot caído.
        const mime = (message.document.mime_type ?? "").toLowerCase();
        if (mime.startsWith("image/")) {
          const media = await downloadMedia(message.document.id);
          await guardarMedio({ waMessageId: message.id, kind: "image", waMediaId: message.document.id, mime: media?.mimeType, bytes: media?.bytes, filename: message.document.filename });
          const caption = message.document.caption?.trim();
          const docConversation = await getOrCreateConversation(from, name);
          const leido = media ? await describirFotoDeLlanta(media.bytes, media.mimeType, caption, {
            conversationId: docConversation.id,
            stage: docConversation.stage,
          }) : null;
          const cuerpo = marcadorDeFoto(leido, { comoDocumento: true });
          await recibirMensaje(
            from,
            name,
            caption ? `${cuerpo}\n${caption}` : cuerpo,
            message.id,
            receivedAt,
          );
        } else {
          // El bot no lo lee, pero el asesor sí lo puede abrir en el panel.
          await bajarYGuardarMedio(
            { waMessageId: message.id, kind: "document", waMediaId: message.document.id, mime: message.document.mime_type, filename: message.document.filename },
            downloadMedia,
          );
          await recibirMensaje(
            from,
            name,
            MARCADOR_DE_ARCHIVO,
            message.id,
            receivedAt,
          );
        }
        break;
      }
      default: {
        // Reacciones, `unsupported` y avisos de sistema ya se guardaron arriba
        // (`entranteMudo`) sin despertar al bot: aquí no llegan.
        //
        // Lo demás que el bot no sabe leer —video, sticker, contacto— SÍ se
        // registra, aunque no se pueda interpretar: así queda la fila, el panel
        // lo muestra, el seguimiento se agenda y el agente contesta algo. Un
        // cliente que graba un video del costado de la llanta y no recibe nada
        // es un lead que se pierde en silencio, y desde fuera parece el bot
        // caído.
        // Video y sticker: el bot no los lee, pero el archivo se guarda para el panel.
        if (message.type === "video" || message.type === "sticker") {
          const adjunto = (message as unknown as Record<string, { id?: string; mime_type?: string } | undefined>)[message.type];
          if (adjunto?.id) {
            await bajarYGuardarMedio(
              { waMessageId: message.id, kind: message.type, waMediaId: adjunto.id, mime: adjunto.mime_type },
              downloadMedia,
            );
          }
        }
        // QUÉ se le pide depende de dónde está la venta. Pedirle la medida a
        // quien ya tiene la visita confirmada es reiniciar una conversación que
        // iba bien: conv 18821 (sticker tras «Correcto todo bien gracias» →
        // «Envíeme la medida escrita»), conv 16982 (sticker con cotización y
        // visita → saludo y guía de medida otra vez). Ver
        // `domain/mensajeQueNoSeLee.ts`.
        const convDelSticker = await getOrCreateConversation(from, name);
        await recibirMensaje(
          from,
          name,
          textoParaMensajeQueNoSeLee(await estadoDeLaVenta(convDelSticker.id, convDelSticker.current_cycle)),
          message.id,
          receivedAt,
        );
        break;
      }
    }
  },
  status: async ({ status, id, timestamp, error, conversation, pricing }) => {
    const conversationId = await recordMessageStatus(id, status, {
      error: error ?? null,
      conversation: conversation ?? null,
      pricing: pricing ?? null,
    }, new Date(Number(timestamp) * 1000));
    emitLiveEvent("status", conversationId ?? undefined);
    if (conversationId) emitLiveEvent("message", conversationId);
  },
});

// Aplica el esquema al arrancar (idempotente) → deploy sin paso manual de migración.
await ensureSchema();
console.log("✅ Esquema de base de datos listo");
// La promoción que venía escrita en el código (Black Friday de Competimotor)
// pasa una vez a la pestaña Promociones, antes de armar el primer catálogo.
await sembrarPromocionDeLaPolitica();
await sembrarDescuentoDeSiempre();
await sembrarPromocionDeTemporada();
await sembrar4x3DeAjustes();
// Calentar las métricas ya no frena el arranque (26-oct): con la base cargada
// esa consulta tardaba y el contenedor no llegaba a contestar /health a tiempo.
void getHubMetrics().catch((error) => console.warn("⚠️ No se pudieron precalentar las métricas:", error instanceof Error ? error.message : error));

// El canal se resuelve desde DB (settings) con respaldo del entorno. Sin
// credenciales completas, el webhook queda inactivo y se activa en caliente al
// guardar el canal desde el panel (PUT /api/channel → reloadWa).
const wa = await initWa();
const channel = await getPublicChannelConfig();
const phases = await getPhaseFlags();
console.log(
  wa
    ? `✅ Canal de WhatsApp listo (token: ${channel.tokenSource})`
    : "⚠️  Canal de WhatsApp sin configurar — el webhook está inactivo hasta llenarlo desde el panel.",
);
console.log(
  `✅ Fase activa: ${activeLevel(phases)} (fase2=${phases.fase2}, fase3=${phases.fase3}, fase4=${phases.fase4})`,
);

startCatalogSync();
startVentasConfirmadasSync();

// Seguimientos: se levantan aquí salvo que haya un servicio dedicado
// (FOLLOW_UP_WORKER=externo). Sin esto, un deploy sin servicio worker deja los
// seguimientos apagados en silencio.
startEmbeddedFollowUpWorker();
// El saldo de OpenAI se revisa cada pocos minutos y avisa a soporte una vez al
// cruzar el umbral (services/saldoDeIA.ts). No hace nada hasta que soporte anota un saldo.
iniciarVigilanciaDelSaldo();

const app = createServer();
void validarCanaryAlArrancar();
void recuperarFrenoDelLaboratorio();
void planAlDia();
instalarCompuertaDeTemporada();
app.listen(config.port, () => {
  console.log(`🚀 AutoVenta escuchando en :${config.port}`);
  void crearIndicesEnSegundoPlano();
  void notifyPendingHumanRequests()
    .then((sent) => {
      if (sent) console.log(`📲 ${sent} solicitud(es) humana(s) pendiente(s) notificadas al asesor`);
    })
    .catch((error) => console.error("⚠️ No se pudieron recuperar avisos pendientes al asesor:", error));
});


/**
 * Dónde está la venta, para decidir qué se hace con un mensaje que el bot no
 * puede leer. Ver `domain/mensajeQueNoSeLee.ts`.
 */
async function estadoDeLaVenta(conversationId: number, cycle: number) {
  const [fila] = await sql<{
    tiene_medida: boolean; vio_opciones: boolean; tiene_cotizacion: boolean; tiene_visita: boolean;
  }[]>`
    select
      (c.tire_size is not null) as tiene_medida,
      (c.visit_date is not null) as tiene_visita,
      exists(select 1 from messages m
        where m.conversation_id=c.id and m.cycle=${cycle} and m.metadata->>'piece'='options') as vio_opciones,
      exists(select 1 from quotes q
        where q.conversation_id=c.id and q.cycle=${cycle}) as tiene_cotizacion
    from conversations c where c.id=${conversationId}
  `;
  return {
    tieneMedida: Boolean(fila?.tiene_medida),
    vioOpciones: Boolean(fila?.vio_opciones),
    tieneCotizacion: Boolean(fila?.tiene_cotizacion),
    tieneVisita: Boolean(fila?.tiene_visita),
  };
}
