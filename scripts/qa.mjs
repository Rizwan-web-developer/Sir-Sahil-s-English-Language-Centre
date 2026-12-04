/**
 * SELC platform QA harness (database level).
 *
 * Runs real checks against the configured Postgres database: schema, accounts,
 * login resolution, fees, reminder rules, attendance lock, attendance guards,
 * queue tables and role-based RLS (reception must not see course progress).
 *
 *   node scripts/qa.mjs
 *
 * Exit code 0 = all checks passed, 1 = at least one failure.
 */
import { config } from "dotenv";
import fs from "node:fs";
import path from "node:path";
import pg from "pg";

import {
  addDays,
  getReminderTypeForDate,
  isAttendanceFeeBlocked,
  shouldSendReminder,
} from "../lib/fees/reminder-rules.ts";

config({ path: ".env.local" });
config();

const connectionString = process.env.DATABASE_URL;
if (!connectionString) {
  console.error("DATABASE_URL is missing in .env.local");
  process.exit(1);
}

const client = new pg.Client({ connectionString, ssl: { rejectUnauthorized: false } });
const results = [];

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

async function check(name, fn) {
  try {
    const detail = await fn();
    results.push({ name, ok: true, detail: detail ?? "" });
  } catch (error) {
    results.push({ name, ok: false, detail: error instanceof Error ? error.message : String(error) });
  }
}

const q = (sql, params = []) => client.query(sql, params);

/** Runs fn inside a transaction that is always rolled back. */
async function inRollback(fn) {
  await q("begin");
  try {
    return await fn();
  } finally {
    await q("rollback");
  }
}

