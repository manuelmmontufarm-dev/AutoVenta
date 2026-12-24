import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  afirmaLaCotizacion, avisoStockCorto, recordatorioQueFalta, recordatorioStockCorto, yaAvisaDelStock,
} from "../src/domain/stockCorto.js";
// La cadena de candados arrastra la config de la app al importarse (el
// guardián, la base). Estos valores de mentira son solo para que el import no
// se caiga: ninguna prueba de este archivo toca la red ni la base.
process.env.OPENAI_API_KEY ||= "test";
process.env.WHATSAPP_TOKEN ||= "test";
process.env.WHATSAPP_APP_SECRET ||= "test";
process.env.WHATSAPP_VERIFY_TOKEN ||= "test";
process.env.WHATSAPP_PHONE_ID ||= "test";
process.env.DATABASE_URL ||= "postgresql://manue@localhost/postgres";

const { PASOS, pasosPara } = await import("../src/services/prepararSalida.js");

/**
 * EL AVISO DE STOCK CORTO TIENE QUE SOBREVIVIR AL TURNO EN QUE NACIÓ.
 *
 * Caso real, conversación 11061 del 26-ago-2026 (Edison, taxi, 185/70R14).
 * El candado de stock funcionó: se creó la alerta al asesor y a las 12:04:11
 * salió «⚠️ hoy tengo *3* disponibles y usted pidió *4*». Y ahí murió — 35
 * segundos después el bot reenvió la pieza («4 unidades cotizadas») y 11
 * segundos más tarde resumió: «la cotización vigente que tiene es la
 * COT-MTACEW5X por 4 × KENDA KR203 185/70R14 a $65.65 c/u, total $262.60».
 * Ninguno de los dos mencionó el stock. El ÚLTIMO mensaje que leyó el cliente
 * —el que se lleva al local— prometía 4 llantas que no existían.
 *
 * Los textos de aquí son los de verdad, copiados de la base.
 */

const VIGENTE = { numero: "COT-MTACEW5X", cantidad: 4, total: 262.6, stockHoy: 3 };

/** El mensaje de las 12:04:57, tal cual salió (lo escribió el guardián). */
const EL_RESUMEN_CULPABLE =
  "Sí, si busca más duración podemos revisar una opción que le convenga para taxi.\n\n" +
  "Por ahora la cotización vigente que tiene es la *COT-MTACEW5X* por *4 × KENDA KR203 185/70R14* " +
  "a *$65.65 c/u*, total *$262.60*.\n\n" +
  "Además incluye instalación, alineación y balanceo, seguro gratuito contra golpes/cortes/daños, " +
  "revisión gratuita del vehículo y mantenimiento/rotación sin costo cada *10.000 km*.";

describe("el mensaje que afirma la cotización", () => {
  it("el resumen de las 12:04 la afirma: nombra el número, la cantidad y el total", () => {
    expect(afirmaLaCotizacion(EL_RESUMEN_CULPABLE, VIGENTE)).toBe(true);
  });

  it("«4 unidades» sin el número ni el total también la afirma", () => {
    // El otro mensaje del mismo caso: «…ya quedó cotizada: 4 unidades en
    // 185/70R14 a $65.65 c/u». Sin esto, media familia de recaídas se escapa.
    expect(afirmaLaCotizacion("ya quedó cotizada: *4 unidades* en 185/70R14", VIGENTE)).toBe(true);
  });

  it("«el juego de 4» la afirma", () => {
    expect(afirmaLaCotizacion("Le dejo listo el juego de 4 entonces", VIGENTE)).toBe(true);
  });

  it("preguntar el día NO la afirma — el aviso en cada turno sería ruido", () => {
    const cierre =
      "Puede pasar sin compromiso a verlas y probarlas en su vehículo.\n" +
      "¿Qué día puede pasar y a cuál local? ¿Depot Tire Cumbayá o Depot Tire Quito Sur?";
    expect(afirmaLaCotizacion(cierre, VIGENTE)).toBe(false);
  });

  it("hablar de otra llanta con otro precio no la afirma", () => {
    expect(afirmaLaCotizacion("La WINRUN R380 le sale a $54.59 c/u", VIGENTE)).toBe(false);
  });
});

