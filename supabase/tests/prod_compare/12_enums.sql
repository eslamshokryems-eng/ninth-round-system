-- READ-ONLY. One SELECT, no writes. See docs/phase-1/20-production-comparison.md (script 12).
-- Checks: every enum type in schema public and its labels in sort order. Relevant to Challenges because
-- migration 000003 renames challenge_scope 'ALL_BRANCHES' -> 'GLOBAL' and adds 'MULTI_BRANCH'.
select t.typname as type_name,
       string_agg(e.enumlabel, ',' order by e.enumsortorder) as labels
from pg_type t
join pg_enum e on e.enumtypid = t.oid
where t.typnamespace = 'public'::regnamespace
group by t.typname
order by t.typname;
