/**
 * Worker de seguimientos dentro del proceso HTTP.
 *
 * El diseño original lo tiene como servicio aparte (`npm run start:worker`),
 * y eso sigue siendo lo preferible cuando existe. El problema es lo que pasa
 * cuando NO existe: `/health` reporta `worker.ok=false`, los seguimientos no
 * salen, y el bot sigue contestando como si nada — el fallo es invisible desde
 * el lado del cliente. Pasó en staging: el latido nunca se escribió porque el
 * servicio dedicado no estaba corriendo.
 *
 * Por eso el proceso HTTP lo levanta por defecto. Si el servicio dedicado ya
 * existe se apaga con `FOLLOW_UP_WORKER=externo`. Correr los dos a la vez
 * tampoco corrompe nada — los jobs se reclaman con `FOR UPDATE SKIP LOCKED` y
 * lease — pero duplica trabajo, así que conviene declarar cuál manda.
 */
// El procesador y el bucle se cargan en caliente dentro de `supervisar`: así
// este módulo no arrastra config/DB solo por preguntar si le toca correr
// (`/health` y las pruebas lo importan sin querer levantar nada).
import { hostname } from "node:os";

/** Espera entre reintentos cuando el bucle del worker se cae entero. */
const RELANZAR_MS = 15_000;

/** Cada cuánto se revisa si el bot está apagado con clientes esperando. */
const VIGILANCIA_MS = 5 * 60_000;

/**
 * Cada cuánto se buscan las visitas de mañana. Un cuarto de hora sobra: la
 * ventana de envío dura diez horas y el aviso sale una sola vez por cliente y
 * por fecha. Revisar más seguido no adelanta nada.
 */
const VISITAS_MS = 15 * 60_000;
const LATIDO_DE_NEUMO_MS = 5 * 60_000;

/**
 * ¿Le toca a este proceso correr el worker? Solo se apaga con la señal
 * explícita: cualquier otro valor (o ninguno) deja el worker encendido, que es
 * el estado seguro — un seguimiento de más se ve; uno de menos, no.
 */
export function shouldRunEmbeddedWorker(env: NodeJS.ProcessEnv = process.env): boolean {
  const modo = (env.FOLLOW_UP_WORKER ?? "").trim().toLowerCase();
  return modo !== "externo" && modo !== "external";
}

function esperar(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, ms);
    signal.addEventListener("abort", () => {
      clearTimeout(timer);
      resolve();
    }, { once: true });
  });
}

/**
 * Decisión pura del watchdog de bot apagado.
 *
 * El 6-ago el bot quedó apagado desde las 13:16 y entraron 139 mensajes de 38
 * clientes sin que nadie se enterara: apagar el bot no apaga el WhatsApp, así
 * que los mensajes siguen llegando y nadie los contesta. Esto avisa.
 *
 * La clave de deduplicación baja a HORAS apagadas a propósito: se quiere un
 * recordatorio por hora mientras dure el apagón, no una alerta cada 5 minutos
 * (eso sería ruido y el dueño lo terminaría ignorando, que es justo el fallo
 * que se quiere evitar).
 *
 * Se separa de la consulta para poder probar la regla sin base de datos.
 */
export function debeAlertarBotApagado(
  estado: { activo: boolean; apagadoAt: string | null },
  clientesEsperando: number,
  ahora: Date,
): { alertar: boolean; dedupeKey: string } | null {
  // Encendido: no hay nada que vigilar. Sin apagadoAt tampoco hay apagón que
  // fechar (instalación que nunca se encendió), y alertar ahí sería ruido.
  if (estado.activo || !estado.apagadoAt) return null;
  if (clientesEsperando <= 0) return null;
  const desde = new Date(estado.apagadoAt).getTime();
  if (Number.isNaN(desde)) return null;
  const minutosApagado = Math.max(0, (ahora.getTime() - desde) / 60_000);
  return {
    alertar: true,
    dedupeKey: `bot_apagado:${estado.apagadoAt}:${Math.floor(minutosApagado / 60)}`,
  };
}