describe("¿el texto ya avisa del stock?", () => {
  it("reconoce el aviso propio del bot", () => {
    expect(yaAvisaDelStock(avisoStockCorto(3, 4), 3)).toBe(true);
  });

  it("reconoce el recordatorio", () => {
    expect(yaAvisaDelStock(recordatorioStockCorto(3, 4), 3)).toBe(true);
  });

  it("reconoce el aviso escrito con las palabras del guardián", () => {
    // Salido del simulador el 26-ago: el guardián sí lo repitió una vez, con
    // sus propias palabras. Pegarle un segundo aviso encima sería peor.
    const delGuardian =
      "Sobre que las actuales le aguantan 8 meses: esta opción está pensada como alternativa " +
      "equilibrada. Eso sí, hoy aparecen *3 disponibles* y usted pidió *4*; el asesor le confirma el faltante.";
    expect(yaAvisaDelStock(delGuardian, 3)).toBe(true);
  });

  it("el resumen culpable NO avisa", () => {
    expect(yaAvisaDelStock(EL_RESUMEN_CULPABLE, 3)).toBe(false);
  });

  it("un «3» que no habla de stock no cuenta como aviso", () => {
    expect(yaAvisaDelStock("Le quedan 3 meses de garantía contra golpes", 3)).toBe(false);
  });
});

describe("la decisión completa: ¿hay que pegar el recordatorio?", () => {
  it("EL CASO: al resumen de las 12:04 le falta y se lo pone", () => {
    const recordatorio = recordatorioQueFalta(EL_RESUMEN_CULPABLE, VIGENTE);
    expect(recordatorio).toMatch(/hoy hay \*3\*/);
    expect(recordatorio).toMatch(/cotización es por \*4\*/);
    expect(recordatorio).toMatch(/asesor/);
  });

  it("al reenvío de la pieza también", () => {
    expect(recordatorioQueFalta("Aquí está de nuevo su cotización *COT-MTACEW5X* 🏁", VIGENTE)).not.toBeNull();
  });

  it("con stock de sobra no dice nada", () => {
    expect(recordatorioQueFalta(EL_RESUMEN_CULPABLE, { ...VIGENTE, stockHoy: 8 })).toBeNull();
  });

  it("pedir exactamente lo que hay tampoco avisa", () => {
    expect(recordatorioQueFalta(EL_RESUMEN_CULPABLE, { ...VIGENTE, stockHoy: 4 })).toBeNull();
  });

  it("si en bodega repusieron, el aviso desaparece solo", () => {
    // Se compara contra el stock de HOY, no contra el que había al firmar.
    expect(recordatorioQueFalta(EL_RESUMEN_CULPABLE, { ...VIGENTE, stockHoy: 10 })).toBeNull();
  });

  it("en cero se calla: eso ya no es un recordatorio, es una llamada del asesor", () => {
    expect(recordatorioQueFalta(EL_RESUMEN_CULPABLE, { ...VIGENTE, stockHoy: 0 })).toBeNull();
  });

  it("no lo repite si el mensaje ya lo trae", () => {
    const conAviso = `${EL_RESUMEN_CULPABLE}\n\n${avisoStockCorto(3, 4)}`;
    expect(recordatorioQueFalta(conAviso, VIGENTE)).toBeNull();
  });

  it("no se lo pega a un mensaje que no promete nada", () => {
    expect(recordatorioQueFalta("¿Qué día puede pasar, y a cuál local?", VIGENTE)).toBeNull();
  });
});


