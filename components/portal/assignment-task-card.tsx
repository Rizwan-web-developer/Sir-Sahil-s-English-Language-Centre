"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { DownloadIcon, ExternalLinkIcon, FileIcon, Loader2Icon, UploadIcon } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { SessionBadge } from "@/components/shared/session-badge";
import { t } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import type { SessionType, SubmissionStatus } from "@/types/domain";

type Task = {
  assignment_id: string;
  title: string;
  instructions: string | null;
  session_type: SessionType;
  topic_name: string | null;
  level_name: string | null;
  duration_days: number | null;
  submission: {
    id: string;
    status: SubmissionStatus;
    marks: number | null;
    feedback: string | null;
    video_key: string | null;
    file_name: string | null;
    file_mime: string | null;
    file_size: number | null;
    submitted_at?: string;
    due_at?: string | null;
  } | null;
};

const BADGES: Record<SubmissionStatus, string> = {
  pending: "border-border bg-muted text-muted-foreground",
  submitted: "border-primary/25 bg-primary/8 text-primary",
  reviewed: "border-success/30 bg-success/10 text-success",
  needs_rework: "border-destructive/30 bg-destructive/10 text-destructive",
  late: "border-gold/40 bg-gold/10 text-gold-foreground dark:text-gold",
  resubmit_requested: "border-destructive/30 bg-destructive/10 text-destructive",
  failed: "border-destructive/30 bg-destructive/10 text-destructive",
};

