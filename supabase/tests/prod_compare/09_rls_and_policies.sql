-- READ-ONLY. One SELECT, no writes. See docs/phase-1/20-production-comparison.md (script 09).
-- Checks: row-level security flags per public table, every policy in schemas public and storage (command, roles,
-- USING and WITH CHECK text, whitespace-collapsed), and the storage buckets (public flag, size limit, MIME types).
-- storage.buckets is read through to_jsonb so a missing optional column cannot break the query.
select 'rls_flags' as kind,
       c.relname as object,
       'enabled=' || c.relrowsecurity::text || ' forced=' || c.relforcerowsecurity::text as detail
from pg_class c
where c.relnamespace = 'public'::regnamespace
  and c.relkind in ('r', 'p')
union all
select 'policy',
       p.schemaname || '.' || p.tablename || ' :: ' || p.policyname,
       p.cmd || ' permissive=' || p.permissive
         || ' roles=' || array_to_string(p.roles, ',')
         || ' using=' || coalesce(regexp_replace(p.qual, '\s+', ' ', 'g'), '-')
         || ' check=' || coalesce(regexp_replace(p.with_check, '\s+', ' ', 'g'), '-')
from pg_policies p
where p.schemaname in ('public', 'storage')
union all
select 'bucket',
       to_jsonb(b) ->> 'id',
       'public=' || coalesce(to_jsonb(b) ->> 'public', '-')
         || ' size_limit=' || coalesce(to_jsonb(b) ->> 'file_size_limit', '-')
         || ' mime=' || coalesce(to_jsonb(b) ->> 'allowed_mime_types', '-')
from storage.buckets b
order by 1, 2;
