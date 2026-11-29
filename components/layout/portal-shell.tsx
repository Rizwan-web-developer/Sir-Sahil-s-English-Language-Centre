import type { ReactNode } from "react";

import { Logo } from "@/components/brand/logo";
import { t } from "@/lib/i18n";
import { getSettings, settingString } from "@/lib/settings";
import type { Profile } from "@/types/domain";

import { PortalBottomNav } from "./portal-bottom-nav";
import { PortalDesktopNav } from "./portal-desktop-nav";
import { AutoRefresh } from "@/components/shared/auto-refresh";
import { ThemeToggle } from "./theme-toggle";
import { UserMenu } from "./user-menu";

/**
 * Student portal shell.
 * Mobile: top header + bottom tab bar (primary nav).
 * Desktop: left sidebar + wide dashboard content area.
 */
export async function PortalShell({
  profile,
  children,
}: {
  profile: Profile;
  children: ReactNode;
}) {
  const settings = await getSettings();
  const logoUrl =
    settingString(settings, "platform_logo_url", "") ||
    settingString(settings, "institute_logo_url", "") ||
    null;
  const platformName =
    settingString(settings, "platform_name", "") ||
    settingString(settings, "institute_name", "") ||
    settingString(settings, "institute_short_name", "") ||
    t.app.shortName;

  return (
    <div className="min-h-dvh bg-background">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:absolute focus:left-3 focus:top-3 focus:z-50 focus:rounded-md focus:bg-primary focus:px-3 focus:py-2 focus:text-sm focus:text-primary-foreground"
      >
        Skip to content
      </a>

      {/* Mobile header */}
      <header className="sticky top-0 z-30 border-b bg-background/85 backdrop-blur supports-[backdrop-filter]:bg-background/70 lg:hidden print:hidden">
        <div className="mx-auto flex h-16 w-full max-w-2xl items-center gap-2 px-4">
          <Logo size="sm" logoUrl={logoUrl} name={platformName} />
          <div className="ml-auto flex items-center gap-1.5">
            <UserMenu profile={profile} accountHref="/portal/account" />
            <ThemeToggle />
          </div>
        </div>
      </header>

      <div className="lg:flex">
        {/* Desktop sidebar */}
        <aside className="hidden lg:fixed lg:inset-y-0 lg:z-30 lg:flex lg:w-64 lg:flex-col lg:border-r lg:bg-card/40 print:hidden">
          <div className="flex h-16 items-center gap-2 border-b px-5">
            <Logo size="sm" logoUrl={logoUrl} name={platformName} />
          </div>
          <div className="flex-1 overflow-y-auto py-4">
            <p className="px-6 pb-2 text-[10px] font-semibold uppercase tracking-[0.18em] text-muted-foreground">
              Student Portal
            </p>
            <PortalDesktopNav />
          </div>
          <div className="flex items-center gap-2 border-t px-4 py-3">
            <UserMenu profile={profile} accountHref="/portal/account" />
            <div className="ml-auto">
              <ThemeToggle />
            </div>
          </div>
        </aside>

        {/* Content */}
        <main
          id="main-content"
          className="mx-auto w-full max-w-2xl px-4 pb-32 pt-5 lg:ml-64 lg:max-w-none lg:px-8 lg:pb-10 lg:pt-8"
        >
          <div className="lg:mx-auto lg:max-w-6xl">{children}</div>
        </main>
      </div>

      <div className="lg:hidden print:hidden">
        <PortalBottomNav />
      </div>
      <AutoRefresh />

      <p className="sr-only">{t.areas.portal}</p>
    </div>
  );
}
