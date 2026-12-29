import {
  RiAddLine,
  RiArrowRightLine,
  RiBriefcase4Line,
  RiSparkling2Line,
} from "@remixicon/react";
import Link from "next/link";
import type { ReactNode } from "react";

import { Counter } from "@/components/base/badges/counter";
import { ButtonLink } from "@/components/base/buttons/button";
import { LinkButton } from "@/components/base/buttons/link-button";
import { DailyChecklistCard } from "@/components/daily-checklist-card";
import { PAGE_CONTAINER_CLASS, PageBar } from "@/components/page-header";
import { PageBarIcon } from "@/components/page-bar-icon";
import { StatusDot } from "@/components/ui/status-dot";
import { XDrafterStrip } from "@/components/x-drafter-strip";
import type { ApplicationStatus } from "@/generated/prisma/enums";
import type { FollowUpDraft, InterviewPrepPack } from "@/lib/automation/career-autopilot";
import type { WeekendPick } from "@/lib/automation/tools-arsenal";
import type { OpenChromeTab } from "@/lib/chrome/open-tabs";
import type { MorningBriefingData } from "@/lib/daily-briefing/data";
import type { DailyChecklistSnapshot } from "@/lib/daily-checklist";
import { DEFAULT_QUIET_DAYS, type DashboardFigures } from "@/lib/dashboard";
import type { DayPeriod } from "@/lib/greeting";
import { STATUSES } from "@/lib/status";
import type { XDrafterTodayStats } from "@/lib/x-drafter-stats";
import { cx } from "@/utils/cx";

import {
  FollowUpDraftsCard,
  InterviewPrepAlertsCard,
  WeekendArsenalRailCard,
} from "./autopilot-cards";
import { BriefingSync, LearningFocusCard, SignalsDigestRail } from "./morning-briefing";
import { NeedsYouList, type NeedsYouRow } from "./needs-you-list";
import { QuietDays } from "./quiet-days";
import { StaleJobTabsCard } from "./stale-tabs-card";
import { TodayHero } from "./today-hero";
import { TodayKpis } from "./today-kpis";

const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

/** One thing waiting on you outside the applications: a due follow-up, a failed sync, a work item. */
type Todo = { key: string; title: string; reason: string; action: string; href: string };

function briefingTodos(data: MorningBriefingData): Todo[] {
  return [
    ...(data.nightlyProblem
      ? [{ key: "sync", title: "The last sync had a problem", reason: data.nightlyProblem, action: "Check", href: "/settings" }]
      : []),
    ...data.outreach.dueFollowUps.map((mail) => ({
      key: mail.id,
      title: [mail.toName || mail.toEmail, mail.company].filter(Boolean).join(", "),
      reason: `Cold email follow-up is due: ${mail.subject}`,
      action: "Follow up",
      href: "/outreach",
    })),
    ...data.work.attentionItems.map((reason, index) => ({
      key: `work-${index}`,
      title: "Work",
      reason,
      action: "Open",
      href: "/signals",
    })),
  ];
}

const syncStamp = (iso: string | null, timeZone?: string) =>
  iso
    ? `Last synced ${new Date(iso).toLocaleString("en-US", {
        timeZone,
        month: "short",
        day: "numeric",
        hour: "numeric",
        minute: "2-digit",
      })}`
    : "Not synced yet";

/**
 * Today (/): Pareto 80/20 command center built with BoardUI.
 * - Top row: 4 real BoardUI StatCards (Pipeline, Interviews, Learning, Signals)
 * - Left column (80% focus): Needs you today + Focus Split (Job Pipeline Pulse + Learning Focus)
 * - Right column (20% passive): Segregated 30-second Signals Digest (Inbox, Work, Bookmarks) + Calendar
 */
