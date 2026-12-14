"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

import { toast } from "@/components/toast";
import type { AutomationAlert } from "@/lib/automation/pipeline-router";

const POLL_MS = 60_000;

/**
 * Lightweight client poller mounted once in the signed-in shell:
 * Surfaces newly auto-routed hiring bookmarks, job emails, and stale Chrome job tabs
 * via in-app toasts + Web Notifications (when in browser mode) and refreshes server data.
 */
export function AutomationNotifier({ desktopMode = false }: { desktopMode?: boolean }) {
  const router = useRouter();

  useEffect(() => {
    let active = true;

    const check = async () => {
      try {
        const res = await fetch("/api/automation/alerts", { cache: "no-store" });
        if (!res.ok || !active) return;
        const data = (await res.json()) as { pending?: AutomationAlert[] };
        const pending = data.pending ?? [];
        if (pending.length === 0) return;

        // Show up to 2 crisp toasts (+ Web Notification in browser mode; Tauri already sent native OS toast)
        for (const alert of pending.slice(0, 2)) {
          toast(`${alert.title} — ${alert.body}`);
          if (
            !desktopMode &&
            typeof window !== "undefined" &&
            "Notification" in window &&
            window.Notification.permission === "granted"
          ) {
            try {
              new window.Notification(alert.title, { body: alert.body });
            } catch {
              // Ignore restricted notification contexts.
            }
          }
        }

        await fetch("/api/automation/alerts", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ ids: pending.map((a) => a.id) }),
        });

        router.refresh();
      } catch {
        // Silent background poll
      }
    };

    const initial = window.setTimeout(() => void check(), 4500);
    const interval = window.setInterval(() => void check(), POLL_MS);
    return () => {
      active = false;
      window.clearTimeout(initial);
      window.clearInterval(interval);
    };
  }, [desktopMode, router]);

  return null;
}
