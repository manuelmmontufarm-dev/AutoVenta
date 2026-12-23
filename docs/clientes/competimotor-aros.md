# Aros (rines) de Competimotor y Mundillantas

Variedad nueva de producto desde el 22-dic-2026. Sale del Excel `AROS2027.xlsx` del negocio: **127 aros** del rin 13 al 20,
41 en oferta, 36 sin precio («PREG») y 3 con foto referencial. Depot no vende aros (`politica.vendeAros` apagado): no ve nada de esto.

## Cómo funciona

| Qué | Dónde |
|---|---|
| Catálogo semilla | `app/assets/mundillantas/aros.json`, fotos en `app/site/assets/aros/` (lo arma `app/scripts/aros/generar_catalogo.py`) |
| Huecos por vehículo | `app/assets/mundillantas/aros-vehiculos.json`: 265 filas con sus fuentes y su confianza |
| Cambios del negocio | Panel → Herramientas → **Aros**. Se guardan en `settings.catalogo_aros` (solo la diferencia con la semilla) y se copian a la marca hermana |
| Reglas (calce, orden, qué llanta va en qué ancho, ¿pide aros o llantas?) | `app/src/domain/arosDeVenta.ts` |
| Conversación | `app/src/agent/aros/`: un carril aparte del de llantas, con su prompt, sus herramientas y sus controles por código |
| Piezas | `app/src/render/arosPiezas.ts`; muestras con `npx tsx scripts/aros/muestra-piezas.ts carpeta` |
| Panel | `app/src/server/aros.ts` y `hub/src/screens/Aros.tsx` |
| Desde el chat (también el celular) | «+» → **Aros**: opciones (hasta 4) o cotización. Ruta `send-aros` en `app/src/server/admin.ts`, pantalla `hub/src/components/arosEnChat.tsx` |
| Pruebas | `app/test/arosDeVenta.test.ts`, `app/test/arosDesdeElChat.integration.test.ts` y `app/scripts/sim/escenarios-aros.mjs` |

**Precio.** Siempre por juego de 4. «Solo aros» lleva válvulas, tuercas y enllantaje; «con todo» suma balanceo y alineación.
Aros + 4 llantas = precio de «solo aros» + llantas, porque con 4 llantas el balanceo y la alineación ya van sin costo.

**Qué llanta se ofrece con el aro.** La que va en ese ancho y además respeta la altura original del vehículo: ±3 % en autos, hasta +6 % en
camionetas. Sin saber la altura, un auto no recibe llantas de más de 660 mm. (En el simulador salió una 215/75R15 para un Kia Rio, 13 % más alta.)

**Lo que se cumple por código, no por prompt:** un monto que no salió de una herramienta no sale; no se dice que no hay; no se promete que
calza ni que son originales, forjados o de tal país; si dice que avisó al asesor, el aviso existe.

**Sin precio.** El aro se muestra y, si lo quieren cotizar, se avisa al asesor. Al ponerle precio en el panel el bot lo cotiza solo.

**Recordatorio de visita por plantilla.** La plantilla aprobada por Meta dice «sus llantas»: a quien solo cotizó aros no se le manda.

## Por confirmar con el negocio

1. Los 36 precios que dicen «PREG».
2. Si los precios ya incluyen IVA y si cambian por pagar en efectivo o con tarjeta.
3. La garantía de los aros BM (A13 a A20) y de RGW, DX681 y 61630.
4. Que con 4 llantas + aros el balanceo y la alineación van sin costo.
5. Medidas dudosas: 803.163921 (el Excel dice 16x6.5, la web de RW 16x8), 803.164282, A17.529, A20.178, y el color de A16.798.
6. La foto de los 3 aros con foto referencial.

## Lo investigado de cada aro


Investigado el 22-dic-2026. Marcas: **[C]** confirmado con fuente o visto en la foto · **[I]** inferencia · **[P]** pendiente de preguntar al cliente o al importador.

### 0. Avisos antes de programar el bot

