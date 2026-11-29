import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { AccountPanel } from "@/components/account/account-panel";
import { getSessionProfile } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Change Password" };

export default async function ChangePasswordPage() {
  const session = await getSessionProfile();
  if (!session) redirect("/login");
  const { profile, email } = session;

  let displayId = email;
  let identifierLabel: string | undefined;
  if (profile.role === "student") {
    const supabase = await createClient();
    const { data: student } = await supabase
      .from("students")
      .select("cnic_or_bform, student_number")
      .eq("profile_id", profile.id)
      .eq("is_archived", false)
      .maybeSingle();
    displayId = student?.cnic_or_bform?.trim() || (student?.student_number ? String(student.student_number) : email);
    identifierLabel = "Login ID (CNIC / Student ID)";
  }

  return (
    <main className="min-h-dvh bg-background px-4 py-10">
      <div className="mx-auto max-w-4xl space-y-4">
        <div className="rounded-xl border border-gold/30 bg-gold/10 p-4 text-sm">
          <p className="font-medium">Password change required</p>
          <p className="text-muted-foreground">Please update your password before continuing.</p>
        </div>
        <AccountPanel
          name={profile.full_name}
          email={displayId}
          identifierLabel={identifierLabel}
          role={profile.role}
          avatarUrl={profile.avatar_url}
        />
      </div>
    </main>
  );
}
