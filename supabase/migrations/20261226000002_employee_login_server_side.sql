-- Employee-ID sign-in moves to the server (apps/web/app/api/auth/employee-sign-in).
-- Before: the browser called resolve_login_email() as anon, so anyone could
-- turn the short, sequential employee codes into staff email addresses.
-- After: only the service role can resolve a code; the route rate-limits
-- attempts with login_attempts below and never returns the email.
--
-- Rollback:
--   grant execute on function public.resolve_login_email(text) to public, anon, authenticated;
--   drop table if exists public.login_attempts;

create table if not exists public.login_attempts (
  id bigint generated always as identity primary key,
  employee_code text,
  ip_hash text,
  succeeded boolean not null default false,
  created_at timestamptz not null default now()
);

alter table public.login_attempts enable row level security;
revoke all on table public.login_attempts from anon, authenticated;
grant select, insert, delete on table public.login_attempts to service_role;

create index if not exists login_attempts_code_time_idx on public.login_attempts (employee_code, created_at desc);
create index if not exists login_attempts_ip_time_idx on public.login_attempts (ip_hash, created_at desc);

revoke execute on function public.resolve_login_email(text) from public, anon, authenticated;
grant execute on function public.resolve_login_email(text) to service_role;