/**
 * Cuenta clientes esperando y, si toca, alerta. Nunca lanza: el watchdog vigila
 * al worker, no puede ser quien lo tumbe.
 */
async function vigilarBotApagado(): Promise<void> {
  const [{ sql }, { getBotPower }, { createBotAlert }, { notifyAdvisor }] = await Promise.all([
    import("../db/client.js"),
    import("../services/botPower.js"),
    import("../services/followUps.js"),
    import("../services/advisorNotifications.js"),
  ]);

  const estado = await getBotPower();
  if (estado.activo || !estado.apagadoAt) return;

  // Conversaciones con mensajes del cliente posteriores al apagón donde el
  // último mensaje NO es del negocio: nadie contestó, ni el bot ni un humano.
  const esperando = await sql<{ id: number; cycle: number }[]>`
    select c.id, c.current_cycle as cycle
    from conversations c
    where exists (
            select 1 from messages m
            where m.conversation_id = c.id
              and m.direction = 'inbound'
              and m.created_at >= ${estado.apagadoAt}
          )
      and (
        select m2.direction from messages m2
        where m2.conversation_id = c.id
        order by m2.created_at desc limit 1
      ) = 'inbound'
    order by c.id desc
  `;

  const decision = debeAlertarBotApagado(estado, esperando.length, new Date());
  if (!decision?.alertar) return;

  // La alerta cuelga de la conversación más reciente que quedó sin respuesta:
  // bot_alerts y las notificaciones son por conversación, y esa es la que el
  // dueño va a querer abrir primero.
  const ancla = esperando[0];
  const horas = Math.floor(
    (Date.now() - new Date(estado.apagadoAt).getTime()) / 3_600_000,
  );
  const resumen = `El bot está APAGADO y ${esperando.length} clientes escribieron sin respuesta`;
  // El motivo que escribió quien lo apagó va en el recordatorio: sin él, a las
  // 3 horas nadie se acuerda de si fue por pruebas o por catálogo desactualizado
  // — y esa es justo la información que decide si ya se puede volver a prender.
  const porQue = estado.motivo ? ` Motivo del apagado: «${estado.motivo}».` : "";
  const razon = `Apagado desde ${estado.apagadoAt} (${horas} h).${porQue} ${esperando.length} conversaciones tienen un mensaje del cliente como último mensaje.`;
  const accion = "Enciende el bot desde el panel o contesta a mano esas conversaciones.";

  await createBotAlert({
    conversationId: ancla.id,
    cycle: ancla.cycle,
    type: "bot_apagado_con_clientes",
    priority: "high",
    summary: resumen,
    exactReason: razon,
    suggestedAction: accion,
    dedupeKey: decision.dedupeKey,
  });
  await notifyAdvisor({
    conversationId: ancla.id,
    cycle: ancla.cycle,
    eventType: "bot_apagado_con_clientes",
    dedupeKey: decision.dedupeKey,
    title: resumen,
    reason: razon,
    action: accion,
  });
}

/** Bucle del watchdog: revisa cada ~5 min mientras viva el proceso. */
async function supervisarBotApagado(signal: AbortSignal): Promise<void> {
  while (!signal.aborted) {
    try {
      await vigilarBotApagado();
    } catch (error) {
      console.warn(
        "⚠️ Watchdog de bot apagado falló:",
        error instanceof Error ? error.message : error,
      );
    }
    await esperar(VIGILANCIA_MS, signal);
  }
}

/**
 * Bucle de las visitas: las de mañana y las de hoy.
 *
 * Va aparte del worker de seguimientos porque ese se corta en seco cuando el
 * bot está apagado, y este NO debe cortarse: el aviso es para una persona, no
 * un mensaje al cliente. Con el bot apagado es cuando más falta hace — nadie
 * más va a acordarse de que mañana viene alguien.
 *
 * Los dos barridos se cobran por separado: si el de mañana se cae contra la
 * base, el de hoy —que es el urgente— tiene que salir igual.
 */
