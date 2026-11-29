"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { DownloadIcon, ExternalLinkIcon, FileIcon, SearchIcon } from "lucide-react";

import { reviewSubmissionAction } from "@/lib/actions/submissions";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";

type Row = Record<string, unknown>;
type Batch = { id: string; name: string };

function formatBytes(bytes: unknown) {
  const n = Number(bytes);
  if (!Number.isFinite(n) || n <= 0) return "";
  if (n < 1024 * 1024) return `${Math.max(1, Math.round(n / 1024))} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

export function SubmissionReview({
  submissions,
  currentStatus,
  currentBatch,
  currentQuery,
  batches,
}: {
  submissions: Row[];
  currentStatus: string;
  currentBatch: string;
  currentQuery: string;
  batches: Batch[];
}) {
  const router = useRouter();
  const first = submissions[0];
  const [selectedId, setSelectedId] = useState<string>(String(first?.id ?? ""));
  const [marks, setMarks] = useState<string>(String(first?.marks ?? ""));
  const [feedback, setFeedback] = useState(String(first?.feedback ?? ""));
  const [search, setSearch] = useState(currentQuery);
  const [isPending, startTransition] = useTransition();

  const selected = submissions.find((s) => String(s.id) === selectedId) ?? submissions[0];
  const student = selected?.student as Row | null;
  const assignment = selected?.assignment as Row | null;
  const level = selected?.level as Row | null;
  const studentBatches = (selected?.studentBatches as Batch[] | undefined) ?? [];
  const fileName = selected?.file_name ? String(selected.file_name) : "";
  const fileMime = selected?.file_mime ? String(selected.file_mime) : "";
  const hasFile = Boolean(fileName || selected?.video_key);
  const fileUrl = selected ? `/api/submissions/${String(selected.id)}/file` : "";
  const downloadUrl = selected ? `/api/submissions/${String(selected.id)}/file?download=1` : "";
  const isImage = fileMime.startsWith("image/");
  const isPdf = fileMime === "application/pdf";
  const isVideo = fileMime.startsWith("video/");

  function pushFilters(next: { status?: string; batch?: string; q?: string }) {
    const params = new URLSearchParams();
    const status = next.status ?? currentStatus;
    const batch = next.batch ?? currentBatch;
    const q = next.q ?? currentQuery;
    if (status) params.set("status", status);
    if (batch) params.set("batch", batch);
    if (q.trim()) params.set("q", q.trim());
    router.push(`/owner/assignments?${params.toString()}`);
  }

  function submit(status: "reviewed" | "resubmit_requested") {
    if (!selected) return;
    startTransition(async () => {
      const res = await reviewSubmissionAction({
        id: String(selected.id),
        marks: Number(marks || 0),
        feedback,
        status,
      });
      if (!res.ok) toast.error(res.error);
      else { toast.success(res.message ?? "Saved"); router.refresh(); }
    });
  }

  const statuses = ["submitted", "reviewed", "resubmit_requested", "pending", "failed", "all"];

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-end">
        <div className="flex flex-wrap gap-2 lg:flex-1">
          {statuses.map((s) => (
            <Button
              key={s}
              type="button"
              variant={currentStatus === s ? "default" : "outline"}
              size="sm"
              className="capitalize"
              onClick={() => pushFilters({ status: s })}
            >
              {s.replace("_", " ")}
            </Button>
          ))}
        </div>
        <div className="w-full lg:w-56 space-y-1.5">
          <Label>Batch</Label>
          <Select value={currentBatch || "all"} onValueChange={(v) => pushFilters({ batch: v === "all" ? "" : (v ?? "") })}>
            <SelectTrigger><SelectValue placeholder="All batches">{(currentBatch && batches.find((b) => b.id === currentBatch)?.name) || "All batches"}</SelectValue></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All batches</SelectItem>
              {batches.map((b) => <SelectItem key={b.id} value={b.id}>{b.name}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
        <form
          className="w-full lg:w-72 space-y-1.5"
          onSubmit={(e) => { e.preventDefault(); pushFilters({ q: search }); }}
        >
          <Label>Search student</Label>
          <div className="flex gap-2">
            <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Student name or ID..." />
            <Button type="submit" variant="outline" size="icon" aria-label="Search"><SearchIcon className="size-4" /></Button>
          </div>
        </form>
      </div>

      <div className="grid gap-4 lg:grid-cols-[1fr_1.2fr]">
        <Card>
          <CardHeader><CardTitle>Submissions ({submissions.length})</CardTitle></CardHeader>
          <CardContent className="space-y-2 max-h-[560px] overflow-auto">
            {submissions.length === 0 ? <p className="text-sm text-muted-foreground">No submissions found.</p> : submissions.map((s) => {
              const st = s.student as Row | null;
              const asg = s.assignment as Row | null;
              const photo = String(st?.photo_url ?? "");
              const name = String(st?.full_name ?? "Student");
              return (
                <button
                  key={String(s.id)}
                  type="button"
                  onClick={() => { setSelectedId(String(s.id)); setMarks(String(s.marks ?? "")); setFeedback(String(s.feedback ?? "")); }}
                  className={`w-full rounded-lg border p-3 text-left text-sm ${String(s.id) === String(selected?.id) ? "border-primary bg-primary/5" : ""}`}
                >
                  <div className="flex items-center gap-3">
                    <div className="size-9 shrink-0 overflow-hidden rounded-full border bg-muted grid place-items-center text-xs font-semibold">
                      {photo ? <img src={photo} alt="" className="h-full w-full object-cover" /> : name.split(/\s+/).slice(0, 2).map((p) => p[0]).join("")}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-medium truncate">{name}</span>
                        <Badge variant="outline" className="capitalize shrink-0">{String(s.status)}</Badge>
                      </div>
                      <p className="text-xs text-muted-foreground truncate">{String(asg?.title ?? "Assignment")}</p>
                    </div>
                  </div>
                </button>
              );
            })}
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle>Review &amp; rating</CardTitle></CardHeader>
          <CardContent className="space-y-4">
            {!selected ? <p className="text-sm text-muted-foreground">Select a submission.</p> : (
              <>
                <div className="flex items-center gap-3 rounded-lg border bg-muted/20 p-3">
                  <div className="size-12 shrink-0 overflow-hidden rounded-full border bg-muted grid place-items-center font-semibold">
                    {student?.photo_url ? <img src={String(student.photo_url)} alt="" className="h-full w-full object-cover" /> : String(student?.full_name ?? "S").split(/\s+/).slice(0, 2).map((p) => p[0]).join("")}
                  </div>
                  <div className="min-w-0 text-sm">
                    <p className="font-medium">{String(student?.full_name ?? "—")}</p>
                    <p className="text-xs text-muted-foreground">{String(student?.student_code ?? "")} {studentBatches.length ? `· ${studentBatches.map((b) => b.name).join(", ")}` : ""}</p>
                  </div>
                </div>

                <div className="rounded-lg border bg-muted/20 p-3 text-sm space-y-1">
                  <p><span className="text-muted-foreground">Assignment:</span> {String(assignment?.title ?? "—")}</p>
                  <p><span className="text-muted-foreground">Level:</span> {String(level?.name ?? "—")}</p>
                  <p><span className="text-muted-foreground">Status:</span> <span className="capitalize">{String(selected.status).replace("_", " ")}</span></p>
                  {selected.text_answer ? <p><span className="text-muted-foreground">Note:</span> {String(selected.text_answer)}</p> : null}
                </div>

                {hasFile ? (
                  <div className="space-y-2 rounded-lg border p-3">
                    <div className="flex items-center gap-2 text-xs font-medium">
                      <FileIcon className="size-3.5" />
                      <span className="truncate">{fileName || "Submitted file"}</span>
                      {selected.file_size ? <span className="text-muted-foreground">({formatBytes(selected.file_size)})</span> : null}
                    </div>
                    {fileName ? (
                      <>
                        {isImage && <img src={fileUrl} alt={fileName} className="max-h-80 w-full rounded-lg border object-contain bg-muted/20" />}
                        {isPdf && <iframe src={fileUrl} title={fileName} className="h-80 w-full rounded-lg border bg-muted/20" />}
                        {isVideo && <video src={fileUrl} controls playsInline className="max-h-80 w-full rounded-lg border bg-black" />}
                        {!isImage && !isPdf && !isVideo && (
                          <div className="rounded-lg border bg-muted/20 p-4 text-sm text-muted-foreground">
                            Preview not available for this file type. Use Download.
                          </div>
                        )}
                        <div className="flex flex-wrap gap-2">
                          <a href={fileUrl} target="_blank" rel="noopener noreferrer" className={buttonVariants({ variant: "outline", size: "sm" })}>
                            <ExternalLinkIcon className="size-4" /> Open file
                          </a>
                          <a href={downloadUrl} download className={buttonVariants({ variant: "outline", size: "sm" })}>
                            <DownloadIcon className="size-4" /> Download
                          </a>
                        </div>
                      </>
                    ) : (
                      <p className="text-xs text-muted-foreground">Legacy file reference found, but no DB file is stored for this submission.</p>
                    )}
                  </div>
                ) : (
                  <p className="text-xs text-muted-foreground">No file uploaded yet.</p>
                )}

                <div className="space-y-2">
                  <Label>Marks / rating (out of {String(assignment?.max_marks ?? 10)})</Label>
                  <Input type="number" min="0" max={String(assignment?.max_marks ?? 100)} value={marks} onChange={(e) => setMarks(e.target.value)} />
                </div>
                <div className="space-y-2">
                  <Label>Feedback</Label>
                  <Textarea value={feedback} onChange={(e) => setFeedback(e.target.value)} placeholder="Written feedback..." />
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button disabled={isPending} onClick={() => submit("reviewed")}>Save review</Button>
                  <Button disabled={isPending} variant="outline" onClick={() => submit("resubmit_requested")}>Request resubmission</Button>
                </div>
              </>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
