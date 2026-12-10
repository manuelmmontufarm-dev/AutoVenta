begin read only;
with nuevas as (
  select c.*, (select min(created_at) from messages m where m.conversation_id=c.id and m.direction='inbound') prim
  from conversations c
  where right(c.phone,9) not in (select right(regexp_replace(coalesce(a.telefono,''),'\D','','g'),9) from advisors a where a.telefono is not null)
    and right(c.phone,9) <> '993728763'
), n as (select * from nuevas where prim >= :'ini' and prim < :'fin'),
f as (
  select n.id,
    exists(select 1 from messages m where m.conversation_id=n.id and m.metadata ? 'anuncio' and m.metadata->>'anuncio' is not null and m.metadata->'anuncio' <> 'null'::jsonb) anuncio,
    (n.tire_size is not null or exists(select 1 from messages m where m.conversation_id=n.id and m.metadata->>'piece'='options')
       or exists(select 1 from messages m where m.conversation_id=n.id and jsonb_array_length(coalesce(m.metadata->'medida_escrita','[]'::jsonb))>0)) medida,
    exists(select 1 from messages m where m.conversation_id=n.id and m.metadata->>'piece'='options') opciones,
    exists(select 1 from quotes q where q.conversation_id=n.id) cotiz,
    (n.visit_date is not null or exists(select 1 from bot_alerts a where a.conversation_id=n.id and a.type in ('visita_comprometida','visita_hoy','visita_manana'))) dia,
    (n.stage='ganado' or exists(select 1 from ventas_registradas v where v.conversation_id=n.id and v.anulada_at is null)) gano,
    (select count(*) from messages m where m.conversation_id=n.id and m.direction='inbound') n_in,
    (select count(*) from messages m where m.conversation_id=n.id and m.direction='outbound' and m.author_kind='bot') n_bot,
    -- contestó después de la primera lámina de opciones
    exists(select 1 from messages m where m.conversation_id=n.id and m.direction='inbound' and m.created_at >
        (select min(created_at) from messages o where o.conversation_id=n.id and o.metadata->>'piece'='options')) resp_tras_opc,
    exists(select 1 from messages m where m.conversation_id=n.id and m.direction='inbound' and m.created_at >
        (select min(created_at) from quotes q where q.conversation_id=n.id)) resp_tras_cot,
    exists(select 1 from messages m where m.conversation_id=n.id and m.direction='outbound' and m.author_kind<>'bot') humano
  from n)
select count(*) nuevas, count(*) filter (where anuncio) de_anuncio,
  count(*) filter (where n_in=1) solo_1_msj,
  count(*) filter (where medida) medida, count(*) filter (where opciones) opciones,
  count(*) filter (where resp_tras_opc) resp_tras_opc,
  count(*) filter (where cotiz) cotiz, count(*) filter (where resp_tras_cot) resp_tras_cot,
  count(*) filter (where dia) dia, count(*) filter (where gano) gano,
  count(*) filter (where humano) con_humano_registrado,
  round(avg(n_in),1) prom_in, round(avg(n_bot),1) prom_bot,
  percentile_cont(0.5) within group (order by n_in) med_in, percentile_cont(0.5) within group (order by n_bot) med_bot
from f;
commit;
