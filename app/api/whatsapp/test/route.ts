import { NextResponse } from "next/server";

import { requireOwner } from "@/lib/auth/session";
import { normalizePakistaniNumber } from "@/lib/whatsapp/number";
import { sendWhatsApp } from "@/lib/whatsapp/send";

export async function POST(req: Request) {
  try { await requireOwner(); } catch { return NextResponse.json({ error: "Unauthorized" }, { status: 401 }); }
  const body = await req.json().catch(() => ({}));
  const number = normalizePakistaniNumber((body as { number?: string }).number);
  if (!number) return NextResponse.json({ error: "Invalid Pakistani WhatsApp number." }, { status: 400 });
  const result = await sendWhatsApp(number, "SELC test message: WhatsApp reminder system is configured.");
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: 400 });
  return NextResponse.json({ ok: true, message: "Test message sent." });
}