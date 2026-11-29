import type { Metadata } from "next";

import { PageHeader } from "@/components/shared/page-header";
import { SubmissionReview } from "@/components/owner/submission-review";
import { requireOwner } from "@/lib/auth/session";
import { getOwnerSubmissions } from "@/lib/data/submissions";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Assignments" };

export default async function OwnerAssignmentsPage({ searchParams }: { searchParams: Promise<{ status?: string; batch?: string; q?: string }> }) {
  await requireOwner();
  const sp = await searchParams;
  const status = sp.status ?? "all";
  const batch = sp.batch ?? "";
  const q = sp.q ?? "";
  const supabase = await createClient();
  const [{ data: batches }, submissions] = await Promise.all([
    supabase.from("batches").select("id, name").eq("status", "active").order("start_time"),
    getOwnerSubmissions({ status, batch, q }),
  ]);
  return (
    <div className="space-y-6">
      <PageHeader eyebrow="Teacher" title="Assignment submissions" description="Review submitted work, award marks, and request resubmission." />
      <SubmissionReview
        key={`${status}|${batch}|${q}`}
        submissions={submissions}
        currentStatus={status}
        currentBatch={batch}
        currentQuery={q}
        batches={(batches ?? []) as Array<{ id: string; name: string }>}
      />
    </div>
  );
}
