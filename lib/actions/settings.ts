"use server";

import { revalidatePath } from "next/cache";

import { requireStaff } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { invalidateSettingsCache } from "@/lib/settings";

type Result = { ok: true; message?: string } | { ok: false; error: string };

export async function updateSettingsAction(values: Record<string, string>): Promise<Result> {
  await requireStaff();
  const supabase = await createClient();
  const rows = Object.entries(values).map(([key, value]) => ({ key, value }));
  const { error } = await supabase.from("settings").upsert(rows, { onConflict: "key" });
  if (error) return { ok: false, error: error.message };
  invalidateSettingsCache();
  revalidatePath("/admin/settings");
  return { ok: true, message: "Settings saved." };
}
