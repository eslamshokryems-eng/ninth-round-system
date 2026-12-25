-- READ-ONLY. One SELECT, no writes. See docs/phase-1/20-production-comparison.md (script 07).
-- DRILL-DOWN for script 06: use it only for a function whose body hash differs. Prints the body of each shared
-- function one normalised line at a time (whitespace collapsed, blank lines and whole-line '-- ' comments dropped),
-- so `diff` between two outputs shows exactly which statement differs. Same name list as script 06.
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
),
fn as (
  select p.proname, pg_get_function_identity_arguments(p.oid) as args, p.prosrc
  from pg_proc p
  where p.pronamespace = 'public'::regnamespace
    and p.proname in (select name from wanted)
),
body_lines as (
  select f.proname, f.args, l.ln,
         btrim(regexp_replace(l.line, '\s+', ' ', 'g')) as line
  from fn f
  cross join lateral regexp_split_to_table(f.prosrc, E'\n') with ordinality as l(line, ln)
)
select b.proname as name,
       b.args as identity_args,
       row_number() over (partition by b.proname, b.args order by b.ln) as line_no,
       b.line
from body_lines b
where b.line <> ''
  and b.line !~ '^--'
order by b.proname, b.args, line_no;
