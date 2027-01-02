"use client";

import {
  RiArrowRightLine,
  RiArrowRightUpLine,
  RiBookmarkLine,
  RiBookOpenLine,
  RiCheckLine,
  RiGitBranchLine,
  RiInboxLine,
  RiRefreshLine,
  RiSparkling2Line,
} from "@remixicon/react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition, type ReactNode } from "react";

import { Chip } from "@/components/base/badges/chip";
import { Counter } from "@/components/base/badges/counter";
import { Button } from "@/components/base/buttons/button";
import { LinkButton } from "@/components/base/buttons/link-button";
import { Checkbox } from "@/components/base/checkbox/checkbox";
import { SyncRangePicker } from "@/components/sync-range-picker";
import { toastResult } from "@/components/toast";
import { BookmarkStatus } from "@/generated/prisma/enums";
import {
  runNightlyBriefingAction,
  toggleLearningGoalAction,
  updateBookmarkStatusAction,
} from "@/lib/daily-briefing/actions";
import type { MorningBriefingData } from "@/lib/daily-briefing/data";
import { checkInbox } from "@/lib/google/actions";
import type { SyncRangeInput } from "@/lib/sync-range";
import { cx } from "@/utils/cx";

/** The one sync control: Gmail first (when connected), then GitHub, learning, bookmarks and digests. */
export function BriefingSync({ gmailAccountCount }: { gmailAccountCount: number }) {
  const router = useRouter();
  const [range, setRange] = useState<SyncRangeInput>({ preset: "7d" });
  const [syncing, startSync] = useTransition();

  const onSync = () =>
    startSync(async () => {
      if (gmailAccountCount > 0) toastResult(await checkInbox({ range }));
      toastResult(await runNightlyBriefingAction({ range }));
      router.refresh();
    });

  return (
    <>
      <SyncRangePicker value={range} onChange={setRange} disabled={syncing} ariaLabel="Dashboard sync range" />
      <Button
        variant="secondary"
        size="medium"
        leadingIcon={RiRefreshLine}
        onClick={onSync}
        disabled={syncing}
      >
        {syncing ? "Syncing…" : "Sync"}
      </Button>
    </>
  );
}

const plural = (count: number, one: string, many = `${one}s`) =>
  `${count} ${count === 1 ? one : many}`;

/**
 * Primary left-column Learning Focus widget (part of the 80% core focus).
 * Lets the user check off weekly goals, read the suggested next step, and jump to vault sites.
 */
