"use client";

import {
  RiAddLine,
  RiArrowRightUpLine,
  RiBriefcase4Line,
  RiCheckLine,
  RiCloseLine,
  RiGlobalLine,
  RiMailSendLine,
  RiMapPinLine,
  RiSearchLine,
  RiSparkling2Line,
  RiTimeLine,
} from "@remixicon/react";
import Link from "next/link";
import { useEffect, useMemo, useState, useTransition, type FormEvent } from "react";

import { Chip, type ChipColor } from "@/components/base/badges/chip";
import { Button, ButtonLink } from "@/components/base/buttons/button";
import { PAGE_CONTAINER_CLASS, PageHeader } from "@/components/page-header";
import { toastResult } from "@/components/toast";
import { Input } from "@/components/ui/input";
import type { WatchlistCompany } from "@/lib/job-search/ats-directory";
import type {
  ResolvedExperienceLevel,
  WideExperienceLevel,
  WideJobChannelId,
  WideJobResult,
  WideJobSearchResponse,
  WideTimeframe,
} from "@/lib/job-search/wide-search";
import { cx } from "@/utils/cx";

import {
  addWatchlistCompanyAction,
  dismissWideJobAction,
  listWatchlistAction,
  removeWatchlistCompanyAction,
  runWideJobSearchAction,
  saveWideJobToPipelineAction,
} from "./wide-actions";

const TIMEFRAME_OPTIONS: ReadonlyArray<{ value: WideTimeframe; label: string }> = [
  { value: "24h", label: "Past 24 hours" },
  { value: "3d", label: "Past 3 days" },
  { value: "7d", label: "Past 7 days" },
  { value: "30d", label: "Past 30 days" },
  { value: "any", label: "Any time" },
];

const EXPERIENCE_OPTIONS: ReadonlyArray<{ value: WideExperienceLevel; label: string }> = [
  { value: "auto", label: "Auto (from profile)" },
  { value: "entry", label: "Intern / Entry (0–2 yrs)" },
  { value: "mid", label: "Mid-level (2–4 yrs)" },
  { value: "senior", label: "Senior+ (5+ yrs)" },
  { value: "any", label: "Any level" },
];

const LEVEL_BADGE_LABEL: Record<ResolvedExperienceLevel, string> = {
  entry: "Entry / 0–2 yrs",
  mid: "Mid / 2–4 yrs",
  senior: "Senior / 5+ yrs",
  any: "Any level",
};

const QUICK_ROLES = [
  "Software Engineer",
  "Backend Engineer",
  "Full Stack Engineer",
  "AI Engineer",
  "Frontend Engineer",
  "DevOps Engineer",
];

const CHANNEL_COLOR: Record<WideJobChannelId, ChipColor> = {
  yc: "orange",
  greenhouse: "lime",
  ashby: "purple",
  lever: "cyan",
  smartrecruiters: "blue",
  workable: "purple",
  watchlist: "lime",
  remotive: "blue",
  himalayas: "blue",
  remoteok: "orange",
  jobicy: "soft",
  arbeitnow: "soft",
  wwr: "cyan",
  hn: "yellow",
  x_bookmarks: "orange",
};

function formatAge(iso: string | null): string {
  if (!iso) return "Active";
  const ms = Date.now() - Date.parse(iso);
  if (!Number.isFinite(ms) || ms < 0) return "New";
  const hours = Math.floor(ms / 3_600_000);
  if (hours < 1) return "Just now";
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days === 1) return "1d ago";
  if (days < 30) return `${days}d ago`;
  return `${Math.floor(days / 30)}mo ago`;
}

