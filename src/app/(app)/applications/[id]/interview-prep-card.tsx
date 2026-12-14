"use client";

import { RiArrowDownSLine, RiArrowUpSLine, RiSparkling2Line } from "@remixicon/react";
import { useState } from "react";

import { Chip } from "@/components/base/badges/chip";
import type { InterviewPrepPack } from "@/lib/automation/career-autopilot";

/** Expandable 1-page Interview Prep Pack card shown on Screening/Interview applications. */
export function InterviewPrepCard({ pack }: { pack: InterviewPrepPack }) {
  const [open, setOpen] = useState(true);

  return (
    <section className="neu-tray mb-5 flex flex-col gap-3 rounded-2xl border border-separator-border bg-background-secondary-default p-4">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center justify-between gap-3 text-left"
      >
        <div className="flex flex-wrap items-center gap-2">
          <RiSparkling2Line className="size-4 text-text-accent" aria-hidden />
          <span className="text-body-semibold text-text-primary">
            Interview Prep Pack · {pack.company}
          </span>
          <Chip variant="caption" color="purple" className="capitalize">
            Auto-generated · {pack.stage.toLowerCase()}
          </Chip>
        </div>
        {open ? (
          <RiArrowUpSLine className="size-4 text-text-secondary" aria-hidden />
        ) : (
          <RiArrowDownSLine className="size-4 text-text-secondary" aria-hidden />
        )}
      </button>

      {open && (
        <div className="grid gap-4 pt-1 md:grid-cols-2">
          <div className="flex flex-col gap-3 rounded-xl border border-border-button-default bg-background-primary-default p-3.5">
            <p className="text-body-2-regular text-text-secondary">{pack.overview}</p>
            <div>
              <h4 className="text-caption-1-semibold uppercase tracking-wider text-text-tertiary">
                Focus areas
              </h4>
              <ul className="mt-1.5 list-disc space-y-1 pl-4 text-body-2-regular text-text-primary">
                {pack.focusAreas.map((item, i) => (
                  <li key={i}>{item}</li>
                ))}
              </ul>
            </div>
            <div>
              <h4 className="text-caption-1-semibold uppercase tracking-wider text-text-tertiary">
                Matching stories from your profile
              </h4>
              <ul className="mt-1.5 list-disc space-y-1 pl-4 text-body-2-regular text-text-primary">
                {pack.matchingStories.map((item, i) => (
                  <li key={i}>{item}</li>
                ))}
              </ul>
            </div>
          </div>

          <div className="flex flex-col gap-3 rounded-xl border border-border-button-default bg-background-primary-default p-3.5">
            <div>
              <h4 className="text-caption-1-semibold uppercase tracking-wider text-text-tertiary">
                Likely questions
              </h4>
              <ul className="mt-1.5 list-disc space-y-1 pl-4 text-body-2-regular text-text-primary">
                {pack.likelyQuestions.map((item, i) => (
                  <li key={i}>{item}</li>
                ))}
              </ul>
            </div>
            <div>
              <h4 className="text-caption-1-semibold uppercase tracking-wider text-text-tertiary">
                Sharp questions to ask them
              </h4>
              <ul className="mt-1.5 list-disc space-y-1 pl-4 text-body-2-regular text-text-primary">
                {pack.questionsToAsk.map((item, i) => (
                  <li key={i}>{item}</li>
                ))}
              </ul>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
