-- READ-ONLY. One SELECT, no writes. See docs/phase-1/20-production-comparison.md (script 10).
-- Checks: privileges that PUBLIC, anon, authenticated and service_role hold on public tables, views and sequences,
-- plus column-level grants. A NULL ACL is expanded to the owner default, as PostgreSQL treats it. A relation that
-- gives none of these roles anything has no row. Expected for Challenges relations after migration 000016: anon none,
-- authenticated SELECT only.
select 'relation' as kind,
       c.relname || ' [' || c.relkind::text || ']' as object,
       case when a.grantee = 0 then 'PUBLIC' else pg_get_userbyid(a.grantee) end as grantee,
       string_agg(a.privilege_type, ',' order by a.privilege_type) as privileges
from pg_class c
cross join lateral aclexplode(
  coalesce(c.relacl, acldefault((case when c.relkind = 'S' then 's' else 'r' end)::"char", c.relowner))
) a
where c.relnamespace = 'public'::regnamespace
  and c.relkind in ('r', 'p', 'v', 'm', 'S')
  and (a.grantee = 0 or pg_get_userbyid(a.grantee) in ('anon', 'authenticated', 'service_role'))
group by c.relname, c.relkind, a.grantee
union all
select 'column',
       c.relname || '.' || t.attname,
       case when x.grantee = 0 then 'PUBLIC' else pg_get_userbyid(x.grantee) end,
       string_agg(x.privilege_type, ',' order by x.privilege_type)
from pg_attribute t
join pg_class c on c.oid = t.attrelid
cross join lateral aclexplode(t.attacl) x
where c.relnamespace = 'public'::regnamespace
  and t.attacl is not null
  and not t.attisdropped
group by c.relname, t.attname, x.grantee
order by 1, 2, 3;
