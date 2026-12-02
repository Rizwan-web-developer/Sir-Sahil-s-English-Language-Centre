import test from "node:test";
import assert from "node:assert/strict";

import { addDays, getReminderTypeForDate, isAttendanceFeeBlocked, shouldSendReminder } from "../lib/fees/reminder-rules";

test("before reminder is due 5 days before due date", () => {
  assert.equal(getReminderTypeForDate("2026-04-05", "2026-04-10"), "before");
  assert.equal(getReminderTypeForDate("2026-04-06", "2026-04-10"), null);
});

test("after reminder is due 5 days after due date", () => {
  assert.equal(getReminderTypeForDate("2026-04-15", "2026-04-10"), "after");
  assert.equal(getReminderTypeForDate("2026-04-14", "2026-04-10"), null);
});

test("skip reminder when fee is paid before send", () => {
  const result = shouldSendReminder({
    today: "2026-04-15",
    dueDate: "2026-04-10",
    feeStatus: "paid",
    type: "after",
    alreadySent: false,
  });
  assert.equal(result.send, false);
  assert.equal(result.reason, "paid");
});

test("no duplicate reminder for same fee/type/recipient", () => {
  const result = shouldSendReminder({
    today: "2026-04-05",
    dueDate: "2026-04-10",
    feeStatus: "pending",
    type: "before",
    alreadySent: true,
  });
  assert.equal(result.send, false);
  assert.equal(result.reason, "duplicate");
});

test("attendance lock applies from 6th day after due date for unpaid fee", () => {
  assert.equal(isAttendanceFeeBlocked({ today: "2026-04-15", dueDate: "2026-04-10", feeStatus: "pending" }), false);
  assert.equal(isAttendanceFeeBlocked({ today: "2026-04-16", dueDate: "2026-04-10", feeStatus: "overdue" }), true);
  assert.equal(isAttendanceFeeBlocked({ today: "2026-04-16", dueDate: "2026-04-10", feeStatus: "paid" }), false);
});