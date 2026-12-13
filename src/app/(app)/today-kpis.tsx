"use client";

import {
  RiBookOpenFill,
  RiBriefcase4Fill,
  RiCalendarCheckFill,
  RiRadarFill,
} from "@remixicon/react";

import { StatCards, type Stat } from "@/components/application/dashboard/stat-cards";
import type { MorningBriefingData } from "@/lib/daily-briefing/data";
import type { DashboardFigures } from "@/lib/dashboard";

/**
 * Top 4-KPI row on Today (/), rendered with BoardUI's tactile footer-band StatCards.
 * Color-coded gradient icon tiles and caption footers break up the monochrome ERP look
 * while surfacing the 4 core 80/20 metrics at a glance.
 */
export function TodayKpis({
  figures,
  briefing,
}: {
  figures: DashboardFigures;
  briefing?: MorningBriefingData;
}) {
  const activeApps =
    figures.byStatus.DRAFT +
    figures.byStatus.SENT +
    figures.byStatus.SCREENING +
    figures.byStatus.INTERVIEW +
    figures.byStatus.OFFER;

  const interviewsAndOffers = figures.byStatus.INTERVIEW + figures.byStatus.OFFER;

  const goals = briefing?.learning.openGoals ?? [];
  const goalsDone = goals.filter((g) => g.done).length;
  const goalsOpen = goals.length - goalsDone;
  const goalsPct = goals.length === 0 ? 0 : Math.round((goalsDone / goals.length) * 100);

  const inboxCount = briefing?.email.usefulEmails.length ?? 0;
  const hiringLeads = briefing?.bookmarks.hiringCount ?? 0;
  const signalsTotal = inboxCount + hiringLeads;

  const stats: Stat[] = [
    {
      icon: RiBriefcase4Fill,
      tone: "blue",
      label: "Active pipeline",
      value: String(activeApps),
      caption: `${figures.sent} sent total`,
      delta:
        figures.heardBackPercent !== null
          ? `${figures.heardBackPercent}% replies`
          : "Warming up",
      deltaColor:
        figures.heardBackPercent !== null && figures.heardBackPercent >= 20
          ? "lime"
          : "neutral",
    },
    {
      icon: RiCalendarCheckFill,
      tone: "emerald",
      label: "Interviews & offers",
      value: String(interviewsAndOffers),
      caption: "Late-stage roles",
      delta:
        figures.reachedInterview > 0
          ? `${figures.reachedInterview} reached`
          : "None yet",
      deltaColor: interviewsAndOffers > 0 ? "lime" : "neutral",
    },
    {
      icon: RiBookOpenFill,
      tone: "purple",
      label: "Learning focus",
      value: goals.length === 0 ? "0" : `${goalsDone}/${goals.length}`,
      caption: goals.length === 0 ? "Set weekly goals" : `${goalsOpen} open this week`,
      delta: goals.length === 0 ? "Empty" : `${goalsPct}%`,
      deltaColor: goalsDone > 0 ? "lime" : "neutral",
    },
    {
      icon: RiRadarFill,
      tone: "orange",
      label: "Signals waiting",
      value: String(signalsTotal),
      caption: hiringLeads > 0 ? `${hiringLeads} hiring leads` : "Inbox & digests",
      delta: briefing?.nightlyProblem
        ? "Sync issue"
        : signalsTotal === 0
          ? "Clear"
          : `${inboxCount} inbox`,
      deltaColor: briefing?.nightlyProblem
        ? "rose"
        : signalsTotal === 0
          ? "lime"
          : "neutral",
    },
  ];

  return <StatCards variant="footer" stats={stats} />;
}