async function supervisarVisitas(signal: AbortSignal): Promise<void> {
  const barridos = [
    { etiqueta: "mañana", icono: "📅", correr: "revisarVisitasDeManana" },
    { etiqueta: "hoy", icono: "🎯", correr: "revisarVisitasDeHoy" },
  ] as const;
  while (!signal.aborted) {
    for (const barrido of barridos) {
      try {
        const visitAlerts = await import("../services/visitAlerts.js");
        const avisados = await visitAlerts[barrido.correr]();
        if (avisados > 0) {
          console.log(`${barrido.icono} ${avisados} aviso(s) de visita para ${barrido.etiqueta}`);
        }
      } catch (error) {
        console.warn(
          `⚠️ Recordatorio de visitas (${barrido.etiqueta}) falló:`,
          error instanceof Error ? error.message : error,
        );
      }
    }
    await esperar(VISITAS_MS, signal);
  }
}

/**
 * El reloj del chat olvidado (29-ago): cada cuarto de hora se buscan chats
 * asignados a un humano cuyo último mensaje del cliente lleva 12 h sin
 * respuesta, se devuelven al bot y el bot contesta. Ver
 * `hubMaintenance.rescatarChatsOlvidados` — ahí viven la regla, los excluidos
 * (opt-out, cliente molesto) y la alerta que le avisa al asesor.
 */
async function supervisarChatsOlvidados(signal: AbortSignal): Promise<void> {
  while (!signal.aborted) {
    try {
      const { rescatarChatsOlvidados } = await import("../services/hubMaintenance.js");
      const rescatados = await rescatarChatsOlvidados();
      if (rescatados.length > 0) {
        console.log(
          `⏰ ${rescatados.length} chat(s) olvidados por el asesor devueltos al bot: ` +
          rescatados.map((r) => `${r.id}:${r.resultado}`).join(", "),
        );
      }
    } catch (error) {
      console.warn("⚠️ El rescate de chats olvidados falló:", error instanceof Error ? error.message : error);
    }
    await esperar(VISITAS_MS, signal);
  }
}

/**
 * El cliente al que se le dijo «un asesor ya la está revisando» y nadie le
 * escribió en una hora de atención: aviso a soporte por la app (22-dic-2026).
 * Corre aunque el bot esté apagado: esos clientes siguen esperando.
 */
async function supervisarCasosSinAsesor(signal: AbortSignal): Promise<void> {
  while (!signal.aborted) {
    try {
      const { avisarCasosSinAsesor } = await import("../services/casosSinAsesor.js");
      const casos = await avisarCasosSinAsesor();
      if (casos.length) console.log(`⏰ ${casos.length} cliente(s) esperando a un asesor, avisado a soporte: ${casos.join(", ")}`);
    } catch (error) {
      console.warn("⚠️ La vigilancia de casos sin asesor falló:", error instanceof Error ? error.message : error);
    }
    await esperar(VISITAS_MS, signal);
  }
}

/**
 * Bucle de las ventanas de 24 h de los asesores.
 *
 * Comparte el ritmo de las visitas y el motivo para no depender del bot: si el
 * bot está apagado, los avisos a personas son lo único que queda funcionando.
 * La ventana se cierra sola con el paso del tiempo, así que este es de los
 * pocos vigilantes que tiene algo que hacer aunque nadie escriba.
 */
async function supervisarVentanas(signal: AbortSignal): Promise<void> {
  while (!signal.aborted) {
    try {
      const { revisarVentanasDeAsesores } = await import("../services/advisorWindow.js");
      const avisados = await revisarVentanasDeAsesores();
      if (avisados > 0) console.log(`📵 ${avisados} asesor(es) por quedarse sin ventana de WhatsApp`);
    } catch (error) {
      console.warn(
        "⚠️ Revisión de ventanas de asesores falló:",
        error instanceof Error ? error.message : error,
      );
    }
    await esperar(VISITAS_MS, signal);
  }
}

