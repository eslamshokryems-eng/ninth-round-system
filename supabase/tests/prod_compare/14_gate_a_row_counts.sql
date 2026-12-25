-- READ-ONLY. One SELECT, no writes. See docs/phase-1/20-production-comparison.md (script 14).
-- OPTIONAL and OFF BY DEFAULT in compare.sh (needs INCLUDE_ROW_COUNTS=yes). Gate A baseline: row COUNTS of the
-- seven tables named in docs/phase-1/19-production-release-plan.md. Aggregate numbers only; no row content is read.
-- Counts reflect what the connecting role can see (RLS applies to a non-owner role); use the owner/postgres role.
select t.table_name,
       (xpath(
          '/row/c/text()',
          query_to_xml(format('select count(*) as c from public.%I', t.table_name), false, true, '')
        ))[1]::text::bigint as row_count
from (values
  ('members'), ('memberships'), ('membership_payments'), ('check_ins'),
  ('profiles'), ('leads'), ('admin_audit_log')
) as t(table_name)
where exists (
  select 1 from information_schema.tables i
  where i.table_schema = 'public' and i.table_name = t.table_name
)
order by t.table_name;
