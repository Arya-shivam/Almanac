import { Bookmark, BriefcaseBusiness, GitBranch, GraduationCap, Mail, Send } from "lucide-react";
import type { ReactNode } from "react";

import { DayBars, Heatstrip, ProgressRing, StackedBar, StatTile, sum } from "@/components/charts";
import { PAGE_CONTAINER_CLASS } from "@/components/page-header";
import { cn } from "@/lib/cn";
import { loadTrends, type Trends } from "@/lib/daily-briefing/trends";
import { loadDashboard } from "@/lib/dashboard-data";
import { userTimeZone } from "@/lib/time-zone";

import { FunnelChart } from "./funnel-chart";

// The picture at the top of each screen: crisp BoardUI KPI stat cards & overview widgets.

const thisWeek = (values: number[]) => sum(values.slice(-7));
const lastWeek = (values: number[]) => sum(values.slice(-14, -7));
const days = (values: number[], what: string) => `${what} per day over the last ${values.length} days: ${values.join(", ")}`;

function Strip({ children, inset = true, className }: { children: ReactNode; inset?: boolean; className?: string }) {
  return (
    <div
      className={cn(
        inset && PAGE_CONTAINER_CLASS,
        "grid grid-cols-1 items-stretch gap-4 sm:grid-cols-2 lg:grid-cols-4",
        inset && "pb-5",
        className,
      )}
    >
      {children}
    </div>
  );
}

/** Clean shimmer placeholder while a screen's trend strip streams in. */
export function OverviewSkeleton({ count = 4, wide = false, inset = true }: { count?: number; wide?: boolean; inset?: boolean }) {
  return (
    <div
      role="status"
      aria-label="Loading overview metrics"
      className={cn(
        inset && PAGE_CONTAINER_CLASS,
        "grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4",
        inset && "pb-5",
      )}
    >
      {wide ? (
        <>
          <div className="almanac-shimmer h-[126px] rounded-card border border-line-card bg-card sm:col-span-2 lg:col-span-3" />
          <div className="almanac-shimmer h-[126px] rounded-card border border-line-card bg-card" />
        </>
      ) : (
        Array.from({ length: count }, (_, index) => (
          <div key={index} className="almanac-shimmer h-[132px] rounded-card border border-line-card bg-card" />
        ))
      )}
    </div>
  );
}

function Box({ title, children, className }: { title: string; children: ReactNode; className?: string }) {
  return (
    <section className={cn("flex min-w-0 flex-col justify-between gap-3 rounded-card border border-line-card bg-card p-4.5", className)}>
      <h2 className="text-[13px] font-medium text-muted">{title}</h2>
      {children}
    </section>
  );
}

const trends = async () => loadTrends(await userTimeZone());

function Tile({
  label,
  values,
  href,
  what,
  icon,
  compact = false,
}: {
  label: string;
  values: number[];
  href: string;
  what: string;
  icon?: ReactNode;
  compact?: boolean;
}) {
  return (
    <StatTile label={label} value={thisWeek(values)} previous={lastWeek(values)} href={href} icon={icon}>
      {!compact && <DayBars values={values} label={days(values, what)} />}
    </StatTile>
  );
}

function GoalsTile({ goals, compact = false }: { goals: Trends["goals"]; compact?: boolean }) {
  return (
    <StatTile
      label="Learning goals"
      value={`${goals.total === 0 ? 0 : Math.round((goals.done / goals.total) * 100)}%`}
      href="/learning"
      icon={<GraduationCap size={18} strokeWidth={1.75} aria-hidden="true" />}
    >
      {compact ? (
        <span className="text-meta text-muted">{goals.total === 0 ? "No goals yet" : `${goals.done} of ${goals.total} completed`}</span>
      ) : (
        <div className="flex items-center gap-3">
          <ProgressRing done={goals.done} total={goals.total} label="Learning goals done" size={40} />
          <span className="text-meta text-muted">{goals.total === 0 ? "No goals yet" : `${goals.total - goals.done} still open`}</span>
        </div>
      )}
    </StatTile>
  );
}

/** Dashboard: 4 crisp BoardUI KPI stat cards matching the Customers / Unit sold / Orders / Support tickets row. */
export async function DashboardOverview() {
  const t = await trends();
  return (
    <Strip inset={false}>
      <Tile
        label="Applications this week"
        values={t.sent}
        href="/applications"
        what="Applications sent"
        icon={<BriefcaseBusiness size={18} strokeWidth={1.75} aria-hidden="true" />}
        compact
      />
      <Tile
        label="Commits this week"
        values={t.commits}
        href="/work"
        what="Commits"
        icon={<GitBranch size={18} strokeWidth={1.75} aria-hidden="true" />}
        compact
      />
      <Tile
        label="Useful emails"
        values={t.usefulEmails}
        href="/inbox"
        what="Useful emails"
        icon={<Mail size={18} strokeWidth={1.75} aria-hidden="true" />}
        compact
      />
      <GoalsTile goals={t.goals} compact />
    </Strip>
  );
}

