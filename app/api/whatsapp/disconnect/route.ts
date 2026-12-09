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
        { key: "whatsapp_status", value: "disconnected" },
        { key: "whatsapp_qr", value: null },
        { key: "whatsapp_queue_paused", value: true },
        { key: "whatsapp_last_error", value: null },
      ],
      { onConflict: "key" },
    );

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    invalidateSettingsCache();

    return NextResponse.json({
      ok: true,
      message: "WhatsApp disconnected. Click Connect and scan a new QR when ready.",
    });
  } catch (error) {
    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? error.message
            : "Could not disconnect WhatsApp. Check SUPABASE_SERVICE_ROLE_KEY.",
      },
      { status: 503 },
    );
  }
}
