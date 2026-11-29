-- Staff-only storage for student portal passwords.
-- Students must NOT be able to read this table (RLS restricts to staff).

create table if not exists public.student_credentials (
  student_id uuid primary key references public.students(id) on delete cascade,
  login_password text not null,
  updated_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists student_credentials_updated_at_idx
  on public.student_credentials (updated_at desc);

drop trigger if exists set_student_credentials_updated_at on public.student_credentials;
create trigger set_student_credentials_updated_at
before update on public.student_credentials
for each row execute function public.set_updated_at();

alter table public.student_credentials enable row level security;

revoke all on public.student_credentials from anon, authenticated;
grant select, insert, update, delete on public.student_credentials to authenticated;

drop policy if exists student_credentials_staff_select on public.student_credentials;
create policy student_credentials_staff_select
on public.student_credentials
for select
to authenticated
using (public.is_staff());

drop policy if exists student_credentials_staff_insert on public.student_credentials;
create policy student_credentials_staff_insert
on public.student_credentials
for insert
to authenticated
with check (public.is_staff());

drop policy if exists student_credentials_staff_update on public.student_credentials;
create policy student_credentials_staff_update
on public.student_credentials
for update
to authenticated
using (public.is_staff())
with check (public.is_staff());

drop policy if exists student_credentials_staff_delete on public.student_credentials;
create policy student_credentials_staff_delete
on public.student_credentials
for delete
to authenticated
using (public.is_staff());
