import "server-only";

import { prisma } from "@/lib/prisma";

export type DismissScope = "needs_you" | "prep_packs" | "jobs" | "founder_radar" | "jobs_seen";

const MAX_ITEMS = 500;

function settingKey(scope: DismissScope): string {
  return `ui.dismissed.${scope}`;
}

/** Loads the set of dismissed/seen keys for a given UI scope from the Setting table. */
export async function loadDismissedKeys(scope: DismissScope): Promise<Set<string>> {
  const row = await prisma.setting.findUnique({ where: { key: settingKey(scope) }, select: { value: true } }).catch(() => null);
  if (!row?.value) return new Set();
  try {
    const parsed = JSON.parse(row.value);
    if (!Array.isArray(parsed)) return new Set();
    return new Set(parsed.filter((v): v is string => typeof v === "string" && v.length > 0));
  } catch {
    return new Set();
  }
}

/** Persists one or more keys into a scope's dismissed/seen list (bounded to the newest 500 keys). */
export async function addDismissedKeys(scope: DismissScope, keys: readonly string[]): Promise<void> {
  const clean = keys.map((k) => k.trim()).filter(Boolean);
  if (clean.length === 0) return;
  const current = await loadDismissedKeys(scope);
  for (const k of clean) current.add(k);
  const list = [...current].slice(-MAX_ITEMS);
  await prisma.setting.upsert({
    where: { key: settingKey(scope) },
    create: { key: settingKey(scope), value: JSON.stringify(list) },
    update: { value: JSON.stringify(list) },
  });
}

/** Clears all dismissed keys for a scope (used by "Restore dismissed"). */
export async function clearDismissedKeys(scope: DismissScope): Promise<void> {
  await prisma.setting.deleteMany({ where: { key: settingKey(scope) } }).catch(() => {});
}
