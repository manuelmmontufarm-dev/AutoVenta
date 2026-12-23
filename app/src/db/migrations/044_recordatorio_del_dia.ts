import type { Sql } from "../client.js";

export const RECORDATORIO_DEL_DIA_MIGRATION_ID = "044_recordatorio_del_dia";

/**
 * EL RECORDATORIO DE LA MAÑANA DE LA VISITA (Manuel, 22-dic-2026).
 *
 * Tipo nuevo `hoy` y su plantilla. Nace apagada en todos los clientes: sale
 * recién cuando Meta la aprueba y alguien prende «Envío automático».
 */
export async function runRecordatorioDelDiaMigration(sql: Sql): Promise<void> {
  await sql.begin(async (tx) => {
    await tx.unsafe(/* sql */ `
      alter table recordatorios_visita drop constraint if exists recordatorios_visita_tipo_check;
      alter table recordatorios_visita add constraint recordatorios_visita_tipo_check
        check (tipo in ('recordatorio', 'hoy', 'no_llego'));

      insert into follow_up_templates (
        template_key, template_name, language, expected_category, variables, buttons, preview
      ) values (
        'recordatorio_visita_hoy_v1', 'recordatorio_visita_hoy_v1', 'es', 'UTILITY',
        '["customer_name","store","tire_size"]'::jsonb,
        '["Sí voy","Cambiar día"]'::jsonb,
        'Hola {{1}}, le recordamos que hoy tiene su visita en {{2}} por sus llantas {{3}}. Si no puede venir, avísenos por aquí y le cambiamos el día.'
      ) on conflict (template_key) do nothing;

      insert into schema_migrations (id)
      values ('044_recordatorio_del_dia')
      on conflict (id) do nothing;
    `);
  });
}
