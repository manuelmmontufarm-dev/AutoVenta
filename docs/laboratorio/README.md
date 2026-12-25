# Laboratorio: probar cambios del bot y decidir con números

> Desde el 25-dic-2026 las pruebas de **textos y tiempos** de Depot las lleva sola [Neumo](../neumo/README.md). Este laboratorio queda
> para lo que Neumo no toca: cambios de código, de modelo o de prompt, y los errores que él encuentra. Su `resumen` trae `neumo`.

Una tarea en la nube (Claude Opus 5.6) mide el bot, lee chats, propone cambios y dice cuándo una prueba
ganó o perdió. Manuel aprueba lo que sale a producción. Esta guía es la que lee la tarea en cada corrida.

## Las piezas

| Pieza | Dónde | Qué hace |
|---|---|---|
| Registro de pruebas | [`app/src/laboratorio/pruebas.ts`](../../app/src/laboratorio/pruebas.ts) | Qué se prueba, qué número decide, cuántos chats necesita, hasta cuándo |
| Las cuentas | [`app/src/domain/laboratorio.ts`](../../app/src/domain/laboratorio.ts) | Intervalo, veredicto, freno, gráfico de control. En código, para que no dependan de quién lee |
| La ventana a los datos | `GET /api/laboratorio/resumen`, `GET /api/laboratorio/chats` | Conteos, y chats sin nombre, teléfono, cédula ni correo |
| El freno | `POST /api/laboratorio/frenar` | Vuelve a contar y apaga la prueba solo si hay daño (z ≤ −3). Si no, se niega |
| Ideas | [`ideas.md`](ideas.md) | Lo que falta probar, en orden |

La ventana usa `LABORATORIO_KEY`, que no abre nada más. La clave de la base y la `ADMIN_KEY` **no** van a la nube.

## Las reglas para que una prueba sirva

1. **Se escribe antes de empezar.** `margen`, `chatsPorBrazo` y `tipo` no se tocan después: cambiarlos viendo
   los datos es elegir el resultado.
2. **Una sola a la vez por negocio** entre las de este registro: todas reparten por el mismo último dígito, y con dos no se sabe cuál movió
   el número. Las de Neumo pueden ser varias porque cada una reparte distinto y toca un punto distinto (una por punto).
3. **Un solo número decide, y se elige antes (`mide`).** `cotiza`: % de chats que cotizan. `visita_tras_cotizar`: de los
   cotizados, % que da día de visita; es el que toca si el cambio ocurre después de la cotización. Las ventas con factura son lo que importa, pero son tan
   pocas que notar un cambio de 2 a 3 % pide unos 3.800 chats por brazo. Ventas, visitas, costo, errores y
   correcciones del Guardián se vigilan y se cuentan, no deciden.
4. **El grupo sale del último dígito del teléfono**, así un cliente siempre habla con el mismo bot.
5. **No hay veredicto antes de los chats planeados.** Mirar cada día y parar cuando «ya se ve bien» encuentra
   ganadores que no existen. Lo único que se mira a diario es el freno, y por eso pide 3σ.
6. **`superior` o `no_inferior`.** Si el cambio busca vender más, tiene que ganar. Si busca otra cosa (costar
   menos), basta con descartar que venda peor por más del `margen`.
7. **«No concluyente» es un resultado.** Se queda el control y se anota qué se aprendió.
8. **El A/B compara dos bots en los mismos días; el gráfico de control vigila uno en el tiempo.** El gráfico no
   dice qué brazo gana: avisa si algo se rompió para todos. Dentro de los límites es ruido. Pide 20 días de fase I.

Chats por brazo, partiendo de 30 % que cotiza (95 % de confianza, 80 % de potencia):

| Diferencia que se quiere notar | Chats por brazo |
|---|---|
| 10 puntos | 354 |
| 5 puntos | 1.374 |
| 3 puntos | 3.760 |

Por eso a producción van **cambios grandes**. Los chicos se deciden en el simulador.

## El camino de una idea

1. Sale de chats reales o de los hallazgos del Guardián, y dice cuántas veces se vio.
2. Se anota en `ideas.md` con qué debería mover y cuánto.
3. Se escribe el cambio con su prueba y se abre un PR en borrador.
4. Se mide en el simulador con los modelos de verdad. **Esto hoy corre en la Mac**, no en la nube: necesita claves
   de IA, y las de `app/.env.sim` gastan del mismo saldo que el bot de producción.
5. Manuel aprueba y se mergea. Si va como A/B, se agrega a `pruebas.ts` en ese mismo PR.
6. Al llegar a los chats planeados sale el veredicto. Otro PR cierra la prueba con su `aprendizaje`.

## Lo que la tarea no puede hacer

Mergear, publicar en `main`, cambiar variables de Railway, escribirle a un cliente. **El repo es público**: ni cifras
del negocio ni pedazos de chats van a un commit, un PR o un issue. Los números van en el reporte de la corrida.

## Las pruebas hasta hoy

- `2026-11-vendedor-haiku` **se cerró sin veredicto estadístico**. Empezó el 28-nov sin chats planeados, y el 24-dic Manuel
  pasó a todos a Haiku antes de llegar a los 1.300 por brazo. Competimotor y Mundillantas pasaron el mismo día, sin prueba.
- `2026-12-cierre-corto` **pasó a Neumo** el 25-dic, sin veredicto: es su primera prueba de `invitacion`, ahora repartida por teléfono completo y no
  por par o impar. En los otros clientes el cierre corto sigue como estaba.

**Al leer el gráfico de control:** hasta el 24-dic la mitad de los teléfonos usaba Sonnet; desde el 25-dic todos usan Haiku. Si
aparece una señal después de esa fecha, el cambio de modelo es la primera sospecha.
La reactivación automática (dígitos 0-1 sin mensaje) está apagada. Si se prende, reparte por el mismo dígito y puede mover visitas:
hay que decirlo en el reporte.

## Prender y apagar

- Sin `LABORATORIO_KEY` en el servicio, las tres rutas contestan 503.
- Para volver a prender una prueba frenada: se borra la fila `laboratorio_freno` de `settings` y se reinicia el servicio.
  Lo normal es cerrarla en `pruebas.ts` con `veredicto: "frenada"`.
- Hoy solo mira Depot. Para otro cliente: su `LABORATORIO_KEY`, su prueba con `negocio`, y su dirección en la tarea.
