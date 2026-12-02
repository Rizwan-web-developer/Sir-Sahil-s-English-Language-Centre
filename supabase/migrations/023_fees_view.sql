-- Compatibility view for spec: fees(student_id, month, due_date, amount, status, paid_at)
create or replace view public.fees as
select
  id,
  student_id,
  to_char(period_month, 'YYYY-MM') as month,
  due_date,
  (amount_due - discount) as amount,
  case when status = 'paid' then 'paid' else 'unpaid' end as status,
  paid_at,
  period_month,
  amount_due,
  discount,
  amount_paid,
  status as detailed_status,
  created_at,
  updated_at
from public.fee_records;