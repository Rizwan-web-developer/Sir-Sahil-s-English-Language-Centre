/**
 * SELC WhatsApp worker (24/7 process, run under PM2).
 *
 * Responsibilities
 *  - Keep a whatsapp-web.js session alive and publish QR/status to `settings`.
 *  - Drain `whatsapp_jobs` with an 8-20s random gap, daily cap and retries.
 *  - Pause sending while disconnected; resume automatically when reconnected.
 *
 * Usage
 *   node worker/whatsapp-worker.mjs              # real session
 *   node worker/whatsapp-worker.mjs --dry-run    # simulate sends (QA, no phone)
 *   node worker/whatsapp-worker.mjs --once       # drain the queue then exit
 */
import { config } from "dotenv";
import { setTimeout as delay } from "node:timers/promises";
import { createClient } from "@supabase/supabase-js";

config({ path: ".env.local" });
config();

const DRY_RUN = process.argv.includes("--dry-run");
const ONCE = process.argv.includes("--once");

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL;
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
  console.error("Missing NEXT_PUBLIC_SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY");
  process.exit(1);
}

const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});

const TZ = "Asia/Karachi";
const MIN_DELAY_MS = 8_000;
const MAX_DELAY_MS = 20_000;
const MAX_ATTEMPTS = 2;

let client = null;
let isReady = false;
let isConnecting = false;
let reconnectDelay = 5_000;

const todayInKarachi = () =>
  new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());

const randomDelayMs = () => MIN_DELAY_MS + Math.floor(Math.random() * (MAX_DELAY_MS - MIN_DELAY_MS + 1));

async function setSetting(key, value) {
  await supabase.from("settings").upsert({ key, value }, { onConflict: "key" });
}

async function getSetting(key, fallback = null) {
  const { data } = await supabase.from("settings").select("value").eq("key", key).maybeSingle();
  return data?.value ?? fallback;
}

async function heartbeat(extra = {}) {
  await setSetting("whatsapp_worker_seen", new Date().toISOString());
  if (Object.keys(extra).length > 0) {
    for (const [key, value] of Object.entries(extra)) await setSetting(key, value);
  }
}

async function initClient() {
  if (DRY_RUN || isConnecting) return;
  isConnecting = true;
  isReady = false;
  await heartbeat({ whatsapp_status: "waiting_qr" });

  const { default: pkg } = await import("whatsapp-web.js");
  const { Client, LocalAuth } = pkg;
  const QRCode = (await import("qrcode")).default;

  client = new Client({
    authStrategy: new LocalAuth({ dataPath: process.env.WHATSAPP_SESSION_PATH || ".wwebjs_auth" }),
    puppeteer: {
      headless: true,
      args: ["--no-sandbox", "--disable-setuid-sandbox", "--disable-dev-shm-usage", "--disable-gpu"],
    },
  });

  client.on("qr", async (qr) => {
    try {
      const dataUrl = await QRCode.toDataURL(qr);
      await heartbeat({ whatsapp_qr: dataUrl, whatsapp_status: "waiting_qr" });
      console.log("[whatsapp] QR refreshed — scan from Linked Devices");
    } catch (error) {
      console.error("[whatsapp] QR error", error);
    }
  });

  client.on("ready", async () => {
    isReady = true;
    reconnectDelay = 5_000;
    await heartbeat({
      whatsapp_status: "connected",
      whatsapp_qr: null,
      whatsapp_queue_paused: false,
      whatsapp_last_error: null,
    });
    console.log("[whatsapp] connected");
  });

  client.on("authenticated", () => console.log("[whatsapp] authenticated"));

  client.on("auth_failure", async (message) => {
    console.error("[whatsapp] auth failure", message);
    isReady = false;
    // Keep reconnecting (do NOT set "disconnected" - that is the manual-off
    // signal). The session may need a fresh QR after an auth failure.
    await heartbeat({ whatsapp_status: "waiting_qr", whatsapp_queue_paused: true, whatsapp_last_error: String(message) });
    try { await client.destroy(); } catch {}
    client = null;
  });

  client.on("disconnected", async (reason) => {
    console.error("[whatsapp] disconnected", reason);
    isReady = false;
    // Unexpected disconnect: auto-reconnect. Only the Disconnect button sets the
    // "disconnected" status, which the main loop treats as a manual stop.
    await heartbeat({ whatsapp_status: "reconnecting", whatsapp_queue_paused: true, whatsapp_last_error: String(reason) });
    try { await client.destroy(); } catch {}
    client = null;
  });

  try {
    await client.initialize();
  } catch (error) {
    console.error("[whatsapp] initialize failed", error);
    isReady = false;
    await heartbeat({ whatsapp_status: "reconnecting", whatsapp_queue_paused: true, whatsapp_last_error: String(error) });
  } finally {
    isConnecting = false;
  }
}

async function sentTodayCount() {
  const today = todayInKarachi();
  const { count } = await supabase
    .from("reminder_log")
    .select("id", { count: "exact", head: true })
    .eq("status", "sent")
    .gte("sent_at", `${today}T00:00:00+05:00`)
    .lte("sent_at", `${today}T23:59:59.999+05:00`);
  return Number(count ?? 0);
}

async function nextJob() {
  const { data } = await supabase
    .from("whatsapp_jobs")
    .select("id, reminder_log_id, recipient_number, message, attempts, max_attempts")
    .eq("status", "queued")
    .lt("attempts", MAX_ATTEMPTS)
    .lte("scheduled_for", new Date().toISOString())
    .order("scheduled_for", { ascending: true })
    .limit(1);
  return data?.[0] ?? null;
}

