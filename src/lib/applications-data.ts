import "server-only";

import type { ApplicationStatus } from "@/generated/prisma/enums";
import { matchSchema, matchScore } from "@/lib/application-data";
import { sortRows, updatedAgo, type Sort } from "@/lib/applications-list";
import { parseAutoAddedSource, type AutoAddedSource } from "@/lib/automation/pipeline-router";
import { formatCalendarDate, formatShortDate } from "@/lib/dates";
import { loadProfileJobKeywords } from "@/lib/job-search/profile-keywords-data";
import { prisma } from "@/lib/prisma";
import { loadProfile } from "@/lib/profile-data";
import { computeQuickApplicationMatch } from "@/lib/quick-match";

/** An application as the board and the table show it (E9-2, E9-3). */
export type ApplicationRow = {
  id: string;
  company: string;
  /** The role, or the title when there's no role. */
  role: string;
  location: string;
  mode: string;
  status: ApplicationStatus;
  archived: boolean;
  /** Present when auto-captured from an X bookmark, Gmail job email, or Chrome tab. */
  autoAdded?: AutoAddedSource | null;
  /** "Apply by" on draft cards, e.g. "3 Oct 2026". */
  deadline: string | null;
  match: { hit: number; total: number } | null;
  /** When it was sent, e.g. "18 Aug"; null while never sent. */
  sent: string | null;
  /** "Today", "3 days ago"… */
  updated: string;
  /** For the board, which shows the latest update first. */
  updatedAt: number;
};

/** Every application, archived ones only when asked for, sorted for the table; agent drafts once approved (#195). */
export async function loadApplicationRows({ archived, sort }: { archived: boolean; sort: Sort }, now = new Date()) {
  const [applications, profile, derivedKeywords] = await Promise.all([
    prisma.application.findMany({
      where: { awaitingReview: false, ...(archived ? {} : { archivedAt: null }) },
      select: {
        id: true,
        title: true,
        company: true,
        role: true,
        location: true,
        mode: true,
        status: true,
        archivedAt: true,
        deadline: true,
        match: true,
        postingText: true,
        sentAt: true,
        updatedAt: true,
        extractedWith: true,
      },
    }),
    loadProfile().catch(() => null),
    loadProfileJobKeywords().catch(() => null),
  ]);

  const profileSkills = [
    ...(profile?.skills.map((s) => s.name) ?? []),
    ...(derivedKeywords?.skills ?? []),
  ];
  const profileRoles = profile?.experience.map((e) => e.role).filter(Boolean) ?? [];
  const profileHeadline = profile?.basics.headline ?? "";

  const rows = applications.map((application) => {
    const parsedMatch = matchSchema.safeParse(application.match);
    const role = application.role.trim() || application.title.trim() || "Untitled application";
    const company = application.company.trim();
    const match =
      parsedMatch.success && parsedMatch.data.items.length > 0
        ? matchScore(parsedMatch.data)
        : computeQuickApplicationMatch({
            role,
            company,
            postingText: application.postingText,
            profileSkills,
            profileRoles,
            profileHeadline,
          });
    return {
      id: application.id,
      company,
      role,
      location: application.location.trim(),
      mode: application.mode.trim(),
      status: application.status,
      archived: application.archivedAt !== null,
      autoAdded: parseAutoAddedSource(application.extractedWith),
      deadline: application.deadline ? formatCalendarDate(application.deadline) : null,
      match,
      sentAt: application.sentAt,
      updatedAt: application.updatedAt,
    };
  });
  return sortRows(rows, sort).map(({ sentAt, updatedAt, ...row }): ApplicationRow => ({
    ...row,
    sent: sentAt ? formatShortDate(sentAt, now) : null,
    updated: updatedAgo(updatedAt, now),
    updatedAt: updatedAt.getTime(),
  }));
}
