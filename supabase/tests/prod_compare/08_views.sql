-- READ-ONLY. One SELECT, no writes. See docs/phase-1/20-production-comparison.md (script 08).
-- Checks: views and materialised views in schema public (definition hash, reloptions such as security_invoker,
-- owner) and their columns. The Challenges leaderboard views are created with security_invoker = false on purpose.
select 'view' as kind,
       c.relname as name,
       'options=' || coalesce(array_to_string(c.reloptions, ','), '') || ' owner=' || pg_get_userbyid(c.relowner) as detail,
       md5(regexp_replace(pg_get_viewdef(c.oid, true), '\s+', ' ', 'g')) as definition_md5
from pg_class c
where c.relnamespace = 'public'::regnamespace
  and c.relkind in ('v', 'm')
union all
select 'view_column',
       col.table_name || '.' || col.column_name,
       col.data_type || ' ' || col.udt_name,
       ''
from information_schema.columns col
join pg_class vc
  on vc.relname = col.table_name and vc.relnamespace = 'public'::regnamespace
where col.table_schema = 'public'
  and vc.relkind in ('v', 'm')
order by 1, 2;
