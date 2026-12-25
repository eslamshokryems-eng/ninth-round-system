-- ===========================================================================
-- A member's own photo, added from their phone (additive).
--
-- The app crops and shrinks the picture on the member's phone to a small
-- square (about 10 to 20 KB) before it is sent, so it is kept in the row itself:
-- one per member, replaced in place, nothing left behind.
--
-- Who sees it: the member, and the staff who can already see that member on a
-- competition's roster. Those staff may put the standings, with photos, on the
-- gym's screen; the app tells the member so where they add it. No member or
-- signed-out visitor can read somebody else's photo.
--
-- Rollback: drop function set_my_photo(text); drop table member_profile_photos;
-- ===========================================================================

create table member_profile_photos (
  profile_id uuid primary key references profiles (id) on delete cascade,
  -- A small JPEG or WebP as a data URL. 40,000 characters is about 30 KB.
  image text not null check (
    char_length(image) <= 40000 and image ~ '^data:image/(jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$'
  ),
  updated_at timestamptz not null default now()
);

alter table member_profile_photos enable row level security;
revoke all on table member_profile_photos from public, anon, authenticated;
grant select on table member_profile_photos to authenticated;

create policy "member reads own photo" on member_profile_photos for select
  using (profile_id = auth.uid());
-- The inner select runs under the roster's own policies, so this can never show
-- a photo of somebody the caller cannot already see there.
create policy "staff read photos of athletes on their rosters" on member_profile_photos for select
  using (
    public.auth_role() in ('coach', 'reception', 'branch_manager', 'super_admin')
    and exists (select 1 from challenge_participants cp where cp.participant_profile_id = member_profile_photos.profile_id)
  );

-- Null removes the photo.
create or replace function set_my_photo(p_image text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if coalesce(public.auth_role(), '') <> 'member' then
    raise exception 'Only a member can change their photo.';
  end if;
  if p_image is null then
    delete from public.member_profile_photos where profile_id = auth.uid();
    return;
  end if;
  if char_length(p_image) > 40000 or p_image !~ '^data:image/(jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$' then
    raise exception 'This picture could not be used. Try another one.';
  end if;
  insert into public.member_profile_photos (profile_id, image) values (auth.uid(), p_image)
  on conflict (profile_id) do update set image = excluded.image, updated_at = now();
end;
$$;
revoke execute on function set_my_photo(text) from public, anon;
grant execute on function set_my_photo(text) to authenticated;
