"use client";

import { RiArrowDownSLine, RiArrowUpSLine } from "@remixicon/react";
import Link from "next/link";
import { useState } from "react";

import { Chip } from "@/components/base/badges/chip";
import { StatusDot } from "@/components/ui/status-dot";
import type { ApplicationStatus } from "@/generated/prisma/enums";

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

/** Expandable list for Today → "Needs you today" so large backlogs stay compact. */
export function NeedsYouList({ rows }: { rows: NeedsYouRow[] }) {
  const [expanded, setExpanded] = useState(false);

  if (rows.length === 0) {
    return (
      <p className="neu-card rounded-xl border border-border-button-default bg-background-primary-default px-4 py-4 text-body-2-regular text-text-secondary">
        All caught up.
      </p>
    );
  }

  const hasMore = rows.length > INITIAL_VISIBLE;
  const visible = expanded || !hasMore ? rows : rows.slice(0, INITIAL_VISIBLE);
  const hiddenCount = rows.length - INITIAL_VISIBLE;

  return (
    <div className="flex flex-col gap-2">
      <ul className="flex flex-col gap-2">
        {visible.map((row) => (
          <li key={row.key}>
            <Link
              href={row.href}
              className="neu-card-interactive flex items-start gap-3 rounded-xl border border-border-button-default bg-background-primary-default px-4 py-3 text-text-primary hover:border-border-button-hover hover:bg-background-primary-hover hover:text-text-primary"
            >
              {row.status ? (
                <StatusDot status={row.status} className="mt-1.5" />
              ) : (
                <span aria-hidden="true" className="mt-1.5 size-2 shrink-0 rounded-full bg-status-lime-text" />
              )}
              <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="flex flex-wrap items-center gap-2 text-body-medium text-text-primary">
                  <span>{row.title}</span>
                  {row.soon && (
                    <Chip variant="caption" color="yellow">
                      Soon
                    </Chip>
                  )}
                </span>
                <span className="text-body-2-regular text-text-secondary">{row.reason}</span>
              </span>
              <span className="flex-none self-center rounded-lg border border-border-button-default bg-background-secondary-default px-2.5 py-1 text-caption-1-semibold text-text-primary max-sm:hidden">
                {row.action} →
              </span>
            </Link>
          </li>
        ))}
      </ul>

      {hasMore && (
        <button
          type="button"
          onClick={() => setExpanded((prev) => !prev)}
          className="inline-flex items-center justify-center gap-1.5 self-start rounded-lg border border-border-button-default bg-background-primary-default px-3 py-1.5 text-caption-1-semibold text-text-secondary transition-colors hover:border-border-button-hover hover:bg-background-primary-hover hover:text-text-primary"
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
    </div>
  );
}
