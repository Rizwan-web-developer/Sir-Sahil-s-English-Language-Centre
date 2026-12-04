/**
 * DB-only seed script.
 *
 * Creates auth users, profiles, students, batches, curriculum, fee records and
 * sample attendance directly over Postgres. It needs ONLY `DATABASE_URL`, so it
 * works even when Supabase API keys are not configured.
 *
 *   node scripts/seed-db.mjs           # upsert demo data
 *   node scripts/seed-db.mjs --reset   # wipe demo data first
 *
 * Safe to re-run: every insert is idempotent.
 */
import { config } from "dotenv";
import pg from "pg";

config({ path: ".env.local" });
config();

const connectionString = process.env.DATABASE_URL;
if (!connectionString) {
  console.error("DATABASE_URL is missing in .env.local");
  process.exit(1);
}

const RESET = process.argv.includes("--reset");
const STUDENT_PASSWORD = "Student@12345";

const STAFF = [
  { email: "teacher@gmail.com", password: "teacher@123", fullName: "Sir Sahil", role: "owner", panel: "teacher" },
  { email: "owner@gmail.com", password: "owner@123", fullName: "Management", role: "reception", panel: "management" },
];

const STUDENTS = [
  { code: "SELC-0001", name: "Ahmed Ali", phone: "03110000001", father: "Muhammad Ali", fee: 8000, dueDay: 5, batch: 0 },
  { code: "SELC-0002", name: "Fatima Noor", phone: "03110000002", father: "Noor Ahmed", fee: 8000, dueDay: 10, batch: 0 },
  { code: "SELC-0003", name: "Hassan Raza", phone: "03110000003", father: "Raza Khan", fee: 7500, dueDay: 15, batch: 1 },
  { code: "SELC-0004", name: "Ayesha Khan", phone: "03110000004", father: "Imran Khan", fee: 8000, dueDay: 5, batch: 1 },
  { code: "SELC-0005", name: "Bilal Hussain", phone: "03110000005", father: "Hussain Shah", fee: 7000, dueDay: 10, batch: 2 },
  { code: "SELC-0006", name: "Mariam Saeed", phone: "03110000006", father: "Saeed Ahmad", fee: 8000, dueDay: 15, batch: 2 },
  { code: "SELC-0007", name: "Usman Tariq", phone: "03110000007", father: "Tariq Mehmood", fee: 7500, dueDay: 5, batch: 3 },
  { code: "SELC-0008", name: "Zainab Malik", phone: "03110000008", father: "Malik Asif", fee: 8000, dueDay: 10, batch: 3 },
  { code: "SELC-0009", name: "Hamza Sheikh", phone: "03110000009", father: "Sheikh Nawaz", fee: 7000, dueDay: 15, batch: 0 },
  { code: "SELC-0010", name: "Sara Iqbal", phone: "03110000010", father: "Iqbal Hussain", fee: 8000, dueDay: 10, batch: 1 },
];

const BATCHES = [
  { name: "2:00 PM Weekday", type: "weekday", start: "14:00", capacity: 20 },
  { name: "3:00 PM Weekday", type: "weekday", start: "15:00", capacity: 20 },
  { name: "4:00 PM Weekday", type: "weekday", start: "16:00", capacity: 20 },
  { name: "10:00 AM Weekend", type: "weekend", start: "10:00", capacity: 25 },
];

const LEVELS = ["Beginner", "Pre-Intermediate", "Intermediate", "Advanced"];

const client = new pg.Client({ connectionString, ssl: { rejectUnauthorized: false } });

