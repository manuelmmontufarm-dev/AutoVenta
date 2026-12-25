import type { Sql } from "../client.js";

export const NEUMO_MIGRATION_ID = "053_neumo";

/**
 * LA MEMORIA DE NEUMO (25-dic-2026), el organismo que revisa los chats y mejora
 * el bot solo. Guía: docs/neumo/README.md.
 *
 * - `neumo_pruebas`: cada prueba, con lo que cambia, el tamaño planeado ANTES de
 *   empezar y cómo terminó. Define qué dice el bot, así que el simulador la copia.
 * - `neumo_exposiciones`: qué chat pasó por el punto que se está probando y en
 *   qué grupo cayó. Una fila por chat y prueba: solo cuentan los que llegaron ahí.
 * - `neumo_revisiones`: la lectura de cada chat terminado.
 * - `neumo_hallazgos`: los errores que se repiten, ya confirmados.
 * - `neumo_diario`: lo que hizo y por qué, en primera persona.
 * - `neumo_gasto`: su consumo de IA, aparte de `ai_runs` (que se le cobra al cliente).
 */
export async function runNeumoMigration(sql: Sql): Promise<void> {
  await sql.begin(async (tx) => {
    await tx.unsafe(/* sql */ `
      create table if not exists neumo_pruebas (
        id text primary key,
        palanca text not null,
        valor_nuevo jsonb not null,
        valor_control jsonb,
        mide text not null check (mide in ('cotiza', 'visita', 'sin_error')),
        hipotesis text not null,
        porque text not null,
        autor text not null,
        base numeric not null,
        efecto numeric not null,
        por_brazo integer not null,
        desde timestamptz not null default now(),
        hasta timestamptz not null,
        miro_la_mitad boolean not null default false,
        estado text not null default 'corriendo' check (estado in ('corriendo', 'cerrada')),
        desenlace text check (desenlace in ('gana_nuevo', 'gana_control', 'sin_diferencia', 'frenada', 'cancelada')),
        resultado jsonb,
        aprendizaje text,
        cerrada_at timestamptz
      );
      -- Una sola prueba a la vez en cada punto del chat.
      create unique index if not exists neumo_una_prueba_por_palanca on neumo_pruebas (palanca) where estado = 'corriendo';

      create table if not exists neumo_exposiciones (
        prueba_id text not null references neumo_pruebas(id) on delete cascade,
        conversation_id bigint not null references conversations(id) on delete cascade,
        brazo text not null check (brazo in ('nuevo', 'control')),
        -- Si el cliente escribe entre \`desde\` y \`created_at\`, no llegó al punto de la prueba y no cuenta.
        desde timestamptz not null default now(),
        created_at timestamptz not null default now(),
        primary key (prueba_id, conversation_id)
      );

      create table if not exists neumo_revisiones (
        id bigserial primary key,
        conversation_id bigint not null references conversations(id) on delete cascade,
        hasta_mensaje bigint not null,
        nota smallint not null check (nota between 1 and 5),
        resumen text not null,
        grave boolean not null default false,
        tipo_error text,
        que_paso text,
        cita text,
        oportunidad text,
        created_at timestamptz not null default now(),
        unique (conversation_id, hasta_mensaje)
      );
      create index if not exists neumo_revisiones_fecha on neumo_revisiones (created_at);

      create table if not exists neumo_hallazgos (
        clave text primary key,
        titulo text not null,
        explicacion text not null,
        causa text not null,
        arreglo text not null check (arreglo in ('indicacion', 'codigo', 'negocio')),
        gravedad smallint not null,
        chats jsonb not null default '[]'::jsonb,
        estado text not null default 'abierto' check (estado in ('abierto', 'resuelto', 'descartado')),
        visto_primero timestamptz not null default now(),
        visto_ultimo timestamptz not null default now()
      );

      create table if not exists neumo_diario (
        id bigserial primary key,
        tipo text not null,
        texto text not null,
        datos jsonb,
        created_at timestamptz not null default now()
      );

      create table if not exists neumo_gasto (
        dia date not null,
        bolsa text not null check (bolsa in ('trabajo', 'charla')),
        llamadas integer not null default 0,
        usd numeric not null default 0,
        primary key (dia, bolsa)
      );

      insert into schema_migrations (id) values ('053_neumo') on conflict (id) do nothing;
    `);
  });
}
