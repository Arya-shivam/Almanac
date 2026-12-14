import type { Metadata } from "next";

import { DigestKind } from "@/generated/prisma/enums";
import { loadToolsArsenal, loadWeekendArsenalPicks } from "@/lib/automation/tools-arsenal";
import { loadMorningBriefing } from "@/lib/daily-briefing/data";
import type { RepoActivity } from "@/lib/github/sync";
import { prisma } from "@/lib/prisma";

import { SignalsScreen } from "./signals-screen";

export const metadata: Metadata = { title: "Signals" };

/**
 * Signals Digest (/signals):
 * Segregated 30-second passive summaries across Gmail Inbox, GitHub Work, X Bookmarks,
 * and the auto-enriched Tools & Repos Arsenal.
 */
export default async function SignalsPage() {
  const [briefing, workDigest, bookmarks, arsenalItems, weekendPicks, uncategorizedCount] =
    await Promise.all([
      loadMorningBriefing(),
      prisma.dailyDigest.findFirst({
        where: { kind: DigestKind.WORK },
        orderBy: { day: "desc" },
      }),
      prisma.xBookmark.findMany({
        orderBy: [{ bookmarkedAt: "desc" }, { createdAt: "desc" }],
        take: 100,
        select: {
          id: true,
          authorHandle: true,
          authorName: true,
          url: true,
          text: true,
          category: true,
          summary: true,
          actionHint: true,
          status: true,
        },
      }),
      loadToolsArsenal().catch(() => []),
      loadWeekendArsenalPicks(3).catch(() => []),
      prisma.xBookmark.count({
        where: { OR: [{ category: "" }, { category: "uncategorized" }] },
      }),
    ]);

  const bullets = (workDigest?.bullets ?? {}) as { repos?: RepoActivity[] };

  return (
    <SignalsScreen
      data={{
        briefing,
        repos: bullets.repos ?? [],
        bookmarks,
        arsenalItems,
        weekendPicks,
        uncategorizedCount,
      }}
    />
  );
}
