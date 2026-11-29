alter table public.submissions
  add column if not exists file_name text,
  add column if not exists file_mime text,
  add column if not exists file_size integer check (file_size is null or file_size > 0),
  add column if not exists file_data text;

comment on column public.submissions.file_data is 'Base64-encoded submission file. Do not select in list queries.';
