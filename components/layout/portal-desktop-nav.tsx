"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

import { cn } from "@/lib/utils";

import { portalMoreLinks, portalTabs, isNavActive } from "./nav-config";

export function PortalDesktopNav() {
  const pathname = usePathname();
  const items = [...portalTabs.filter((i) => i.href !== "/portal/more"), ...portalMoreLinks.filter((i) => !portalTabs.some((t) => t.href === i.href))];

  return (
    <nav className="flex flex-col gap-1 px-3">
      {items.map((item) => {
        const active = isNavActive(pathname, item);
        const Icon = item.icon;
        return (
          <Link
            key={item.href}
            href={item.href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition-colors",
              active
                ? "bg-primary/10 text-primary dark:bg-primary/20"
                : "text-muted-foreground hover:bg-muted hover:text-foreground",
            )}
          >
            <Icon className={cn("size-4", active && "text-primary")} />
            <span className="truncate">{item.label}</span>
          </Link>
        );
      })}
    </nav>
  );
}
