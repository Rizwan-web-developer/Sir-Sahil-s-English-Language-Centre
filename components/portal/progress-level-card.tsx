"use client";

import { useState } from "react";
import { CheckCircle2Icon, ChevronDownIcon, CircleIcon, LayersIcon } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { ProgressLevel } from "@/lib/data/portal";
import { formatDate } from "@/lib/format";
import { cn } from "@/lib/utils";

export function ProgressLevelCard({ level, current }: { level: ProgressLevel; current: boolean }) {
  const [open, setOpen] = useState(current);

  return (
    <Card className={cn(current && "border-primary/30 ring-1 ring-primary/10")}>
      <CardHeader
        className="cursor-pointer select-none"
        role="button"
        tabIndex={0}
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            setOpen((v) => !v);
          }
        }}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <CardTitle className="flex flex-wrap items-center gap-2 text-sm">
              {level.name}
              {current && (
                <Badge
                  variant="outline"
                  className="border-gold/40 bg-gold/10 text-[10px] text-gold-foreground dark:text-gold"
                >
                  Current
                </Badge>
              )}
            </CardTitle>
            <CardDescription className="mt-1">
              {level.completedTopics} of {level.totalTopics} topics completed
            </CardDescription>
          </div>
          <div className="flex items-center gap-2">
            <span className="font-heading text-lg font-semibold tabular-nums">{level.percent}%</span>
            <ChevronDownIcon className={cn("size-4 text-muted-foreground transition-transform", open && "rotate-180")} />
          </div>
        </div>
        <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-muted">
          <div
            className={cn("h-full rounded-full transition-all", level.percent === 100 ? "bg-success" : "bg-primary")}
            style={{ width: `${level.percent}%` }}
          />
        </div>
      </CardHeader>

      {open && (
        <CardContent className="space-y-4 border-t pt-4">
          {level.modules.length === 0 ? (
            <p className="text-xs text-muted-foreground">This level has no modules yet.</p>
          ) : (
            level.modules.map((module) => (
              <div key={module.id} className="space-y-2">
                <div className="flex items-center gap-2">
                  <LayersIcon className="size-3.5 text-muted-foreground" />
                  <p className="text-xs font-semibold">{module.name}</p>
                  <span className="ml-auto text-[10px] text-muted-foreground">
                    {module.completed}/{module.topics.length}
                  </span>
                </div>
                <ul className="space-y-1 border-l pl-3">
                  {module.topics.map((topic) => (
                    <li key={topic.id} className="flex items-start gap-2 py-0.5 text-xs">
                      {topic.completed_on ? (
                        <CheckCircle2Icon className="mt-0.5 size-3.5 shrink-0 text-success" />
                      ) : (
                        <CircleIcon className="mt-0.5 size-3.5 shrink-0 text-muted-foreground/50" />
                      )}
                      <span className={cn("min-w-0 flex-1", topic.completed_on && "text-muted-foreground")}>
                        {topic.name}
                      </span>
                      {topic.completed_on && (
                        <span className="shrink-0 text-[10px] text-muted-foreground">
                          {formatDate(topic.completed_on, { day: "numeric", month: "short" })}
                        </span>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            ))
          )}
        </CardContent>
      )}
    </Card>
  );
}
