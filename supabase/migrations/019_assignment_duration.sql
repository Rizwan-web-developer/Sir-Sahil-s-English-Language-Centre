ALTER TYPE public.submission_status ADD VALUE IF NOT EXISTS 'failed';

alter table public.topic_assignments
  add column if not exists duration_days integer not null default 2;

alter table public.submissions
  add column if not exists due_at timestamptz,
  add column if not exists assigned_at timestamptz not null default now();

create index if not exists submissions_due_at_idx on public.submissions (due_at);
