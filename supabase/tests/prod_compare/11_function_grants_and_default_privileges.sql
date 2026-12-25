-- READ-ONLY. One SELECT, no writes. See docs/phase-1/20-production-comparison.md (script 11).
-- Checks: (a) EXECUTE held by PUBLIC, anon, authenticated and service_role on every non-extension public function
-- (NULL ACL expanded to the default, which includes PUBLIC); (b) ALTER DEFAULT PRIVILEGES entries, which decide what
-- NEW objects are granted automatically. The test project's default privileges were re-created by hand on
-- 2026-12-16, so (b) is the most likely place for a real test-vs-production difference.
select 'function_execute' as kind,
       p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')' as object,
       case when a.grantee = 0 then 'PUBLIC' else pg_get_userbyid(a.grantee) end as grantee,
       string_agg(a.privilege_type, ',' order by a.privilege_type) as privileges
from pg_proc p
cross join lateral aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
where p.pronamespace = 'public'::regnamespace
  and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')
  and (a.grantee = 0 or pg_get_userbyid(a.grantee) in ('anon', 'authenticated', 'service_role'))
group by p.proname, p.oid, a.grantee
union all
select 'default_privileges',
       'role=' || pg_get_userbyid(d.defaclrole) || ' schema=' || coalesce(n.nspname, '<all>') || ' type=' || d.defaclobjtype::text,
       case when x.grantee = 0 then 'PUBLIC' else pg_get_userbyid(x.grantee) end,
       string_agg(x.privilege_type, ',' order by x.privilege_type)
from pg_default_acl d
left join pg_namespace n on n.oid = d.defaclnamespace
cross join lateral aclexplode(d.defaclacl) x
group by d.defaclrole, n.nspname, d.defaclobjtype, x.grantee
order by 1, 2, 3;
