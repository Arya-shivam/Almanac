import "server-only";

import { prisma } from "@/lib/prisma";

const DAILY_CHECKLIST_SETTING_KEY = "learning.daily_checklist.v2";

export type DailyChecklistCategory = "dsa" | "design" | "project" | "jobs" | "reading" | "custom";

export type DailyChecklistItem = {
  id: string;
  title: string;
  subtitle?: string;
  targetLabel: string;
  hours: number;
  category: DailyChecklistCategory;
};

export type WeeklyChecklistItem = {
  id: string;
  title: string;
  targetCount: number;
};

export type MilestoneCadence = "monthly" | "quarterly";

export type MilestoneChecklistItem = {
  id: string;
  title: string;
  cadence: MilestoneCadence;
  targetCount: number;
};

export type DailyChecklistStore = {
  sprintStartDate: string;
  sprintDays: number;
  masteryDays: number;
  dailyItems: DailyChecklistItem[];
  weeklyItems: WeeklyChecklistItem[];
  milestoneItems: MilestoneChecklistItem[];
  /** Map of local YYYY-MM-DD -> completed dailyItem IDs (kept up to 400 days for calendar monitoring). */
  dailyLogs: Record<string, string[]>;
  /** Map of ISO week key (YYYY-Www) -> { [weeklyItemId]: count }. */
  weeklyLogs: Record<string, Record<string, number>>;
  /** Map of period key (`YYYY-MM` for monthly, `YYYY-Q#` for quarterly) -> { [milestoneId]: count }. */
  milestoneLogs: Record<string, Record<string, number>>;
};

export type DailyHistoryPoint = {
  dayKey: string;
  label: string;
  doneCount: number;
  totalCount: number;
  complete: boolean;
  isToday: boolean;
};

export type DailyChecklistSnapshot = {
  dayKey: string;
  weekKey: string;
  monthKey: string;
  quarterKey: string;
  sprintStartDate: string;
  sprintDay: number;
  sprintDays: number;
  masteryDay: number;
  masteryDays: number;
  streakDays: number;
  dailyItems: (DailyChecklistItem & { done: boolean })[];
  weeklyItems: (WeeklyChecklistItem & { count: number })[];
  milestoneItems: (MilestoneChecklistItem & { count: number; periodKey: string })[];
  completedDailyCount: number;
  totalDailyCount: number;
  completedHours: number;
  totalHours: number;
  history7d: DailyHistoryPoint[];
  /** Full dayKey -> completed dailyItem IDs map for the interactive Progress Calendar. */
  dailyLogs: Record<string, string[]>;
};

/**
 * Deduplicated Daily Grind combining the 90-day job sprint and 365-day Go + Backend mastery:
 * - LeetCode + 3-5 DSA/week merged into `2 hrs LeetCode / DSA`
 * - System Design + 1 concept/day + Linux/Networking + DB internals merged into `2 hrs System Design (HLD + LLD) & Internals`
 * - Project building + 2h Go coding/day + Profiling/Benchmarking + Deploy merged into `2 hrs Go + Backend Project building`
 */
export const DEFAULT_DAILY_ITEMS: readonly DailyChecklistItem[] = [
  {
    id: "leetcode",
    title: "LeetCode / DSA",
    subtitle: "Covers 3–5+ DSA problems/week",
    targetLabel: "2 hrs",
    hours: 2,
    category: "dsa",
  },
  {
    id: "system-design",
    title: "System Design (HLD + LLD) & Internals",
    subtitle: "1 concept/day · Linux & Networking · DB internals",
    targetLabel: "2 hrs",
    hours: 2,
    category: "design",
  },
  {
    id: "project-building",
    title: "Go + Backend Project building",
    subtitle: "2h Go coding · Profiling & Benchmarking · Deploy",
    targetLabel: "2 hrs",
    hours: 2,
    category: "project",
  },
  {
    id: "job-applications",
    title: "Job applications & outreach",
    subtitle: "Targeted ATS applies + founder cold emails",
    targetLabel: "1 hr",
    hours: 1,
    category: "jobs",
  },
  {
    id: "eng-blog",
    title: "Engineering blog",
    subtitle: "Read 1 deep engineering post/day",
    targetLabel: "30m",
    hours: 0.5,
    category: "reading",
  },
];

