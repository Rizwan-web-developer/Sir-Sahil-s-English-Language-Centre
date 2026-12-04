"use server";

import { redirect } from "next/navigation";

import { requireSession } from "@/lib/auth/session";
import { ERROR_CODES, ROLE_HOME } from "@/lib/constants";
import { t } from "@/lib/i18n";
import { createClient } from "@/lib/supabase/server";
import {
  changePasswordSchema,
  loginSchema,
  type ChangePasswordInput,
  type LoginInput,
} from "@/lib/validation/auth";
import type { UserRole } from "@/types/domain";

export type LoginResult = { error: string } | undefined;
export type ChangePasswordResult =
  | { error: string; fieldErrors?: Record<string, string> }
  | { success: string }
  | undefined;

/**
 * Sign in staff with email or students with student code / phone.
 * Students are mapped to their generated `<code>@selc.local` auth email.
 */
const LOGIN_TIMEOUT_MS = 15_000;

async function withTimeout<T>(promise: PromiseLike<T>, ms: number, label: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      Promise.resolve(promise),
      new Promise<T>((_, reject) => {
        timer = setTimeout(() => reject(new Error(label)), ms);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function isBadCredentials(message: string) {
  const m = message.toLowerCase();
  return m.includes("invalid login") || m.includes("invalid credentials") || m.includes("invalid grant");
}

export async function loginAction(input: LoginInput): Promise<LoginResult> {
  const parsed = loginSchema.safeParse(input);

  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? t.auth.loginFailed };
  }

  const { identifier, password } = parsed.data;

  // Fail with a readable message instead of crashing the error boundary when
  // the project keys are missing (e.g. a fresh deployment).
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!supabaseUrl || !supabaseAnonKey) {
    return {
      error:
        "Login is not configured yet. Set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY in .env.local.",
    };
  }
  const supabaseHost = (() => {
    try {
      return new URL(supabaseUrl).host;
    } catch {
      return supabaseUrl;
    }
  })();

  const supabase = await createClient();

  let email = identifier.trim();

  if (!email.includes("@")) {
    try {
      const { data: resolved, error: resolveError } = await withTimeout(
        supabase.rpc("resolve_login_email", { identifier }),
        LOGIN_TIMEOUT_MS,
        "Login service timed out. Check your Supabase connection and .env keys.",
      );

      if (resolveError) {
        console.error("[login] resolve_login_email failed:", resolveError.message);
        return {
          error: `Could not verify the student account (${resolveError.message}). Check Supabase URL/keys (current host: ${supabaseHost}).`,
        };
      }
      if (!resolved) {
        return { error: ERROR_CODES.invalidCredentials };
      }

      email = String(resolved);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Login service unavailable.";
      console.error("[login] resolve step failed:", message);
      return { error: `${message} (Supabase host: ${supabaseHost})` };
    }
  }

  try {
    const { data: authData, error: authError } = await withTimeout(
      supabase.auth.signInWithPassword({
        email: email.toLowerCase(),
        password,
      }),
      LOGIN_TIMEOUT_MS,
      "Sign-in timed out. Check NEXT_PUBLIC_SUPABASE_URL / ANON_KEY and your internet connection.",
    );

    if (authError || !authData.user) {
      const message = authError?.message ?? "Sign-in failed.";
      if (isBadCredentials(message)) {
        return { error: ERROR_CODES.invalidCredentials };
      }
      console.error("[login] auth failed:", message);
      return { error: `Could not sign in: ${message} (Supabase host: ${supabaseHost})` };
    }

    const { data: profile } = await supabase
      .from("profiles")
      .select("role, is_active, default_panel")
      .eq("id", authData.user.id)
      .maybeSingle();

    if (!profile) {
      await supabase.auth.signOut();
      return { error: ERROR_CODES.missingProfile };
    }

    if (!profile.is_active) {
      await supabase.auth.signOut();
      return { error: ERROR_CODES.inactive };
    }

    redirect(ROLE_HOME[profile.role as UserRole]);
  } catch (error) {
    // `redirect()` throws a special Next.js error; rethrow it.
    if (error && typeof error === "object" && "digest" in error) {
      const digest = String((error as { digest?: unknown }).digest ?? "");
      if (digest.startsWith("NEXT_REDIRECT")) throw error;
    }
    const message = error instanceof Error ? error.message : "Sign-in failed.";
    console.error("[login] failed:", message);
    return { error: `${message} (Supabase host: ${supabaseHost})` };
  }
}

export async function logoutAction(): Promise<void> {
  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect("/login");
}

/**
 * Change the signed-in user's password. Re-authenticates first so a stolen
 * device cannot silently lock the real owner out.
 */
export async function changePasswordAction(
  input: ChangePasswordInput,
): Promise<ChangePasswordResult> {
  const session = await requireSession();
  const parsed = changePasswordSchema.safeParse(input);

  if (!parsed.success) {
    const fieldErrors: Record<string, string> = {};
    for (const issue of parsed.error.issues) {
      const key = issue.path[0];
      if (typeof key === "string" && !fieldErrors[key]) {
        fieldErrors[key] = issue.message;
      }
    }
    return { error: parsed.error.issues[0]?.message ?? t.account.tooShort, fieldErrors };
  }

  const supabase = await createClient();

  const { error: reauthError } = await supabase.auth.signInWithPassword({
    email: session.email,
    password: parsed.data.currentPassword,
  });

  if (reauthError) {
    return {
      error: t.account.wrongCurrent,
      fieldErrors: { currentPassword: t.account.wrongCurrent },
    };
  }

  const { error: updateError } = await supabase.auth.updateUser({
    password: parsed.data.newPassword,
  });

  if (updateError) {
    return { error: updateError.message };
  }

  await supabase.from("profiles").update({ must_change_password: false }).eq("id", session.profile.id);

  return { success: t.account.success };
}
