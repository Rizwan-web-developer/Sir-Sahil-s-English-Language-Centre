export type ReminderType = "before" | "after";

export function addDays(dateStr: string, days: number) {
  const d = new Date(`${dateStr.slice(0, 10)}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function isUnpaidStatus(status: string) {
  return ["pending", "partial", "overdue", "unpaid"].includes(status);
}

export function getReminderTypeForDate(today: string, dueDate: string): ReminderType | null {
  const beforeDay = addDays(dueDate, -5);
  const afterDay = addDays(dueDate, 5);
  if (today === beforeDay) return "before";
  if (today === afterDay) return "after";
  return null;
}

export function shouldSendReminder(args: {
  today: string;
  dueDate: string;
  feeStatus: string;
  type: ReminderType;
  alreadySent: boolean;
}) {
  const type = getReminderTypeForDate(args.today, args.dueDate);
  if (type !== args.type) return { send: false, reason: "wrong_day" as const };
  if (!isUnpaidStatus(args.feeStatus)) return { send: false, reason: "paid" as const };
  if (args.alreadySent) return { send: false, reason: "duplicate" as const };
  return { send: true as const };
}

export function isAttendanceFeeBlocked(args: { today: string; dueDate: string; feeStatus: string }) {
  if (!isUnpaidStatus(args.feeStatus)) return false;
  const cutoff = addDays(args.dueDate, 5); // blocked from 6th day after due date
  return args.today > cutoff;
}