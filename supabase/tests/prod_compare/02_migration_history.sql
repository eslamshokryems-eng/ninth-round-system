-- READ-ONLY. One SELECT, no writes. See docs/phase-1/20-production-comparison.md (script 02).
-- Checks: every recorded migration (version, name, hash of the stored statements).
-- Compare by version + name. statements_md5 is INFORMATIONAL: the test project was built from comment-stripped
-- copies of the repo files, and production was applied by several routes, so statement hashes are expected to differ.
-- Needs the Supabase-managed table supabase_migrations.schema_migrations (absent on a plain local database).
select m.version,
       to_jsonb(m) ->> 'name' as name,
       md5(coalesce((to_jsonb(m) -> 'statements')::text, '')) as statements_md5
from supabase_migrations.schema_migrations m
order by m.version;
