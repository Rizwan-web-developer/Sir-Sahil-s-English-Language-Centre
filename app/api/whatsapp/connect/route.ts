import { NextResponse } from "next/server";

import { authorizeApi, canManageWhatsApp, WHATSAPP_MANAGER_EMAIL } from "@/lib/auth/session";
import { createAdminClient } from "@/lib/supabase/admin";
import { invalidateSettingsCache } from "@/lib/settings";

export async function POST() {
  const auth = await authorizeApi(["owner", "reception"]);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  try {
    const supabase = createAdminClient();
    const { error } = await supabase.from("settings").upsert(
      [
        { key: "whatsapp_status", value: "waiting_qr" },
        { key: "whatsapp_qr", value: null },
        { key: "whatsapp_queue_paused", value: false },
        { key: "whatsapp_last_error", value: null },
      ],
      { onConflict: "key" },
    );

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    // The settings reader is cached in memory for 60s; drop it so the card
    // shows the new state immediately.
    invalidateSettingsCache();

    return NextResponse.json({
      ok: true,
      message: "WhatsApp connect requested. Start the WhatsApp worker (PM2/VPS) to generate the QR.",
    });
  } catch (error) {
    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? error.message
            : "Could not start the WhatsApp connection. Check SUPABASE_SERVICE_ROLE_KEY.",
      },
      { status: 503 },
    );
  }
}
