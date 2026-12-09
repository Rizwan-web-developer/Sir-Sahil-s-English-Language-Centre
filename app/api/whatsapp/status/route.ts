import { NextResponse } from "next/server";

import { authorizeApi, canManageWhatsApp, WHATSAPP_MANAGER_EMAIL } from "@/lib/auth/session";
import { getSettingsFresh } from "@/lib/settings";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

const WORKER_ONLINE_WINDOW_MS = 90_000;

export async function GET() {
  const auth = await authorizeApi(["owner", "reception"]);
  if (!auth.ok) {
    return NextResponse.json({ status: "disconnected", error: auth.error }, { status: auth.status });
  }

  // Bypass the 60s settings cache so the card reflects connect/disconnect and
  // worker heartbeats without a delay.
  const settings = await getSettingsFresh();

  const status = typeof settings.whatsapp_status === "string" ? settings.whatsapp_status : "disconnected";
  const qr = typeof settings.whatsapp_qr === "string" ? settings.whatsapp_qr : null;
  const paused = Boolean(settings.whatsapp_queue_paused);
  const lastError = typeof settings.whatsapp_last_error === "string" ? settings.whatsapp_last_error : null;
  const seenAt = typeof settings.whatsapp_worker_seen === "string" ? settings.whatsapp_worker_seen : null;
  const workerOnline = seenAt ? Date.now() - new Date(seenAt).getTime() < WORKER_ONLINE_WINDOW_MS : false;

  let queue = { queued: 0, sentToday: 0, failed: 0 };
  try {
    const supabase = createAdminClient();
    const today = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Karachi",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date());

    const [queued, sent, failed] = await Promise.all([
      supabase.from("whatsapp_jobs").select("id", { count: "exact", head: true }).in("status", ["queued", "sending"]),
      supabase
        .from("reminder_log")
        .select("id", { count: "exact", head: true })
        .eq("status", "sent")
        .gte("sent_at", `${today}T00:00:00+05:00`)
        .lte("sent_at", `${today}T23:59:59.999+05:00`),
      supabase.from("whatsapp_jobs").select("id", { count: "exact", head: true }).eq("status", "failed"),
    ]);
    queue = { queued: queued.count ?? 0, sentToday: sent.count ?? 0, failed: failed.count ?? 0 };
  } catch {
    // Service key not configured — queue stats are optional.
  }

  return NextResponse.json({
    status,
    qr,
    paused,
    lastError,
    workerOnline,
    seenAt,
    queue,
    canManage: canManageWhatsApp(auth.session.email),
    message: workerOnline ? undefined : "WhatsApp worker is not running. Start it on the VPS: pm2 start ecosystem.config.cjs",
  });
}