function externalBoardLinks(query: string, location: string, timeframe: WideTimeframe) {
  const q = encodeURIComponent(query.trim() || "Software Engineer");
  const loc = encodeURIComponent(location.trim() || "India");
  const tpr =
    timeframe === "24h"
      ? "r86400"
      : timeframe === "3d"
        ? "r259200"
        : timeframe === "7d"
          ? "r604800"
          : "r2592000";
  return [
    {
      label: "LinkedIn Jobs",
      href: `https://www.linkedin.com/jobs/search/?keywords=${q}&location=${loc}&f_TPR=${tpr}&sortBy=DD`,
    },
    {
      label: "Wellfound",
      href: `https://wellfound.com/jobs?query=${q}`,
    },
    {
      label: "Naukri",
      href: `https://www.naukri.com/${encodeURIComponent((query.trim() || "software-engineer").toLowerCase().replace(/\s+/g, "-"))}-jobs`,
    },
    {
      label: "YC Jobs",
      href: `https://www.workatastartup.com/jobs?query=${q}`,
    },
    {
      label: "X Live Hiring",
      href: `https://x.com/search?q=(%22hiring%22%20OR%20%22looking%20for%22)%20(${q})%20(%22email%22%20OR%20%22DM%22)&f=live`,
    },
    {
      label: "LinkedIn Hiring Posts",
      href: `https://www.linkedin.com/search/results/content/?keywords=${q}%20hiring%20email&datePosted=%22past-week%22&sortBy=%22date_posted%22`,
    },
  ];
}

/**
 * Wide Job Search (/jobs):
 * Zero-key, zero-error, relevance-ranked live search across 11 official public ATS & job board APIs
 * (Greenhouse, Ashby, Lever, Remotive, Himalayas, RemoteOK, Jobicy, Arbeitnow, WWR, HN Hiring, X Bookmarks)
 * plus 1-click Chrome deep links for logged-in LinkedIn / Wellfound / Naukri browsing.
 */
