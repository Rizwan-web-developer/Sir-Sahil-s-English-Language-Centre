import "server-only";

import { cache } from "react";
import { redirect } from "next/navigation";

import { ROLE_HOME } from "@/lib/constants";
import { createClient } from "@/lib/supabase/server";
import type { Profile, SessionContext, UserRole } from "@/types/domain";

/**
 * Resolve the authenticated user + profile for the current request.
 * Memoised per render pass with React's cache.
 */
export const getSessionProfile = cache(async (): Promise<SessionContext | null> => {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) return null;

  const { data: profile } = await supabase
    .from("profiles")
    .select("id, full_name, role, phone, avatar_url, is_active, must_change_password, default_panel, created_at, updated_at")
    .eq("id", user.id)
    .maybeSingle();

  if (!profile) return null;

  return {
    profile: profile as Profile,
    email: user.email ?? "",
  };
});

/** Require any authenticated, active profile. */
export async function requireSession(): Promise<SessionContext> {
  const session = await getSessionProfile();

  if (!session) {
    redirect("/login");
  }

  if (!session.profile.is_active) {
    redirect("/login?error=inactive");
  }

  if (session.profile.must_change_password) {
    redirect("/change-password");
  }

  return session;
}

/**
 * Require one of the allowed roles. If the user is signed in but in the wrong
 * area, send them to their own home instead of showing a dead end.
 */
export async function requireRole(allowed: UserRole[]): Promise<SessionContext> {
  const session = await requireSession();

  if (!allowed.includes(session.profile.role)) {
    redirect(ROLE_HOME[session.profile.role]);
  }

  return session;
}

/** Staff = the owner (full access) and reception. */
export async function requireStaff(): Promise<SessionContext> {
  return requireRole(["owner", "reception"]);
}

export async function requireOwner(): Promise<SessionContext> {
  return requireRole(["owner"]);
}

export async function requireStudent(): Promise<SessionContext> {
  return requireRole(["student"]);
}

const ROLE_LABEL: Record<UserRole, string> = {
  owner: "the owner",
  reception: "reception staff",
  student: "students",
};

// WhatsApp connect/disconnect is restricted to this specific account (per ops).
export const WHATSAPP_MANAGER_EMAIL = "owner@gmail.com";

export function canManageWhatsApp(email: string | null | undefined): boolean {
  return (email ?? "").trim().toLowerCase() === WHATSAPP_MANAGER_EMAIL;
}

export type ApiAuthorization =
  | { ok: true; session: SessionContext }
  | { ok: false; status: 401 | 403; error: string };

/**
 * Non-redirecting authorisation for Route Handlers / JSON APIs.
 *
 * `requireRole()` uses `redirect()`, which throws `NEXT_REDIRECT`. Calling it
 * inside a `try { ... } catch { return 401 }` block turns a legitimate
 * redirect (or a wrong-role visit) into a misleading "Unauthorized" response.
 * API routes must use this helper instead so they can return a correct
 * 401 (not signed in) or 403 (signed in, wrong role) with a readable message.
 */
export async function authorizeApi(allowed: UserRole[]): Promise<ApiAuthorization> {
  const session = await getSessionProfile();

  if (!session) {
    return { ok: false, status: 401, error: "Your session has expired. Please sign in again." };
  }

  if (!session.profile.is_active) {
    return { ok: false, status: 403, error: "Your account is inactive. Please contact the owner." };
  }

  if (session.profile.must_change_password) {
    return { ok: false, status: 403, error: "Please change your password before continuing." };
  }

  if (!allowed.includes(session.profile.role)) {
    const allowedLabel = allowed.map((role) => ROLE_LABEL[role]).join(" or ");
    return { ok: false, status: 403, error: `This action is restricted to ${allowedLabel}.` };
  }

  return { ok: true, session };
}
