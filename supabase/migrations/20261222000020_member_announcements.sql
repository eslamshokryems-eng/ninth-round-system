-- ===========================================================================
-- Member announcements: offers, news and "registration is open" (additive).
--
--   1. member_announcements: one row per message, not one per recipient. Who
--      sees it is decided when a member opens their account, so somebody who
--      signs up tomorrow still sees an offer that is running.
--   2. member_announcement_reads: who has seen what.
--   3. An OFFER only ever reaches a member who agreed to receive offers
--      (challenge_signups.marketing_opt_in), and disappears the moment they
--      turn offers off. Competitions and gym news reach every member.
--   4. Opening a competition for registration announces it by itself, once,
--      to the members who may enter it.
--
-- Neither table can be read or written directly: everything goes through the
-- functions below.
--
-- Rollback: drop trigger announce_competition_open on challenges; drop the
-- functions and the two tables below; delete the announcement-images bucket.
-- ===========================================================================

create table member_announcements (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('offer', 'news', 'competition')),
  title text not null check (char_length(title) between 1 and 80),
  body text not null default '' check (char_length(body) <= 600),
  partner_name text check (char_length(partner_name) <= 80),
  discount_code text check (char_length(discount_code) <= 40),
  link_url text check (link_url ~ '^https://[^[:space:]]+$' and char_length(link_url) <= 500),
  image_path text check (image_path ~ '^[0-9a-f-]{36}\.(jpg|png|webp)$'),
  -- kind 'competition': the competition announced. Otherwise: only its athletes
  -- see the message. Cascade, never set null: losing the target must not widen
  -- the audience to everyone.
  challenge_id uuid references challenges (id) on delete cascade,
  branch_id uuid references branches (id) on delete cascade,
  expires_at timestamptz,
  withdrawn_at timestamptz,
  created_by uuid references profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  check (kind <> 'competition' or challenge_id is not null)
);
create unique index uq_member_announcements_competition on member_announcements (challenge_id) where kind = 'competition';
create index idx_member_announcements_challenge on member_announcements (challenge_id);
create index idx_member_announcements_branch on member_announcements (branch_id);
create index idx_member_announcements_created on member_announcements (created_at desc);

create table member_announcement_reads (
  announcement_id uuid not null references member_announcements (id) on delete cascade,
  profile_id uuid not null references profiles (id) on delete cascade,
  read_at timestamptz not null default now(),
  primary key (announcement_id, profile_id)
);
create index idx_member_announcement_reads_profile on member_announcement_reads (profile_id);

alter table member_announcements enable row level security;
alter table member_announcement_reads enable row level security;
revoke all on table member_announcements, member_announcement_reads from public, anon, authenticated;

-- A member whose login was made by staff has no sign-up row and no email; they
-- can still turn offers on from their own account.
alter table challenge_signups alter column email drop not null;
alter table challenge_signups add column opt_in_changed_at timestamptz not null default now();

-- ---------------------------------------------------------------------------
-- The one definition of who a message is for. Internal.
-- ---------------------------------------------------------------------------
create or replace function member_announcement_audience(
  p_kind text, p_challenge_id uuid, p_branch_id uuid, p_profile_id uuid default null
)
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select p.id
  from public.profiles p
  where p.role = 'member'
    and p.is_active
    and (p_profile_id is null or p.id = p_profile_id)
    and (p_branch_id is null or p.branch_id = p_branch_id)
    and (p_kind <> 'offer' or exists (
      select 1 from public.challenge_signups s where s.profile_id = p.id and s.marketing_opt_in
    ))
    and case
      when p_kind = 'competition' then exists (
        select 1 from public.challenges c
        where c.id = p_challenge_id
          and (c.scope = 'GLOBAL'
            or (c.scope = 'BRANCH' and c.branch_id = p.branch_id)
            or (c.scope = 'MULTI_BRANCH' and exists (
              select 1 from public.challenge_branches cb where cb.challenge_id = c.id and cb.branch_id = p.branch_id)))
          -- Known to be outside the age limits: no point inviting them.
          and not exists (
            select 1 from public.challenge_eligibility_rules r
            where r.challenge_id = c.id and p.date_of_birth is not null
              and ((r.rule_type = 'min_age' and extract(year from age(p.date_of_birth)) < (r.value ->> 'age')::integer)
                or (r.rule_type = 'max_age' and extract(year from age(p.date_of_birth)) > (r.value ->> 'age')::integer)))
      )
      when p_challenge_id is not null then exists (
        select 1 from public.challenge_participants cp
        where cp.challenge_id = p_challenge_id and cp.participant_profile_id = p.id and cp.status = 'approved'
      )
      else true
    end;
