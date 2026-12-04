import { NextResponse } from "next/server";

import { ensureMonthlyDues } from "@/lib/data/fees";
import { runDailyFeeReminders } from "@/lib/fees/reminders";
import { createAdminClient } from "@/lib/supabase/admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function isAuthorized(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return process.env.NODE_ENV !== "production";
  const auth = req.headers.get("authorization") ?? "";
  return auth === `Bearer ${secret}`;
}

export async function GET(req: Request) {
  if (!isAuthorized(req)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  try {
    // Cron runs without a user session, so use the service-role client.
    const supabase = createAdminClient();
    const dues = await ensureMonthlyDues({ client: supabase });
    const reminders = await runDailyFeeReminders(supabase);
    return NextResponse.json({ ok: true, dues, reminders });
  } catch (error) {
    return NextResponse.json(
      { ok: false, error: error instanceof Error ? error.message : "Reminder run failed." },
      { status: 500 },
    );
  }
}
