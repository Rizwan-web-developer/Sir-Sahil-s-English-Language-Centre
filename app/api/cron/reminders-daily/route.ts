import { NextResponse } from "next/server";

import { ensureMonthlyDues } from "@/lib/data/fees";
import { runDailyFeeReminders } from "@/lib/fees/reminders";

export const runtime = "nodejs";

function isAuthorized(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return process.env.NODE_ENV !== "production";
  const auth = req.headers.get("authorization") ?? "";
  return auth === `Bearer ${secret}`;
}

export async function GET(req: Request) {
  if (!isAuthorized(req)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const dues = await ensureMonthlyDues();
  const reminders = await runDailyFeeReminders();
  return NextResponse.json({ ok: true, dues, reminders });
}