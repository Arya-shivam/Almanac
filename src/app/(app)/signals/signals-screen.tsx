"use client";

import {
  RiArrowRightLine,
  RiArrowRightUpLine,
  RiBookmarkLine,
  RiBookOpenLine,
  RiBriefcase4Line,
  RiCheckLine,
  RiGitBranchLine,
  RiInboxLine,
  RiMailCheckLine,
  RiSparkling2Line,
  RiToolsLine,
} from "@remixicon/react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTransition } from "react";

import { Accordion, AccordionItem } from "@/components/base/accordion/accordion";
import { Chip, type ChipColor } from "@/components/base/badges/chip";
import { Counter } from "@/components/base/badges/counter";
import { Button, ButtonLink } from "@/components/base/buttons/button";
import { LinkButton } from "@/components/base/buttons/link-button";
import { Tab, TabList, TabPanel, Tabs } from "@/components/base/tabs/tabs";
import { PAGE_CONTAINER_CLASS, PageHeader } from "@/components/page-header";
import { toastResult } from "@/components/toast";
import { BookmarkStatus } from "@/generated/prisma/enums";
import type { ArsenalItem, WeekendPick } from "@/lib/automation/tools-arsenal";
import { updateBookmarkStatusAction } from "@/lib/daily-briefing/actions";
import type { MorningBriefingData } from "@/lib/daily-briefing/data";
import type { RepoActivity } from "@/lib/github/sync";
import { cx } from "@/utils/cx";

import { BriefingSync } from "../morning-briefing";
import { ToolsArsenalTab } from "./tools-arsenal-tab";

export type SignalsBookmarkItem = {
  id: string;
  authorHandle: string;
  authorName: string;
  url: string;
  text: string;
  category: string;
  summary: string;
  actionHint: string;
  status: string;
};

export type SignalsData = {
  briefing: MorningBriefingData;
  repos: RepoActivity[];
  bookmarks: SignalsBookmarkItem[];
  arsenalItems?: ArsenalItem[];
  weekendPicks?: WeekendPick[];
  uncategorizedCount?: number;
};

const plural = (count: number, one: string, many = `${one}s`) =>
  `${count} ${count === 1 ? one : many}`;

const STUDY_CATEGORIES = new Set(["article", "tutorial", "repo", "tool", "learning"]);

const CATEGORY_COLOR: Record<string, ChipColor> = {
  job: "lime",
  article: "blue",
  tutorial: "cyan",
  repo: "purple",
  tool: "orange",
  idea: "yellow",
};

function bookmarkHeadline(item: SignalsBookmarkItem): string {
  const clean = item.summary.trim() || item.text.trim();
  return clean.length > 160 ? `${clean.slice(0, 157)}…` : clean;
}

/**
 * Signals Digest (/signals):
 * The 20% passive-sensor view. Segregates Gmail Inbox, GitHub Work (Office vs Personal),
 * and X Bookmarks into crisp 30-second summaries with raw feeds collapsed in BoardUI Accordions.
 */
