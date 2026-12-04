/**
 * SELC UI QA harness (real browser).
 *
 * Boots the production build on a free port, then for each role:
 *   1. signs in through the real /login form,
 *   2. asserts the landing page,
 *   3. walks every page for that role,
 *   4. records HTTP status, load time, console errors and error-boundary text,
 *   5. checks cross-role access is blocked.
 *
 *   npm run qa:ui                 # headless
 *   npm run qa:ui -- --headed     # watch it run
 *   npm run qa:ui -- --base http://localhost:3000   # use an already running app
 *
 * Screenshots of failures are written to qa-screens/.
 */
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { config } from "dotenv";
import pg from "pg";
import puppeteer from "puppeteer";

config({ path: ".env.local" });
config();

const HEADED = process.argv.includes("--headed");
const baseArgIndex = process.argv.indexOf("--base");
const EXTERNAL_BASE = baseArgIndex > -1 ? process.argv[baseArgIndex + 1] : null;
const PORT = Number(process.env.QA_PORT ?? 3100);
const BASE = EXTERNAL_BASE ?? `http://localhost:${PORT}`;

const CHROME_PATHS = [
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
  "C:/Program Files/Microsoft/Edge/Application/msedge.exe",
];
const executablePath = CHROME_PATHS.find((p) => fs.existsSync(p));

const ERROR_MARKERS = [
  "Application error",
  "Unhandled Runtime Error",
  "This page could not be found",
  "Something went wrong",
  "Internal Server Error",
];

const ROLE_ROUTES = {
  owner: [
    "/owner",
    "/owner/teaching",
    "/owner/curriculum",
    "/owner/assignments",
    "/owner/assignments/manage",
    "/owner/certificates",
    "/admin",
    "/admin/students",
    "/admin/batches",
    "/admin/fees",
    "/admin/fees/reminders",
    "/admin/attendance",
    "/admin/attendance/scan",
    "/admin/reports",
    "/admin/settings",
    "/admin/audit-log",
  ],
  reception: [
    "/admin",
    "/admin/students",
    "/admin/students/new",
    "/admin/batches",
    "/admin/batches/new",
    "/admin/batches/timetable",
    "/admin/fees",
    "/admin/fees/collect",
    "/admin/fees/reminders",
    "/admin/attendance",
    "/admin/attendance/scan",
    "/admin/reports",
    "/admin/settings",
    "/admin/courses",
    "/admin/announcements",
  ],
  student: [
    "/portal",
    "/portal/attendance",
    "/portal/fees",
    "/portal/assignments",
    "/portal/progress",
    "/portal/timetable",
    "/portal/certificates",
    "/portal/id-card",
    "/portal/announcements",
    "/portal/account",
    "/portal/more",
  ],
};

const ACCOUNTS = {
  owner: { email: "teacher@gmail.com", password: "teacher@123", home: "/owner", tab: "Admin Login" },
  reception: { email: "owner@gmail.com", password: "owner@123", home: "/admin", tab: "Admin Login" },
  student: { email: "SELC-0001", password: "Student@12345", home: "/portal", tab: "Student Login" },
};

const results = [];
const timings = [];

function record(role, route, ok, detail) {
  results.push({ role, route, ok, detail });
}

async function waitForServer(url, timeoutMs = 120_000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    try {
      const res = await fetch(url, { redirect: "manual" });
      if (res.status < 500) return true;
    } catch {
      // not up yet
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  return false;
}

async function startServer() {
  if (EXTERNAL_BASE) return null;
  const child = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "-p", String(PORT)], {
    cwd: process.cwd(),
    env: { ...process.env, NODE_ENV: "production" },
    stdio: "ignore",
  });
  const ready = await waitForServer(`${BASE}/login`);
  if (!ready) {
    child.kill();
    throw new Error("Next.js server did not start");
  }
  return child;
}

async function login(page, role) {
  const account = ACCOUNTS[role];
  await page.goto(`${BASE}/login`, { waitUntil: "domcontentloaded" });

  if (account.tab === "Student Login") {
    await page.evaluate(() => {
      const button = [...document.querySelectorAll("button")].find((b) => b.textContent?.trim() === "Student Login");
      button?.click();
    });
    await new Promise((r) => setTimeout(r, 300));
  }

  await page.type("#identifier", account.email, { delay: 8 });
  await page.type("#password", account.password, { delay: 8 });

  await page.click('button[type="submit"]');

  try {
    await page.waitForFunction(() => location.pathname !== "/login", { timeout: 25_000 });
  } catch {
    const alert = await page.evaluate(() => {
      const destructive = document.querySelector('[role="alert"], .text-destructive');
      const text = destructive?.textContent?.trim() || document.body.innerText;
      return text.split("\n").map((line) => line.trim()).filter(Boolean).slice(0, 2).join(" | ");
    });
    throw new Error(`login did not redirect${alert ? `: ${alert.slice(0, 160)}` : ""}`);
  }

  const pathname = new URL(page.url()).pathname;
  if (!pathname.startsWith(account.home)) {
    throw new Error(`landed on ${pathname}, expected ${account.home}`);
  }
  return pathname;
}

