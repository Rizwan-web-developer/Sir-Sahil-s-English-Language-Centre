import "server-only";

import { createClient } from "@/lib/supabase/server";
import { todayInKarachi, currentMonthStart } from "@/lib/format";

type AnyRow = Record<string, unknown>;
type DbClient = Awaited<ReturnType<typeof createClient>>;

/**
 * Monthly generation is expensive (scans every active student), so results are
 * memoised briefly. Cron still runs it on the 1st; screens only pay the cost
 * once a minute at most.
 */
const DUES_TTL_MS = 60_000;
const duesCache = new Map<string, number>();

export type EnsureDuesOptions = {
  periodMonth?: string;
  studentId?: string;
  /** Pass the service-role client from cron so RLS does not block the run. */
  client?: DbClient;
};

async function ensureMonthlyDuesUncached(options: EnsureDuesOptions = {}) {
  const supabase = options.client ?? (await createClient());
  const periodMonth = (options.periodMonth ?? currentMonthStart()).slice(0, 7) + "-01";
  const today = todayInKarachi();

  let studentsQuery = supabase
    .from("students")
    .select("id, monthly_fee, discount, fee_due_day")
    .eq("is_archived", false)
    .eq("status", "active");
  if (options.studentId) studentsQuery = studentsQuery.eq("id", options.studentId);

  let existingQuery = supabase
    .from("fee_records")
    .select("id, student_id, status, due_date")
    .eq("period_month", periodMonth);
  if (options.studentId) existingQuery = existingQuery.eq("student_id", options.studentId);

  const [{ data: students, error: studentsError }, { data: existing, error: existingError }] = await Promise.all([
    studentsQuery,
    existingQuery,
  ]);

  if (studentsError || existingError) return { created: 0, updated: 0 };

  const existingByStudent = new Map<string, AnyRow>();
  for (const row of existing ?? []) {
    const r = row as AnyRow;
    existingByStudent.set(String(r.student_id), r);
  }

  const rows = (students ?? [])
    .map((row) => row as AnyRow)
    .filter((student) => !existingByStudent.has(String(student.id)))
    .filter((student) => Number(student.monthly_fee ?? 0) > 0)
    .map((student) => {
      const dueDay = Math.min(28, Math.max(1, Number(student.fee_due_day ?? 10) || 10));
      const dueDate = `${periodMonth.slice(0, 7)}-${String(dueDay).padStart(2, "0")}`;
      return {
        student_id: String(student.id),
        period_month: periodMonth,
        amount_due: Number(student.monthly_fee ?? 0),
        discount: Number(student.discount ?? 0),
        amount_paid: 0,
        due_date: dueDate,
        status: dueDate < today ? ("overdue" as const) : ("pending" as const),
      };
    });

  if (rows.length > 0) {
    const { error } = await supabase
      .from("fee_records")
      .upsert(rows, { onConflict: "student_id,period_month", ignoreDuplicates: true });
    if (error) return { created: 0, updated: 0 };
  }

  // Keep statuses honest after the due date passes.
  const overdueIds = (existing ?? [])
    .map((row) => row as AnyRow)
    .filter((r) => String(r.status) === "pending" && String(r.due_date) < today)
    .map((r) => String(r.id));
  if (overdueIds.length > 0) {
    await supabase.from("fee_records").update({ status: "overdue" }).in("id", overdueIds);
  }

  return { created: rows.length, updated: overdueIds.length };
}

/**
 * Create the current month's invoice for every active student that does not
 * have one yet, and move pending invoices past their due date to overdue.
 *
 * Safe to re-run (idempotent) due to unique (student_id, period_month).
 * Uses per-student fee_due_day (1-28), default 10.
 */
export async function ensureMonthlyDues(options: EnsureDuesOptions = {}) {
  const periodMonth = (options.periodMonth ?? currentMonthStart()).slice(0, 7) + "-01";
  const key = `${periodMonth}:${options.studentId ?? "*"}:${options.client ? "admin" : "user"}`;
  const now = Date.now();
  if ((duesCache.get(key) ?? 0) > now) return { created: 0, updated: 0 };
  const result = await ensureMonthlyDuesUncached({ ...options, periodMonth });
  duesCache.set(key, now + DUES_TTL_MS);
  return result;
}

