-- Smart Coach, Phase 1 (5 of 5): publish new check-ins over Supabase Realtime.
--
-- Coach Stations subscribe to INSERTs on check_ins. Realtime applies the table's SELECT policy per subscriber
-- ("branch staff read check-ins": is_branch_staff(branch_id)), so a station only hears about its own branch. The event
-- carries the check_ins row (member id, branch, time, source, operator id) — no member contact or payment data; the
-- station then asks sc_get_check_in_card() for the card it shows.
--
-- Guarded so it is a no-op where the publication does not exist (local databases).
-- Rollback: supabase/rollbacks/smart_coach_rollback.sql, section 5.

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables
                     where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'check_ins') then
    alter publication supabase_realtime add table public.check_ins;
  end if;
end;
$$;
