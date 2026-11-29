"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { PlusIcon } from "lucide-react";

import { assignAssignmentToBatchAction, createCurriculumItemAction } from "@/lib/actions/curriculum";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

type Topic = { id: string; name: string; levelName: string; moduleName: string };
type Batch = { id: string; name: string; status: string };
type Row = Record<string, unknown>;

export function AssignmentManager({ topics, assignments, batches }: { topics: Topic[]; assignments: Row[]; batches: Batch[] }) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [topicId, setTopicId] = useState("");
  const [title, setTitle] = useState("");
  const [durationDays, setDurationDays] = useState("2");
  const [assignBatch, setAssignBatch] = useState<Record<string, string>>({});

  function createAssignment() {
    if (!topicId) return toast.error("Select a topic.");
    if (!title.trim()) return toast.error("Assignment title is required.");
    const days = Math.max(1, Number(durationDays || 2));
    startTransition(async () => {
      const res = await createCurriculumItemAction({
        kind: "assignment",
        parentId: topicId,
        session_type: "grammar",
        name: title.trim(),
        duration_days: days,
      });
      if (!res.ok) { toast.error(res.error); return; }
      toast.success("Assignment created.");
      setTitle("");
      setDurationDays("2");
      router.refresh();
    });
  }

  function assign(assignmentId: string) {
    const batchId = assignBatch[assignmentId];
    if (!batchId) return toast.error("Select a batch.");
    startTransition(async () => {
      const res = await assignAssignmentToBatchAction({ assignment_id: assignmentId, batch_id: batchId });
      if (!res.ok) { toast.error(res.error); return; }
      toast.success(res.message ?? "Assigned.");
      router.refresh();
    });
  }

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader><CardTitle>Create assignment</CardTitle></CardHeader>
        <CardContent className="grid gap-4 md:grid-cols-2">
          <div className="space-y-2 md:col-span-2">
            <Label>Topic</Label>
            <Select value={topicId} onValueChange={(v) => setTopicId(v ?? "")}>
              <SelectTrigger><SelectValue placeholder="Select topic">{topics.find((t) => t.id === topicId)?.name}</SelectValue></SelectTrigger>
              <SelectContent>
                {topics.map((t) => (
                  <SelectItem key={t.id} value={t.id}>{t.levelName} · {t.moduleName} · {t.name}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-2">
            <Label>Assignment title</Label>
            <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Speaking practice video" />
          </div>
          <div className="space-y-2">
            <Label>Duration (days)</Label>
            <Input type="number" min={1} value={durationDays} onChange={(e) => setDurationDays(e.target.value)} />
            <p className="text-[11px] text-muted-foreground">Student must submit within this time after assignment. Otherwise it will be marked Failed.</p>
          </div>
          <div className="md:col-span-2">
            <Button onClick={createAssignment} disabled={isPending}><PlusIcon className="size-4" />Create assignment</Button>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle>Assignments ({assignments.length})</CardTitle></CardHeader>
        <CardContent>
          <div className="overflow-x-auto rounded-lg border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Assignment</TableHead>
                  <TableHead>Topic</TableHead>
                  <TableHead>Duration</TableHead>
                  <TableHead>Assign to batch</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {assignments.length === 0 ? (
                  <TableRow><TableCell colSpan={4} className="text-muted-foreground">No assignments yet.</TableCell></TableRow>
                ) : assignments.map((a) => {
                  const id = String(a.id);
                  return (
                    <TableRow key={id}>
                      <TableCell className="font-medium">{String(a.title)}</TableCell>
                      <TableCell className="text-xs text-muted-foreground">{String(a.levelName)} · {String(a.moduleName)} · {String(a.topicName)}</TableCell>
                      <TableCell><Badge variant="outline">{String(a.duration_days ?? a.due_offset_days ?? 2)} day(s)</Badge></TableCell>
                      <TableCell>
                        <div className="flex flex-col gap-2 sm:flex-row">
                          <Select value={assignBatch[id] ?? ""} onValueChange={(v) => setAssignBatch((prev) => ({ ...prev, [id]: v ?? "" }))}>
                            <SelectTrigger className="w-full sm:w-44"><SelectValue placeholder="Select batch">{batches.find((b) => b.id === assignBatch[id])?.name}</SelectValue></SelectTrigger>
                            <SelectContent>{batches.map((b) => <SelectItem key={b.id} value={b.id}>{b.name}</SelectItem>)}</SelectContent>
                          </Select>
                          <Button size="sm" variant="outline" disabled={isPending} onClick={() => assign(id)}>Assign</Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
