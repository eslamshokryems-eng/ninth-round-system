-- READ-ONLY. One SELECT, no writes. See docs/phase-1/20-production-comparison.md (script 05).
-- Checks: every function/procedure in schema public that is not owned by an extension: signature, result, security
-- mode, volatility, config (search_path), owner, and two body hashes:
--   body_md5_ws         whitespace-collapsed body (the comparison doc 19 used for production vs repo)
--   body_md5_nocomment  the same, after removing '-- ...' comments (use this when one side was built from
--                       comment-stripped migration files, as the test project was on 2026-12-16)
-- A '--' inside a string literal would also be removed; that affects both sides alike.
select p.proname as name,
       pg_get_function_identity_arguments(p.oid) as identity_args,
       p.prokind as kind,
       pg_get_function_result(p.oid) as result_type,
       case when p.prosecdef then 'DEFINER' else 'INVOKER' end as security,
       p.provolatile as volatility,
       coalesce(array_to_string(p.proconfig, ','), '') as config,
       pg_get_userbyid(p.proowner) as owner,
       md5(regexp_replace(p.prosrc, '\s+', ' ', 'g')) as body_md5_ws,
       md5(regexp_replace(regexp_replace(p.prosrc, '--[^\n]*', '', 'g'), '\s+', ' ', 'g')) as body_md5_nocomment
from pg_proc p
join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public'
  and not exists (
    select 1 from pg_depend d
    where d.objid = p.oid and d.deptype = 'e'
  )
order by p.proname, identity_args;
