-- Challenges — least privilege for anon and for direct table writes (member security review, 2026-12-15).
--
-- What this closes. Supabase's default privileges grant every new table, view and function in `public` to
-- `anon` and `authenticated` (tables: ALL, which includes TRUNCATE; functions: EXECUTE). The Challenges
-- migrations only revoked EXECUTE from PUBLIC, so on production:
--   * the public anon key could call every Challenges RPC (each one refuses inside its own guard today, but
--     production's 2026-12-10 hardening, R1b/R1c, already takes anon off functions like these as a second layer);
--   * anon and authenticated held INSERT/UPDATE/DELETE/TRUNCATE on every Challenges table and leaderboard view.
--     RLS has no write policy on any of them, so a row write is refused, but TRUNCATE ignores RLS, and the views
--     are owner views that skip RLS entirely.
-- The app never writes these tables directly: every write goes through a SECURITY DEFINER RPC (checked in
-- packages/challenges/infrastructure), and SECURITY DEFINER functions run as their owner, so they are unaffected.
--
-- After this file:
--   * anon: no access at all to Challenges tables, views or RPCs;
--   * authenticated: SELECT only on tables and views (RLS and the views' own auth_role() gate decide what rows),
--     EXECUTE only on the RPCs the app calls;
--   * service_role: unchanged.
-- Permission-only: no function body, policy or data changes. Transaction: none here (one migration = one
-- transaction under the Supabase runner).

do $$
declare
  r record;
begin
  -- Tables and views created by the Challenges migrations.
  for r in
    select c.relname
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public'
      and c.relkind in ('r', 'v')
      and (c.relname = 'challenges' or c.relname like 'challenge\_%')
  loop
    execute format('revoke all on table public.%I from anon', r.relname);
    execute format('revoke insert, update, delete, truncate, references, trigger on table public.%I from authenticated', r.relname);
    execute format('grant select on table public.%I to authenticated', r.relname);
  end loop;

  -- Functions created by the Challenges migrations (RPCs, internal helpers and audit triggers).
  for r in
    select p.oid::regprocedure as sig
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.prokind = 'f'
      and p.proname like '%challenge%'
  loop
    execute format('revoke execute on function %s from public, anon', r.sig);
  end loop;
end;
$$;
