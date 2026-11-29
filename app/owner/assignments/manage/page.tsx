import type { Metadata } from "next";

import { PageHeader } from "@/components/shared/page-header";
import { AssignmentManager } from "@/components/owner/assignment-manager";
import { requireOwner } from "@/lib/auth/session";
import { getCurriculumTree } from "@/lib/data/curriculum";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Assignments" };

export default async function OwnerAssignmentsManagePage() {
  await requireOwner();
  const supabase = await createClient();
  const [tree, { data: batches }] = await Promise.all([
    getCurriculumTree("grammar"),
    supabase.from("batches").select("id, name, status").eq("status", "active").order("start_time"),
  ]);

  const topics: Array<{ id: string; name: string; levelName: string; moduleName: string }> = [];
  const assignments: Array<Record<string, unknown>> = [];
  for (const level of tree) {
    const l = level as Record<string, unknown>;
    for (const mod of (l.modules as Array<Record<string, unknown>> | undefined) ?? []) {
      for (const topic of (mod.topics as Array<Record<string, unknown>> | undefined) ?? []) {
        topics.push({
          id: String(topic.id),
          name: String(topic.name),
          levelName: String(l.name),
          moduleName: String(mod.name),
        });
        for (const a of (topic.topic_assignments as Array<Record<string, unknown>> | undefined) ?? []) {
          assignments.push({
            ...a,
            topic_id: String(topic.id),
            topicName: String(topic.name),
            moduleName: String(mod.name),
            levelName: String(l.name),
          });
        }
      }
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Teacher"
        title="Assignments"
        description="Create assignments, set submission duration, and assign them to batches. Late submissions are marked failed."
      />
      <AssignmentManager
        topics={topics}
        assignments={assignments}
        batches={(batches ?? []) as Array<{ id: string; name: string; status: string }>}
      />
    </div>
  );
}
