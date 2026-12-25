import type { Sql } from "../client.js";

export const AVISO_ATENDIDO_MIGRATION_ID = "049_aviso_atendido";

/**
 * QUIÉN ENTRÓ AL CHAT DE UN «NECESITA ASESOR» (checklist v3, R-15, 24-dic-2026).
 *
 * El aviso sale a todos los asesores de la sucursal; cuando uno entra al chat
 * hay que retirarlo del resto y no volver a sonar a los 10 minutos. Eso se
 * anota en el propio aviso: quién entró y cuándo.
 *
 * El plan reservaba la 049 para `advisors.sucursal`; no hizo falta: la sucursal
 * de cada asesor ya vive en `settings.asesores_por_local` (R-34) y se edita en
 * Ajustes → Avisos. Una segunda fuente para lo mismo se habría desfasado.
 */
export async function runAvisoAtendidoMigration(sql: Sql): Promise<void> {
  await sql.begin(async (tx) => {
    await tx.unsafe(/* sql */ `
      alter table advisor_notifications
        add column if not exists atendido_por text,
        add column if not exists atendido_at timestamptz;

      insert into schema_migrations (id)
      values ('049_aviso_atendido')
      on conflict (id) do nothing;
    `);
  });
}
