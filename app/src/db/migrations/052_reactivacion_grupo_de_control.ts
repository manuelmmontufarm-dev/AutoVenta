import type { Sql } from "../client.js";

export const REACTIVACION_GRUPO_DE_CONTROL_MIGRATION_ID = "052_reactivacion_grupo_de_control";

/**
 * GRUPO DE CONTROL DE LA REACTIVACIÓN (24-dic-2026). Para saber si escribirle
 * a un cliente lo trae de vuelta hay que compararlo con clientes iguales a los
 * que NO se les escribió. Esos quedan en `reactivaciones_automaticas` con
 * estado `control`: misma fila, mismo candado (nunca reciben el mensaje), y la
 * medición los cuenta aparte. Ver `services/reactivacionAutomatica.ts`.
 */
export async function runReactivacionGrupoDeControlMigration(sql: Sql): Promise<void> {
  await sql.begin(async (tx) => {
    await tx.unsafe(/* sql */ `
      alter table reactivaciones_automaticas drop constraint if exists reactivaciones_automaticas_estado_check;
      alter table reactivaciones_automaticas add constraint reactivaciones_automaticas_estado_check
        check (estado in ('enviando', 'enviado', 'fallo', 'control'));

      insert into schema_migrations (id)
      values ('052_reactivacion_grupo_de_control')
      on conflict (id) do nothing;
    `);
  });
}