$$;
revoke execute on function member_announcement_audience(text, uuid, uuid, uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Member side
-- ---------------------------------------------------------------------------
create or replace function my_announcements()
returns table (
  id uuid, kind text, title text, body text, partner_name text, discount_code text, link_url text,
  image_path text, challenge_id uuid, expires_at timestamptz, created_at timestamptz, is_read boolean
)
language sql
stable
security definer
set search_path = ''
as $$
  select a.id, a.kind, a.title, a.body, a.partner_name, a.discount_code, a.link_url, a.image_path, a.challenge_id,
         coalesce(a.expires_at, case when a.kind = 'competition' then c.registration_end_at end), a.created_at,
         exists (select 1 from public.member_announcement_reads r where r.announcement_id = a.id and r.profile_id = me.id)
  from public.profiles me
  cross join public.member_announcements a
  left join public.challenges c on c.id = a.challenge_id
  where me.id = auth.uid()
    and a.withdrawn_at is null
    and (a.expires_at is null or a.expires_at > now())
    -- Old news is not news to somebody who has just joined.
    and (a.kind <> 'news' or a.created_at >= me.created_at)
    and (a.kind <> 'competition' or (
      c.status in ('registration_open', 'active') and now() between c.registration_start_at and c.registration_end_at))
    and exists (select 1 from public.member_announcement_audience(a.kind, a.challenge_id, a.branch_id, me.id))
  order by a.created_at desc
  limit 50;
$$;

create or replace function mark_announcements_read(p_ids uuid[])
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.member_announcement_reads (announcement_id, profile_id)
  select m.id, auth.uid() from public.my_announcements() m where m.id = any (p_ids)
  on conflict do nothing;
$$;

create or replace function set_offers_consent(p_opt_in boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_branch_id uuid;
begin
  if p_opt_in is null then
    raise exception 'Say whether offers are on or off.';
  end if;
  select p.branch_id into v_branch_id from public.profiles p
  where p.id = auth.uid() and p.role = 'member' and p.is_active;
  if not found then
    raise exception 'Only a member can change this setting.';
  end if;
  insert into public.challenge_signups (profile_id, branch_id, marketing_opt_in)
  values (auth.uid(), v_branch_id, p_opt_in)
  on conflict (profile_id) do update
    set marketing_opt_in = excluded.marketing_opt_in, opt_in_changed_at = now()
    where challenge_signups.marketing_opt_in is distinct from excluded.marketing_opt_in;
end;
$$;

-- ---------------------------------------------------------------------------
-- Staff side: branch manager (own branch only) and super admin
-- ---------------------------------------------------------------------------

-- The branch a message goes to for this caller; refuses everyone else. Internal.
create or replace function announcement_branch_for_caller(p_branch_id uuid)
returns uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_role text := public.auth_role();
  v_branch_id uuid;
begin
  if coalesce(v_role, '') not in ('branch_manager', 'super_admin') then
    raise exception 'Only a branch manager or super admin can send offers and news.';
  end if;
  if v_role = 'super_admin' then
    return p_branch_id;
  end if;
  select p.branch_id into v_branch_id from public.profiles p where p.id = auth.uid();
  if v_branch_id is null then
    raise exception 'Your account has no branch.';
  end if;
  if p_branch_id is not null and p_branch_id <> v_branch_id then
    raise exception 'A branch manager can only send to their own branch.';
  end if;
  return v_branch_id;
end;
$$;
revoke execute on function announcement_branch_for_caller(uuid) from public, anon, authenticated;

create or replace function announcement_reach(p_kind text, p_challenge_id uuid default null, p_branch_id uuid default null)
returns integer
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_branch_id uuid := public.announcement_branch_for_caller(p_branch_id);
begin
  if p_kind is null or p_kind not in ('offer', 'news') then
    raise exception 'Choose an offer or news.';
  end if;
  return (select count(*) from public.member_announcement_audience(p_kind, p_challenge_id, v_branch_id));
end;
$$;

create or replace function publish_announcement(
  p_kind text,
  p_title text,
  p_body text default '',
  p_partner_name text default null,
  p_discount_code text default null,
  p_link_url text default null,
  p_image_path text default null,
  p_challenge_id uuid default null,
  p_branch_id uuid default null,
  p_expires_at timestamptz default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_branch_id uuid := public.announcement_branch_for_caller(p_branch_id);
  v_id uuid;
begin
  if p_kind is null or p_kind not in ('offer', 'news') then
    raise exception 'Choose an offer or news.';
  end if;
  if char_length(btrim(coalesce(p_title, ''))) not between 2 and 80 then
    raise exception 'The title must be between 2 and 80 characters.';
  end if;
  if char_length(coalesce(p_body, '')) > 600 then
    raise exception 'The message can be up to 600 characters.';
  end if;
  if nullif(btrim(p_link_url), '') !~ '^https://[^[:space:]]+$' then
    raise exception 'The link must start with https://';
  end if;
  if p_expires_at <= now() then
    raise exception 'The end date is in the past.';
  end if;

  insert into public.member_announcements
    (kind, title, body, partner_name, discount_code, link_url, image_path, challenge_id, branch_id, expires_at, created_by)
  values (
    p_kind, btrim(p_title), btrim(coalesce(p_body, '')), nullif(btrim(p_partner_name), ''), nullif(btrim(p_discount_code), ''),
    nullif(btrim(p_link_url), ''), nullif(p_image_path, ''), p_challenge_id, v_branch_id, p_expires_at, auth.uid()
  )
  returning id into v_id;

  perform public.log_audit_event('publish_announcement', 'member_announcement', v_id, null,
    jsonb_build_object('kind', p_kind, 'title', btrim(p_title), 'challenge_id', p_challenge_id, 'branch_id', v_branch_id));
  return v_id;
end;
$$;

create or replace function withdraw_announcement(p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_branch_id uuid := public.announcement_branch_for_caller(null);
begin
  update public.member_announcements a set withdrawn_at = now()
  where a.id = p_id and a.withdrawn_at is null and (v_branch_id is null or a.branch_id = v_branch_id);
  if not found then
    raise exception 'This message was not found, or is already stopped.';
  end if;
  perform public.log_audit_event('withdraw_announcement', 'member_announcement', p_id);
end;
$$;

create or replace function list_announcements()
returns table (
  id uuid, kind text, title text, body text, partner_name text, discount_code text, image_path text,
  audience text, expires_at timestamptz, withdrawn_at timestamptz, created_at timestamptz,
  reach integer, seen integer
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_branch_id uuid := public.announcement_branch_for_caller(null);
begin
  return query
  select a.id, a.kind, a.title, a.body, a.partner_name, a.discount_code, a.image_path,
         case when a.kind = 'competition' then null else c.title end,
         coalesce(a.expires_at, case when a.kind = 'competition' then c.registration_end_at end), a.withdrawn_at, a.created_at,
         -- Counts everybody who saw it even if they have since turned offers off.
         (select count(*) from (
           select x from public.member_announcement_audience(a.kind, a.challenge_id, a.branch_id) x
           union
           select r.profile_id from public.member_announcement_reads r where r.announcement_id = a.id) both_sets)::integer,
         (select count(*) from public.member_announcement_reads r where r.announcement_id = a.id)::integer
  from public.member_announcements a
  left join public.challenges c on c.id = a.challenge_id
  where v_branch_id is null or a.branch_id = v_branch_id
  order by a.created_at desc
  limit 50;
end;
$$;

-- ---------------------------------------------------------------------------
-- A competition that opens for registration announces itself
-- ---------------------------------------------------------------------------
create or replace function announce_competition_open()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.member_announcements (kind, title, body, challenge_id, branch_id, created_by)
  values ('competition', left(new.title, 80), 'Registration is open. Join from your phone.', new.id,
          case when new.scope = 'BRANCH' then new.branch_id end, auth.uid())
  on conflict do nothing;
  return new;
end;
$$;
revoke execute on function announce_competition_open() from public, anon, authenticated;

create trigger announce_competition_open
  after update of status on challenges
  for each row when (new.status = 'registration_open' and old.status is distinct from new.status)
  execute function announce_competition_open();

-- Competitions already taking entries.
insert into member_announcements (kind, title, body, challenge_id, branch_id, created_by)
select 'competition', left(c.title, 80), 'Registration is open. Join from your phone.', c.id,
       case when c.scope = 'BRANCH' then c.branch_id end, c.created_by
from challenges c
where c.status in ('registration_open', 'active') and c.registration_end_at > now()
on conflict do nothing;

-- ---------------------------------------------------------------------------
-- Function grants: signed-in accounts only; each function checks the role.
-- ---------------------------------------------------------------------------
do $$
declare
  f text;
begin
  foreach f in array array[
    'my_announcements()', 'mark_announcements_read(uuid[])', 'set_offers_consent(boolean)',
    'announcement_reach(text, uuid, uuid)', 'withdraw_announcement(uuid)', 'list_announcements()',
    'publish_announcement(text, text, text, text, text, text, text, uuid, uuid, timestamptz)'
  ] loop
    execute format('revoke execute on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- Pictures. Public to read (they are adverts), managers only to upload.
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public) values ('announcement-images', 'announcement-images', true)
on conflict (id) do nothing;
do $$
begin
  if exists (select 1 from information_schema.columns
             where table_schema = 'storage' and table_name = 'buckets' and column_name = 'allowed_mime_types') then
    execute $q$update storage.buckets set file_size_limit = 3145728,
      allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp'] where id = 'announcement-images'$q$;
  end if;
end $$;
create policy "managers upload announcement images" on storage.objects for insert
  with check (bucket_id = 'announcement-images' and public.auth_role() in ('branch_manager', 'super_admin')
              and name ~ '^[0-9a-f-]{36}\.(jpg|png|webp)$');
create policy "managers read announcement images" on storage.objects for select
  using (bucket_id = 'announcement-images' and public.auth_role() in ('branch_manager', 'super_admin'));
