-- Allow all authenticated users (including students) to read public settings
-- such as platform name, logo, institute details. Write remains staff/owner only.

drop policy if exists settings_authenticated_select on public.settings;
create policy settings_authenticated_select on public.settings
  for select to authenticated
  using (true);