async function visit(page, role, route) {
  const consoleErrors = [];
  const onConsole = (message) => {
    if (message.type() === "error") consoleErrors.push(message.text());
  };
  const onPageError = (error) => consoleErrors.push(error.message);
  page.on("console", onConsole);
  page.on("pageerror", onPageError);

  const started = Date.now();
  let status = 0;
  let body = "";
  try {
    const response = await page.goto(`${BASE}${route}`, { waitUntil: "networkidle2", timeout: 30_000 });
    status = response?.status() ?? 0;
    body = await page.evaluate(() => document.body.innerText);
  } catch (error) {
    page.off("console", onConsole);
    page.off("pageerror", onPageError);
    record(role, route, false, error instanceof Error ? error.message : String(error));
    return;
  }
  const elapsed = Date.now() - started;
  timings.push({ role, route, ms: elapsed });

  page.off("console", onConsole);
  page.off("pageerror", onPageError);

  const finalPath = new URL(page.url()).pathname;
  if (status >= 400) {
    record(role, route, false, `HTTP ${status}`);
    return;
  }
  if (finalPath === "/login") {
    record(role, route, false, "redirected to /login (session lost)");
    return;
  }
  if (finalPath !== route) {
    // A silent redirect hides broken access rules, so treat it as a failure.
    record(role, route, false, `redirected to ${finalPath}`);
    return;
  }
  const marker = ERROR_MARKERS.find((m) => body.includes(m));
  if (marker) {
    record(role, route, false, `page shows "${marker}"`);
    return;
  }
  if (consoleErrors.length > 0) {
    record(role, route, false, `console: ${consoleErrors[0].slice(0, 160)}`);
    return;
  }
  record(role, route, true, `${elapsed}ms`);
}

async function expectRedirect(page, from, expectedPrefix, label) {
  await page.goto(`${BASE}${from}`, { waitUntil: "networkidle2" });
  const pathname = new URL(page.url()).pathname;
  if (pathname.startsWith(expectedPrefix)) {
    record("security", `${from} -> ${expectedPrefix}`, true, pathname);
  } else {
    record("security", `${from} -> ${expectedPrefix}`, false, `landed on ${pathname} (${label})`);
  }
}

async function main() {
  if (!executablePath) throw new Error("Chrome/Edge not found");
  if (!fs.existsSync(".next/BUILD_ID")) throw new Error("Run `npm run build` first");

  // Sample ids for detail pages.
  let studentId = null;
  let batchId = null;
  if (process.env.DATABASE_URL) {
    const client = new pg.Client({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } });
    try {
      await client.connect();
      studentId = (await client.query("select id from public.students order by student_code limit 1")).rows[0]?.id ?? null;
      batchId = (await client.query("select id from public.batches order by name limit 1")).rows[0]?.id ?? null;
    } finally {
      await client.end().catch(() => {});
    }
  }

  const routes = JSON.parse(JSON.stringify(ROLE_ROUTES));
  if (studentId) {
    routes.reception.splice(3, 0, `/admin/students/${studentId}`);
    routes.reception.splice(5, 0, `/admin/students/${studentId}/id-card`);
  }
  if (batchId) routes.reception.splice(6, 0, `/admin/batches/${batchId}`);

  const server = await startServer();
  const browser = await puppeteer.launch({
    executablePath,
    headless: HEADED ? false : "new",
    args: ["--no-sandbox", "--disable-dev-shm-usage", "--window-size=1440,900"],
    defaultViewport: { width: 1440, height: 900 },
  });

  try {
    for (const role of Object.keys(ACCOUNTS)) {
      const context = await browser.createBrowserContext();
      const page = await context.newPage();
      page.setDefaultTimeout(30_000);

      try {
        const landed = await login(page, role);
        record(role, "login", true, landed);
      } catch (error) {
        record(role, "login", false, error instanceof Error ? error.message : String(error));
        await page.screenshot({ path: path.join("qa-screens", `login-${role}.png`) }).catch(() => {});
        await context.close();
        continue;
      }

      for (const route of routes[role]) {
        await visit(page, role, route);
      }

      // Cross-role access control
      if (role === "owner") {
        await expectRedirect(page, "/owner/teach", "/owner/teaching", "legacy teaching alias");
      }
      if (role === "reception") {
        await expectRedirect(page, "/owner", "/admin", "reception must not open teaching panel");
        await expectRedirect(page, "/admin/audit-log", "/admin", "reception must not read the audit log");
      }
      if (role === "student") {
        await expectRedirect(page, "/admin", "/portal", "student must not open admin");
        await expectRedirect(page, "/owner", "/portal", "student must not open owner panel");
      }

      await context.close();
    }
  } finally {
    await browser.close();
    server?.kill();
  }

  // ------------------------------------------------------------- report
  const failures = results.filter((r) => !r.ok);
  console.log("\nSELC UI QA report");
  console.log("=".repeat(78));
  for (const r of results) {
    console.log(`${r.ok ? "PASS" : "FAIL"}  ${r.role.padEnd(10)} ${r.route.padEnd(32)} ${r.detail ?? ""}`);
  }
  console.log("=".repeat(78));

  const slowest = [...timings].sort((a, b) => b.ms - a.ms).slice(0, 5);
  if (slowest.length > 0) {
    console.log("Slowest pages:");
    for (const t of slowest) console.log(`  ${String(t.ms).padStart(5)}ms  ${t.route}`);
  }

  console.log(`${results.length - failures.length}/${results.length} checks passed, ${failures.length} failed`);

  if (failures.length > 0) {
    fs.mkdirSync("qa-screens", { recursive: true });
    console.log("Failures:", failures.map((f) => `${f.role} ${f.route}`).join(", "));
    process.exit(1);
  }
  process.exit(0);
}

main().catch((error) => {
  console.error("UI QA crashed:", error);
  process.exit(1);
});
