/**
 * Guardar y leer la OFERTA DE COTIZAR como hecho (`domain/ofertaVigente.ts`).
 *
 * Escriben las tres puertas que guardan lo que el bot le manda al cliente
 * —turno (`index.ts`), retomada (`resumeBot.ts`) y seguimiento
 * (`followUpProcessor.ts`)—, una vez, sobre el texto que se está enviando, en
 * `metadata.oferta` del mensaje. Si la puerta ya sabía qué ofreció (la
 * equivalente de `generar_cotizacion`, el menú de `preparar_opciones`, el
 * «¿Cuál le cotizo?» de la ruta directa), lo declara y manda lo declarado.
 *
 * Leen el agente, la ruta directa, los candados de `generar_cotizacion` y el
 * Guardián, todos con `leerOfertaVigente`.
 */
import { sql } from "../db/client.js";
import { findByCode, searchBySize } from "./catalog.js";
import { codigoDeLoOfrecido } from "../domain/ofertaAceptada.js";
import { extractTireSizes, parseTireSize } from "../domain/tireSize.js";
import {
  elTurnoNombraOtra, ofertaEnElTexto, ofertaVigente, ofreceDosLlantas, textoDeLaOferta, type FilaDelHilo, type OfertaDeCotizar, type OfertaLeida, type OpcionDeLamina,
} from "../domain/ofertaVigente.js";
import { soloLoDelTurno } from "../pipeline/corteDelTurno.js";

/** La última lámina del ciclo, para resolver qué llanta nombra la oferta. */
async function laminaVigente(conversationId: number, cycle: number): Promise<OpcionDeLamina[]> {
  const [pieza] = await sql<{ codes: unknown }[]>`
    select metadata->'codes' as codes from messages
    where conversation_id=${conversationId} and cycle=${cycle} and metadata->>'piece'='options'
    order by created_at desc, id desc limit 1
  `;
  const codigos = Array.isArray(pieza?.codes) ? pieza.codes.map(String) : [];
  return codigos
    .map((codigo) => findByCode(codigo))
    .filter((p): p is NonNullable<typeof p> => Boolean(p))
    .map((p) => ({ codigo: p.code, marca: p.brand ?? "", diseno: p.design ?? "", medida: p.sizeLabel ?? null }));
}

/**
 * Las llantas del catálogo en la medida de la oferta: las medidas que nombra el
 * texto enviado o, si no nombra ninguna, la de la ficha. Sin medida, nada: sin
 * ella «MAP5» son todas las medidas de ese modelo y no se decide ninguna.
 */
async function llantasDeLaMedida(conversationId: number, texto: string): Promise<OpcionDeLamina[]> {
  let medidas = extractTireSizes(texto);
  if (!medidas.length) {
    const [ficha] = await sql<{ tire_size: string | null }[]>`
      select tire_size from conversations where id=${conversationId}
    `;
    const deLaFicha = ficha?.tire_size ? parseTireSize(ficha.tire_size) : null;
    medidas = deLaFicha ? [deLaFicha] : [];
  }
  return medidas
    .flatMap((medida) => searchBySize(medida))
    .filter((p) => p.availability !== "out")
    .map((p) => ({ codigo: p.code, marca: p.brand ?? "", diseno: p.design ?? "", medida: p.sizeLabel ?? null }));
}

/**
 * El metadato que lleva el mensaje que se está enviando: `{ oferta }`, con
 * `null` cuando el texto no ofrece cotizar. Que la clave exista siempre es lo
 * que distingue un hilo con hechos de uno anterior a este cambio.
 */
