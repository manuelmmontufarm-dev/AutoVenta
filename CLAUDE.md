# AutoVenta — notas para quien trabaje acá

Bot de ventas de llantas por WhatsApp. Clientes: **Depot Tire** (Quito) y
**Mundillantas/Competimotor** (Santo Domingo). **Un solo código**:
cada cliente es su servicio de Railway y `NEGOCIO` elige su perfil
(`app/src/negocio/index.ts`); lo que cambia por cliente vive en
`negocio/negocios/<id>.ts`, `negocio/politicas/<id>.ts` y `assets/<id>/`.
Producción y staging de Depot deployan de `main` (auto-deploy de Railway
ENCENDIDO, confirmado por Manuel el 4-nov-2026): **un push a `main` sale a
todos los clientes en el mismo deploy**. Se sube cuando Manuel lo pide, a
cualquier hora: no hay que esperar a que cierre Depot (regla quitada por
Manuel el 4-dic-2026).

## Cómo trabajar acá

- **Terminado**, en un arreglo de error, significa: la falla se reprodujo, hay una prueba que falla sin
  el arreglo, pasan las comprobaciones de abajo que tocan a ese cambio y el resumen dice qué no se pudo
  probar. En lo demás (función nueva, documento, diseño) no hay falla que reproducir: está terminado
  cuando hace lo pedido, se probó todo lo que se puede ejecutar y el resumen dice qué quedó sin probar.
- Lee, edita, prueba y usa el simulador sin pedir permiso. Si el pedido es explicar o revisar, no cambies código.
- Pide el visto bueno de Manuel antes de publicar en `main`, cambiar variables de Railway, escribir en una
  base de producción o mandar un WhatsApp real, salvo que ya lo haya pedido en esa tarea. Cuando lo pide,
  se hace en el momento.
- Suele haber varias sesiones a la vez: trabaja en tu propio worktree desde `origin/main` y no toques
  cambios sin commitear que no hiciste.
- **Número de Depot (+593 98 280 1766):** bloqueado por Meta desde el 12-dic-2026; el único intento de
  registro que Meta permitió falló el 18-dic (sin novedad anotada al 22-dic). No intentes registrarlo
  ni borrarlo de nuevo sin respuesta de soporte de Meta y el visto bueno de Manuel.

## Cliente nuevo: una sola carpeta

[`docs/cliente-nuevo/`](docs/cliente-nuevo/README.md) — los pasos en orden para dar de alta un
cliente, las preguntas que hay que hacerle, los errores que ya cometimos y las plantillas de
WhatsApp. Se empieza siempre por ahí, y lo que se aprende con cada cliente se anota ahí el mismo día.

## Antes de arreglar un error: leé el orden

[`docs/COMO-ARREGLAR-EL-BOT.md`](docs/COMO-ARREGLAR-EL-BOT.md) — el lazo de seis
pasos (buscar la familia, reproducir, prueba en rojo, elegir la capa, arreglar
en la fuente única, verificar). Está escrito a partir de los errores que hubo
que arreglar dos y tres veces por saltarse un paso.

## Probar un cambio: el simulador, no el WhatsApp real

```bash
cd app && npm run sim        # → http://localhost:3210
```

Levanta el bot entero contra una base local desechable, una Graph API de
mentira y una foto del catálogo, con la **configuración de producción copiada**
(prompts, guardián, beneficios) y los **modelos que Depot usa de verdad**
(se leen del servicio en Railway). Es la forma de reproducir un caso las veces
que haga falta, con el stock congelado en el número del reporte.

Necesita en `app/.env.sim` una clave propia de OpenAI (**no la del bot**: esos
tokens se los cobramos a Depot; sin ella no arranca) y `ANTHROPIC_API_KEY` para
probar con los modelos Claude que atienden hoy.

Detalles, banderas y qué NO prueba: [`app/scripts/sim/README.md`](app/scripts/sim/README.md).

## Después de tocar el bot, corré estas cuatro

```bash
cd app && npm run sim:humo                              # ¿el simulador sigue andando? (0 tokens)
cd app && npx vitest run test/simuladorFidelidad.test.ts # ¿sigue siendo fiel a producción?
cd app && npx vitest run test/perfilAjeno.identidad.test.ts test/perfilAjeno.politica.test.ts # ¿nada de Depot se cuela a otro cliente?
cd app && npm run sim -- --perfil ejemplo --humo        # ¿el bot arranca con otro perfil? (0 tokens)
```

La segunda falla si agregaste una **tabla de configuración** o una **variable
de entorno** que el simulador no sabe copiar. No la silencies: clasificá lo
nuevo en `app/scripts/sim/lib/tablas.mjs` o `app/scripts/sim/lib/entorno-prod.mjs`.
Un simulador que se quedó atrás sigue contestando — solo que contesta como otro
bot, y lo que se pruebe ahí deja de decir algo del que atiende a los clientes.

## Dos cosas que se olvidan

- La política comercial tiene una sola fuente: `app/src/agent/compactPlaybook.ts`.
  `prompts.ts` solo agrega negocio, estilo administrable y objetivo de etapa;
  no vuelvas a copiar reglas allí.
