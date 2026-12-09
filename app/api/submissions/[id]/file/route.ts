import { NextResponse } from "next/server";

import { getSessionProfile } from "@/lib/auth/session";
import { getOwnStudent } from "@/lib/data/dashboard";
import { createAdminClient } from "@/lib/supabase/admin";

export const runtime = "nodejs";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(req: Request, { params }: Ctx) {
  const session = await getSessionProfile();
  if (!session || !session.profile.is_active) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { id } = await params;
  if (!id) return NextResponse.json({ error: "Missing id" }, { status: 400 });

  const admin = createAdminClient();
  const { data, error } = await admin
    .from("submissions")
    .select("id, student_id, file_name, file_mime, file_size, file_data, video_key")
    .eq("id", id)
    .maybeSingle();

  if (error || !data) return NextResponse.json({ error: "File not found" }, { status: 404 });
  const row = data as Record<string, unknown>;

  const role = session.profile.role;
  if (role === "student") {
    const student = await getOwnStudent(session.profile.id);
    if (!student || String(row.student_id) !== student.id) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
  } else if (role !== "owner") {
    // Reception is hard-blocked from assignment submissions per the product
    // brief; this route bypasses RLS via the service role, so enforce it here.
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const fileData = row.file_data as string | null;
  const fileName = (row.file_name as string | null) || "submission";
  const fileMime = (row.file_mime as string | null) || "application/octet-stream";

  if (!fileData) {
    return new NextResponse("This submission has no stored file. Legacy external files are no longer available.", {
      status: 404,
      headers: { "Content-Type": "text/plain; charset=utf-8" },
    });
  }

  const bytes = Buffer.from(fileData, "base64");
  const download = new URL(req.url).searchParams.get("download") === "1";
  const disposition = `${download ? "attachment" : "inline"}; filename*=UTF-8''${encodeURIComponent(fileName)}`;

  return new Response(bytes, {
    headers: {
      "Content-Type": fileMime,
      "Content-Length": String(bytes.byteLength),
      "Content-Disposition": disposition,
      "Cache-Control": "private, max-age=60",
    },
  });
}
