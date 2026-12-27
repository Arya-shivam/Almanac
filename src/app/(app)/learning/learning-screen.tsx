"use client";

import {
  RiAddLine,
  RiArrowRightUpLine,
  RiBookmarkLine,
  RiBookOpenLine,
  RiCheckLine,
  RiChromeLine,
  RiDeleteBinLine,
  RiFocus3Line,
  RiHistoryLine,
  RiPlayCircleLine,
  RiRefreshLine,
  RiSparkling2Line,
} from "@remixicon/react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

import { Accordion, AccordionItem } from "@/components/base/accordion/accordion";
import { Chip, type ChipColor } from "@/components/base/badges/chip";
import { Counter } from "@/components/base/badges/counter";
import { Button, ButtonLink } from "@/components/base/buttons/button";
import { Checkbox } from "@/components/base/checkbox/checkbox";
import { ProgressBar } from "@/components/base/progress/progress";
import { Tab, TabList, TabPanel, Tabs } from "@/components/base/tabs/tabs";
import { DailyChecklistCard } from "@/components/daily-checklist-card";
import { PAGE_CONTAINER_CLASS, PageHeader } from "@/components/page-header";
import { SyncRangePicker } from "@/components/sync-range-picker";
import { toast, toastResult } from "@/components/toast";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { BookmarkStatus } from "@/generated/prisma/enums";
import {
  addLearningGoalAction,
  addLearningResourceAction,
  deleteLearningGoalAction,
  deleteLearningResourceAction,
  saveNightlySettingsAction,
  syncLearningHistoryAction,
  toggleLearningGoalAction,
  updateBookmarkStatusAction,
} from "@/lib/daily-briefing/actions";
import type { OpenChromeTab } from "@/lib/chrome/open-tabs";
import type { DailyChecklistSnapshot } from "@/lib/daily-checklist";
import type { ChromeProfileInfo, ChromeVisit } from "@/lib/learning/chrome-history";
import type { SyncRangeInput } from "@/lib/sync-range";
import { cx } from "@/utils/cx";

type LearningDigestView = {
  day: string;
  summary: string;
  generatedAt: string;
  studyHighlights: string[];
  suggestedNextStep: string;
  youtube: ChromeVisit[];
  vaultPages: ChromeVisit[];
  available: boolean;
  chromePath: string | null;
  error: string | null;
};

type GoalView = {
  id: string;
  title: string;
  topic: string;
  done: boolean;
};

type ResourceView = {
  id: string;
  name: string;
  url: string;
  domain: string;
  topic: string;
  notes: string;
};

type StudyBookmarkView = {
  id: string;
  authorHandle: string;
  url: string;
  text: string;
  category: string;
  summary: string;
};

const SUGGESTED_SITES = [
  { name: "TakeUForward", url: "https://takeuforward.org", topic: "DSA" },
  { name: "Go by Example", url: "https://gobyexample.com", topic: "Golang" },
  { name: "roadmap.sh", url: "https://roadmap.sh", topic: "DevOps" },
];

const CATEGORY_COLOR: Record<string, ChipColor> = {
  article: "blue",
  tutorial: "cyan",
  repo: "purple",
  tool: "orange",
  learning: "lime",
};

function bookmarkTitle(item: StudyBookmarkView): string {
  const clean = item.summary.trim() || item.text.trim();
  return clean.length > 140 ? `${clean.slice(0, 137)}…` : clean;
}

/**
 * Learning Hub (/learning):
 * Focused 3-tab BoardUI workspace — Focus & Goals (default), Study Queue (auto-fed from X bookmarks + vault),
 * and History Digest (summarized Chrome/YouTube recap with raw visits collapsed in Accordions).
 */
