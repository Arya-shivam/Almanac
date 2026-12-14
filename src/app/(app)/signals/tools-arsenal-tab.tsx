"use client";

import {
  RiArchiveLine,
  RiArrowRightUpLine,
  RiCheckLine,
  RiGitRepositoryLine,
  RiLightbulbLine,
  RiRefreshLine,
  RiSparkling2Line,
  RiStarFill,
  RiStarLine,
  RiToolsLine,
} from "@remixicon/react";
import { useRouter } from "next/navigation";
import { useMemo, useState, useTransition } from "react";

import { Chip, type ChipColor } from "@/components/base/badges/chip";
import { Button } from "@/components/base/buttons/button";
import { toastResult } from "@/components/toast";
import {
  starArsenalRepoAction,
  syncToolsArsenalAction,
  updateArsenalStatusAction,
} from "@/lib/automation/actions";
import type {
  ArsenalItem,
  ArsenalStackTag,
  WeekendPick,
} from "@/lib/automation/tools-arsenal";
import { cx } from "@/utils/cx";

const STACK_TAGS: Array<"All" | ArsenalStackTag> = [
  "All",
  "AI / Agents",
  "UI / Design",
  "DevOps / Infra",
  "Backend / Systems",
  "CLI / DevTools",
  "Web3 / Crypto",
  "Ideas",
];

const STACK_CHIP_COLOR: Record<ArsenalStackTag, ChipColor> = {
  "AI / Agents": "purple",
  "UI / Design": "blue",
  "DevOps / Infra": "cyan",
  "Backend / Systems": "soft",
  "CLI / DevTools": "orange",
  "Web3 / Crypto": "yellow",
  Ideas: "lime",
};

const SOURCE_LABEL: Record<ArsenalItem["source"], string> = {
  bookmark: "X Bookmark",
  "github-star": "GitHub Star",
  "chrome-tab": "Chrome Tab",
};

function formatStars(n: number | null): string | null {
  if (n === null) return null;
  if (n >= 1000) return `${(n / 1000).toFixed(1)}k`;
  return String(n);
}

/**
 * Tools & Repos Arsenal tab inside Signals (/signals):
 * Unifies X Bookmark tools/repos/ideas, GitHub Starred repos, and Chrome GitHub tabs
 * with GitHub metadata enrichment, 1-click Star on GitHub, and commit-matched weekend picks.
 */
