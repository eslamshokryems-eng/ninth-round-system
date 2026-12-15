-- Applied to production (9th-round-dev) on 2026-12-10 from a working copy; this file was missing from the repo.
-- Added 2026-12-15 from production's migration history (supabase_migrations.schema_migrations, read-only).
-- The SQL below is unchanged from that record. The "PROPOSAL / not in the repository" wording in its own header
-- describes the state before it was applied.

-- R1c — restrict EXECUTE on five SECURITY DEFINER / audit functions (security hardening 2026-12-10).
-- PROPOSAL for review — not in the repository; applied only to throw-away local test databases.
-- Permission-only: no function body, no data, no default privileges and no TRUNCATE grant is changed here.
--
-- Production state before this migration (read-only, 2026-12-10): EXECUTE on all five = PUBLIC, anon, authenticated,
-- postgres, service_role (Supabase default privileges grant every new function in public to anon + authenticated).
--
--   log_audit_event_as        no guard: any caller writes an audit row as ANY actor     → service_role only
--                              (callers: /api/auth/device/*, /api/staff/* with the service-role key; the
--                               SECURITY DEFINER trigger log_profile_change() runs as the owner)
--   generate_membership_alerts no guard: inserts alerts AND flips memberships active→expired; no caller, no cron
--                              → service_role only
--   reception_member_lookup   guarded by auth_role() (anon gets 0 rows); no caller → authenticated + service_role
--   next_membership_number    reception reads it with a user session → authenticated + service_role
--   log_audit_event           called by 6 SECURITY INVOKER functions (register_membership ×2, renew_membership,
--                              convert_lead_to_member, delete_member, delete_receipt) with a user session
--                              → authenticated + service_role (anon removed)
--
-- SECURITY DEFINER callers run as the owner (postgres), so they keep working whatever these grants are.
-- Transaction: no BEGIN/COMMIT (one migration = one transaction). Rollback: r1c_rollback.sql.
-- Apply on its own with the RUNBOOK method — never `supabase db push`.

revoke execute on function public.log_audit_event_as(uuid, text, text, uuid, jsonb, jsonb, jsonb) from public, anon, authenticated;
grant  execute on function public.log_audit_event_as(uuid, text, text, uuid, jsonb, jsonb, jsonb) to service_role;

revoke execute on function public.generate_membership_alerts() from public, anon, authenticated;
grant  execute on function public.generate_membership_alerts() to service_role;

revoke execute on function public.reception_member_lookup(text) from public, anon;
grant  execute on function public.reception_member_lookup(text) to authenticated, service_role;

revoke execute on function public.next_membership_number() from public, anon;
grant  execute on function public.next_membership_number() to authenticated, service_role;

revoke execute on function public.log_audit_event(text, text, uuid, jsonb, jsonb, jsonb) from public, anon;
grant  execute on function public.log_audit_event(text, text, uuid, jsonb, jsonb, jsonb) to authenticated, service_role;
