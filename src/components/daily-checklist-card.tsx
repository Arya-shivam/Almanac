"use client";

import {
  RiAddLine,
  RiArrowDownSLine,
  RiArrowLeftSLine,
  RiArrowRightSLine,
  RiArrowUpSLine,
  RiBookOpenLine,
  RiBriefcase4Line,
  RiCalendarLine,
  RiCheckLine,
  RiCodeSSlashLine,
  RiDeleteBinLine,
  RiFireFill,
  RiFlowChart,
  RiHammerLine,
  RiRefreshLine,
  RiSettings3Line,
  RiSubtractLine,
  RiTargetLine,
  RiTrophyLine,
} from "@remixicon/react";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState, useTransition } from "react";

import { Chip, type ChipColor } from "@/components/base/badges/chip";
import { Button } from "@/components/base/buttons/button";
import { Checkbox } from "@/components/base/checkbox/checkbox";
import { ProgressBar } from "@/components/base/progress/progress";
import { toastResult } from "@/components/toast";
import { Input } from "@/components/ui/input";
import type { DailyChecklistCategory, DailyChecklistSnapshot, MilestoneCadence } from "@/lib/daily-checklist";
import {
  addChecklistItemAction,
  applyChecklistTemplateAction,
  removeChecklistItemAction,
  restartSprintAction,
  setMilestoneChecklistCountAction,
  setWeeklyChecklistCountAction,
  toggleDailyChecklistItemAction,
} from "@/lib/daily-checklist-actions";
import { cx } from "@/utils/cx";

const CATEGORY_META: Record<
  DailyChecklistCategory,
  { icon: typeof RiCodeSSlashLine; chipColor: ChipColor }
> = {
  dsa: { icon: RiCodeSSlashLine, chipColor: "blue" },
  design: { icon: RiFlowChart, chipColor: "purple" },
  project: { icon: RiHammerLine, chipColor: "orange" },
  jobs: { icon: RiBriefcase4Line, chipColor: "cyan" },
  reading: { icon: RiBookOpenLine, chipColor: "soft" },
  custom: { icon: RiTargetLine, chipColor: "soft" },
};

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

function parseMonthStart(dayKey: string): { year: number; month: number } {
  const [y, m] = dayKey.split("-").map(Number);
  return { year: y || 2026, month: m || 1 };
}

function shiftMonth(year: number, month: number, delta: number): { year: number; month: number } {
  const d = new Date(Date.UTC(year, month - 1 + delta, 1));
  return { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1 };
}

function formatMonthTitle(year: number, month: number): string {
  return new Intl.DateTimeFormat("en-US", { month: "long", year: "numeric", timeZone: "UTC" }).format(
    new Date(Date.UTC(year, month - 1, 1)),
  );
}

