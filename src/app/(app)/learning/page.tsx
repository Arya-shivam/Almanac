import type { Metadata } from "next";

import { BookmarkStatus, DigestKind } from "@/generated/prisma/enums";
import { loadChromeTabsSnapshot } from "@/lib/chrome/open-tabs";
import { loadDailyChecklistSnapshot } from "@/lib/daily-checklist";
import { defaultChromeHistoryPath, listChromeProfiles, type ChromeVisit } from "@/lib/learning/chrome-history";
import { prisma } from "@/lib/prisma";
import { loadSettings } from "@/lib/settings-data";
import { userTimeZone } from "@/lib/time-zone";

import { LearningScreen } from "./learning-screen";

export const metadata: Metadata = { title: "Learning" };

const STUDY_BOOKMARK_CATEGORIES = ["article", "tutorial", "repo", "tool", "learning"];

export default async function LearningPage() {
  const timeZone = await userTimeZone();
  const [digestRow, goals, resources, studyBookmarks, settings, chromeProfiles, chromeTabs, dailyChecklist] = await Promise.all([
    prisma.dailyDigest.findFirst({ where: { kind: DigestKind.LEARNING }, orderBy: { day: "desc" } }),
    prisma.learningGoal.findMany({ orderBy: [{ done: "asc" }, { sort: "asc" }, { createdAt: "desc" }] }),
    prisma.learningResource.findMany({ orderBy: { createdAt: "asc" } }),
    prisma.xBookmark.findMany({
      where: {
        status: BookmarkStatus.UNREAD,
        category: { in: STUDY_BOOKMARK_CATEGORIES },
      },
      orderBy: [{ bookmarkedAt: "desc" }, { createdAt: "desc" }],
      take: 40,
      select: {
        id: true,
        authorHandle: true,
        url: true,
        text: true,
        category: true,
        summary: true,
      },
    }),
    loadSettings(),
    listChromeProfiles(),
    loadChromeTabsSnapshot().catch(() => null),
    loadDailyChecklistSnapshot(timeZone).catch(() => null),
  ]);

  const bullets = (digestRow?.bullets ?? {}) as {
    studyHighlights?: string[];
    suggestedNextStep?: string;
    youtube?: ChromeVisit[];
    vaultPages?: ChromeVisit[];
  };
  const meta = (digestRow?.meta ?? {}) as {
    available?: boolean;
    chromePath?: string | null;
    error?: string | null;
  };

  const digest = digestRow
    ? {
        day: digestRow.day,
        summary: digestRow.summary,
        generatedAt: digestRow.generatedAt.toISOString(),
        studyHighlights: bullets.studyHighlights ?? [],
        suggestedNextStep: bullets.suggestedNextStep ?? "",
        youtube: bullets.youtube ?? [],
        vaultPages: bullets.vaultPages ?? [],
        available: meta.available ?? true,
        chromePath: meta.chromePath ?? null,
        error: meta.error ?? null,
      }
    : null;

  return (
    <LearningScreen
      digest={digest}
      chromeProfiles={chromeProfiles}
      selectedChromePath={settings.chromeHistoryPath ?? defaultChromeHistoryPath()}
      goals={goals.map((g) => ({
        id: g.id,
        title: g.title,
        topic: g.topic,
        done: g.done,
      }))}
      resources={resources.map((r) => ({
        id: r.id,
        name: r.name,
        url: r.url,
        domain: r.domain,
        topic: r.topic,
        notes: r.notes,
      }))}
      studyBookmarks={studyBookmarks}
      openStudyTabs={chromeTabs?.studyTabs ?? []}
      dailyChecklist={dailyChecklist}
    />
  );
}
