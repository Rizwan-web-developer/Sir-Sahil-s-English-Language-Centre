import "server-only";

import { cache } from "react";

import { DEFAULT_SETTINGS } from "@/lib/constants";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

export type SettingsMap = Record<string, unknown>;

let settingsCache: { data: SettingsMap; expiresAt: number } | null = null;
const SETTINGS_TTL_MS = 60_000;

async function loadSettings(): Promise<SettingsMap> {
  const now = Date.now();
  if (settingsCache && settingsCache.expiresAt > now) return settingsCache.data;

  const merged: SettingsMap = { ...DEFAULT_SETTINGS };
  try {
    let supabase;
    try {
      supabase = createAdminClient();
    } catch {
      supabase = await createClient();
    }
    const { data } = await supabase.from("settings").select("key, value");
    for (const row of data ?? []) {
      if (row?.key) merged[row.key as string] = row.value;
    }
  } catch {
    // Supabase might not be configured yet; defaults keep the UI usable.
  }

  settingsCache = { data: merged, expiresAt: now + SETTINGS_TTL_MS };
  return merged;
}

/**
 * Read institute settings, merged over safe defaults.
 * Cached per request and in memory for 60s to reduce DB load.
 */
export const getSettings = cache(async (): Promise<SettingsMap> => loadSettings());

export function settingString(
  settings: SettingsMap,
  key: string,
  fallback = "",
): string {
  const value = settings[key];
  return typeof value === "string" ? value : fallback;
}

export function settingNumber(
  settings: SettingsMap,
  key: string,
  fallback = 0,
): number {
  const value = settings[key];
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}