- La suite completa es `cd app && npm test`. Las de integración necesitan un
  Postgres local escuchando. Si algo falla, compáralo con `main` antes de
  culpar a tu cambio: `main` a veces trae fallos propios (el 14-dic-2026 eran
  8, PR #160; el número de hoy hay que medirlo, no copiarlo de acá).

## Qué modelo hace qué (leído de Railway el 24-dic-2026)

| Pieza | Depot (`AutoVenta`) | Competimotor (`Competimotors`) y `Mundillantas` |
|---|---|---|
| Vendedor | `claude-haiku-5-5` (esfuerzo medium) para todos | `claude-haiku-5-5` (esfuerzo medium) para todos |
| Guardián, visión y clasificador | `claude-haiku-5-5` | `claude-haiku-5-5` |
| Respaldo si Claude falla | `gpt-5.5` | `gpt-5.5` |
| Audios | `gpt-4o-transcribe` | `gpt-4o-transcribe` |

La tabla envejece; la verdad está en las variables de cada servicio (`railway variables --service AutoVenta`;
no pegues la salida entera, trae claves). Pasa siempre `--service`: el enlazado por defecto puede ser el
de otro cliente.

- El vendedor y el Guardián Claude entran por las variables del canary (`OPENAI_CANARY_MODEL`,
  `OPENAI_CANARY_MODEL_VENDEDOR`, `OPENAI_CANARY_MODEL_GUARDIAN`, `AI_CANARY_DIGITS`, `AI_CANARY_SCOPE`),
  que hoy cubren a todos los teléfonos. Por eso `OPENAI_MODEL=gpt-5.5` no es el modelo que atiende. Lo
  decide `app/src/agent/canary.ts`; `AI_AB_VENDEDOR_*` manda sobre
  eso, y desde el 24-dic pone a Haiku en los diez dígitos de los tres clientes (ya no es un A/B).
- Todo modelo de chat pasa por `completarChat` (`app/src/agent/chat.ts`): un nombre que empieza con
  `claude-` va a Anthropic y el resto a OpenAI. No llames a `openai.chat.completions.create` directo: ese
  camino queda fuera de las pruebas sin avisar.
- Todo lo que llame al Guardián le pasa el `phone` de la conversación; sin él, ese camino queda fuera del
  grupo sin avisar (pasó con los seguimientos).
- Antes de un lote con Claude: `cd app && npm run claude:humo`. La clave de Anthropic de `app/.env.sim` es
  la misma de producción (mismo saldo). Historia y costos:
  [`docs/planning/PLAN-CAMBIO-A-CLAUDE.md`](docs/planning/PLAN-CAMBIO-A-CLAUDE.md).

## Cambiar un prompt del bot o su modelo

Lee primero la guía oficial del modelo que atiende esa pieza, porque lo que ayuda a uno puede estorbar a otro:

- [Sonnet 5.5](https://platform.claude.com/docs/en/build-with-claude/prompt-engineering/prompting-claude-sonnet-5-5) y
  [Haiku 5.5](https://platform.claude.com/docs/en/build-with-claude/prompt-engineering/prompting-claude-haiku-5-5), los de hoy.
- [Opus 5.6](https://platform.claude.com/docs/en/build-with-claude/prompt-engineering/prompting-claude-opus-5-6) y
  [GPT-5.6](https://developers.openai.com/api/docs/guides/prompt-guidance-gpt-5p6), si se prueba alguno.

Las guías de Opus 5.6 y GPT-5.6 coinciden en no reescribir un prompt que ya funciona. El orden:

1. Parte de una falla vista en conversaciones reales y mide el prompt actual con esos casos.
2. Haz un solo cambio: quita la regla repetida o contradictoria, o agrega la instrucción más corta que la
   arregle. Si cambias de modelo, deja prompt y esfuerzo iguales en la primera medición.
3. Repite los mismos casos (al menos 2 vueltas) y compara calidad, costo y tiempo.

Explica el porqué de cada regla y guarda «NUNCA» y «PROHIBIDO» para lo que de verdad no puede pasar. Lo
que tiene que cumplirse siempre va en código después del Guardián, no en el prompt.

## Neumo: el bot que se mejora solo

Desde el 25-dic-2026, en Depot, un proceso dentro del servidor lee chats cada hora, prueba textos y tiempos, y adopta lo que gana sin
pedir permiso. Antes de tocar el saludo, lo que va después de cotizar, la pregunta del día o el primer recordatorio lee
[`docs/neumo/README.md`](docs/neumo/README.md): ese texto puede estar en una prueba, y cambiarlo a mano la arruina. Los errores de código que
encuentra quedan en el panel → Neumo → «Errores que se repiten».

## Pruebas A/B: el laboratorio

Antes de empezar, cambiar o cerrar una prueba lee [`docs/laboratorio/README.md`](docs/laboratorio/README.md). Toda
prueba se anota en `app/src/laboratorio/pruebas.ts` antes de empezar, y corre una sola a la vez por negocio. El repo
es público: ni cifras del negocio ni textos de clientes van a un commit o un PR.

## Cómo se reportan los resultados: gráficos de control

Todo resultado medido (lotes del simulador, A/B, canary, auditorías, costos) se muestra como
**gráfico de control**, con un bloque corto «Qué estás viendo» al principio: fase I (antes del
cambio) fija la línea central y los límites ±3σ; fase II se juzga contra ellos; una señal es un
punto fuera de límites u 8 seguidos del mismo lado. Dentro de límites es ruido, no «mejor» ni
«peor». Los límites solo valen con una fase I de unos 20 puntos o más: con menos (las 2 vueltas
mínimas de un cambio de prompt, por ejemplo) va una tabla antes/después que diga «muestra
insuficiente para límites», sin sacar conclusiones de mejor o peor. Herramientas:
`app/scripts/sim/grafico-canary.mjs` (lotes del simulador) y
`app/scripts/canary/control-charts.mjs` (producción, solo lectura).

