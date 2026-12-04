import "server-only";

import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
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

type DbClient = Awaited<ReturnType<typeof createClient>>;

async function readUnpaidFees(supabase: DbClient, studentId: string) {
  return supabase
    .from("fee_records")
    .select("id, due_date, status")
    .eq("student_id", studentId)
    .in("status", ["pending", "partial", "overdue"]);
}

/**
 * A student is fee-blocked when an unpaid invoice is more than 5 days past its
 * due date (today > due_date + 5). Blocking lifts automatically once paid.
 */
export async function getFeeBlockStatus(
  studentId: string,
  asOfDate = todayInKarachi(),
  client?: DbClient,
): Promise<FeeBlockStatus> {
  let supabase = client ?? (await createClient());
  let result = await readUnpaidFees(supabase, studentId);

  // RLS should allow staff reads; fall back to the service role if it does not.
  if (result.error) {
    try {
      supabase = createAdminClient() as unknown as DbClient;
      result = await readUnpaidFees(supabase, studentId);
    } catch {
      // No service key configured — fail open so attendance is never blocked by
      // an infrastructure problem.
      return { blocked: false, reason: null, overdueFeeIds: [] };
    }
  }

  if (result.error) return { blocked: false, reason: null, overdueFeeIds: [] };

  const overdueFeeIds: string[] = [];
  for (const row of result.data ?? []) {
    const r = row as { id: string; due_date: string; status: string };
    const cutoff = addDays(String(r.due_date).slice(0, 10), 5);
    if (asOfDate > cutoff) overdueFeeIds.push(String(r.id));
  }

  return {
    blocked: overdueFeeIds.length > 0,
    reason: overdueFeeIds.length > 0 ? "Fees Not Paid" : null,
    overdueFeeIds,
  };
}
