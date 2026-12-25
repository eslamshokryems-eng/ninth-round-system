-- READ-ONLY. One SELECT, no writes. See docs/phase-1/20-production-comparison.md (script 06).
-- Checks: the SHARED functions that Reception, Sales and the Challenges release all depend on. Unlike script 05 this
-- lists every wanted name, including ones that are MISSING on this database (identity_args = '<MISSING>'), and shows
-- who may EXECUTE each one (PUBLIC / anon / authenticated / service_role; a NULL ACL is expanded to the default).
-- Drift between the repo, the test project and production is judged on body_md5_nocomment + execute_grantees.
with wanted(name) as (
  select unnest(array[
    'auth_role', 'is_admin', 'is_super_admin', 'is_branch_staff', 'is_service_role', 'is_service_role_request',
    'has_permission', 'log_audit_event', 'log_audit_event_as', 'protect_privileged_profile_columns',
    'enforce_lead_assignment_rules', 'prepare_staff_deletion', 'set_role_permission',
    'set_user_permission_override', 'clear_user_permission_override', 'set_branch_location',
    'generate_membership_alerts', 'reception_member_lookup', 'next_membership_number', 'set_updated_at',
    'handle_new_user', 'check_in_member', 'register_membership', 'renew_membership',
    'sell_additional_membership', 'convert_lead_to_member', 'delete_receipt', 'get_sales_transactions',
    'get_sales_performance'
  ])
)
select w.name,
       coalesce(pg_get_function_identity_arguments(p.oid), '<MISSING>') as identity_args,
       coalesce(case when p.prosecdef then 'DEFINER' else 'INVOKER' end, '') as security,
       coalesce(array_to_string(p.proconfig, ','), '') as config,
       coalesce(md5(regexp_replace(p.prosrc, '\s+', ' ', 'g')), '') as body_md5_ws,
       coalesce(md5(regexp_replace(regexp_replace(p.prosrc, '--[^\n]*', '', 'g'), '\s+', ' ', 'g')), '') as body_md5_nocomment,
       coalesce((
         select string_agg(s.g, ',' order by s.g)
         from (
           select case when a.grantee = 0 then 'PUBLIC' else pg_get_userbyid(a.grantee) end as g
           from aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
           where a.privilege_type = 'EXECUTE'
         ) s
         where s.g in ('PUBLIC', 'anon', 'authenticated', 'service_role')
       ), '') as execute_grantees
from wanted w
left join pg_proc p
  on p.proname = w.name
 and p.pronamespace = 'public'::regnamespace
order by w.name, identity_args;
