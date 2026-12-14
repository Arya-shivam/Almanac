"use client";

import {
  RiAddLine,
  RiArrowRightUpLine,
  RiChromeLine,
  RiCloseLine,
  RiTimeLine,
} from "@remixicon/react";
import { useRouter } from "next/navigation";
import { useTransition } from "react";

import { Chip } from "@/components/base/badges/chip";
import { Counter } from "@/components/base/badges/counter";
import { Button } from "@/components/base/buttons/button";
import { toast, toastResult } from "@/components/toast";
import {
  addChromeTabToPipelineAction,
  dismissChromeTabAction,
} from "@/lib/automation/actions";
import type { OpenChromeTab } from "@/lib/chrome/open-tabs";

function formatOpenDuration(hours: number): string {
  if (hours >= 24) {
    const days = Math.round((hours / 24) * 10) / 10;
    return `${days}d open`;
  }
  return `${Math.max(1, Math.round(hours))}h open`;
}

/**
 * Surfaces job-related Chrome tabs sitting open >= 4 hours without an application,
 * with 1-click "Add to Pipeline" (as Pending) or "Dismiss". Study tabs are never shown here.
 */
export function StaleJobTabsCard({ tabs }: { tabs: OpenChromeTab[] }) {
  const router = useRouter();
  const [busy, startBusy] = useTransition();

  if (tabs.length === 0) return null;

  const onAdd = (tab: OpenChromeTab) =>
    startBusy(async () => {
      const res = toastResult(
        await addChromeTabToPipelineAction({
          id: tab.id,
          url: tab.url,
          title: tab.title,
          domain: tab.domain,
        }),
      );
      if (res.ok) {
        toast("Added open job tab to Pipeline as Pending");
        router.refresh();
      }
    });

  const onDismiss = (url: string) =>
    startBusy(async () => {
      if (toastResult(await dismissChromeTabAction({ url })).ok) {
        router.refresh();
      }
    });

  return (
    <section
      aria-labelledby="stale-tabs-heading"
      className="neu-tray flex min-w-0 flex-col gap-3 rounded-2xl border border-separator-border bg-background-secondary-default p-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <RiChromeLine className="size-5 shrink-0 text-status-orange-text" aria-hidden />
          <h2 id="stale-tabs-heading" className="text-headline-medium text-text-primary">
            Unfinished job tabs in Chrome
          </h2>
          <Counter>{tabs.length}</Counter>
        </div>
        <span className="text-caption-1-regular text-text-tertiary">
          Open 4h+ without applying
        </span>
      </div>

      <ul className="flex flex-col gap-2">
        {tabs.slice(0, 5).map((tab) => (
          <li
            key={tab.id}
            className="neu-card flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border-button-default bg-background-primary-default px-4 py-3"
          >
            <div className="flex min-w-0 flex-1 flex-col gap-1">
              <div className="flex flex-wrap items-center gap-2">
                <a
                  href={tab.url}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex min-w-0 items-center gap-1 text-body-medium text-text-primary hover:text-text-accent hover:underline"
                >
                  <span className="truncate">{tab.title}</span>
                  <RiArrowRightUpLine className="size-3.5 shrink-0 text-foreground-icon-tertiary" aria-hidden />
                </a>
                <Chip variant="caption" color="yellow">
                  <span className="inline-flex items-center gap-1">
                    <RiTimeLine className="size-3" aria-hidden />
                    {formatOpenDuration(tab.openHours)}
                  </span>
                </Chip>
              </div>
              <span className="truncate text-caption-1-regular text-text-secondary">
                {tab.sourceHint || tab.domain} — finish applying or save to your Jobs Pipeline
              </span>
            </div>

            <div className="flex shrink-0 items-center gap-1.5">
              <Button
                variant="secondary"
                size="xs"
                leadingIcon={RiAddLine}
                disabled={busy}
                onClick={() => onAdd(tab)}
              >
                Add to Pipeline
              </Button>
              <Button
                variant="ghost"
                size="xs"
                iconOnly
                leadingIcon={RiCloseLine}
                aria-label={`Dismiss ${tab.title}`}
                disabled={busy}
                onClick={() => onDismiss(tab.url)}
              />
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
