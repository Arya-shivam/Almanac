"use client";

import { RiArrowDownSLine, RiArrowUpSLine, RiCloseLine } from "@remixicon/react";
import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";

import { Chip } from "@/components/base/badges/chip";
import { Counter } from "@/components/base/badges/counter";
import { toastResult } from "@/components/toast";
import { StatusDot } from "@/components/ui/status-dot";
import type { ApplicationStatus } from "@/generated/prisma/enums";
import { dismissCardAction, restoreDismissedCardsAction } from "@/lib/dismiss-actions";

export type NeedsYouRow = {
  key: string;
  title: string;
  reason: string;
  action: string;
  href: string;
  soon: boolean;
  status?: ApplicationStatus;
};

const INITIAL_VISIBLE = 5;
const COLLAPSE_KEY = "almanac:card:needs-you-collapsed";

/** Decodes common HTML entities (like `&nbsp;`, `&amp;`, `&#39;`) from email snippets. */
function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_m, code) => {
      const n = Number(code);
      return Number.isFinite(n) ? String.fromCharCode(n) : " ";
    })
    .replace(/&#x([0-9a-f]+);/gi, (_m, hex) => {
      const n = parseInt(hex, 16);
      return Number.isFinite(n) ? String.fromCharCode(n) : " ";
    })
    .replace(/\s+/g, " ")
    .trim();
}

