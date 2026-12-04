import "server-only";

import { createClient } from "@/lib/supabase/server";

export interface AuditDiff {
  field: string;
  from: string;
  to: string;
}

export interface AuditLogEntry {
  id: string;
  action: string;
  entity: string;
  entity_id: string | null;
  user_name: string;
  user_role: string;
  created_at: string;
  /** Short human summary, e.g. "fee_records · status: pending → paid". */
  summary: string;
  /** Field-level changes for update rows (empty for insert/delete). */
  diff: AuditDiff[];
  /** Raw payload, kept for the expandable JSON view. */
  payload: unknown;
}

export interface AuditLogFilters {
  q?: string;
  action?: string;
  entity?: string;
  page?: number;
  pageSize?: number;
}

export const AUDIT_PAGE_SIZE = 25;

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function preview(value: unknown): string {
  if (value === null || value === undefined) return "—";
  if (typeof value === "string") return value.length > 60 ? `${value.slice(0, 60)}…` : value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  const json = JSON.stringify(value);
  return json.length > 60 ? `${json.slice(0, 60)}…` : json;
}

/** Build a readable one-liner plus a field diff from the audit payload. */
function describe(action: string, oldData: unknown, newData: unknown) {
  const before = asRecord(oldData);
  const after = asRecord(newData);

  if (action === "update" && before && after) {
    const diff: AuditDiff[] = [];
    for (const field of Object.keys(after)) {
      if (field === "updated_at") continue;
      const from = JSON.stringify(before[field] ?? null);
      const to = JSON.stringify(after[field] ?? null);
      if (from !== to) diff.push({ field, from: preview(before[field]), to: preview(after[field]) });
    }
    if (diff.length === 0) return { summary: "No field changes", diff };
    const head = diff
      .slice(0, 2)
      .map((d) => `${d.field}: ${d.from} → ${d.to}`)
      .join(" · ");
    return { summary: diff.length > 2 ? `${head} · +${diff.length - 2} more` : head, diff };
  }

  const record = after ?? before;
  if (!record) return { summary: "—", diff: [] };

  if (action === "delete") {
    const label = record.name ?? record.full_name ?? record.code ?? record.student_code;
    return { summary: label ? `Deleted ${preview(label)}` : "Deleted row", diff: [] };
  }

  const label =
    record.name ?? record.full_name ?? record.student_code ?? record.invoice_no ?? record.title ?? record.code;
  return {
    summary: label ? `${preview(label)} · ${Object.keys(record).length} fields` : `${Object.keys(record).length} fields`,
    diff: [],
  };
}

export async function getAuditLogs(filters: AuditLogFilters = {}) {
  const supabase = await createClient();
  const page = Math.max(1, filters.page ?? 1);
  const pageSize = filters.pageSize ?? AUDIT_PAGE_SIZE;
  const from = (page - 1) * pageSize;

  let query = supabase
    .from("audit_logs")
    .select("id, user_id, action, entity, entity_id, old_data, new_data, created_at", { count: "exact" });

  if (filters.action) query = query.eq("action", filters.action);
  if (filters.entity) query = query.eq("entity", filters.entity);
  if (filters.q) {
    const term = filters.q.replace(/[%,()]/g, " ").trim();
    if (term) {
      query = query.or(`entity.ilike.%${term}%,action.ilike.%${term}%,entity_id.ilike.%${term}%`);
    }
  }

  const { data, error, count } = await query
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .range(from, from + pageSize - 1);

  if (error) throw error;

  const rows = (data ?? []) as Array<Record<string, unknown>>;
  const userIds = [...new Set(rows.map((r) => r.user_id).filter(Boolean))] as string[];

  // Resolve names in one extra round-trip instead of embedding profiles.
  const names = new Map<string, { full_name: string; role: string }>();
  if (userIds.length > 0) {
    const { data: profiles } = await supabase.from("profiles").select("id, full_name, role").in("id", userIds);
    for (const profile of (profiles ?? []) as Array<{ id: string; full_name: string | null; role: string | null }>) {
      names.set(profile.id, { full_name: profile.full_name ?? "Unknown", role: profile.role ?? "—" });
    }
  }

  const entries: AuditLogEntry[] = rows.map((row) => {
    const action = String(row.action);
    const userId = (row.user_id as string | null) ?? null;
    const user = userId ? names.get(userId) : null;
    const { summary, diff } = describe(action, row.old_data, row.new_data);

    return {
      id: String(row.id),
      action,
      entity: String(row.entity),
      entity_id: (row.entity_id as string | null) ?? null,
      user_name: user?.full_name ?? "System",
      user_role: user?.role ?? "—",
      created_at: String(row.created_at),
      summary,
      diff,
      payload: row.new_data ?? row.old_data,
    };
  });

  return {
    entries,
    total: count ?? entries.length,
    page,
    pageSize,
    pageCount: Math.max(1, Math.ceil((count ?? entries.length) / pageSize)),
  };
}

/** Distinct values for the filter dropdowns. */
export async function getAuditFacets() {
  const supabase = await createClient();
  const [{ data: actions }, { data: entities }] = await Promise.all([
    supabase.from("audit_logs").select("action").limit(1000),
    supabase.from("audit_logs").select("entity").limit(1000),
  ]);

  const unique = (rows: Array<Record<string, unknown>> | null, key: string) =>
    [...new Set((rows ?? []).map((r) => String(r[key] ?? "")).filter(Boolean))].sort();

  return { actions: unique(actions, "action"), entities: unique(entities, "entity") };
}
