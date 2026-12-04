-- Fix auth users created outside GoTrue and expose safe branding settings to anon.
--
-- GoTrue only returns/authenticates users whose instance_id matches the
-- project instance. Rows inserted directly over Postgres defaulted to NULL and
-- were therefore invisible to the Auth API (login failed, admin list was empty).

update auth.users
set instance_id = '00000000-0000-0000-0000-000000000000'
where instance_id is null;

-- The login page renders branding before a session exists. Allow anonymous
-- reads of public branding keys only (never WhatsApp QR/status or secrets).
grant select on public.settings to anon;

drop policy if exists settings_public_branding_read on public.settings;
create policy settings_public_branding_read on public.settings
  for select to anon
  using (
    key in (
      'institute_name',
      'institute_short_name',
      'institute_logo_url',
      'institute_address',
      'institute_phone',
      'currency',
      'timezone'
    )
  );
