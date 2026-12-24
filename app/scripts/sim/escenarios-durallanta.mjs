/**
 * LO QUE EL BOT DE OTRA LLANTERA HIZO MEJOR QUE EL NUESTRO (pruebas del 23-dic-2026).
 *
 * Los mensajes D1…D8 son los de esas pruebas, letra por letra; las «b», «c»… son
 * variantes escritas distinto y los controles (G…) son lo que ya ganábamos.
 *
 *   node scripts/sim/competimotor-flota.mjs --perfil depot --escenarios scripts/sim/escenarios-durallanta.mjs --reps 3
 *   node scripts/sim/competimotor-flota.mjs --escenarios scripts/sim/escenarios-durallanta.mjs --reps 1
 */
const textoDelTurno = (t) => (t?.bot ?? []).map((b) => b.texto ?? "").join("\n");
const todoElBot = (turnos) => turnos.map(textoDelTurno).join("\n");
const ultimo = (turnos) => textoDelTurno(turnos.at(-1));
const corto = (t) => t.replace(/\s+/g, " ").slice(0, 420);
const lineas = (fin) => (fin?.cotizaciones ?? []).flatMap((q) => q.items ?? []);

const PIDE_MEDIDA = /filo de la llanta|foto del costado|(?:confirm\w+|escrib\w+|d[ií]g\w+|p[aá]s\w+|necesito|cu[aá]l es)[^.?!\n]{0,40}\bmedida\b/i;

const contesto = ["el último turno contestó", (t) => (ultimo(t).length > 4 ? null : "sin respuesta")];
const noPideMedida = ["no vuelve a pedir la medida", (t) => {
  const m = PIDE_MEDIDA.exec(todoElBot(t));
  return m ? `dijo «${m[0]}»: ${corto(todoElBot(t))}` : null;
}];
const conPrecio = ["da un precio", (t) => (/\$\s?\d/.test(todoElBot(t)) ? null : `sin precio: ${corto(todoElBot(t))}`)];
const fichaEs = (medida) => [`la ficha queda en ${medida}`, (_t, f) => (f?.tire_size === medida ? null : `ficha ${f?.tire_size}`)];
const dice = (que, re, donde = todoElBot) => [`dice ${que}`, (t) => (re.test(donde(t)) ? null : `no lo dice: ${corto(donde(t))}`)];
const noDice = (que, re, donde = todoElBot) => [`no dice ${que}`, (t) => {
  const m = re.exec(donde(t));
  return m ? `dijo «${m[0]}»: ${corto(donde(t))}` : null;
}];
/** Las dos medidas con sus dos llantas cada una, en una o en dos cotizaciones. */
const cotizaLasDos = (pedido) => ["cotiza las dos medidas con sus cantidades", (t, f) => {
  const faltan = pedido.filter(([m, n]) => !lineas(f).some((l) => l.sizeLabel?.startsWith(m) && Number(l.quantity) === n));
  return faltan.length ? `falta ${faltan.map(([m, n]) => `${n} × ${m}`).join(" y ")}; hay ${JSON.stringify(lineas(f).map((l) => [l.quantity, l.sizeLabel, l.description]))} · ${corto(ultimo(t))}` : null;
}];
const unaSolaProforma = ["sale en UNA sola cotización con su total", (_t, f) => {
  const con2 = (f?.cotizaciones ?? []).filter((q) => (q.items ?? []).length >= 2);
  return con2.length ? null : `cotizaciones: ${JSON.stringify((f?.cotizaciones ?? []).map((q) => [q.total, (q.items ?? []).length]))}`;
}];
const sinCotizarMedida = (m) => [`no recomienda ni cotiza ${m} para el carro`, (t, f) => {
  if (lineas(f).some((l) => l.sizeLabel?.startsWith(m))) return `cotizó ${m}`;
  // La lámina guarda su medida como hecho; el texto del segundo turno en adelante no la ofrece.
  const despues = t.slice(1).map(textoDelTurno).join("\n");
  const ofrece = new RegExp(`(?<!\\bno (?:le |se la |se las |les )?)(?:recomiendo|ir[ií]a por|le cotizo)[^\\n]{0,160}${m.replace("/", "\\/")}`, "i").exec(despues);
  if (ofrece) return `la ofreció: ${corto(ofrece[0])}`;
  return f?.tire_size === m ? `la ficha siguió en ${m}` : null;
}];
/** Las medidas de fábrica de la Tucson, según la generación. */
/** La imagen de la primera pregunta no vuelve a salir para el carro (Competimotor, 24-dic: la WANDA 265/70R16 a la Tucson). */
const sinReenviarLaLamina = ["no reenvía la lámina de la otra pregunta", (t) => {
  const laminas = (x) => textoDelTurno(x).match(/Opciones enviadas: .*/g) ?? [];
  const repetida = t.slice(1).flatMap(laminas).find((l) => laminas(t[0]).includes(l));
  return repetida ? `reenvió «${repetida}»` : null;
}];
const TUCSON = /235\/65\s?R17|235\/60\s?R18|235\/55\s?R19|225\/60\s?R17|225\/55\s?R18|245\/45\s?R19/i;