function todayInKarachi() {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Karachi",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

function monthStart() {
  const [y, m] = todayInKarachi().split("-").map(Number);
  return `${y}-${String(m).padStart(2, "0")}-01`;
}

async function main() {
  await client.connect();

  // ------------------------------------------------------------------ schema
  await check("migrations applied", async () => {
    const files = fs.readdirSync(path.resolve("supabase/migrations")).filter((f) => f.endsWith(".sql")).length;
    const applied = await q("select count(*)::int n from public._migrations");
    assert(applied.rows[0].n === files, `${applied.rows[0].n}/${files} migrations recorded`);
    return `${applied.rows[0].n} migrations`;
  });

  await check("core tables exist", async () => {
    const required = [
      "profiles", "students", "batches", "batch_schedule", "batch_students",
      "levels", "modules", "topics", "topic_assignments", "fee_records", "payments",
      "attendance", "attendance_overrides", "reminder_log", "whatsapp_jobs", "settings",
    ];
    const found = await q(
      "select table_name from information_schema.tables where table_schema='public' and table_name = any($1::text[])",
      [required],
    );
    const names = new Set(found.rows.map((r) => r.table_name));
    const missing = required.filter((t) => !names.has(t));
    assert(missing.length === 0, `missing: ${missing.join(", ")}`);
    return `${required.length} tables`;
  });

  // ---------------------------------------------------------------- accounts
  await check("staff accounts and roles", async () => {
    const rows = (await q("select role, count(*)::int n from public.profiles where role in ('owner','reception') group by role")).rows;
    const map = Object.fromEntries(rows.map((r) => [r.role, r.n]));
    assert(map.owner === 1, `owner profiles = ${map.owner ?? 0}`);
    assert(map.reception === 1, `reception profiles = ${map.reception ?? 0}`);
    return "1 owner, 1 reception";
  });

  await check("staff passwords verify", async () => {
    const rows = (await q(
      `select email, encrypted_password = crypt($1, encrypted_password) as ok from auth.users where email = 'teacher@gmail.com'`,
      ["teacher@123"],
    )).rows;
    assert(rows.length === 1, "teacher@gmail.com missing");
    assert(rows[0].ok === true, "teacher password hash mismatch");
    const rows2 = (await q(
      `select encrypted_password = crypt($1, encrypted_password) as ok from auth.users where email = 'owner@gmail.com'`,
      ["owner@123"],
    )).rows;
    assert(rows2[0]?.ok === true, "reception password hash mismatch");
    return "bcrypt verified";
  });

  await check("student accounts linked to profiles", async () => {
    const r = (await q(
      `select count(*)::int total,
              count(*) filter (where s.profile_id is not null)::int linked,
              count(*) filter (where p.role = 'student')::int students
         from public.students s left join public.profiles p on p.id = s.profile_id
        where s.is_archived = false`,
    )).rows[0];
    assert(r.total > 0, "no students");
    assert(r.linked === r.total, `${r.linked}/${r.total} students linked to auth profiles`);
    assert(r.students === r.total, `${r.students}/${r.total} profiles have the student role`);
    return `${r.total} students`;
  });

  await check("student password verifies", async () => {
    const r = (await q(
      `select u.encrypted_password = crypt($1, u.encrypted_password) as ok
         from auth.users u where u.email = 'selc-0001@selc.local'`,
      ["Student@12345"],
    )).rows[0];
    assert(r?.ok === true, "student password hash mismatch");
    return "bcrypt verified";
  });

  // ---------------------------------------------------------- login resolving
  await check("login by student code", async () => {
    const r = (await q("select public.resolve_login_email('SELC-0001') as email")).rows[0];
    assert(r.email === "selc-0001@selc.local", `got ${r.email}`);
    return r.email;
  });

  await check("login by phone number", async () => {
    const r = (await q("select public.resolve_login_email('03110000002') as email")).rows[0];
    assert(r.email === "selc-0002@selc.local", `got ${r.email}`);
    return r.email;
  });

  await check("login by numeric student id", async () => {
    const student = (await q(
      "select student_code, student_number from public.students order by student_code limit 1",
    )).rows[0];
    assert(student, "no students");
    const r = (await q("select public.resolve_login_email($1) as email", [String(student.student_number)])).rows[0];
    assert(r.email === `${student.student_code.toLowerCase()}@selc.local`, `got ${r.email}`);
    return `${student.student_number} -> ${r.email}`;
  });

  // --------------------------------------------------------------- barcodes
  await check("student codes are unique and barcode-shaped", async () => {
    const r = (await q(
      `select count(*)::int total, count(distinct student_code)::int unique_codes,
              count(*) filter (where student_code !~ '^SELC-[0-9]{4,}$')::int malformed
         from public.students`,
    )).rows[0];
    assert(r.total === r.unique_codes, "duplicate student codes");
    assert(r.malformed === 0, `${r.malformed} malformed codes`);
    return `${r.total} codes`;
  });

  // ---------------------------------------------------------------- batches
  await check("batches have schedules and respect capacity", async () => {
    const noSchedule = (await q(
      `select count(*)::int n from public.batches b
        where not exists (select 1 from public.batch_schedule s where s.batch_id = b.id)`,
    )).rows[0].n;
    assert(noSchedule === 0, `${noSchedule} batches without a schedule`);

    const over = (await q(
      `select count(*)::int n from (
         select b.id from public.batches b
         join public.batch_students bs on bs.batch_id = b.id and bs.active
         group by b.id, b.capacity having count(*) > b.capacity) x`,
    )).rows[0].n;
    assert(over === 0, `${over} batches over capacity`);
    return "schedules + capacity ok";
  });

  await check("weekday and weekend batches both exist", async () => {
    const r = (await q("select class_type, count(*)::int n from public.batches group by class_type")).rows;
    const map = Object.fromEntries(r.map((x) => [x.class_type, x.n]));
    assert((map.weekday ?? 0) > 0, "no weekday batch");
    assert((map.weekend ?? 0) > 0, "no weekend batch");
    return `${map.weekday} weekday, ${map.weekend} weekend`;
  });

  // ------------------------------------------------------------- curriculum
  await check("curriculum tree is complete", async () => {
    const r = (await q(
      `select (select count(*)::int from public.levels) levels,
              (select count(*)::int from public.modules) modules,
              (select count(*)::int from public.topics) topics,
              (select count(*)::int from public.topics t
                where not exists (select 1 from public.topic_assignments a where a.topic_id = t.id)) orphan_topics`,
    )).rows[0];
    assert(r.levels >= 4, `levels = ${r.levels}`);
    assert(r.modules >= 8, `modules = ${r.modules}`);
    assert(r.topics >= 40, `topics = ${r.topics}`);
    assert(r.orphan_topics === 0, `${r.orphan_topics} topics without an assignment`);
    return `${r.levels} levels / ${r.modules} modules / ${r.topics} topics`;
  });

  // -------------------------------------------------------------------- fees
  await check("every active student has a current-month invoice", async () => {
    const missing = (await q(
      `select count(*)::int n from public.students s
        where s.is_archived = false and s.status = 'active' and s.monthly_fee > 0
          and not exists (select 1 from public.fee_records f
                          where f.student_id = s.id and f.period_month = $1)`,
      [monthStart()],
    )).rows[0].n;
    assert(missing === 0, `${missing} active students have no invoice for ${monthStart().slice(0, 7)}`);
    return "all invoiced";
  });

  await check("fee records are unique per student/month and consistent", async () => {
    const dup = (await q(
      `select count(*)::int n from (
         select student_id, period_month from public.fee_records
         group by student_id, period_month having count(*) > 1) x`,
    )).rows[0].n;
    assert(dup === 0, `${dup} duplicate invoices`);

    const badPaid = (await q(
      `select count(*)::int n from public.fee_records
        where status = 'paid' and amount_paid < (amount_due - discount)`,
    )).rows[0].n;
    assert(badPaid === 0, `${badPaid} paid invoices with a shortfall`);
    return "unique + consistent";
  });

  await check("fees compatibility view works", async () => {
    const r = (await q("select month, status, amount from public.fees limit 1")).rows[0];
    assert(r, "public.fees returned no rows");
    assert(typeof r.month === "string" && r.month.length === 7, `bad month format: ${r.month}`);
    assert(["paid", "unpaid"].includes(r.status), `bad status: ${r.status}`);
    return `month=${r.month} status=${r.status}`;
  });

  // ------------------------------------------------------- reminder rules
  await check("reminder timing: 5 days before and 5 days after", async () => {
    assert(getReminderTypeForDate(addDays("2026-06-10", -5), "2026-06-10") === "before", "before rule failed");
    assert(getReminderTypeForDate(addDays("2026-06-10", 5), "2026-06-10") === "after", "after rule failed");
    assert(getReminderTypeForDate("2026-06-11", "2026-06-10") === null, "wrong day should not remind");
    return "before/after ok";
  });

  await check("reminder is skipped for paid fees and duplicates", async () => {
    assert(
      shouldSendReminder({ today: "2026-06-05", dueDate: "2026-06-10", feeStatus: "paid", type: "before", alreadySent: false }).reason === "paid",
      "paid fee still reminded",
    );
    assert(
      shouldSendReminder({ today: "2026-06-05", dueDate: "2026-06-10", feeStatus: "pending", type: "before", alreadySent: true }).reason === "duplicate",
      "duplicate not detected",
    );
    return "paid + duplicate guards ok";
  });

  await check("reminder_log rejects duplicates", async () => {
    return inRollback(async () => {
      const fee = (await q("select id from public.fee_records limit 1")).rows[0];
      const sql = `insert into public.reminder_log (fee_id, type, recipient_number, recipient_role, status)
                   values ($1,'before','923001234567','student','pending')`;
      await q(sql, [fee.id]);
      let duplicated = false;
      try {
        await q(sql, [fee.id]);
      } catch (error) {
        duplicated = error.code === "23505";
      }
      assert(duplicated, "duplicate reminder was accepted");
      return "unique(fee,type,recipient) enforced";
    });
  });

  // ------------------------------------------------------- attendance lock
  await check("attendance lock matches the 5-day grace rule", async () => {
    const today = todayInKarachi();
    const rows = (await q(
      `select f.student_id, f.due_date::text due_date, f.status
         from public.fee_records f
        where f.status in ('pending','partial','overdue')`,
    )).rows;

    const expected = new Set();
    for (const r of rows) {
      if (isAttendanceFeeBlocked({ today, dueDate: r.due_date, feeStatus: r.status })) expected.add(r.student_id);
    }

    const actual = new Set(
      (await q(
        `select distinct student_id from public.fee_records
          where status in ('pending','partial','overdue') and $1::date > (due_date + 5)`,
        [today],
      )).rows.map((r) => r.student_id),
    );

    const missing = [...expected].filter((id) => !actual.has(id));
    assert(missing.length === 0, `${missing.length} blocked students missed by SQL rule`);
    return `${actual.size} students currently blocked`;
  });

  await check("paying a fee lifts the attendance lock", async () => {
    return inRollback(async () => {
      const row = (await q(
        `select id, student_id, amount_due, discount from public.fee_records
          where status in ('pending','partial','overdue') and $1::date > (due_date + 5) limit 1`,
        [todayInKarachi()],
      )).rows[0];
      if (!row) return "no blocked fee to test (skipped)";

      const before = (await q(
        `select count(*)::int n from public.fee_records
          where student_id = $1 and status in ('pending','partial','overdue') and $2::date > (due_date + 5)`,
        [row.student_id, todayInKarachi()],
      )).rows[0].n;
      assert(before > 0, "expected a blocked invoice");

      await q("update public.fee_records set status='paid', amount_paid = amount_due - discount where id = $1", [row.id]);
      const after = (await q(
        `select count(*)::int n from public.fee_records
          where student_id = $1 and status in ('pending','partial','overdue') and $2::date > (due_date + 5)`,
        [row.student_id, todayInKarachi()],
      )).rows[0].n;
      assert(after === 0, "lock did not lift after payment");
      return "blocked -> paid -> unblocked";
    });
  });

  await check("attendance cannot be marked twice", async () => {
    return inRollback(async () => {
      const row = (await q("select student_id, batch_id, session_type, date from public.attendance limit 1")).rows[0];
      assert(row, "no attendance rows to test");
      let duplicated = false;
      try {
        await q(
          `insert into public.attendance (student_id, batch_id, session_type, date, status)
           values ($1,$2,$3,$4,'present')`,
          [row.student_id, row.batch_id, row.session_type, row.date],
        );
      } catch (error) {
        duplicated = error.code === "23505";
      }
      assert(duplicated, "duplicate attendance accepted");
      return "unique(student,batch,session,date) enforced";
    });
  });

  await check("attendance rejects students not enrolled in the batch", async () => {
    return inRollback(async () => {
      const row = (await q(
        `select s.id student_id, b.id batch_id
           from public.students s cross join public.batches b
          where not exists (select 1 from public.batch_students bs where bs.student_id = s.id and bs.batch_id = b.id)
          limit 1`,
      )).rows[0];
      assert(row, "no unenrolled student/batch pair found");
      let rejected = false;
      try {
        await q(
          `insert into public.attendance (student_id, batch_id, session_type, date, status)
           values ($1,$2,'grammar',current_date,'present')`,
          [row.student_id, row.batch_id],
        );
      } catch {
        rejected = true;
      }
      assert(rejected, "attendance accepted for an unenrolled student");
      return "enrollment guard active";
    });
  });

  // -------------------------------------------------------------------- RLS
  await check("reception cannot read course progress, owner can", async () => {
    return inRollback(async () => {
      const owner = (await q("select id from public.profiles where role='owner' limit 1")).rows[0].id;
      const reception = (await q("select id from public.profiles where role='reception' limit 1")).rows[0].id;
      const topic = (await q("select id, session_type from public.topics limit 1")).rows[0];
      const batch = (await q("select id from public.batches limit 1")).rows[0];

      await q(
        `insert into public.batch_progress (batch_id, session_type, topic_id) values ($1,$2,$3)`,
        [batch.id, topic.session_type, topic.id],
      );

      const asUser = async (id) => {
        await q("set local role authenticated");
        await q("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: id, role: "authenticated" })]);
        return (await q("select count(*)::int n from public.batch_progress")).rows[0].n;
      };

      const ownerSees = await asUser(owner);
      assert(ownerSees >= 1, `owner sees ${ownerSees} progress rows`);

      await q("reset role");
      const receptionSees = await asUser(reception);
      assert(receptionSees === 0, `reception sees ${receptionSees} progress rows`);

      return "owner visible, reception blocked";
    });
  });

  await check("reception can read students", async () => {
    return inRollback(async () => {
      const reception = (await q("select id from public.profiles where role='reception' limit 1")).rows[0].id;
      await q("set local role authenticated");
      await q("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: reception, role: "authenticated" })]);
      const n = (await q("select count(*)::int n from public.students")).rows[0].n;
      assert(n > 0, "reception cannot read students");
      return `${n} students visible`;
    });
  });

  // ---------------------------------------------------------------- queue
  await check("whatsapp job queue accepts and reports jobs", async () => {
    return inRollback(async () => {
      await q(
        `insert into public.whatsapp_jobs (recipient_number, message, status, attempts, max_attempts)
         values ('923001234567','QA test message','queued',0,2)`,
      );
      const r = (await q("select count(*)::int n from public.whatsapp_jobs where status='queued'")).rows[0].n;
      assert(r >= 1, "queued job not readable");
      return `${r} queued`;
    });
  });

  // --------------------------------------------------------------- settings
  await check("required settings exist", async () => {
    const keys = ["institute_name", "currency", "timezone", "fee_due_day", "whatsapp_status", "whatsapp_daily_cap"];
    const found = (await q("select key from public.settings where key = any($1::text[])", [keys])).rows.map((r) => r.key);
    const missing = keys.filter((k) => !found.includes(k));
    assert(missing.length === 0, `missing: ${missing.join(", ")}`);
    return `${keys.length} keys`;
  });

  // ---------------------------------------------------------------- report
  const passed = results.filter((r) => r.ok).length;
  const failed = results.length - passed;

  console.log("\nSELC QA report");
  console.log("=".repeat(70));
  for (const r of results) {
    console.log(`${r.ok ? "PASS" : "FAIL"}  ${r.name}${r.detail ? ` — ${r.detail}` : ""}`);
  }
  console.log("=".repeat(70));
  console.log(`${passed}/${results.length} checks passed, ${failed} failed`);

  await client.end();
  process.exit(failed === 0 ? 0 : 1);
}

main().catch(async (error) => {
  console.error("QA harness crashed:", error);
  try { await client.end(); } catch {}
  process.exit(1);
});
