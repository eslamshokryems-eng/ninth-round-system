-- READ-ONLY. One SELECT, no writes. See docs/phase-1/20-production-comparison.md (script 01).
-- Checks: server version, extensions, user schemas (owner + ACL). Identifies WHERE the other scripts ran.
-- Informational: database name, and schema ACL/owner differences matter (they steer default privileges).
select 'server_version' as item, current_setting('server_version') as value
union all
select 'database', current_database()
union all
select 'timezone', current_setting('TimeZone')
union all
select 'extension:' || e.extname, e.extversion
from pg_extension e
union all
select 'schema:' || n.nspname,
       'owner=' || pg_get_userbyid(n.nspowner) || ' acl=' || coalesce(n.nspacl::text, '')
from pg_namespace n
where n.nspname !~ '^pg_' and n.nspname <> 'information_schema'
order by 1;