/**
 * El aviso de la mañana a los asesores (19-nov-2026): una plantilla con el
 * botón «Listo» que, al tocarlo, deja abierta su ventana de 24 h. Mismo ritmo
 * de cuarto de hora: la condición «ya son las 8» dura toda la mañana y lo que
 * evita duplicados es el candado por día en `enviarAvisoDeLaManana`.
 */
async function supervisarAvisoDeLaManana(signal: AbortSignal): Promise<void> {
  while (!signal.aborted) {
    try {
      const { enviarAvisoDeLaManana } = await import("../services/avisoDeLaManana.js");
      const r = await enviarAvisoDeLaManana();
      if (r) {
        console.log(`🌅 Aviso de la mañana: ${r.enviados}/${r.total} asesor(es)` +
          (r.fallos.length ? ` · fallaron: ${r.fallos.map((f) => f.nombre).join(", ")}` : ""));
      }
    } catch (error) {
      console.warn("⚠️ Aviso de la mañana falló:", error instanceof Error ? error.message : error);
    }
    await esperar(VISITAS_MS, signal);
  }
}

/**
 * Los mensajes al cliente alrededor de su visita (19-nov-2026): el recordatorio
 * de la víspera, el de la mañana de la visita y el «no llegó» del día siguiente. Cada barrido mira su propia
 * ventana horaria y la tabla `recordatorios_visita` evita duplicados aunque el
 * bucle pase cada cuarto de hora o el proceso se reinicie.
 */
async function supervisarRecordatoriosDeVisita(signal: AbortSignal): Promise<void> {
  while (!signal.aborted) {
    for (const tipo of ["recordatorio", "hoy", "no_llego"] as const) {
      try {
        const { barrerRecordatorios } = await import("../services/recordatoriosDeVisita.js");
        const r = await barrerRecordatorios(tipo);
        if (r && (r.enviados || r.fallos)) {
          console.log(`📨 ${{ recordatorio: "Recordatorio de visita", hoy: "Recordatorio del día de la visita", no_llego: "No llegó" }[tipo]}: ${r.enviados} enviado(s), ${r.omitidos} omitido(s), ${r.fallos} fallo(s)`);
        }
      } catch (error) {
        console.warn(`⚠️ Recordatorios de visita (${tipo}) fallaron:`, error instanceof Error ? error.message : error);
      }
    }
    await esperar(VISITAS_MS, signal);
  }
}

/**
 * Bucle del reporte del día.
 *
 * Comparte el ritmo de las visitas por la misma razón: la condición «ya son las
 * 20:00» se cumple durante toda la noche, no en un instante, así que revisar
 * cada cuarto de hora basta y sobra. Lo que impide que salgan cuatro reportes
 * por hora es el candado por día dentro de `enviarReporteDiario`, no el ritmo
 * de este bucle — y esa es la única defensa que sobrevive a un reinicio.
 */
async function supervisarReporteDiario(signal: AbortSignal): Promise<void> {
  while (!signal.aborted) {
    try {
      const { enviarReporteDiario } = await import("../services/dailyReportDelivery.js");
      const resultado = await enviarReporteDiario();
      if (resultado.enviado) {
        console.log(`📊 Reporte del día enviado a ${resultado.destinatarios} asesor(es)`);
      }
    } catch (error) {
      console.warn(
        "⚠️ Reporte del día falló:",
        error instanceof Error ? error.message : error,
      );
    }
    await esperar(VISITAS_MS, signal);
  }
}

/**
 * Pre-facturas del mes (IA + mantenimiento) al dueño, apenas cierra el mes en
 * Quito. Mismo ritmo que el reporte: la condición «ya es otro mes» dura todo el
 * mes, y lo que impide duplicados es el candado por mes dentro de
 * `enviarPrefacturas`. Si Meta rechaza, el reintento tiene tope y espera
 * (ver `puedeIntentarPrefactura`): este giro solo pregunta, no insiste.
 */
async function supervisarPrefacturas(signal: AbortSignal): Promise<void> {
  while (!signal.aborted) {
    try {
      const { enviarPrefacturas } = await import("../services/prefacturaMensual.js");
      await enviarPrefacturas();
    } catch (error) {
      console.warn("⚠️ Pre-facturas del mes fallaron:", error instanceof Error ? error.message : error);
    }
    await esperar(VISITAS_MS, signal);
  }
}