export const DEFAULT_WEEKLY_ITEMS: readonly WeeklyChecklistItem[] = [
  { id: "oa-practices", title: "OA practices", targetCount: 3 },
  { id: "mock-interviews", title: "Mock interviews", targetCount: 2 },
  { id: "go-source-dive", title: "Go source code deep dive", targetCount: 1 },
  { id: "write-learnings", title: "Write about what you learn", targetCount: 1 },
  { id: "sunday-review", title: "Sunday progress review", targetCount: 1 },
];

export const DEFAULT_MILESTONE_ITEMS: readonly MilestoneChecklistItem[] = [
  { id: "monthly-backend-project", title: "Ship & deploy 1 backend project", cadence: "monthly", targetCount: 1 },
  { id: "monthly-oss", title: "Open-source contribution", cadence: "monthly", targetCount: 1 },
  { id: "quarterly-dist-sys", title: "Distributed systems project", cadence: "quarterly", targetCount: 1 },
];

/** Formats `now` as `YYYY-MM-DD` in `timeZone` (falls back to UTC if invalid). */
export function localDayKey(now: Date, timeZone?: string): string {
  try {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone: timeZone || undefined,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(now);
  } catch {
    return now.toISOString().slice(0, 10);
  }
}

/** Shifts a `YYYY-MM-DD` key by `deltaDays` calendar days cleanly in UTC math. */
export function shiftDayKey(dayKey: string, deltaDays: number): string {
  const [y, m, d] = dayKey.split("-").map(Number);
  const dt = new Date(Date.UTC(y || 2026, (m || 1) - 1, (d || 1) + deltaDays));
  return dt.toISOString().slice(0, 10);
}

/** Whole calendar days from `startKey` to `endKey` (`0` when identical). */
export function diffDayKeys(startKey: string, endKey: string): number {
  const [sy, sm, sd] = startKey.split("-").map(Number);
  const [ey, em, ed] = endKey.split("-").map(Number);
  const s = Date.UTC(sy || 2026, (sm || 1) - 1, sd || 1);
  const e = Date.UTC(ey || 2026, (em || 1) - 1, ed || 1);
  return Math.round((e - s) / 86_400_000);
}

