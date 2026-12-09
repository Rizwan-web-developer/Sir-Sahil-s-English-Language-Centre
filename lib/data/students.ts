import "server-only";

import { ensureMonthlyDues } from "@/lib/data/fees";
import { createClient } from "@/lib/supabase/server";
import type { Student, StudentStatus } from "@/types/domain";

export type StudentListFilters = {
  q?: string;
  status?: StudentStatus | "all";
  batch?: string;
  page?: number;
  pageSize?: number;
};

export type StudentListRow = Student & {
  batches: Array<{ id: string; name: string }>;
  attendancePercent: number | null;
  feeStatus: "paid" | "partial" | "pending" | "overdue" | "waived" | "none";
};

export type StudentListResult = {
  rows: StudentListRow[];
  total: number;
  page: number;
  pageSize: number;
};

function first<T>(value: T | T[] | null | undefined): T | null {
  if (!value) return null;
  return Array.isArray(value) ? (value[0] ?? null) : value;
}

/**
 * Strip characters that break PostgREST's `or()` logic tree (commas,
 * parentheses, quotes) plus LIKE wildcards we add ourselves.
 */
function sanitizeSearchTerm(value: string) {
  return value
    .replace(/[,()"\\*%_]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Ways the same Pakistani number can be typed or stored:
 * +923492354826, 923492354826, 03492354826, 3492354826.
 * Four digits are enough for a partial number search.
 */
function phoneVariants(value: string) {
  const digits = value.replace(/\D/g, "");
  if (digits.length < 4) return [];
  const variants = new Set<string>([digits]);
  if (digits.startsWith("92")) variants.add(digits.slice(2));
  if (digits.startsWith("0")) variants.add(digits.slice(1));
  if (digits.length > 10) variants.add(digits.slice(-10));
  return [...variants].filter((v) => v.length >= 4);
}

/**
 * Exact identity lookup for "Student ID" style searches: `4` or `SELC-0004`.
 * Returns the student id when the query is an exact ID, otherwise null so the
 * caller can fall back to a fuzzy name search.
 */
async function findStudentByExactId(
  supabase: Awaited<ReturnType<typeof createClient>>,
  q: string,
): Promise<string | null> {
  const numericId = /^\d{1,6}$/.test(q) ? Number(q) : null;
  const code = /^selc-\d+$/i.test(q) ? q : null;
  if (numericId === null && !code) return null;

  let lookup = supabase.from("students").select("id").eq("is_archived", false);
  lookup = numericId !== null
    ? lookup.eq("student_number", numericId)
    : lookup.ilike("student_code", code as string);

  const { data } = await lookup.limit(1).maybeSingle();
  return data?.id ? String(data.id) : null;
}

export async function getStudentsList(
  filters: StudentListFilters,
): Promise<StudentListResult> {
  // Keep each student's fee status current without a manual generate step.
  await ensureMonthlyDues();
  const supabase = await createClient();
  const page = Math.max(1, filters.page ?? 1);
  const pageSize = Math.min(50, Math.max(1, filters.pageSize ?? 20));
  const from = (page - 1) * pageSize;
  const to = from + pageSize - 1;
  const q = (filters.q ?? "").trim();
  const exactId = q ? await findStudentByExactId(supabase, q) : null;

  let query = supabase
    .from("students")
    .select("*", { count: "exact" })
    .eq("is_archived", false)
    .order("created_at", { ascending: false });

  if (exactId) {
    // Typing a Student ID returns exactly that student — not every record
    // whose phone number happens to contain the same digits.
    query = query.eq("id", exactId);
  } else {
    if (q) {
      // Fuzzy search: every word must match at least one field, so
      // "abdul latif" matches the guardian name and "rizwan 3492" the phone.
      const terms = q.split(" ").map(sanitizeSearchTerm).filter(Boolean).slice(0, 4);
      for (const term of terms) {
        const parts = [
          `full_name.ilike."%${term}%"`,
          `father_name.ilike."%${term}%"`,
          `student_code.ilike."%${term}%"`,
          `cnic_or_bform.ilike."%${term}%"`,
        ];
        for (const variant of phoneVariants(term)) {
          parts.push(`phone.ilike."%${variant}%"`, `whatsapp.ilike."%${variant}%"`);
        }
        query = query.or(parts.join(","));
      }
    }

    // These filters must be applied in SQL, before pagination, otherwise the
    // page can be short/empty and `total` is wrong.
    if (filters.status && filters.status !== "all") {
      query = query.eq("status", filters.status);
    }

    if (filters.batch && filters.batch !== "all") {
      const { data: batchRows } = await supabase
        .from("batch_students")
        .select("student_id")
        .eq("batch_id", filters.batch)
        .eq("active", true);
      const batchStudentIds = Array.from(new Set((batchRows ?? []).map((row) => String((row as { student_id: string }).student_id))));
      if (batchStudentIds.length === 0) {
        return { rows: [], total: 0, page, pageSize };
      }
      query = query.in("id", batchStudentIds);
    }
  }

  const { data, count, error } = await query.range(from, to);
  if (error) throw error;
  const students = (data ?? []) as Student[];
  const ids = students.map((s) => s.id);

  if (ids.length === 0) {
    return { rows: [], total: count ?? 0, page, pageSize };
  }

  const [batchRows, attendanceRows, feeRows] = await Promise.all([
    supabase
      .from("batch_students")
      .select("student_id, active, batch:batches(id, name)")
      .in("student_id", ids)
      .eq("active", true),
    supabase
      .from("attendance")
      .select("student_id, status")
      .in("student_id", ids),
    supabase
      .from("fee_records")
      .select("student_id, status, due_date")
      .in("student_id", ids)
      .order("due_date", { ascending: false }),
  ]);

  const batchesByStudent = new Map<string, Array<{ id: string; name: string }>>();
  for (const row of batchRows.data ?? []) {
    const r = row as Record<string, unknown>;
    const batch = first(r.batch as { id?: string; name?: string } | null);
    const studentId = String(r.student_id);
    if (!batch?.id) continue;
    const list = batchesByStudent.get(studentId) ?? [];
    if (!list.some((b) => b.id === batch.id)) list.push({ id: String(batch.id), name: String(batch.name) });
    batchesByStudent.set(studentId, list);
  }

  const attendanceByStudent = new Map<string, { present: number; total: number }>();
  for (const row of attendanceRows.data ?? []) {
    const studentId = String(row.student_id);
    const stat = attendanceByStudent.get(studentId) ?? { present: 0, total: 0 };
    stat.total += 1;
    if (row.status === "present" || row.status === "late") stat.present += 1;
    attendanceByStudent.set(studentId, stat);
  }

  const feeByStudent = new Map<string, StudentListRow["feeStatus"]>();
  for (const row of feeRows.data ?? []) {
    const studentId = String(row.student_id);
    if (feeByStudent.has(studentId)) continue; // newest first due to order
    const status = String(row.status) as StudentListRow["feeStatus"];
    feeByStudent.set(studentId, status === "pending" || status === "partial" || status === "paid" || status === "overdue" || status === "waived" ? status : "none");
  }

  const rows = students.map((student) => {
    const att = attendanceByStudent.get(student.id);
    return {
      ...student,
      batches: batchesByStudent.get(student.id) ?? [],
      attendancePercent: att && att.total > 0 ? Math.round((att.present / att.total) * 100) : null,
      feeStatus: feeByStudent.get(student.id) ?? "none",
    };
  });

  return { rows, total: count ?? 0, page, pageSize };
}

export async function getStudentById(id: string) {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("students")
    .select("*")
    .eq("id", id)
    .maybeSingle();
  if (error) throw error;
  return (data as Student | null) ?? null;
}

export async function getStudentDetail(id: string) {
  await ensureMonthlyDues({ studentId: id });
  const supabase = await createClient();
  const [studentRes, batchesRes, attendanceRes, feesRes, paymentsRes, levelsRes, credRes] = await Promise.all([
    supabase.from("students").select("*").eq("id", id).maybeSingle(),
    supabase.from("batch_students").select("id, batch_id, joined_on, left_on, active, batch:batches(id, name, class_type, start_time, status, course_level_id)").eq("student_id", id).order("joined_on", { ascending: false }),
    supabase.from("attendance").select("*").eq("student_id", id).order("date", { ascending: false }).limit(100),
    supabase.from("fee_records").select("*").eq("student_id", id).order("period_month", { ascending: false }),
    supabase.from("payments").select("*").eq("student_id", id).order("paid_on", { ascending: false }).limit(100),
    supabase.from("levels").select("id, name"),
    supabase.from("student_credentials").select("login_password, updated_at").eq("student_id", id).maybeSingle(),
  ]);

  if (studentRes.error) throw studentRes.error;
  const student = (studentRes.data as Student | null) ?? null;
  if (!student) return null;

  const levelsById = new Map<string, string>();
  for (const level of levelsRes.data ?? []) levelsById.set(String(level.id), String(level.name));

  return {
    student,
    batchEnrollments: (batchesRes.data ?? []).map((row) => {
      const r = row as Record<string, unknown>;
      const batch = first<Record<string, unknown>>(r.batch as Record<string, unknown> | null);
      const courseName = batch?.course_level_id ? levelsById.get(String(batch.course_level_id)) ?? null : null;
      return {
        id: String(r.id),
        batch_id: String(r.batch_id),
        joined_on: String(r.joined_on),
        left_on: (r.left_on as string | null) ?? null,
        active: Boolean(r.active),
        batch: batch ? { ...batch, course_name: courseName } : null,
      };
    }),
    attendance: attendanceRes.data ?? [],
    feeRecords: feesRes.data ?? [],
    payments: paymentsRes.data ?? [],
    loginCredential: credRes.data
      ? { password: String((credRes.data as { login_password: string }).login_password), updatedAt: String((credRes.data as { updated_at: string }).updated_at) }
      : null,
  };
}

export async function getBatchOptions() {
  const supabase = await createClient();
  const { data } = await supabase
    .from("batches")
    .select("id, name, status, class_type")
    .order("start_time", { ascending: true });
  return (data ?? []) as Array<{ id: string; name: string; status: string; class_type: string }>;
}