/**
 * El latido de Neumo, el que lee los chats y mejora el bot (docs/neumo/README.md).
 * El candado por hora vive adentro. Solo corre en Railway: una copia local o el
 * simulador gastarían IA leyendo chats de mentira. `NEUMO_LATIDO=1` lo prende afuera.
 */
async function supervisarNeumo(signal: AbortSignal): Promise<void> {
  const { RAILWAY_ENVIRONMENT_ID, RAILWAY_ENVIRONMENT_NAME = "", RAILWAY_SERVICE_NAME = "" } = process.env;
  const deVerdad = RAILWAY_ENVIRONMENT_ID && !/staging/i.test(`${RAILWAY_ENVIRONMENT_NAME} ${RAILWAY_SERVICE_NAME}`);
  if (!deVerdad && process.env.NEUMO_LATIDO !== "1") return;
  while (!signal.aborted) {
    await esperar(LATIDO_DE_NEUMO_MS, signal);
    if (signal.aborted) return;
    try {
      const { latido } = await import("../services/neumo.js");
      await latido();
    } catch (error) {
      console.warn("⚠️ El latido de Neumo falló:", error instanceof Error ? error.message : error);
    }
  }
}

/**
 * Supervisa el bucle: si revienta (por ejemplo, la base se cae un momento) lo
 * vuelve a levantar. En el servicio dedicado ese trabajo lo hacía Railway
 * reiniciando el proceso; aquí no puede morirse el HTTP por culpa del worker.
 */
async function supervisar(workerId: string, signal: AbortSignal): Promise<void> {
  const [{ processFollowUpJob }, { startFollowUpWorker }] = await Promise.all([
    import("../services/followUpProcessor.js"),
    import("./followUpWorker.js"),
  ]);
  const opciones = {
    workerId,
    pollMs: Number(process.env.FOLLOW_UP_POLL_MS ?? 5_000),
    batchSize: Number(process.env.FOLLOW_UP_BATCH_SIZE ?? 10),
    leaseMinutes: Number(process.env.FOLLOW_UP_LEASE_MINUTES ?? 5),
  };
  while (!signal.aborted) {
    try {
      await startFollowUpWorker(processFollowUpJob, opciones, signal);
      return; // salida limpia: solo ocurre al abortar
    } catch (error) {
      console.error("❌ El worker de seguimientos se cayó; se relanza en 15 s:", error);
      await esperar(RELANZAR_MS, signal);
    }
  }
}

/**
 * Arranca el worker en este proceso (si le toca) y devuelve el control de
 * inmediato: el bucle vive en segundo plano y se detiene con SIGTERM/SIGINT.
 */
export function startEmbeddedFollowUpWorker(): void {
  if (!shouldRunEmbeddedWorker()) {
    console.log("⏭️  Worker de seguimientos delegado al servicio externo (FOLLOW_UP_WORKER=externo)");
    return;
  }
  const controller = new AbortController();
  for (const signal of ["SIGTERM", "SIGINT"] as const) {
    process.once(signal, () => controller.abort());
  }
  console.log("✅ Worker de seguimientos activo dentro del proceso HTTP");
  void supervisar(`http:${hostname()}:${process.pid}`, controller.signal);
  // Bucles aparte: con el bot apagado el worker de seguimientos se corta antes
  // de hacer nada, y es justo entonces cuando hay que vigilar y avisar.
  void supervisarBotApagado(controller.signal);
  void supervisarChatsOlvidados(controller.signal);
  void supervisarCasosSinAsesor(controller.signal);
  void supervisarVisitas(controller.signal);
  void supervisarVentanas(controller.signal);
  void supervisarAvisoDeLaManana(controller.signal);
  void supervisarRecordatoriosDeVisita(controller.signal);
  void supervisarReporteDiario(controller.signal);
  void supervisarPrefacturas(controller.signal);
  void supervisarNeumo(controller.signal);
}