export function LearningScreen({
  digest,
  chromeProfiles,
  selectedChromePath,
  goals,
  resources,
  studyBookmarks = [],
  openStudyTabs = [],
  dailyChecklist = null,
}: {
  digest: LearningDigestView | null;
  chromeProfiles: ChromeProfileInfo[];
  selectedChromePath: string;
  goals: GoalView[];
  resources: ResourceView[];
  studyBookmarks?: StudyBookmarkView[];
  openStudyTabs?: OpenChromeTab[];
  dailyChecklist?: DailyChecklistSnapshot | null;
}) {
  const router = useRouter();
  const [busy, startBusy] = useTransition();
  const [profilePath, setProfilePath] = useState(selectedChromePath);
  const [syncRange, setSyncRange] = useState<SyncRangeInput>({ preset: "7d" });

  const [goalTitle, setGoalTitle] = useState("");
  const [goalTopic, setGoalTopic] = useState("");

  const [siteName, setSiteName] = useState("");
  const [siteUrl, setSiteUrl] = useState("");
  const [siteTopic, setSiteTopic] = useState("");
  const [siteNotes, setSiteNotes] = useState("");

  const syncNow = () =>
    startBusy(async () => {
      toastResult(await syncLearningHistoryAction({ range: syncRange }));
      router.refresh();
    });

  const selectProfile = (nextPath: string) => {
    setProfilePath(nextPath);
    startBusy(async () => {
      const res = toastResult(await saveNightlySettingsAction({ chromeHistoryPath: nextPath }));
      if (res.ok) {
        const chosen = chromeProfiles.find((p) => p.historyPath === nextPath);
        toast(chosen ? `Switched to ${chosen.label} — syncing history…` : "Updated Chrome profile — syncing history…");
        toastResult(await syncLearningHistoryAction({ range: syncRange }));
        router.refresh();
      }
    });
  };

  const addGoal = (e: React.FormEvent) => {
    e.preventDefault();
    if (!goalTitle.trim()) return;
    startBusy(async () => {
      const res = toastResult(await addLearningGoalAction({ title: goalTitle.trim(), topic: goalTopic.trim() }));
      if (res.ok) {
        setGoalTitle("");
        setGoalTopic("");
        router.refresh();
      }
    });
  };

  const toggleGoal = (id: string, done: boolean) =>
    startBusy(async () => {
      if (toastResult(await toggleLearningGoalAction({ id, done })).ok) router.refresh();
    });

  const removeGoal = (id: string) =>
    startBusy(async () => {
      if (toastResult(await deleteLearningGoalAction({ id })).ok) router.refresh();
    });

  const promoteBookmarkToGoal = (b: StudyBookmarkView) =>
    startBusy(async () => {
      const title = bookmarkTitle(b).slice(0, 110);
      const res = toastResult(await addLearningGoalAction({ title, topic: b.category }));
      if (res.ok) {
        await updateBookmarkStatusAction({ id: b.id, status: BookmarkStatus.DONE });
        toast("Added bookmark to weekly focus goals");
        router.refresh();
      }
    });

  const markBookmarkDone = (id: string) =>
    startBusy(async () => {
      if (toastResult(await updateBookmarkStatusAction({ id, status: BookmarkStatus.DONE })).ok) router.refresh();
    });

  const addSite = (e: React.FormEvent) => {
    e.preventDefault();
    if (!siteName.trim() || !siteUrl.trim()) return;
    startBusy(async () => {
      const res = toastResult(
        await addLearningResourceAction({
          name: siteName.trim(),
          url: siteUrl.trim(),
          topic: siteTopic.trim(),
          notes: siteNotes.trim(),
        }),
      );
      if (res.ok) {
        setSiteName("");
        setSiteUrl("");
        setSiteTopic("");
        setSiteNotes("");
        router.refresh();
      }
    });
  };

  const quickAddSite = (site: { name: string; url: string; topic: string }) =>
    startBusy(async () => {
      if (toastResult(await addLearningResourceAction({ ...site, notes: "" })).ok) router.refresh();
    });

  const removeSite = (id: string) =>
    startBusy(async () => {
      if (toastResult(await deleteLearningResourceAction({ id })).ok) router.refresh();
    });

  const openCount = goals.filter((g) => !g.done).length;
  const doneCount = goals.length - openCount;
  const completionPct = goals.length === 0 ? 0 : Math.round((doneCount / goals.length) * 100);
  const historyCount = (digest?.vaultPages.length ?? 0) + (digest?.youtube.length ?? 0);
  const knownProfile = chromeProfiles.some((p) => p.historyPath.toLowerCase() === profilePath.toLowerCase());

  return (
    <PageHeader
      title="Learning"
      description={`${openCount} open ${openCount === 1 ? "goal" : "goals"} · ${studyBookmarks.length} queued study bookmarks · ${resources.length} vault sites`}
      actions={
        <Button variant="secondary" size="medium" leadingIcon={RiRefreshLine} onClick={syncNow} disabled={busy}>
          {busy ? "Syncing…" : "Sync history"}
        </Button>
      }
    >
      <div className={cx(PAGE_CONTAINER_CLASS, "flex flex-col gap-6 pb-14")}>
        <Tabs defaultSelectedKey="focus" className="gap-5">
          <TabList aria-label="Learning workspace sections">
            <Tab id="focus" icon={RiFocus3Line} count={openCount}>
              Focus &amp; Goals
            </Tab>
            <Tab id="queue" icon={RiBookmarkLine} count={studyBookmarks.length}>
              Study Queue &amp; Vault
            </Tab>
            <Tab id="history" icon={RiHistoryLine} count={historyCount}>
              History Digest
            </Tab>
          </TabList>

          {/* TAB 1: FOCUS & GOALS */}
          <TabPanel id="focus" className="flex flex-col gap-5">
            {dailyChecklist && <DailyChecklistCard initial={dailyChecklist} defaultCalendarOpen />}

            {digest?.suggestedNextStep && (
              <section className="ai-gemini-border ai-gemini-surface-secondary flex items-start gap-3 rounded-2xl px-5 py-4">
                <span className="neu-icon-tile mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-lg border border-border-button-default bg-background-primary-default text-text-accent">
                  <RiSparkling2Line className="size-4" aria-hidden />
                </span>
                <div className="flex min-w-0 flex-col gap-0.5">
                  <span className="text-caption-1-semibold text-text-tertiary">Suggested next step</span>
                  <p className="text-body-medium text-text-primary">{digest.suggestedNextStep}</p>
                </div>
              </section>
            )}

            <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-[minmax(0,1fr)_320px]">
              {/* Weekly Focus Goals */}
              <section className="neu-tray flex flex-col gap-4 rounded-2xl border border-separator-border bg-background-secondary-default p-5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-col gap-0.5">
                    <div className="flex items-center gap-2">
                      <h2 className="text-title-3-semibold text-text-primary">Weekly focus goals</h2>
                      <Counter>{openCount}</Counter>
                    </div>
                    <p className="text-body-2-regular text-text-secondary">
                      Keep 2–4 concrete topics here so your study time stays deliberate.
                    </p>
                  </div>
                  {goals.length > 0 && (
                    <Chip variant="bold" color={completionPct >= 50 ? "lime" : "neutral"}>
                      {doneCount}/{goals.length} done ({completionPct}%)
                    </Chip>
                  )}
                </div>

                {goals.length > 0 && (
                  <ProgressBar
                    aria-label="Weekly goal completion"
                    value={completionPct}
                    showValueLabel={false}
                    size="md"
                  />
                )}

                <form onSubmit={addGoal} className="flex flex-wrap gap-2">
                  <Input
                    aria-label="Goal title"
                    placeholder="e.g. Finish Go concurrency patterns & 10 DP problems"
                    value={goalTitle}
                    onChange={(e) => setGoalTitle(e.target.value)}
                    className="min-w-[220px] flex-1"
                  />
                  <Input
                    aria-label="Topic tag"
                    placeholder="Topic (Go, DSA…)"
                    value={goalTopic}
                    onChange={(e) => setGoalTopic(e.target.value)}
                    className="w-[150px]"
                  />
                  <Button
                    type="submit"
                    variant="primary"
                    size="small"
                    leadingIcon={RiAddLine}
                    disabled={busy || !goalTitle.trim()}
                  >
                    Add goal
                  </Button>
                </form>

                {goals.length === 0 ? (
                  <div className="rounded-xl border border-border-button-default bg-background-primary-default px-4 py-5 text-body-2-regular text-text-secondary">
                    No weekly goals yet. Add 2–3 focused topics above or promote an item from your Study Queue.
                  </div>
                ) : (
                  <ul className="flex flex-col gap-2">
                    {goals.map((goal) => (
                      <li
                        key={goal.id}
                        className="neu-card flex items-center justify-between gap-3 rounded-xl border border-border-button-default bg-background-primary-default px-3.5 py-2.5"
                      >
                        <div className="flex min-w-0 flex-1 items-center gap-2.5">
                          <Checkbox
                            isSelected={goal.done}
                            isDisabled={busy}
                            onChange={(checked) => toggleGoal(goal.id, checked)}
                            aria-label={`Mark "${goal.title}" ${goal.done ? "incomplete" : "done"}`}
                          >
                            <span
                              className={cx(
                                "text-body-medium",
                                goal.done ? "text-text-tertiary line-through" : "text-text-primary",
                              )}
                            >
                              {goal.title}
                            </span>
                          </Checkbox>
                          {goal.topic && (
                            <Chip variant="caption" color="soft">
                              {goal.topic}
                            </Chip>
                          )}
                        </div>
                        <Button
                          variant="ghost"
                          size="xs"
                          iconOnly
                          leadingIcon={RiDeleteBinLine}
                          aria-label={`Remove ${goal.title}`}
                          disabled={busy}
                          onClick={() => removeGoal(goal.id)}
                        />
                      </li>
                    ))}
                  </ul>
                )}
              </section>

              {/* Quick-Launch Study Sites + Active Chrome Study Tabs Rail */}
              <aside className="flex flex-col gap-5">
                <section className="neu-tray flex flex-col gap-3 rounded-2xl border border-separator-border bg-background-secondary-default p-5">
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="text-headline-medium text-text-primary">Quick launch</h2>
                    <Counter>{resources.length}</Counter>
                  </div>
                  <p className="text-caption-1-regular text-text-secondary">
                    Jump directly into your pinned learning sites.
                  </p>
                  {resources.length === 0 ? (
                    <div className="flex flex-col gap-2">
                      {SUGGESTED_SITES.map((s) => (
                        <Button
                          key={s.url}
                          variant="secondary"
                          size="small"
                          leadingIcon={RiAddLine}
                          disabled={busy}
                          onClick={() => quickAddSite(s)}
                          className="justify-start"
                        >
                          {s.name} ({s.topic})
                        </Button>
                      ))}
                    </div>
                  ) : (
                    <ul className="flex flex-col gap-1.5">
                      {resources.map((site) => (
                        <li key={site.id}>
                          <a
                            href={site.url}
                            target="_blank"
                            rel="noreferrer"
                            className="neu-card-interactive flex items-center justify-between gap-2 rounded-xl border border-border-button-default bg-background-primary-default px-3 py-2 text-body-2-medium text-text-primary hover:border-border-button-hover hover:bg-background-primary-hover"
                          >
                            <span className="truncate">{site.name}</span>
                            <span className="flex shrink-0 items-center gap-1.5">
                              {site.topic && (
                                <Chip variant="caption" color="soft">
                                  {site.topic}
                                </Chip>
                              )}
                              <RiArrowRightUpLine className="size-3.5 text-foreground-icon-tertiary" aria-hidden />
                            </span>
                          </a>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>

                {openStudyTabs.length > 0 && (
                  <section className="neu-tray flex flex-col gap-3 rounded-2xl border border-separator-border bg-background-secondary-default p-5">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <RiChromeLine className="size-4 text-text-accent" aria-hidden />
                        <h2 className="text-headline-medium text-text-primary">Open in Chrome</h2>
                      </div>
                      <Counter>{openStudyTabs.length}</Counter>
                    </div>
                    <p className="text-caption-1-regular text-text-secondary">
                      Study tabs detected in Chrome — safe to keep open while you learn.
                    </p>
                    <ul className="flex flex-col gap-1.5">
                      {openStudyTabs.slice(0, 8).map((tab) => (
                        <li key={tab.id}>
                          <a
                            href={tab.url}
                            target="_blank"
                            rel="noreferrer"
                            className="neu-card-interactive flex items-center justify-between gap-2 rounded-xl border border-border-button-default bg-background-primary-default px-3 py-2 text-body-2-medium text-text-primary hover:border-border-button-hover hover:bg-background-primary-hover"
                          >
                            <span className="truncate">{tab.title}</span>
                            <span className="flex shrink-0 items-center gap-1.5">
                              <Chip variant="caption" color="soft">
                                {tab.sourceHint}
                              </Chip>
                              <RiArrowRightUpLine className="size-3.5 text-foreground-icon-tertiary" aria-hidden />
                            </span>
                          </a>
                        </li>
                      ))}
                    </ul>
                  </section>
                )}
              </aside>
            </div>
          </TabPanel>

          {/* TAB 2: STUDY QUEUE (AUTO-ROUTED BOOKMARKS) + VAULT */}
          <TabPanel id="queue" className="grid grid-cols-1 items-start gap-5 lg:grid-cols-2">
            {/* Auto-routed Study Bookmarks */}
            <section className="neu-tray flex flex-col gap-4 rounded-2xl border border-separator-border bg-background-secondary-default p-5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <RiBookOpenLine className="size-5 text-text-accent" aria-hidden />
                  <h2 className="text-title-3-semibold text-text-primary">From X Bookmarks</h2>
                  <Counter>{studyBookmarks.length}</Counter>
                </div>
              </div>
              <p className="text-body-2-regular text-text-secondary">
                Unread articles, tutorials, tools, and repos automatically routed here so they don&apos;t get lost in a raw feed.
              </p>

              {studyBookmarks.length === 0 ? (
                <div className="rounded-xl border border-border-button-default bg-background-primary-default px-4 py-5 text-body-2-regular text-text-secondary">
                  All caught up — no unread study bookmarks waiting.
                </div>
              ) : (
                <ul className="flex flex-col gap-2">
                  {studyBookmarks.map((b) => (
                    <li
                      key={b.id}
                      className="flex flex-col gap-2 rounded-xl border border-border-button-default bg-background-primary-default px-3.5 py-3 shadow-2xs"
                    >
                      <p className="line-clamp-2 text-body-2-regular text-text-primary">{bookmarkTitle(b)}</p>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <Chip
                            variant="caption"
                            color={CATEGORY_COLOR[b.category] ?? "soft"}
                            className="capitalize"
                          >
                            {b.category}
                          </Chip>
                          {b.authorHandle && (
                            <span className="text-caption-1-regular text-text-tertiary">
                              @{b.authorHandle.replace(/^@/, "")}
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-1.5">
                          <Button
                            variant="secondary"
                            size="xs"
                            leadingIcon={RiAddLine}
                            disabled={busy}
                            onClick={() => promoteBookmarkToGoal(b)}
                          >
                            Make goal
                          </Button>
                          <a
                            href={b.url}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-0.5 px-1.5 text-caption-1-semibold text-text-secondary hover:text-text-primary hover:underline"
                          >
                            Open <RiArrowRightUpLine className="size-3.5" aria-hidden />
                          </a>
                          <Button
                            variant="ghost"
                            size="xs"
                            iconOnly
                            leadingIcon={RiCheckLine}
                            aria-label="Mark study bookmark done"
                            disabled={busy}
                            onClick={() => markBookmarkDone(b.id)}
                          />
                        </div>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            {/* Learning Website Vault */}
            <section className="neu-tray flex flex-col gap-4 rounded-2xl border border-separator-border bg-background-secondary-default p-5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex flex-col gap-0.5">
                  <div className="flex items-center gap-2">
                    <h2 className="text-title-3-semibold text-text-primary">Website vault</h2>
                    <Counter>{resources.length}</Counter>
                  </div>
                  <p className="text-body-2-regular text-text-secondary">
                    Chrome History sync only reads YouTube plus the study domains saved here.
                  </p>
                </div>
              </div>

              <form onSubmit={addSite} className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <Input
                  aria-label="Website name"
                  placeholder="Site name (e.g. TakeUForward)"
                  value={siteName}
                  onChange={(e) => setSiteName(e.target.value)}
                />
                <Input
                  aria-label="Website URL"
                  placeholder="URL (e.g. takeuforward.org)"
                  value={siteUrl}
                  onChange={(e) => setSiteUrl(e.target.value)}
                />
                <Input
                  aria-label="Topic"
                  placeholder="Topic (DSA, Go, DevOps…)"
                  value={siteTopic}
                  onChange={(e) => setSiteTopic(e.target.value)}
                />
                <div className="flex gap-2">
                  <Input
                    aria-label="Short note"
                    placeholder="Optional note"
                    value={siteNotes}
                    onChange={(e) => setSiteNotes(e.target.value)}
                    className="flex-1"
                  />
                  <Button
                    type="submit"
                    variant="primary"
                    size="small"
                    disabled={busy || !siteName.trim() || !siteUrl.trim()}
                  >
                    Save
                  </Button>
                </div>
              </form>

              {resources.length === 0 ? (
                <div className="flex flex-col gap-2.5 rounded-xl border border-border-button-default bg-background-primary-default p-4">
                  <p className="text-body-2-regular text-text-secondary">
                    Quick-add starter study sites or save your own above:
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {SUGGESTED_SITES.map((s) => (
                      <Button
                        key={s.url}
                        size="xs"
                        variant="secondary"
                        leadingIcon={RiAddLine}
                        disabled={busy}
                        onClick={() => quickAddSite(s)}
                      >
                        {s.name} ({s.topic})
                      </Button>
                    ))}
                  </div>
                </div>
              ) : (
                <ul className="flex flex-col gap-2">
                  {resources.map((res) => (
                    <li
                      key={res.id}
                      className="flex items-center justify-between gap-3 rounded-xl border border-border-button-default bg-background-primary-default px-3.5 py-2.5 shadow-2xs"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <a
                            href={res.url}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-0.5 text-body-2-medium text-text-primary hover:text-text-accent hover:underline"
                          >
                            {res.name}
                            <RiArrowRightUpLine className="size-3.5 text-foreground-icon-tertiary" aria-hidden />
                          </a>
                          {res.topic && (
                            <Chip variant="caption" color="soft">
                              {res.topic}
                            </Chip>
                          )}
                        </div>
                        <p className="truncate text-caption-1-regular text-text-tertiary">
                          {res.domain}
                          {res.notes ? ` · ${res.notes}` : ""}
                        </p>
                      </div>
                      <Button
                        variant="ghost"
                        size="xs"
                        iconOnly
                        leadingIcon={RiDeleteBinLine}
                        aria-label={`Remove ${res.name}`}
                        disabled={busy}
                        onClick={() => removeSite(res.id)}
                      />
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </TabPanel>

          {/* TAB 3: HISTORY DIGEST (PRE-SUMMARIZED + RAW VISITS COLLAPSED) */}
          <TabPanel id="history" className="flex flex-col gap-5">
            <section className="neu-tray flex flex-col gap-4 rounded-2xl border border-separator-border bg-background-secondary-default p-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-col gap-0.5">
                  <h2 className="text-title-3-semibold text-text-primary">Study recap</h2>
                  <p className="text-body-2-regular text-text-secondary">
                    {digest
                      ? `Summarized for ${digest.day} — ${digest.vaultPages.length} vault pages, ${digest.youtube.length} study videos`
                      : "Sync your local Chrome history to filter down to tech videos and Learning Vault visits."}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {chromeProfiles.length > 0 && (
                    <Select
                      aria-label="Chrome profile to sync"
                      className="w-[220px]"
                      value={
                        knownProfile
                          ? chromeProfiles.find((p) => p.historyPath.toLowerCase() === profilePath.toLowerCase())!
                              .historyPath
                          : profilePath
                      }
                      disabled={busy}
                      onChange={(e) => selectProfile(e.target.value)}
                    >
                      {chromeProfiles.map((p) => (
                        <option key={p.dir} value={p.historyPath}>
                          {p.label}
                        </option>
                      ))}
                      {!knownProfile && profilePath && <option value={profilePath}>Custom: {profilePath}</option>}
                    </Select>
                  )}
                  <SyncRangePicker
                    value={syncRange}
                    onChange={setSyncRange}
                    disabled={busy}
                    ariaLabel="Chrome learning sync range"
                  />
                  <ButtonLink href="/settings?section=github" variant="secondary" size="small">
                    Chrome path
                  </ButtonLink>
                  <Button variant="primary" size="small" onClick={syncNow} disabled={busy}>
                    {busy ? "Syncing…" : "Sync now"}
                  </Button>
                </div>
              </div>

              <div className="ai-gemini-border rounded-xl p-4">
                <p className="text-body-regular leading-relaxed text-text-primary">
                  {digest?.summary ??
                    "Almanac safely reads a temporary copy of your local Chrome History database, keeps only YouTube learning videos and visits to your Learning Vault domains, and drops entertainment noise."}
                </p>
                {digest && digest.studyHighlights.length > 0 && (
                  <ul className="mt-3 flex flex-col gap-1.5 border-t border-separator-border pt-3">
                    {digest.studyHighlights.slice(0, 5).map((item, idx) => (
                      <li key={idx} className="flex items-start gap-2 text-body-2-regular text-text-secondary">
                        <span aria-hidden className="mt-1.5 size-1.5 shrink-0 rounded-full bg-accent-600" />
                        <span>{item}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </section>

            {digest && (digest.vaultPages.length > 0 || digest.youtube.length > 0) && (
              <Accordion variant="separated" allowsMultipleExpanded>
                {digest.vaultPages.length > 0 && (
                  <AccordionItem
                    id="vault-visits"
                    icon={RiBookOpenLine}
                    title={`Vault pages read (${digest.vaultPages.length})`}
                    description="Collapsed by default — expand to reopen specific pages from your study sessions"
                  >
                    <ul className="flex flex-col gap-2 pt-1">
                      {digest.vaultPages.map((v, idx) => (
                        <li
                          key={idx}
                          className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-background-secondary-default px-3 py-2"
                        >
                          <a
                            href={v.url}
                            target="_blank"
                            rel="noreferrer"
                            className="text-body-2-medium text-text-primary hover:text-text-accent hover:underline"
                          >
                            {v.title}
                          </a>
                          <span className="text-caption-1-regular text-text-tertiary">
                            {v.topic ? `${v.topic} · ` : ""}
                            {v.domain}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </AccordionItem>
                )}

                {digest.youtube.length > 0 && (
                  <AccordionItem
                    id="study-videos"
                    icon={RiPlayCircleLine}
                    title={`Study videos watched (${digest.youtube.length})`}
                    description="Filtered tech/learning YouTube videos — expand to revisit any video"
                  >
                    <ul className="flex flex-col gap-2 pt-1">
                      {digest.youtube.map((v, idx) => (
                        <li key={idx} className="rounded-lg bg-background-secondary-default px-3 py-2">
                          <a
                            href={v.url}
                            target="_blank"
                            rel="noreferrer"
                            className="text-body-2-medium text-text-primary hover:text-text-accent hover:underline"
                          >
                            {v.title}
                          </a>
                        </li>
                      ))}
                    </ul>
                  </AccordionItem>
                )}
              </Accordion>
            )}
          </TabPanel>
        </Tabs>
      </div>
    </PageHeader>
  );
}
