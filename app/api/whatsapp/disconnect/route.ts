import { NextResponse } from "next/server";

import { requireOwner } from "@/lib/auth/session";
import { createAdminClient } from "@/lib/supabase/admin";

export async function POST() {
  try { await requireOwner(); } catch { return NextResponse.json({ error: "Unauthorized" }, { status: 401 }); }
  const supabase = createAdminClient();
  await supabase.from("settings").upsert([
    { key: "whatsapp_status", value: "disconnected" },
    { key: "whatsapp_qr", value: null },
    { key: "whatsapp_queue_paused", value: true },
  ], { onConflict: "key" });
  return NextResponse.json({ ok: true, message: "WhatsApp disconnected. Re-link when ready." });
}