export function ToolsArsenalTab({
  items,
  weekendPicks,
  uncategorizedCount,
}: {
  items: ArsenalItem[];
  weekendPicks: WeekendPick[];
  uncategorizedCount: number;
}) {
  const router = useRouter();
  const [busy, startBusy] = useTransition();
  const [selectedStack, setSelectedStack] = useState<"All" | ArsenalStackTag>("All");
  const [showTried, setShowTried] = useState(false);

  const visibleItems = useMemo(() => {
    return items.filter((item) => {
      if (item.status === "archived") return false;
      if (!showTried && item.status === "tried") return false;
      if (selectedStack !== "All" && item.stackTag !== selectedStack) return false;
      return true;
    });
  }, [items, selectedStack, showTried]);

  const savedCount = items.filter((i) => i.status === "saved").length;
  const triedCount = items.filter((i) => i.status === "tried").length;

  const syncNow = () =>
    startBusy(async () => {
      if (toastResult(await syncToolsArsenalAction({})).ok) router.refresh();
    });

  const setStatus = (id: string, status: "saved" | "tried" | "archived") =>
    startBusy(async () => {
      if (toastResult(await updateArsenalStatusAction({ id, status })).ok) router.refresh();
    });

  const starOnGitHub = (id: string) =>
    startBusy(async () => {
      if (toastResult(await starArsenalRepoAction({ id })).ok) router.refresh();
    });

  return (
    <div className="flex flex-col gap-5">
      {/* Commit-matched Weekend Picks */}
      {weekendPicks.length > 0 && (
        <section className="neu-tray flex flex-col gap-3 rounded-2xl border border-separator-border bg-background-secondary-default p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <RiSparkling2Line className="size-4 text-text-accent" aria-hidden />
              <h2 className="text-title-3-semibold text-text-primary">
                Try this weekend — matched to your recent commits
              </h2>
            </div>
            <Chip variant="caption" color="purple">
              Commit-matched
            </Chip>
          </div>
          <div className="grid gap-3 md:grid-cols-3">
            {weekendPicks.map(({ item, reason }) => (
              <div
                key={item.id}
                className="flex flex-col justify-between gap-3 rounded-xl border border-border-button-default bg-background-primary-default p-4"
              >
                <div className="flex flex-col gap-1.5">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Chip variant="caption" color={STACK_CHIP_COLOR[item.stackTag]}>
                      {item.stackTag}
                    </Chip>
                    {formatStars(item.stars) && (
                      <span className="inline-flex items-center gap-0.5 text-caption-1-medium text-text-secondary">
                        <RiStarFill className="size-3 text-amber-500" aria-hidden />
                        {formatStars(item.stars)}
                      </span>
                    )}
                  </div>
                  <a
                    href={item.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="line-clamp-2 text-body-semibold text-text-primary hover:underline"
                  >
                    {item.title}
                  </a>
                  <p className="line-clamp-2 text-caption-1-regular text-text-secondary">
                    {reason}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-1.5 pt-1">
                  <a
                    href={item.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 rounded-lg border border-border-button-default px-2.5 py-1 text-caption-1-medium text-text-primary hover:bg-background-primary-hover"
                  >
                    Open
                    <RiArrowRightUpLine className="size-3.5" aria-hidden />
                  </a>
                  <Button
                    type="button"
                    size="small"
                    variant="secondary"
                    leadingIcon={RiCheckLine}
                    disabled={busy}
                    onClick={() => setStatus(item.id, "tried")}
                  >
                    Tried
                  </Button>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Main Searchable & Filterable Arsenal */}
      <section className="neu-tray flex flex-col gap-4 rounded-2xl border border-separator-border bg-background-secondary-default p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-col gap-0.5">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-title-3-semibold text-text-primary">
                Tools &amp; Repos Arsenal
              </h2>
              <Chip variant="caption" color="soft">
                {savedCount} saved · {triedCount} tried
              </Chip>
              {uncategorizedCount > 0 && (
                <Chip variant="caption" color="yellow">
                  {uncategorizedCount} older bookmarks classifying in background
                </Chip>
              )}
            </div>
            <p className="text-body-2-regular text-text-secondary">
              Auto-collected from X Bookmarks, GitHub Stars, and open Chrome repo tabs — enriched with stars, stack tags, and 1-click GitHub starring.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {triedCount > 0 && (
              <Button
                type="button"
                size="small"
                variant="ghost"
                onClick={() => setShowTried((v) => !v)}
              >
                {showTried ? "Hide tried" : `Show tried (${triedCount})`}
              </Button>
            )}
            <Button
              type="button"
              size="small"
              variant="secondary"
              leadingIcon={RiRefreshLine}
              disabled={busy}
              onClick={syncNow}
            >
              Sync Arsenal &amp; Backfill
            </Button>
          </div>
        </div>

        {/* Stack Filter Pills */}
        <div className="flex flex-wrap items-center gap-1.5">
          {STACK_TAGS.map((tag) => {
            const count =
              tag === "All"
                ? items.filter((i) => i.status !== "archived" && (showTried || i.status !== "tried")).length
                : items.filter(
                    (i) =>
                      i.stackTag === tag &&
                      i.status !== "archived" &&
                      (showTried || i.status !== "tried"),
                  ).length;
            const active = selectedStack === tag;
            return (
              <button
                key={tag}
                type="button"
                onClick={() => setSelectedStack(tag)}
                className={cx(
                  "rounded-full border px-3 py-1 text-caption-1-medium transition-colors",
                  active
                    ? "border-border-button-hover bg-background-primary-default text-text-primary shadow-xs"
                    : "border-transparent bg-transparent text-text-secondary hover:bg-background-primary-hover hover:text-text-primary",
                )}
              >
                {tag} ({count})
              </button>
            );
          })}
        </div>

        {visibleItems.length === 0 ? (
          <div className="rounded-xl border border-border-button-default bg-background-primary-default px-4 py-6 text-body-regular text-text-secondary">
            No items in this stack filter yet. Click <strong>Sync Arsenal &amp; Backfill</strong> to pull GitHub Stars and classify saved X bookmarks.
          </div>
        ) : (
          <ul className="grid gap-3 md:grid-cols-2">
            {visibleItems.slice(0, 60).map((item) => {
              const stars = formatStars(item.stars);
              const KindIcon =
                item.kind === "repo"
                  ? RiGitRepositoryLine
                  : item.kind === "idea"
                    ? RiLightbulbLine
                    : RiToolsLine;
              return (
                <li
                  key={item.id}
                  className="flex flex-col justify-between gap-3 rounded-xl border border-border-button-default bg-background-primary-default p-4"
                >
                  <div className="flex flex-col gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <KindIcon className="size-3.5 text-text-tertiary" aria-hidden />
                      <Chip variant="caption" color={STACK_CHIP_COLOR[item.stackTag]}>
                        {item.stackTag}
                      </Chip>
                      <Chip variant="caption" color="soft">
                        {SOURCE_LABEL[item.source]}
                      </Chip>
                      {item.language && (
                        <Chip variant="caption" color="soft">
                          {item.language}
                        </Chip>
                      )}
                      {stars && (
                        <span className="inline-flex items-center gap-0.5 text-caption-1-medium text-text-secondary">
                          <RiStarFill className="size-3 text-amber-500" aria-hidden />
                          {stars}
                        </span>
                      )}
                      {item.status === "tried" && (
                        <Chip variant="caption" color="lime">
                          Tried
                        </Chip>
                      )}
                    </div>

                    <a
                      href={item.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="line-clamp-1 text-body-semibold text-text-primary hover:underline"
                    >
                      {item.title}
                    </a>

                    <p className="line-clamp-2 text-body-2-regular text-text-secondary">
                      {item.description}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    <span className="truncate text-caption-1-regular text-text-tertiary">
                      {item.authorHandle || item.repoFullName || ""}
                    </span>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <a
                        href={item.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 rounded-lg border border-border-button-default px-2.5 py-1 text-caption-1-medium text-text-primary hover:bg-background-primary-hover"
                      >
                        Open
                        <RiArrowRightUpLine className="size-3.5" aria-hidden />
                      </a>
                      {item.repoFullName && !item.starredOnGitHub && (
                        <Button
                          type="button"
                          size="small"
                          variant="secondary"
                          leadingIcon={RiStarLine}
                          disabled={busy}
                          onClick={() => starOnGitHub(item.id)}
                        >
                          Star
                        </Button>
                      )}
                      {item.status !== "tried" && (
                        <Button
                          type="button"
                          size="small"
                          variant="secondary"
                          leadingIcon={RiCheckLine}
                          disabled={busy}
                          onClick={() => setStatus(item.id, "tried")}
                        >
                          Tried
                        </Button>
                      )}
                      <Button
                        type="button"
                        size="small"
                        variant="ghost"
                        aria-label="Archive item"
                        leadingIcon={RiArchiveLine}
                        disabled={busy}
                        onClick={() => setStatus(item.id, "archived")}
                      />
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
