"use client";

import {
  RiArrowRightUpLine,
  RiCheckLine,
  RiCloseLine,
  RiFileCopyLine,
  RiMailSendLine,
  RiSparkling2Line,
  RiStarLine,
  RiToolsLine,
} from "@remixicon/react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

import { Chip } from "@/components/base/badges/chip";
import { Button } from "@/components/base/buttons/button";
import { toast, toastResult } from "@/components/toast";
import {
  dismissFollowUpDraftAction,
  sendFollowUpDraftAction,
  updateArsenalStatusAction,
} from "@/lib/automation/actions";
import type { FollowUpDraft, InterviewPrepPack } from "@/lib/automation/career-autopilot";
import type { WeekendPick } from "@/lib/automation/tools-arsenal";
import { dismissCardAction } from "@/lib/dismiss-actions";

/** Compact Today queue cards for Auto-Drafted Follow-Ups & Interview Prep Packs. */
export function FollowUpDraftsCard({ drafts }: { drafts: FollowUpDraft[] }) {
  const router = useRouter();
  const [busy, startBusy] = useTransition();
  const [hiddenIds, setHiddenIds] = useState<Set<string>>(() => new Set());

  const visibleDrafts = drafts.filter((d) => !hiddenIds.has(d.id));
  if (visibleDrafts.length === 0) return null;

  const sendDraft = (id: string) =>
    startBusy(async () => {
      if (toastResult(await sendFollowUpDraftAction({ id })).ok) {
        setHiddenIds((prev) => new Set([...prev, id]));
        router.refresh();
      }
    });

  const dismissDraft = (id: string) =>
    startBusy(async () => {
      setHiddenIds((prev) => new Set([...prev, id]));
      if (toastResult(await dismissFollowUpDraftAction({ id })).ok) {
        toast("Dismissed follow-up draft.");
        router.refresh();
      }
    });

  const copyDraft = async (draft: FollowUpDraft) => {
    try {
      await navigator.clipboard.writeText(`Subject: ${draft.subject}\n\n${draft.body}`);
      toast("Copied follow-up email to clipboard.");
    } catch {
      toast("Could not copy to clipboard.");
    }
  };

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-2 px-1">
        <div className="flex items-center gap-2">
          <RiMailSendLine className="size-4 text-text-secondary" aria-hidden />
          <span className="text-body-2-semibold text-text-primary">
            Ready-to-send follow-ups ({visibleDrafts.length})
          </span>
          <Chip variant="caption" color="blue">
            Auto-drafted
          </Chip>
        </div>
      </div>

      <ul className="flex flex-col gap-2">
        {visibleDrafts.slice(0, 4).map((draft) => (
          <li
            key={draft.id}
            className="ai-gemini-border flex flex-col gap-2.5 rounded-xl px-4 py-3"
          >
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <Link
                    href={draft.href}
                    className="text-body-medium text-text-primary hover:underline"
                  >
                    {draft.company} · {draft.role}
                  </Link>
                  <Chip variant="caption" color="orange">
                    {draft.daysQuiet}d quiet
                  </Chip>
                </div>
                <p className="mt-1 truncate text-body-2-medium text-text-secondary">
                  {draft.subject}
                </p>
                <p className="mt-0.5 line-clamp-2 text-caption-1-regular text-text-tertiary">
                  {draft.body}
                </p>
              </div>
              <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                {draft.toEmail && (
                  <Button
                    type="button"
                    size="small"
                    variant="primary"
                    leadingIcon={RiMailSendLine}
                    disabled={busy}
                    onClick={() => sendDraft(draft.id)}
                  >
                    Send
                  </Button>
                )}
                <Button
                  type="button"
                  size="small"
                  variant="secondary"
                  leadingIcon={RiFileCopyLine}
                  disabled={busy}
                  onClick={() => void copyDraft(draft)}
                >
                  Copy
                </Button>
                <Button
                  type="button"
                  size="small"
                  variant="ghost"
                  aria-label="Dismiss follow-up draft"
                  leadingIcon={RiCloseLine}
                  disabled={busy}
                  onClick={() => dismissDraft(draft.id)}
                />
              </div>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Compact Today callout when auto-generated Interview Prep Packs are ready for Screening/Interview roles. */
export function InterviewPrepAlertsCard({ packs }: { packs: InterviewPrepPack[] }) {
  const [dismissed, setDismissed] = useState<Record<string, boolean>>({});
  const activePacks = packs.filter((p) => !dismissed[p.applicationId]);
  if (activePacks.length === 0) return null;

  const dismissPack = async (applicationId: string) => {
    setDismissed((prev) => ({ ...prev, [applicationId]: true }));
    toastResult(await dismissCardAction({ scope: "prep_packs", key: applicationId }));
  };

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center gap-2 px-1">
        <RiSparkling2Line className="size-4 text-text-secondary" aria-hidden />
        <span className="text-body-2-semibold text-text-primary">
          Interview prep packs ready ({activePacks.length})
        </span>
      </div>
      <ul className="flex flex-col gap-2">
        {activePacks.slice(0, 3).map((pack) => (
          <li key={pack.applicationId} className="flex items-stretch gap-1.5">
            <Link
              href={`/applications/${pack.applicationId}`}
              className="ai-gemini-border flex min-w-0 flex-1 items-center justify-between gap-3 rounded-xl px-4 py-3 hover:brightness-[0.99] dark:hover:brightness-110"
            >
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="truncate text-body-medium text-text-primary">
                    {pack.company} — {pack.role}
                  </span>
                  <Chip variant="caption" color="purple" className="capitalize">
                    {pack.stage.toLowerCase()}
                  </Chip>
                </div>
                <p className="mt-0.5 truncate text-body-2-regular text-text-secondary">
                  {pack.focusAreas[0] ?? pack.overview}
                </p>
              </div>
              <span className="shrink-0 text-body-2-medium text-text-accent">Open prep →</span>
            </Link>
            <button
              type="button"
              onClick={() => void dismissPack(pack.applicationId)}
              aria-label={`Dismiss ${pack.company} interview prep alert`}
              title="Dismiss"
              className="grid w-8 shrink-0 place-items-center rounded-xl border border-border-button-default bg-background-primary-default text-text-tertiary transition-colors hover:border-border-button-hover hover:bg-background-primary-hover hover:text-text-primary"
            >
              <RiCloseLine className="size-4" aria-hidden />
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Compact Today right-rail card surfacing up to 3 commit-matched saved tools/repos for the weekend. */
export function WeekendArsenalRailCard({ picks }: { picks: WeekendPick[] }) {
  const router = useRouter();
  const [busy, startBusy] = useTransition();

  if (picks.length === 0) return null;

  const markTried = (id: string) =>
    startBusy(async () => {
      if (toastResult(await updateArsenalStatusAction({ id, status: "tried" })).ok) {
        router.refresh();
      }
    });

  return (
    <section className="neu-tray flex flex-col gap-3 rounded-2xl border border-separator-border bg-background-secondary-default p-4">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <RiToolsLine className="size-4 text-text-secondary" aria-hidden />
          <h3 className="text-body-semibold text-text-primary">Try this weekend</h3>
        </div>
        <Link href="/signals" className="text-caption-1-medium text-text-accent hover:underline">
          Arsenal →
        </Link>
      </div>
      <ul className="flex flex-col gap-2">
        {picks.map(({ item, reason }) => (
          <li
            key={item.id}
            className="flex flex-col gap-1.5 rounded-xl border border-border-button-default bg-background-primary-default px-3 py-2.5"
          >
            <div className="flex items-start justify-between gap-2">
              <a
                href={item.url}
                target="_blank"
                rel="noopener noreferrer"
                className="line-clamp-1 text-body-2-semibold text-text-primary hover:underline"
              >
                {item.title}
              </a>
              <a
                href={item.url}
                target="_blank"
                rel="noopener noreferrer"
                className="shrink-0 text-text-tertiary hover:text-text-primary"
                aria-label={`Open ${item.title}`}
              >
                <RiArrowRightUpLine className="size-3.5" aria-hidden />
              </a>
            </div>
            <p className="line-clamp-2 text-caption-1-regular text-text-secondary">{reason}</p>
            <div className="flex flex-wrap items-center justify-between gap-1.5 pt-0.5">
              <div className="flex flex-wrap items-center gap-1">
                <Chip variant="caption" color="soft">
                  {item.stackTag}
                </Chip>
                {item.stars !== null && (
                  <span className="inline-flex items-center gap-0.5 text-caption-1-regular text-text-tertiary">
                    <RiStarLine className="size-3" aria-hidden />
                    {item.stars >= 1000 ? `${(item.stars / 1000).toFixed(1)}k` : item.stars}
                  </span>
                )}
              </div>
              <button
                type="button"
                disabled={busy}
                onClick={() => markTried(item.id)}
                className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-caption-1-medium text-text-secondary hover:bg-background-primary-hover hover:text-text-primary"
              >
                <RiCheckLine className="size-3" aria-hidden />
                Tried
              </button>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
