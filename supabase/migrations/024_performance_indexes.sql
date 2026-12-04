-- Performance indexes for the busiest screens (dashboard, fees, attendance,
-- students search, portal). All idempotent so re-running is safe.

-- Attendance: per-student history and per-day kiosk views
create index if not exists attendance_student_date_idx on public.attendance (student_id, date desc);
create index if not exists attendance_date_batch_idx on public.attendance (date, batch_id);
create index if not exists attendance_batch_date_idx on public.attendance (batch_id, date desc);

-- Fees: filters by month/status and recovery queries
create index if not exists fee_records_period_status_idx on public.fee_records (period_month, status);
create index if not exists fee_records_status_due_idx on public.fee_records (status, due_date);
create index if not exists fee_records_student_idx on public.fee_records (student_id);

-- Payments: monthly collection totals
create index if not exists payments_paid_on_idx on public.payments (paid_on desc);
create index if not exists payments_student_idx on public.payments (student_id, paid_on desc);

-- Reminder + queue polling
create index if not exists reminder_log_status_sent_idx on public.reminder_log (status, sent_at desc);
create index if not exists whatsapp_jobs_queue_idx on public.whatsapp_jobs (status, scheduled_for) where status in ('queued', 'failed');

-- Students: list filters and search
create index if not exists students_active_idx on public.students (is_archived, status);
create index if not exists students_phone_idx on public.students (phone);
create index if not exists students_profile_idx on public.students (profile_id);

-- Submissions review queue
create index if not exists submissions_status_idx on public.submissions (status, submitted_at desc);
create index if not exists submissions_student_idx on public.submissions (student_id, submitted_at desc);

-- Batch membership + progress
create index if not exists batch_students_student_idx on public.batch_students (student_id, active);
create index if not exists batch_students_batch_idx on public.batch_students (batch_id, active);
create index if not exists batch_progress_batch_idx on public.batch_progress (batch_id, session_type, completed_on desc);

-- Curriculum ordering
create index if not exists modules_level_idx on public.modules (level_id, sort_order);
create index if not exists topics_module_idx on public.topics (module_id, sort_order);
create index if not exists topic_assignments_topic_idx on public.topic_assignments (topic_id, sort_order);

-- Audit + notifications
create index if not exists audit_logs_created_idx on public.audit_logs (created_at desc);
create index if not exists notifications_user_idx on public.notifications (user_id, read_at);

-- Fuzzy name search (pg_trgm is installed by 001/002)
do $$ begin
  if exists (select 1 from pg_extension where extname = 'pg_trgm') then
    execute 'create index if not exists students_name_trgm_idx on public.students using gin (full_name gin_trgm_ops)';
  end if;
end $$;
