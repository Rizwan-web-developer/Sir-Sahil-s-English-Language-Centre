import type { Metadata } from "next";

import { AccountPanel } from "@/components/account/account-panel";
import { ProfileChangeRequest } from "@/components/portal/profile-change-request";
import { PageHeader } from "@/components/shared/page-header";
import { requireStudent } from "@/lib/auth/session";
import { t } from "@/lib/i18n";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Account" };

export default async function PortalAccountPage() {
  const { profile, email } = await requireStudent();
  const supabase = await createClient();
  const { data: student } = await supabase
    .from("students")
    .select("cnic_or_bform, student_number")
    .eq("profile_id", profile.id)
    .eq("is_archived", false)
    .maybeSingle();

  const loginId = student?.cnic_or_bform?.trim() || (student?.student_number ? String(student.student_number) : email);

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow={t.nav.portalGroup}
        title={t.account.title}
        description={t.account.subtitle}
      />
      <AccountPanel
        name={profile.full_name}
        email={loginId}
        identifierLabel="Login ID (CNIC / Student ID)"
        role={profile.role}
        avatarUrl={profile.avatar_url}
      />
      <ProfileChangeRequest />
    </div>
  );
}
