import { MessageSquareText, Sparkles } from "lucide-react";

import type { XDrafterTodayStats } from "@/lib/x-drafter-stats";
import { cx } from "@/utils/cx";

function formatUpdatedAgo(iso: string | null): string {
  if (!iso) return "Syncs automatically from the Almanac Chrome extension";
  const diffMin = Math.max(0, Math.floor((Date.now() - Date.parse(iso)) / 60_000));
  if (Number.isNaN(diffMin)) return "Synced from extension";
  if (diffMin < 1) return "Synced just now";
  if (diffMin < 60) return `Synced ${diffMin}m ago`;
  const diffHrs = Math.floor(diffMin / 60);
  if (diffHrs < 24) return `Synced ${diffHrs}h ago`;
  return `Synced ${Math.floor(diffHrs / 24)}d ago`;
}

/**
 * Compact at-a-glance activity bar for the Chrome Extension X Post Drafter.
 * Shows how many posts were collected, drafted, and replied to (copied) today.
 */
export function XDrafterStrip({
  stats,
  className,
}: {
  stats: XDrafterTodayStats;
  className?: string;
}) {
  const capPct = Math.min(100, Math.round((stats.capturedToday / Math.max(1, stats.dailyCap)) * 100));
  const hasActivity =
    stats.capturedToday > 0 || stats.copiedToday > 0 || stats.readyCount > 0 || stats.queuedCount > 0;

  return (
    <div
      className={cx(
        "flex flex-wrap items-center justify-between gap-3 rounded-[14px] border border-border-default bg-bg-surface px-4 py-2.5 shadow-[var(--shadow-neu-card)]",
        className,
      )}
    >
      <div className="flex min-w-0 items-center gap-2.5">
        <span className="flex size-7 shrink-0 items-center justify-center rounded-lg border border-blue-500/25 bg-blue-500/12 text-blue-600 dark:text-blue-300">
          <MessageSquareText size={14} aria-hidden="true" />
        </span>
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-caption-1-semibold text-text-primary">X Replies Today</span>
            <span className="text-caption-2 text-text-tertiary">{formatUpdatedAgo(stats.updatedAt)}</span>
          </div>
          {!hasActivity && (
            <p className="text-caption-2 text-text-secondary">
              Open X, click the Almanac extension → <strong className="font-medium text-text-primary">Collect &amp; Draft</strong> to queue posts.
            </p>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div className="flex items-center gap-1.5 rounded-full border border-emerald-500/25 bg-emerald-500/10 px-2.5 py-1 text-caption-2">
          <span className="font-semibold tabular-nums text-emerald-700 dark:text-emerald-300">
            {stats.copiedToday}
          </span>
          <span className="text-emerald-800/80 dark:text-emerald-200/80">
            {stats.copiedToday === 1 ? "reply done" : "replies done"}
          </span>
        </div>

        <div className="flex items-center gap-2 rounded-full border border-border-default bg-bg-subtle px-2.5 py-1 text-caption-2">
          <span className="font-semibold tabular-nums text-text-primary">
            {stats.capturedToday}/{stats.dailyCap}
          </span>
          <span className="text-text-secondary">posts collected</span>
          <span
            className="hidden h-1.5 w-12 overflow-hidden rounded-full bg-border-default sm:inline-block"
            aria-hidden="true"
          >
            <span
              className="block h-full rounded-full bg-blue-500 transition-[width]"
              style={{ width: `${capPct}%` }}
            />
          </span>
        </div>

        <div className="flex items-center gap-1.5 rounded-full border border-blue-500/25 bg-blue-500/10 px-2.5 py-1 text-caption-2">
          <Sparkles size={11} className="text-blue-600 dark:text-blue-300" aria-hidden="true" />
          <span className="font-semibold tabular-nums text-blue-700 dark:text-blue-200">
            {stats.readyCount}
          </span>
          <span className="text-blue-700/80 dark:text-blue-200/80">ready to review</span>
        </div>

        {stats.queuedCount > 0 && (
          <div className="flex items-center gap-1 rounded-full border border-border-default bg-bg-subtle px-2.5 py-1 text-caption-2 text-text-secondary">
            <span className="font-semibold tabular-nums text-text-primary">{stats.queuedCount}</span>
            <span>drafting</span>
          </div>
        )}

        {stats.totalCopiedAllTime > stats.copiedToday && (
          <span className="hidden text-caption-2 tabular-nums text-text-tertiary lg:inline">
            · {stats.totalCopiedAllTime} total
          </span>
        )}
      </div>
    </div>
  );
}
