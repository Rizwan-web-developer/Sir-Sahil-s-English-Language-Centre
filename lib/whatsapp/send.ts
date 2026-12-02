import "server-only";

export type WhatsAppSendResult =
  | { ok: true; providerId?: string }
  | { ok: false; error: string };

/**
 * Provider-agnostic WhatsApp sender. Replace implementation to swap providers
 * (whatsapp-web.js / Baileys worker / official Cloud API) without touching callers.
 */
export async function sendWhatsApp(number: string, message: string): Promise<WhatsAppSendResult> {
  const provider = (process.env.WHATSAPP_PROVIDER ?? "log").toLowerCase();

  if (provider === "log") {
    console.info("[whatsapp:log]", { number, message });
    return { ok: true, providerId: `log:${Date.now()}` };
  }

  if (provider === "webhook") {
    const url = process.env.WHATSAPP_WEBHOOK_URL;
    const token = process.env.WHATSAPP_WEBHOOK_TOKEN;
    if (!url) return { ok: false, error: "WHATSAPP_WEBHOOK_URL is not configured." };
    const res = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify({ number, message }),
    });
    if (!res.ok) return { ok: false, error: `Webhook failed (${res.status})` };
    return { ok: true };
  }

  // whatsapp-web.js / Baileys should run in a persistent worker process.
  // The worker polls whatsapp_jobs table and calls the local provider.
  return { ok: false, error: `WhatsApp provider "${provider}" is not configured on this runtime.` };
}