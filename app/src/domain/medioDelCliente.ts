/**
 * LO QUE MANDÓ EL CLIENTE (FOTO, DOCUMENTO, AUDIO, ARCHIVO) ES UN HECHO, NO UNA
 * PALABRA SUYA (Sprint 3, auditoría 9-dic-2026, familia «Foto del cliente mal
 * entendida»).
 *
 * Una foto, un documento o un audio entran al pipeline como texto: `index.ts`
 * los guarda como «[El cliente mandó una foto. Se lee: …]» para que el agente,
 * el agrupador y los extractores de medida los lean igual que un mensaje
 * escrito. Pero ese texto lo escribe EL SISTEMA, no el cliente: «foto»,
 * «costado», «medida» y lo que la visión leyó del costado no son palabras que
 * él haya dicho. `pideFotos` encontraba «foto» en el marcador y el bot le
 * contestaba «La imagen que le mandé arriba es la foto de las llantas» a quien
 * acababa de MANDAR la foto de la suya (Competimotor 3625, tres fotos seguidas;
 * 24 veces en la ventana del 28-nov al 9-dic).
 *
 * Por eso los marcadores se arman acá, en un solo lugar, y quien necesite lo
 * que el cliente ESCRIBIÓ o DIJO (no lo que se leyó de su foto) lo pide a
 * `loQueEscribioElCliente`: la forma y su lectura viven juntas y no se
 * desincronizan. Lo dicho en un audio sí es del cliente y se conserva; el
 * caption de la foto va en su propia línea, fuera del corchete, y también.
 */

/** «[El cliente mandó una foto. Se lee: …]» (o la forma de la foto que no se pudo leer). */
export function marcadorDeFoto(leido: string | null | undefined, opciones: { comoDocumento?: boolean } = {}): string {
  if (opciones.comoDocumento) {
    return leido
      ? `[El cliente mandó una foto (como documento). Se lee: ${leido}]`
      : "[El cliente mandó una foto como documento y no se pudo leer. Pídele con amabilidad que escriba lo que dice el costado de la llanta.]";
  }
  return leido
    ? `[El cliente mandó una foto. Se lee: ${leido}]`
    : "[El cliente mandó una foto que no se pudo leer. Pídele con amabilidad que escriba lo que dice el costado de la llanta.]";
}

/** «[El cliente mandó un audio. Dice: …]» (o la forma del audio que no se pudo escuchar). */
export function marcadorDeAudio(dicho: string | null | undefined): string {
  return dicho
    ? `[El cliente mandó un audio. Dice: ${dicho}]`
    : "[El cliente mandó un audio que no se pudo escuchar. Pídele con amabilidad que escriba su consulta o mande la medida escrita.]";
}

/** El documento que no es una imagen: el bot no lo lee, el asesor sí lo abre en el panel. */
export const MARCADOR_DE_ARCHIVO =
  "[El cliente mandó un archivo que el bot no puede abrir. Pídele con amabilidad la medida escrita o una foto del costado de la llanta.]";

/**
 * Todo marcador del sistema empieza así (foto, documento, audio, archivo, link,
 * ubicación, sticker, catálogo de WhatsApp). Ninguno lleva «]» adentro salvo el
 * de cierre: la visión y la transcripción devuelven texto plano.
 */
const MARCADOR = /\[El cliente (?:mandó|compartió|reaccionó)\s[^\]]*\]/g;
const DICHO_EN_AUDIO = /^\[El cliente mandó un audio\. Dice: ([^\]]*)\]$/;

/**
 * Lo que el cliente ESCRIBIÓ o DIJO, sin los marcadores del sistema. Lo dicho en
 * un audio se conserva (es suyo); lo leído de una foto, la instrucción al
 * agente y los demás avisos se quitan. Un caption escrito junto a la foto queda,
 * porque va fuera del corchete.
 */
export function loQueEscribioElCliente(texto: string | null | undefined): string {
  return (texto ?? "")
    .replace(MARCADOR, (marcador) => {
      const dicho = marcador.match(DICHO_EN_AUDIO);
      return dicho ? ` ${dicho[1]} ` : " ";
    })
    .replace(/[ \t]+/g, " ")
    .trim();
}

/** ¿El mensaje trae una foto del cliente (de cualquier forma)? Hecho del marcador, no del contenido. */
export function mandoUnaFoto(texto: string | null | undefined): boolean {
  return /\[El cliente mandó una foto\b/.test(texto ?? "");
}