export async function getFeeDashboard() {
  // Auto-generate this month's dues before reading the dashboard.
  await ensureMonthlyDues();
  const supabase = await createClient();
  const month = currentMonthStart();
  const today = todayInKarachi();

  const [{ data: monthRecords }, { data: payments }, { data: overdue }] = await Promise.all([
    supabase.from("fee_records").select("amount_due, discount, amount_paid, status").eq("period_month", month),
    supabase.from("payments").select("amount, method, paid_on").gte("paid_on", month).lte("paid_on", today),
    supabase.from("fee_records").select("id, student_id, period_month, amount_due, discount, amount_paid, due_date, status, student:students(id, full_name, student_number, phone)").in("status", ["pending", "partial", "overdue"]).order("due_date", { ascending: true }).limit(200),
  ]);

  const recs = (monthRecords ?? []) as AnyRow[];
  const expected = recs.reduce((s, r) => s + Number(r.amount_due ?? 0) - Number(r.discount ?? 0), 0);
  const collected = ((payments ?? []) as AnyRow[]).reduce((s, r) => s + Number(r.amount ?? 0), 0);
  const pending = recs.filter((r) => ["pending", "partial", "overdue"].includes(String(r.status))).reduce((s, r) => s + Math.max(0, Number(r.amount_due ?? 0) - Number(r.discount ?? 0) - Number(r.amount_paid ?? 0)), 0);
  const overdueAmount = ((overdue ?? []) as AnyRow[]).reduce((s, r) => s + Math.max(0, Number(r.amount_due ?? 0) - Number(r.discount ?? 0) - Number(r.amount_paid ?? 0)), 0);

  const defaulters = ((overdue ?? []) as AnyRow[]).map((r) => {
    const studentRaw = r.student;
    const student = (Array.isArray(studentRaw) ? studentRaw[0] : studentRaw) as AnyRow | null;
    const balance = Math.max(0, Number(r.amount_due) - Number(r.discount) - Number(r.amount_paid));
    const daysOverdue = Math.max(0, Math.floor((new Date(today).getTime() - new Date(String(r.due_date)).getTime()) / 86400000));
    return { ...r, student, balance, daysOverdue };
  });

  return {
    expected, collected, pending, overdueAmount,
    collectionRate: expected > 0 ? Math.round((collected / expected) * 100) : 0,
    defaulters,
    todayPayments: payments ?? [],
  };
}

export async function getStudentFeeRecords(studentId: string) {
  // Make sure the current month exists before listing pending records.
  await ensureMonthlyDues({ studentId });
  const supabase = await createClient();
  const [{ data: records }, { data: payments }] = await Promise.all([
    supabase.from("fee_records").select("*").eq("student_id", studentId).order("period_month", { ascending: true }),
    supabase.from("payments").select("*").eq("student_id", studentId).order("paid_on", { ascending: false }),
  ]);
  return { records: records ?? [], payments: payments ?? [] };
}

export async function getStudentsForCollection(q: string) {
  const supabase = await createClient();
  const like = `%${q.trim()}%`;
  const query = q.trim();
  const ors = [`full_name.ilike.${like}`, `phone.ilike.${like}`, `student_code.ilike.${like}`];
  if (/^\d+$/.test(query)) ors.push(`student_number.eq.${query}`);
  const { data } = await supabase
    .from("students")
    .select("id, full_name, student_number, phone, status, monthly_fee, discount")
    .eq("is_archived", false)
    .or(ors.join(","))
    .limit(20);
  return data ?? [];
}

export async function getFeeRecords(filters: { month?: string; status?: string; batch?: string } = {}) {
  const currentMonth = currentMonthStart().slice(0, 7);
  // Only auto-generate the current month. Opening a past/future month must be
  // read-only, otherwise viewing history created retroactive invoices.
  if (!filters.month || filters.month === currentMonth) {
    await ensureMonthlyDues();
  }
  const supabase = await createClient();
  let q = supabase
    .from("fee_records")
    .select("id, student_id, period_month, due_date, amount_due, discount, amount_paid, status, paid_at, student:students(id, full_name, student_number, phone, status)")
    .order("due_date", { ascending: true })
    .limit(300);
  if (filters.month) q = q.eq("period_month", `${filters.month}-01`);
  if (filters.status && filters.status !== "all") q = q.eq("status", filters.status);
  const { data } = await q;
  let rows = (data ?? []) as Array<Record<string, unknown>>;

  if (filters.batch) {
    const { data: bs } = await supabase.from("batch_students").select("student_id").eq("batch_id", filters.batch).eq("active", true);
    const ids = new Set((bs ?? []).map((r) => String((r as { student_id: string }).student_id)));
    rows = rows.filter((r) => ids.has(String(r.student_id)));
  }

  return rows.map((r) => {
    const student = (Array.isArray(r.student) ? r.student[0] : r.student) as Record<string, unknown> | null;
    const balance = Math.max(0, Number(r.amount_due ?? 0) - Number(r.discount ?? 0) - Number(r.amount_paid ?? 0));
    return { ...r, student, balance };
  });
}
