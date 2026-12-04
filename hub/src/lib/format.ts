const usd = new Intl.NumberFormat("es-EC", {
  style: "currency",
  currency: "USD",
  minimumFractionDigits: 2,
});

export function money(n: number): string {
  return usd.format(n);
}

/** "$1.2k" para headers de columna. */
export function moneyCompact(n: number): string {
  if (n >= 1000) return `$${(n / 1000).toFixed(1).replace(".", ",")}k`;
  return `$${Math.round(n)}`;
}

const DIAS = ["dom", "lun", "mar", "mié", "jue", "vie", "sáb"];

export function relTime(iso: string, ahora: number = Date.now()): string {
  const t = new Date(iso).getTime();
  const s = Math.max(0, Math.floor((ahora - t) / 1000));
  if (s < 45) return "ahora";
  const m = Math.floor(s / 60);
  if (m < 60) return `hace ${m} min`;
  const h = Math.floor(m / 60);
  if (h < 24) return `hace ${h} h`;
  const d = Math.floor(h / 24);
  if (d === 1) return "ayer";
  if (d < 7) return DIAS[new Date(iso).getDay()];
  return new Date(iso).toLocaleDateString("es-EC", { day: "numeric", month: "short" });
}

const DIAS_LARGOS = ["Domingo", "Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado"];

/**
 * El día en que el cliente dijo que puede pasar, en dos palabras.
 *
 * La tarjeta del kanban lo necesita del mismo tamaño que la medida: "Sábado",
 * "Mañana", "Fin de semana". Cuando hay fecha exacta se usa esa; cuando el
 * cliente solo dijo un tramo ("esta semana", "el finde") se conserva el tramo,
 * porque inventarle un día concreto sería ponerle en la boca algo que no dijo.
 *
 * Devuelve null si no hay nada que mostrar.
 */
export function etiquetaVisita(
  visitDate: string | undefined,
  compromiso: string | undefined,
  ahora: number = Date.now(),
): string | null {
  if (visitDate) {
    const fecha = new Date(visitDate);
    const dias = Math.round(
      (new Date(fecha).setHours(0, 0, 0, 0) - new Date(ahora).setHours(0, 0, 0, 0)) / 86_400_000,
    );
    if (dias === 0) return "Hoy";
    if (dias === 1) return "Mañana";
    if (dias === -1) return "Ayer";
    if (dias < -1) return `${DIAS_LARGOS[fecha.getDay()]} pasado`;
    if (dias < 7) return DIAS_LARGOS[fecha.getDay()];
    return fecha.toLocaleDateString("es-EC", { day: "numeric", month: "short" });
  }
  if (!compromiso) return null;
  const texto = compromiso.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  if (/\b(?:fin de semana|finde)\b/.test(texto)) return "Fin de semana";
  if (/\b(?:proxima semana|la otra semana|la siguiente semana)\b/.test(texto)) return "Próxima semana";
  if (/\b(?:esta semana|en la semana)\b/.test(texto)) return "Esta semana";
  return null;
}

/**
 * La hora como la lee la lista: hoy «14:02», ayer «ayer 14:02», y de ahí para
 * atrás el día o la fecha. Es lo que el asesor necesita para decidir a quién
 * contestar primero sin hacer cuentas.
 */
export function horaLista(iso: string, ahora: number = Date.now()): string {
  const t = new Date(iso);
  const hoy = new Date(ahora);
  const hhmm = t.toLocaleTimeString("es-EC", { hour: "2-digit", minute: "2-digit", hour12: false });
  if (t.toDateString() === hoy.toDateString()) return hhmm;
  const ayer = new Date(ahora - 86_400_000);
  if (t.toDateString() === ayer.toDateString()) return `ayer ${hhmm}`;
  return relTime(iso, ahora);
}

/** Hora en 24 h, igual que en la lista: «14:02», no «02:02 p. m.». */
export function horaCorta(iso: string): string {
  return new Date(iso).toLocaleTimeString("es-EC", { hour: "2-digit", minute: "2-digit", hour12: false });
}

export function fechaLarga(iso: string): string {
  return new Date(iso).toLocaleDateString("es-EC", { day: "numeric", month: "long" });
}

export function iniciales(nombre: string | null, telefono: string): string {
  if (!nombre) return telefono.slice(-2);
  const partes = nombre.trim().split(/\s+/);
  return (partes[0][0] + (partes[1]?.[0] ?? "")).toUpperCase();
}

/** Color de avatar determinístico por teléfono. */
// Se resuelven en CSS: cada tema define su propia gama legible
const AVATAR_COLORS = [
  "var(--av-1)", "var(--av-2)", "var(--av-3)", "var(--av-4)",
  "var(--av-5)", "var(--av-6)", "var(--av-7)",
];
export function avatarColor(telefono: string): string {
  let h = 0;
  for (const c of telefono) h = (h * 31 + c.charCodeAt(0)) % 997;
  return AVATAR_COLORS[h % AVATAR_COLORS.length];
}

