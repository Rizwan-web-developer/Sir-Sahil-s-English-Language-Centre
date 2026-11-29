"use client";

import { useEffect } from "react";
import { usePathname, useRouter } from "next/navigation";

/** Refresh server components when the tab becomes visible again, throttled to avoid storms. */
export function AutoRefresh({ intervalMs = 120000 }: { intervalMs?: number }) {
  const router = useRouter();
  const pathname = usePathname();
  const feesPage = pathname === "/admin/fees";
  // Fees keep changing (auto dues, collections), so refresh them more often.
  const interval = feesPage ? 30000 : intervalMs;
  const throttle = feesPage ? 15000 : 60000;

  useEffect(() => {
    let last = Date.now();

    const refresh = () => {
      if (document.visibilityState !== "visible") return;
      const now = Date.now();
      if (now - last < throttle) return;
      last = now;
      router.refresh();
    };

    const onVisibility = () => {
      if (document.visibilityState === "visible") refresh();
    };

    document.addEventListener("visibilitychange", onVisibility);
    const id = window.setInterval(refresh, interval);

    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      window.clearInterval(id);
    };
  }, [interval, throttle, router]);

  return null;
}