1. **"D-Max nueva, 130 6H" no es toda D-Max.** Desde marzo de 2025 la D-Max que se vende en Ecuador es una Maxus T60 con otro nombre [C: https://en.wikipedia.org/wiki/Maxus_T60]. La T60 usa **6x130, centro 74.6, tuerca M12x1.5** [C, base de medidas: https://tirewheelguide.com/sizes/maxus/t60/2022/]. La D-Max anterior usa **6x139.7, centro 100.1** [C: https://arosrw.com.ec, tabla de compatibilidad]. Que la D-Max ecuatoriana conserve el 6x130 es [I], pero coincide con el Excel. El bot debe preguntar siempre: "¿Es la D-Max nueva, modelo 2026, o la anterior?".
2. **El aro correcto en pernos puede no servir con la llanta que ya tiene.** Un aro 13x7 u 8, o 14x7 u 8, queda fuera del rango ETRTO de medidas comunes como 175/70R13, 185/70R13, 175/65R14 o 185/65R14 (sección 5). El bot no debe decir "sirve con sus llantas" sin comparar ancho.
3. **Los logos no prueban la marca.** En fotos de la familia A1x se ven tapas Fuel, Method, TRD, Black Rhino, Rays, Vossen, ION, Hyundai, y grabados como "ADVAN Racing" o "FORGED JAPAN". No hallé nada que acredite que sean originales. El bot no debe decir "Fuel original", "forjado" ni "japonés"; sí "diseño estilo…" o solo el código.
4. **Datos del Excel que no cuadran:**
   - 803.163921: el Excel dice 16X**6.5** BLACK MACHINE; la web de RW dice 16X**8**, BLACK/RING POLISH/RIVET. La propia ficha del Excel pone "8 PLG" en otra casilla, así que lo más probable es que sea 16x8 [I]. https://arosrw.com.ec/ec/aros/rw-tu-estilo/0000189-16x8-114-3x5-et-5-cb73-1-black-ring-polish-rivet
   - A16.798: dice SMATTEGM (gris mate) y la foto muestra negro brillante con cara maquinada.
   - A17.529 sin ET ni CB; A20.178 con descripción "Z"; 803.8659, 803.3775 y DX681 sin algún dato técnico.
5. **Offset y RTV.** Hay muchos aros con ET 0 o negativo; sobresalen más que el original. Ver preguntas 9 y 24.

### 1. Procedencia

#### Familia 803.xxxxx = RW ("RossWheel", "RW Tu Estilo")

| Dato | Hallazgo | Estado |
|---|---|---|
| Marca | Aros RW / RossWheel; marca ecuatoriana | [C] https://arosrw.com.ec/ec/quienes-somos · https://mantallanta.com/collections/aros-rw |
| Empresa detrás | **Autoradiador S.A.**, Guayaquil, Esmeraldas 1222 y Aguirre. Su web presenta Aros RW y comparte dirección y teléfono con arosrw.com.ec | [C] https://www.autoradiador.com/aros-rw/ |
| Importa de China | Registros de aduana la vinculan con Zhejiang Sunrise Wheels y Zhejiang Qicheng Auto Wheels | [C, agregador; vi el resumen de búsqueda, la página dio error 403] https://www.importgenius.com/ecuador/suppliers/zhejiang-sunrise-wheels-manufacture-co-ltd |
| País de fabricación | **China**: muy probable. Muchos modelos RW llevan "SUN/SUNR" en el nombre. RW no publica el país | [I] |
| Garantía | **1 año por defecto de fábrica**, y pide **registrar la factura**. No cubre mala instalación, rayones, golpes, huecos, accidentes, químicos, agua de mar, sobrecarga ni llanta de medida incorrecta. El reclamo va por el distribuidor que vendió | [C] https://arosrw.com.ec/ec/garantia |
| Certificación | RW declara IATF y ISO/TS 16949:2009. Son de **gestión de calidad**, no pruebas de cada aro. Una web cita TÜV Rheinland y la otra QualityAustria | [C que lo declaran; certificado no visto] |
| JWL / VIA | En la foto de 803.16220 se ve grabado "VIA" y lo que parece "JWL". RW no lo publica | Marca visible [C]; validez [P] |
| Material | Aleación de aluminio fundido | [I] RW habla de "aleación" y "aluminio" en general; no publica proceso |

- **"SAIT Mundillantas" figura como distribuidor oficial RW** en Santo Domingo (Abraham Calazacón y vía Quevedo #833). También Importadora Argut y Aromotor. [C] https://arosrw.com.ec/ec/contacto
- RW dice ser distribuidor autorizado de OZ Racing, Fuel Off-Road y Ballistic [C que lo declara: https://arosrw.com.ec/ec/blog/rw-y-sus-marcas-aliadas-oz-racing-fuel-off-road-y-ballistic]. Eso no vuelve original a cualquier 803 con tapa Fuel u OZ; hay que confirmarlo por código [P].
- **Códigos exactos encontrados en arosrw.com.ec (10 de 41):** 803.162919, 803.5331, 803.164377, 803.163674, 803.164216, 803.163921, 803.163924, 803.163925, 803.163926, 803.164237. En mantallanta.com además: 803.8659, 803.162450, 803.163481.

#### Familia A13 / A14 / A15 / A16 / A17 / A18 / A20 = BM Performance

El logo de la tapa es la cabeza de un animal con melena y las letras **"BM"**; las cajas de las fotos también dicen BM [C, foto]. Cuidado: "BM" en la descripción significa *black machined*, no la marca.

| Dato | Hallazgo | Estado |
|---|---|---|
| Marca | BM Performance ("aros BM") | [C] https://cuencallantas.com/mejores-marcas-aros-carro-ecuador/ |
| Importador | **Brodmen S.A.**, Guayaquil (La Garzota). Lema en directorios: "Prefiere Calidad, Elige BM Performance" | Vínculo marca–empresa [C] https://cuencallantas.com/aros-aleacion-ligera-autos-compactos/ · https://www.facebook.com/BRODMEN.EC/. Que los códigos A1x sean suyos: [I] por logo y caja |
| Proveedores | Zhejiang Huatai Aluminum Wheel, Zhejiang Qicheng Auto Wheels; aduana registra "aros de llantas" | [C, agregador] https://www.trademo.com/companies/brodmen-s-a/27979519 |
| País | **China**, muy probable | [I] |
| Material | Aluminio fundido. Huatai se presenta como fábrica de aros de aleación de aluminio con proceso de fundición | [C de la fábrica: https://citexpo.com.cn/company/huatai.php]; [I] para cada aro |
| Garantía | **No encontré ninguna publicada** | [P] |
| Certificación | Varias fotos (A14.1335, A14.1181, A15.1722, A15.1800) muestran marcas fundidas tipo "VIA" y "JWL" | Marca visible; validez [P] |

No encontré en la web ningún código A1x exacto (busqué A15.1544, A16.770, A15.1271, A13.446).

#### Otros códigos
RGW5899, RGW8879, DX681 y 61630: procedencia **no identificada**. RW usa nombres de modelo parecidos ("DX136 RY", "DX249 RY", "DX587 RY"), así que DX681 podría venir de una fábrica de ese grupo [I débil].

#### Qué puede decir el bot
> "Son aros de aluminio nuevos. Los RW tienen garantía de 1 año por defecto de fábrica con la factura registrada; no cubre golpes ni rayones."

Para los BM: "La garantía se la confirma el asesor". Origen: no afirmar "China" ni otro país hasta que el importador lo confirme.

### 2. Fotos faltantes

**No encontré ninguna foto del código exacto. No descargué nada**; la carpeta `fotos_web/` está vacía.

| Producto | Resultado |
|---|---|
| 803.163267 (15x6 4x100 ET40) | No está en las 651 fichas de aros de arosrw.com.ec, ni en el catálogo público de mantallanta.com que pude leer, ni en búsqueda web |
| 803.164017 (16x7 4x100 ET29) | Igual |
| 13x6 4x100 ET-5 BM sin código | No identificable. Lo más cercano es 803.163132 (13x6 4x100 **ET35**): otro aro, no usar |

Vía directa: pedirlas a RW, WhatsApp +593 98 434 7954 (Guayaquil) o +593 98 722 9636 (Quito) [C: arosrw.com.ec]. Mercado Libre y TikTok bloquearon la lectura; Facebook Marketplace no se revisó.

### 3. Acabados

"Fuente": **RW** = la misma referencia aparece con la sigla en una tienda y el nombre completo en la otra; **Lista** = tabla de otro fabricante; **Foto** = deducido de la imagen.

| Sigla | Significado | Nombre para el cliente | Fuente |
|---|---|---|---|
| S/LP | Silver / Lip Polish | Plateado con borde pulido | Lista + foto |
| B/LP | Black / Lip Polish | Negro con borde pulido | RW ("black-lip-polish") |
| GM/LP | Gun Metal / Lip Polish | Gris plomo con borde pulido | RW |
| BM | Black Machined | Negro con cara maquinada (negro con plateado) | RW |
| BM/UC-R | + Undercut Red | Negro con plateado y filo interior rojo | RW + foto |
| BM/UC-Y | + Undercut Yellow | Negro con plateado y filo interior amarillo | Foto |
| BM/UC-B | + Undercut Blue | Negro con plateado y filo interior azul | Foto |
| BM/UC-M | + Undercut Machined | Negro con plateado y filo interior plateado | Foto [I] |
| BM/U-M | Igual a BM/UC-M | Igual al anterior | [I] |
| MACH | Machined | Maquinado (metal a la vista) | RW |
| SP | Silver Polish | Plateado pulido | Lista + foto |
| SL/LP | Silver / Lip Polish | Plateado con borde pulido | Lista + foto |
| SM/LP | Silver Machined / Lip Polish | Plateado maquinado con borde pulido | Foto. Ojo: en otros fabricantes SM es "spoke milling" |
| SM/UC-M | Silver Machined / Undercut Machined | Plateado maquinado completo | Foto [I] |
| S | Silver | Plateado | Lista |
| B | Black | Negro brillante | RW |
| MTGM | Matte Gun Metal | Gris plomo mate con cara maquinada | Foto (A14.1181) [I] |
| SMATTEB / SMATE BLACK | Semi-matte Black | Negro mate | RW ("Negro mate") |
| SMATTEGM | Semi-matte Gun Metal | Gris plomo mate | [I] |
| SMATTEBM | Semi-matte Black Machined | Negro mate con plateado | RW + foto |
| MCG-L | Prob. Matte Carbon Grey – Lip | Gris grafito mate con borde claro | Foto; expansión de la sigla [I] |
| XGR | Código propio de gris | Gris grafito mate | Foto; sigla no documentada |
| S/LP-RBT CH | + Rebite/rivet Chrome | Plateado, borde pulido y remaches cromados | Foto [I] |
| BM-RBT CHR | + rivet Chrome | Negro con plateado y remaches cromados | Foto [I] |
| BM/L-B | L-B sin confirmar (¿lip o line black?) | Negro con plateado | **No confirmado**; la foto no muestra borde negro |
| HYPER BLACK | Pintura metálica oscura | Gris oscuro brillante (casi negro) | RW + lista |
| HYPER SILVER | Pintura metálica clara | Plateado brillante | RW + lista |
| UNDERCUT | Rebaje interior detrás de los rayos | Filo interior de color | RW lo traduce como "rebaje" |
| MILLED DOTS / MILLING | Fresado | Detalles plateados tallados | Lista + foto |
| RIVET | Remaches | Con remaches decorativos | Lista + foto |
| RING / RING POLISH | Anillo exterior | Con aro exterior de otro color / pulido | RW ("anillo") |

Fuentes: https://www.stamfordwheels.com/product-color-code/ · https://mosautoshina.ru/article/wheel-colors/ · https://mantallanta.com/collections/aros-rw · https://arosrw.com.ec. No existe un estándar mundial: cada fábrica usa sus siglas. Los remaches son **decorativos** [I]; no hablar de "beadlock".

### 4. Las 30 preguntas

**Sobre el orden:** es mi estimación según guías de tiendas, publicaciones y anuncios. No encontré una estadística, y no pude leer las preguntas de Mercado Libre ni de Facebook. Conviene reordenarla con los chats reales del cliente. Lo marcado **[P]** es política del negocio.

1. **¿Le queda a mi carro?** Dígame marca, modelo, año y versión. Deben coincidir pernos y manzana, centro, offset y espacio para el freno. Una foto del reverso del aro actual ayuda.
2. **¿El precio es por uno o por el juego?** Por el juego de 4. (En el Excel, A15.1382 "SOLO 1 ARO" vale $75; los demás son juego.)
3. **¿Incluye llantas?** No, son solo los aros. Le cotizamos el combo.
4. **¿De cuántos huecos es y qué manzana?** "4x100" es 4 pernos en un círculo de 100 mm. Tiene que ser exacto: un aro 114.3 no va en 115 ni en 112.
5. **¿Por qué dice 4/8 huecos?** Trae 8 huecos para servir a dos medidas: 4 para 4x100 y 4 para 4x114.3. En su carro se usan solo 4. "5/10" y "6/12" es lo mismo.
6. **¿Tienen tarjeta o cuotas?** [P] En el mercado se ofrece diferido de 3 a 12 meses.
7. **¿Reciben mis aros viejos en parte de pago?** [P] Otras tiendas de Guayaquil y Salcedo sí lo anuncian.
8. **¿Me quedan con las llantas que tengo?** Solo si es el mismo rin **y** el ancho de la llanta entra en el ancho del aro (sección 5).
9. **¿Qué es el ET u offset?** Cuánto entra o sale el aro. ET alto queda más adentro; ET 0 o negativo sale más. Cálculo: *salida extra = (ET actual − ET nuevo) + (ancho nuevo − ancho actual en pulgadas × 12.7)*. Ej.: de 15x6 ET40 a 15x7 ET0 sale unos 53 mm más.
10. **¿Va a rozar?** Depende del ET, ancho, llanta y altura. Se comprueba con el volante a tope a ambos lados y con carga. No prometer "no roza" sin probar.
11. **¿Qué llanta le pongo?** Según el ancho del aro y el diámetro total original. Ver sección 5.
12. **¿Puedo subir de rin?** Sí, si el diámetro total no cambia más de ±3 %. Al subir 1" de aro baja el perfil de la llanta. Llanta más baja: se ve mejor, pero sufre más en huecos.
13. **¿Qué es el centro o CB?** El hueco central. Debe ser igual o mayor que la punta de eje. Si es mayor, se usan anillos centradores. **Si es menor, no entra.**
14. **¿Necesito anillos centradores?** Si el aro es 73.1 y su carro 54.1, 56.6, 60.1, etc., son recomendables para evitar vibración. RW los vende: plásticos $9.30 y aluminio $24.90 el juego de 4.
15. **¿Traen tuercas?** [P] No darlo por hecho. Deben tener la rosca del carro (M12x1.5, M12x1.25…) y el asiento del aro. Las originales a veces no sirven.
16. **¿Traen válvulas y tapas?** Tapas: se ven en las fotos. Válvulas: [P].
17. **¿Venden tuercas de seguridad?** [P] Existen en M12x1.25 y M12x1.5; el kit RW ronda $15. Guarde la llave: sin ella no puede sacar la rueda.
18. **¿Incluye montaje, balanceo y alineación?** El Excel trae dos precios: sin servicio y con balanceo y alineación.
19. **¿Hay que balancear y alinear?** Balancear, siempre que se monta una llanta. Alinear es lo recomendado al cambiar medida u offset.
20. **¿Hay que reajustar las tuercas?** **Sí, a los 50–100 km**, con torquímetro y al valor del manual. Referencia RW: sedán 80–100 Nm, SUV 100–130, camioneta 130–180.
21. **¿Tienen garantía?** RW: 1 año por defecto de fábrica con factura registrada; no golpes ni rayones. BM y otros: [P].
22. **¿Hacen envíos?** [P] costo y transporte. Pagar y confirmar medida antes; al recibir, revisar caja y aros.
23. **¿Son originales?** Son aros nuevos. No afirmar que son de la marca del logo sin respaldo del importador.
24. **¿Paso la revisión vehicular / matrícula?** No hallé una prohibición general de cambiar aros, pero **no deben sobresalir demasiado**. Ver recuadro.
25. **¿Son de aluminio o de magnesio?** De aluminio (aleación). Aquí se les dice "de magnesio" por costumbre.
26. **¿Aluminio o hierro?** Aluminio: más liviano, mejor vista. Hierro: más barato y se dobla antes de romperse; mejor para trabajo duro.
27. **¿Aguantan huecos? ¿Se pueden reparar?** Un golpe fuerte daña cualquier aro. Raspones: sí. Doblez leve: evaluarlo en taller. **Fisura: cambiar el aro, no soldar.**
28. **¿Y la llanta de emergencia?** Se queda la original. Si el aro nuevo usa otras tuercas, lleve las originales. El diámetro debe ser parecido; úsela solo para salir del apuro.
29. **¿Qué pasa con los sensores de presión (TPMS)?** Se pueden pasar al aro nuevo si el asiento de válvula es compatible; si son sensores nuevos, hay que programarlos.
30. **¿Cómo los limpio?** Agua, jabón suave y microfibra, con el aro frío. Sin ácidos ni desengrasante fuerte, sobre todo en pulidos. Secar siempre.

#### Revisión técnica (pregunta 24)
- **Santo Domingo (EPMT-SD, instructivo 2017)** [C]: llantas que sobresalen **más de 50 mm** de la carrocería son defecto. La tabla las pone como Tipo II y la observación de la misma ficha como **Tipo III** (el más grave). También observa aros con fisuras o soldaduras de más de 30 mm, mal adaptados o de distinto diámetro, y tuercas faltantes o flojas. Se basa en NTE INEN 2349:2003. https://www.epmtsd.gob.ec/docs/publicaciones/instructivoRTV.pdf (fichas 62 a 64)
- **Guayaquil (EPMTMG, abril 2026)** [C]: "llantas sobresalientes de la carrocería" Tipo 2, sin medida de tolerancia; "llantas con diámetro incorrecto" Tipo 2; "modificaciones o adaptaciones mal realizadas" en aros Tipo 3. https://atm.gob.ec/wp-content/uploads/2026/06/instructivo-revision-tecnica-vehicular-atm-12-06-2026-signed-signed-signed-signed2-signed-signed-signed.pdf
- Norma nacional: Resolución 025-DIR-2019-ANT; su Anexo I clasifica los defectos. **No pude abrirlo**, así que no sé si cambia la tolerancia. https://www.ant.gob.ec/wpfd_file/resolucion_no_025-dir-2019-ant/
- Los 50 mm se miden **desde la carrocería**, no contra el aro anterior.
- No encontré un reglamento INEN específico para aros [no concluyente].

> Respuesta sugerida: "Sí puede cambiar aros. Lo que observan en la revisión es que la llanta no sobresalga demasiado del guardafango, que el diámetro sea el correcto y que estén todas las tuercas. Este modelo sale más que el original; lo probamos antes de instalar."

**Fuentes técnicas:** ET, 3 %, torque, cuidado y material: https://arosrw.com.ec/ec/blog · reajuste a 50–100 millas: https://www.tirerack.com/wheels/tech/techpage.jsp?techid=107 (vía resumen de búsqueda) · pernos, centro y asiento de tuerca: https://www.speedautosusa.com/sitio/guias/rines-patron-pernos-offset-centro?lang=es · guía ecuatoriana: https://importadorajcllantas.com/como-elegir-aros-para-carro-medida-pcd-offset-ecuador/ · fisuras: https://www.race.es/desgaste-llantas y Tesla https://service.tesla.com/docs/BodyRepair/Body_Repair_Procedures/Model_3/HTML/es-es/GUID-66398835-2E83-4990-B3E7-CD6787CEE766.html · TPMS: https://www.hella.com/techworld/mx/informacion-tecnica/electricos-y-electronica-del-automovil/sistema-de-control-de-presion-de-los-neumaticos/sensores-de-presion-de-neumaticos-programacion-y-guia/ · diferido: https://mantallanta.com/aros/ · parte de pago: https://www.tiktok.com/discover/aros-rin-15-ecuador (vía resumen de búsqueda). Las respuestas 10, 16, 19, 28 y parte de la 30 son criterio técnico general, sin fuente puntual.

#### Medidas de vehículos comunes
Tabla publicada por RW, sirve para orientar y **no para confirmar**: tiene contradicciones (Yaris y Picanto con dos centros distintos; Hilux y L200 también).

| Vehículo | Pernos | Centro |
|---|---|---|
| Chevrolet Aveo, Sail, Spark (2010-15) | 4x100 | 56.6 |
| Kia Rio (2000-05), Picanto 2011+, Hyundai i10, Suzuki Swift | 4x100 | 54.1 |
| Toyota Yaris 2006-20 | 4x100 | 54.1 |
| Renault Logan, Sandero; Nissan March, Versa | 4x100 | 60.1 |
| VW Gol, Polo | 4x100 | 57.1 |
| Nissan Sentra B13, B14, Almera | 4x114.3 | 66.1 |
| Peugeot 206, 207 | 4x108 | 65.1 |
| Ford Fiesta, EcoSport 2003-12 | 4x108 | 63.4 |
| Hyundai Tucson, Santa Fe; Kia Sorento; Mazda 3, CX-5 | 5x114.3 | 67.1 |
| Nissan Qashqai, X-Trail | 5x114.3 | 66.1 |
| Toyota RAV4; Suzuki Grand Vitara 2005-15 | 5x114.3 | 60.1 |
| Suzuki Vitara 3p (1988-98), Jimny | 5x139.7 | 108.1 |
| Toyota Hilux, Fortuner | 6x139.7 | 106.1 |
| D-Max anterior; Great Wall Wingle; Nissan Frontier | 6x139.7 | 100.1 |
| Ford Ranger 2012-22; Mazda BT-50 | 6x139.7 | 93.1 |
| D-Max 2026 (Maxus) | 6x130 | 74.6 |
| Ford F-150 | 6x135 | 87.1 |
| Jeep Wrangler JK/JL | 5x127 | 71.6 |

**Grand Vitara 2005-15 es 5x114.3; el Vitara antiguo es 5x139.7.** El encabezado "VITARA 139 5H" del Excel solo aplica al antiguo y al Jimny. Un aro con CB 106.1 entra en Hilux, pero no en un centro de 108.1 o 110.1.

### 5. Ancho de aro → ancho de llanta

| Aro (pulg.) | Mínimo | Ideal | Máximo |
|---|---|---|---|
| 6 | 165 | 185–205 | 235 |
| 6.5 | 175 | 195–215 | 255 |
| 7 | 185 | 205–225 | 275 |
| 7.5 | 195 | 215–235 | 275 |
| 8 | 205 | 225–245 | 315 |
| 8.25 | 205* | 225–255* | 315* |
| 8.5 | 215 | 235–255 | 315 |
| 9 | 225 | 255–275 | 325 |
| 10 | 255 | 275–295 | 325 |
| 12 | 305 | 325–345 | 345 |

Mínimo y máximo: calculados por mí con el extracto ETRTO 2016 de https://tyrejury.in/guides/rim-width-and-tyre-size. **Ideal**: síntesis mía a partir del aro de medición ETRTO. *8.25 no está en la tabla ETRTO; interpolado entre 8 y 8.5.

**Los extremos dependen del perfil.** Para automatizar, usar la medida completa. Tiregrades da rangos más estrechos en varios anchos (7": 185–255; 8": 215–275): https://tiregrades.com/tire-anatomy/tire-size/min-max-tire-size-for-rim-width/

**Rango de aro por medida común (ETRTO):**

| Llanta | Aro mín–máx | Llanta | Aro mín–máx |
|---|---|---|---|
| 175/70R13 | 4.5–6 | 205/55R16 | 5.5–7.5 |
| 185/60R13 | 5–6.5 | 215/65R16 | 6–7.5 |
| 185/70R13 | 4.5–6 | 235/70R16 | 6–8 |
| 195/60R13 | 5.5–7 | 245/70R16 | 6.5–8 |
| 175/65R14 | 5–6 | 265/70R16 | 7–9 |
| 185/60R14, 185/65R14 | 5–6.5 | 215/60R17 | 6–7.5 |
| 185/70R14 | 4.5–6 | 225/65R17 | 6–8 |
| 195/60R14 | 5.5–7 | 265/65R17 | 7.5–9.5 |
| 185/65R15 | 5–6.5 | 265/70R17 | 7–9 |
| 195/50, 55, 60, 65R15 | 5.5–7 | 225/60R18 | 6–8 |
| 205/65R15 | 5.5–7.5 | 235/60R18 | 6.5–8.5 |
| 235/75R15 | 6–8 | 265/60R18 | 7.5–9.5 |
| 255/70R15 | 6.5–8.5 | 275/55R20 | 7.5–9.5 |

**Llantas de camioneta (BFGoodrich KO2):** 30x9.50R15 6.5–8.5 · 31x10.50R15 7–9 · 33x12.50R15 8.5–11 · 265/75R16 LT 7–8 · 285/70R17 7.5–9 · 33x12.50R20 y 35x12.50R20 8.5–11. https://tiresize.com/tires/BFGoodrich/All-Terrain-TA-KO2.htm

Para el catálogo:
- **15x10 (A15.1511):** 31x10.50 no entra en rango; 33x12.50 sí.
- **20x12 (A20.200):** 33x12.50R20 y 35x12.50R20 KO2 quedan fuera (máx. 11).
- **13x8 y 14x8:** ninguna medida corriente entra; piden llanta especial o "estirada", que no se debe recomendar.

### 6. Precios de referencia

**¿Se venden por juego?** Sí, el cliente compra de a 4. RW publica precio por **unidad** con **mínimo de 4 del mismo modelo**; Disauto publica por juego de 4.

Juego de 4, en dólares:

| Rin | Competimotor (sin servicio) | Mantallanta ×4: mín / mediana | PVP web de RW ×4: mín / mediana |
|---|---|---|---|
| 13 | 180–255 | 316 / 316 | 465 / 478 |
| 14 | 250–295 | 340 / 348 | 514 / 532 |
| 15 | 270–350 | 392 / 404 | 593 / 626 |
| 16 | 250–535 | 340 / 500 | 722 / 836 |
| 17 | 340–495 | 404 / 620 | 821 / 983 |
| 18 | 400–440 | 368 / 612 | 930 / 958 |
| 20 | 480–650 | 788 / 896 | 1.277 / 1.425 |

Mismo código, juego de 4:

| Código | Competimotor | Mantallanta | RW PVP |
|---|---|---|---|
| 803.163924 (17x8) | 340 | 543.60 | 836 |
| 803.163925 (17x8) | 340 | 559.60 | 844 |
| 803.164237 (17x9) | 430 | 631.60 | 988 |
| 803.5331 (14x7) | 250 | 355.60 | 544.60 |
| 803.162919 (13x7) | 250 | 323.60 | 497 |

- Los multiplicados por 4 los calculé yo. Leídos el 22-dic-2026. https://mantallanta.com/collections/aros-rw · https://arosrw.com.ec/ec/store
- Otra referencia: RW 15x8 en Disauto (Quito), $409.69 el juego con IVA. https://disauto.ec/product-category/llantas-y-aros/
- Mantallanta dice que incluye IVA. En RW no lo vi indicado y en Competimotor hay que confirmarlo **[P]**: sin eso la comparación no es exacta.
- Solo comparan la línea RW; no encontré precios publicados de BM.

### 7. Pendiente de preguntar a Competimotor
1. ¿Los precios incluyen IVA?
2. ¿Incluyen tuercas, válvulas, anillos centradores y montaje?
3. ¿Garantía de los BM y de RGW, DX681, 61630?
4. ¿Tarjeta, diferido, envíos y aros en parte de pago?
5. ¿Qué responder sobre los logos de otras marcas?
6. Medidas correctas de 803.163921, A17.529 y A20.178, y color de A16.798.
7. ¿DX681 es para la D-Max 2026? ¿Qué centro tiene?