/** Expandable card + list for Today → "Needs you today" with 1-click collapse & dismiss. */
export function NeedsYouList({
  rows,
  initialDismissedKeys = [],
  footer,
}: {
  rows: NeedsYouRow[];
  initialDismissedKeys?: string[];
  footer?: ReactNode;
}) {
  const [collapsed, setCollapsed] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [dismissed, setDismissed] = useState<Set<string>>(() => new Set(initialDismissedKeys));

  useEffect(() => {
    try {
      if (window.localStorage.getItem(COLLAPSE_KEY) === "1") setCollapsed(true);
    } catch {
      // Ignore storage errors
    }
  }, []);

  const toggleCollapsed = () => {
    setCollapsed((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(COLLAPSE_KEY, next ? "1" : "0");
      } catch {
        // Ignore
      }
      return next;
    });
  };

  const activeRows = rows.filter((row) => !dismissed.has(row.key));
  const dismissedCount = rows.length - activeRows.length;

  const dismissRow = async (key: string) => {
    setDismissed((prev) => new Set([...prev, key]));
    toastResult(await dismissCardAction({ scope: "needs_you", key }));
  };

  const restoreAll = async () => {
    setDismissed(new Set());
    toastResult(await restoreDismissedCardsAction({ scope: "needs_you" }));
  };

  const hasMore = activeRows.length > INITIAL_VISIBLE;
  const visible = expanded || !hasMore ? activeRows : activeRows.slice(0, INITIAL_VISIBLE);
  const hiddenCount = activeRows.length - INITIAL_VISIBLE;

  return (
    <section
      aria-labelledby="attention-heading"
      className="neu-tray flex min-w-0 flex-col gap-3 rounded-2xl border border-separator-border bg-background-secondary-default p-5"
    >
      <div className="flex items-center justify-between gap-3">
        <button
          type="button"
          onClick={toggleCollapsed}
          aria-expanded={!collapsed}
          className="group flex min-w-0 items-center gap-2 text-left"
        >
          <span className="grid size-6 shrink-0 place-items-center rounded-md border border-border-button-default bg-background-primary-default text-text-secondary transition-colors group-hover:border-border-button-hover group-hover:text-text-primary">
            {collapsed ? (
              <RiArrowDownSLine className="size-4" aria-hidden />
            ) : (
              <RiArrowUpSLine className="size-4" aria-hidden />
            )}
          </span>
          <h2 id="attention-heading" className="text-headline-medium text-text-primary">
            Needs you today
          </h2>
          {activeRows.length > 0 && <Counter>{activeRows.length}</Counter>}
        </button>
        <div className="flex items-center gap-2">
          {activeRows.length > 0 && (
            <span className="text-caption-1-regular text-text-tertiary">
              {activeRows.length} {activeRows.length === 1 ? "thing" : "things"}
            </span>
          )}
        </div>
      </div>

      {!collapsed && (
        activeRows.length === 0 ? (
          <div className="neu-card flex items-center justify-between gap-3 rounded-xl border border-border-button-default bg-background-primary-default px-4 py-4 text-body-2-regular text-text-secondary">
            <span>All caught up.</span>
            {dismissedCount > 0 && (
              <button
                type="button"
                onClick={() => void restoreAll()}
                className="text-caption-1-semibold text-text-accent hover:underline"
              >
                Restore {dismissedCount} dismissed
              </button>
            )}
          </div>
        ) : (
          <div className="flex flex-col gap-2">
            <ul className="flex flex-col gap-2">
              {visible.map((row) => (
                <li key={row.key} className="group relative flex items-stretch gap-1.5">
                  <Link
                    href={row.href}
                    className="neu-card-interactive flex min-w-0 flex-1 items-start gap-3 rounded-xl border border-border-button-default bg-background-primary-default px-4 py-3 text-text-primary hover:border-border-button-hover hover:bg-background-primary-hover hover:text-text-primary"
                  >
                    {row.status ? (
                      <StatusDot status={row.status} className="mt-1.5" />
                    ) : (
                      <span aria-hidden="true" className="mt-1.5 size-2 shrink-0 rounded-full bg-status-lime-text" />
                    )}
                    <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                      <span className="flex flex-wrap items-center gap-2 text-body-medium text-text-primary">
                        <span>{decodeHtmlEntities(row.title)}</span>
                        {row.soon && (
                          <Chip variant="caption" color="yellow">
                            Soon
                          </Chip>
                        )}
                      </span>
                      <span className="text-body-2-regular text-text-secondary">
                        {decodeHtmlEntities(row.reason)}
                      </span>
                    </span>
                    <span className="flex-none self-center rounded-lg border border-border-button-default bg-background-secondary-default px-2.5 py-1 text-caption-1-semibold text-text-primary max-sm:hidden">
                      {row.action} →
                    </span>
                  </Link>
                  <button
                    type="button"
                    onClick={() => void dismissRow(row.key)}
                    aria-label={`Dismiss ${row.title}`}
                    title="Dismiss"
                    className="grid w-8 shrink-0 place-items-center rounded-xl border border-border-button-default bg-background-primary-default text-text-tertiary transition-colors hover:border-border-button-hover hover:bg-background-primary-hover hover:text-text-primary"
                  >
                    <RiCloseLine className="size-4" aria-hidden />
                  </button>
                </li>
              ))}
            </ul>

            <div className="flex flex-wrap items-center justify-between gap-2">
              {hasMore && (
                <button
                  type="button"
                  onClick={() => setExpanded((prev) => !prev)}
                  className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-border-button-default bg-background-primary-default px-3 py-1.5 text-caption-1-semibold text-text-secondary transition-colors hover:border-border-button-hover hover:bg-background-primary-hover hover:text-text-primary"
                >
                  {expanded ? (
                    <>
                      <RiArrowUpSLine className="size-4" aria-hidden />
                      Show less
                    </>
                  ) : (
                    <>
                      <RiArrowDownSLine className="size-4" aria-hidden />
                      Show {hiddenCount} more
                    </>
                  )}
                </button>
              )}
              {dismissedCount > 0 && (
                <button
                  type="button"
                  onClick={() => void restoreAll()}
                  className="text-caption-1-medium text-text-tertiary hover:text-text-primary hover:underline"
                >
                  Restore {dismissedCount} dismissed
                </button>
              )}
            </div>
          </div>
        )
      )}

      {!collapsed && footer && <div className="pt-1">{footer}</div>}
    </section>
  );
}
