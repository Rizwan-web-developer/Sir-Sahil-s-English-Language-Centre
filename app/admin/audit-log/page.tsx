import type { Metadata } from "next";
import Link from "next/link";
import { ScrollTextIcon } from "lucide-react";

import { AuditFilters } from "@/components/admin/audit-filters";
import { EmptyState } from "@/components/shared/empty-state";
import { PageHeader } from "@/components/shared/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { requireOwner } from "@/lib/auth/session";
import { AUDIT_PAGE_SIZE, getAuditFacets, getAuditLogs } from "@/lib/data/audit";
import { formatDateTime } from "@/lib/format";

export const metadata: Metadata = { title: "Audit Log" };

const ACTION_TONE: Record<string, string> = {
  insert: "border-success/30 bg-success/10 text-success",
  update: "border-gold/40 bg-gold/10 text-gold-foreground dark:text-gold",
  delete: "border-destructive/30 bg-destructive/10 text-destructive",
};

export default async function AuditLogPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; action?: string; entity?: string; page?: string }>;
}) {
  // The audit trail is sensitive: owner only (RLS enforces the same rule).
  await requireOwner();

  const sp = await searchParams;
  const page = Math.max(1, Number(sp.page ?? "1") || 1);
  const [result, facets] = await Promise.all([
    getAuditLogs({ q: sp.q, action: sp.action, entity: sp.entity, page, pageSize: AUDIT_PAGE_SIZE }),
    getAuditFacets(),
  ]);

  const makeHref = (nextPage: number) => {
    const params = new URLSearchParams();
    if (sp.q) params.set("q", sp.q);
    if (sp.action) params.set("action", sp.action);
    if (sp.entity) params.set("entity", sp.entity);
    params.set("page", String(nextPage));
    return `/admin/audit-log?${params.toString()}`;
  };

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Owner only"
        title="Audit log"
        description="Sensitive actions recorded by the system — fee payments, edits, deletions, attendance and mark changes."
      />

      <Card>
        <CardContent className="space-y-4 pt-6">
          <AuditFilters actions={facets.actions} entities={facets.entities} />

          {result.entries.length === 0 ? (
            <EmptyState
              icon={ScrollTextIcon}
              title="No audit entries found"
              description="Actions are recorded automatically. Adjust the filters if you expected something here."
            />
          ) : (
            <>
              <div className="overflow-x-auto rounded-lg border">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Time</TableHead>
                      <TableHead>User</TableHead>
                      <TableHead>Action</TableHead>
                      <TableHead>Table / Record</TableHead>
                      <TableHead>Change</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {result.entries.map((entry) => (
                      <TableRow key={entry.id}>
                        <TableCell className="whitespace-nowrap text-xs">{formatDateTime(entry.created_at)}</TableCell>
                        <TableCell className="text-xs">
                          {entry.user_name}
                          <div className="text-muted-foreground capitalize">{entry.user_role}</div>
                        </TableCell>
                        <TableCell>
                          <Badge variant="outline" className={`capitalize ${ACTION_TONE[entry.action] ?? ""}`}>
                            {entry.action}
                          </Badge>
                        </TableCell>
                        <TableCell className="text-xs">
                          <span className="capitalize">{entry.entity.replaceAll("_", " ")}</span>
                          {entry.entity_id ? (
                            <div className="font-mono text-[11px] text-muted-foreground">
                              {entry.entity_id.slice(0, 8)}
                            </div>
                          ) : null}
                        </TableCell>
                        <TableCell className="max-w-[360px] text-xs">
                          <p className="truncate text-muted-foreground" title={entry.summary}>
                            {entry.summary}
                          </p>
                          {entry.payload ? (
                            <details className="mt-1">
                              <summary className="cursor-pointer text-[11px] font-medium text-primary">
                                View data
                              </summary>
                              <pre className="mt-1 max-h-56 overflow-auto rounded-md bg-muted/60 p-2 text-[10px] leading-relaxed">
                                {JSON.stringify(entry.payload, null, 2)}
                              </pre>
                            </details>
                          ) : null}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>

              <div className="flex items-center justify-between gap-3 text-xs text-muted-foreground">
                <span>{result.total} entries</span>
                <div className="flex items-center gap-2">
                  <Button
                    nativeButton={false}
                    variant="outline"
                    size="sm"
                    disabled={page <= 1}
                    render={<Link href={makeHref(page - 1)} />}
                  >
                    Previous
                  </Button>
                  <span>
                    Page {result.page} of {result.pageCount}
                  </span>
                  <Button
                    nativeButton={false}
                    variant="outline"
                    size="sm"
                    disabled={page >= result.pageCount}
                    render={<Link href={makeHref(page + 1)} />}
                  >
                    Next
                  </Button>
                </div>
              </div>
            </>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
