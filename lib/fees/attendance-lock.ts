import "server-only";

import { createAdminClient } from "@/lib/supabase/admin";
import { todayInKarachi } from "@/lib/format";

export type FeeBlockStatus = {
  blocked: boolean;
  reason: string | null;
  overdueFeeIds: string[];
};

function addDays(dateStr: string, days: number) {
  const d = new Date(`${dateStr.slice(0, 10)}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export async function getFeeBlockStatus(studentId: string, asOfDate = todayInKarachi()): Promise<FeeBlockStatus> {
  const supabase = createAdminClient();
  const { data, error } = await supabase
    .from("fee_records")
    .select("id, due_date, status")
    .eq("student_id", studentId)
    .in("status", ["pending", "partial", "overdue"]);

  if (error) return { blocked: false, reason: null, overdueFeeIds: [] };

  const overdueFeeIds: string[] = [];
  for (const row of data ?? []) {
    const r = row as { id: string; due_date: string; status: string };
    const cutoff = addDays(String(r.due_date).slice(0, 10), 5); // blocked from 6th day after due date => today > due_date+5
    if (asOfDate > cutoff) overdueFeeIds.push(String(r.id));
  }

  return {
    blocked: overdueFeeIds.length > 0,
    reason: overdueFeeIds.length > 0 ? "Fees Not Paid" : null,
    overdueFeeIds,
  };
}