export function WideJobsScreen({
  defaultQuery,
  defaultLocation,
  hasMonidOption,
  hasClassicOption,
}: {
  defaultQuery: string;
  defaultLocation: string;
  hasMonidOption: boolean;
  hasClassicOption: boolean;
}) {
  const [query, setQuery] = useState(defaultQuery || "Software Engineer");
  const [location, setLocation] = useState(defaultLocation || "Bengaluru");
  const [timeframe, setTimeframe] = useState<WideTimeframe>("7d");
  const [experienceLevel, setExperienceLevel] = useState<WideExperienceLevel>("auto");
  const [remoteFriendly, setRemoteFriendly] = useState(true);
  const [selectedChannel, setSelectedChannel] = useState<WideJobChannelId | "all">("all");
  const [data, setData] = useState<WideJobSearchResponse | null>(null);
  const [savedMap, setSavedMap] = useState<Record<string, string>>({});
  const [dismissedIds, setDismissedIds] = useState<Record<string, boolean>>({});
  const [searching, startSearching] = useTransition();
  const [savingId, setSavingId] = useState<string | null>(null);
  const [watchlistOpen, setWatchlistOpen] = useState(false);
  const [watchlist, setWatchlist] = useState<WatchlistCompany[]>([]);
  const [watchlistUrl, setWatchlistUrl] = useState("");
  const [watchlistCompany, setWatchlistCompany] = useState("");
  const [watchlistBusy, setWatchlistBusy] = useState(false);

  const loadWatchlistItems = async () => {
    const res = await listWatchlistAction({});
    if (res.ok) setWatchlist(res.data.items);
  };

  useEffect(() => {
    void loadWatchlistItems();
  }, []);

  const handleAddWatchlist = async (e: FormEvent) => {
    e.preventDefault();
    if (!watchlistUrl.trim() || watchlistBusy) return;
    setWatchlistBusy(true);
    try {
      const res = toastResult(
        await addWatchlistCompanyAction({
          url: watchlistUrl.trim(),
          company: watchlistCompany.trim() || undefined,
        }),
      );
      if (res.ok) {
        setWatchlist(res.data.items);
        setWatchlistUrl("");
        setWatchlistCompany("");
      }
    } finally {
      setWatchlistBusy(false);
    }
  };

  const handleRemoveWatchlist = async (id: string) => {
    setWatchlistBusy(true);
    try {
      const res = toastResult(await removeWatchlistCompanyAction({ id }));
      if (res.ok) setWatchlist(res.data.items);
    } finally {
      setWatchlistBusy(false);
    }
  };

  const runSearch = (overrides?: {
    query?: string;
    location?: string;
    timeframe?: WideTimeframe;
    experienceLevel?: WideExperienceLevel;
    remoteFriendly?: boolean;
  }) => {
    const q = (overrides?.query ?? query).trim() || "Software Engineer";
    const loc = (overrides?.location ?? location).trim();
    const tf = overrides?.timeframe ?? timeframe;
    const exp = overrides?.experienceLevel ?? experienceLevel;
    const rf = overrides?.remoteFriendly ?? remoteFriendly;
    startSearching(async () => {
      const res = toastResult(
        await runWideJobSearchAction({
          query: q,
          location: loc,
          timeframe: tf,
          experienceLevel: exp,
          remoteFriendly: rf,
          limit: 80,
        }),
      );
      if (res.ok) {
        setData(res.data);
        setSelectedChannel("all");
      }
    });
  };

  // Auto-run once on initial open so the user immediately sees relevant live jobs
  useEffect(() => {
    runSearch();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    runSearch();
  };

  const saveToPipeline = async (job: WideJobResult) => {
    setSavingId(job.id);
    try {
      const res = toastResult(
        await saveWideJobToPipelineAction({
          id: job.id,
          title: job.title,
          company: job.company,
          location: job.location,
          url: job.url,
          description: job.description,
          channelLabel: job.channelLabel,
        }),
      );
      if (res.ok) {
        setSavedMap((prev) => ({ ...prev, [job.id]: res.data.applicationId }));
      }
    } finally {
      setSavingId(null);
    }
  };

  const dismissJob = async (job: WideJobResult) => {
    setDismissedIds((prev) => ({ ...prev, [job.id]: true }));
    toastResult(await dismissWideJobAction({ url: job.url }));
  };

  const visibleResults = useMemo(() => {
    if (!data) return [];
    const active = data.results.filter((r) => !dismissedIds[r.id]);
    if (selectedChannel === "all") return active;
    return active.filter((r) => r.channel === selectedChannel);
  }, [data, selectedChannel, dismissedIds]);

  const activeChannels = useMemo(
    () => (data?.channelStats ?? []).filter((c) => c.count > 0),
    [data],
  );

  const boardLinks = useMemo(
    () => externalBoardLinks(query, location, timeframe),
    [query, location, timeframe],
  );

  return (
    <PageHeader
      title="Find jobs"
      description="Wide zero-key search across YC startups, 140+ direct company ATS boards (Greenhouse, Ashby, Lever, SmartRecruiters, Workable), your Watchlist, remote boards, HN Hiring, and X bookmarks — ranked by fit to your profile."
      actions={
        <div className="flex flex-wrap items-center gap-2">
          {hasMonidOption && (
            <ButtonLink href="/jobs?mode=monid" variant="secondary" size="small">
              Monid search
            </ButtonLink>
          )}
          {hasClassicOption && (
            <ButtonLink href="/jobs?mode=classic" variant="ghost" size="small">
              Classic source
            </ButtonLink>
          )}
        </div>
      }
    >
      <div className={cx(PAGE_CONTAINER_CLASS, "flex flex-col gap-5 pb-16")}>
        {/* Search Controls Tray */}
        <form
          onSubmit={handleSubmit}
          className="neu-tray flex flex-col gap-4 rounded-2xl border border-separator-border bg-background-secondary-default p-5"
        >
          <div className="grid gap-3 md:grid-cols-[minmax(0,1.3fr)_minmax(0,0.9fr)_175px_150px_auto]">
            <label className="flex flex-col gap-1">
              <span className="text-caption-1-semibold text-text-secondary">Role or stack</span>
              <Input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="e.g. Software Engineer, Backend, Full Stack, AI Engineer"
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-caption-1-semibold text-text-secondary">
                Location (blank = worldwide)
              </span>
              <Input
                value={location}
                onChange={(e) => setLocation(e.target.value)}
                placeholder="e.g. Bengaluru, India, Remote"
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-caption-1-semibold text-text-secondary">Experience level</span>
              <select
                value={experienceLevel}
                onChange={(e) => {
                  const next = e.target.value as WideExperienceLevel;
                  setExperienceLevel(next);
                  runSearch({ experienceLevel: next });
                }}
                className="h-9 rounded-lg border border-border-button-default bg-background-primary-default px-3 text-body-2-regular text-text-primary focus:outline-none"
              >
                {EXPERIENCE_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-caption-1-semibold text-text-secondary">Posted within</span>
              <select
                value={timeframe}
                onChange={(e) => {
                  const next = e.target.value as WideTimeframe;
                  setTimeframe(next);
                  runSearch({ timeframe: next });
                }}
                className="h-9 rounded-lg border border-border-button-default bg-background-primary-default px-3 text-body-2-regular text-text-primary focus:outline-none"
              >
                {TIMEFRAME_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </label>
            <div className="flex items-end">
              <Button
                type="submit"
                variant="primary"
                size="medium"
                leadingIcon={RiSearchLine}
                disabled={searching}
                className="w-full md:w-auto"
              >
                {searching ? "Searching…" : "Search wide"}
              </Button>
            </div>
          </div>

          {/* Quick Role Chips + Remote Toggle + Direct External Board Deep Links */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-separator-border/70 pt-3">
            <div className="flex flex-wrap items-center gap-1.5">
              {QUICK_ROLES.map((role) => (
                <button
                  key={role}
                  type="button"
                  onClick={() => {
                    setQuery(role);
                    runSearch({ query: role });
                  }}
                  className={cx(
                    "rounded-full border px-2.5 py-0.5 text-caption-1-medium transition-colors",
                    query.toLowerCase() === role.toLowerCase()
                      ? "border-border-button-hover bg-background-primary-default text-text-primary"
                      : "border-transparent text-text-secondary hover:bg-background-primary-hover hover:text-text-primary",
                  )}
                >
                  {role}
                </button>
              ))}
              <label className="ml-2 inline-flex cursor-pointer items-center gap-1.5 text-caption-1-medium text-text-secondary">
                <input
                  type="checkbox"
                  checked={remoteFriendly}
                  onChange={(e) => {
                    const checked = e.target.checked;
                    setRemoteFriendly(checked);
                    runSearch({ remoteFriendly: checked });
                  }}
                  className="rounded border-border-button-default"
                />
                Include worldwide remote
              </label>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-caption-1-regular text-text-tertiary">Open in browser:</span>
              {boardLinks.map((b) => (
                <a
                  key={b.label}
                  href={b.href}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 rounded-lg border border-border-button-default bg-background-primary-default px-2.5 py-1 text-caption-1-medium text-text-primary hover:border-border-button-hover hover:text-text-accent"
                >
                  {b.label}
                  <RiArrowRightUpLine className="size-3" aria-hidden />
                </a>
              ))}
            </div>
          </div>
        </form>

        {/* Live Channel Filter Strip */}
        <section className="neu-tray flex flex-col gap-3 rounded-2xl border border-separator-border bg-background-secondary-default px-4 py-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setWatchlistOpen((v) => !v)}
              className="inline-flex items-center gap-2 text-body-2-semibold text-text-primary hover:text-text-accent"
            >
              <span>Company Watchlist (Careers &amp; ATS)</span>
              <Chip variant="caption" color="soft">
                {watchlist.length}
              </Chip>
              <span className="text-caption-1-regular text-text-tertiary">
                {watchlistOpen ? "Hide" : "Manage"}
              </span>
            </button>
            {watchlist.length > 0 && !watchlistOpen && (
              <div className="flex flex-wrap items-center gap-1.5">
                {watchlist.slice(0, 5).map((item) => (
                  <Chip key={item.id} variant="caption" color="lime">
                    {item.company} · {item.ats}
                  </Chip>
                ))}
                {watchlist.length > 5 && (
                  <span className="text-caption-1-regular text-text-tertiary">
                    +{watchlist.length - 5} more
                  </span>
                )}
              </div>
            )}
          </div>
          {watchlistOpen && (
            <div className="flex flex-col gap-3 border-t border-separator-border/70 pt-3">
              <form
                onSubmit={(e) => void handleAddWatchlist(e)}
                className="grid gap-2 sm:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)_auto]"
              >
                <Input
                  value={watchlistUrl}
                  onChange={(e) => setWatchlistUrl(e.target.value)}
                  placeholder="Paste Greenhouse, Ashby, Lever, SmartRecruiters, Workable, or careers URL"
                />
                <Input
                  value={watchlistCompany}
                  onChange={(e) => setWatchlistCompany(e.target.value)}
                  placeholder="Company name (optional)"
                />
                <Button
                  type="submit"
                  variant="secondary"
                  size="small"
                  leadingIcon={RiAddLine}
                  disabled={watchlistBusy || !watchlistUrl.trim()}
                >
                  Add company
                </Button>
              </form>
              {watchlist.length === 0 ? (
                <p className="text-caption-1-regular text-text-secondary">
                  Paste any company careers or ATS board URL above. Almanac auto-detects the ATS and checks it on every search.
                </p>
              ) : (
                <ul className="flex flex-wrap gap-2">
                  {watchlist.map((item) => (
                    <li
                      key={item.id}
                      className="inline-flex items-center gap-1.5 rounded-full border border-border-button-default bg-background-primary-default px-3 py-1 text-caption-1-medium text-text-primary"
                    >
                      <a
                        href={item.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="hover:text-text-accent hover:underline"
                      >
                        {item.company}
                      </a>
                      <span className="text-text-tertiary">· {item.ats}</span>
                      <button
                        type="button"
                        disabled={watchlistBusy}
                        onClick={() => void handleRemoveWatchlist(item.id)}
                        aria-label={`Remove ${item.company} from watchlist`}
                        className="grid size-4 place-items-center rounded-full text-text-tertiary hover:bg-background-secondary-default hover:text-text-primary"
                      >
                        <RiCloseLine className="size-3.5" aria-hidden />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </section>

        {data && (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setSelectedChannel("all")}
                className={cx(
                  "rounded-full border px-3 py-1 text-caption-1-semibold transition-colors",
                  selectedChannel === "all"
                    ? "border-border-button-hover bg-background-primary-default text-text-primary shadow-xs"
                    : "border-transparent text-text-secondary hover:bg-background-primary-hover",
                )}
              >
                All matches ({data.results.length}
                {data.totalFound > data.results.length ? ` of ${data.totalFound}` : ""})
              </button>
              {activeChannels.map((c) => (
                <button
                  key={c.channel}
                  type="button"
                  onClick={() => setSelectedChannel(c.channel)}
                  className={cx(
                    "rounded-full border px-3 py-1 text-caption-1-medium transition-colors",
                    selectedChannel === c.channel
                      ? "border-border-button-hover bg-background-primary-default text-text-primary shadow-xs"
                      : "border-transparent text-text-secondary hover:bg-background-primary-hover",
                  )}
                >
                  {c.label} ({c.count})
                </button>
              ))}
            </div>
            <span className="inline-flex flex-wrap items-center gap-1.5 text-caption-1-regular text-text-tertiary">
              <RiSparkling2Line className="size-3.5 text-text-accent" aria-hidden />
              <span>
                Ranked for your profile ·{" "}
                <strong className="font-medium text-text-secondary">
                  {LEVEL_BADGE_LABEL[data.profileCalibration.appliedLevel]}
                </strong>
                {data.location ? ` · ${data.location}` : ""}
              </span>
              {(data.profileCalibration.filteredOutSenior > 0 ||
                data.profileCalibration.filteredOutLocation > 0) && (
                <span>
                  (hid{" "}
                  {[
                    data.profileCalibration.filteredOutSenior > 0
                      ? `${data.profileCalibration.filteredOutSenior} senior`
                      : "",
                    data.profileCalibration.filteredOutLocation > 0
                      ? `${data.profileCalibration.filteredOutLocation} other-country`
                      : "",
                  ]
                    .filter(Boolean)
                    .join(" & ")}
                  )
                </span>
              )}
            </span>
          </div>
        )}

        {/* Results Feed */}
        {searching && !data ? (
          <div className="neu-tray flex flex-col items-center justify-center gap-2 rounded-2xl border border-separator-border bg-background-secondary-default px-6 py-14 text-center">
            <RiGlobalLine className="size-6 animate-pulse text-text-accent" aria-hidden />
            <p className="text-body-semibold text-text-primary">
              Scanning 140+ live company ATS boards, Watchlist &amp; remote feeds…
            </p>
            <p className="text-body-2-regular text-text-secondary">
              Pulling YC, Greenhouse, Ashby, Lever, SmartRecruiters, Workable, Watchlist, Remotive, Himalayas, RemoteOK, Jobicy, Arbeitnow, WWR, HN &amp; X Bookmarks.
            </p>
          </div>
        ) : visibleResults.length === 0 ? (
          <div className="neu-tray flex flex-col items-start gap-3 rounded-2xl border border-separator-border bg-background-secondary-default p-6">
            <h2 className="text-body-semibold text-text-primary">No exact matches for that narrow filter</h2>
            <p className="text-body-2-regular text-text-secondary">
              Try clearing the city box, widening the timeframe to <strong>Past 30 days</strong>, or clicking a broader role chip like <strong>Software Engineer</strong>.
            </p>
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                variant="secondary"
                size="small"
                onClick={() => {
                  setTimeframe("30d");
                  runSearch({ timeframe: "30d" });
                }}
              >
                Widen to 30 days
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="small"
                onClick={() => {
                  setExperienceLevel("any");
                  setTimeframe("30d");
                  runSearch({ experienceLevel: "any", timeframe: "30d" });
                }}
              >
                Include all experience levels
              </Button>
            </div>
          </div>
        ) : (
          <ul className="grid gap-3 md:grid-cols-2">
            {visibleResults.map((job) => {
              const savedAppId = savedMap[job.id];
              const inPipeline = job.alreadyInPipeline || Boolean(savedAppId);
              const scoreColor: ChipColor =
                job.matchScore >= 80 ? "lime" : job.matchScore >= 65 ? "blue" : "soft";
              return (
                <li
                  key={job.id}
                  className="neu-card flex flex-col justify-between gap-3 rounded-2xl border border-border-button-default bg-background-primary-default p-4 transition-colors hover:border-border-button-hover"
                >
                  <div className="flex flex-col gap-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Chip variant="caption" color={scoreColor}>
                          {job.matchScore}% match
                        </Chip>
                        {job.isNew && (
                          <Chip variant="caption" color="lime">
                            New
                          </Chip>
                        )}
                        <Chip variant="caption" color={CHANNEL_COLOR[job.channel]}>
                          {job.channelLabel}
                        </Chip>
                        {job.experienceTag && (
                          <Chip variant="caption" color="soft">
                            {job.experienceTag}
                          </Chip>
                        )}
                        {job.remote && (
                          <Chip variant="caption" color="cyan">
                            Remote
                          </Chip>
                        )}
                      </div>
                      <div className="flex items-center gap-1.5">
                        <span className="inline-flex items-center gap-1 text-caption-1-regular text-text-tertiary">
                          <RiTimeLine className="size-3" aria-hidden />
                          {formatAge(job.postedAt)}
                        </span>
                        <button
                          type="button"
                          onClick={() => void dismissJob(job)}
                          aria-label={`Dismiss ${job.title} at ${job.company}`}
                          title="Dismiss job"
                          className="grid size-6 place-items-center rounded-md text-text-tertiary transition-colors hover:bg-background-secondary-default hover:text-text-primary"
                        >
                          <RiCloseLine className="size-4" aria-hidden />
                        </button>
                      </div>
                    </div>

                    <div>
                      <a
                        href={job.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="line-clamp-1 text-body-semibold text-text-primary hover:text-text-accent hover:underline"
                      >
                        {job.title}
                      </a>
                      <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-body-2-regular text-text-secondary">
                        <span className="inline-flex items-center gap-1 font-medium text-text-primary">
                          <RiBriefcase4Line className="size-3.5 text-text-tertiary" aria-hidden />
                          {job.company}
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <RiMapPinLine className="size-3.5 text-text-tertiary" aria-hidden />
                          {job.location}
                        </span>
                        {job.salary && (
                          <span className="font-medium text-text-accent">{job.salary}</span>
                        )}
                      </div>
                    </div>

                    {job.description && (
                      <p className="line-clamp-2 text-caption-1-regular text-text-secondary">
                        {job.description}
                      </p>
                    )}

                    {job.matchedTerms.length > 0 && (
                      <div className="flex flex-wrap items-center gap-1">
                        {job.matchedTerms.map((term) => (
                          <span
                            key={term}
                            className="rounded-md bg-background-secondary-default px-2 py-0.5 text-[11px] font-medium text-text-secondary"
                          >
                            {term}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-separator-border/60 pt-2.5">
                    <div className="flex flex-wrap items-center gap-3">
                      <a
                        href={job.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-caption-1-semibold text-text-accent hover:underline"
                      >
                        Open &amp; apply
                        <RiArrowRightUpLine className="size-3.5" aria-hidden />
                      </a>
                      <Link
                        href={(() => {
                          const emailMatch = job.description.match(/\b[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}\b/);
                          const params = new URLSearchParams();
                          if (emailMatch?.[0]) params.set("to", emailMatch[0]);
                          if (job.company) params.set("company", job.company);
                          if (job.title) params.set("role", job.title);
                          params.set(
                            "context",
                            [job.description.slice(0, 800), `Source (${job.channelLabel}): ${job.url}`].filter(Boolean).join("\n\n"),
                          );
                          return `/outreach?${params.toString()}`;
                        })()}
                        className="inline-flex items-center gap-1 text-caption-1-semibold text-text-secondary hover:text-text-primary hover:underline"
                        title="Draft cold email in Outreach"
                      >
                        <RiMailSendLine className="size-3.5" aria-hidden />
                        Email
                      </Link>
                    </div>
                    {inPipeline ? (
                      <Link
                        href={savedAppId ? `/applications/${savedAppId}` : "/applications"}
                        className="inline-flex items-center gap-1 rounded-lg border border-border-button-default bg-background-secondary-default px-2.5 py-1 text-caption-1-semibold text-text-primary hover:border-border-button-hover"
                      >
                        <RiCheckLine className="size-3.5 text-emerald-500" aria-hidden />
                        In Pipeline →
                      </Link>
                    ) : (
                      <Button
                        type="button"
                        size="small"
                        variant="secondary"
                        leadingIcon={RiAddLine}
                        disabled={savingId === job.id}
                        onClick={() => void saveToPipeline(job)}
                      >
                        {savingId === job.id ? "Adding…" : "Add to Pipeline"}
                      </Button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </PageHeader>
  );
}
