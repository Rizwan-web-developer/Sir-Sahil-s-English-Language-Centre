import "server-only";

import { createAdminClient } from "@/lib/supabase/admin";
import { todayInKarachi } from "@/lib/format";
import { normalizePakistaniNumber } from "@/lib/whatsapp/number";
import { sendWhatsApp } from "@/lib/whatsapp/send";

type FeeRow = {
  id: string;
  student_id: string;
  period_month: string;
  due_date: string;
  amount_due: number;
  discount: number;
  status: string;
};

type StudentRow = {
  id: string;
  full_name: string;
  student_whatsapp: string | null;
  guardian_whatsapp: string | null;
  whatsapp: string | null;
  parent_phone: string | null;
  phone: string | null;
  status: string;
  is_archived: boolean;
};

function addDays(dateStr: string, days: number) {
  const d = new Date(`${dateStr.slice(0, 10)}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function monthLabel(periodMonth: string) {
  const d = new Date(`${periodMonth.slice(0, 7)}-01T00:00:00Z`);
  return d.toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: "Asia/Karachi" });
}

function renderTemplate(tpl: string, vars: Record<string, string>) {
  return tpl.replace(/\{(\w+)\}/g, (_, k) => vars[k] ?? "");
}

const BEFORE_TEMPLATES = [
  "Assalam-o-Alaikum {name}, {institute} ki {month} fee Rs. {amount} ki due date {dueDate} hai. Barah-e-meharbani waqt par ada kar dein. Shukriya.",
  "Dear {name}, yeh yaad-dihani hai ke {month} ki fee Rs. {amount} {dueDate} tak ada karni hai. {institute}.",
  "{name} ke liye reminder: {month} fee Rs. {amount}, due date {dueDate}. Meharbani kar ke time par jama karwa dein. - {institute}",
];

const AFTER_TEMPLATES = [
  "Assalam-o-Alaikum {name}, {month} ki fee Rs. {amount} abhi tak ada nahi hui (due date {dueDate} thi). Barah-e-meharbani jald ada kar dein. {institute}.",
  "Dear {name}, {institute} se reminder: {month} fee Rs. {amount} due date {dueDate} guzar chuki hai. Please fee jald clear kar dein.",
  "{name}, aap ki {month} fee Rs. {amount} abhi unpaid hai. Due date {dueDate} thi. Meharbani farma kar office se rabta kar ke fee ada kar dein. - {institute}",
];

function pickTemplate(type: "before" | "after") {
  const arr = type === "before" ? BEFORE_TEMPLATES : AFTER_TEMPLATES;
  return arr[Math.floor(Math.random() * arr.length)];
}

function isUnpaid(status: string) {
  return ["pending", "partial", "overdue"].includes(status);
}

export async function runDailyFeeReminders() {
  const supabase = createAdminClient();
  const today = todayInKarachi();

  const { data: feeRows, error: feeErr } = await supabase
    .from("fee_records")
    .select("id, student_id, period_month, due_date, amount_due, discount, status")
    .in("status", ["pending", "partial", "overdue"]);
  if (feeErr) throw feeErr;

  const fees = (feeRows ?? []) as FeeRow[];
  const studentIds = Array.from(new Set(fees.map((f) => f.student_id)));
  if (studentIds.length === 0) return { queued: 0, sent: 0, skipped: 0, failed: 0 };

  const [{ data: studentRows }, { data: settingRows }] = await Promise.all([
    supabase.from("students").select("id, full_name, student_whatsapp, guardian_whatsapp, whatsapp, parent_phone, phone, status, is_archived").in("id", studentIds),
    supabase.from("settings").select("key, value").in("key", ["institute_name", "whatsapp_daily_cap"]),
  ]);

  const students = new Map<string, StudentRow>();
  for (const s of (studentRows ?? []) as StudentRow[]) students.set(s.id, s);
  const settings: Record<string, unknown> = {};
  for (const r of (settingRows ?? []) as Array<{ key: string; value: unknown }>) settings[r.key] = r.value;
  const instituteName = typeof settings.institute_name === "string" ? settings.institute_name : "Sir Sahil's English Language Centre";
  const dailyCap = Math.max(1, Number(settings.whatsapp_daily_cap ?? 800) || 800);

  // Count sent today (Asia/Karachi day boundaries approximated by UTC date of sent_at; good enough, can be refined)
  const startOfDay = `${today}T00:00:00+05:00`;
  const endOfDay = `${today}T23:59:59.999+05:00`;
  const { count: sentTodayCount } = await supabase
    .from("reminder_log")
    .select("id", { count: "exact", head: true })
    .eq("status", "sent")
    .gte("sent_at", startOfDay)
    .lte("sent_at", endOfDay);
  let remainingCap = Math.max(0, dailyCap - Number(sentTodayCount ?? 0));

  let queued = 0, sent = 0, skipped = 0, failed = 0;

  for (const fee of fees) {
    const student = students.get(fee.student_id);
    if (!student || student.is_archived || student.status !== "active") { skipped++; continue; }

    const dueDate = String(fee.due_date).slice(0, 10);
    const beforeDay = addDays(dueDate, -5);
    const afterDay = addDays(dueDate, 5);
    const type: "before" | "after" | null = today === beforeDay ? "before" : today === afterDay ? "after" : null;
    if (!type) continue;

    // Re-check status right before sending/queuing
    const { data: freshFee } = await supabase.from("fee_records").select("id, status, amount_due, discount, period_month, due_date").eq("id", fee.id).maybeSingle();
    const fresh = freshFee as FeeRow | null;
    if (!fresh || !isUnpaid(String(fresh.status))) { skipped++; continue; }

    const recipients: Array<{ number: string; role: "student" | "guardian" }> = [];
    const studentNum = normalizePakistaniNumber(student.student_whatsapp ?? student.whatsapp ?? student.phone);
    const guardianNum = normalizePakistaniNumber(student.guardian_whatsapp ?? student.parent_phone);
    if (studentNum) recipients.push({ number: studentNum, role: "student" });
    if (guardianNum && guardianNum !== studentNum) recipients.push({ number: guardianNum, role: "guardian" });

    if (recipients.length === 0) {
      await supabase.from("reminder_log").upsert({
        fee_id: fee.id, type, recipient_number: "invalid", recipient_role: "student", status: "skipped", error: "No valid WhatsApp number", sent_at: new Date().toISOString(),
      }, { onConflict: "fee_id,type,recipient_number", ignoreDuplicates: true });
      skipped++;
      continue;
    }

    const amount = Math.max(0, Number(fresh.amount_due) - Number(fresh.discount));
    const vars = {
      name: student.full_name,
      month: monthLabel(String(fresh.period_month)),
      amount: String(Math.round(amount)),
      dueDate,
      institute: instituteName,
    };

    for (const r of recipients) {
      const { data: existingLog } = await supabase
        .from("reminder_log")
        .select("id, status")
        .eq("fee_id", fee.id)
        .eq("type", type)
        .eq("recipient_number", r.number)
        .maybeSingle();
      if (existingLog && String((existingLog as { status?: string }).status) === "sent") { skipped++; continue; }

      if (remainingCap <= 0) {
        await supabase.from("reminder_log").upsert({
          fee_id: fee.id, type, recipient_number: r.number, recipient_role: r.role, status: "skipped", error: "Daily cap reached",
        }, { onConflict: "fee_id,type,recipient_number", ignoreDuplicates: false });
        skipped++;
        continue;
      }

      const message = renderTemplate(pickTemplate(type), vars);
      const logPayload = {
        fee_id: fee.id, type, recipient_number: r.number, recipient_role: r.role, status: "pending", message, error: null,
      };
      const { data: logRow } = await supabase.from("reminder_log").upsert(logPayload, { onConflict: "fee_id,type,recipient_number" }).select("id").single();
      const logId = (logRow as { id?: string } | null)?.id;

      // Send with small random delay; in serverless cron keep it short to avoid timeout
      const delayMs = 500 + Math.floor(Math.random() * 1500);
      await new Promise((res) => setTimeout(res, delayMs));

      // Final status re-check before send
      const { data: finalFee } = await supabase.from("fee_records").select("status").eq("id", fee.id).maybeSingle();
      if (!finalFee || !isUnpaid(String((finalFee as { status?: string }).status))) {
        if (logId) await supabase.from("reminder_log").update({ status: "skipped", error: "Fee paid before send" }).eq("id", logId);
        skipped++;
        continue;
      }

      let result = await sendWhatsApp(r.number, message);
      let attempts = 1;
      while (!result.ok && attempts < 2) {
        attempts++;
        await new Promise((res) => setTimeout(res, 1000));
        result = await sendWhatsApp(r.number, message);
      }

      if (result.ok) {
        if (logId) await supabase.from("reminder_log").update({ status: "sent", sent_at: new Date().toISOString(), error: null }).eq("id", logId);
        sent++; remainingCap--;
      } else {
        if (logId) await supabase.from("reminder_log").update({ status: "failed", error: result.error }).eq("id", logId);
        failed++;
      }
      queued++;
    }
  }

  return { queued, sent, skipped, failed, remainingCap };
}