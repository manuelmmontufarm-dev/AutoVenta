import type { Sql } from "../client.js";

export const CASOS_SIN_ASESOR_MIGRATION_ID = "045_casos_sin_asesor";

/**
 * CASOS QUE NINGÚN ASESOR CONTESTÓ (22-dic-2026): de cuáles ya se le avisó a
 * soporte por la app. Una fila por conversación y ciclo; es el candado contra
 * el aviso repetido. Ver `services/casosSinAsesor.ts`.
 */
export async function runCasosSinAsesorMigration(sql: Sql): Promise<void> {
  await sql.begin(async (tx) => {
    await tx.unsafe(/* sql */ `
      create table if not exists casos_sin_asesor (
        conversation_id bigint not null references conversations(id) on delete cascade,
        cycle integer not null,
        espera_desde timestamptz not null,
        avisado_at timestamptz not null,
        primary key (conversation_id, cycle)
      );

      insert into schema_migrations (id)
      values ('045_casos_sin_asesor')
      on conflict (id) do nothing;
    `);
  });
}
