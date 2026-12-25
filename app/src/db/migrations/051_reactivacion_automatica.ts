import type { Sql } from "../client.js";

export const REACTIVACION_AUTOMATICA_MIGRATION_ID = "051_reactivacion_automatica";

/**
 * REACTIVACIÓN AUTOMÁTICA (checklist v3, R-27, 24-dic-2026): el bot le manda
 * solo UNA plantilla a quien cotizó y no compró. Ver
 * `services/reactivacionAutomatica.ts`.
 *
 * - `reactivaciones_automaticas`: una fila por cliente, para siempre. Se
 *   inserta ANTES de mandar y la clave única es el candado: ni un reinicio ni
 *   dos procesos mandan dos veces, y nadie recibe una segunda reactivación.
 *   Guarda el `grupo` (por el último dígito del teléfono) para medir después
 *   qué espera funcionó mejor.
 * - La plantilla `reactivacion_cliente_v1` queda sembrada «sin configurar»: no
 *   existe en Meta hasta que alguien la cree (docs/PLANTILLAS_META.md).
 * - El ajuste `reactivacion_automatica` nace APAGADO, con tope de 10 al día.
 */
export async function runReactivacionAutomaticaMigration(sql: Sql): Promise<void> {
  await sql.begin(async (tx) => {
    await tx.unsafe(/* sql */ `
      create table if not exists reactivaciones_automaticas (
        id bigserial primary key,
        conversation_id bigint not null references conversations(id) on delete cascade,
        cycle integer not null,
        grupo text not null,
        dias_de_espera integer not null,
        dias_desde_cotizacion integer not null,
        total_cotizado numeric(10,2),
        plantilla text not null,
        estado text not null default 'enviando' check (estado in ('enviando', 'enviado', 'fallo')),
        provider_message_id text,
        error text,
        created_at timestamptz not null default now(),
        unique (conversation_id)
      );
      create index if not exists reactivaciones_automaticas_dia_idx on reactivaciones_automaticas (created_at);

      insert into follow_up_templates (
        template_key, template_name, language, expected_category, variables, buttons, preview
      ) values (
        'reactivacion_cliente_v1', 'reactivacion_cliente_v1', 'es', 'MARKETING',
        '["customer_name","tire_size"]'::jsonb,
        '["Sí, me interesa","Ya no las necesito"]'::jsonb,
        'Hola {{1}}, hace un tiempo le cotizamos llantas {{2}} y queríamos saber si todavía las necesita. Si le interesa, le actualizamos el precio y la disponibilidad por aquí mismo.'
      ) on conflict (template_key) do nothing;

      insert into settings (key, value)
      values ('reactivacion_automatica', '{"activo": false, "topeDiario": 10}'::jsonb)
      on conflict (key) do nothing;

      insert into schema_migrations (id)
      values ('051_reactivacion_automatica')
      on conflict (id) do nothing;
    `);
  });
}