export function SignalsScreen({ data }: { data: SignalsData }) {
  const router = useRouter();
  const [mutating, startMutating] = useTransition();
  const {
    briefing,
    repos,
    bookmarks,
    arsenalItems = [],
    weekendPicks = [],
    uncategorizedCount = 0,
  } = data;
  const activeArsenalCount = arsenalItems.filter((i) => i.status === "saved").length;
  const { email, work, outreach } = briefing;

  const unreadBookmarks = bookmarks.filter((b) => b.status === BookmarkStatus.UNREAD);
  const hiringBookmarks = unreadBookmarks.filter((b) => b.category === "job");
  const studyBookmarks = unreadBookmarks.filter((b) => STUDY_CATEGORIES.has(b.category));
  const otherBookmarks = unreadBookmarks.filter(
    (b) => b.category !== "job" && !STUDY_CATEGORIES.has(b.category),
  );

  const totalCommits = work.officeCommits + work.personalCommits;
  const officeRepos = repos.filter((r) => r.area === "OFFICE");
  const personalRepos = repos.filter((r) => r.area === "PERSONAL");

  const markBookmarkDone = (id: string) =>
    startMutating(async () => {
      if (toastResult(await updateBookmarkStatusAction({ id, status: BookmarkStatus.DONE })).ok) {
        router.refresh();
      }
    });

  const summaryLine = [
    plural(email.usefulEmails.length, "actionable email"),
    plural(totalCommits, "commit"),
    `${unreadBookmarks.length} unread bookmarks`,
  ].join(" · ");

  return (
    <PageHeader
      title="Signals"
      description={`Pre-summarized passive feeds so you can scan in under a minute and return to Learning or Jobs. ${summaryLine}.`}
      actions={<BriefingSync gmailAccountCount={email.gmailAccountCount} />}
    >
      <div className={cx(PAGE_CONTAINER_CLASS, "flex flex-col gap-6 pb-14")}>
        <Tabs defaultSelectedKey="inbox" className="gap-5">
          <TabList aria-label="Signal streams">
            <Tab id="inbox" icon={RiInboxLine} count={email.usefulEmails.length}>
              Inbox · Actionable
            </Tab>
            <Tab id="work" icon={RiGitBranchLine} count={totalCommits}>
              Work · Office &amp; Personal
            </Tab>
            <Tab id="bookmarks" icon={RiBookmarkLine} count={unreadBookmarks.length}>
              Bookmarks · Categorized
            </Tab>
            <Tab id="arsenal" icon={RiToolsLine} count={activeArsenalCount}>
              Tools &amp; Repos
            </Tab>
          </TabList>

          {/* 1. INBOX — Actionable only */}
          <TabPanel id="inbox" className="flex flex-col gap-4">
            <section className="neu-tray flex flex-col gap-4 rounded-2xl border border-separator-border bg-background-secondary-default p-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-col gap-0.5">
                  <div className="flex items-center gap-2">
                    <h2 className="text-title-3-semibold text-text-primary">Actionable emails</h2>
                    {email.spamRescuedCount > 0 && (
                      <Chip variant="caption" color="yellow">
                        {plural(email.spamRescuedCount, "rescued from Spam")}
                      </Chip>
                    )}
                  </div>
                  <p className="text-body-2-regular text-text-secondary">
                    Only recruiter messages, interview updates, and direct replies from the last 36 hours.
                  </p>
                </div>
                <LinkButton href="/inbox" variant="primary" size="small" trailingIcon={RiArrowRightLine}>
                  Full inbox
                </LinkButton>
              </div>

              {email.gmailAccountCount === 0 ? (
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border-button-default bg-background-primary-default px-4 py-4">
                  <p className="text-body-regular text-text-secondary">
                    Connect Gmail to surface recruiter replies and rescue hiring emails from Spam.
                  </p>
                  <ButtonLink href="/settings?section=google" variant="secondary" size="small">
                    Connect Gmail
                  </ButtonLink>
                </div>
              ) : email.usefulEmails.length === 0 ? (
                <div className="rounded-xl border border-border-button-default bg-background-primary-default px-4 py-5 text-body-regular text-text-secondary">
                  Inbox clear — no actionable emails waiting in the last 36 hours.
                </div>
              ) : (
                <ul className="flex flex-col gap-2">
                  {email.usefulEmails.map((m) => (
                    <li key={m.id}>
                      <Link
                        href={m.applicationId ? `/applications/${m.applicationId}?tab=conversation` : "/inbox"}
                        className="neu-card-interactive flex items-start justify-between gap-3 rounded-xl border border-border-button-default bg-background-primary-default px-4 py-3 hover:border-border-button-hover hover:bg-background-primary-hover"
                      >
                        <div className="flex min-w-0 flex-1 flex-col gap-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="truncate text-body-medium text-text-primary">{m.from}</span>
                            {m.fromSpam && (
                              <Chip variant="caption" color="yellow">
                                Rescued from Spam
                              </Chip>
                            )}
                            {m.category && (
                              <Chip variant="caption" color="soft" className="capitalize">
                                {m.category}
                              </Chip>
                            )}
                          </div>
                          <p className="line-clamp-2 text-body-2-regular text-text-secondary">{m.summary}</p>
                        </div>
                        <span className="shrink-0 self-center text-body-2-medium text-text-accent">
                          {m.applicationId ? "Open thread →" : "Review →"}
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}

              {outreach.repliedCount > 0 && (
                <div className="flex items-center justify-between gap-3 rounded-xl border border-border-button-default bg-background-primary-default px-4 py-3">
                  <div className="flex items-center gap-2 text-body-2-medium text-text-primary">
                    <RiMailCheckLine className="size-4 text-status-lime-text" aria-hidden />
                    <span>{plural(outreach.repliedCount, "cold outreach reply", "cold outreach replies")} received</span>
                  </div>
                  <LinkButton href="/outreach" variant="primary" size="small" trailingIcon={RiArrowRightLine}>
                    View outreach
                  </LinkButton>
                </div>
              )}
            </section>
          </TabPanel>

          {/* 2. WORK — Office vs Personal Digest (Raw commits collapsed) */}
          <TabPanel id="work" className="flex flex-col gap-5">
            {work.accountCount === 0 ? (
              <section className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-separator-border bg-background-secondary-default p-6">
                <div className="flex flex-col gap-1">
                  <h2 className="text-title-3-semibold text-text-primary">No GitHub account connected</h2>
                  <p className="text-body-regular text-text-secondary">
                    Connect GitHub once to get separate 2-bullet Office and Personal summaries automatically.
                  </p>
                </div>
                <ButtonLink href="/settings?section=github" variant="primary" size="small">
                  Connect GitHub
                </ButtonLink>
              </section>
            ) : (
              <>
                <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                  <WorkAreaDigestCard
                    title="Office"
                    chipColor="gray"
                    commits={work.officeCommits}
                    secondaryMetric={plural(work.openPrs, "open PR")}
                    highlights={work.officeHighlights}
                    href="/work?area=office"
                  />
                  <WorkAreaDigestCard
                    title="Personal"
                    chipColor="blue"
                    commits={work.personalCommits}
                    secondaryMetric={plural(work.openIssues, "open issue")}
                    highlights={work.personalHighlights}
                    href="/work?area=personal"
                  />
                </div>

                {repos.length > 0 && (
                  <Accordion variant="separated">
                    <AccordionItem
                      id="raw-repos"
                      icon={RiGitBranchLine}
                      title="Inspect raw repository activity"
                      description={`${plural(officeRepos.length, "office repo")} · ${plural(personalRepos.length, "personal repo")} — collapsed by default to save reading time`}
                    >
                      <div className="grid grid-cols-1 gap-2.5 pt-1 md:grid-cols-2">
                        {repos.slice(0, 12).map((repo) => (
                          <div
                            key={repo.fullName}
                            className="flex flex-col gap-1 rounded-xl border border-separator-border bg-background-secondary-default px-3.5 py-2.5"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="truncate text-body-2-medium text-text-primary">
                                {repo.fullName}
                              </span>
                              <Chip variant="caption" color={repo.area === "OFFICE" ? "gray" : "blue"}>
                                {repo.area === "OFFICE" ? "Office" : "Personal"}
                              </Chip>
                            </div>
                            <p className="text-caption-1-regular text-text-secondary tabular-nums">
                              {plural(repo.commits.length, "commit")} · {plural(repo.openPrs.length, "open PR")} ·{" "}
                              {plural(repo.openIssues.length, "issue")}
                            </p>
                          </div>
                        ))}
                      </div>
                      <div className="pt-3">
                        <LinkButton href="/work" variant="primary" size="small" trailingIcon={RiArrowRightLine}>
                          Open full Work &amp; repos view
                        </LinkButton>
                      </div>
                    </AccordionItem>
                  </Accordion>
                )}
              </>
            )}
          </TabPanel>

          {/* 3. BOOKMARKS — Categorized & Routed */}
          <TabPanel id="bookmarks" className="flex flex-col gap-5">
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              {/* Hiring Leads Bucket → Jobs */}
              <section className="neu-tray flex flex-col gap-3 rounded-2xl border border-separator-border bg-background-secondary-default p-5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <RiBriefcase4Line className="size-5 text-status-lime-text" aria-hidden />
                    <h2 className="text-title-3-semibold text-text-primary">Hiring leads</h2>
                    <Counter>{hiringBookmarks.length}</Counter>
                  </div>
                  <LinkButton href="/outreach" variant="primary" size="small" trailingIcon={RiArrowRightLine}>
                    Outreach &amp; leads
                  </LinkButton>
                </div>
                <p className="text-body-2-regular text-text-secondary">
                  Auto-routed from X bookmarks mentioning open roles or hiring founders.
                </p>
                {hiringBookmarks.length === 0 ? (
                  <p className="rounded-xl border border-border-button-default bg-background-primary-default px-4 py-4 text-body-2-regular text-text-secondary">
                    No unread hiring leads right now.
                  </p>
                ) : (
                  <ul className="flex flex-col gap-2">
                    {hiringBookmarks.slice(0, 5).map((b) => (
                      <BookmarkDigestRow
                        key={b.id}
                        item={b}
                        busy={mutating}
                        onDone={() => markBookmarkDone(b.id)}
                        routeAction={{ label: "Draft outreach", href: "/outreach" }}
                      />
                    ))}
                  </ul>
                )}
              </section>

              {/* Study Queue Bucket → Learning */}
              <section className="neu-tray flex flex-col gap-3 rounded-2xl border border-separator-border bg-background-secondary-default p-5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <RiBookOpenLine className="size-5 text-text-accent" aria-hidden />
                    <h2 className="text-title-3-semibold text-text-primary">Study queue</h2>
                    <Counter>{studyBookmarks.length}</Counter>
                  </div>
                  <LinkButton href="/learning" variant="primary" size="small" trailingIcon={RiArrowRightLine}>
                    Open Learning
                  </LinkButton>
                </div>
                <p className="text-body-2-regular text-text-secondary">
                  Articles, tutorials, tools, and repos auto-routed straight into your Learning Study Queue.
                </p>
                {studyBookmarks.length === 0 ? (
                  <p className="rounded-xl border border-border-button-default bg-background-primary-default px-4 py-4 text-body-2-regular text-text-secondary">
                    No unread study bookmarks waiting.
                  </p>
                ) : (
                  <ul className="flex flex-col gap-2">
                    {studyBookmarks.slice(0, 5).map((b) => (
                      <BookmarkDigestRow
                        key={b.id}
                        item={b}
                        busy={mutating}
                        onDone={() => markBookmarkDone(b.id)}
                        routeAction={{ label: "Study", href: "/learning" }}
                      />
                    ))}
                  </ul>
                )}
              </section>
            </div>

            {otherBookmarks.length > 0 && (
              <Accordion variant="separated">
                <AccordionItem
                  id="other-bookmarks"
                  icon={RiSparkling2Line}
                  title={`Other unread bookmarks (${otherBookmarks.length})`}
                  description="General ideas and uncategorized posts — collapsed so they stay out of your core focus"
                >
                  <ul className="flex flex-col gap-2 pt-1">
                    {otherBookmarks.slice(0, 12).map((b) => (
                      <BookmarkDigestRow
                        key={b.id}
                        item={b}
                        busy={mutating}
                        onDone={() => markBookmarkDone(b.id)}
                      />
                    ))}
                  </ul>
                  <div className="pt-3">
                    <LinkButton href="/bookmarks" variant="primary" size="small" trailingIcon={RiArrowRightLine}>
                      Manage all bookmarks
                    </LinkButton>
                  </div>
                </AccordionItem>
              </Accordion>
            )}
          </TabPanel>

          {/* 4. TOOLS & REPOS ARSENAL */}
          <TabPanel id="arsenal" className="flex flex-col gap-4">
            <ToolsArsenalTab
              items={arsenalItems}
              weekendPicks={weekendPicks}
              uncategorizedCount={uncategorizedCount}
            />
          </TabPanel>
        </Tabs>
      </div>
    </PageHeader>
  );
}

function WorkAreaDigestCard({
  title,
  chipColor,
  commits,
  secondaryMetric,
  highlights,
  href,
}: {
  title: string;
  chipColor: ChipColor;
  commits: number;
  secondaryMetric: string;
  highlights: string[];
  href: string;
}) {
  return (
    <section className="neu-tray flex flex-col gap-3 rounded-2xl border border-separator-border bg-background-secondary-default p-5">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <h2 className="text-title-3-semibold text-text-primary">{title}</h2>
          <Chip variant="caption" color={chipColor}>
            {plural(commits, "commit")} · {secondaryMetric}
          </Chip>
        </div>
        <LinkButton href={href} variant="secondary" size="xs" trailingIcon={RiArrowRightLine}>
          Details
        </LinkButton>
      </div>
      <div
        className={cx(
          "flex flex-1 flex-col rounded-xl p-4",
          highlights.length > 0
            ? "ai-gemini-border"
            : "neu-card border border-border-button-default bg-background-primary-default",
        )}
      >
        {highlights.length === 0 ? (
          <p className="text-body-2-regular text-text-secondary">No recent highlights recorded.</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {highlights.slice(0, 4).map((line, idx) => (
              <li key={idx} className="flex items-start gap-2 text-body-2-regular text-text-primary">
                <span aria-hidden className="mt-1.5 size-1.5 shrink-0 rounded-full bg-accent-600" />
                <span>{line}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}

function BookmarkDigestRow({
  item,
  busy,
  onDone,
  routeAction,
}: {
  item: SignalsBookmarkItem;
  busy: boolean;
  onDone: () => void;
  routeAction?: { label: string; href: string };
}) {
  return (
    <li className="neu-card flex flex-col gap-2 rounded-xl border border-border-button-default bg-background-primary-default px-3.5 py-3">
      <p className="line-clamp-2 text-body-2-regular text-text-primary">{bookmarkHeadline(item)}</p>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <Chip variant="caption" color={CATEGORY_COLOR[item.category] ?? "soft"} className="capitalize">
            {item.category}
          </Chip>
          {item.authorHandle && (
            <span className="truncate text-caption-1-regular text-text-tertiary">
              @{item.authorHandle.replace(/^@/, "")}
            </span>
          )}
        </div>
        <div className="flex items-center gap-2">
          {routeAction && (
            <LinkButton href={routeAction.href} variant="primary" size="xs">
              {routeAction.label}
            </LinkButton>
          )}
          <a
            href={item.url}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-0.5 text-caption-1-semibold text-text-secondary hover:text-text-primary hover:underline"
          >
            Open <RiArrowRightUpLine className="size-3.5" aria-hidden />
          </a>
          <Button
            variant="ghost"
            size="xs"
            leadingIcon={RiCheckLine}
            disabled={busy}
            onClick={onDone}
          >
            Done
          </Button>
        </div>
      </div>
    </li>
  );
}