export function Dashboard({
  figures,
  firstName,
  period,
  quietDays = DEFAULT_QUIET_DAYS,
  empty,
  briefing,
  dailyChecklist,
  xDrafterStats,
  staleJobTabs = [],
  followUpDrafts = [],
  interviewPacks = [],
  weekendPicks = [],
  dismissedNeedsYou = [],
  timeZone,
  calendar,
}: {
  figures: DashboardFigures;
  firstName: string;
  period: DayPeriod;
  /** Days without news before a follow-up is suggested (E9-9). */
  quietDays?: number;
  /** No applications at all yet. */
  empty: boolean;
  /** Segregated daily hub data: work, inbox, learning, bookmarks. */
  briefing?: MorningBriefingData;
  /** Daily 90-day sprint checklist + weekly OA/mock targets. */
  dailyChecklist?: DailyChecklistSnapshot | null;
  /** Today's X Post Drafter activity counters synced from the Chrome extension. */
  xDrafterStats?: XDrafterTodayStats | null;
  /** Open job-related Chrome tabs sitting >= 4 hours without applying. */
  staleJobTabs?: OpenChromeTab[];
  /** Pre-drafted follow-up emails for quiet applications and due cold outreach. */
  followUpDrafts?: FollowUpDraft[];
  /** Auto-generated interview prep briefs for Screening/Interview roles. */
  interviewPacks?: InterviewPrepPack[];
  /** Commit-matched Tools & Repos picks for the weekend. */
  weekendPicks?: WeekendPick[];
  /** Persisted dismissed keys for "Needs you today" rows. */
  dismissedNeedsYou?: string[];
  /** The browser's zone, so the sync time reads in local time. */
  timeZone?: string;
  /** Streamed Google calendar rail. */
  calendar?: ReactNode;
}) {
  const todos = briefing ? briefingTodos(briefing) : [];
  const dismissedSet = new Set(dismissedNeedsYou);
  const visibleAttentionCount = figures.attention.filter((item) => !dismissedSet.has(item.id)).length;
  const visibleTodoCount = todos.filter((todo) => !dismissedSet.has(todo.key)).length;
  const waiting =
    visibleAttentionCount + visibleTodoCount + staleJobTabs.length + followUpDrafts.length;
  const summary = [
    waiting === 0 ? "Nothing needs you right now" : plural(waiting, "thing needs you", "things need you"),
    ...(briefing ? [syncStamp(briefing.lastNightlyRunAt, timeZone)] : []),
  ].join(" · ");

  const hasRightRail = Boolean(briefing) || Boolean(calendar);

  return (
    <>
      <PageBar>
        <div className="flex min-w-0 items-center gap-2.5">
          <PageBarIcon />
          <span className="font-[family-name:var(--typeface-plex-mono)] text-caption-1-semibold tracking-[0.14em] text-text-secondary uppercase">
            Today · Almanac
          </span>
        </div>
        <div className="flex max-w-full flex-wrap items-center gap-2">
          {briefing && <BriefingSync gmailAccountCount={briefing.email.gmailAccountCount} />}
          <ButtonLink href="/new?fresh=1" variant="primary" size="medium" leadingIcon={RiAddLine}>
            New application
          </ButtonLink>
        </div>
      </PageBar>

      <div className="almanac-scroll-body flex min-h-0 flex-1 flex-col overflow-y-auto bg-transparent scrollbar-subtle">
        <div className={cx(PAGE_CONTAINER_CLASS, "flex flex-col gap-6 pt-5 pb-14")}>
          {/* Atmospheric Editorial Hero: Live Clock, Weather + Effects, Greeting, Curated Quotes */}
          <TodayHero
            firstName={firstName}
            period={period}
            summary={summary}
            timeZone={timeZone}
          />

          {/* 4 Color-Coded BoardUI Tactile KPI Stat Cards */}
          <TodayKpis figures={figures} briefing={briefing} />

          {/* Compact X Replies Today activity strip synced from the Chrome extension */}
          {xDrafterStats && <XDrafterStrip stats={xDrafterStats} />}

          {/* 80/20 Command Grid: Core Action + Focus Split on left, Segregated Signals + Calendar on right */}
          <div
            className={cx(
              "grid grid-cols-1 items-start gap-6",
              hasRightRail && "xl:grid-cols-[minmax(0,1fr)_360px] 2xl:grid-cols-[minmax(0,1fr)_400px]",
            )}
          >
            {/* LEFT: 80% Core Focus (Daily Sprint Checklist, Action Queue, Jobs Pipeline Pulse, Learning Focus) */}
            <div className="flex min-w-0 flex-col gap-5">
              {dailyChecklist && (
                <>
                  <SectionEyebrow index="01" label="Daily Sprint · 90-Day Goal" />
                  <DailyChecklistCard initial={dailyChecklist} compact />
                </>
              )}

              <SectionEyebrow index={dailyChecklist ? "02" : "01"} label="Priority Queue" />
              {empty && todos.length === 0 ? (
                <Welcome />
              ) : (
                <NeedsYou
                  items={figures.attention}
                  todos={todos}
                  quietDays={quietDays}
                  dismissedKeys={dismissedNeedsYou}
                />
              )}

              <StaleJobTabsCard tabs={staleJobTabs} />
              <FollowUpDraftsCard drafts={followUpDrafts} />
              <InterviewPrepAlertsCard packs={interviewPacks} />

              {empty && todos.length > 0 && <Welcome />}

              <SectionEyebrow index={dailyChecklist ? "03" : "02"} label="Core Focus · Jobs & Learning" />
              <div className="grid grid-cols-1 items-stretch gap-5 lg:grid-cols-2">
                <JobPipelinePulse figures={figures} empty={empty} />
                {briefing ? (
                  <LearningFocusCard learning={briefing.learning} />
                ) : (
                  <LearningEmptyCard />
                )}
              </div>
            </div>

            {/* RIGHT: 20% Passive Segregated Summaries + Weekend Arsenal + Calendar */}
            {hasRightRail && (
              <aside className="flex min-w-0 flex-col gap-5">
                <SectionEyebrow index={dailyChecklist ? "04" : "03"} label="30-Second Passive Digest" />
                {briefing && <SignalsDigestRail data={briefing} />}
                <WeekendArsenalRailCard picks={weekendPicks} />
                {calendar}
              </aside>
            )}
          </div>
        </div>
      </div>
    </>
  );
}

