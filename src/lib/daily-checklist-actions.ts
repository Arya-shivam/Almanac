"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { action } from "@/lib/action";
import {
  buildChecklistSnapshot,
  defaultDailyChecklistStore,
  isoWeekKeyFromDayKey,
  jobSearchTemplateStore,
  loadDailyChecklistStore,
  localDayKey,
  monthKeyFromDayKey,
  quarterKeyFromDayKey,
  saveDailyChecklistStore,
  type DailyChecklistCategory,
} from "@/lib/daily-checklist";
import { userTimeZone } from "@/lib/time-zone";

const refresh = () => {
  revalidatePath("/");
  revalidatePath("/learning");
};

const dayKeySchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional();

export const toggleDailyChecklistItemAction = action(
  z.strictObject({
    itemId: z.string().trim().min(1).max(80),
    done: z.boolean(),
    /** Optional calendar date (YYYY-MM-DD) being toggled — allows backfilling past days from the Calendar view. */
    targetDayKey: dayKeySchema,
    /** Today's local YYYY-MM-DD key so snapshot/streak stay anchored to today. */
    dayKey: dayKeySchema,
  }),
  async ({ itemId, done, targetDayKey, dayKey }) => {
    const tz = await userTimeZone();
    const todayKey = dayKey ?? localDayKey(new Date(), tz);
    const logKey = targetDayKey ?? todayKey;
    const store = await loadDailyChecklistStore(todayKey);
    const prev = new Set(store.dailyLogs[logKey] ?? []);
    if (done) prev.add(itemId);
    else prev.delete(itemId);
    store.dailyLogs[logKey] = [...prev];
    const saved = await saveDailyChecklistStore(store, todayKey);
    refresh();
    return buildChecklistSnapshot(saved, todayKey);
  },
);

export const setWeeklyChecklistCountAction = action(
  z.strictObject({
    itemId: z.string().trim().min(1).max(80),
    count: z.number().int().min(0).max(30),
    dayKey: dayKeySchema,
  }),
  async ({ itemId, count, dayKey }) => {
    const tz = await userTimeZone();
    const todayKey = dayKey ?? localDayKey(new Date(), tz);
    const weekKey = isoWeekKeyFromDayKey(todayKey);
    const store = await loadDailyChecklistStore(todayKey);
    const weekMap = { ...(store.weeklyLogs[weekKey] ?? {}) };
    weekMap[itemId] = count;
    store.weeklyLogs[weekKey] = weekMap;
    const saved = await saveDailyChecklistStore(store, todayKey);
    refresh();
    return buildChecklistSnapshot(saved, todayKey);
  },
);

export const setMilestoneChecklistCountAction = action(
  z.strictObject({
    itemId: z.string().trim().min(1).max(80),
    cadence: z.enum(["monthly", "quarterly"]),
    count: z.number().int().min(0).max(30),
    dayKey: dayKeySchema,
  }),
  async ({ itemId, cadence, count, dayKey }) => {
    const tz = await userTimeZone();
    const todayKey = dayKey ?? localDayKey(new Date(), tz);
    const periodKey = cadence === "monthly" ? monthKeyFromDayKey(todayKey) : quarterKeyFromDayKey(todayKey);
    const store = await loadDailyChecklistStore(todayKey);
    const map = { ...(store.milestoneLogs[periodKey] ?? {}) };
    map[itemId] = count;
    store.milestoneLogs[periodKey] = map;
    const saved = await saveDailyChecklistStore(store, todayKey);
    refresh();
    return buildChecklistSnapshot(saved, todayKey);
  },
);