/**
 * El rótulo del divisor de día dentro de un chat, como en WhatsApp: «Hoy»,
 * «Ayer», «3 de diciembre» y, de otro año, «3 de diciembre de 2025».
 */
export function diaDelChat(iso: string, ahora: number = Date.now()): string {
  const t = new Date(iso);
  const hoy = new Date(ahora);
  if (t.toDateString() === hoy.toDateString()) return "Hoy";
  if (t.toDateString() === new Date(ahora - 86_400_000).toDateString()) return "Ayer";
  return t.toLocaleDateString("es-EC", t.getFullYear() === hoy.getFullYear()
    ? { day: "numeric", month: "long" }
    : { day: "numeric", month: "long", year: "numeric" });
}

/**
 * El número del cliente como lo escribe y lo busca un asesor en Ecuador.
 *
 * Llega como `wa_id` (`593991234567`). Un celular ecuatoriano sale con el 0 de
 * adelante y en grupos 3-3-4 —`099 123 4567`—, que es como lo dicta el
 * cliente, como lo guarda el asesor en su teléfono y como lo teclea en el
 * buscador de WhatsApp. Un fijo de Ecuador sale `02 234 5678`. Un número de
 * otro país sale completo con su `+` (`+573001234567`): ahí el 0 de adelante
 * no existe y quitar el código de país lo dejaría imposible de marcar.
 * Lo que no es un número (un id de prueba) sale tal cual.
 */
export function telefonoLegible(waId: string): string {
  const crudo = waId.trim();
  const d = crudo.replace(/\D/g, "");
  if (d.length < 7 || d.length < crudo.replace(/[\s+().-]/g, "").length) return crudo;
  if (d.startsWith("593")) {
    const resto = d.slice(3).replace(/^0/, "");
    if (resto.length === 9 && resto.startsWith("9")) return `0${resto.slice(0, 2)} ${resto.slice(2, 5)} ${resto.slice(5)}`;
    if (resto.length === 8) return `0${resto.slice(0, 1)} ${resto.slice(1, 4)} ${resto.slice(4)}`;
  }
  // Ya escrito a la ecuatoriana (sin 593): se agrupa igual.
  if (d.length === 10 && d.startsWith("09")) return `${d.slice(0, 3)} ${d.slice(3, 6)} ${d.slice(6)}`;
  return `+${d}`;
}

/** El número para copiar: lo mismo que se ve, sin espacios. */
export function telefonoParaCopiar(waId: string): string {
  return telefonoLegible(waId).replace(/\s+/g, "");
}

/**
 * Las cifras de una búsqueda, si lo escrito es un número de teléfono (con o
 * sin espacios, guiones, paréntesis o `+`). null si tiene letras o menos de
 * tres cifras: entonces se busca como texto.
 */
export function cifrasDeBusqueda(consulta: string): string | null {
  const t = consulta.trim();
  if (!/^[\d\s+().-]+$/.test(t)) return null;
  const d = t.replace(/\D/g, "");
  return d.length >= 3 ? d : null;
}

/**
 * ¿Este `wa_id` es el que se buscó? Acepta el número como lo escribe un
 * asesor: `099 123 4567`, `0991234567`, `991234567`, `593991234567`,
 * `+593 99 123 4567`, o un pedazo de cualquiera de esas.
 */
export function coincideTelefono(waId: string, consulta: string): boolean {
  const q = cifrasDeBusqueda(consulta);
  if (!q) return false;
  const d = waId.replace(/\D/g, "");
  if (!d) return false;
  const local = d.startsWith("593") ? `0${d.slice(3).replace(/^0/, "")}` : d;
  // «0991…» contra «593991…»: sin el 0 de adelante también tiene que encontrarlo.
  const sinCero = q.replace(/^0+/, "");
  return d.includes(q) || local.includes(q) || (sinCero.length >= 3 && d.includes(sinCero));
}

/**
 * «Nombre · número» en texto plano, para donde no cabe un componente (avisos,
 * notificaciones). Sin nombre, solo el número; nunca el número dos veces.
 */
export function clienteConTelefono(nombre: string | null | undefined, telefono: string | null | undefined): string {
  const n = nombre?.trim() || null;
  const tel = telefono ? telefonoLegible(telefono) : null;
  if (!n) return tel ?? "";
  if (!tel) return n;
  // El «nombre» era el número (los avisos mandan el teléfono cuando no hay nombre).
  if (mismoNumero(n, telefono!)) return tel;
  return `${n} · ${tel}`;
}

/** ¿El «nombre» es en realidad el mismo número? (algunos chats lo guardan así). */
export function mismoNumero(nombre: string, telefono: string): boolean {
  const dn = nombre.replace(/\D/g, "");
  if (dn.length < 7 || /[^\d\s+().-]/.test(nombre.trim())) return false;
  const dt = telefono.replace(/\D/g, "");
  return dt.endsWith(dn.replace(/^0+/, "")) || dn.endsWith(dt.slice(-9));
}
