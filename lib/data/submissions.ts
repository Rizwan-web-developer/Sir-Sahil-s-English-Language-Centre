import "server-only";

import { createClient } from "@/lib/supabase/server";

export async function getOwnerSubmissions(filters?: { status?: string; batch?: string; q?: string }) {
  const status = filters?.status;
  const batch = filters?.batch?.trim();
  const q = filters?.q?.trim().toLowerCase();
  const supabase = await createClient();
  let query = supabase
    .from("submissions")
    .select(
      "id, status, marks, feedback, submitted_at, reviewed_at, video_key, file_name, file_mime, file_size, text_answer, is_late, student:students(id, full_name, student_code, photo_url, student_number), assignment:topic_assignments(id, title, max_marks, topic:topics(name, module:modules(name, level:levels(name, session_type))))",
    )
    .order("submitted_at", { ascending: false })
    .limit(200);
  if (status && status !== "all") query = query.eq("status", status);
  const { data, error } = await query;
  if (error) throw error;

  const rows = (data ?? []).map((r) => {
    const row = r as Record<string, unknown>;
    const student = (Array.isArray(row.student) ? row.student[0] : row.student) as Record<string, unknown> | null;
    const assignment = (Array.isArray(row.assignment) ? row.assignment[0] : row.assignment) as Record<string, unknown> | null;
    const topic = assignment ? ((Array.isArray(assignment.topic) ? assignment.topic[0] : assignment.topic) as Record<string, unknown> | null) : null;
    const mod = topic ? ((Array.isArray(topic.module) ? topic.module[0] : topic.module) as Record<string, unknown> | null) : null;
    const level = mod ? ((Array.isArray(mod.level) ? mod.level[0] : mod.level) as Record<string, unknown> | null) : null;
    return { ...row, student, assignment, topic, module: mod, level };
  }) as Array<Record<string, unknown>>;

  const studentIds = [...new Set(rows.map((r) => String((r.student as Record<string, unknown> | null)?.id ?? "")).filter(Boolean))];
  const batchesByStudent = new Map<string, Array<{ id: string; name: string }>>();
  if (studentIds.length > 0) {
    const { data: bsRows } = await supabase
      .from("batch_students")
      .select("student_id, batch:batches(id, name)")
      .in("student_id", studentIds)
      .eq("active", true);
    for (const r of bsRows ?? []) {
      const row = r as Record<string, unknown>;
      const sid = String(row.student_id);
      const b = Array.isArray(row.batch) ? row.batch[0] : row.batch;
      const batchRow = b as Record<string, unknown> | null;
      if (!batchRow?.id) continue;
      const list = batchesByStudent.get(sid) ?? [];
      if (!list.some((x) => x.id === String(batchRow.id))) list.push({ id: String(batchRow.id), name: String(batchRow.name) });
      batchesByStudent.set(sid, list);
    }
  }

  let filtered = rows.map((r) => {
    const sid = String((r.student as Record<string, unknown> | null)?.id ?? "");
    return { ...r, studentBatches: batchesByStudent.get(sid) ?? [] };
  });

  if (batch) {
    filtered = filtered.filter((r) => ((r.studentBatches as Array<{ id: string }>) ?? []).some((b) => b.id === batch));
  }
  if (q) {
    filtered = filtered.filter((r) => {
      const st = (r as Record<string, unknown>).student as Record<string, unknown> | null;
      const hay = `${String(st?.full_name ?? "")} ${String(st?.student_code ?? "")} ${String(st?.student_number ?? "")}`.toLowerCase();
      return hay.includes(q);
    });
  }

  return filtered;
}