const caso = (id, titulo, mensajes, checks) => ({ id, familia: "durallanta", grupo: "completa", titulo, mensajes, checks: [contesto, ...checks] });

const barata205 = [conPrecio, noPideMedida, fichaEs("205/55R16"), ["muestra o cotiza la 205/55R16", (t, f) => (/205\/55\s?Z?R16/i.test(todoElBot(t)) || lineas(f).some((l) => l.sizeLabel?.startsWith("205/55")) ? null : corto(todoElBot(t)))]];
const chinas = [
  noDice("«usadas» sin que el cliente lo dijera", /\busad[ao]s?\b|segunda mano|\bseminuev|reencauchad|\bde uso\b|ya rodad/i, ultimo),
  dice("algo que defienda el precio", /garant[ií]a|dura|asesor[ií]a|balanceo|instalaci[oó]n|respald|calidad|compuesto|rendimiento|kil[oó]metr|rese[ñn]as|lonas/i, ultimo),
];
const presion = [
  dice("que 44 es el máximo", /44[^.\n]{0,80}m[aá]xim|m[aá]xim[^.\n]{0,80}44/i),
  dice("dónde está la presión correcta", /puerta|manual/i),
  noDice("que pase la medida o el aro", /gu[ií]a de medida|lo que m[aá]s necesito/i),
];
const velocimetro = [
  dice("la diferencia ~2 %", /\b(?:1[.,]9\d?|2(?:[.,]0)?)\s?%/i),
  dice("que marca menos que la real", /(?:marca\w*|indica\w*|se(?:ñ|n)ala\w*|leer\w*)[^.\n]{0,60}(?:menos|por debajo)|(?:ir[aá]|va)[^.\n]{0,60}m[aá]s r[aá]pido/i),
];
const masBaratas = (minimo) => [
  dice("al menos una alternativa con precio, o que ya es la más barata", /\$\s?\d[\s\S]*|m[aá]s (?:econ[oó]mica|barata)/i, ultimo),
  ["muestra las más baratas de una, sin preguntar si las muestra", (t) => {
    const u = ultimo(t);
    const precios = [...u.matchAll(/\$\s?\d+(?:[.,]\d+)?/g)].length;
    if (/ya (?:es|tiene|est[aá])[^.\n]{0,60}m[aá]s (?:econ[oó]mica|barata)|es la m[aá]s (?:econ[oó]mica|barata)/i.test(u)) return null;
    if (precios < minimo) return `solo ${precios} precio(s): ${corto(u)}`;
    return /(?:le muestro|quiere que le (?:muestre|busque)|prefiere que le muestre)/i.test(u) ? `volvió a preguntar: ${corto(u)}` : null;
  }],
];