/** Today in Asia/Karachi as YYYY-MM-DD. */
function today() {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Karachi",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

function monthStart(offsetMonths = 0) {
  const [y, m] = today().split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + offsetMonths, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-01`;
}

async function q(sql, params = []) {
  return client.query(sql, params);
}

async function ensureAuthUser({ email, password, fullName, role, phone = "" }) {
  const existing = await q("select id from auth.users where lower(email) = lower($1)", [email]);
  if (existing.rows.length > 0) {
    const id = existing.rows[0].id;
    await q(
      `update auth.users
          set encrypted_password = crypt($2, gen_salt('bf', 10)),
              email_confirmed_at = coalesce(email_confirmed_at, now()),
              raw_app_meta_data = coalesce(raw_app_meta_data, '{}'::jsonb) || jsonb_build_object('provider','email','providers',jsonb_build_array('email'),'role',$3::text),
              raw_user_meta_data = coalesce(raw_user_meta_data, '{}'::jsonb) || jsonb_build_object('full_name',$4::text,'phone',$5::text),
              banned_until = null,
              updated_at = now()
        where id = $1`,
      [id, password, role, fullName, phone],
    );
    return id;
  }

  const inserted = await q(
    `insert into auth.users
       (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
        confirmation_token, recovery_token, email_change_token_new, email_change,
        email_change_token_current, phone_change, phone_change_token, reauthentication_token,
        raw_app_meta_data, raw_user_meta_data, created_at, updated_at, is_sso_user, is_anonymous)
     values
       ('00000000-0000-0000-0000-000000000000', gen_random_uuid(), 'authenticated', 'authenticated', $1,
        crypt($2, gen_salt('bf', 10)), now(),
        '', '', '', '', '', '', '', '',
        jsonb_build_object('provider','email','providers',jsonb_build_array('email'),'role',$3::text),
        jsonb_build_object('full_name',$4::text,'phone',$5::text), now(), now(), false, false)
     returning id`,
    [email, password, role, fullName, phone],
  );
  return inserted.rows[0].id;
}

async function ensureIdentity(userId, email) {
  await q(
    `insert into auth.identities (id, user_id, provider_id, provider, identity_data, last_sign_in_at, created_at, updated_at)
     values (gen_random_uuid(), $1, $2, 'email',
             jsonb_build_object('sub', $2::text, 'email', $3::text, 'email_verified', true, 'phone_verified', false),
             now(), now(), now())
     on conflict (provider_id, provider) do nothing`,
    [userId, String(userId), email],
  );
}

async function upsertProfile(userId, { fullName, role, phone, panel }) {
  await q(
    `insert into public.profiles (id, full_name, role, phone, is_active, default_panel)
     values ($1, $2, $3, nullif($4,''), true, $5)
     on conflict (id) do update
       set full_name = excluded.full_name, role = excluded.role,
           phone = excluded.phone, is_active = true, default_panel = excluded.default_panel`,
    [userId, fullName, role, phone ?? "", panel],
  );
}

async function seedSettings() {
  const rows = [
    ["institute_name", JSON.stringify("Sir Sahil's English Language Centre"), "Public institute name"],
    ["institute_short_name", JSON.stringify("SELC"), "Short name"],
    ["institute_address", JSON.stringify("Pakistan"), "Institute address"],
    ["institute_phone", JSON.stringify("03001234567"), "Primary contact number"],
    ["institute_logo_url", JSON.stringify(""), "Logo URL"],
    ["receipt_footer", JSON.stringify("Thank you for learning with Sir Sahil's English Language Centre."), "Receipt footer"],
    ["attendance_threshold", "75", "Minimum attendance percentage"],
    ["min_assignment_average", "50", "Minimum assignment average"],
    ["fee_due_day", "10", "Default day of month when fees are due"],
    ["currency", JSON.stringify("PKR"), "Currency code"],
    ["timezone", JSON.stringify("Asia/Karachi"), "Institute timezone"],
    ["whatsapp_status", JSON.stringify("disconnected"), "WhatsApp connection status"],
    ["whatsapp_daily_cap", "800", "Max WhatsApp messages per day"],
    ["whatsapp_queue_paused", "false", "Pause WhatsApp queue when disconnected"],
  ];
  for (const [key, value, description] of rows) {
    await q(
      `insert into public.settings (key, value, description) values ($1, $2::jsonb, $3)
       on conflict (key) do update set value = excluded.value, description = coalesce(public.settings.description, excluded.description)`,
      [key, value, description],
    );
  }
}

async function resetDemo() {
  console.log("Resetting demo data...");
  await q("delete from public.students where student_code like 'SELC-%'");
  await q("delete from public.batches where name = any($1::text[])", [BATCHES.map((b) => b.name)]);
  await q("delete from public.levels where name = any($1::text[])", [LEVELS]);
  const emails = [
    ...STAFF.map((s) => s.email),
    ...STUDENTS.map((s) => `${s.code.toLowerCase()}@selc.local`),
  ];
  await q("delete from auth.users where lower(email) = any($1::text[])", [emails.map((e) => e.toLowerCase())]);
}

async function seedStaff() {
  const ids = {};
  for (const user of STAFF) {
    const id = await ensureAuthUser(user);
    await ensureIdentity(id, user.email);
    await upsertProfile(id, user);
    ids[user.role] = id;
    console.log(`  staff: ${user.email} (${user.role})`);
  }
  return ids;
}

async function seedBatches() {
  const ids = [];
  for (const batch of BATCHES) {
    const existing = await q("select id from public.batches where name = $1", [batch.name]);
    let id;
    if (existing.rows.length > 0) {
      id = existing.rows[0].id;
      await q("update public.batches set class_type = $2, start_time = $3, capacity = $4, status = 'active' where id = $1", [
        id, batch.type, batch.start, batch.capacity,
      ]);
    } else {
      const r = await q(
        "insert into public.batches (name, class_type, start_time, capacity, status) values ($1,$2,$3,$4,'active') returning id",
        [batch.name, batch.type, batch.start, batch.capacity],
      );
      id = r.rows[0].id;
    }

    const days = batch.type === "weekend" ? [6] : [1, 2, 3, 4, 5];
    const [h, m] = batch.start.split(":").map(Number);
    const startTime = `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:00`;
    const endTime = `${String(h + 1).padStart(2, "0")}:${String(m).padStart(2, "0")}:00`;
    for (const day of days) {
      await q(
        `insert into public.batch_schedule (batch_id, day_of_week, session_type, start_time, end_time)
         select $1, $2, 'grammar', $3::time, $4::time
         where not exists (select 1 from public.batch_schedule where batch_id = $1 and day_of_week = $2)`,
        [id, day, startTime, endTime],
      );
    }
    ids.push(id);
    console.log(`  batch: ${batch.name}`);
  }
  return ids;
}

async function seedCurriculum() {
  const levelIds = [];
  for (const [levelIndex, levelName] of LEVELS.entries()) {
    let levelId;
    const existing = await q("select id from public.levels where name = $1 and session_type = 'grammar'", [levelName]);
    if (existing.rows.length > 0) {
      levelId = existing.rows[0].id;
    } else {
      const r = await q(
        "insert into public.levels (name, session_type, sort_order, description) values ($1,'grammar',$2,$3) returning id",
        [levelName, levelIndex + 1, `${levelName} grammar pathway`],
      );
      levelId = r.rows[0].id;
    }
    levelIds.push(levelId);

    for (let m = 0; m < 2; m++) {
      const moduleName = `${levelName} Grammar M${m + 1}`;
      let moduleId;
      const me = await q("select id from public.modules where level_id = $1 and name = $2", [levelId, moduleName]);
      if (me.rows.length > 0) {
        moduleId = me.rows[0].id;
      } else {
        const r = await q(
          "insert into public.modules (level_id, name, session_type, sort_order, description, estimated_classes) values ($1,$2,'grammar',$3,$4,5) returning id",
          [levelId, moduleName, m + 1, `${moduleName} description`],
        );
        moduleId = r.rows[0].id;
      }

      for (let t = 0; t < 5; t++) {
        const topicName = `${moduleName} Topic ${t + 1}`;
        let topicId;
        const te = await q("select id from public.topics where module_id = $1 and name = $2", [moduleId, topicName]);
        if (te.rows.length > 0) {
          topicId = te.rows[0].id;
        } else {
          const r = await q(
            "insert into public.topics (module_id, name, session_type, sort_order, description, estimated_classes) values ($1,$2,'grammar',$3,$4,1) returning id",
            [moduleId, topicName, t + 1, `Practice activity ${t + 1}`],
          );
          topicId = r.rows[0].id;
        }

        await q(
          `insert into public.topic_assignments (topic_id, title, instructions, session_type, sort_order, due_offset_days, submission_type, max_marks, duration_days)
           select $1, $2, $3, 'grammar', 1, 2, 'video', 10, 2
           where not exists (select 1 from public.topic_assignments where topic_id = $1)`,
          [topicId, `${topicName} Assignment`, `Record a short video completing the ${topicName.toLowerCase()} task.`],
        );
      }
    }
  }
  console.log(`  curriculum: ${LEVELS.length} levels x 2 modules x 5 topics`);
  return levelIds;
}

async function seedStudents(batchIds, levelIds) {
  const ids = [];
  for (const s of STUDENTS) {
    const email = `${s.code.toLowerCase()}@selc.local`;
    const userId = await ensureAuthUser({
      email, password: STUDENT_PASSWORD, fullName: s.name, role: "student", phone: s.phone,
    });
    await ensureIdentity(userId, email);
    await upsertProfile(userId, { fullName: s.name, role: "student", phone: s.phone, panel: "management" });

    const existing = await q("select id from public.students where student_code = $1", [s.code]);
    let studentId;
    if (existing.rows.length > 0) {
      studentId = existing.rows[0].id;
      await q(
        `update public.students set profile_id=$2, full_name=$3, father_name=$4, phone=$5, parent_phone=$5,
                whatsapp=$5, student_whatsapp=$5, guardian_whatsapp=$5, monthly_fee=$6, fee_due_day=$7,
                enroll_date=coalesce(enroll_date, admission_date), status='active', is_archived=false
          where id=$1`,
        [studentId, userId, s.name, s.father, s.phone, s.fee, s.dueDay],
      );
    } else {
      const r = await q(
        `insert into public.students
           (student_code, profile_id, full_name, father_name, phone, parent_phone, whatsapp,
            student_whatsapp, guardian_whatsapp, monthly_fee, fee_due_day, enroll_date, status, is_archived)
         values ($1,$2,$3,$4,$5,$5,$5,$5,$5,$6,$7,current_date,'active',false) returning id`,
        [s.code, userId, s.name, s.father, s.phone, s.fee, s.dueDay],
      );
      studentId = r.rows[0].id;
    }

    await q(
      `insert into public.student_credentials (student_id, login_password) values ($1,$2)
       on conflict (student_id) do update set login_password = excluded.login_password`,
      [studentId, STUDENT_PASSWORD],
    );

    // Keep the numeric ID aligned with the printed code (SELC-0007 -> 7) so the
    // ID-card barcode, the portal login and the human-readable code agree.
    const numericId = Number(s.code.replace(/\D/g, ""));
    await q(
      `update public.students s set student_number = $2
        where s.id = $1
          and not exists (select 1 from public.students o where o.student_number = $2 and o.id <> s.id)`,
      [studentId, numericId],
    );

    const batchId = batchIds[s.batch % batchIds.length];
    await q(
      `insert into public.batch_students (batch_id, student_id, active) values ($1,$2,true)
       on conflict (batch_id, student_id) do update set active = true, left_on = null`,
      [batchId, studentId],
    );

    await q("update public.students set profile_id = $2 where id = $1", [studentId, userId]);
    ids.push({ ...s, id: studentId, userId });
  }

  // Point batches at the first level so progress screens have context.
  await q("update public.batches set current_grammar_level_id = $1, course_level_id = $1 where current_grammar_level_id is null", [levelIds[0]]);

  const maxNumber = await q("select coalesce(max(student_number), 0)::bigint as n from public.students");
  await q("select public.seed_set_student_code_seq($1)", [Number(maxNumber.rows[0].n)]);
  await q("select setval('public.student_number_seq', greatest($1, 1))", [Number(maxNumber.rows[0].n)]);
  console.log(`  students: ${ids.length}`);
  return ids;
}

async function seedFees(students, batchIds) {
  const current = monthStart(0);
  const previous = monthStart(-1);
  const todayStr = today();

  for (const [index, s] of students.entries()) {
    const batchId = batchIds[s.batch % batchIds.length];
    const dueDay = String(s.dueDay).padStart(2, "0");

    // Previous month: first three students are overdue (drives the attendance lock).
    const prevDue = `${previous.slice(0, 7)}-${dueDay}`;
    const prevStatus = index < 3 ? "overdue" : "paid";
    await q(
      `insert into public.fee_records (student_id, batch_id, period_month, amount_due, discount, amount_paid, due_date, status, paid_at)
       values ($1,$2,$3,$4,0,$5,$6,$7,$8)
       on conflict (student_id, period_month) do update
         set amount_due = excluded.amount_due, due_date = excluded.due_date,
             status = excluded.status, amount_paid = excluded.amount_paid, paid_at = excluded.paid_at`,
      [
        s.id, batchId, previous, s.fee,
        prevStatus === "paid" ? s.fee : 0,
        prevDue, prevStatus,
        prevStatus === "paid" ? `${prevDue}T10:00:00+05:00` : null,
      ],
    );

    // Current month: alternate paid / pending so both reminder paths have data.
    const curDue = `${current.slice(0, 7)}-${dueDay}`;
    const curStatus = index % 3 === 0 ? "paid" : curDue < todayStr ? "overdue" : "pending";
    await q(
      `insert into public.fee_records (student_id, batch_id, period_month, amount_due, discount, amount_paid, due_date, status, paid_at)
       values ($1,$2,$3,$4,0,$5,$6,$7,$8)
       on conflict (student_id, period_month) do update
         set amount_due = excluded.amount_due, due_date = excluded.due_date,
             status = excluded.status, amount_paid = excluded.amount_paid, paid_at = excluded.paid_at`,
      [
        s.id, batchId, current, s.fee,
        curStatus === "paid" ? s.fee : 0,
        curDue, curStatus,
        curStatus === "paid" ? `${curDue}T10:00:00+05:00` : null,
      ],
    );
  }
  console.log(`  fees: ${students.length * 2} records (current + previous month)`);
}

async function seedAttendance(students, batchIds, ownerId) {
  const todayStr = today();
  for (const s of students.slice(0, 6)) {
    const batchId = batchIds[s.batch % batchIds.length];
    await q(
      `insert into public.attendance (student_id, batch_id, session_type, date, status, marked_by, marked_via)
       select $1,$2,'grammar',$3::date,'present',$4,'manual_code'
       where not exists (select 1 from public.attendance where student_id=$1 and batch_id=$2 and session_type='grammar' and date=$3::date)`,
      [s.id, batchId, todayStr, ownerId],
    );
  }
  console.log("  attendance: 6 present records for today");
}

async function main() {
  await client.connect();
  console.log(RESET ? "SELC DB seed: reset + seed" : "SELC DB seed: upsert");

  if (RESET) await resetDemo();

  await seedSettings();
  console.log("Settings seeded.");

  const staffIds = await seedStaff();
  const batchIds = await seedBatches();
  const levelIds = await seedCurriculum();
  const students = await seedStudents(batchIds, levelIds);
  await seedFees(students, batchIds);
  await seedAttendance(students, batchIds, staffIds.owner);

  console.log("\nLogin credentials");
  console.log("  Owner (teaching panel): teacher@gmail.com / teacher@123");
  console.log("  Reception (management): owner@gmail.com / owner@123");
  console.log("  Students: SELC-0001 ... SELC-0010 / Student@12345 (also by phone)");
  console.log("\nDone.");

  await client.end();
}

main().catch(async (error) => {
  console.error("Seed failed:", error);
  try { await client.end(); } catch {}
  process.exit(1);
});
