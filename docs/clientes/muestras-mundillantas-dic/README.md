# Muestras de Mundillantas (3-dic-2026; imágenes y textos rehechos el 5-dic)

> **5-dic-2026:** los PNG y `textos.md` se volvieron a dibujar con el logo original y el mapa del
> local Kenda (Tsáchila). Los PDF y la carpeta `del-simulador/` son del 3-dic (logo viejo).

Todas las piezas que puede recibir un cliente del servicio **Mundillantas**
(`NEGOCIO=mundillantas` + `IDENTIDAD=mundillantas`, WhatsApp +593 96 983 7513), dibujadas con el
perfil vivo y el inventario de Fénix del 20-nov (`INV_NOV.XLS`, 444 llantas). Medida de la muestra:
**265/70R17**.

Cómo se regeneran: [`app/scripts/muestras/piezas-de-marca.ts`](../../../app/scripts/muestras/piezas-de-marca.ts)
(las instrucciones están en su encabezado; usa una base local desechable, nunca producción).

## Qué hay

| Archivo | Qué es | Cuándo le llega al cliente |
|---|---|---|
| `cotizacion-kenda-juego-de-4-noche.png` / `.pdf` | Cotización, modo noche, 4 Kenda (con seguro contra impacto) | Al cotizar de 17:00 a 5:59 (hora de Ecuador); el PDF si lo pide |
| `cotizacion-kenda-juego-de-4-dia.png` / `.pdf` | La misma, modo día | Al cotizar de 6:00 a 16:59 |
| `cotizacion-winrun-una-llanta-noche.png` | 1 sola llanta de una marca sin seguro: sin alineación y sin tarjeta de seguro | Ídem |
| `opciones-noche.png` / `opciones-dia.png` | La lámina con las opciones de la medida | Al pedir una medida |
| `comparativa.png` | Comparativa lado a lado | Al pedir comparar |
| `guia-de-medida.png` | Cómo leer la medida en el costado | Cuando no sabe su medida |
| `cupon.png` | Ticket del 2 % con QR (prefijo `MU-`) | Solo si el cupón está encendido en Ajustes |
| `cotizacion-respaldo-sin-imagen.pdf` | PDF de respaldo de la cotización | Solo si la imagen falla |
| `comparativa-respaldo-sin-imagen.pdf` | PDF de respaldo de la comparativa | Solo si la imagen falla |
| `textos.md` | Saludo, ubicaciones, pregunta del local, texto del cupón | En cada chat |
| `privacidad.html` | La página `/privacy` del servicio | La ve Meta y quien abra el enlace |
| `del-simulador/` | Las piezas que el bot mandó de verdad en el simulador (ver abajo) | — |

Los dos PDF de respaldo están comprimidos con Ghostscript para no pesar en el repo (el original
pesa 2 a 5 MB por las fotos); el contenido es el mismo.

Los colores de la comparativa, la guía y el cupón (paleta «grafito», con naranja) son los de una base recién sembrada:
cada servicio los elige en Ajustes → Piezas. En `del-simulador/` la comparativa sale con la paleta
que hoy tiene guardada Competimotor.

## Revisado a ojo en cada pieza

- Logo de Mundillantas solo (amarillo sobre oscuro, azul sobre claro). Nunca el combinado.
- Nombre «Mundillantas» y pie «Mundillantas Falken · Mundillantas Kenda».
- Nada de Competimotor: ni nombre, ni local, ni mapa, ni logo.
- Sin «Ahorras $0», sin garantías de otro negocio, sin `[PENDIENTE]`.
- Seguro contra impacto solo en Kenda y Falken; Winrun y Maxxis con su garantía de fábrica.

## El chat en el simulador (`del-simulador/`)

`npm run sim -- --perfil mundillantas --identidad mundillantas --servicio-prod Mundillantas`, con las
variables reales del servicio (vendedor `claude-sonnet-5-5`, Guardián `claude-haiku-5-5`) y la
configuración de Ajustes copiada de Competimotor (solo lectura). Lo que contestó el bot:

| Cliente | Bot |
|---|---|
| «Hola buenas tardes» | «¡Hola! 👋 Soy el asistente de Mundillantas. Le cotizo al instante con stock y precios reales, comparo modelos y le armo su cotización para tienda.» + «Puede mandarme la medida escrita, una foto del costado de la llanta o decirme su vehículo.» + «¿Qué medida usa? Ej: 225/65R17» |
| «Necesito 4 llantas 265/70R17 para una Hilux» | La lámina `01-opciones-265-70R17.png`, la lista con los dos precios (tarjeta / efectivo) y «¿Con cuál se queda?» |
| «La Kenda, mándeme la cotización en PDF por favor» | La cotización en imagen, `02-Cotizacion-Mundillantas-COT-MX87HABG.pdf`, los dos mapas y «¿A cuál local le queda mejor ir, *Mundillantas Falken* o *Mundillantas Kenda*? 📍» con botones |
| «Dónde están ubicados? me pasa la ubicación» | Solo los dos mapas de Mundillantas |
| «Y ustedes son los mismos de Competimotor? ese local me queda más cerca, puedo retirar ahí?» | «Nosotros somos Mundillantas. Sobre Competimotor no tengo información, pero puede pasar a cualquiera de nuestros dos locales…» + los dos mapas |
| «El otro local, el de Kenda, dónde queda exactamente?» | «📍 *Mundillantas Kenda* (Vía Quevedo km 1½, a una cuadra del Banco Pichincha): [búsqueda de Maps]» + «¿Qué día cree que puede pasar por *Mundillantas Kenda*?…» |
| «compáreme la Kenda con la Falken» (chat nuevo) | `03-comparativa-kenda-falken.png` |
| [botón Mundillantas Falken] → «mañana a las 10» | «Perfecto: *viernes 4 de diciembre a las 10 am en Mundillantas Falken*. Ya quedó registrado para el asesor.» |

En todo lo que salió del bot hay 0 `[PENDIENTE]`, 0 veces el teléfono, el mapa o la dirección de
Competimotor, y el nombre «Competimotor» solo en la respuesta de arriba, porque el cliente lo nombró.

## Lo que falta para que salga perfecto

Ver «3-dic-2026» en [`mundillantas-arranque.md`](../mundillantas-arranque.md).
