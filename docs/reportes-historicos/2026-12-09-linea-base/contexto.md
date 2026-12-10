# Contexto de los tres negocios (mismo bot, mismo código, commit c180057)

- **Depot Tire (Quito)**: el negocio de referencia, donde el bot vende bien. Locales Cumbayá y Quito Sur. Mismo precio en efectivo o tarjeta (25 % para todos).
- **Competimotor (Santo Domingo de los Tsáchilas)**: un local (Vía Quevedo km 1½). DOS precios: con tarjeta y en efectivo/transferencia (más barato). Inventario de un Excel diario (Fénix) + «lista de pedido» (llantas que se consiguen el mismo día) + lista de proveedor (llegan de un día a otro).
- **Mundillantas (Santo Domingo)**: misma empresa que Competimotor, segundo número, prendido el 5-dic. Dos locales: Matriz (Falken) y Tsáchila (Kenda).

Reglas comerciales vigentes en Competimotor/Mundillantas (lo que el bot DEBE hacer; no las reportes como error):
- Con 1 sola llanta en stock igual se ofrece. Si no hay la que pidió, NO se nombra el stock: responde «Claro» y recomienda otra.
- Seguro contra impacto solo Kenda y Falken. «Pantanera» = M/T.
- Origen: solo el país de la MARCA (Kenda y Maxxis taiwanesas, Falken japonesa, Winrun china).
- «No gracias» del cliente = no quiere ESA opción / quiere otra, no es venta perdida.
- Tras la cotización el bot manda el mapa del local y pregunta qué día agenda la cita (con botones).
- El envío lo paga el cliente; instalación ~1,5 h; mantenimiento cada 10.000 km incluido con 4 llantas.
- Los asesores humanos contestan casi siempre FUERA de este sistema (desde su WhatsApp/Kommo): si el bot calla y hay asesor asignado o pausa, di «no hay respuesta registrada», nunca «nadie le respondió».

Formato de cada ficha `conv-<id>.txt`:
- `HECHOS`: lo que el bot cree saber al final.
- Líneas `[MM-DD HH:MM:SS] m<id> CLIENTE|BOT|ASESOR-HUMANO: texto` (hora de Ecuador). `ANTES-DE-VENTANA` = contexto anterior al 28-nov: léelo para entender, no lo reportes.
- `{pieza=options|quote|comparison …}` = imagen que el bot mandó (lámina de opciones o cotización) con los productos y precios que mostraba.
- Líneas con sangría `· IA …` (qué ruta/modelo/herramientas usó el vendedor), `· GUARDIÁN corregir …` (el revisor cambió el borrador: lo que sigue a BORRADOR-DEL-VENDEDOR NO se envió; lo enviado es el mensaje BOT de esa hora), `· ALERTA …`, `· COTIZACIÓN-REGISTRADA …`, `· ETAPA a→b`.
- `SEGUIMIENTO-AUTOMÁTICO` = mensaje que el bot manda solo, horas o días después, para reactivar.
