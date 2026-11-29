import type { Metadata } from "next";
import { BookOpenCheckIcon } from "lucide-react";

import { EmptyState } from "@/components/shared/empty-state";
import { PageHeader } from "@/components/shared/page-header";
import { SessionBadge } from "@/components/shared/session-badge";
import { Card, CardContent } from "@/components/ui/card";
import { ProgressLevelCard } from "@/components/portal/progress-level-card";
import { requireStudent } from "@/lib/auth/session";
import { getPortalProgress, type ProgressLevel } from "@/lib/data/portal";
import { sessionLabel, t } from "@/lib/i18n";
import type { SessionType } from "@/types/domain";

export const metadata: Metadata = { title: "Course progress" };

function SessionProgress({
  type,
  levels,
}: {
  type: SessionType;
  levels: ProgressLevel[];
}) {
  const totalTopics = levels.reduce((sum, level) => sum + level.totalTopics, 0);
  const completedTopics = levels.reduce((sum, level) => sum + level.completedTopics, 0);
  const percent = totalTopics > 0 ? Math.round((completedTopics / totalTopics) * 100) : 0;
  const currentId = levels.find((level) => level.percent < 100)?.id ?? null;

  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="font-heading text-base font-semibold">{sessionLabel(type)}</h2>
        <SessionBadge type={type} />
        <span className="ml-auto text-[11px] text-muted-foreground">
          {completedTopics}/{totalTopics} topics · {percent}%
        </span>
      </div>

      {levels.length === 0 ? (
        <EmptyState
          compact
          icon={BookOpenCheckIcon}
          title={`${sessionLabel(type)} curriculum is empty`}
          description="Your teacher adds levels, modules and topics from the teacher panel."
        />
      ) : (
        <div className="space-y-3">
          {levels.map((level) => (
            <ProgressLevelCard key={level.id} level={level} current={level.id === currentId} />
          ))}
        </div>
      )}
    </section>
  );
}

export default async function PortalProgressPage() {
  const { profile } = await requireStudent();
  const progress = await getPortalProgress(profile.id);

  const grammar = progress.levels.filter(
    (level) => level.session_type === "grammar",
  );

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow={t.nav.portalGroup}
        title={t.nav.course}
        description="Topic-by-topic progress for your batch. Tap a level to expand topics."
      />

      {!progress.batch ? (
        <EmptyState
          icon={BookOpenCheckIcon}
          title="No batch assigned yet"
          description="Once reception places you in a batch, your course progress will appear here."
        />
      ) : (
        <>
          <Card className="bg-muted/30">
            <CardContent className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3 text-xs">
              <span className="font-medium">{progress.batch.name}</span>
              <span className="text-muted-foreground">
                {t.classType[progress.batch.class_type]} batch
              </span>
              <span className="text-muted-foreground">
                {progress.batch.start_time.slice(0, 5)} start
              </span>
            </CardContent>
          </Card>

          <SessionProgress type="grammar" levels={grammar} />
        </>
      )}
    </div>
  );
}
