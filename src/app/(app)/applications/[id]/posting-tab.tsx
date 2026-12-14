"use client";

import Link from "next/link";
import { useId } from "react";

import { FactList } from "@/components/fact-list";
import { LinkifiedText } from "@/components/linkified-text";
import { MatchRows } from "@/components/match-rows";
import type { Match, Requirement } from "@/lib/application-data";
import type { OpportunityMetadata } from "@/lib/opportunities";
import type { FactItem } from "@/lib/profile";
import { extractAllEmails, extractAllUrls } from "@/lib/text-links";

import { sectionHref } from "../../profile/sections";

/** The Job posting tab's posting, as saved with the application. */
export type PostingData = {
  text: string;
  /** The saved link to the posting, or "". */
  url: string;
  /** When it was pasted, e.g. "27 Sep". */
  pasted: string;
  /** Captured source evidence and manual submission destinations from the linked Posting. */
  opportunity?: OpportunityMetadata | null;
};

/** "jobs.ledgerly.com/senior-designer" for a link, without the scheme. */
function shortLink(url: string): string {
  try {
    const { host, pathname } = new URL(url);
    return `${host}${pathname === "/" ? "" : pathname}`;
  } catch {
    return url;
  }
}

/**
 * The Job posting tab (APP-11): what the user tells the AI for this
 * application (APP-15), how the profile matches the posting and the posting
 * as pasted, whitespace kept, with a link to the original if saved.
 */
export function PostingTab({
  applicationId,
  posting,
  match,
  requirements,
  onAddSkill,
  facts,
  setFacts,
  footer,
}: {
  applicationId: string;
  posting: PostingData;
  match: Match | null;
  requirements: Requirement[];
  onAddSkill: (index: number, skill: string) => void;
  facts: FactItem[];
  setFacts: (change: (facts: FactItem[]) => FactItem[]) => void;
  footer?: React.ReactNode;
}) {
  const factsHint = useId();
  const detectedUrls = extractAllUrls(`${posting.url}\n${posting.text}`);
  const detectedEmails = extractAllEmails(posting.text);
  const hasMultipleContacts = detectedUrls.length > 1 || detectedEmails.length > 0;
  return (
    <div className="@container flex flex-1 flex-col items-center gap-4 overflow-auto bg-canvas px-10 max-sm:px-4 pt-11 pb-16">
      <section
        aria-labelledby={`${factsHint}-title`}
        aria-describedby={factsHint}
        className="flex w-full max-w-[640px] flex-col gap-4 rounded-panel border border-line-card bg-card px-[30px] py-7"
      >
        <div className="flex flex-col gap-1.5">
          <h2 id={`${factsHint}-title`} className="text-field font-medium">
            Facts for this application
          </h2>
          <p id={factsHint} className="text-sm text-pretty text-muted">
            What the AI should know for this job only, on top of your profile&apos;s{" "}
            <Link href={sectionHref("facts")} className="text-muted underline underline-offset-2 hover:text-ink">
              Facts about me
            </Link>
            . It uses them the next time it writes or rewrites something here.
          </p>
        </div>
        <FactList
          applicationId={applicationId}
          facts={facts}
          setFacts={setFacts}
          placeholder="e.g. I met their design lead at Config last year. Or: lean on my research work."
        />
      </section>
      <div className="flex w-full max-w-[640px] flex-wrap justify-between gap-x-3 gap-y-1 text-meta text-muted">
        <span className="min-w-0">
          Job posting
          {posting.url && (
            <>
              {" · "}
              <a
                href={posting.url}
                target="_blank"
                rel="noopener noreferrer"
                className="break-all text-muted underline underline-offset-2 hover:text-ink"
              >
                {shortLink(posting.url)}
                <span aria-hidden="true"> ↗</span>{" "}
                <span className="sr-only">(opens in a new tab)</span>
              </a>
            </>
          )}
        </span>
        <span>{posting.opportunity ? `Captured ${posting.opportunity.capturedAt.slice(0, 10)}` : `Pasted ${posting.pasted}`}</span>
      </div>
      <div className="flex w-full max-w-[640px] flex-col gap-[22px] rounded-panel border border-line-card bg-card px-[30px] py-7">
        {match && match.items.length > 0 && <MatchRows match={match} requirements={requirements} onAddSkill={onAddSkill} />}
        <div className={match && match.items.length > 0 ? "flex flex-col gap-2.5 border-t border-line pt-5" : "flex flex-col gap-2.5"}>
          <h2 className="text-field font-medium">{posting.opportunity?.version === 2 && posting.opportunity.evidenceKind === "search-result" ? "Indexed snippet · partial evidence" : posting.opportunity ? "Captured posting snapshot" : "Original posting"}</h2>
          {posting.opportunity && <p className="text-sm text-muted">{posting.opportunity.version === 2 && posting.opportunity.evidenceKind === "search-result" ? "Partial indexed evidence, not a full job description or live vacancy check." : "Saved evidence, not a live vacancy check."} Matched skills: {posting.opportunity.matchedSkills.join(", ") || "None recorded"}.</p>}
          {hasMultipleContacts && (
            <div className="flex flex-col gap-2 rounded-xl border border-line bg-canvas/60 px-3.5 py-3">
              <span className="text-caption-1-semibold tracking-wider text-muted uppercase">
                Links &amp; contacts in this post
              </span>
              {detectedUrls.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {detectedUrls.map((url) => (
                    <a
                      key={url}
                      href={url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex max-w-full items-center gap-1 rounded-lg border border-line-card bg-card px-2.5 py-1 text-xs font-medium text-text-accent hover:border-text-accent/50 hover:underline"
                    >
                      <span className="truncate">{shortLink(url)}</span>
                      <span aria-hidden="true">↗</span>
                    </a>
                  ))}
                </div>
              )}
              {detectedEmails.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5">
                  {detectedEmails.map((email) => (
                    <a
                      key={email}
                      href={`mailto:${email}`}
                      className="inline-flex items-center gap-1 rounded-lg border border-line-card bg-card px-2.5 py-1 text-xs font-medium text-text-primary hover:border-text-accent/50 hover:text-text-accent"
                    >
                      <span>✉</span>
                      <span>{email}</span>
                    </a>
                  ))}
                  <Link
                    href="/outreach"
                    className="ml-1 text-xs font-medium text-text-accent hover:underline"
                  >
                    Open outreach drafts →
                  </Link>
                </div>
              )}
            </div>
          )}
          {posting.text.trim() ? (
            <p className="text-sm leading-[1.65] whitespace-pre-wrap text-document">
              <LinkifiedText text={posting.text} />
            </p>
          ) : (
            <p className="text-sm text-muted">No posting was saved with this application.</p>
          )}
        </div>
      </div>
      {footer && <div className="w-full max-w-[640px]">{footer}</div>}
    </div>
  );
}
