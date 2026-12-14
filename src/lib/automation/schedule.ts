import "server-only";

import { syncXBookmarks } from "@/lib/bookmarks/sync";
import {
  DEFAULT_STALE_JOB_TAB_HOURS,
  scanChromeOpenTabs,
  type ChromeTabsSnapshot,
} from "@/lib/chrome/open-tabs";
import { googleConnection } from "@/lib/google/account";
import { checkInboxNow } from "@/lib/google/sync";
import { logServerError } from "@/lib/log";
import { loadSettings } from "@/lib/settings-data";

import {
  recordAutomationAlerts,
  routeHiringBookmarksToPipeline,
  routeJobEmailsToPipeline,
  type AutomationAlert,
} from "./pipeline-router";
import { backfillUncategorizedBookmarks } from "./bookmark-backfill";
import {
  autoDraftFollowUps,
  autoGenerateInterviewPrepPacks,
  autoPopulateLearningVault,
  generateWeeklyResumeBullets,
} from "./career-autopilot";
import { syncToolsAndReposArsenal } from "./tools-arsenal";

/** Background automation cadence: every 12 minutes while Almanac is running. */
const AUTOMATION_INTERVAL_MS = 12 * 60 * 1000;

const globalForAutomation = globalThis as unknown as {
  automationTimer?: ReturnType<typeof setInterval>;
  automationRunning?: boolean;
};

async function emitStaleTabAlerts(snapshot: ChromeTabsSnapshot): Promise<void> {
  if (!snapshot.available || snapshot.staleJobTabs.length === 0) return;
  const alerts: AutomationAlert[] = snapshot.staleJobTabs.slice(0, 5).map((tab) => ({
    id: `alert:stale-tab:${tab.id}`,
    kind: "stale_chrome_tab",
    title: `Finish job application (${Math.round(tab.openHours)}h open)`,
    body: `${tab.title} has been sitting open in Chrome (${tab.sourceHint}). Complete it or add it to your Jobs Pipeline.`,
    href: "/",
    createdAt: new Date().toISOString(),
  }));
  await recordAutomationAlerts(alerts);
}

/**
 * Runs one complete automation pass:
 * 1. Scans local Chrome open tabs (flags job tabs >= 4h open; keeps study tabs quiet)
 * 2. Syncs Gmail (if connected) -> auto-routes Applied / Pending / Stage emails into Pipeline
 * 3. Syncs X Bookmarks -> auto-routes Hiring / Job links into Pipeline + Outreach drafts
 */
export async function runAutomationPassNow(): Promise<{
  chromeTabs: ChromeTabsSnapshot | null;
}> {
  if (globalForAutomation.automationRunning) return { chromeTabs: null };
  globalForAutomation.automationRunning = true;

  try {
    // 1. Fast local scan: Chrome open tabs -> stale job alerts + auto Learning Vault
    const chromeTabs = await scanChromeOpenTabs({
      staleThresholdHours: DEFAULT_STALE_JOB_TAB_HOURS,
    }).catch((err) => {
      logServerError("automation chrome tabs scan", err);
      return null;
    });
    if (chromeTabs) {
      await emitStaleTabAlerts(chromeTabs).catch((err) =>
        logServerError("automation stale tab alerts", err),
      );
    }
    await autoPopulateLearningVault().catch((err) =>
      logServerError("automation learning vault", err),
    );

    // 2. Fast local backfill + routing + Tools & Repos Arsenal + Career Autopilot
    await backfillUncategorizedBookmarks({ batchSize: 40 }).catch((err) =>
      logServerError("automation bookmark backfill", err),
    );
    await Promise.all([
      routeHiringBookmarksToPipeline().catch((err) =>
        logServerError("automation bookmark route", err),
      ),
      routeJobEmailsToPipeline().catch((err) =>
        logServerError("automation email route", err),
      ),
      syncToolsAndReposArsenal().catch((err) =>
        logServerError("automation tools arsenal", err),
      ),
    ]);
    await Promise.all([
      autoDraftFollowUps().catch((err) => logServerError("automation follow-up drafts", err)),
      autoGenerateInterviewPrepPacks().catch((err) =>
        logServerError("automation interview prep packs", err),
      ),
      generateWeeklyResumeBullets().catch((err) =>
        logServerError("automation resume bullets", err),
      ),
    ]);

    // 3. External network syncs (Gmail & Field Theory X Bookmarks CLI) — followed by quick re-route
    const [connection, settings] = await Promise.all([
      googleConnection().catch(() => ({ status: "disconnected" as const, canRead: false })),
      loadSettings().catch(() => null),
    ]);
    if (connection.status === "connected" && connection.canRead && settings?.gmailRead) {
      await checkInboxNow().catch((err) => logServerError("automation gmail sync", err));
      await Promise.all([
        routeJobEmailsToPipeline().catch((err) => logServerError("automation email route post-sync", err)),
        autoDraftFollowUps().catch(() => null),
        autoGenerateInterviewPrepPacks().catch(() => null),
      ]);
    }

    const bmSync = await syncXBookmarks({ runCli: true }).catch((err) => {
      logServerError("automation x bookmarks sync", err);
      return null;
    });
    if (bmSync && bmSync.imported > 0) {
      await backfillUncategorizedBookmarks({ batchSize: 40 }).catch(() => null);
      await Promise.all([
        routeHiringBookmarksToPipeline().catch(() => null),
        syncToolsAndReposArsenal().catch(() => null),
      ]);
    }

    return { chromeTabs };
  } finally {
    globalForAutomation.automationRunning = false;
  }
}

/** Starts the 12-minute background automation loop (once per server process). */
export function startAutomationSchedule(): void {
  if (globalForAutomation.automationTimer) return;

  const tick = () => {
    void runAutomationPassNow().catch((err) => logServerError("automation schedule", err));
  };

  globalForAutomation.automationTimer = setInterval(tick, AUTOMATION_INTERVAL_MS);
  globalForAutomation.automationTimer.unref?.();

  // Initial pass 18 seconds after boot so DB and sidecar finish settling first
  const boot = setTimeout(tick, 18_000);
  boot.unref?.();
}
