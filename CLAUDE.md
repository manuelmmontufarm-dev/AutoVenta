# AutoVenta — notas para quien trabaje acá

Bot de ventas de llantas por WhatsApp. Clientes: **Depot Tire** (Quito) y
**Mundillantas/Competimotor** (Santo Domingo, en prueba). **Un solo código**:
cada cliente es su servicio de Railway y `NEGOCIO` elige su perfil
(`app/src/negocio/index.ts`); lo que cambia por cliente vive en
`negocio/negocios/<id>.ts`, `negocio/politicas/<id>.ts` y `assets/<id>/`.
Producción y staging de Depot deployan de `main` (auto-deploy de Railway
ENCENDIDO, confirmado por Manuel el 4-nov-2026): **un push a `main` sale a
todos los clientes en el mismo deploy**. Se sube cuando Manuel lo pide, a
cualquier hora: no hay que esperar a que cierre Depot (regla quitada por
Manuel el 4-dic-2026).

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

Necesita clave propia de OpenAI en `app/.env.sim` — **no la del bot**: esos
tokens se los cobramos a Depot. El simulador se niega a arrancar sin ella.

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
- La suite completa es `npm test` (unas 825 pruebas). Las de integración
  necesitan un Postgres local escuchando.

## Canary de modelos (en producción desde el 24-oct-2026)

Teléfonos que terminan en dígito **par** atienden con vendedor `gpt-5.4` + Guardián
`gpt-5.4-mini`; los **impares** siguen con `gpt-5.5`. **Desde el 2-nov-2026 los grupos están
cruzados** (`AI_CANARY_DIGITS=1,3,5,7,9`): el canary son los impares, el control los pares. **Desde el
6-nov-2026 (17:47 UTC) es «solo Guardián»** (`AI_CANARY_SCOPE=guardian`, fase III hasta el 20-nov): el
vendedor 5.4 cotizaba 16 puntos menos, así que el vendedor volvió a `gpt-5.5` para todos y solo el
Guardián de los impares sigue en `gpt-5.4-mini`. Lo decide `src/agent/canary.ts` con las
variables `OPENAI_CANARY_MODEL`, `OPENAI_CANARY_MODEL_VENDEDOR`, `OPENAI_CANARY_MODEL_GUARDIAN`,
`AI_CANARY_DIGITS` y `AI_CANARY_SCOPE` del servicio Depot_Tire en Railway. Las corridas del
grupo llevan `+canary` en `ai_runs.route`. Todo lo que llame al Guardián tiene que pasarle el
`phone` de la conversación, o ese camino se queda fuera del canary sin avisar (pasó con los
seguimientos).

**A/B del vendedor (desde el 28-nov-2026, solo Depot):** con `AI_AB_VENDEDOR_MODEL=claude-haiku-5-5`,
`AI_AB_VENDEDOR_DIGITS=1,3,5,7,9` y `AI_AB_VENDEDOR_EFFORT=medium`, los teléfonos impares atienden el
vendedor con Haiku 5.5 y los pares con Sonnet 5.5 (`OPENAI_CANARY_MODEL_VENDEDOR`). Solo el vendedor; el
Guardián es Haiku para todos. Se mide por paridad del teléfono y `ai_runs.model`.

## Claude como proveedor alterno (rama `feat/proveedor-fable`, 22-nov-2026)

Todo modelo de chat pasa por `app/src/agent/chat.ts` (`completarChat`). Si el nombre empieza
con `claude-` lo atiende Anthropic (`chatClaude.ts` traduce de ida y vuelta); si no, OpenAI
como siempre. No hay variable de proveedor: se pone el modelo en la variable de siempre
(`OPENAI_CANARY_MODEL_VENDEDOR=claude-fable-5-2`) y hace falta `ANTHROPIC_API_KEY`. Audios y
fitment siguen en OpenAI. **No llames a `openai.chat.completions.create` directo**: ese camino
se queda fuera de la prueba sin avisar. Antes de un lote: `cd app && npm run claude:humo`
(centavos; clave de pruebas en `app/.env.sim`). Plan, costos reales y orden de las pruebas:
[`docs/planning/PLAN-CAMBIO-A-CLAUDE.md`](docs/planning/PLAN-CAMBIO-A-CLAUDE.md).

## Cómo se reportan los resultados: gráficos de control

Todo resultado medido (lotes del simulador, A/B, canary, auditorías, costos) se muestra como
**gráfico de control**, con un bloque corto «Qué estás viendo» al principio: fase I (antes del
cambio) fija la línea central y los límites ±3σ; fase II se juzga contra ellos; una señal es un
punto fuera de límites u 8 seguidos del mismo lado. Dentro de límites es ruido, no «mejor» ni
«peor». Herramientas: `app/scripts/sim/grafico-canary.mjs` (lotes del simulador) y
`app/scripts/canary/control-charts.mjs` (producción, solo lectura).