function SectionEyebrow({ index, label }: { index: string; label: string }) {
  return (
    <div className="-mb-2.5 flex items-center gap-2.5 px-1">
      <span className="font-[family-name:var(--typeface-plex-mono)] text-[10.5px] font-medium tracking-[0.14em] text-text-tertiary uppercase">
        {index} · {label}
      </span>
      <span aria-hidden className="h-px flex-1 bg-separator-border/70" />
    </div>
  );
}

/** Compact Job Pipeline Pulse on Today — deep funnel & charts live under Jobs → Analytics. */
function JobPipelinePulse({ figures, empty }: { figures: DashboardFigures; empty: boolean }) {
  const activeStages: ApplicationStatus[] = ["DRAFT", "SENT", "SCREENING", "INTERVIEW", "OFFER"];
  const activeTotal = activeStages.reduce((sum, status) => sum + figures.byStatus[status], 0);

  return (
    <section
      aria-labelledby="panel-jobs"
      className="neu-tray flex min-w-0 flex-col gap-3 rounded-2xl border border-separator-border bg-background-secondary-default p-5"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <RiBriefcase4Line className="size-5 shrink-0 text-text-accent" aria-hidden />
          <h2 id="panel-jobs" className="truncate text-headline-medium text-text-primary">
            Job pipeline
          </h2>
          <Counter>{activeTotal}</Counter>
        </div>
        <LinkButton href="/applications" variant="primary" size="xs" trailingIcon={RiArrowRightLine}>
          Pipeline
        </LinkButton>
      </div>

      <div className="neu-card flex flex-1 flex-col gap-3 rounded-xl border border-border-button-default bg-background-primary-default p-3.5">
        {empty ? (
          <p className="text-body-2-regular text-text-secondary">
            No applications tracked yet. Paste a job link to tailor your resume and track responses.
          </p>
        ) : (
          <>
            <p className="text-body-2-regular text-text-secondary">
              {figures.sent > 0
                ? `${plural(figures.sent, "application", "applications")} sent · ${figures.heardBack} heard back${figures.heardBackPercent !== null ? ` (${figures.heardBackPercent}%)` : ""}`
                : "Applications drafted — ready to send."}
            </p>
            <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {STATUSES.filter(({ value }) => activeStages.includes(value)).map(({ value, label }) => (
                <li
                  key={value}
                  className={cx(
                    "neu-inset flex items-center gap-2 rounded-lg border border-separator-border bg-background-secondary-default px-2.5 py-2 text-caption-1-medium",
                    figures.byStatus[value] > 0 ? "text-text-primary" : "text-text-tertiary",
                  )}
                >
                  <StatusDot status={value} />
                  <span className="flex-1 truncate">{label}</span>
                  <span className="font-semibold tabular-nums">{figures.byStatus[value]}</span>
                </li>
              ))}
            </ul>
          </>
        )}

        <div className="mt-auto flex flex-wrap items-center gap-3 border-t border-separator-border pt-2.5 text-caption-1-semibold">
          <Link href="/jobs" className="text-text-accent hover:underline">
            Find jobs
          </Link>
          <Link href="/outreach" className="text-text-accent hover:underline">
            Outreach &amp; leads
          </Link>
          <Link href="/applications/analytics" className="text-text-secondary hover:text-text-primary hover:underline">
            Funnel analytics →
          </Link>
        </div>
      </div>
    </section>
  );
}

