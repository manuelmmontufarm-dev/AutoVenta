# Línea base — Competimotor y Mundillantas vs Depot (antes de los arreglos)

**Ventana medida:** 28-nov-2026 00:00 a 9-dic-2026 18:54 (hora de Ecuador), 12 días. Commit vivo al medir: `c180057`.
**Para qué sirve:** volver a correr exactamente lo mismo cuando los arreglos lleven ~12 días en producción y comparar. Regla del repo: un cambio cuenta como mejora solo si sale de los límites (gráfico de control); con tan pocos chats en Santo Domingo, una diferencia de 3–4 puntos es ruido.

## 1. Embudo (conversaciones nuevas en la ventana, sin números internos)

| Paso | Depot | Competimotor | Mundillantas |
|---|---|---|---|
| Conversaciones nuevas | 633 | 172 | 28 |
| Vinieron de anuncio | 521 (82 %) | 150 (87 %) | 24 (86 %) |
| Dieron medida | 557 (88 %) | 144 (84 %) | 26 (93 %) |
| Recibieron opciones | 541 (85 %) | 142 (83 %) | 26 (93 %) |
| Contestaron después de las opciones | 353 (65 % de las que las recibieron) | 80 (56 %) | 15 (58 %) |
| Recibieron cotización | 178 (28 %) | 33 (19 %) | 9 (32 %) |
| Contestaron después de la cotización | 103 | 21 | 6 |
| Acordaron un día | 38 (6,0 %) | 10 (5,8 %) | 2 (7 %) |
| Ventas | 14 confirmadas con Contífico ($7.660,74) | 4 anotadas a mano ($580) — no comparable | sin dato |

Diferencia Competimotor–Depot en «recibió cotización»: −8,9 puntos (z ≈ 2,4).

## 2. El turno de las opciones (primera lámina de cada conversación)

| | Depot | Competimotor | Mundillantas |
|---|---|---|---|
| Láminas | 626 | 149 | 28 |
| Letras de texto que acompañan la lámina (promedio) | 225 | 582 | 531 |
| Responde después | 66 % | 57 % | 61 % |
| Termina en cotización | 32 % | 24 % | 32 % |
| …con 1 opción | 45 % (157) | 36 % (11) | 67 % (6) |
| …con 2 opciones | 31 % (149) | 34 % (47) | 17 % (18) |
| …con 3 opciones | 27 % (320) | 19 % (78) | 50 % (4) |
| …con 4 opciones | — | 8 % (13) | — |
| …texto de menos de 350 letras | 35 % (533) | 28 % (32) | 60 % (5) |
| …texto de 350 a 700 | 19 % (90) | 29 % (77) | 32 % (19) |
| …texto de más de 700 | 33 % (3) | 13 % (40) | 0 % (4) |

**Meta del sprint 1:** texto de la lámina en Santo Domingo ≤ 300 letras; «termina en cotización» de Competimotor de 24 % hacia el 32 % de Depot.

## 3. Calidad medida por máquina (todas las conversaciones con mensajes en la ventana)

| | Depot | Competimotor | Mundillantas |
|---|---|---|---|
| Conversaciones | 814 | 197 | 31 |
| Demora de respuesta p50 / p95 (s) | 20 / 32 | 19 / 33 | 24 / 36 |
| Mensajes del bot por turno | 2,58 | 2,46 | 2,54 |
| Textos de más de 450 letras | 0,5 % | 10,1 % | 9,1 % |
| Largo promedio del texto | 121 | 167 | 168 |
| Conversaciones con un texto repetido | 7 % | 12 % | 16 % |
| Conversaciones con 3+ «¿Le cotizo…?» | 13 % | 11 % | 13 % |
| El revisor corrigió el borrador | 35,8 % | 37,9 % | 36,6 % |
| Salió sin revisión (20 s agotados) | 1,6 % (55) | 5,0 % (42) | 1,0 % (2) |
| Costo de IA por conversación (estimado) | 3,1 ¢ | 5,6 ¢ | 8,3 ¢ |

## 4. Calidad leída chat por chat (misma rúbrica; conversaciones con 3+ mensajes del cliente)

