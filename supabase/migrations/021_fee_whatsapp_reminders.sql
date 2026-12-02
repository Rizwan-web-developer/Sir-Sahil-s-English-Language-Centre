-- Fee management + WhatsApp reminders + attendance lock

-- Students: extend for fee/reminder fields
alter table public.students
  add column if not exists student_whatsapp text,
  add column if not exists guardian_whatsapp text,
  add column if not exists fee_due_day smallint not null default 10 check (fee_due_day between 1 and 28),
  add column if not exists enroll_date date;

update public.students
set
  student_whatsapp = coalesce(nullif(student_whatsapp, ''), nullif(whatsapp, ''), nullif(phone, '')),
  guardian_whatsapp = coalesce(nullif(guardian_whatsapp, ''), nullif(parent_phone, '')),
  enroll_date = coalesce(enroll_date, admission_date)
where student_whatsapp is null or guardian_whatsapp is null or enroll_date is null;

-- Fee records: extend for paid_at and reminder tracking convenience
alter table public.fee_records
  add column if not exists paid_at timestamptz;

update public.fee_records set paid_at = updated_at where status = 'paid' and paid_at is null;

-- Reminder log: one before and one after reminder per fee per recipient
create table if not exists public.reminder_log (
  id uuid primary key default gen_random_uuid(),
  fee_id uuid not null references public.fee_records(id) on delete cascade,
  type text not null check (type in ('before', 'after')),
  recipient_number text not null,
  recipient_role text not null default 'student' check (recipient_role in ('student', 'guardian')),
  sent_at timestamptz,
  status text not null default 'pending' check (status in ('pending', 'sent', 'failed', 'skipped')),
  error text,
  message text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint reminder_log_unique unique (fee_id, type, recipient_number)
);

create index if not exists reminder_log_fee_idx on public.reminder_log(fee_id, type);
create index if not exists reminder_log_status_idx on public.reminder_log(status, created_at desc);
create index if not exists reminder_log_sent_at_idx on public.reminder_log(sent_at desc);

-- Attendance override log for fee-blocked students
create table if not exists public.attendance_overrides (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.students(id) on delete cascade,
  batch_id uuid references public.batches(id) on delete set null,
  date date not null default current_date,
  reason text,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists attendance_overrides_student_idx on public.attendance_overrides(student_id, date desc);

-- WhatsApp queue/jobs (DB-backed so Vercel cron and VPS worker can share)
create table if not exists public.whatsapp_jobs (
  id uuid primary key default gen_random_uuid(),
  reminder_log_id uuid references public.reminder_log(id) on delete cascade,
  recipient_number text not null,
  message text not null,
  status text not null default 'queued' check (status in ('queued', 'sending', 'sent', 'failed', 'paused')),
  attempts int not null default 0,
  max_attempts int not null default 2,
  last_error text,
  scheduled_for timestamptz not null default now(),
  sent_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists whatsapp_jobs_status_idx on public.whatsapp_jobs(status, scheduled_for);

-- Settings keys
insert into public.settings(key, value, description) values
  ('institute_name', '"Sir Sahil''s English Language Centre"', 'Institute name used in reminders'),
  ('whatsapp_status', '"disconnected"', 'WhatsApp connection status'),
  ('whatsapp_daily_cap', '800', 'Max WhatsApp messages per day'),
  ('whatsapp_queue_paused', 'false', 'Pause WhatsApp queue when disconnected')
on conflict (key) do nothing;

-- RLS
alter table public.reminder_log enable row level security;
alter table public.attendance_overrides enable row level security;
alter table public.whatsapp_jobs enable row level security;

drop policy if exists reminder_log_staff_select on public.reminder_log;
create policy reminder_log_staff_select on public.reminder_log
  for select to authenticated
  using (public.has_role(array['owner','reception']));

drop policy if exists reminder_log_owner_write on public.reminder_log;
create policy reminder_log_owner_write on public.reminder_log
  for all to authenticated
  using (public.has_role(array['owner']))
  with check (public.has_role(array['owner']));

drop policy if exists attendance_overrides_staff_select on public.attendance_overrides;
create policy attendance_overrides_staff_select on public.attendance_overrides
  for select to authenticated
  using (public.has_role(array['owner','reception']));

drop policy if exists attendance_overrides_staff_insert on public.attendance_overrides;
create policy attendance_overrides_staff_insert on public.attendance_overrides
  for insert to authenticated
  with check (public.has_role(array['owner','reception']));

drop policy if exists whatsapp_jobs_owner_select on public.whatsapp_jobs;
create policy whatsapp_jobs_owner_select on public.whatsapp_jobs
  for select to authenticated
  using (public.has_role(array['owner','reception']));

drop policy if exists whatsapp_jobs_owner_write on public.whatsapp_jobs;
create policy whatsapp_jobs_owner_write on public.whatsapp_jobs
  for all to authenticated
  using (public.has_role(array['owner']))
  with check (public.has_role(array['owner']));

-- updated_at triggers
do $$ begin
  if exists (select 1 from pg_proc where proname = 'touch_updated_at') then
    drop trigger if exists reminder_log_touch on public.reminder_log;
    create trigger reminder_log_touch before update on public.reminder_log for each row execute function public.touch_updated_at();
    drop trigger if exists whatsapp_jobs_touch on public.whatsapp_jobs;
    create trigger whatsapp_jobs_touch before update on public.whatsapp_jobs for each row execute function public.touch_updated_at();
  end if;
end $$;