function formatReadableDay(dayKey: string): string {
  const [y, m, d] = dayKey.split("-").map(Number);
  return new Intl.DateTimeFormat("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  }).format(new Date(Date.UTC(y || 2026, (m || 1) - 1, d || 1)));
}

function buildMonthGrid(year: number, month: number): Array<{ dayKey: string; dayNum: number; inMonth: boolean }> {
  const firstOfMonth = new Date(Date.UTC(year, month - 1, 1));
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const mondayIndex = (firstOfMonth.getUTCDay() + 6) % 7; // Mon=0..Sun=6
  const cells: Array<{ dayKey: string; dayNum: number; inMonth: boolean }> = [];

  for (let i = 0; i < mondayIndex; i++) {
    const dt = new Date(Date.UTC(year, month - 1, 1 - (mondayIndex - i)));
    cells.push({ dayKey: dt.toISOString().slice(0, 10), dayNum: dt.getUTCDate(), inMonth: false });
  }
  for (let d = 1; d <= daysInMonth; d++) {
    const dt = new Date(Date.UTC(year, month - 1, d));
    cells.push({ dayKey: dt.toISOString().slice(0, 10), dayNum: d, inMonth: true });
  }
  while (cells.length % 7 !== 0) {
    const nextIdx = cells.length - mondayIndex - daysInMonth + 1;
    const dt = new Date(Date.UTC(year, month, nextIdx));
    cells.push({ dayKey: dt.toISOString().slice(0, 10), dayNum: dt.getUTCDate(), inMonth: false });
  }
  return cells;
}

/**
 * Unified Daily Grind + Go/Backend 2027 Roadmap & Interactive Progress Calendar:
 * - Deduplicated daily blocks (7.5 hrs/day), weekly habits (Mon–Sun), and monthly/quarterly milestones.
 * - Interactive calendar lets you monitor consistency across the month and click any day to view/backfill.
 */
export function DailyChecklistCard({
  initial,
  compact = false,
  defaultCalendarOpen = false,
}: {
  initial: DailyChecklistSnapshot;
  compact?: boolean;
  defaultCalendarOpen?: boolean;
}) {
  const router = useRouter();
  const [snap, setSnap] = useState<DailyChecklistSnapshot>(initial);
  const [selectedDayKey, setSelectedDayKey] = useState<string>(initial.dayKey);
  const [calendarOpen, setCalendarOpen] = useState<boolean>(defaultCalendarOpen);
  const [collapsed, setCollapsed] = useState<boolean>(false);
  const [calMonth, setCalMonth] = useState<{ year: number; month: number }>(() =>
    parseMonthStart(initial.dayKey),
  );
  const [editing, setEditing] = useState(false);

  useEffect(() => {
    try {
      if (window.localStorage.getItem("almanac:card:daily-checklist-collapsed") === "1") {
        setCollapsed(true);
      }
    } catch {
      // Ignore storage errors
    }
  }, []);

  const toggleCollapsed = () => {
    setCollapsed((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem("almanac:card:daily-checklist-collapsed", next ? "1" : "0");
      } catch {
        // Ignore
      }
      return next;
    });
  };
  const [newKind, setNewKind] = useState<"daily" | "weekly" | "monthly" | "quarterly">("daily");
  const [newTitle, setNewTitle] = useState("");
  const [newTarget, setNewTarget] = useState("1");
  const [busy, startBusy] = useTransition();

  const viewingToday = selectedDayKey === snap.dayKey;

  const selectedDoneSet = useMemo(() => {
    const ids = snap.dailyLogs[selectedDayKey] ?? (viewingToday ? snap.dailyItems.filter((i) => i.done).map((i) => i.id) : []);
    return new Set(ids);
  }, [snap.dailyLogs, snap.dailyItems, selectedDayKey, viewingToday]);

  const activeDailyItems = useMemo(
    () => snap.dailyItems.map((item) => ({ ...item, done: selectedDoneSet.has(item.id) })),
    [snap.dailyItems, selectedDoneSet],
  );

  const activeDoneCount = activeDailyItems.filter((i) => i.done).length;
  const activeHours =
    Math.round(activeDailyItems.filter((i) => i.done).reduce((sum, i) => sum + i.hours, 0) * 10) / 10;
  const activePct =
    snap.totalHours > 0
      ? Math.round((activeHours / snap.totalHours) * 100)
      : snap.totalDailyCount > 0
        ? Math.round((activeDoneCount / snap.totalDailyCount) * 100)
        : 0;
  const allActiveDone = snap.totalDailyCount > 0 && activeDoneCount >= snap.totalDailyCount;

  const monthGrid = useMemo(
    () => buildMonthGrid(calMonth.year, calMonth.month),
    [calMonth.year, calMonth.month],
  );

  const monthStats = useMemo(() => {
    const hoursById = new Map(snap.dailyItems.map((i) => [i.id, i.hours]));
    const prefix = `${calMonth.year}-${String(calMonth.month).padStart(2, "0")}-`;
    let perfectDays = 0;
    let activeDays = 0;
    let totalHoursLogged = 0;
    for (const [key, ids] of Object.entries(snap.dailyLogs)) {
      if (!key.startsWith(prefix)) continue;
      const valid = ids.filter((id) => hoursById.has(id));
      if (valid.length > 0) activeDays++;
      if (snap.totalDailyCount > 0 && valid.length >= snap.totalDailyCount) perfectDays++;
      for (const id of valid) totalHoursLogged += hoursById.get(id) ?? 0;
    }
    return {
      perfectDays,
      activeDays,
      totalHoursLogged: Math.round(totalHoursLogged * 10) / 10,
    };
  }, [snap.dailyLogs, snap.dailyItems, snap.totalDailyCount, calMonth.year, calMonth.month]);

  const toggleDaily = (itemId: string, done: boolean) => {
    const targetKey = selectedDayKey;
    // Optimistic update for snappy 1-click feel
    setSnap((prev) => {
      const nextLogs = { ...prev.dailyLogs };
      const curSet = new Set(nextLogs[targetKey] ?? []);
      if (done) curSet.add(itemId);
      else curSet.delete(itemId);
      if (curSet.size > 0) nextLogs[targetKey] = [...curSet];
      else delete nextLogs[targetKey];

      const isToday = targetKey === prev.dayKey;
      const nextDaily = isToday
        ? prev.dailyItems.map((item) => (item.id === itemId ? { ...item, done } : item))
        : prev.dailyItems;
      const completedDailyCount = nextDaily.filter((i) => i.done).length;
      const completedHours =
        Math.round(nextDaily.filter((i) => i.done).reduce((s, i) => s + i.hours, 0) * 10) / 10;
      const history7d = prev.history7d.map((pt) => {
        if (pt.dayKey !== targetKey) return pt;
        const count = curSet.size;
        return {
          ...pt,
          doneCount: count,
          complete: prev.totalDailyCount > 0 && count >= prev.totalDailyCount,
        };
      });
      return {
        ...prev,
        dailyItems: nextDaily,
        completedDailyCount,
        completedHours,
        history7d,
        dailyLogs: nextLogs,
      };
    });

    startBusy(async () => {
      const res = toastResult(
        await toggleDailyChecklistItemAction({
          itemId,
          done,
          targetDayKey: targetKey,
          dayKey: snap.dayKey,
        }),
      );
      if (res.ok && res.data) {
        setSnap(res.data);
        router.refresh();
      }
    });
  };

  const updateWeekly = (itemId: string, nextCount: number) => {
    const clamped = Math.max(0, Math.min(30, nextCount));
    setSnap((prev) => ({
      ...prev,
      weeklyItems: prev.weeklyItems.map((w) => (w.id === itemId ? { ...w, count: clamped } : w)),
    }));
    startBusy(async () => {
      const res = toastResult(
        await setWeeklyChecklistCountAction({ itemId, count: clamped, dayKey: snap.dayKey }),
      );
      if (res.ok && res.data) {
        setSnap(res.data);
        router.refresh();
      }
    });
  };

  const updateMilestone = (itemId: string, cadence: MilestoneCadence, nextCount: number) => {
    const clamped = Math.max(0, Math.min(30, nextCount));
    setSnap((prev) => ({
      ...prev,
      milestoneItems: prev.milestoneItems.map((m) => (m.id === itemId ? { ...m, count: clamped } : m)),
    }));
    startBusy(async () => {
      const res = toastResult(
        await setMilestoneChecklistCountAction({ itemId, cadence, count: clamped, dayKey: snap.dayKey }),
      );
      if (res.ok && res.data) {
        setSnap(res.data);
        router.refresh();
      }
    });
  };

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    const title = newTitle.trim();
    const val = Number(newTarget);
    if (!title || !Number.isFinite(val) || val <= 0) return;
    startBusy(async () => {
      const res = toastResult(
        await addChecklistItemAction({
          kind: newKind,
          title,
          targetValue: val,
          dayKey: snap.dayKey,
        }),
      );
      if (res.ok && res.data) {
        setSnap(res.data);
        setNewTitle("");
        setNewTarget(newKind === "daily" ? "1" : "1");
        router.refresh();
      }
    });
  };

  const handleRemove = (kind: "daily" | "weekly" | "milestone", itemId: string) => {
    startBusy(async () => {
      const res = toastResult(
        await removeChecklistItemAction({ kind, itemId, dayKey: snap.dayKey }),
      );
      if (res.ok && res.data) {
        setSnap(res.data);
        router.refresh();
      }
    });
  };

  const handleRestartSprint = () => {
    startBusy(async () => {
      const res = toastResult(await restartSprintAction({ dayKey: snap.dayKey }));
      if (res.ok && res.data) {
        setSnap(res.data);
        router.refresh();
      }
    });
  };

  const handleApplyTemplate = (template: "job_search" | "go_backend") => {
    startBusy(async () => {
      const res = toastResult(await applyChecklistTemplateAction({ template, dayKey: snap.dayKey }));
      if (res.ok && res.data) {
        setSnap(res.data);
        router.refresh();
      }
    });
  };

  const isEmpty =
    snap.dailyItems.length === 0 && snap.weeklyItems.length === 0 && snap.milestoneItems.length === 0;
  const hasGoFocus = snap.dailyItems.some((i) => /\bgo\b/i.test(i.title));

  return (
    <section
      aria-labelledby="panel-daily-checklist"
      className="neu-tray flex min-w-0 flex-col gap-3.5 rounded-2xl border border-separator-border bg-background-secondary-default p-5"
    >
      {/* Header: Title + Sprint + Streak + Calendar Toggle */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={toggleCollapsed}
            aria-expanded={!collapsed}
            aria-label={collapsed ? "Expand Daily checklist" : "Collapse Daily checklist"}
            className="grid size-6 shrink-0 place-items-center rounded-md border border-border-button-default bg-background-primary-default text-text-secondary transition-colors hover:border-border-button-hover hover:text-text-primary"
          >
            {collapsed ? (
              <RiArrowDownSLine className="size-4" aria-hidden />
            ) : (
              <RiArrowUpSLine className="size-4" aria-hidden />
            )}
          </button>
          <RiTargetLine className="size-5 shrink-0 text-text-accent" aria-hidden />
          <h2 id="panel-daily-checklist" className="text-headline-medium text-text-primary">
            Daily checklist
          </h2>
          {!isEmpty && (
            <>
              <Chip variant="caption" color="blue">
                Day {snap.sprintDay}/{snap.sprintDays}
              </Chip>
              {hasGoFocus && (
                <Chip variant="caption" color="purple">
                  {snap.masteryDay}/{snap.masteryDays}d Go
                </Chip>
              )}
              <Chip variant="caption" color={snap.streakDays > 0 ? "lime" : "soft"}>
                <span className="inline-flex items-center gap-1">
                  <RiFireFill className="size-3" aria-hidden />
                  {snap.streakDays}d streak
                </span>
              </Chip>
              {snap.totalHours > 0 && (
                <Chip variant="caption" color={allActiveDone ? "lime" : "neutral"}>
                  {activeHours}/{snap.totalHours} hrs
                </Chip>
              )}
            </>
          )}
        </div>

        <div className="flex items-center gap-2">
          {/* Last 7 days mini activity strip (click any dot to inspect/backfill!) */}
          <div className="hidden items-center gap-1 sm:flex" aria-label="Last 7 days completion">
            {snap.history7d.map((pt) => {
              const selected = pt.dayKey === selectedDayKey;
              return (
                <button
                  key={pt.dayKey}
                  type="button"
                  onClick={() => {
                    setSelectedDayKey(pt.dayKey);
                    setCalMonth(parseMonthStart(pt.dayKey));
                  }}
                  title={`${pt.dayKey}: ${pt.doneCount}/${pt.totalCount} daily goals (click to inspect)`}
                  className="flex flex-col items-center gap-0.5 rounded px-0.5 py-0.5 hover:bg-background-primary-hover"
                >
                  <span
                    className={cx(
                      "size-2.5 rounded-full border transition-colors",
                      pt.complete
                        ? "border-lime-500 bg-lime-400"
                        : pt.doneCount > 0
                          ? "border-blue-500 bg-blue-500/55"
                          : "border-separator-border bg-background-primary-default",
                      selected && "ring-2 ring-border-focus-ring",
                    )}
                  />
                  <span className="text-[9px] font-medium text-text-tertiary">{pt.label}</span>
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={() => setCalendarOpen((v) => !v)}
            aria-expanded={calendarOpen}
            className={cx(
              "inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-caption-1-medium transition-colors",
              calendarOpen
                ? "border-border-button-hover bg-background-primary-default text-text-primary"
                : "border-border-button-default bg-background-primary-default/60 text-text-secondary hover:border-border-button-hover hover:text-text-primary",
            )}
          >
            <RiCalendarLine className="size-3.5" aria-hidden />
            <span>Calendar</span>
          </button>

          <button
            type="button"
            onClick={() => setEditing((v) => !v)}
            aria-label="Customize daily checklist"
            title="Customize goals"
            className={cx(
              "inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-caption-1-medium transition-colors",
              editing
                ? "border-border-button-hover bg-background-primary-default text-text-primary"
                : "border-transparent text-text-tertiary hover:bg-background-primary-hover hover:text-text-primary",
            )}
          >
            <RiSettings3Line className="size-3.5" aria-hidden />
            <span>{editing ? "Done" : "Edit"}</span>
          </button>
        </div>
      </div>

      {/* Body (hidden when collapsed) */}
      {!collapsed && (
        <>
          {/* Selected Past Date Banner (when inspecting/backfilling a previous day via calendar) */}
          {!viewingToday && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-blue-500/30 bg-blue-500/10 px-3 py-1.5 text-caption-1-medium text-text-primary">
          <span>
            Viewing <strong>{formatReadableDay(selectedDayKey)}</strong> ({activeDoneCount}/{snap.totalDailyCount} done · {activeHours} hrs) — click boxes below to backfill
          </span>
          <button
            type="button"
            onClick={() => {
              setSelectedDayKey(snap.dayKey);
              setCalMonth(parseMonthStart(snap.dayKey));
            }}
            className="font-semibold text-text-accent hover:underline"
          >
            Back to today
          </button>
        </div>
      )}

      {/* Interactive Monthly Progress Calendar */}
      {calendarOpen && (
        <div className="neu-card flex flex-col gap-3 rounded-xl border border-border-button-default bg-background-primary-default p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setCalMonth((m) => shiftMonth(m.year, m.month, -1))}
                aria-label="Previous month"
                className="grid size-7 place-items-center rounded-lg border border-border-button-default bg-background-secondary-default text-text-secondary hover:border-border-button-hover hover:text-text-primary"
              >
                <RiArrowLeftSLine className="size-4" aria-hidden />
              </button>
              <span className="min-w-[126px] text-center text-body-2-semibold text-text-primary">
                {formatMonthTitle(calMonth.year, calMonth.month)}
              </span>
              <button
                type="button"
                onClick={() => setCalMonth((m) => shiftMonth(m.year, m.month, 1))}
                aria-label="Next month"
                className="grid size-7 place-items-center rounded-lg border border-border-button-default bg-background-secondary-default text-text-secondary hover:border-border-button-hover hover:text-text-primary"
              >
                <RiArrowRightSLine className="size-4" aria-hidden />
              </button>
              <button
                type="button"
                onClick={() => {
                  setCalMonth(parseMonthStart(snap.dayKey));
                  setSelectedDayKey(snap.dayKey);
                }}
                className="ml-1 rounded-md px-2 py-1 text-caption-1-medium text-text-accent hover:bg-background-secondary-default"
              >
                Today
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2 text-caption-1-medium text-text-secondary">
              <Chip variant="caption" color="lime">
                {monthStats.perfectDays} perfect
              </Chip>
              <Chip variant="caption" color="blue">
                {monthStats.activeDays} active
              </Chip>
              <Chip variant="caption" color="soft">
                {monthStats.totalHoursLogged} hrs logged
              </Chip>
            </div>
          </div>

          <div className="grid grid-cols-7 gap-1 text-center">
            {WEEKDAYS.map((wd) => (
              <div key={wd} className="py-0.5 text-[10px] font-semibold tracking-wide text-text-tertiary uppercase">
                {wd}
              </div>
            ))}
            {monthGrid.map((cell) => {
              const ids = snap.dailyLogs[cell.dayKey] ?? [];
              const ratio = snap.totalDailyCount > 0 ? ids.length / snap.totalDailyCount : 0;
              const isFuture = cell.dayKey > snap.dayKey;
              const isToday = cell.dayKey === snap.dayKey;
              const isSelected = cell.dayKey === selectedDayKey;
              return (
                <button
                  key={cell.dayKey}
                  type="button"
                  disabled={isFuture}
                  onClick={() => setSelectedDayKey(cell.dayKey)}
                  title={
                    isFuture
                      ? cell.dayKey
                      : `${cell.dayKey}: ${ids.length}/${snap.totalDailyCount} daily goals`
                  }
                  className={cx(
                    "relative flex h-9 flex-col items-center justify-center rounded-lg border text-caption-1-medium tabular-nums transition-colors",
                    !cell.inMonth && "opacity-35",
                    isFuture && "cursor-not-allowed opacity-30",
                    ratio >= 1
                      ? "border-lime-500/60 bg-lime-400/25 font-semibold text-text-primary"
                      : ratio >= 0.6
                        ? "border-blue-500/45 bg-blue-500/25 text-text-primary"
                        : ratio > 0
                          ? "border-blue-500/25 bg-blue-500/12 text-text-primary"
                          : "border-separator-border/70 bg-background-secondary-default/60 text-text-secondary hover:border-border-button-hover",
                    isToday && "font-bold ring-1 ring-text-accent",
                    isSelected && "ring-2 ring-border-focus-ring",
                  )}
                >
                  <span>{cell.dayNum}</span>
                  {ids.length > 0 && (
                    <span
                      className={cx(
                        "mt-0.5 size-1 rounded-full",
                        ratio >= 1 ? "bg-lime-400" : "bg-blue-400",
                      )}
                    />
                  )}
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-separator-border/60 pt-2 text-[11px] text-text-tertiary">
            <span>Click any day to inspect or backfill completed blocks.</span>
            <div className="flex items-center gap-2">
              <span className="inline-flex items-center gap-1">
                <span className="size-2.5 rounded-sm border border-separator-border bg-background-secondary-default" /> 0%
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="size-2.5 rounded-sm bg-blue-500/25" /> Partial
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="size-2.5 rounded-sm bg-lime-400/40" /> 100%
              </span>
            </div>
          </div>
        </div>
      )}

      {/* Empty state for new users — build your own goals or pick an optional template */}
      {isEmpty && !editing ? (
        <div className="neu-card flex flex-col gap-3 rounded-xl border border-dashed border-separator-border bg-background-primary-default/70 p-4">
          <div>
            <p className="text-body-2-medium text-text-primary">Set your own daily &amp; weekly goals</p>
            <p className="mt-0.5 text-caption-1-regular text-text-secondary">
              Track your daily study blocks, interview prep, or project hours — your streak and monthly calendar update automatically.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setEditing(true)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-background-button-primary-default px-3 py-1.5 text-caption-1-semibold text-white transition-colors hover:bg-background-button-primary-hover"
            >
              Create your first goal
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => handleApplyTemplate("job_search")}
              className="inline-flex items-center gap-1 rounded-lg border border-border-button-default bg-background-primary-default px-2.5 py-1.5 text-caption-1-medium text-text-secondary hover:border-border-button-hover hover:text-text-primary"
            >
              Load Job Search starter
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => handleApplyTemplate("go_backend")}
              className="inline-flex items-center gap-1 rounded-lg border border-border-button-default bg-background-primary-default px-2.5 py-1.5 text-caption-1-medium text-text-secondary hover:border-border-button-hover hover:text-text-primary"
            >
              Load Backend + DSA starter
            </button>
          </div>
        </div>
      ) : (
        <>
          {/* Daily Progress Bar */}
          {snap.totalDailyCount > 0 && (
            <ProgressBar
              aria-label="Daily checklist completion"
              value={activePct}
              showValueLabel={false}
              size="sm"
            />
          )}

          {/* Daily Blocks Grid */}
          {activeDailyItems.length > 0 && (
            <ul className={cx("grid gap-2", compact ? "grid-cols-1 sm:grid-cols-2" : "grid-cols-1 md:grid-cols-2")}>
              {activeDailyItems.map((item) => {
                const meta = CATEGORY_META[item.category] ?? CATEGORY_META.custom;
                const Icon = meta.icon;
                return (
                  <li
                    key={item.id}
                    className={cx(
                      "neu-card flex min-w-0 items-center justify-between gap-2.5 overflow-hidden rounded-xl border px-3.5 py-2.5 transition-colors",
                      item.done
                        ? "border-lime-500/35 bg-background-primary-default/75"
                        : "border-border-button-default bg-background-primary-default hover:border-border-button-hover",
                    )}
                  >
                    <div className="flex min-w-0 flex-1 items-center gap-2.5 overflow-hidden">
                      <Checkbox
                        size="sm"
                        className="min-w-0 flex-1 overflow-hidden [&>span]:min-w-0 [&>span]:flex-1 [&>span]:overflow-hidden"
                        isSelected={item.done}
                        isDisabled={busy}
                        onChange={(checked) => toggleDaily(item.id, checked)}
                        aria-label={`Mark ${item.targetLabel} ${item.title} ${item.done ? "incomplete" : "complete"}`}
                      >
                        <span className="flex min-w-0 flex-1 items-start gap-2 overflow-hidden">
                          <Icon
                            className={cx(
                              "mt-0.5 size-4 shrink-0",
                              item.done ? "text-text-tertiary" : "text-foreground-icon-secondary",
                            )}
                            aria-hidden
                          />
                          <span className="flex min-w-0 flex-1 flex-col overflow-hidden">
                            <span
                              title={item.title}
                              className={cx(
                                "truncate text-body-2-medium",
                                item.done ? "text-text-tertiary line-through" : "text-text-primary",
                              )}
                            >
                              {item.title}
                            </span>
                            {item.subtitle && (
                              <span title={item.subtitle} className="truncate text-[11px] text-text-tertiary">
                                {item.subtitle}
                              </span>
                            )}
                          </span>
                        </span>
                      </Checkbox>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      <Chip variant="caption" color={item.done ? "lime" : meta.chipColor}>
                        {item.done ? (
                          <span className="inline-flex items-center gap-0.5">
                            <RiCheckLine className="size-3" aria-hidden />
                            {item.targetLabel}
                          </span>
                        ) : (
                          item.targetLabel
                        )}
                      </Chip>
                      {editing && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handleRemove("daily", item.id)}
                          aria-label={`Remove ${item.title}`}
                          className="grid size-6 place-items-center rounded-md text-text-tertiary hover:bg-background-secondary-hover hover:text-text-error-primary"
                        >
                          <RiDeleteBinLine className="size-3.5" aria-hidden />
                        </button>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </>
      )}

      {/* Weekly Targets Strip (OA practices, Mock interviews, Go source dive, Write learnings, Sunday review) */}
      {snap.weeklyItems.length > 0 && (
        <div className="flex flex-col gap-2 border-t border-separator-border/70 pt-3">
          <div className="flex items-center justify-between gap-2 px-0.5">
            <span className="font-[family-name:var(--typeface-plex-mono)] text-[10px] font-medium tracking-[0.12em] text-text-tertiary uppercase">
              Weekly targets · {snap.weekKey}
            </span>
            <span className="text-caption-1-regular text-text-tertiary">Resets Monday</span>
          </div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {snap.weeklyItems.map((item) => {
              const reached = item.count >= item.targetCount;
              return (
                <div
                  key={item.id}
                  className={cx(
                    "neu-card flex items-center justify-between gap-2.5 rounded-xl border px-3.5 py-2",
                    reached
                      ? "border-lime-500/35 bg-background-primary-default/80"
                      : "border-border-button-default bg-background-primary-default",
                  )}
                >
                  <div className="flex min-w-0 flex-col gap-1">
                    <div className="flex items-center gap-2">
                      <span className="truncate text-body-2-medium text-text-primary">{item.title}</span>
                      <Chip variant="caption" color={reached ? "lime" : "soft"}>
                        {item.count}/{item.targetCount}
                      </Chip>
                    </div>
                    <div className="flex items-center gap-1">
                      {Array.from({ length: item.targetCount }, (_, idx) => {
                        const filled = idx < item.count;
                        return (
                          <button
                            key={idx}
                            type="button"
                            disabled={busy}
                            onClick={() => updateWeekly(item.id, filled && idx + 1 === item.count ? idx : idx + 1)}
                            aria-label={`Set ${item.title} to ${idx + 1} of ${item.targetCount}`}
                            className={cx(
                              "h-1.5 w-6 rounded-full transition-colors",
                              filled
                                ? "bg-lime-400 hover:bg-lime-300"
                                : "bg-separator-border hover:bg-border-button-hover",
                            )}
                          />
                        );
                      })}
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center gap-1">
                    <button
                      type="button"
                      disabled={busy || item.count <= 0}
                      onClick={() => updateWeekly(item.id, item.count - 1)}
                      aria-label={`Decrease ${item.title}`}
                      className="grid size-7 place-items-center rounded-lg border border-border-button-default bg-background-secondary-default text-text-secondary transition-colors hover:border-border-button-hover hover:text-text-primary disabled:opacity-40"
                    >
                      <RiSubtractLine className="size-3.5" aria-hidden />
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => updateWeekly(item.id, item.count + 1)}
                      aria-label={`Log 1 ${item.title}`}
                      className="grid size-7 place-items-center rounded-lg border border-border-button-default bg-background-secondary-default text-text-primary transition-colors hover:border-border-button-hover hover:bg-background-primary-hover disabled:opacity-40"
                    >
                      <RiAddLine className="size-3.5" aria-hidden />
                    </button>
                    {editing && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleRemove("weekly", item.id)}
                        aria-label={`Remove ${item.title}`}
                        className="ml-0.5 grid size-7 place-items-center rounded-lg text-text-tertiary hover:bg-background-secondary-hover hover:text-text-error-primary"
                      >
                        <RiDeleteBinLine className="size-3.5" aria-hidden />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Monthly & Quarterly Milestones (Backend project/mo, OSS/mo, Distributed systems project/quarter) */}
      {snap.milestoneItems.length > 0 && (
        <div className="flex flex-col gap-2 border-t border-separator-border/70 pt-3">
          <div className="flex items-center justify-between gap-2 px-0.5">
            <span className="inline-flex items-center gap-1.5 font-[family-name:var(--typeface-plex-mono)] text-[10px] font-medium tracking-[0.12em] text-text-tertiary uppercase">
              <RiTrophyLine className="size-3" aria-hidden />
              Monthly &amp; Quarterly milestones · {snap.monthKey} · {snap.quarterKey}
            </span>
          </div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            {snap.milestoneItems.map((item) => {
              const reached = item.count >= item.targetCount;
              return (
                <div
                  key={item.id}
                  className={cx(
                    "neu-card flex items-center justify-between gap-2 rounded-xl border px-3 py-2",
                    reached
                      ? "border-lime-500/35 bg-background-primary-default/80"
                      : "border-border-button-default bg-background-primary-default",
                  )}
                >
                  <div className="flex min-w-0 flex-col gap-0.5">
                    <span className="truncate text-caption-1-semibold text-text-primary">{item.title}</span>
                    <div className="flex items-center gap-1.5">
                      <Chip variant="caption" color={item.cadence === "monthly" ? "blue" : "purple"}>
                        {item.cadence === "monthly" ? "Monthly" : "Quarterly"}
                      </Chip>
                      <span className="text-[11px] font-medium text-text-secondary tabular-nums">
                        {item.count}/{item.targetCount}
                      </span>
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center gap-1">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => updateMilestone(item.id, item.cadence, reached ? 0 : item.count + 1)}
                      aria-label={`Toggle ${item.title}`}
                      className={cx(
                        "grid size-7 place-items-center rounded-lg border transition-colors",
                        reached
                          ? "border-lime-500/50 bg-lime-400/20 text-lime-700 dark:text-lime-300"
                          : "border-border-button-default bg-background-secondary-default text-text-primary hover:border-border-button-hover",
                      )}
                    >
                      {reached ? <RiCheckLine className="size-4" aria-hidden /> : <RiAddLine className="size-3.5" aria-hidden />}
                    </button>
                    {editing && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleRemove("milestone", item.id)}
                        aria-label={`Remove ${item.title}`}
                        className="grid size-6 place-items-center rounded-md text-text-tertiary hover:bg-background-secondary-hover hover:text-text-error-primary"
                      >
                        <RiDeleteBinLine className="size-3.5" aria-hidden />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Collapsible Edit / Add Custom Goal Panel */}
      {editing && (
        <form
          onSubmit={handleAdd}
          className="flex flex-col gap-2.5 rounded-xl border border-separator-border bg-background-primary-default p-3"
        >
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={newKind}
              onChange={(e) => {
                const k = e.target.value as "daily" | "weekly" | "monthly" | "quarterly";
                setNewKind(k);
                setNewTarget("1");
              }}
              aria-label="Goal cadence"
              className="h-9 rounded-lg border border-border-button-default bg-background-secondary-default px-2.5 text-body-2-regular text-text-primary focus:outline-none"
            >
              <option value="daily">Daily (hrs)</option>
              <option value="weekly">Weekly (times/wk)</option>
              <option value="monthly">Monthly milestone</option>
              <option value="quarterly">Quarterly milestone</option>
            </select>
            <Input
              aria-label="New checklist goal"
              placeholder={
                newKind === "daily"
                  ? "e.g. Profiling & benchmarking practice"
                  : newKind === "weekly"
                    ? "e.g. Cold outreach sprint"
                    : "e.g. Ship distributed KV store"
              }
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
              className="min-w-[180px] flex-1"
            />
            <Input
              aria-label={newKind === "daily" ? "Hours per day" : "Target count"}
              type="number"
              step={newKind === "daily" ? "0.5" : "1"}
              min={newKind === "daily" ? "0.5" : "1"}
              max="20"
              value={newTarget}
              onChange={(e) => setNewTarget(e.target.value)}
              className="w-[82px]"
            />
            <Button type="submit" variant="primary" size="small" leadingIcon={RiAddLine} disabled={busy || !newTitle.trim()}>
              Add
            </Button>
          </div>
          <div className="flex items-center justify-between text-caption-1-regular text-text-tertiary">
            <span>Sprint started {snap.sprintStartDate}</span>
            <button
              type="button"
              disabled={busy}
              onClick={handleRestartSprint}
              className="inline-flex items-center gap-1 font-medium text-text-secondary hover:text-text-primary"
            >
              <RiRefreshLine className="size-3" aria-hidden />
              Reset to Day 1
            </button>
          </div>
        </form>
      )}
        </>
      )}
    </section>
  );
}