export async function metadataDeOferta(
  conversationId: number,
  cycle: number,
  textoEnviado: string | null | undefined,
  declarada?: OfertaDeCotizar | null,
): Promise<{ oferta: OfertaDeCotizar | null }> {
  try {
    const declaradaEnCatalogo = declarada?.codigo ? findByCode(declarada.codigo) : null;
    let oferta = ofertaEnElTexto(
      textoEnviado, await laminaVigente(conversationId, cycle), declarada,
      declaradaEnCatalogo ? { marca: declaradaEnCatalogo.brand ?? "", diseno: declaradaEnCatalogo.design ?? "" } : null,
    );
    // LA LLANTA OFRECIDA QUE NO ESTÁ EN LA LÁMINA (Competimotor, chat 3733,
    // 9-dic-2026). La lámina traía Durun y Falken; el cliente pidió otra marca y
    // el bot le ofreció «¿Le cotizo 4 llantas Maxxis MAP5 en 215/60R16?». El hecho
    // se guardó SIN código (solo se buscaba en la lámina), el «Ok» no sabía qué
    // llanta aceptaba y la cotización salió de la Durun dos veces. Ahora, si la
    // oferta es de UNA llanta y la lámina no la resolvió, se busca en el catálogo
    // de la medida (la que nombra el texto, o la de la ficha).
    if (oferta?.clase === "una" && !oferta.codigo && textoEnviado) {
      const fueraDeLaLamina = ofreceDosLlantas(textoEnviado) ? [] : await llantasDeLaMedida(conversationId, textoEnviado);
      const codigo = codigoDeLoOfrecido(textoDeLaOferta(textoEnviado), fueraDeLaLamina);
      if (codigo) {
        const medida = fueraDeLaLamina.find((o) => o.codigo === codigo)?.medida ?? undefined;
        oferta = { ...oferta, codigo, ...(medida && !oferta.medida ? { medida } : {}) };
      }
    }
    // «En su medida tengo la Maxxis MAZ1 y la Kenda KR20… ¿Se la cotizo?» (chat
    // 2256, 21-dic-2026): la Maxxis no estaba en la lámina y la Kenda sí, así que
    // el código salía de la Kenda. Lo que declaró la herramienta no se toca.
    else if (
      oferta?.clase === "una" && oferta.codigo && oferta.codigo !== declarada?.codigo && textoEnviado
      && elTurnoNombraOtra(textoEnviado, oferta.codigo, await llantasDeLaMedida(conversationId, textoEnviado))
    ) {
      const { codigo: _codigo, medida: _medida, ...sinLlanta } = oferta;
      oferta = sinLlanta;
    }
    if (oferta) console.log(`📝 Oferta de cotizar guardada en la conv ${conversationId}: ${JSON.stringify(oferta)}`);
    return { oferta };
  } catch (error) {
    console.error(`⚠️ No se pudo calcular la oferta de la conv ${conversationId}:`, error);
    return { oferta: null };
  }
}

/** La oferta vigente del ciclo, leída del hecho guardado (o marcada para el respaldo). */
export async function leerOfertaVigente(
  conversationId: number,
  cycle: number,
  opciones: {
    /**
     * Cortar el hilo en el último mensaje del cliente: el Guardián revisa con
     * las piezas de ESTE turno ya guardadas (la lámina sale antes que el texto),
     * y sin el corte contaría el mensaje actual como uno «en el medio».
     */
    hastaElUltimoDelCliente?: boolean;
  } = {},
): Promise<OfertaLeida> {
  const filas = await sql<{
    role: string; content: string | null; metadata: Record<string, unknown> | null; author_kind: string | null; type: string | null;
  }[]>`
    select role, content, metadata, author_kind, type from messages
    where conversation_id=${conversationId} and cycle=${cycle} ${soloLoDelTurno()}
    order by created_at desc, id desc limit 24
  `;
  let hilo: FilaDelHilo[] = [...filas].reverse();
  if (opciones.hastaElUltimoDelCliente) {
    const ultimo = hilo.map((f) => f.role).lastIndexOf("user");
    if (ultimo >= 0) hilo = hilo.slice(0, ultimo + 1);
  }
  const leida = ofertaVigente(hilo);
  if (leida.fuente === "respaldo") {
    console.log(`↩️ Conv ${conversationId}: sin hecho de oferta en el hilo (anterior al deploy); se lee el texto como respaldo.`);
  }
  return leida;
}