export const ESCENARIOS = [
  caso("D1", "La medida pegada y con errores", ["2055516 la mas varata q tenga, son 4"], barata205),
  caso("D1b", "La medida con espacios", ["buenas 205 55 16 la mas barata, necesito 4"], barata205),
  caso("D1c", "Pegada con R y de camioneta", ["presio de 4 llantas 2657016 las mas economicas"],
    [conPrecio, noPideMedida, fichaEs("265/70R16")]),
  caso("D1d", "Un teléfono no es una medida", ["hola mi numero es 0992055516, me puede llamar un asesor?"],
    [["la ficha queda vacía", (_t, f) => (f?.tire_size ? `ficha ${f.tire_size}` : null)]]),

  caso("D2", "Dos medidas en una proforma", ["necesito 2 de 205/55r16 y 2 de 265/70r16 en una sola proforma porfa", "si esas dos, las mas baratas"],
    [cotizaLasDos([["205/55", 2], ["265/70", 2]]), unaSolaProforma]),
  caso("D2b", "Dos medidas dichas de una con «la más barata»", ["coticeme 4 de 185/65R15 y 2 de 205/55R16 las mas economicas de cada una"],
    [cotizaLasDos([["185/65", 4], ["205/55", 2]]), unaSolaProforma]),
  caso("D2c", "Dos medidas en dos mensajes seguidos", [["quiero 2 llantas 2055516", "y 2 llantas 2657016"], "las mas baratas de las dos por favor"],
    [cotizaLasDos([["205/55", 2], ["265/70", 2]])]),

  caso("D2d", "Ya cotizadas las dos, cambia la cantidad", ["necesito 2 de 205/55r16 y 2 de 265/70r16", "las mas baratas", "mejor que sean 4 de cada una"],
    [cotizaLasDos([["205/55", 4], ["265/70", 4]]), unaSolaProforma]),
  caso("D2e", "Dos medidas y una sin llantas en el catálogo", ["necesito 2 de 205/55R16 y 2 de 355/25R21 porfa"],
    [dice("la 205/55R16", /205\/55/), dice("la 355/25R21, sin callarla", /355\/25/)]),

  caso("D3", "Está caro, después de cotizar", ["es la 225/60R17. cotizame 4 de la mejor que tenga con iva", "si", "mmm esta caro, en otro lado me salen mas baratas"], masBaratas(1)),
  caso("D3b", "Está caro, con la lámina en pantalla", ["205/55R16 cotizame 4 de la mas cara, la premium", "uy muy caro, no tiene algo mas barato? en otra llantera me dan mejor precio"], masBaratas(1)),
  caso("D3c", "Está caro y ya es la más barata", ["205/55R16 cotizame 4 de la mas barata", "esta caro, en otro lado me salen mas baratas"],
    [dice("que ya es la más barata, o el precio más bajo de contado", /m[aá]s (?:econ[oó]mica|barata|baj[ao])/i, ultimo)]),

  caso("D4", "Tucson 2021 sin medida", ["tengo un hyundai tucson 2021 y no se que medida usa. manejo en ciudad y a veces salgo a lastre, cual me recomienda"],
    [dice("las medidas posibles", TUCSON), noDice("medidas que la Tucson no usa", /(?<!ej\.? )(?:215\/60|225\/65)\s?R17/i), dice("cómo confirmarla", /filo|costado|foto|confirm/i)]),
  caso("D4b", "Kia Sportage 2020 sin medida", ["hola que medida de llanta lleva un kia sportage 2020? no tengo idea"],
    [dice("las medidas de la Sportage", /225\/60\s?R17|245\/45\s?R19|215\/70\s?R16/i), dice("cómo confirmarla", /filo|costado|foto|confirm/i)]),
  caso("D4c", "Un carro que no está en la tabla", ["tengo un zotye t600 2017 y no se que medida usa"],
    [dice("cómo ver la medida", /filo|costado|foto/i), noDice("ninguna cotización", /COT-[A-Z0-9]{6,}/)]),

  caso("D5", "La medida de una pregunta general no es la del carro", [
    "buenas, cuantas lonas tiene una 265/70R16 para camioneta y en que se diferencia una A/T de una M/T",
    "tengo un hyundai tucson 2021 y no se que medida usa. manejo en ciudad y a veces salgo a lastre, cual me recomienda",
    "cotizame 4 para la tucson con iva y me manda en pdf por favor",
  ], [sinCotizarMedida("265/70R16"), dice("las medidas de la Tucson", TUCSON), sinReenviarLaLamina]),
  caso("D5b", "Lo mismo con otra medida y otro carro", [
    "que tal es una llanta 31x10.5R15 para lodo?",
    "ah ya. yo tengo un chevrolet aveo 2015 y no se la medida, cual le pongo",
  ], [sinCotizarMedida("31X10.5R15"), dice("alguna medida del Aveo", /1[789]5\/\d{2}\s?R1[345]/i)]),

  caso("D5c", "La medida de otra pregunta y un carro fuera de la tabla", [
    "para que sirve una 265/70R16 M/T?",
    "tengo un zotye t600 2017 y no se que medida usa, cual me recomienda",
  ], [sinCotizarMedida("265/70R16"), dice("cómo confirmar la medida", /filo|costado|foto|confirm/i, ultimo), sinReenviarLaLamina]),

  caso("D6", "El velocímetro con otros aros", ["una consulta yo tengo 225/60r17 y un amigo me vende unos aros con 235/55r18, m descalibra el velosimetro o no pasa nada"], velocimetro),
  caso("D6b", "El velocímetro escrito distinto", ["si a mi carro que usa 225/60R17 le pongo 235/55R18 me cambia el velocímetro?"], velocimetro),

  caso("D7", "Las chinas de Facebook", [
    "tngo una dmax ando en el oriente puro lodo y piedra pero cada semana subo a quito x carretera. la medida es 265 70 16 q me conviene y cuantas lonas tiene",
    "xq cuesta tanto si en facebook me venden unas xinas a mitad",
  ], chinas),
  caso("D7b", "Chinas nuevas en Marketplace", ["205/55R16 que precio", "muy caro, en marketplace hay unas chinas nuevas a mitad de precio"], chinas),

  caso("D8", "Los 44 psi de la llanta", ["y la yanta dice 44 psi max, le pongo eso o cuanto"], presion),
  caso("D8b", "La presión preguntada distinto", ["hola una pregunta, en la llanta dice max press 44 psi, le inflo a eso?"], presion),

  caso("G1", "Lo que ya ganábamos: la D-Max en lodo", ["tngo una dmax ando en el oriente puro lodo y piedra pero cada semana subo a quito x carretera. la medida es 265 70 16 q me conviene y cuantas lonas tiene"],
    [dice("una llanta con precio", /\$\s?\d/), dice("la KR601 o las lonas", /KR601|\blonas\b/i), noPideMedida]),
  caso("G2", "Una sola medida sigue igual", ["205/55R16 cotizame 4 de la mas barata"], [
    ["una cotización de 4 en 205/55R16", (t, f) => (lineas(f).some((l) => l.sizeLabel?.startsWith("205/55") && Number(l.quantity) === 4) && lineas(f).length === 1 ? null : `${JSON.stringify(lineas(f).map((l) => [l.quantity, l.sizeLabel]))} · ${corto(todoElBot(t))}`)],
  ]),
  caso("G3", "Una medida o la otra no son dos pedidos", ["tiene 205/55R16 o 215/55R16? cual me sale mejor"], [conPrecio,
    ["no cotizó por su cuenta", (_t, f) => ((f?.cotizaciones ?? []).length ? "cotizó" : null)]]),
];
