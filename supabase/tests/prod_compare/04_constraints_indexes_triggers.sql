-- READ-ONLY. One SELECT, no writes. See docs/phase-1/20-production-comparison.md (script 04).
-- Checks: constraints (PK/FK/UNIQUE/CHECK), indexes and non-internal triggers in schema public, with their full
-- definitions as PostgreSQL prints them. Compare only between sessions with the same search_path (the default).
select 'constraint' as kind,
       coalesce((select r.relname from pg_class r where r.oid = c.conrelid), '') as relation,
       c.conname as name,
       pg_get_constraintdef(c.oid) as definition
from pg_constraint c
join pg_namespace n on n.oid = c.connamespace
where n.nspname = 'public'
union all
select 'index', i.tablename, i.indexname, i.indexdef
from pg_indexes i
where i.schemaname = 'public'
union all
select 'trigger',
       (select r.relname from pg_class r where r.oid = t.tgrelid),
       t.tgname,
       pg_get_triggerdef(t.oid)
from pg_trigger t
join pg_class tc on tc.oid = t.tgrelid
join pg_namespace tn on tn.oid = tc.relnamespace
where tn.nspname = 'public'
  and not t.tgisinternal
order by 1, 2, 3;
