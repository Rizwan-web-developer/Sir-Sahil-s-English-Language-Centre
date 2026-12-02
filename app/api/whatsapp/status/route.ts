import { NextResponse } from "next/server";

import { getSessionProfile } from "@/lib/auth/session";
import { getSettings } from "@/lib/settings";

export async function GET() {
  const session = await getSessionProfile();
  if (!session || !["owner", "reception"].includes(session.profile.role)) {
    return NextResponse.json({ status: "disconnected", error: "Unauthorized" }, { status: 401 });
  }
  const settings = await getSettings();
  const status = typeof settings.whatsapp_status === "string" ? settings.whatsapp_status : "disconnected";
  const qr = typeof settings.whatsapp_qr === "string" ? settings.whatsapp_qr : null;
  return NextResponse.json({ status, qr });
}