export function LearningFocusCard({ learning }: { learning: MorningBriefingData["learning"] }) {
  const router = useRouter();
  const [mutating, startMutating] = useTransition();
  const openCount = learning.openGoals.filter((g) => !g.done).length;

  const onToggleGoal = (id: string, done: boolean) =>
    startMutating(async () => {
      if (toastResult(await toggleLearningGoalAction({ id, done })).ok) router.refresh();
    });

  return (
    <section
      aria-labelledby="panel-learning"
      className="neu-tray flex min-w-0 flex-col gap-3 rounded-2xl border border-separator-border bg-background-secondary-default p-5"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <RiBookOpenLine className="size-5 shrink-0 text-text-accent" aria-hidden />
          <h2 id="panel-learning" className="truncate text-headline-medium text-text-primary">
            Learning
          </h2>
          <Counter>{openCount}</Counter>
        </div>
        <LinkButton href="/learning" variant="primary" size="xs" trailingIcon={RiArrowRightLine}>
          Open hub
        </LinkButton>
      </div>

      {learning.suggestedNextStep && (
        <div className="ai-gemini-border flex items-start gap-2 rounded-xl px-3.5 py-2.5">
          <RiSparkling2Line className="mt-0.5 size-4 shrink-0 text-text-accent" aria-hidden />
          <p className="text-body-2-regular text-text-secondary">
            <span className="font-medium text-text-primary">Next: </span>
            {learning.suggestedNextStep}
          </p>
        </div>
      )}

      <div className="neu-card flex flex-1 flex-col rounded-xl border border-border-button-default bg-background-primary-default px-3.5 py-1">
        {learning.openGoals.length === 0 ? (
          <p className="py-3 text-body-2-regular text-text-secondary">
            No weekly goals yet.{" "}
            <Link href="/learning" className="font-medium text-text-accent hover:underline">
              Add a goal
            </Link>
          </p>
        ) : (
          <ul className="divide-y divide-separator-border">
            {learning.openGoals.slice(0, 4).map((g) => (
              <li key={g.id} className="flex items-center justify-between gap-2 py-2.5">
                <Checkbox
                  size="sm"
                  isSelected={g.done}
                  isDisabled={mutating}
                  onChange={(checked) => onToggleGoal(g.id, checked)}
                >
                  <span
                    className={cx(
                      "text-body-2-medium",
                      g.done ? "text-text-tertiary line-through" : "text-text-primary",
                    )}
                  >
                    {g.title}
                  </span>
                </Checkbox>
                {g.topic && (
                  <Chip variant="caption" color="soft" className="shrink-0">
                    {g.topic}
                  </Chip>
                )}
              </li>
            ))}
          </ul>
        )}

        {learning.vault.length > 0 && (
          <div className="mt-auto flex flex-wrap gap-x-3 gap-y-1.5 border-t border-separator-border py-2.5">
            {learning.vault.slice(0, 5).map((site) => (
              <a
                key={site.id}
                href={site.url}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-0.5 text-caption-1-semibold text-text-secondary hover:text-text-accent hover:underline"
              >
                {site.name}
                <RiArrowRightUpLine className="size-3.5 text-foreground-icon-tertiary" aria-hidden />
              </a>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}

/** Compact segregated micro-summary block used inside the right-hand Signals Digest rail. */
function MicroDigestSection({
  id,
  title,
  icon: Icon,
  meta,
  href,
  children,
}: {
  id: string;
  title: string;
  icon: typeof RiGitBranchLine;
  meta: string;
  href: string;
  children: ReactNode;
}) {
  return (
    <section
      aria-labelledby={id}
      className="neu-tray flex min-w-0 flex-col gap-2.5 rounded-2xl border border-separator-border bg-background-secondary-default p-4"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <Icon className="size-4 shrink-0 text-foreground-icon-secondary" aria-hidden />
          <h2 id={id} className="text-body-medium text-text-primary">
            {title}
          </h2>
          <span className="truncate text-caption-1-regular text-text-tertiary tabular-nums">
            {meta}
          </span>
        </div>
        <Link
          href={href}
          aria-label={`View all in ${title}`}
          className="shrink-0 text-caption-1-semibold text-text-accent hover:underline"
        >
          Digest →
        </Link>
      </div>
      <div className="neu-card flex flex-col rounded-xl border border-border-button-default bg-background-primary-default px-3.5 py-2.5">
        {children}
      </div>
    </section>
  );
}

/**
 * Right-rail Segregated Signals Digest (the 20% passive-sensor view on Today):
 * 30-second scannable summaries for Inbox, Work (Office/Personal), and Bookmarks.
 */
export function SignalsDigestRail({ data }: { data: MorningBriefingData }) {
  const router = useRouter();
  const [mutating, startMutating] = useTransition();
  const { work, email, bookmarks, outreach, dailyJobs } = data;

  const onDoneBookmark = (id: string) =>
    startMutating(async () => {
      if (toastResult(await updateBookmarkStatusAction({ id, status: BookmarkStatus.DONE })).ok) {
        router.refresh();
      }
    });

  return (
    <div className="flex flex-col gap-4">
      {/* 1. Inbox — Actionable only */}
      <MicroDigestSection
        id="panel-inbox"
        title="Inbox"
        icon={RiInboxLine}
        meta={`${email.usefulEmails.length} actionable${email.spamRescuedCount > 0 ? ` · ${email.spamRescuedCount} rescued` : ""}`}
        href="/signals"
      >
        {email.usefulEmails.length === 0 ? (
          email.gmailAccountCount === 0 ? (
            <p className="text-body-2-regular text-text-secondary">
              No Gmail connected.{" "}
              <Link href="/settings?section=google" className="font-medium text-text-accent hover:underline">
                Connect
              </Link>
            </p>
          ) : (
            <p className="text-body-2-regular text-text-secondary">No actionable emails in the last 36h.</p>
          )
        ) : (
          <ul className="divide-y divide-separator-border">
            {email.usefulEmails.slice(0, 3).map((m) => (
              <li key={m.id} className="py-2 first:pt-0 last:pb-0">
                <Link
                  href={m.applicationId ? `/applications/${m.applicationId}?tab=conversation` : "/inbox"}
                  className="block rounded-md transition-colors hover:text-text-accent"
                >
                  <div className="flex items-center gap-1.5">
                    <span aria-hidden className="size-1.5 shrink-0 rounded-full bg-status-lime-text" />
                    <span className="truncate text-body-2-medium text-text-primary">{m.from}</span>
                    {m.fromSpam && (
                      <Chip variant="caption" color="yellow">
                        Spam
                      </Chip>
                    )}
                  </div>
                  <p className="mt-0.5 line-clamp-1 pl-3 text-caption-1-regular text-text-secondary">
                    {m.summary}
                  </p>
                </Link>
              </li>
            ))}
          </ul>
        )}
        {(outreach.repliedCount > 0 || dailyJobs.length > 0) && (
          <div className="mt-2 flex flex-wrap gap-3 border-t border-separator-border pt-2 text-caption-1-semibold">
            {outreach.repliedCount > 0 && (
              <Link href="/outreach" className="text-text-accent hover:underline">
                {plural(outreach.repliedCount, "outreach reply", "outreach replies")} →
              </Link>
            )}
            {dailyJobs.length > 0 && (
              <Link href="/jobs" className="text-text-accent hover:underline">
                {plural(dailyJobs.length, "job pick")} →
              </Link>
            )}
          </div>
        )}
      </MicroDigestSection>

      {/* 2. Work — Segregated Office vs Personal 2-bullet summary */}
      <MicroDigestSection
        id="panel-work"
        title="Work"
        icon={RiGitBranchLine}
        meta={
          work.accountCount === 0
            ? "Not connected"
            : `${work.officeCommits + work.personalCommits} commits · ${plural(work.openPrs, "PR")}`
        }
        href="/signals"
      >
        {work.accountCount === 0 ? (
          <p className="text-body-2-regular text-text-secondary">
            No GitHub connected.{" "}
            <Link href="/settings?section=github" className="font-medium text-text-accent hover:underline">
              Connect
            </Link>
          </p>
        ) : (
          <div className="flex flex-col divide-y divide-separator-border">
            <div className="pb-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-caption-1-semibold text-text-primary">Office</span>
                <span className="text-caption-1-regular text-text-tertiary tabular-nums">
                  {plural(work.officeCommits, "commit")} · {plural(work.openPrs, "PR")}
                </span>
              </div>
              {work.officeHighlights.length === 0 ? (
                <p className="mt-1 text-caption-1-regular text-text-tertiary">Quiet recently.</p>
              ) : (
                <ul className="mt-1 flex flex-col gap-0.5">
                  {work.officeHighlights.slice(0, 2).map((line, i) => (
                    <li key={i} className="line-clamp-1 text-caption-1-regular text-text-secondary">
                      • {line}
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <div className="pt-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-caption-1-semibold text-text-primary">Personal</span>
                <span className="text-caption-1-regular text-text-tertiary tabular-nums">
                  {plural(work.personalCommits, "commit")} · {plural(work.openIssues, "issue")}
                </span>
              </div>
              {work.personalHighlights.length === 0 ? (
                <p className="mt-1 text-caption-1-regular text-text-tertiary">Quiet recently.</p>
              ) : (
                <ul className="mt-1 flex flex-col gap-0.5">
                  {work.personalHighlights.slice(0, 2).map((line, i) => (
                    <li key={i} className="line-clamp-1 text-caption-1-regular text-text-secondary">
                      • {line}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        )}
      </MicroDigestSection>

      {/* 3. Bookmarks — Categorized counts + top 2–3 one-liners */}
      <MicroDigestSection
        id="panel-bookmarks"
        title="Bookmarks"
        icon={RiBookmarkLine}
        meta={`${bookmarks.unreadCount} unread${bookmarks.hiringCount > 0 ? ` · ${bookmarks.hiringCount} hiring` : ""}`}
        href="/signals"
      >
        {bookmarks.nudges.length === 0 ? (
          bookmarks.unreadCount === 0 &&
          /field theory|connect x|sync x bookmarks/i.test(bookmarks.summary) ? (
            <p className="text-body-2-regular text-text-secondary">
              No X account connected.{" "}
              <Link href="/settings?section=github" className="font-medium text-text-accent hover:underline">
                Connect
              </Link>
            </p>
          ) : (
            <p className="text-body-2-regular text-text-secondary">{bookmarks.summary}</p>
          )
        ) : (
          <ul className="divide-y divide-separator-border">
            {bookmarks.nudges.slice(0, 3).map((n) => (
              <li key={n.id} className="py-2 first:pt-0 last:pb-0">
                <p className="line-clamp-2 text-caption-1-regular text-text-primary">{n.message}</p>
                <div className="mt-1.5 flex items-center justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-1.5">
                    <Chip variant="caption" color={n.category === "job" ? "lime" : "soft"} className="capitalize">
                      {n.category}
                    </Chip>
                    {n.author && (
                      <span className="truncate text-caption-1-regular text-text-tertiary">
                        {n.author}
                      </span>
                    )}
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <a
                      href={n.url}
                      target="_blank"
                      rel="noreferrer"
                      className="text-caption-1-semibold text-text-secondary hover:text-text-primary hover:underline"
                    >
                      Open ↗
                    </a>
                    <Button
                      variant="ghost"
                      size="xs"
                      leadingIcon={RiCheckLine}
                      disabled={mutating}
                      onClick={() => onDoneBookmark(n.id)}
                    >
                      Done
                    </Button>
                  </div>
                </div>
              </li>
            ))}
          </ul>
        )}
      </MicroDigestSection>
    </div>
  );
}
