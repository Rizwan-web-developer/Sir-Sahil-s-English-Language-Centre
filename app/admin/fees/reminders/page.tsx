import type { Metadata } from "next";

import { PageHeader } from "@/components/shared/page-header";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { requireStaff } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Fee Reminders" };

export default async function FeeRemindersPage() {
  await requireStaff();
  const supabase = await createClient();

  const { data } = await supabase
    .from("reminder_log")
    .select("id, type, recipient_number, recipient_role, status, error, sent_at, created_at, fee:fee_records(period_month, amount_due, discount, due_date, status, student:students(full_name, student_number, student_code))")
    .order("created_at", { ascending: false })
    .limit(200);

  const rows = (data ?? []) as Array<Record<string, unknown>>;

  return (
    <div className="space-y-6">
      <PageHeader eyebrow="Finance" title="Fee reminder log" description="WhatsApp fee reminders sent to students and guardians." />
      <Card>
        <CardHeader><CardTitle>Recent reminders</CardTitle></CardHeader>
        <CardContent>
          <div className="overflow-x-auto rounded-lg border">
            <Table>
              <TableHeader><TableRow><TableHead>Student</TableHead><TableHead>Month</TableHead><TableHead>Type</TableHead><TableHead>Recipient</TableHead><TableHead>Status</TableHead><TableHead>Sent at</TableHead><TableHead>Error</TableHead></TableRow></TableHeader>
              <TableBody>
                {rows.length === 0 ? (
                  <TableRow><TableCell colSpan={7} className="text-muted-foreground">No reminders logged yet.</TableCell></TableRow>
                ) : rows.map((r) => {
                  const fee = (Array.isArray(r.fee) ? r.fee[0] : r.fee) as Record<string, unknown> | null;
                  const student = fee ? ((Array.isArray(fee.student) ? fee.student[0] : fee.student) as Record<string, unknown> | null) : null;
                  return (
                    <TableRow key={String(r.id)}>
                      <TableCell><div className="font-medium">{String(student?.full_name ?? "—")}</div><div className="text-[11px] text-muted-foreground">ID {String(student?.student_number ?? student?.student_code ?? "—")}</div></TableCell>
                      <TableCell className="text-xs">{fee?.period_month ? String(fee.period_month).slice(0, 7) : "—"}</TableCell>
                      <TableCell><Badge variant="outline" className="capitalize">{String(r.type)}</Badge></TableCell>
                      <TableCell className="text-xs">{String(r.recipient_number)} <span className="text-muted-foreground">({String(r.recipient_role)})</span></TableCell>
                      <TableCell><Badge variant={String(r.status) === "sent" ? "default" : String(r.status) === "failed" ? "destructive" : "outline"} className="capitalize">{String(r.status)}</Badge></TableCell>
                      <TableCell className="text-xs">{r.sent_at ? new Date(String(r.sent_at)).toLocaleString() : "—"}</TableCell>
                      <TableCell className="text-xs text-muted-foreground max-w-[220px] truncate">{String(r.error ?? "")}</TableCell>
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