/** ISO-8601 Monday-based week key (`YYYY-Www`) derived from a `YYYY-MM-DD` local day key. */
export function isoWeekKeyFromDayKey(dayKey: string): string {
  const [y, m, d] = dayKey.split("-").map(Number);
  const dt = new Date(Date.UTC(y || 2026, (m || 1) - 1, d || 1));
  const dayNum = dt.getUTCDay() || 7; // Mon=1 .. Sun=7
  dt.setUTCDate(dt.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(dt.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((dt.getTime() - yearStart.getTime()) / 86_400_000 + 1) / 7);
  return `${dt.getUTCFullYear()}-W${String(weekNo).padStart(2, "0")}`;
}

export function monthKeyFromDayKey(dayKey: string): string {
  return dayKey.slice(0, 7); // YYYY-MM
}

export function quarterKeyFromDayKey(dayKey: string): string {
  const year = dayKey.slice(0, 4);
  const month = Number(dayKey.slice(5, 7)) || 1;
  const q = Math.floor((month - 1) / 3) + 1;
  return `${year}-Q${q}`;
}

function shortWeekdayLabel(dayKey: string): string {
  const [y, m, d] = dayKey.split("-").map(Number);
  const dt = new Date(Date.UTC(y || 2026, (m || 1) - 1, d || 1));
  return new Intl.DateTimeFormat("en-US", { weekday: "short", timeZone: "UTC" }).format(dt).slice(0, 2);
}

export function emptyDailyChecklistStore(todayKey: string): DailyChecklistStore {
  return {
    sprintStartDate: todayKey,
    sprintDays: 90,
    masteryDays: 365,
    dailyItems: [],
    weeklyItems: [],
    milestoneItems: [],
    dailyLogs: {},
    weeklyLogs: {},
    milestoneLogs: {},
  };
}

export function defaultDailyChecklistStore(todayKey: string): DailyChecklistStore {
  return {
    sprintStartDate: todayKey,
    sprintDays: 90,
    masteryDays: 365,
    dailyItems: DEFAULT_DAILY_ITEMS.map((i) => ({ ...i })),
    weeklyItems: DEFAULT_WEEKLY_ITEMS.map((i) => ({ ...i })),
    milestoneItems: DEFAULT_MILESTONE_ITEMS.map((i) => ({ ...i })),
    dailyLogs: {},
    weeklyLogs: {},
    milestoneLogs: {},
  };
}

export function jobSearchTemplateStore(todayKey: string): DailyChecklistStore {
  return {
    sprintStartDate: todayKey,
    sprintDays: 90,
    masteryDays: 365,
    dailyItems: [
      { id: "job-applications", title: "Job applications & outreach", targetLabel: "1 hr", hours: 1, category: "jobs" },
      { id: "interview-prep", title: "Interview / coding practice", targetLabel: "1 hr", hours: 1, category: "dsa" },
      { id: "project-work", title: "Portfolio / project building", targetLabel: "1 hr", hours: 1, category: "project" },
    ],
    weeklyItems: [
      { id: "mock-interviews", title: "Mock interviews", targetCount: 1 },
      { id: "weekly-review", title: "Weekly progress review", targetCount: 1 },
    ],
    milestoneItems: [
      { id: "ship-project", title: "Ship & deploy 1 project", cadence: "monthly", targetCount: 1 },
    ],
    dailyLogs: {},
    weeklyLogs: {},
    milestoneLogs: {},
  };
}

/** Pure snapshot builder (unit-tested) computing today's progress, weekly/monthly/quarterly counts, streak, and calendar logs. */
export function buildChecklistSnapshot(
  store: DailyChecklistStore,
  todayKey: string,
): DailyChecklistSnapshot {
  const weekKey = isoWeekKeyFromDayKey(todayKey);
  const monthKey = monthKeyFromDayKey(todayKey);
  const quarterKey = quarterKeyFromDayKey(todayKey);
  const validDailyIds = new Set(store.dailyItems.map((i) => i.id));
  const todayDoneSet = new Set((store.dailyLogs[todayKey] ?? []).filter((id) => validDailyIds.has(id)));
  const thisWeekCounts = store.weeklyLogs[weekKey] ?? {};

  const dailyItems = store.dailyItems.map((item) => ({
    ...item,
    done: todayDoneSet.has(item.id),
  }));
  const weeklyItems = store.weeklyItems.map((item) => ({
    ...item,
    count: Math.max(0, Math.min(item.targetCount + 10, Number(thisWeekCounts[item.id] ?? 0) || 0)),
  }));
  const milestoneItems = store.milestoneItems.map((item) => {
    const periodKey = item.cadence === "monthly" ? monthKey : quarterKey;
    const periodCounts = store.milestoneLogs[periodKey] ?? {};
    return {
      ...item,
      periodKey,
      count: Math.max(0, Math.min(item.targetCount + 10, Number(periodCounts[item.id] ?? 0) || 0)),
    };
  });

  const totalDailyCount = dailyItems.length;
  const completedDailyCount = dailyItems.filter((i) => i.done).length;
  const totalHours = Math.round(dailyItems.reduce((sum, i) => sum + i.hours, 0) * 10) / 10;
  const completedHours =
    Math.round(dailyItems.filter((i) => i.done).reduce((sum, i) => sum + i.hours, 0) * 10) / 10;

  const isDayComplete = (key: string): boolean => {
    if (totalDailyCount === 0) return false;
    const done = new Set((store.dailyLogs[key] ?? []).filter((id) => validDailyIds.has(id)));
    return done.size >= totalDailyCount;
  };

  // Streak: consecutive fully-completed days ending today (or yesterday if today is still in progress)
  let streakDays = 0;
  let cursor = isDayComplete(todayKey) ? todayKey : shiftDayKey(todayKey, -1);
  for (let i = 0; i < 400; i++) {
    if (!isDayComplete(cursor)) break;
    streakDays++;
    cursor = shiftDayKey(cursor, -1);
  }

  // Last 7 days strip (oldest -> today)
  const history7d: DailyHistoryPoint[] = [];
  for (let offset = -6; offset <= 0; offset++) {
    const key = shiftDayKey(todayKey, offset);
    const doneSet = new Set((store.dailyLogs[key] ?? []).filter((id) => validDailyIds.has(id)));
    history7d.push({
      dayKey: key,
      label: shortWeekdayLabel(key),
      doneCount: doneSet.size,
      totalCount: totalDailyCount,
      complete: totalDailyCount > 0 && doneSet.size >= totalDailyCount,
      isToday: offset === 0,
    });
  }

  const elapsed = Math.max(0, diffDayKeys(store.sprintStartDate || todayKey, todayKey)) + 1;
  const sprintDays = Math.max(1, store.sprintDays || 90);
  const masteryDays = Math.max(1, store.masteryDays || 365);
  const sprintDay = Math.max(1, Math.min(sprintDays, elapsed));
  const masteryDay = Math.max(1, Math.min(masteryDays, elapsed));

  const cleanLogs: Record<string, string[]> = {};
  for (const [k, ids] of Object.entries(store.dailyLogs)) {
    const filtered = ids.filter((id) => validDailyIds.has(id));
    if (filtered.length > 0) cleanLogs[k] = filtered;
  }

  return {
    dayKey: todayKey,
    weekKey,
    monthKey,
    quarterKey,
    sprintStartDate: store.sprintStartDate || todayKey,
    sprintDay,
    sprintDays,
    masteryDay,
    masteryDays,
    streakDays,
    dailyItems,
    weeklyItems,
    milestoneItems,
    completedDailyCount,
    totalDailyCount,
    completedHours,
    totalHours,
    history7d,
    dailyLogs: cleanLogs,
  };
}

function pruneLogs(store: DailyChecklistStore, todayKey: string): DailyChecklistStore {
  const cutoffDay = shiftDayKey(todayKey, -400);
  const dailyLogs: Record<string, string[]> = {};
  for (const [day, ids] of Object.entries(store.dailyLogs)) {
    if (day >= cutoffDay && Array.isArray(ids) && ids.length > 0) {
      dailyLogs[day] = [...new Set(ids.filter((x) => typeof x === "string"))];
    }
  }
  const weeklyEntries = Object.entries(store.weeklyLogs).sort(([a], [b]) => b.localeCompare(a)).slice(0, 60);
  const milestoneEntries = Object.entries(store.milestoneLogs).sort(([a], [b]) => b.localeCompare(a)).slice(0, 36);
  return {
    ...store,
    dailyLogs,
    weeklyLogs: Object.fromEntries(weeklyEntries),
    milestoneLogs: Object.fromEntries(milestoneEntries),
  };
}

export async function loadDailyChecklistStore(todayKey: string): Promise<DailyChecklistStore> {
  const row = await prisma.setting
    .findUnique({ where: { key: DAILY_CHECKLIST_SETTING_KEY }, select: { value: true } })
    .catch(() => null);
  if (!row?.value) {
    return emptyDailyChecklistStore(todayKey);
  }
  try {
    const parsed = JSON.parse(row.value) as Partial<DailyChecklistStore>;
    const dailyItems = Array.isArray(parsed.dailyItems) ? parsed.dailyItems : [];
    const weeklyItems = Array.isArray(parsed.weeklyItems) ? parsed.weeklyItems : [];
    const milestoneItems = Array.isArray(parsed.milestoneItems) ? parsed.milestoneItems : [];
    return {
      sprintStartDate:
        typeof parsed.sprintStartDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(parsed.sprintStartDate)
          ? parsed.sprintStartDate
          : todayKey,
      sprintDays: Number.isFinite(Number(parsed.sprintDays)) ? Math.max(7, Math.min(365, Number(parsed.sprintDays))) : 90,
      masteryDays: Number.isFinite(Number(parsed.masteryDays)) ? Math.max(30, Math.min(730, Number(parsed.masteryDays))) : 365,
      dailyItems,
      weeklyItems,
      milestoneItems,
      dailyLogs: parsed.dailyLogs && typeof parsed.dailyLogs === "object" ? parsed.dailyLogs : {},
      weeklyLogs: parsed.weeklyLogs && typeof parsed.weeklyLogs === "object" ? parsed.weeklyLogs : {},
      milestoneLogs: parsed.milestoneLogs && typeof parsed.milestoneLogs === "object" ? parsed.milestoneLogs : {},
    };
  } catch {
    return emptyDailyChecklistStore(todayKey);
  }
}

export async function saveDailyChecklistStore(store: DailyChecklistStore, todayKey: string): Promise<DailyChecklistStore> {
  const clean = pruneLogs(store, todayKey);
  await prisma.setting.upsert({
    where: { key: DAILY_CHECKLIST_SETTING_KEY },
    create: { key: DAILY_CHECKLIST_SETTING_KEY, value: JSON.stringify(clean) },
    update: { value: JSON.stringify(clean) },
  });
  return clean;
}

export async function loadDailyChecklistSnapshot(timeZone?: string, now = new Date()): Promise<DailyChecklistSnapshot> {
  const todayKey = localDayKey(now, timeZone);
  const store = await loadDailyChecklistStore(todayKey);
  return buildChecklistSnapshot(store, todayKey);
}
