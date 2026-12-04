-- Fix student login resolution for short numeric IDs.
-- The previous version returned NULL for any input shorter than 3 characters,
-- which blocked students whose numeric ID is 1-99 (e.g. "3" for SELC-0003).
-- Phone matching still requires >= 10 digits, so short inputs are safe.

create or replace function public.resolve_login_email(identifier text)
returns text
language plpgsql
stable
security definer
set search_path = public, auth
as $$
declare
  v_raw text := trim(coalesce(identifier, ''));
  v_phone text := regexp_replace(coalesce(identifier, ''), '\D', '', 'g');
  v_email text;
begin
  if length(v_raw) < 1 then
    return null;
  end if;

  select u.email
  into v_email
  from public.students s
  join public.profiles p on p.id = s.profile_id
  join auth.users u on u.id = p.id
  where s.is_archived = false
    and p.is_active = true
    and p.role = 'student'
    and (
      upper(s.student_code) = upper(v_raw)
      or (v_raw ~ '^\d+$' and s.student_number = v_raw::bigint)
      or (s.cnic_or_bform is not null and trim(s.cnic_or_bform) <> '' and lower(trim(s.cnic_or_bform)) = lower(v_raw))
      or (
        length(v_phone) >= 10
        and (
          regexp_replace(coalesce(s.phone, ''), '\D', '', 'g') = v_phone
          or regexp_replace(coalesce(s.whatsapp, ''), '\D', '', 'g') = v_phone
        )
      )
    )
  limit 1;

  return v_email;
end;
$$;

grant execute on function public.resolve_login_email(text) to anon, authenticated;