describe("el orden de los candados en el turno", () => {
  /**
   * El orden es un DATO, no el orden de unas líneas en un archivo.
   *
   * Hasta el 27-ago esta prueba leía `src/index.ts` como texto y comparaba
   * posiciones con `indexOf`. Vigilaba una sola de las cuatro puertas por las
   * que el bot le habla a un cliente, y no se enteraba de que `resumeBot`
   * corría UN candado de los ocho. Ahora la cadena vive en `PASOS`
   * (services/prepararSalida.ts) y esto afirma sobre esa lista: falla si se
   * reordena o se quita un paso, y NO falla por mover una línea de `index.ts`.
   */
  const nombres = PASOS.map((p) => p.nombre);

  it("la cadena es exactamente esta, en este orden", () => {
    expect(nombres).toEqual([
      "el_cliente_tomo_el_turno",
      "sin_pregunta_pendiente_consecutiva",
      "guardian_deterministico",
      "respuesta_de_ubicacion_fuera_de_cobertura",
      // F-06 (Competimotor): el aviso al asesor por la forma de pago sin definir
      // (697 «cheques») y el envío explicado al de otra ciudad (1614, 1142),
      // antes del Guardián para que él lo revise.
      "forma_de_pago_sin_definir_al_asesor",
      "envio_al_cliente_de_otra_ciudad",
      "pregunta_legitima_tras_cotizacion_bloqueada",
      "angel_guardian",
      "guardian_no_vende_solo",
      // El aviso de «medidas distintas» es verdad de la herramienta: si la
      // corrección lo quitó o lo cambió, se repone (auditoría 9-nov, 39897 y
      // 39787). Después de `guardian_no_vende_solo`, que puede restaurar el borrador.
      "aviso_de_medidas_se_queda",
      // El dedupe repite DESPUÉS del guardián porque él reescribe y puede
      // reintroducir la pregunta ya vetada (T115 conv 9887, 30-ago).
      "sin_pregunta_consecutiva_tras_guardian",
      // «Equivalente» solo lo que equivale (familia 1-B, 22-24 sep): después
      // de todo lo que reescribe, porque el freno del guardián restauraba el
      // borrador con «le entra la 215/60R17» (conv 23080).
      "sin_equivalencias_falsas",
      "aviso_de_stock",
      // Competimotor (21-nov): nunca «no hay» al cliente y aviso al asesor. Después
      // del Guardián (el último que reescribe) y antes de separar la pregunta.
      // F-06 (Competimotor, 884 «Maxiis»): la marca pedida que la lámina no trae
      // se nombra en una línea, después del Guardián que la quitaba.
      // F-06: el envío al de otra ciudad se repone si el Guardián lo quitó.
      "envio_al_cliente_de_otra_ciudad_tras_guardian",
      // F-06 / N2: la foto pedida se contesta en una línea si el texto no la nombra.
      "la_foto_se_contesta",
      "la_marca_pedida_se_nombra",
      "sin_no_hay",
      // Lista de pedido (4-dic-2026): aviso al asesor, el texto no cambia.
      "llanta_de_pedido",
      "alcance_fuera_de_catalogo",
      "despedida_de_venta_perdida",
      "ubicacion_cuando_la_piden",
      "insistir_con_lo_que_falta",
      // Regla 3 del corpus: si el texto afirma un aviso, el aviso existe
      // (T115 E01, 31-ago: el mini escribió «ya le avisé» sin avisar). Desde
      // el 28-sep (familia 2-E) sin registro EN ESTE TURNO la afirmación se
      // reescribe como «Se lo consulto y le confirmo.» y esa consulta se registra.
      "sin_aviso_inventado",
      "sin_preguntas_prohibidas",
      // Familia 2-H (28-sep, conv 12625): el guardián escribía «esa medida es
      // de auto… envíeme una foto» a quien ya la había escrito.
      "la_medida_del_cliente_no_se_cuestiona",
      // Pruebas del 23-dic-2026: la cuenta del velocímetro, la presión, las medidas del
      // carro y las dos medidas del pedido llegan aunque el Guardián las quite.
      "lo_que_pregunto_se_contesta",
      "sin_json_crudo",
      // Simulador Competimotor 18-nov (CM26): la trastienda parafraseada.
      "sin_trastienda",
      "sin_locales_inventados",
      // Corrida 3 (auditoría 2-6 sep): el bot no da su propio número, los
      // mapas solo salen del bloque canónico y el menú de prioridad no se
      // repite ni sale sobre una sola opción. Los tres van después del
      // guardián, que es quien los escribía.
      // El pago se responde con el hecho del negocio en vez de derivarlo al
      // asesor (conv 17804): el modelo seguía evadiendo aun con el dato en el
      // prompt, así que va en la cadena.
      // El descuento en efectivo no se niega (semana del 21-sep, 6 chats): va
      // antes que el pago porque, si hace falta, agrega la política.
      "sin_descuento_negado",
      "el_pago_se_responde",
      // F-06 (revisión final, 1790): tras contestar el precio a quien se le había
      // preguntado el día, vuelve la pregunta del día.
      "el_dia_vuelve_tras_el_precio",
      "el_descuento_se_responde",
      "la_promocion_de_temporada_se_responde",
      "el_beneficio_se_responde",
      "la_objecion_de_precio_se_responde",
      "sin_telefono_propio",
      "sin_mapas_escritos_a_mano",
      "sin_menu_repetido",
      // Con Black Friday no existe un «$X c/u» en Falken/Kenda (auditoría 9-nov):
      // el candado lee lo que la cotización/pieza guardaron. Va DESPUÉS del
      // guardián y de todo lo que escribe un precio (incluido el menú recortado).
      "sin_precio_por_llanta_con_promo",
      "sin_reparto_inventado",
      "sin_numeros_de_cotizacion",
      // La cotización que no existe no se anuncia (conv 13635, 1-sep): agrega
      // la pregunta de consentimiento, así que va ANTES de los dos que dan
      // forma al turno (pregunta sola y estructura).
      "sin_cotizacion_prometida",
      // El seguimiento calcado de algo ya enviado no sale (auditoría 2-6 sep,
      // 30 seguimientos idénticos en 27 chats). Solo corre en `seguimiento`:
      // va sobre el texto definitivo, después de todo lo que reescribe.
      "sin_calco_del_hilo",
      // El seguimiento que solo dice «quedo pendiente» no sale (Sprint 4,
      // Competimotor 1273, todos los clientes). Sobre el texto definitivo.
      "sin_seguimiento_vacio",
      // F-06 / P2 (Competimotor, 1273): «quedo pendiente» a secas en el chat se
      // cambia por lo que queda hecho. Reescribe: antes de separar la pregunta.
      "respuesta_sin_quedo_pendiente",
      // El «¿Cuál le cotizo…?» del menú sin elegir, después del Guardián y antes
      // de separar la pregunta (revisión final del sprint 1, 21-oct).
      "menu_sin_elegir_pregunta_cual",
      // El local que el cliente dijo que le queda lejos no se propone (replay final
      // del 10-nov, 39845 r3): antes de separar la pregunta, después de todo lo que lo escribe.
      "sin_el_local_que_le_queda_lejos",
      "pregunta_en_su_propio_mensaje",
      // El calco de hace un momento, LO ÚLTIMO de todo: el 31-ago (conv 3 c20)
      // el guardián reescribió el borrador dejándolo idéntico al bloque de
      // locales enviado 7 segundos antes, y el chequeo de duplicados de
      // `applyOutboundGuard` ya había corrido. Corre después del split para
      // comparar bloque a bloque contra los mensajes ya enviados.
      // La misma pregunta dos veces en un turno: va DESPUÉS del split (antes,
      // las dos preguntas viven en un solo bloque y no se pueden comparar) y
      // antes del calco, que mira mensajes ya enviados (sim 31-ago 20:38).
      "sin_pregunta_repetida_en_el_turno",
      // La forma del turno [respuesta] [links] [pregunta] (Manuel, 1-sep): va
      // después de todo lo que agrega o quita contenido y ANTES del calco, que
      // compara bloque a bloque contra lo enviado y tiene que ver los mismos
      // bloques que van a salir (los links solos, la pregunta sola).
      "estructura_del_turno",
      "sin_calco_reciente",
      // AL FINAL DE TODO, y a propósito: al cliente que no puede pasar por el
      // local se le quitan los mapas y las preguntas de visita vengan de donde
      // vengan, incluido el candado del cierre que las pega después del
      // guardián (auditoría 8-11 sep, 31 errores: convs 17934, 18025, 18106,
      // 18234, 18262, 18302, 18417, 17668). Corre último porque es el único
      // sitio donde ya están todas las piezas del turno sobre la mesa.
      "sin_visita_si_no_puede_venir",
      // F-06 (Competimotor, 1142): con un solo local no se pregunta «¿cuál local?». Solo quita.
      "sin_cual_local_con_un_solo_local",
      // La red del final: ningún mensaje sale cortado con su coma (12-sep).
      "sin_frase_colgando",
      // Solo seguimientos (simulador Competimotor 20-nov, s12): el monto de la
      // cotización que el catálogo de hoy cambió se quita, y el «---» del turno
      // pasa a párrafo porque el seguimiento sale en UN mensaje. Los dos solo quitan.
      "sin_precio_viejo_de_la_cotizacion",
      "seguimiento_en_un_solo_mensaje",
    ]);
  });

  it("la política de aceite propio queda respaldada aunque el modelo afirme que sí", async () => {
    const paso = PASOS.find((p) => p.nombre === "alcance_fuera_de_catalogo")!;
    const salida = await paso.aplicar("Sí, puede llevar su aceite.", {
      conversation: { id: 1, current_cycle: 1, stage: "nuevo" },
      tipo: "respuesta",
      textoDelCliente: "¿Puedo llevar mi aceite?",
      consultaFueraDeCatalogo: true,
    } as never);

    expect(salida).toMatch(/no puedo confirmarle/i);
    expect(salida).toMatch(/asesor/i);
    expect(salida).not.toMatch(/^s[íi]/i);
  });

  /**
   * El aviso de stock tiene que ser LO ÚLTIMO que se decide sobre el texto.
   *
   * En producción el mensaje que prometió las 4 llantas lo escribió el Ángel
   * Guardián, corrigiendo otra cosa. Si el candado corriera antes que él —como
   * corría `applyOutboundGuard`— el guardián podría volver a borrar el aviso y
   * el candado no se enteraría. Esta prueba fija el orden: quien reescribe va
   * primero, el aviso de stock va después.
   */
  it("el aviso de stock corre DESPUÉS del Ángel Guardián", () => {
    expect(nombres.indexOf("aviso_de_stock"))
      .toBeGreaterThan(nombres.indexOf("angel_guardian"));
  });

  it("el freno de ofertas nuevas corre inmediatamente DESPUÉS del Ángel Guardián", () => {
    expect(nombres.indexOf("guardian_no_vende_solo"))
      .toBe(nombres.indexOf("angel_guardian") + 1);
  });

  it("el candado del JSON crudo también corre DESPUÉS del guardián", () => {
    // Misma razón que el aviso de stock: quien puede dejar salir el JSON es el
    // Ángel Guardián, que reescribe el texto entero al final.
    expect(nombres.indexOf("sin_json_crudo"))
      .toBeGreaterThan(nombres.indexOf("angel_guardian"));
  });

  it("los tres candados deterministas del final van después de quien reescribe", () => {
    // Las preguntas de más, el JSON crudo y los números de cotización: los tres
    // corren DESPUÉS del guardián, que es quien reescribe.
    for (const candado of ["sin_preguntas_prohibidas", "sin_json_crudo", "sin_numeros_de_cotizacion"]) {
      expect(nombres.indexOf(candado), candado)
        .toBeGreaterThan(nombres.indexOf("angel_guardian"));
    }
  });

  it("la pregunta se separa con la cadena de reescritura ya terminada", () => {
    // Los candados de arriba todavía pueden pegar o reescribir la pregunta del
    // cierre, así que separarla antes no serviría de nada (27-ago). Después de
    // ella solo corren pasos que QUITAN o REORDENAN bloques y jamás agregan
    // ni reescriben contenido: el dedupe de preguntas, la forma del turno
    // (junta la respuesta, aparta los links, deja la pregunta al final) y el
    // calco reciente.
    const despues = nombres.slice(nombres.indexOf("pregunta_en_su_propio_mensaje") + 1);
    expect(despues).toEqual([
      "sin_pregunta_repetida_en_el_turno",
      "estructura_del_turno",
      "sin_calco_reciente",
      // Quita mapas y preguntas de visita al cliente que no puede venir, y si
      // no queda nada devuelve null para no enviar: solo quita, nunca agrega,
      // que es la regla de todo lo que corre después de este punto.
      "sin_visita_si_no_puede_venir",
      // F-06 (Competimotor, 1142): con un solo local no se pregunta «¿cuál local?». Solo quita.
      "sin_cual_local_con_un_solo_local",
      // La red del final: ningún mensaje sale cortado con su coma (12-sep).
      "sin_frase_colgando",
      // Solo seguimientos (simulador Competimotor 20-nov, s12): el monto de la
      // cotización que el catálogo de hoy cambió se quita, y el «---» del turno
      // pasa a párrafo porque el seguimiento sale en UN mensaje. Los dos solo quitan.
      "sin_precio_viejo_de_la_cotizacion",
      "seguimiento_en_un_solo_mensaje",
    ]);
  });

  it("el turno normal corre la cadena entera", () => {
    // Menos los candados propios del seguimiento (el segundo, desde el 18-sep,
    // es `el_cliente_tomo_el_turno`): en un turno normal el calco
    // reciente ya lo cubre `sin_calco_reciente`, bloque a bloque.
    expect(pasosPara("respuesta").map((p) => p.nombre))
      .toEqual(nombres.filter((n) => ![
        "sin_calco_del_hilo", "sin_seguimiento_vacio", "el_cliente_tomo_el_turno",
        "sin_precio_viejo_de_la_cotizacion", "seguimiento_en_un_solo_mensaje",
      ].includes(n)));
  });

  it("el bot que retoma tras un humano corre los mismos candados", () => {
    // La fuga que motivó todo esto: `resumeBot` llama al MISMO `runAgent` con
    // las MISMAS herramientas y corría UNO de los ocho.
    const retomada = pasosPara("retomada").map((p) => p.nombre);
    for (const candado of ["guardian_deterministico", "angel_guardian", "guardian_no_vende_solo", "aviso_de_stock",
      "sin_preguntas_prohibidas", "sin_json_crudo", "sin_numeros_de_cotizacion"]) {
      expect(retomada, candado).toContain(candado);
    }
  });

  it("el seguimiento corre los deterministas, sin bloquear el envío", () => {
    const seguimiento = pasosPara("seguimiento").map((p) => p.nombre);
    for (const candado of ["angel_guardian", "guardian_no_vende_solo", "aviso_de_stock",
      "sin_preguntas_prohibidas", "sin_json_crudo", "sin_numeros_de_cotizacion"]) {
      expect(seguimiento, candado).toContain(candado);
    }
    // El guardián determinístico puede DEVOLVER null (no enviar), y en un
    // seguimiento eso dejaría el job contabilizado como enviado sin mensaje.
    expect(seguimiento).not.toContain("guardian_deterministico");
    // Y la pregunta no se separa: el seguimiento sale como un solo mensaje, así
    // que el «---» le quedaría a la vista al cliente.
    expect(seguimiento).not.toContain("pregunta_en_su_propio_mensaje");
  });

  it("la plantilla fuera de ventana no recibe NADA", () => {
    // Su texto lo fija Meta y no se puede tocar. Pasa igual por la cadena para
    // que no quede ninguna puerta suelta — con la lista vacía.
    expect(pasosPara("plantilla")).toEqual([]);
  });

  it("las dos puertas que COTIZAN usan el mismo módulo", () => {
    // El agente (tools) y la ruta directa (sin agente). El envío ya no aparece
    // acá: desde el 27-ago las tres puertas de SALIDA consultan el faltante a
    // través de `PASOS`, y eso lo prueba la lista de arriba en vez del fuente.
    for (const archivo of ["../src/agent/tools.ts", "../src/services/directSalesRoutes.ts"]) {
      const texto = readFileSync(resolve(__dirname, archivo), "utf8");
      expect(texto, `${archivo} no consulta el faltante de stock`).toMatch(/stockCorto\.js/);
    }
  });
});