async function sendViaClient(number, message) {
  if (DRY_RUN) {
    console.log(`[dry-run] would send to ${number}: ${String(message).slice(0, 60)}...`);
    return;
  }
  if (!client || !isReady) throw new Error("WhatsApp client is not ready");
  await client.sendMessage(`${String(number).replace(/\D/g, "")}@c.us`, String(message));
}

async function processQueueOnce() {
  if (!DRY_RUN && (!isReady || isConnecting)) return false;
  if (!DRY_RUN && Boolean(await getSetting("whatsapp_queue_paused", false))) return false;

  const cap = Number(await getSetting("whatsapp_daily_cap", 800)) || 800;
  if ((await sentTodayCount()) >= cap) {
    console.log("[queue] daily cap reached — waiting for tomorrow");
    return false;
  }

  const job = await nextJob();
  if (!job) return false;

  await supabase.from("whatsapp_jobs").update({ status: "sending" }).eq("id", job.id);

  try {
    // Re-check the fee right before sending: never chase a paid student.
    if (job.reminder_log_id) {
      const { data: log } = await supabase.from("reminder_log").select("fee_id").eq("id", job.reminder_log_id).maybeSingle();
      if (log?.fee_id) {
        const { data: fee } = await supabase.from("fee_records").select("status").eq("id", log.fee_id).maybeSingle();
        if (fee && !["pending", "partial", "overdue"].includes(String(fee.status))) {
          // Terminal state: `queued` is the only status nextJob() picks up, so
          // this job is never reprocessed (previously it was re-read forever).
          await supabase.from("whatsapp_jobs").update({ status: "paused", last_error: "Fee paid before send" }).eq("id", job.id);
          await supabase.from("reminder_log").update({ status: "skipped", error: "Fee paid before send" }).eq("id", job.reminder_log_id);
          console.log("[queue] skipped (fee already paid)");
          return true;
        }
      }
    }

    await sendViaClient(job.recipient_number, job.message);

    const now = new Date().toISOString();
    await supabase.from("whatsapp_jobs").update({ status: "sent", sent_at: now, last_error: null }).eq("id", job.id);
    if (job.reminder_log_id) {
      await supabase.from("reminder_log").update({ status: "sent", sent_at: now, error: null }).eq("id", job.reminder_log_id);
    }
    console.log("[queue] sent", job.recipient_number);
    return true;
  } catch (error) {
    const attempts = Number(job.attempts ?? 0) + 1;
    const exhausted = attempts >= Number(job.max_attempts ?? MAX_ATTEMPTS);
    const message = error instanceof Error ? error.message : String(error);
    await supabase
      .from("whatsapp_jobs")
      .update({
        status: exhausted ? "failed" : "queued",
        attempts,
        last_error: message,
        scheduled_for: new Date(Date.now() + 60_000).toISOString(),
      })
      .eq("id", job.id);
    if (exhausted && job.reminder_log_id) {
      await supabase.from("reminder_log").update({ status: "failed", error: message }).eq("id", job.reminder_log_id);
    }
    console.error("[queue] send failed", message);
    return true;
  }
}

async function drainOnce() {
  let processed = 0;
  while (await processQueueOnce()) processed++;
  return processed;
}

/**
 * A crash or PM2 restart while a job was marked `sending` used to leave it stuck
 * forever (nextJob only looks at `queued`). Requeue anything abandoned.
 */
async function recoverStaleJobs() {
  const cutoff = new Date(Date.now() - 5 * 60_000).toISOString();
  const { data } = await supabase
    .from("whatsapp_jobs")
    .update({ status: "queued", last_error: "Worker restarted mid-send" })
    .eq("status", "sending")
    .lt("updated_at", cutoff)
    .select("id");
  if (data?.length) console.log(`[queue] recovered ${data.length} stale job(s)`);
}

async function main() {
  console.log(`[worker] starting${DRY_RUN ? " (dry-run)" : ""}${ONCE ? " (once)" : ""}`);
  await recoverStaleJobs().catch((error) => console.error("[worker] recover failed", error));

  if (ONCE) {
    const processed = await drainOnce();
    console.log(`[worker] processed ${processed} job(s)`);
    return;
  }

  if (!DRY_RUN) await initClient();

  for (;;) {
    try {
      await heartbeat();

      // Honour an owner "Disconnect" click: close the live session so the next
      // Connect produces a fresh QR instead of silently reusing the old one.
      if (!DRY_RUN && isReady) {
        const desired = String(await getSetting("whatsapp_status", "connected"));
        if (desired === "disconnected") {
          console.log("[whatsapp] disconnect requested — closing session");
          isReady = false;
          try { await client?.destroy(); } catch {}
          client = null;
          continue;
        }
      }

      if (!DRY_RUN && !isReady && !isConnecting) {
        const desired = String(await getSetting("whatsapp_status", "disconnected"));
        if (desired !== "disconnected" || client) {
          console.log(`[worker] reconnecting (status=${desired})...`);
          await initClient().catch((error) => console.error("[worker] reconnect failed", error));
        }
        await delay(reconnectDelay);
        reconnectDelay = Math.min(reconnectDelay * 2, 60_000);
        continue;
      }

      const processed = await processQueueOnce();
      if (processed) {
        const ms = randomDelayMs();
        console.log(`[queue] throttle ${ms}ms`);
        await delay(ms);
      } else {
        await delay(isReady || DRY_RUN ? 3_000 : 10_000);
      }
    } catch (error) {
      console.error("[worker] loop error", error);
      await delay(10_000);
    }
  }
}

main().catch((error) => {
  console.error("[worker] fatal", error);
  process.exit(1);
});
