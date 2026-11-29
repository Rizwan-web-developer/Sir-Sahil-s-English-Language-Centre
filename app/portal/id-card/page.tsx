import type { Metadata } from "next";

import { PageHeader } from "@/components/shared/page-header";
import { StudentIdCard } from "@/components/students/id-card";
import { IdCardDownloadButton } from "@/components/students/id-card-download-button";
import { requireStudent } from "@/lib/auth/session";
import { getOwnStudent, getPortalBatch } from "@/lib/data/dashboard";
import { getSettings, settingString } from "@/lib/settings";

export const metadata: Metadata = { title: "My ID Card" };

export default async function PortalIdCardPage() {
  const { profile } = await requireStudent();
  const [student, settings] = await Promise.all([getOwnStudent(profile.id), getSettings()]);
  if (!student) return null;
  const batch = await getPortalBatch(student.id);

  return (
    <div className="space-y-5">
      <div className="print:hidden">
        <PageHeader
          eyebrow="Digital ID"
          title="My ID Card"
          description="Show this screen at reception for barcode attendance. You can also download it as PDF."
          actions={<IdCardDownloadButton />}
        />
      </div>
      <div className="rounded-2xl border bg-white p-4 dark:bg-slate-950 print:border-0 print:p-0 print:shadow-none">
        <StudentIdCard
          student={{
            full_name: student.full_name,
            student_code: student.student_code,
            student_number: student.student_number,
            photo_url: student.photo_url ?? profile.avatar_url,
            batch_name: batch?.name ?? "—",
            timing: batch?.start_time ? String(batch.start_time).slice(0, 5) : "—",
          }}
          instituteName={settingString(settings, "platform_name", "") || settingString(settings, "institute_name", "Sir Sahil's English Language Centre")}
          institutePhone={settingString(settings, "institute_phone", "")}
          instituteAddress={settingString(settings, "institute_address", "")}
          logoUrl={settingString(settings, "platform_logo_url", "") || settingString(settings, "institute_logo_url", "") || null}
        />
      </div>
      <p className="text-xs text-muted-foreground print:hidden">Tip: tap “Download PDF”, then choose “Save as PDF” in the print dialog.</p>
    </div>
  );
}
