-- READ-ONLY. One SELECT, no writes. See docs/phase-1/20-production-comparison.md (script 13).
-- Checks: how much of Challenges exists on this database and who can reach it. Counts only; no row content.
-- Expected on a database that has the whole chain 20261216000001..000016: the two anon_* counts are 0 and
-- authenticated_writable_challenge_relations is 0. Expected on a database that has none of it: every count 0
-- except possibly device_verification_functions.
select 'challenge_tables_and_views' as item,
       count(*)::text as value
from pg_class c
where c.relnamespace = 'public'::regnamespace
  and c.relkind in ('r', 'v')
  and (c.relname = 'challenges' or c.relname like 'challenge\_%')
union all
select 'challenge_functions', count(*)::text
from pg_proc p
where p.pronamespace = 'public'::regnamespace
  and p.proname like '%challenge%'
union all
select 'challenge_policies', count(*)::text
from pg_policies pp
where pp.schemaname = 'public'
  and (pp.tablename = 'challenges' or pp.tablename like 'challenge\_%')
union all
select 'anon_reachable_challenge_functions', count(*)::text
from pg_proc p
where p.pronamespace = 'public'::regnamespace
  and p.proname like '%challenge%'
  and has_function_privilege('anon', p.oid, 'EXECUTE')
union all
select 'anon_reachable_challenge_relations', count(*)::text
from pg_class c
where c.relnamespace = 'public'::regnamespace
  and c.relkind in ('r', 'v')
  and (c.relname = 'challenges' or c.relname like 'challenge\_%')
  and has_table_privilege('anon', c.oid, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE')
union all
select 'authenticated_writable_challenge_relations', count(*)::text
from pg_class c
where c.relnamespace = 'public'::regnamespace
  and c.relkind in ('r', 'v')
  and (c.relname = 'challenges' or c.relname like 'challenge\_%')
  and has_table_privilege('authenticated', c.oid, 'INSERT,UPDATE,DELETE,TRUNCATE')
union all
select 'device_verification_functions', count(*)::text
from pg_proc p
where p.pronamespace = 'public'::regnamespace
  and p.proname in (
    'device_verification_limits', 'device_verification_lock', 'device_verification_recent_failures',
    'issue_device_verification_code', 'begin_device_code_attempt', 'complete_device_code_attempt'
  )
union all
select 'has_is_service_role',
       (exists (select 1 from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = 'is_service_role'))::text
order by 1;
