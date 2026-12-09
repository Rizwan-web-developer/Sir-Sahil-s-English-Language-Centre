"use client";

import { useEffect, useState, useTransition } from "react";
import { toast } from "sonner";
import { QrCodeIcon, RefreshCwIcon, SendIcon, ShieldAlertIcon, UnplugIcon } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";

type Status = {
  status: string;
  qr?: string | null;
  message?: string;
  error?: string;
  workerOnline?: boolean;
  paused?: boolean;
  lastError?: string | null;
  queue?: { queued: number; sentToday: number; failed: number };
};

type Props = {
  /** Only this specific owner account may start/stop the WhatsApp session or send tests. */
  canManage?: boolean;
  managerEmail?: string;
};

export function WhatsAppSettingsCard({ canManage = false, managerEmail = "owner@gmail.com" }: Props) {
  const [data, setData] = useState<Status>({ status: "disconnected" });
  const [testNumber, setTestNumber] = useState("");
  const [isPending, startTransition] = useTransition();

  async function load() {
    try {
      const res = await fetch("/api/whatsapp/status", { cache: "no-store" });
      const json = (await res.json().catch(() => ({}))) as Status;
      if (!res.ok) {
        setData({ status: "disconnected", message: json.error ?? "Could not fetch WhatsApp status." });
        return;
      }
      setData(json);
    } catch {
      setData({ status: "disconnected", message: "Could not fetch WhatsApp status." });
    }
  }

  useEffect(() => {
    const t = setInterval(() => void load(), 5000);
    void (async () => { await load(); })();
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps, react-hooks/set-state-in-effect
  }, []);

  function action(path: string, body?: unknown) {
    if (!canManage) {
      toast.error(`Only ${managerEmail} can change the WhatsApp connection.`);
      return;
    }
    startTransition(async () => {
      try {
        const res = await fetch(path, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: body ? JSON.stringify(body) : undefined,
        });
        const json = (await res.json().catch(() => ({}))) as { error?: string; message?: string };
        if (!res.ok) {
          toast.error(json.error ?? "Action failed");
          return;
        }
        toast.success(json.message ?? "Done");
        await load();
      } catch {
        toast.error("Network error. Please try again.");
      }
    });
  }

  const status = String(data.status ?? "disconnected");
  const badgeVariant = status === "connected" ? "default" : status === "waiting_qr" ? "outline" : "destructive";

  return (
    <Card>
      <CardHeader>
        <CardTitle>WhatsApp connection</CardTitle>
        <CardDescription>Connect the owner&apos;s WhatsApp for fee reminders. Requires the WhatsApp worker process (PM2/VPS).</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm text-muted-foreground">Status:</span>
          <Badge variant={badgeVariant} className="capitalize">{status.replace("_", " ")}</Badge>
          <Badge variant={data.workerOnline ? "outline" : "destructive"}>
            Worker {data.workerOnline ? "online" : "offline"}
          </Badge>
          <Button type="button" variant="ghost" size="sm" onClick={() => void load()}><RefreshCwIcon className="size-4" />Refresh</Button>
        </div>

        {!canManage ? (
          <div className="flex items-start gap-2 rounded-lg border border-dashed p-3 text-xs text-muted-foreground">
            <ShieldAlertIcon className="mt-0.5 size-4 shrink-0" />
            <span>Only <strong>{managerEmail}</strong> can connect or disconnect WhatsApp. You can see the live status here.</span>
          </div>
        ) : null}

        {data.queue ? (
          <p className="text-xs text-muted-foreground">
            Queued: <strong>{data.queue.queued}</strong> · Sent today: <strong>{data.queue.sentToday}</strong> · Failed: <strong>{data.queue.failed}</strong>
          </p>
        ) : null}

        {data.lastError ? <p className="text-xs text-destructive">Last error: {data.lastError}</p> : null}

        {data.qr ? (
          <div className="space-y-2">
            <p className="text-sm text-muted-foreground">Scan this QR with WhatsApp (Linked Devices).</p>
            <div className="rounded-lg border bg-white p-3 inline-block">
              {/* QR is provided as data URL or text by worker */}
              {String(data.qr).startsWith("data:") ? <img src={String(data.qr)} alt="WhatsApp QR" className="size-56" /> : <pre className="text-xs whitespace-pre-wrap">{String(data.qr)}</pre>}
            </div>
          </div>
        ) : null}

        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" disabled={isPending || !canManage} onClick={() => action("/api/whatsapp/connect")}><QrCodeIcon className="size-4" />Connect WhatsApp</Button>
          <Button type="button" variant="outline" disabled={isPending || !canManage} onClick={() => action("/api/whatsapp/disconnect")}><UnplugIcon className="size-4" />Disconnect / Re-link</Button>
        </div>

        <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
          <div className="space-y-1.5 flex-1">
            <p className="text-sm font-medium">Send test message</p>
            <Input value={testNumber} onChange={(e) => setTestNumber(e.target.value)} placeholder="923001234567" disabled={!canManage} />
          </div>
          <Button type="button" disabled={isPending || !canManage || !testNumber.trim()} onClick={() => action("/api/whatsapp/test", { number: testNumber })}><SendIcon className="size-4" />Send test</Button>
        </div>

        {data.message ? <p className="text-xs text-muted-foreground">{data.message}</p> : null}
      </CardContent>
    </Card>
  );
}