/** Applications: full Sankey conversion funnel at the top of the Pipeline. */
export async function ApplicationsOverview() {
  const timeZone = await userTimeZone();
  const figures = await loadDashboard({ period: "all", timeZone });
  const { funnel, sent, heardBackPercent, reachedInterview, byStatus } = figures;

  return (
    <div className={cn(PAGE_CONTAINER_CLASS, "pb-5")}>
      <section
        aria-labelledby="pipeline-funnel-heading"
        className="neu-tray flex flex-col gap-4 rounded-2xl border border-separator-border bg-background-secondary-default p-5"
      >
        <div className="flex flex-wrap items-baseline justify-between gap-4">
          <div className="flex flex-col gap-1">
            <h2 id="pipeline-funnel-heading" className="text-title-3-semibold text-text-primary">
              Your funnel
            </h2>
            <p className="text-body-2-regular text-text-secondary">
              How far each application you&apos;ve sent has made it, and where closed ones stopped.
              {byStatus.DRAFT > 0 ? ` (${byStatus.DRAFT} in draft)` : ""}
            </p>
          </div>
          <dl className="flex flex-wrap gap-3">
            <div className="neu-card flex flex-col-reverse gap-0.5 rounded-xl border border-border-button-default bg-background-primary-default px-3.5 py-2">
              <dt className="text-caption-1-medium text-text-tertiary">Sent</dt>
              <dd className="text-title-2-medium text-text-primary tabular-nums">{sent}</dd>
            </div>
            <div className="neu-card flex flex-col-reverse gap-0.5 rounded-xl border border-border-button-default bg-background-primary-default px-3.5 py-2">
              <dt className="text-caption-1-medium text-text-tertiary">Heard back</dt>
              <dd className="text-title-2-medium text-text-primary tabular-nums">
                {heardBackPercent === null ? "None yet" : `${heardBackPercent}%`}
              </dd>
            </div>
            <div className="neu-card flex flex-col-reverse gap-0.5 rounded-xl border border-border-button-default bg-background-primary-default px-3.5 py-2">
              <dt className="text-caption-1-medium text-text-tertiary">Reached interview</dt>
              <dd className="text-title-2-medium text-text-primary tabular-nums">{reachedInterview}</dd>
            </div>
          </dl>
        </div>
        <div className="neu-card rounded-xl border border-border-button-default bg-background-primary-default p-4">
          <FunnelChart funnel={funnel} />
        </div>
      </section>
    </div>
  );
}

/** Work: am I shipping? */
export async function WorkOverview() {
  const t = await trends();
  return (
    <Strip>
      <Box title={`Commits, last ${t.commits.length} days`} className="sm:col-span-2 lg:col-span-3">
        <Heatstrip values={t.commits} label={days(t.commits, "Commits")} />
        <p className="text-meta text-muted">{sum(t.commits)} commits · {t.commits.filter((n) => n > 0).length} active days</p>
      </Box>
      <Tile
        label="Commits this week"
        values={t.commits}
        href="/work"
        what="Commits"
        icon={<GitBranch size={17} strokeWidth={1.75} aria-hidden="true" />}
      />
    </Strip>
  );
}

/** Inbox: is mail that matters coming in? */
export async function InboxOverview() {
  const t = await trends();
  return (
    <Strip>
      <Tile
        label="Useful emails this week"
        values={t.usefulEmails}
        href="/inbox"
        what="Useful emails"
        icon={<Mail size={17} strokeWidth={1.75} aria-hidden="true" />}
      />
      <Tile
        label="Applications sent this week"
        values={t.sent}
        href="/applications"
        what="Applications sent"
        icon={<BriefcaseBusiness size={17} strokeWidth={1.75} aria-hidden="true" />}
      />
    </Strip>
  );
}

/** Learning: am I progressing? */
export async function LearningOverview() {
  const { goals } = await trends();
  return (
    <Strip>
      <GoalsTile goals={goals} />
    </Strip>
  );
}

/** Bookmarks: is the pile growing? */
export async function BookmarksOverview() {
  const t = await trends();
  return (
    <Strip>
      <Box title="Bookmarks by status" className="sm:col-span-2 lg:col-span-3">
        <StackedBar
          segments={[
            { label: "Unread", value: t.bookmarks.UNREAD, color: "var(--color-lime)" },
            { label: "Snoozed", value: t.bookmarks.SNOOZED, color: "var(--color-primary)" },
            { label: "Done", value: t.bookmarks.DONE, color: "var(--color-status-draft)" },
          ]}
        />
      </Box>
      <Tile
        label="Saved this week"
        values={t.bookmarksAdded}
        href="/bookmarks"
        what="Bookmarks saved"
        icon={<Bookmark size={17} strokeWidth={1.75} aria-hidden="true" />}
      />
    </Strip>
  );
}

/** Outreach: is cold email working? */
export async function OutreachOverview() {
  const { outreach: o } = await trends();
  const sent = o.SENT + o.REPLIED;
  return (
    <Strip>
      <Box title="Cold emails" className="sm:col-span-2 lg:col-span-3">
        <StackedBar
          segments={[
            { label: "Drafts", value: o.DRAFT, color: "var(--color-status-draft)" },
            { label: "Waiting", value: o.SENT, color: "var(--color-primary)" },
            { label: "Replied", value: o.REPLIED, color: "var(--color-lime)" },
            { label: "Archived", value: o.ARCHIVED, color: "var(--color-status-declined)" },
          ]}
        />
      </Box>
      <Box title="Reply rate">
        <span className="text-ink/80">
          <Send size={17} strokeWidth={1.75} aria-hidden="true" />
        </span>
        <p className="text-[28px] leading-none font-semibold text-ink tabular-nums">{sent === 0 ? "—" : `${Math.round((o.REPLIED / sent) * 100)}%`}</p>
        <p className="text-meta text-muted">
          {o.REPLIED} of {sent} sent
        </p>
      </Box>
    </Strip>
  );
}
