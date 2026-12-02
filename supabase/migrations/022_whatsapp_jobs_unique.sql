do $$ begin
  alter table public.whatsapp_jobs add constraint whatsapp_jobs_reminder_log_id_unique unique (reminder_log_id);
exception when duplicate_object or duplicate_table then null;
end $$;