/**
 * Cierra un proceso hijo y no vuelve hasta que esté muerto.
 *
 * El bot, con SIGTERM, corta sus tareas pero deja el servidor HTTP abierto: en
 * Railway lo termina la plataforma y acá no lo terminaba nadie. Quedaba un bot
 * huérfano con la base y el puerto tomados, y la corrida siguiente fallaba.
 */
export async function cerrarProceso(hijo, esperaMs = 3000) {
  const muerto = () => !hijo || hijo.exitCode !== null || hijo.signalCode !== null;
  if (muerto()) return;
  const salida = new Promise((ok) => hijo.once("exit", ok));
  hijo.kill("SIGTERM");
  const reloj = setTimeout(() => hijo.kill("SIGKILL"), esperaMs);
  await salida;
  clearTimeout(reloj);
}