function LearningEmptyCard() {
  return (
    <section
      aria-labelledby="panel-learning"
      className="neu-tray flex min-w-0 flex-col gap-3 rounded-2xl border border-separator-border bg-background-secondary-default p-5"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <RiSparkling2Line className="size-5 shrink-0 text-text-accent" aria-hidden />
          <h2 id="panel-learning" className="text-headline-medium text-text-primary">
            Learning
          </h2>
        </div>
        <LinkButton href="/learning" variant="primary" size="xs" trailingIcon={RiArrowRightLine}>
          Open hub
        </LinkButton>
      </div>
      <div className="neu-card flex flex-1 flex-col justify-between gap-3 rounded-xl border border-border-button-default bg-background-primary-default p-4">
        <p className="text-body-2-regular text-text-secondary">
          Track weekly study goals, review auto-routed learning bookmarks, and launch your study vault.
        </p>
        <div>
          <ButtonLink href="/learning" variant="secondary" size="small">
            Set weekly focus goals
          </ButtonLink>
        </div>
      </div>
    </section>
  );
}

/** "Needs you today" (DSH-5 + daily hub): offers, soon interviews, due follow-ups, quiet apps. */
function NeedsYou({
  items,
  todos,
  quietDays,
  dismissedKeys = [],
}: {
  items: DashboardFigures["attention"];
  todos: Todo[];
  quietDays: number;
  dismissedKeys?: string[];
}) {
  const rows: NeedsYouRow[] = [
    ...todos.map((todo) => ({
      ...todo,
      soon: false,
    })),
    ...items.map((item) => ({
      key: item.id,
      title: [item.company, item.role].filter(Boolean).join(", "),
      reason: item.reason,
      action: item.action as string,
      href: `/applications/${item.id}${item.tab ? `?tab=${item.tab}` : ""}`,
      soon: Boolean(item.soon),
      status: item.status,
    })),
  ];

  // Interviews today or tomorrow go first, whatever they came from.
  rows.sort((a, b) => Number(b.soon) - Number(a.soon));
  const dismissedSet = new Set(dismissedKeys);
  const visibleCount = rows.filter((row) => !dismissedSet.has(row.key)).length;

  return (
    <section
      aria-labelledby="attention-heading"
      className="neu-tray flex min-w-0 flex-col gap-3 rounded-2xl border border-separator-border bg-background-secondary-default p-5"
    >
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <h2 id="attention-heading" className="text-title-3-semibold text-text-primary">
            Needs you today
          </h2>
          {visibleCount > 0 && <Counter>{visibleCount}</Counter>}
        </div>
        {visibleCount > 0 && (
          <span className="text-caption-1-medium text-text-tertiary tabular-nums">
            {plural(visibleCount, "thing", "things")}
          </span>
        )}
      </div>

      <NeedsYouList rows={rows} initialDismissedKeys={dismissedKeys} />

      <div className="pt-1">
        <QuietDays days={quietDays} />
      </div>
    </section>
  );
}

/** Before the first application: where to begin. */
function Welcome() {
  return (
    <section className="neu-tray flex max-w-[640px] flex-col items-start gap-3 rounded-2xl border border-separator-border bg-background-secondary-default p-6">
      <h2 className="text-title-3-semibold text-text-primary">Welcome to Almanac</h2>
      <p className="text-body-regular text-text-secondary">
        Start with your profile: your roles, skills and education are what every tailored resume and cover letter is built from.
        Then paste a job posting, and your pipeline and next steps will show up here.
      </p>
      <div className="flex flex-wrap items-center gap-2.5 pt-1">
        <ButtonLink href="/profile" variant="secondary" size="medium">
          Fill in your profile
        </ButtonLink>
        <ButtonLink href="/new?fresh=1" variant="primary" size="medium" leadingIcon={RiAddLine}>
          New application
        </ButtonLink>
      </div>
    </section>
  );
}