function formatBytes(bytes: number | null | undefined) {
  if (!bytes || bytes <= 0) return "";
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function AssignmentTaskCard({ task }: { task: Task }) {
  const router = useRouter();
  const [file, setFile] = useState<File | null>(null);
  const [note, setNote] = useState("");
  const [progress, setProgress] = useState<number | null>(null);
  const [isPending, startTransition] = useTransition();

  const [now] = useState(() => Date.now());
  const status = task.submission?.status;
  const dueAt = task.submission?.due_at ? new Date(task.submission.due_at) : null;
  const overdue = Boolean(dueAt && dueAt.getTime() < now && (!status || status === "pending" || status === "late"));
  const canUpload = status !== "reviewed" && status !== "failed" && !overdue;
  const submissionId = task.submission?.id;
  const hasDbFile = Boolean(task.submission?.file_name);
  const hasLegacyFile = Boolean(!task.submission?.file_name && task.submission?.video_key);
  const fileUrl = submissionId ? `/api/submissions/${submissionId}/file` : null;
  const downloadUrl = submissionId ? `/api/submissions/${submissionId}/file?download=1` : null;
  const isImage = Boolean(task.submission?.file_mime?.startsWith("image/"));
  const isPdf = task.submission?.file_mime === "application/pdf";

  function upload() {
    if (!file) return toast.error("Choose a file first.");
    if (file.size > 2 * 1024 * 1024) return toast.error("File must be 2 MB or smaller. Please compress the file and try again.");

    startTransition(async () => {
      try {
        setProgress(0);
        const form = new FormData();
        form.append("assignment_id", task.assignment_id);
        form.append("file", file);
        if (note.trim()) form.append("text_answer", note.trim());

        const res = await new Promise<{ ok: boolean; error?: string; message?: string }>((resolve, reject) => {
          const xhr = new XMLHttpRequest();
          xhr.open("POST", "/api/submissions/upload");
          xhr.upload.onprogress = (e) => {
            if (e.lengthComputable) setProgress(Math.round((e.loaded / e.total) * 100));
          };
          xhr.onload = () => {
            try {
              const parsed = JSON.parse(xhr.responseText) as { ok: boolean; error?: string; message?: string };
              if (!xhr.status || xhr.status >= 400) {
                resolve({ ok: false, error: parsed.error ?? `Upload failed (${xhr.status})` });
                return;
              }
              resolve(parsed);
            } catch {
              resolve({ ok: false, error: xhr.status === 413 ? "File is too large for upload." : `Upload failed (${xhr.status || "network error"})` });
            }
          };
          xhr.onerror = () => resolve({ ok: false, error: "Upload failed. Check your connection and try again." });
          xhr.send(form);
        });

        if (!res.ok) { toast.error(res.error ?? "Upload failed"); return; }
        toast.success(res.message ?? "Submitted");
        setFile(null);
        setNote("");
        setProgress(null);
        router.refresh();
      } catch (e) {
        toast.error(e instanceof Error ? e.message : "Upload failed");
        setProgress(null);
      }
    });
  }

  return (
    <Card>
      <CardHeader>
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <CardTitle className="text-sm">{task.title}</CardTitle>
            <CardDescription className="mt-1">{task.level_name ?? "Level"}{task.topic_name ? ` · ${task.topic_name}` : ""}</CardDescription>
          </div>
          <div className="flex shrink-0 flex-col items-end gap-1.5">
            <SessionBadge type={task.session_type} showDot={false} className="h-5 px-1.5 text-[10px]" />
            <Badge variant="outline" className={cn("h-5 text-[10px]", BADGES[task.submission?.status ?? "pending"])}>
              {t.submissionStatus[task.submission?.status ?? "pending"]}
            </Badge>
          </div>
        </div>
      </CardHeader>
      <CardContent className="space-y-3">
        {task.instructions && <p className="text-xs leading-relaxed text-muted-foreground">{task.instructions}</p>}
        {task.submission?.marks !== null && task.submission?.marks !== undefined && (
          <p className="text-sm font-medium">Marks: {task.submission.marks}/100</p>
        )}
        {task.submission?.feedback && (
          <div className="rounded-lg border border-gold/25 bg-gold/5 p-3 text-xs"><p className="font-medium mb-1">Feedback</p>{task.submission.feedback}</div>
        )}

        {hasDbFile && fileUrl && downloadUrl && (
          <div className="space-y-2 rounded-lg border p-3">
            <div className="flex items-center gap-2 text-xs font-medium">
              <FileIcon className="size-3.5" />
              <span className="truncate">{task.submission?.file_name ?? "Submitted file"}</span>
              {task.submission?.file_size ? <span className="text-muted-foreground">({formatBytes(task.submission.file_size)})</span> : null}
            </div>
            {isImage && (
              <img src={fileUrl} alt={task.submission?.file_name ?? "Submission"} className="max-h-64 w-full rounded-lg border object-contain bg-muted/20" />
            )}
            {isPdf && (
              <iframe src={fileUrl} title={task.submission?.file_name ?? "Submission"} className="h-64 w-full rounded-lg border bg-muted/20" />
            )}
            <div className="flex flex-wrap gap-2">
              <a href={fileUrl} target="_blank" rel="noopener noreferrer" className={buttonVariants({ variant: "outline", size: "sm" })}>
                <ExternalLinkIcon className="size-4" /> Open file
              </a>
              <a href={downloadUrl} download className={buttonVariants({ variant: "outline", size: "sm" })}>
                <DownloadIcon className="size-4" /> Download
              </a>
            </div>
          </div>
        )}
        {hasLegacyFile && (
          <div className="rounded-lg border border-amber-500/30 bg-amber-500/5 p-3 text-xs text-amber-700 dark:text-amber-400">
            A file was submitted previously, but it is not stored in the database. Please upload the file again.
          </div>
        )}

        {dueAt && (
          <p className={`text-[11px] ${overdue || status === "failed" ? "text-destructive" : "text-muted-foreground"}`}>
            Due: {dueAt.toLocaleString()} {task.duration_days ? `(${task.duration_days} day${task.duration_days === 1 ? "" : "s"})` : ""}
          </p>
        )}

        {canUpload ? (
          <div className="space-y-2 rounded-lg border p-3">
            <p className="text-xs font-medium flex items-center gap-2"><UploadIcon className="size-3.5" />{task.submission && status !== "pending" ? "Replace submission" : "Submit assignment"}</p>
            <Input type="file" accept=".pdf,.doc,.docx,.ppt,.pptx,.xls,.xlsx,.txt,image/*,video/mp4,video/quicktime,video/webm" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
            <Textarea value={note} onChange={(e) => setNote(e.target.value)} placeholder="Optional text answer / notes" />
            {progress !== null && <div className="h-2 rounded-full bg-muted"><div className="h-full rounded-full bg-primary" style={{ width: `${progress}%` }} /></div>}
            <Button size="sm" onClick={upload} disabled={isPending || !file}>
              {isPending ? <Loader2Icon className="size-4 animate-spin" /> : <UploadIcon className="size-4" />}
              {isPending ? "Uploading..." : "Upload & submit"}
            </Button>
            <p className="text-[11px] text-muted-foreground">File is saved in the database. Max 2 MB. You can download it later.</p>
          </div>
        ) : status === "failed" || overdue ? (
          <p className="text-xs text-destructive">Deadline passed. This assignment is marked Failed.</p>
        ) : (
          <p className="text-xs text-muted-foreground">Reviewed submissions cannot be replaced.</p>
        )}
      </CardContent>
    </Card>
  );
}
