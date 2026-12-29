import type { Metadata } from "next";
import { Suspense } from "react";

import {
  loadAllInterviewPrepPacks,
  loadFollowUpDrafts,
} from "@/lib/automation/career-autopilot";
import { loadWeekendArsenalPicks } from "@/lib/automation/tools-arsenal";
import { loadChromeTabsSnapshot } from "@/lib/chrome/open-tabs";
import { loadMorningBriefing } from "@/lib/daily-briefing/data";
import { loadDailyChecklistSnapshot } from "@/lib/daily-checklist";
import { loadDashboard } from "@/lib/dashboard-data";
import { loadDismissedKeys } from "@/lib/dismissed-cards";
import { waitingByApplication } from "@/lib/google/inbox-data";
import { dayPeriod, hourIn } from "@/lib/greeting";
import { loadProfileName } from "@/lib/profile-data";
import { loadSettings } from "@/lib/settings-data";
import { userTimeZone } from "@/lib/time-zone";
import { loadXDrafterStats } from "@/lib/x-drafter-stats";

import { Dashboard } from "./dashboard";
import { CalendarSkeleton, DashboardCalendar } from "./dashboard-calendar";

export const metadata: Metadata = { title: "Today" };

/**
 * Today (/): 2-minute command center focused on Learning, Job Search, and
 * segregated 30-second passive summaries. Deep funnel/activity charts now live
 * under Jobs → Analytics (`/applications/analytics`).
 */
export default async function DashboardPage({ searchParams }: PageProps<"/">) {
  const [{ date }, settings, timeZone] = await Promise.all([
    searchParams,
    loadSettings(),
    userTimeZone(),
  ]);
  const now = new Date();
  const replies = await waitingByApplication().catch(() => undefined);
  const [figures, name, briefing, dailyChecklist, chromeTabs, followUpDrafts, interviewPacks, weekendPicks, dismissedNeedsYou, dismissedPrepPacks, xDrafterStats] =
    await Promise.all([
      loadDashboard({
        period: settings.dashboardPeriod,
        quietDays: settings.quietDays,
        timeZone,
        replies,
      }),
      loadProfileName(),
      loadMorningBriefing(),
      loadDailyChecklistSnapshot(timeZone, now).catch(() => null),
      loadChromeTabsSnapshot().catch(() => null),
      loadFollowUpDrafts().catch(() => []),
      loadAllInterviewPrepPacks().catch(() => []),
      loadWeekendArsenalPicks(3).catch(() => []),
      loadDismissedKeys("needs_you"),
      loadDismissedKeys("prep_packs"),
      loadXDrafterStats(timeZone, now).catch(() => null),
    ]);

  const visibleInterviewPacks = interviewPacks.filter((p) => !dismissedPrepPacks.has(p.applicationId));

  return (
    <Dashboard
      figures={figures}
      firstName={name.trim().split(/\s+/)[0] ?? ""}
      period={dayPeriod(hourIn(timeZone))}
      quietDays={settings.quietDays}
      empty={figures.total === 0}
      briefing={briefing}
      dailyChecklist={dailyChecklist}
      xDrafterStats={xDrafterStats}
      staleJobTabs={chromeTabs?.staleJobTabs ?? []}
      followUpDrafts={followUpDrafts}
      interviewPacks={visibleInterviewPacks}
      weekendPicks={weekendPicks}
      dismissedNeedsYou={[...dismissedNeedsYou]}
      timeZone={timeZone}
      calendar={
        <Suspense fallback={<CalendarSkeleton />}>
          <DashboardCalendar date={date} now={now} />
        </Suspense>
      }
    />
  );
}
