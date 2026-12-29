import "server-only";

import { prisma } from "@/lib/prisma";

const X_DRAFTER_STATS_KEY = "extension.x_drafter_stats.v1";

export type XDrafterTodayStats = {
  day: string;
  capturedToday: number;
  dailyCap: number;
  draftedToday: number;
  copiedToday: number;
  noReplyToday: number;
  readyCount: number;
  queuedCount: number;
  totalCopiedAllTime: number;
  updatedAt: string | null;
};

export function localDayInZone(date = new Date(), timeZone?: string): string {
  try {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(date);
    const y = parts.find((p) => p.type === "year")?.value;
    const m = parts.find((p) => p.type === "month")?.value;
    const d = parts.find((p) => p.type === "day")?.value;
    if (y && m && d) return `${y}-${m}-${d}`;
  } catch {
    // Fall back to local system timezone
  }
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function emptyStats(day: string): XDrafterTodayStats {
  return {
    day,
    capturedToday: 0,
    dailyCap: 25,
    draftedToday: 0,
    copiedToday: 0,
    noReplyToday: 0,
    readyCount: 0,
    queuedCount: 0,
    totalCopiedAllTime: 0,
    updatedAt: null,
  };
}

function clampInt(val: unknown, min: number, max: number, fallback: number): number {
  const n = Math.round(Number(val));
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

export async function loadXDrafterStats(timeZone?: string, now = new Date()): Promise<XDrafterTodayStats> {
  const today = localDayInZone(now, timeZone);
  const row = await prisma.setting
    .findUnique({ where: { key: X_DRAFTER_STATS_KEY }, select: { value: true } })
    .catch(() => null);

  if (!row?.value) return emptyStats(today);

  try {
    const parsed = JSON.parse(row.value) as Partial<XDrafterTodayStats>;
    const sameDay = parsed.day === today;
    return {
      day: today,
      capturedToday: sameDay ? clampInt(parsed.capturedToday, 0, 500, 0) : 0,
      dailyCap: clampInt(parsed.dailyCap, 5, 50, 25),
      draftedToday: sameDay ? clampInt(parsed.draftedToday, 0, 500, 0) : 0,
      copiedToday: sameDay ? clampInt(parsed.copiedToday, 0, 500, 0) : 0,
      noReplyToday: sameDay ? clampInt(parsed.noReplyToday, 0, 500, 0) : 0,
      readyCount: clampInt(parsed.readyCount, 0, 5_000, 0),
      queuedCount: clampInt(parsed.queuedCount, 0, 5_000, 0),
      totalCopiedAllTime: clampInt(parsed.totalCopiedAllTime, 0, 1_000_000, 0),
      updatedAt: typeof parsed.updatedAt === "string" ? parsed.updatedAt : null,
    };
  } catch {
    return emptyStats(today);
  }
}

export async function saveXDrafterStats(input: {
  day: string;
  capturedToday: number;
  dailyCap: number;
  draftedToday: number;
  copiedToday: number;
  noReplyToday: number;
  readyCount: number;
  queuedCount: number;
  totalCopiedAllTime: number;
}): Promise<XDrafterTodayStats> {
  const normalized: XDrafterTodayStats = {
    day: input.day,
    capturedToday: clampInt(input.capturedToday, 0, 500, 0),
    dailyCap: clampInt(input.dailyCap, 5, 50, 25),
    draftedToday: clampInt(input.draftedToday, 0, 500, 0),
    copiedToday: clampInt(input.copiedToday, 0, 500, 0),
    noReplyToday: clampInt(input.noReplyToday, 0, 500, 0),
    readyCount: clampInt(input.readyCount, 0, 5_000, 0),
    queuedCount: clampInt(input.queuedCount, 0, 5_000, 0),
    totalCopiedAllTime: clampInt(input.totalCopiedAllTime, 0, 1_000_000, 0),
    updatedAt: new Date().toISOString(),
  };

  await prisma.setting.upsert({
    where: { key: X_DRAFTER_STATS_KEY },
    create: { key: X_DRAFTER_STATS_KEY, value: JSON.stringify(normalized) },
    update: { value: JSON.stringify(normalized) },
  });

  return normalized;
}
