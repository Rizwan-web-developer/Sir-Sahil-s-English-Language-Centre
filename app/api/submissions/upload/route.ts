import { NextResponse } from "next/server";

import { authorizeApi } from "@/lib/auth/session";
import { getOwnStudent } from "@/lib/data/dashboard";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

export const runtime = "nodejs";

const MAX_FILE_BYTES = 4 * 1024 * 1024;
const ALLOWED_MIME = new Set([
  "application/pdf",
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/heic",
  "image/heif",
  "text/plain",
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.ms-powerpoint",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  "application/vnd.ms-excel",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "video/mp4",
  "video/quicktime",
  "video/webm",
]);

function isAllowedMime(mime: string) {
  return ALLOWED_MIME.has(mime) || mime.startsWith("image/") || mime === "application/pdf";
}

export async function POST(req: Request) {
  try {
    const auth = await authorizeApi(["student"]);
    if (!auth.ok) return NextResponse.json({ ok: false, error: auth.error }, { status: auth.status });
    const session = auth.session;

    const student = await getOwnStudent(session.profile.id);
    if (!student) return NextResponse.json({ ok: false, error: "Student record not found." }, { status: 404 });

    const form = await req.formData();
    const assignmentId = String(form.get("assignment_id") ?? "");
    const textAnswer = String(form.get("text_answer") ?? "").trim() || null;
    const file = form.get("file");

    if (!assignmentId) return NextResponse.json({ ok: false, error: "Assignment is required." }, { status: 400 });
    if (!(file instanceof File)) return NextResponse.json({ ok: false, error: "Choose a file to upload." }, { status: 400 });
    if (file.size <= 0) return NextResponse.json({ ok: false, error: "File is empty." }, { status: 400 });
    if (file.size > MAX_FILE_BYTES) {
      return NextResponse.json({ ok: false, error: "File must be 4 MB or smaller. Please compress the file and try again." }, { status: 400 });
    }

    const mime = file.type || "application/octet-stream";
    if (!isAllowedMime(mime)) {
      return NextResponse.json({ ok: false, error: "File type not allowed. Use PDF, image, document, or a small video." }, { status: 400 });
    }

    const supabase = await createClient();
    const { data: existing } = await supabase
      .from("submissions")
      .select("id, status, due_at")
      .eq("student_id", student.id)
      .eq("assignment_id", assignmentId)
      .maybeSingle();

    if (existing && String((existing as Record<string, unknown>).status) === "reviewed") {
      return NextResponse.json({ ok: false, error: "This submission has already been reviewed." }, { status: 400 });
    }
    if (existing && String((existing as Record<string, unknown>).status) === "failed") {
      return NextResponse.json({ ok: false, error: "Deadline passed. This assignment is marked failed." }, { status: 400 });
    }
    const dueAt = (existing as Record<string, unknown> | null)?.due_at;
    if (dueAt && new Date(String(dueAt)).getTime() < Date.now()) {
      await supabase.from("submissions").update({ status: "failed" }).eq("id", String((existing as Record<string, unknown>).id));
      return NextResponse.json({ ok: false, error: "Deadline passed. This assignment is marked failed." }, { status: 400 });
    }

    const bytes = Buffer.from(await file.arrayBuffer());
    const fileData = bytes.toString("base64");
    const safeName = (file.name || "submission").replace(/[^\w.\-() ]+/g, "_").slice(0, 180);

    const payload = {
      student_id: student.id,
      assignment_id: assignmentId,
      file_name: safeName,
      file_mime: mime,
      file_size: file.size,
      file_data: fileData,
      video_key: null,
      video_url: null,
      text_answer: textAnswer,
      status: "submitted" as const,
      submitted_at: new Date().toISOString(),
      reviewed_at: null,
      reviewed_by: null,
    };

    const query = existing
      ? supabase.from("submissions").update(payload).eq("id", String((existing as Record<string, unknown>).id)).select("id").single()
      : supabase.from("submissions").insert(payload).select("id").single();

    const { data: saved, error } = await query;
    if (error || !saved) return NextResponse.json({ ok: false, error: error?.message ?? "Could not save submission." }, { status: 500 });

    try {
      const admin = createAdminClient();
      const [{ data: owners }, { data: assignment }] = await Promise.all([
        admin.from("profiles").select("id").eq("role", "owner").eq("is_active", true),
        admin.from("topic_assignments").select("title").eq("id", assignmentId).maybeSingle(),
      ]);
      const title = (assignment as Record<string, unknown> | null)?.title ?? "Assignment";
      const rows = (owners ?? []).map((o) => ({
        user_id: (o as Record<string, unknown>).id,
        title: "New assignment submission",
        body: `${student.full_name} submitted "${String(title)}".`,
        type: "assignment_submission",
        link: "/owner/assignments?status=submitted",
      }));
      if (rows.length) await admin.from("notifications").insert(rows);
    } catch {
      // Notification failure should not block submission.
    }

    return NextResponse.json({ ok: true, id: String((saved as Record<string, unknown>).id), message: "Assignment submitted." });
  } catch (e) {
    return NextResponse.json({ ok: false, error: e instanceof Error ? e.message : "Upload failed." }, { status: 500 });
  }
}
