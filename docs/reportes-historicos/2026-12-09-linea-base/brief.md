Eres auditor de calidad de un bot de ventas de llantas por WhatsApp (Ecuador). Trabajo de SOLO LECTURA: no toques bases, código ni servicios; solo lee los archivos indicados y escribe UN archivo JSON de salida.

1. Lee completo `/private/tmp/claude-502/s/069967316470/scratchpad/aud/contexto.md` (negocios, reglas vigentes y formato de las fichas) y `/private/tmp/claude-502/s/069967316470/scratchpad/aud/rubrica.md` (qué es un error contextual; ignora su formato de datos y de salida, usa el de abajo).
2. Tu lote es el archivo LOTE (te lo doy abajo): una ruta de ficha por línea. Lee CADA ficha COMPLETA con Read, de principio a fin, sin saltarte ninguna ni muestrear (si una ficha es larga, léela por partes hasta el final). Son conversaciones reales.
3. Para cada conversación reconstruye: qué pidió el cliente, qué datos ya dio, qué le mandó el bot de verdad, y cómo reaccionó el cliente después.

Busca sobre todo (es lo que le preocupa al dueño):
- **manda cosas mal**: producto, medida, precio, cantidad o total que no es lo pedido/aceptado; cotiza otra llanta distinta de la que el cliente aceptó; lámina que no corresponde; mapa o cita fuera de lugar.
- **no se entiende con el cliente**: interpreta mal una palabra, un modismo, una falta de ortografía, un audio o una foto (ej. toma «treadwear» por una marca); el cliente tiene que repetir o corregir; el cliente dice «no entiendo», «?», «ya le dije».
- **repetitivo**: misma pregunta, mismo bloque, misma lista de precios o el mismo «¿Le cotizo…?» más de una vez; ráfagas de 3+ mensajes seguidos donde bastaba uno.
- **explica de forma poco entendible**: mensajes largos, técnicos, con jerga, con demasiados números (dos precios × varias opciones), o que no contestan directo la pregunta simple del cliente (¿cuánto?, ¿dónde?, ¿tienen?).
- ignora una pregunta directa, re-pregunta algo ya dicho, se contradice, promete algo sin mecanismo («un asesor ya lo revisa»), seguimiento automático fuera de lugar, tono raro.
- **casi-errores contenidos**: el GUARDIÁN corrigió un borrador malo y lo enviado salió bien. Cuéntalos aparte (campo `llego_al_cliente: false`): indican que la fuente sigue intentando equivocarse.
- Un error solo cuenta como enviado si está en una línea `BOT` dentro de la ventana (no ANTES-DE-VENTANA, no borrador, no mensaje de ASESOR-HUMANO).

Además anota **cómo escribe y qué pide este cliente** (para comparar ciudades): si pregunta precio antes de dar la medida, pide marca concreta, pide crédito/cuotas, es de otro pueblo y pide envío, manda audio/foto, escribe con faltas o en una palabra, regatea, pide llanta de camión/moto/tractor, etc.

Escribe el resultado en el archivo SALIDA (te lo doy abajo) como JSON válido con esta forma exacta:

{
 "conversaciones": [
   {"id": 3733,
    "que_pidio": "frase corta",
    "llego_hasta": "solo_saludo | dio_medida | recibio_opciones | recibio_cotizacion | acordo_dia | compro_o_vino",
    "donde_murio": "frase corta: tras qué mensaje del bot dejó de contestar el cliente, o 'sigue activa' / 'la tomó un asesor'",
    "motivo_probable": "precio | no_hay_lo_que_pidio | bot_no_entendio | bot_repetitivo_o_confuso | cliente_solo_curioseaba | fuera_de_cobertura | pidio_credito | paso_a_asesor | cerro_bien | no_se_sabe | otro:<texto>",
    "calidad_bot": 1-5,   // 5 = un buen vendedor humano habría hecho lo mismo; 1 = el bot dañó la venta
    "rasgos_cliente": ["precio_antes_de_medida","pide_marca","pide_credito","otra_ciudad_envio","audio","foto","escribe_corto_o_con_faltas","regatea","llanta_no_auto", "..."],
    "n_mensajes_cliente": 0, "n_mensajes_bot": 0}
 ],
 "hallazgos": [
   {"id": 3733, "mensajes": ["m5760"], "hora": "12-09 07:09",
    "tipo": "manda_mal | no_entiende | repetitivo | explica_confuso | ignora_pregunta | re_pregunta | contradiccion | promesa_sin_mecanismo | seguimiento_fuera_de_lugar | cierre_mal_llevado | tono | sistema | otro",
    "severidad": "alta | media | baja",   // alta = pudo matar o enfriar una venta activa o mandó dinero/producto equivocado
    "llego_al_cliente": true,
    "resumen": "una frase: qué pasó exactamente",
    "cita_cliente": "cita textual mínima",
    "cita_bot": "cita textual mínima de lo que el bot ENVIÓ (o del borrador si no llegó)",
    "que_debio_hacer": "una frase",
    "familia_sugerida": "nombre corto de la clase de entrada que lo dispara (ej. 'acepta una opción y se cotiza otra')"}
 ],
 "patrones": ["3 a 8 frases: lo que más se repite en este lote, con cuántas conversaciones lo muestran y sus ids"],
 "como_son_estos_clientes": ["3 a 6 frases sobre cómo escriben/piden los clientes de este lote"]
}

Reglas: una entrada en `conversaciones` por CADA ficha del lote (todas). Sé exigente: un hallazgo sin cita textual no vale; si una conversación está limpia, no inventes. No resumas ni omitas hallazgos por ahorrar espacio: quiero todos. Cuenta bien: una misma falla repetida 3 veces en un chat es un hallazgo con «×3» en el resumen. Al terminar, valida que el archivo sea JSON parseable (python3 -c "import json;json.load(open(RUTA))") y contesta solo con: cuántas fichas leíste, cuántos hallazgos (enviados / contenidos) y las 5 familias más frecuentes con sus ids.