| | Depot (70, muestra al azar) | Competimotor (114) | Mundillantas (25) |
|---|---|---|---|
| Errores que llegaron al cliente, por conversación | 2,31 | 2,94 | 3,28 |
| Errores graves por conversación | 0,63 | 0,82 | 0,60 |
| Errores por cada 100 mensajes del bot | 16,9 | 23,5 | 24,3 |
| Nota del bot (1 a 5) | 2,93 | 2,62 | 2,68 |
| Conversaciones con nota 1 o 2 | 37 % | 53 % | 44 % |

## 5. Familias (Competimotor + Mundillantas, 230 conversaciones, 478 errores enviados)

| Familia | Errores | Conversaciones | Graves |
|---|---|---|---|
| Seguimiento automático que no lee el chat | 66 | 57 (25 %) | 8 |
| Foto del cliente mal entendida | 52 | 40 (17 %) | 7 |
| Sin medida completa: lámina mezclada y pide la medida en bucle | 49 | 39 (17 %) | 13 |
| No hay lo que pidió: «un asesor ya lo revisa» | 49 | 37 (16 %) | 19 |
| Elige y sale otra cosa, o no sale | 36 | 25 (11 %) | 27 |
| Palabra suelta o falta mal entendida | 33 | 28 (12 %) | 11 |
| El revisor no alcanza o su corrección rompe el texto | 26 | 23 (10 %) | 6 |
| Mensajes seguidos → respuestas que se pisan | 25 | 24 (10 %) | 1 |
| Muro de números / lista repetida | 22 | 21 (9 %) | 1 |
| Cliente de otra ciudad: mapa y cita | 20 | 17 (7 %) | 7 |
| Promo / anuncio: precio distinto | 15 | 15 (7 %) | 2 |
| Local / dirección | 14 | 14 (6 %) | 1 |
| Pide aros y recibe llantas | 11 | 6 (3 %) | 10 |
| Reinicio / re-saludo | 10 | 10 (4 %) | 1 |
| Pregunta repetida | 9 | 9 (4 %) | 0 |
| Visita inventada por un número suelto | 6 | 5 (2 %) | 2 |

El conteo por familia es por palabras clave sobre lo que anotaron los lectores: sirve para ordenar, no como cifra exacta.

## 6. Contadores exactos de los tres arreglos aprobados (se vuelven a contar igual)

| Qué se cuenta | Depot | Competimotor | Mundillantas |
|---|---|---|---|
| Frase «La imagen que le mandé arriba es la foto de las llantas» enviada / de esas, justo después de una foto DEL CLIENTE | 0 / 0 | 19 / 15 | 5 / 5 |
| Cotizaciones cuyo producto no es el que nombraba la oferta aceptada | 1 de 233 (caso 57611) | 3 de 38 (2391, 3274, 3733) | 0 de 13 |
| Seguimiento «¿Le agendo una cita?»: enviados / responden en 24 h | — | 71 / 4 % | 9 / 22 % |
| Seguimiento «Le recuerdo la que le recomendé»: enviados / responden en 24 h | — | 66 / 12 % | 10 / 40 % |
| Otros seguimientos: enviados / responden en 24 h | 1.034 / 21 % | 100 / 15 % | 6 / 67 % |

## Cómo se vuelve a medir

Todo es de solo lectura. Las consultas están en esta carpeta: `embudo.sql` (sección 1), `opc.sql` (sección 2), `metricas.py` (sección 3), `cotiza_otra2.sql` (sección 6), `export.py` + `brief.md` + `contexto.md` + `familias.py` (secciones 4 y 5: exportar fichas, repartirlas a lectores con el mismo brief, agrupar). Cada script lee la URL pública de la base de un archivo `.depot.url`, `.competi.url`, `.mundi.url` junto a él (se arman con las variables de los servicios Postgres, Postgres-Mundillantas y Postgres-MundillantasSD del entorno Depot_Tire de Railway; no se guardan en el repo). Cambiar `ini` y `fin` por la ventana nueva y dejar el resto igual.
