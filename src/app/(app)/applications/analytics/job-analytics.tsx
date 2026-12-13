import { RiAddLine, RiArrowRightLine } from "@remixicon/react";
import Link from "next/link";

import { ButtonLink } from "@/components/base/buttons/button";
import { LinkButton } from "@/components/base/buttons/link-button";
import { PAGE_CONTAINER_CLASS, PageHeader } from "@/components/page-header";
import { StatusDot } from "@/components/ui/status-dot";
import type { ApplicationStatus } from "@/generated/prisma/enums";
import { DASHBOARD_PERIODS, type DashboardFigures, type DashboardPeriod } from "@/lib/dashboard";
import { STATUSES } from "@/lib/status";
import { cx } from "@/utils/cx";

import { ActivityChart } from "../../activity-chart";
import { FunnelChart } from "../../funnel-chart";
import { PeriodFilter, PeriodScoped } from "../../period-filter";

const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

/**
 * Jobs → Analytics: the full application funnel, week-by-week pace, and
 * status breakdown moved off the Today screen so Today stays a 2-minute focus hub.
 */
export function JobAnalytics({
  figures,
  range = "all",
}: {
  figures: DashboardFigures;
  range?: DashboardPeriod;
}) {
  const { sent, heardBack, total } = figures;
  const within =
    range === "all"
      ? null
      : DASHBOARD_PERIODS.find((entry) => entry.value === range)?.label.toLowerCase();

  const subtitle =
    total === 0
      ? "Add your first application to track conversion rates and weekly momentum."
      : sent > 0
        ? `${within ? `In the ${within} you` : "You"} sent ${plural(sent, "application", "applications")} and heard back from ${heardBack}.`
        : within
          ? `Nothing sent in the ${within}.`
          : "Nothing sent yet.";

  return (
    <PageHeader
      title="Job analytics"
      description={subtitle}
      actions={
        <ButtonLink href="/new?fresh=1" variant="primary" size="medium" leadingIcon={RiAddLine}>
          New application
        </ButtonLink>
      }
    >
      {total === 0 ? (
        <div className={cx(PAGE_CONTAINER_CLASS, "pb-12")}>
          <section className="flex max-w-[600px] flex-col items-start gap-3 rounded-2xl border border-separator-border bg-background-secondary-default p-6">
            <h2 className="text-title-3-semibold text-text-primary">No pipeline data yet</h2>
            <p className="text-body-regular text-text-secondary">
              Once you start logging or sending applications, your conversion funnel, weekly cadence,
              and stage breakdown will appear here.
            </p>
            <ButtonLink href="/new?fresh=1" variant="primary" size="small" leadingIcon={RiAddLine}>
              Add first application
            </ButtonLink>
          </section>
        </div>
      ) : (
        <PeriodFilter period={range}>
          <div className={cx(PAGE_CONTAINER_CLASS, "flex flex-col gap-5 pb-16")}>
            <PeriodScoped className="grid grid-cols-1 items-start gap-5 md:grid-cols-2">
              <FunnelSection figures={figures} />
              <ActivityChart weeks={figures.weeks} />
              <StandingSection byStatus={figures.byStatus} />
            </PeriodScoped>
          </div>
        </PeriodFilter>
      )}
    </PageHeader>
  );
}

function FunnelSection({ figures }: { figures: DashboardFigures }) {
  const { funnel, sent, heardBackPercent, reachedInterview } = figures;
  return (
    <section
      aria-labelledby="funnel-heading"
      className="neu-tray col-span-full flex flex-col gap-5 rounded-2xl border border-separator-border bg-background-secondary-default p-5"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-4">
        <div className="flex flex-col gap-1">
          <h2 id="funnel-heading" className="text-title-3-semibold text-text-primary">
            Your funnel
          </h2>
          <p className="text-body-2-regular text-text-secondary">
            How far each application you&apos;ve sent has made it, and where closed ones stopped.
          </p>
        </div>
        <dl className="flex flex-wrap gap-3">
          <MetricTile value={String(sent)} label="Sent" />
          <MetricTile
            value={heardBackPercent === null ? "None yet" : `${heardBackPercent}%`}
            label="Heard back"
          />
          <MetricTile value={String(reachedInterview)} label="Reached interview" />
        </dl>
      </div>
      <div className="neu-card rounded-xl border border-border-button-default bg-background-primary-default p-4">
        <FunnelChart funnel={funnel} />
      </div>
    </section>
  );
}

function MetricTile({ value, label }: { value: string; label: string }) {
  return (
    <div className="neu-card flex flex-col-reverse gap-0.5 rounded-xl border border-border-button-default bg-background-primary-default px-3.5 py-2">
      <dt className="text-caption-1-medium text-text-tertiary">{label}</dt>
      <dd className="text-title-2-medium text-text-primary tabular-nums">{value}</dd>
    </div>
  );
}

function StandingSection({ byStatus }: { byStatus: Record<ApplicationStatus, number> }) {
  const present = STATUSES.filter(({ value }) => byStatus[value] > 0);
  return (
    <section
      aria-labelledby="standing-heading"
      className="neu-tray col-span-full flex flex-col gap-4 rounded-2xl border border-separator-border bg-background-secondary-default p-5"
    >
      <div className="flex items-baseline justify-between gap-3">
        <h2 id="standing-heading" className="text-title-3-semibold text-text-primary">
          Where things stand
        </h2>
        <LinkButton href="/applications?view=board" variant="primary" size="small" trailingIcon={RiArrowRightLine}>
          Open board
        </LinkButton>
      </div>
      <div aria-hidden="true" className="flex h-3 overflow-hidden rounded-full bg-background-tertiary-default">
        <div className="almanac-bar-expand flex h-full w-full gap-0.5">
          {present.map(({ value, color }) => (
            <span key={value} style={{ flex: byStatus[value], backgroundColor: color }} />
          ))}
        </div>
      </div>
      <ul className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
        {STATUSES.map(({ value, label }) => (
          <li
            key={value}
            className={cx(
              "neu-card flex items-center gap-2 rounded-xl border border-border-button-default bg-background-primary-default px-3 py-2.5 text-body-medium",
              byStatus[value] > 0 ? "text-text-primary" : "text-text-tertiary",
            )}
          >
            <StatusDot status={value} />
            <span className="flex-1 truncate">{label}</span>
            <Link
              href={`/applications?filter=${value === "REJECTED" || value === "DECLINED" || value === "ACCEPTED" ? "closed" : "active"}`}
              className="font-semibold tabular-nums hover:text-text-accent"
            >
              {byStatus[value]}
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
