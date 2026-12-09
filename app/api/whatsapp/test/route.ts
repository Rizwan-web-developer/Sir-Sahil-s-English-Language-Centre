import { NextResponse } from "next/server";

import { authorizeApi, canManageWhatsApp, WHATSAPP_MANAGER_EMAIL } from "@/lib/auth/session";
import { createAdminClient } from "@/lib/supabase/admin";
import { normalizePakistaniNumber } from "@/lib/whatsapp/number";
import { sendWhatsApp } from "@/lib/whatsapp/send";

export async function POST(req: Request) {
  const auth = await authorizeApi(["owner", "reception"]);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }
  if (!canManageWhatsApp(auth.session.email)) {
    return NextResponse.json({ error: `Only  can connect or disconnect WhatsApp.` }, { status: 403 });
  }

  const body = await req.json().catch(() => ({}));
  const number = normalizePakistaniNumber((body as { number?: string }).number);
  if (!number) return NextResponse.json({ error: "Invalid Pakistani WhatsApp number." }, { status: 400 });

  const message = "SELC test message: WhatsApp reminder system is configured correctly.";
  const provider = (process.env.WHATSAPP_PROVIDER ?? "log").toLowerCase();

  // `log` never reaches WhatsApp, so do not pretend the test was delivered.
  if (provider === "log") {
    return NextResponse.json(
      {
        error:
          "WHATSAPP_PROVIDER is 'log', so nothing was actually sent. Set it to 'worker' (VPS worker) or 'webhook' and try again.",
      },
      { status: 400 },
    );
  }

  // Direct providers answer immediately; the worker provider needs the queue.
  if (provider === "webhook") {
    const result = await sendWhatsApp(number, message);
    if (!result.ok) return NextResponse.json({ error: result.error }, { status: 400 });
    return NextResponse.json({ ok: true, message: "Test message sent." });
  }

  try {
    const supabase = createAdminClient();
    const { error } = await supabase.from("whatsapp_jobs").insert({
      recipient_number: number,
      message,
      status: "queued",
      attempts: 0,
      max_attempts: 2,
    });
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    return NextResponse.json({ ok: true, message: "Test message queued. The worker will send it shortly." });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Could not queue the test message." },
      { status: 500 },
    );
  }
}