export const addChecklistItemAction = action(
  z.strictObject({
    kind: z.enum(["daily", "weekly", "monthly", "quarterly"]),
    title: z.string().trim().min(1, "Enter a goal name.").max(120),
    targetValue: z.number().min(0.5).max(20),
    dayKey: dayKeySchema,
  }),
  async ({ kind, title, targetValue, dayKey }, { toast }) => {
    const tz = await userTimeZone();
    const todayKey = dayKey ?? localDayKey(new Date(), tz);
    const store = await loadDailyChecklistStore(todayKey);
    const id = `${kind}-${Date.now().toString(36)}`;

    if (kind === "daily") {
      const hours = Math.round(targetValue * 2) / 2;
      const targetLabel = hours === 0.5 ? "30m" : hours === 1 ? "1 hr" : `${hours} hrs`;
      const category: DailyChecklistCategory = /leetcode|dsa|algo/i.test(title)
        ? "dsa"
        : /design|hld|lld|arch|linux|network|db|database/i.test(title)
          ? "design"
          : /project|build|ship|code|go\b|golang/i.test(title)
            ? "project"
            : /job|apply|outreach|resume/i.test(title)
              ? "jobs"
              : /blog|read|write|book|paper/i.test(title)
                ? "reading"
                : "custom";
      store.dailyItems = [...store.dailyItems, { id, title, targetLabel, hours, category }];
      toast(`Added daily goal: ${targetLabel} ${title}`);
    } else if (kind === "weekly") {
      const targetCount = Math.max(1, Math.min(20, Math.round(targetValue)));
      store.weeklyItems = [...store.weeklyItems, { id, title, targetCount }];
      toast(`Added weekly target: ${targetCount}× ${title}/week`);
    } else {
      const targetCount = Math.max(1, Math.min(20, Math.round(targetValue)));
      store.milestoneItems = [...store.milestoneItems, { id, title, cadence: kind, targetCount }];
      toast(`Added ${kind} milestone: ${targetCount}× ${title}`);
    }

    const saved = await saveDailyChecklistStore(store, todayKey);
    refresh();
    return buildChecklistSnapshot(saved, todayKey);
  },
);

export const removeChecklistItemAction = action(
  z.strictObject({
    kind: z.enum(["daily", "weekly", "milestone"]),
    itemId: z.string().trim().min(1).max(80),
    dayKey: dayKeySchema,
  }),
  async ({ kind, itemId, dayKey }, { toast }) => {
    const tz = await userTimeZone();
    const todayKey = dayKey ?? localDayKey(new Date(), tz);
    const store = await loadDailyChecklistStore(todayKey);
    if (kind === "daily") {
      store.dailyItems = store.dailyItems.filter((i) => i.id !== itemId);
    } else if (kind === "weekly") {
      store.weeklyItems = store.weeklyItems.filter((i) => i.id !== itemId);
    } else {
      store.milestoneItems = store.milestoneItems.filter((i) => i.id !== itemId);
    }
    const saved = await saveDailyChecklistStore(store, todayKey);
    refresh();
    toast("Removed checklist item.");
    return buildChecklistSnapshot(saved, todayKey);
  },
);

export const restartSprintAction = action(
  z.strictObject({ dayKey: dayKeySchema }),
  async ({ dayKey }, { toast }) => {
    const tz = await userTimeZone();
    const todayKey = dayKey ?? localDayKey(new Date(), tz);
    const store = await loadDailyChecklistStore(todayKey);
    store.sprintStartDate = todayKey;
    const saved = await saveDailyChecklistStore(store, todayKey);
    refresh();
    toast("Sprint start reset to Day 1.");
    return buildChecklistSnapshot(saved, todayKey);
  },
);


export const applyChecklistTemplateAction = action(
  z.strictObject({
    template: z.enum(["job_search", "go_backend"]),
    dayKey: dayKeySchema,
  }),
  async ({ template, dayKey }, { toast }) => {
    const tz = await userTimeZone();
    const todayKey = dayKey ?? localDayKey(new Date(), tz);
    const nextStore =
      template === "go_backend" ? defaultDailyChecklistStore(todayKey) : jobSearchTemplateStore(todayKey);
    const saved = await saveDailyChecklistStore(nextStore, todayKey);
    refresh();
    toast(template === "go_backend" ? "Loaded Go + Backend Sprint template." : "Loaded Job Search Sprint template.");
    return buildChecklistSnapshot(saved, todayKey);
  },
);
