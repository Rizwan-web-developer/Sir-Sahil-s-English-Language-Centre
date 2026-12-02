import "dotenv/config";
import { setTimeout as delay } from "node:timers/promises";
import { createClient } from "@supabase/supabase-js";
import pkg from "whatsapp-web.js";
import QRCode from "qrcode";

const { Client, LocalAuth } = pkg;

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL;
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
  console.error("Missing SUPABASE_URL/NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY");
  process.exit(1);
}

const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});

const TZ = "Asia/Karachi";
function todayInKarachi() {
  return new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
}
function randomDelayMs() { return 8000 + Math.floor(Math.random() * 12001); } // 8-20s
async function setSetting(key, value) {
  await supabase.from("settings").upsert({ key, value }, { onConflict: "key" });
}
async function getSetting(key, fallback = null) {
  const { data } = await supabase.from("settings").select("value").eq("key", key).maybeSingle();
  return data?.value ?? fallback;
}

let client = null;
let isReady = false;
let isConnecting = false;
let paused = false;

async function initClient() {
  if (isConnecting) return;
  isConnecting = true;
  isReady = false;
  await setSetting("whatsapp_status", "waiting_qr");

  client = new Client({
    authStrategy: new LocalAuth({ dataPath: process.env.WHATSAPP_SESSION_PATH || ".wwebjs_auth" }),
    puppeteer: {
      headless: true,
      args: ["--no-sandbox", "--disable-setuid-sandbox", "--disable-dev-shm-usage"],
    },
  });

  client.on("qr", async (qr) => {
    try {
      const dataUrl = await QRCode.toDataURL(qr);
      await setSetting("whatsapp_qr", dataUrl);
      await setSetting("whatsapp_status", "waiting_qr");
      console.log("[whatsapp] QR updated");
    } catch (e) {
      console.error("[whatsapp] QR error", e);
    }
  });

  client.on("ready", async () => {
    isReady = true;
    paused = false;
    await setSetting("whatsapp_status", "connected");
    await setSetting("whatsapp_qr", null);
    await setSetting("whatsapp_queue_paused", false);
    console.log("[whatsapp] connected");
  });

  client.on("authenticated", () => console.log("[whatsapp] authenticated"));
  client.on("auth_failure", async (m) => {
    console.error("[whatsapp] auth_failure", m);
    isReady = false;
    await setSetting("whatsapp_status", "disconnected");
  });
  client.on("disconnected", async (reason) => {
    console.error("[whatsapp] disconnected", reason);
    isReady = false;
    paused = true;
    await setSetting("whatsapp_status", "disconnected");
    await setSetting("whatsapp_queue_paused", true);
  });

  await client.initialize();
  isConnecting = false;
}

async function getDailySentCount() {
  const today = todayInKarachi();
  const start = `${today}T00:00:00+05:00`;
  const end = `${today}T23:59:59.999+05:00`;
  const { count } = await supabase.from("reminder_log").select("id", { count: "exact", head: true }).eq("status", "sent").gte("sent_at", start).lte("sent_at", end);
  return Number(count ?? 0);
}

async function processQueueOnce() {
  if (!isReady || paused) return;
  const dailyCap = Number(await getSetting("whatsapp_daily_cap", 800)) || 800;
  const sentToday = await getDailySentCount();
  if (sentToday >= dailyCap) {
    console.log("[queue] daily cap reached");
    return;
  }

  const { data: jobs } = await supabase
    .from("whatsapp_jobs")
    .select("id, reminder_log_id, recipient_number, message, attempts, max_attempts")
    .in("status", ["queued", "failed"])
    .lt("attempts", 2)
    .order("scheduled_for", { ascending: true })
    .limit(1);

  const job = jobs?.[0];
  if (!job) return;

  await supabase.from("whatsapp_jobs").update({ status: "sending", updated_at: new Date().toISOString() }).eq("id", job.id);
  try {
    // Final fee status re-check if linked to reminder
    if (job.reminder_log_id) {
      const { data: log } = await supabase.from("reminder_log").select("fee_id").eq("id", job.reminder_log_id).maybeSingle();
      if (log?.fee_id) {
        const { data: fee } = await supabase.from("fee_records").select("status").eq("id", log.fee_id).maybeSingle();
        if (fee && !["pending", "partial", "overdue"].includes(String(fee.status))) {
          await supabase.from("whatsapp_jobs").update({ status: "failed", last_error: "Fee paid before send" }).eq("id", job.id);
          await supabase.from("reminder_log").update({ status: "skipped", error: "Fee paid before send" }).eq("id", job.reminder_log_id);
          return;
        }
      }
    }

    const chatId = `${String(job.recipient_number).replace(/\D/g, "")}@c.us`;
    await client.sendMessage(chatId, String(job.message));
    await supabase.from("whatsapp_jobs").update({ status: "sent", sent_at: new Date().toISOString(), last_error: null }).eq("id", job.id);
    if (job.reminder_log_id) {
      await supabase.from("reminder_log").update({ status: "sent", sent_at: new Date().toISOString(), error: null }).eq("id", job.reminder_log_id);
    }
    console.log("[queue] sent", job.recipient_number);
  } catch (e) {
    const attempts = Number(job.attempts ?? 0) + 1;
    const failed = attempts >= Number(job.max_attempts ?? 2);
    await supabase.from("whatsapp_jobs").update({
      status: failed ? "failed" : "queued",
      attempts,
      last_error: e instanceof Error ? e.message : String(e),
      scheduled_for: new Date(Date.now() + 60000).toISOString(),
    }).eq("id", job.id);
    if (failed && job.reminder_log_id) {
      await supabase.from("reminder_log").update({ status: "failed", error: e instanceof Error ? e.message : String(e) }).eq("id", job.reminder_log_id);
    }
    console.error("[queue] send failed", e);
  }

  const ms = randomDelayMs();
  console.log(`[queue] waiting ${ms}ms`);
  await delay(ms);
}

async function main() {
  console.log("[worker] starting WhatsApp worker");
  await initClient();

  // Poll queue forever
  while (true) {
    try {
      const desired = String(await getSetting("whatsapp_status", "disconnected"));
      if (desired === "waiting_qr" && !isReady && !isConnecting) {
        await initClient().catch((e) => console.error(e));
      }
      await processQueueOnce();
    } catch (e) {
      console.error("[worker] loop error", e);
    }
    await delay(isReady ? 3000 : 10000);
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});