-- Restore the public site's access to the website trial-form RPC only.
-- Applied to production on 2026-12-25 with the owner's approval.
-- 20261107000001_website_trial_lead.sql granted this, but production had lost
-- the anon EXECUTE grant, so every /api/trial call was refused.
-- Permission-only: no function body, table or data is changed.
grant execute on function public.submit_website_lead(text, text, text, date, time, text, jsonb) to anon;
