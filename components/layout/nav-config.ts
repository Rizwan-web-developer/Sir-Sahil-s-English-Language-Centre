import {
  Award,
  BookMarked,
  BookOpen,
  CalendarDays,
  ChartColumn,
  ClipboardCheck,
  GraduationCap,
  House,
  IdCard,
  Layers,
  LayoutDashboard,
  ListChecks,
  Megaphone,
  Receipt,
  ScanLine,
  ScrollText,
  Settings,
  UserRound,
  Users,
  Wallet,
  BellRing,
  type LucideIcon,
} from "lucide-react";

import { t } from "@/lib/i18n";
import type { UserRole } from "@/types/domain";

export interface NavItem {
  label: string;
  href: string;
  icon: LucideIcon;
  /** Only highlight on an exact match (used for dashboards). */
  exact?: boolean;
  /** Open an in-app popup instead of navigating (e.g. attendance). */
  dialog?: "attendance";
}

export interface NavGroup {
  label?: string;
  items: NavItem[];
}

export type StaffArea = "admin" | "owner";

/** Navigation for the Teacher panel and Management panel. */
export function getStaffNav(role: UserRole, area: StaffArea): NavGroup[] {
  if (area === "owner") {
    return [
      {
        label: "Teacher",
        items: [
          { label: "Dashboard", href: "/owner", icon: LayoutDashboard, exact: true },
          { label: "Batches & Course", href: "/owner/teaching", icon: GraduationCap },
          { label: "Courses", href: "/owner/curriculum", icon: BookMarked },
          { label: "Assignments", href: "/owner/assignments/manage", icon: ClipboardCheck },
          { label: "Submissions", href: "/owner/assignments", icon: ListChecks },
          { label: "Certificates", href: "/owner/certificates", icon: Award },
        ],
      },
      {
        label: t.nav.systemGroup,
        items: [
          { label: t.nav.account, href: "/owner/account", icon: UserRound },
          { label: "Audit log", href: "/admin/audit-log", icon: ScrollText },
          // The owner has full access, so he can step into the management panel.
          { label: t.common.goToAdmin, href: "/admin", icon: Settings, exact: true },
        ],
      },
    ];
  }

  const groups: NavGroup[] = [
    {
      items: [
        { label: "Dashboard", href: "/admin", icon: LayoutDashboard, exact: true },
        { label: t.nav.students, href: "/admin/students", icon: Users },
        { label: t.nav.batches, href: "/admin/batches", icon: Layers },
        { label: "Courses", href: "/admin/courses", icon: BookMarked },
        { label: t.nav.attendance, href: "/admin/attendance", icon: ScanLine, dialog: "attendance" },
        { label: t.nav.fees, href: "/admin/fees", icon: Wallet },
        { label: "Reminders", href: "/admin/fees/reminders", icon: BellRing },
        { label: "Announcements", href: "/admin/announcements", icon: Megaphone },
        { label: t.nav.reports, href: "/admin/reports", icon: ChartColumn },
      ],
    },
    {
      items: [{ label: t.nav.settings, href: "/admin/settings", icon: Settings }],
    },
  ];

  // Audit log and the way back to the teaching panel are owner-only.
  if (role === "owner") {
    groups.push({
      items: [
        { label: "Audit log", href: "/admin/audit-log", icon: ScrollText },
        { label: t.common.goToOwner, href: "/owner", icon: GraduationCap, exact: true },
      ],
    });
  }

  return groups;
}

export const portalTabs: NavItem[] = [
  { label: t.nav.home, href: "/portal", icon: House, exact: true },
  { label: t.nav.attendance, href: "/portal/attendance", icon: CalendarDays },
  { label: t.nav.course, href: "/portal/progress", icon: BookOpen },
  { label: t.nav.fees, href: "/portal/fees", icon: Receipt },
  { label: t.nav.more, href: "/portal/more", icon: ListChecks },
];

export const portalMoreLinks: NavItem[] = [
  { label: "My ID Card", href: "/portal/id-card", icon: IdCard },
  { label: t.nav.timetable, href: "/portal/timetable", icon: CalendarDays },
  { label: t.nav.assignments, href: "/portal/assignments", icon: ClipboardCheck },
  { label: t.nav.certificates, href: "/portal/certificates", icon: Award },
  { label: "Announcements", href: "/portal/announcements", icon: Megaphone },
  { label: t.nav.account, href: "/portal/account", icon: UserRound },
];

export function isNavActive(pathname: string, item: NavItem): boolean {
  if (item.exact) return pathname === item.href;
  return pathname === item.href || pathname.startsWith(`${item.href}/`);
}

/** Longest matching nav label for the topbar title. */
export function findNavTitle(pathname: string, groups: NavGroup[]): string | undefined {
  let best: NavItem | undefined;

  for (const group of groups) {
    for (const item of group.items) {
      if (isNavActive(pathname, item)) {
        if (!best || item.href.length > best.href.length) best = item;
      }
    }
  }

  return best?.label;
}
