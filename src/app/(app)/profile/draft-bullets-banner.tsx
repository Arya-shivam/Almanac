"use client";

import { RiCheckLine, RiCloseLine, RiGitCommitLine, RiRefreshLine } from "@remixicon/react";
import { useRouter } from "next/navigation";
import { useTransition } from "react";

import { Chip } from "@/components/base/badges/chip";
import { Button } from "@/components/base/buttons/button";
import { toastResult } from "@/components/toast";
import {
  acceptResumeBulletAction,
  dismissResumeBulletAction,
  generateResumeBulletsNowAction,
} from "@/lib/automation/actions";
import type { DraftResumeBullet } from "@/lib/automation/career-autopilot";

/**
 * Career Kit / Profile banner staging weekly resume achievement bullets drafted
 * automatically from the user's recent Office + Personal GitHub commits.
 */
export function DraftResumeBulletsBanner({ bullets }: { bullets: DraftResumeBullet[] }) {
  const router = useRouter();
  const [busy, startBusy] = useTransition();

  const accept = (id: string) =>
    startBusy(async () => {
      if (toastResult(await acceptResumeBulletAction({ id })).ok) router.refresh();
    });

  const dismiss = (id: string) =>
    startBusy(async () => {
      if (toastResult(await dismissResumeBulletAction({ id })).ok) router.refresh();
    });

  const generateNow = () =>
    startBusy(async () => {
      if (toastResult(await generateResumeBulletsNowAction({})).ok) router.refresh();
    });

  if (bullets.length === 0) {
    return (
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-separator-border bg-background-secondary-default px-4 py-3">
        <div className="flex items-center gap-2 text-body-2-regular text-text-secondary">
          <RiGitCommitLine className="size-4 text-text-tertiary" aria-hidden />
          <span>Weekly GitHub → Resume bullets run automatically from your recent commits.</span>
        </div>
        <Button
          type="button"
          size="small"
          variant="secondary"
          leadingIcon={RiRefreshLine}
          disabled={busy}
          onClick={generateNow}
        >
          Draft from GitHub
        </Button>
      </div>
    );
  }

  return (
    <section className="neu-tray mb-8 flex flex-col gap-3 rounded-2xl border border-separator-border bg-background-secondary-default p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <RiGitCommitLine className="size-4 text-text-secondary" aria-hidden />
          <h2 className="text-body-semibold text-text-primary">
            Draft resume bullets from your GitHub commits ({bullets.length})
          </h2>
          <Chip variant="caption" color="purple">
            Auto-drafted
          </Chip>
        </div>
        <Button
          type="button"
          size="small"
          variant="ghost"
          leadingIcon={RiRefreshLine}
          disabled={busy}
          onClick={generateNow}
        >
          Refresh
        </Button>
      </div>

      <ul className="flex flex-col gap-2">
        {bullets.map((item) => (
          <li
            key={item.id}
            className="flex flex-wrap items-start justify-between gap-3 rounded-xl border border-border-button-default bg-background-primary-default px-4 py-3"
          >
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-1.5">
                <Chip variant="caption" color={item.area === "OFFICE" ? "blue" : "lime"}>
                  {item.area === "OFFICE" ? "Office" : "Personal"}
                </Chip>
                <span className="text-caption-1-medium text-text-secondary">{item.repoFullName}</span>
                <span className="text-caption-1-regular text-text-tertiary">
                  · {item.commitCount} commit{item.commitCount === 1 ? "" : "s"} ({item.weekKey})
                </span>
              </div>
              <p className="mt-1.5 text-body-2-regular text-text-primary">{item.bullet}</p>
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              <Button
                type="button"
                size="small"
                variant="primary"
                leadingIcon={RiCheckLine}
                disabled={busy}
                onClick={() => accept(item.id)}
              >
                Keep on profile
              </Button>
              <Button
                type="button"
                size="small"
                variant="ghost"
                aria-label="Dismiss draft bullet"
                leadingIcon={RiCloseLine}
                disabled={busy}
                onClick={() => dismiss(item.id)}
              />
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
