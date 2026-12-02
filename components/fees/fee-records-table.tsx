"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

import { bulkMarkFeesPaidAction, markFeePaidAction } from "@/lib/actions/fees";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatPKR } from "@/lib/format";

type Row = Record<string, unknown>;

export function FeeRecordsTable({ rows }: { rows: Row[] }) {
  const router = useRouter();
  const [selected, setSelected] = useState<string[]>([]);
  const [isPending, startTransition] = useTransition();

  const allIds = rows.map((r) => String(r.id));
  const allSelected = allIds.length > 0 && allIds.every((id) => selected.includes(id));

  function toggle(id: string, checked: boolean) {
    setSelected((prev) => checked ? Array.from(new Set([...prev, id])) : prev.filter((x) => x !== id));
  }
  function toggleAll(checked: boolean) {
    setSelected(checked ? allIds : []);
  }

  function markOne(id: string) {
    startTransition(async () => {
      const res = await markFeePaidAction({ fee_id: id });
      if (!res.ok) { toast.error(res.error); return; }
      toast.success(res.message ?? "Marked paid");
      setSelected((prev) => prev.filter((x) => x !== id));
      router.refresh();
    });
  }

  function markBulk() {
    if (selected.length === 0) return;
    startTransition(async () => {
      const res = await bulkMarkFeesPaidAction({ fee_ids: selected });
      if (!res.ok) { toast.error(res.error); return; }
      toast.success(res.message ?? "Marked paid");
      setSelected([]);
      router.refresh();
    });
  }

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between gap-3">
        <CardTitle>Fee records</CardTitle>
        <Button size="sm" onClick={markBulk} disabled={isPending || selected.length === 0}>Mark selected as paid ({selected.length})</Button>
      </CardHeader>
      <CardContent>
        <div className="overflow-x-auto rounded-lg border">
          <Table>
            <TableHeader><TableRow>
              <TableHead className="w-10"><Checkbox checked={allSelected} onCheckedChange={(v) => toggleAll(Boolean(v))} /></TableHead>
              <TableHead>Student</TableHead><TableHead>Month</TableHead><TableHead>Due date</TableHead><TableHead>Balance</TableHead><TableHead>Status</TableHead><TableHead>Action</TableHead>
            </TableRow></TableHeader>
            <TableBody>
              {rows.length === 0 ? <TableRow><TableCell colSpan={7} className="text-muted-foreground">No fee records found.</TableCell></TableRow> : rows.map((r) => {
                const student = r.student as Record<string, unknown> | null;
                const id = String(r.id);
                return (
                  <TableRow key={id}>
                    <TableCell><Checkbox checked={selected.includes(id)} onCheckedChange={(v) => toggle(id, Boolean(v))} /></TableCell>
                    <TableCell><div className="font-medium">{String(student?.full_name ?? "—")}</div><div className="text-[11px] text-muted-foreground">ID {String(student?.student_number ?? "—")}</div></TableCell>
                    <TableCell className="text-xs">{String(r.period_month ?? "").slice(0, 7)}</TableCell>
                    <TableCell className="text-xs">{String(r.due_date ?? "—")}</TableCell>
                    <TableCell>{formatPKR(Number(r.balance ?? 0))}</TableCell>
                    <TableCell><Badge variant="outline" className="capitalize">{String(r.status ?? "—")}</Badge></TableCell>
                    <TableCell>{String(r.status) !== "paid" ? <Button size="sm" variant="outline" disabled={isPending} onClick={() => markOne(id)}>Mark paid</Button> : <span className="text-xs text-muted-foreground">Paid</span>}</TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>
      </CardContent>
    </Card>
  );
}