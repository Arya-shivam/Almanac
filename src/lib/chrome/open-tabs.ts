import "server-only";

import { copyFile, mkdtemp, readdir, readFile, rm, stat } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { defaultChromeHistoryPath, normalizeDomain } from "@/lib/learning/chrome-history";
import { prisma } from "@/lib/prisma";
import { loadSettings } from "@/lib/settings-data";

export type ChromeTabCategory = "job" | "study" | "other";

export type OpenChromeTab = {
  id: string;
  url: string;
  title: string;
  domain: string;
  category: ChromeTabCategory;
  /** First time Almanac observed this tab open (or Chrome's lastActiveTime if earlier). */
  firstSeenAt: string;
  /** Last time this tab was seen open in a Chrome Sessions snapshot. */
  lastSeenAt: string;
  /** Approximate hours the tab has been sitting open. */
  openHours: number;
  /** True when a job tab has been open >= staleThresholdHours (default 4h). */
  isStale: boolean;
  /** Optional hint on why it matched (e.g. "Greenhouse", "Study vault", "YouTube"). */
  sourceHint: string;
};

export type ChromeTabsSnapshot = {
  scannedAt: string;
  available: boolean;
  sessionFile: string | null;
  totalOpenTabs: number;
  staleJobTabs: OpenChromeTab[];
  jobTabs: OpenChromeTab[];
  studyTabs: OpenChromeTab[];
  error?: string;
};

export const CHROME_TABS_SNAPSHOT_KEY = "automation.chromeTabsSnapshot";
export const CHROME_TAB_FIRST_SEEN_KEY = "automation.chromeTabFirstSeen";
export const CHROME_DISMISSED_TABS_KEY = "automation.dismissedChromeTabs";
export const DEFAULT_STALE_JOB_TAB_HOURS = 4;

// Chromium SNSS command IDs (components/sessions/core/session_service_commands.cc)
const CMD_SET_TAB_WINDOW = 0;
const CMD_UPDATE_TAB_NAVIGATION = 6;
const CMD_SET_SELECTED_NAVIGATION_INDEX = 7;
const CMD_TAB_CLOSED = 16;
const CMD_WINDOW_CLOSED = 17;
const CMD_SET_LAST_ACTIVE_TIME = 21;

const CHROME_EPOCH_DIFF_US = BigInt("11644473600000000");
const THOUSAND_BIGINT = BigInt(1000);

function chromeUsToDate(rawUs: bigint): Date | null {
  if (rawUs <= CHROME_EPOCH_DIFF_US) return null;
  const unixMs = Number((rawUs - CHROME_EPOCH_DIFF_US) / THOUSAND_BIGINT);
  if (!Number.isFinite(unixMs) || unixMs < 1_577_836_800_000 || unixMs > Date.now() + 86_400_000) {
    return null;
  }
  return new Date(unixMs);
}

function align4(offset: number): number {
  return (offset + 3) & ~3;
}

type RawSnssTab = {
  tabId: number;
  windowId: number | null;
  selectedIndex: number;
  navigations: Map<number, { url: string; title: string }>;
  lastActiveAt: Date | null;
  closed: boolean;
};

/**
 * Pure binary parser for Chromium SNSS `Session_*` files.
 * Replays tab navigations, active index changes, last-active timestamps, and
 * tab/window closures to reconstruct the currently open tabs cleanly.
 */
export function parseSnssSessionBuffer(buf: Buffer): Array<{
  url: string;
  title: string;
  lastActiveAt: Date | null;
}> {
  if (buf.length < 8) return [];
  if (buf.toString("ascii", 0, 4) !== "SNSS") return [];

  const tabs = new Map<number, RawSnssTab>();
  const closedWindows = new Set<number>();

  const ensureTab = (tabId: number): RawSnssTab => {
    let tab = tabs.get(tabId);
    if (!tab) {
      tab = {
        tabId,
        windowId: null,
        selectedIndex: -1,
        navigations: new Map(),
        lastActiveAt: null,
        closed: false,
      };
      tabs.set(tabId, tab);
    }
    return tab;
  };

  let offset = 8; // 4-byte "SNSS" + 4-byte version
  while (offset + 2 <= buf.length) {
    const commandSize = buf.readUInt16LE(offset);
    offset += 2;
    if (commandSize === 0 || offset + commandSize > buf.length) break;

    const commandId = buf.readUInt8(offset);
    const payloadStart = offset + 1;
    const payloadEnd = offset + commandSize;
    offset = payloadEnd;

    const payloadLen = payloadEnd - payloadStart;
    if (payloadLen <= 0) continue;

    if (commandId === CMD_SET_TAB_WINDOW && payloadLen >= 8) {
      const windowId = buf.readInt32LE(payloadStart);
      const tabId = buf.readInt32LE(payloadStart + 4);
      const tab = ensureTab(tabId);
      tab.windowId = windowId;
      tab.closed = false;
    } else if (commandId === CMD_SET_SELECTED_NAVIGATION_INDEX && payloadLen >= 8) {
      const tabId = buf.readInt32LE(payloadStart);
      const index = buf.readInt32LE(payloadStart + 4);
      ensureTab(tabId).selectedIndex = index;
    } else if (commandId === CMD_TAB_CLOSED && payloadLen >= 4) {
      const tabId = buf.readInt32LE(payloadStart);
      ensureTab(tabId).closed = true;
    } else if (commandId === CMD_WINDOW_CLOSED && payloadLen >= 4) {
      const windowId = buf.readInt32LE(payloadStart);
      closedWindows.add(windowId);
    } else if (commandId === CMD_SET_LAST_ACTIVE_TIME && payloadLen >= 16) {
      // Struct: int32 tab_id, int32 index/padding, int64 last_active_time (microseconds since 1601)
      const tabId = buf.readInt32LE(payloadStart);
      const rawUs = buf.readBigInt64LE(payloadStart + 8);
      const dt = chromeUsToDate(rawUs);
      if (dt) ensureTab(tabId).lastActiveAt = dt;
    } else if (commandId === CMD_UPDATE_TAB_NAVIGATION && payloadLen >= 16) {
      // Pickle format: uint32 pickleSize, int32 tabId, int32 index, string url, string16 title
      let p = payloadStart;
      const pickleSize = buf.readUInt32LE(p);
      p += 4;
      const pickleStart = p;
      const pickleEnd = Math.min(payloadEnd, pickleStart + pickleSize);
      if (p + 12 > pickleEnd) continue;

      const tabId = buf.readInt32LE(p);
      p += 4;
      const navIndex = buf.readInt32LE(p);
      p += 4;

      // URL (UTF-8 / ASCII length-prefixed, 4-byte aligned relative to pickleStart)
      const urlLen = buf.readUInt32LE(p);
      p += 4;
      if (urlLen > 8192 || p + urlLen > pickleEnd) continue;
      const url = buf.toString("utf8", p, p + urlLen);
      p = pickleStart + align4(p - pickleStart + urlLen);

      // Title (UTF-16LE char count length-prefixed, 4-byte aligned)
      let title = "";
      if (p + 4 <= pickleEnd) {
        const titleChars = buf.readUInt32LE(p);
        p += 4;
        const titleBytes = titleChars * 2;
        if (titleChars <= 2048 && p + titleBytes <= pickleEnd) {
          title = buf.toString("utf16le", p, p + titleBytes).trim();
        }
      }

      if (/^https?:\/\//i.test(url)) {
        const tab = ensureTab(tabId);
        tab.navigations.set(navIndex, { url, title });
        if (tab.selectedIndex < 0 || navIndex >= tab.selectedIndex) {
          tab.selectedIndex = navIndex;
        }
        tab.closed = false;
      }
    }
  }

  // Deduplicate by normalized URL keeping the oldest known active timestamp
  const deduped = new Map<string, { url: string; title: string; lastActiveAt: Date | null }>();
  for (const tab of tabs.values()) {
    if (tab.closed) continue;
    if (tab.windowId !== null && closedWindows.has(tab.windowId)) continue;
    if (tab.navigations.size === 0) continue;

    const nav =
      tab.navigations.get(tab.selectedIndex) ??
      [...tab.navigations.entries()].sort((a, b) => b[0] - a[0])[0]?.[1];
    if (!nav || !/^https?:\/\//i.test(nav.url)) continue;

    const cleanUrl = nav.url.trim();
    const existing = deduped.get(cleanUrl);
    if (!existing) {
      deduped.set(cleanUrl, {
        url: cleanUrl,
        title: nav.title || cleanUrl,
        lastActiveAt: tab.lastActiveAt,
      });
    } else if (
      tab.lastActiveAt &&
      (!existing.lastActiveAt || tab.lastActiveAt < existing.lastActiveAt)
    ) {
      existing.lastActiveAt = tab.lastActiveAt;
    }
  }

  return [...deduped.values()];
}

const JOB_ATS_HOSTS: Array<[RegExp, string]> = [
  [/greenhouse\.io$/i, "Greenhouse"],
  [/lever\.co$/i, "Lever"],
  [/ashbyhq\.com$/i, "Ashby"],
  [/myworkdayjobs\.com$/i, "Workday"],
  [/smartrecruiters\.com$/i, "SmartRecruiters"],
  [/icims\.com$/i, "iCIMS"],
  [/bamboohr\.com$/i, "BambooHR"],
  [/jobvite\.com$/i, "Jobvite"],
  [/rippling\.com$/i, "Rippling"],
  [/workatastartup\.com$/i, "YC Jobs"],
  [/wellfound\.com$/i, "Wellfound"],
  [/angel\.co$/i, "Wellfound"],
  [/instahyre\.com$/i, "Instahyre"],
  [/naukri\.com$/i, "Naukri"],
  [/internshala\.com$/i, "Internshala"],
  [/indeed\./i, "Indeed"],
  [/glassdoor\./i, "Glassdoor"],
  [/levels\.fyi$/i, "Levels.fyi"],
  [/cutshort\.io$/i, "Cutshort"],
  [/himalayas\.app$/i, "Himalayas"],
  [/remoteok\.com$/i, "RemoteOK"],
  [/weworkremotely\.com$/i, "We Work Remotely"],
];

const JOB_URL_PATH_PATTERN =
  /(\/jobs\/|\/careers\/|\/apply\b|\/application\b|\/open-roles|\/positions\/|\/hiring\b|linkedin\.com\/jobs)/i;

const JOB_TITLE_PATTERN =
  /\b(apply for|job application|careers at|hiring|software engineer|backend engineer|frontend engineer|full[- ]?stack|sde|staff engineer|principal engineer|open role|submit application)\b/i;

const STUDY_HOSTS: Array<[RegExp, string]> = [
  [/youtube\.com$/i, "YouTube"],
  [/youtu\.be$/i, "YouTube"],
  [/github\.com$/i, "GitHub"],
  [/developer\.mozilla\.org$/i, "MDN Docs"],
  [/leetcode\.com$/i, "LeetCode"],
  [/takeuforward\.org$/i, "TakeUForward"],
  [/neetcode\.io$/i, "NeetCode"],
  [/roadmap\.sh$/i, "roadmap.sh"],
  [/gobyexample\.com$/i, "Go by Example"],
  [/go\.dev$/i, "Go Docs"],
  [/react\.dev$/i, "React Docs"],
  [/nextjs\.org$/i, "Next.js Docs"],
  [/typescriptlang\.org$/i, "TypeScript Docs"],
  [/rust-lang\.org$/i, "Rust Docs"],
  [/kubernetes\.io$/i, "Kubernetes Docs"],
  [/postgresql\.org$/i, "PostgreSQL Docs"],
  [/arxiv\.org$/i, "arXiv"],
  [/coursera\.org$/i, "Coursera"],
  [/udemy\.com$/i, "Udemy"],
  [/educative\.io$/i, "Educative"],
  [/medium\.com$/i, "Medium"],
  [/substack\.com$/i, "Substack"],
  [/dev\.to$/i, "DEV"],
  [/stackoverflow\.com$/i, "Stack Overflow"],
  [/docs\./i, "Documentation"],
];

const STUDY_TITLE_PATTERN =
  /\b(tutorial|course|guide|guides|documentation|docs|system design|algorithm|dsa|golang|rust|typescript|kubernetes|docker|postgres|interview prep|study notes|tech interviews|fundamentals|linux|devops|lecture|roadmap|deep dive|architecture)\b/i;

const IGNORED_HOSTS = new Set([
  "localhost",
  "127.0.0.1",
  "newtab",
  "extensions",
  "mail.google.com",
  "calendar.google.com",
  "meet.google.com",
  "web.whatsapp.com",
  "discord.com",
  "slack.com",
  "netflix.com",
  "spotify.com",
  "primevideo.com",
  "hotstar.com",
  "instagram.com",
]);

/** Classifies an open Chrome tab into `job`, `study`, or `other`. */
export function classifyChromeTab(
  url: string,
  title: string,
  vaultDomains: Set<string>,
): { category: ChromeTabCategory; sourceHint: string } {
  const domain = normalizeDomain(url);
  if (!domain || IGNORED_HOSTS.has(domain) || /^\d+\.\d+\.\d+\.\d+$/.test(domain)) {
    return { category: "other", sourceHint: "" };
  }

  // 1. Job ATS portals & explicit job/career application URLs win first
  for (const [pattern, label] of JOB_ATS_HOSTS) {
    if (pattern.test(domain)) {
      return { category: "job", sourceHint: label };
    }
  }
  if (JOB_URL_PATH_PATTERN.test(url)) {
    return { category: "job", sourceHint: domain };
  }
  if (
    JOB_TITLE_PATTERN.test(title) &&
    !domain.includes("youtube.com") &&
    !domain.includes("github.com")
  ) {
    return { category: "job", sourceHint: domain };
  }

  // 2. Learning Vault sites + curated study domains stay open cleanly (never nagged)
  for (const vault of vaultDomains) {
    if (domain === vault || domain.endsWith(`.${vault}`)) {
      return { category: "study", sourceHint: "Learning vault" };
    }
  }
  for (const [pattern, label] of STUDY_HOSTS) {
    if (pattern.test(domain)) {
      if (domain.includes("youtube.com") && !STUDY_TITLE_PATTERN.test(title)) {
        return { category: "other", sourceHint: "" };
      }
      return { category: "study", sourceHint: label };
    }
  }
  if (STUDY_TITLE_PATTERN.test(title)) {
    return { category: "study", sourceHint: domain };
  }

  return { category: "other", sourceHint: "" };
}

/**
 * Returns non-empty SNSS `Session_*` (then `Tabs_*`) files sorted newest-first.
 * On Windows Chrome holds an exclusive lock (`EBUSY`) on the single newest active
 * `Session_*` file while keeping the previous flushed `Session_*` snapshot readable.
 */
async function findSessionFileCandidates(historyPath: string): Promise<string[]> {
  const profileDir = path.dirname(historyPath);
  const sessionsDir = path.join(profileDir, "Sessions");
  let entries: string[];
  try {
    entries = await readdir(/*turbopackIgnore: true*/ sessionsDir);
  } catch {
    return [];
  }

  const candidates: Array<{ fullPath: string; isSession: boolean; mtimeMs: number; size: number }> = [];
  for (const name of entries) {
    const isSession = name.startsWith("Session_");
    const isTabs = name.startsWith("Tabs_");
    if (!isSession && !isTabs) continue;
    const fullPath = path.join(sessionsDir, name);
    try {
      const info = await stat(/*turbopackIgnore: true*/ fullPath);
      if (info.size > 16) {
        candidates.push({ fullPath, isSession, mtimeMs: info.mtimeMs, size: info.size });
      }
    } catch {
      // Skip locked or vanishing temp files
    }
  }

  // Prefer newest non-empty Session_* (contains active tabs + window/tab closures); fallback to Tabs_*
  candidates.sort((a, b) => {
    if (a.isSession !== b.isSession) return a.isSession ? -1 : 1;
    return b.mtimeMs - a.mtimeMs;
  });
  return candidates.map((c) => c.fullPath);
}

async function readSettingJson<T>(key: string, fallback: T): Promise<T> {
  const row = await prisma.setting.findUnique({ where: { key } });
  if (!row?.value) return fallback;
  try {
    return JSON.parse(row.value) as T;
  } catch {
    return fallback;
  }
}

async function writeSettingJson(key: string, value: unknown): Promise<void> {
  await prisma.setting.upsert({
    where: { key },
    create: { key, value: JSON.stringify(value) },
    update: { value: JSON.stringify(value) },
  });
}

function tabIdForUrl(url: string): string {
  // Deterministic compact key for deduping & dismissing open tabs
  let hash = 2166136261;
  for (let i = 0; i < url.length; i++) {
    hash ^= url.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return `tab-${(hash >>> 0).toString(36)}`;
}

/**
 * Zero-install local Chrome open-tabs scanner:
 * Safely copies the newest non-empty SNSS session file from the user's Chrome profile,
 * tracks how long each open tab has been sitting open, flags stale job tabs (>= 4h),
 * and quietly groups active study tabs for the Learning hub without nagging.
 */
export async function scanChromeOpenTabs({
  staleThresholdHours = DEFAULT_STALE_JOB_TAB_HOURS,
}: {
  staleThresholdHours?: number;
} = {}): Promise<ChromeTabsSnapshot> {
  const now = new Date();
  const nowIso = now.toISOString();

  const [settings, vaultResources, existingApps, firstSeenMap, dismissedUrls] = await Promise.all([
    loadSettings(),
    prisma.learningResource.findMany({ select: { domain: true } }),
    prisma.application.findMany({
      where: { archivedAt: null, postingUrl: { not: "" } },
      select: { postingUrl: true },
    }),
    readSettingJson<Record<string, string>>(CHROME_TAB_FIRST_SEEN_KEY, {}),
    readSettingJson<string[]>(CHROME_DISMISSED_TABS_KEY, []),
  ]);

  const historyPath = settings.chromeHistoryPath?.trim() || defaultChromeHistoryPath();
  const candidates = await findSessionFileCandidates(historyPath);

  if (candidates.length === 0) {
    const empty: ChromeTabsSnapshot = {
      scannedAt: nowIso,
      available: false,
      sessionFile: null,
      totalOpenTabs: 0,
      staleJobTabs: [],
      jobTabs: [],
      studyTabs: [],
      error: "No active Chrome session file found for the selected profile.",
    };
    await writeSettingJson(CHROME_TABS_SNAPSHOT_KEY, empty);
    return empty;
  }

  let tmpDir: string | null = null;
  let sessionFile: string | null = null;
  let parsedTabs: Array<{ url: string; title: string; lastActiveAt: Date | null }> = [];
  let lastError: string | null = null;
  try {
    tmpDir = await mkdtemp(path.join(os.tmpdir(), "almanac-chrome-tabs-"));
    for (let i = 0; i < candidates.length; i++) {
      const candidate = candidates[i]!;
      try {
        const copyPath = path.join(tmpDir, `session-${i}.snss`);
        await copyFile(/*turbopackIgnore: true*/ candidate, copyPath);
        const buffer = await readFile(copyPath);
        const tabs = parseSnssSessionBuffer(buffer);
        if (tabs.length > 0) {
          sessionFile = candidate;
          parsedTabs = tabs;
          lastError = null;
          break;
        }
      } catch (err) {
        // On Windows Chrome locks its newest active Session_* file with EBUSY; fall through to the next snapshot.
        lastError = err instanceof Error ? err.message : "Could not read Chrome session file.";
      }
    }
  } finally {
    if (tmpDir) await rm(tmpDir, { recursive: true, force: true }).catch(() => {});
  }

  if (!sessionFile) {
    const snapshot: ChromeTabsSnapshot = {
      scannedAt: nowIso,
      available: false,
      sessionFile: candidates[0] ?? null,
      totalOpenTabs: 0,
      staleJobTabs: [],
      jobTabs: [],
      studyTabs: [],
      error: lastError ?? "Could not read any Chrome session file.",
    };
    await writeSettingJson(CHROME_TABS_SNAPSHOT_KEY, snapshot);
    return snapshot;
  }

  const vaultDomains = new Set(
    vaultResources.map((r) => normalizeDomain(r.domain)).filter(Boolean),
  );
  const appliedUrls = new Set(
    existingApps.map((a) => a.postingUrl.trim().toLowerCase().replace(/\/+$/, "")),
  );
  const dismissedSet = new Set(dismissedUrls);

  const nextFirstSeen: Record<string, string> = {};
  const jobTabs: OpenChromeTab[] = [];
  const studyTabs: OpenChromeTab[] = [];

  for (const raw of parsedTabs) {
    const normalizedUrl = raw.url.trim().toLowerCase().replace(/\/+$/, "");
    const { category, sourceHint } = classifyChromeTab(raw.url, raw.title, vaultDomains);
    if (category === "other") continue;

    // Remember earliest timestamp we saw this tab open (preferring persisted firstSeen, or Chrome's lastActiveAt)
    const prevFirstIso = firstSeenMap[raw.url];
    let firstSeenMs = prevFirstIso ? Date.parse(prevFirstIso) : NaN;
    if (!Number.isFinite(firstSeenMs)) {
      firstSeenMs = raw.lastActiveAt ? raw.lastActiveAt.getTime() : now.getTime();
    } else if (raw.lastActiveAt && raw.lastActiveAt.getTime() < firstSeenMs) {
      firstSeenMs = raw.lastActiveAt.getTime();
    }
    const firstSeenIso = new Date(firstSeenMs).toISOString();
    nextFirstSeen[raw.url] = firstSeenIso;

    const openHours = Math.max(0, Math.round(((now.getTime() - firstSeenMs) / 3_600_000) * 10) / 10);
    const alreadyInPipeline = appliedUrls.has(normalizedUrl);
    const isDismissed = dismissedSet.has(raw.url);

    const item: OpenChromeTab = {
      id: tabIdForUrl(raw.url),
      url: raw.url,
      title: raw.title.trim() || normalizeDomain(raw.url),
      domain: normalizeDomain(raw.url),
      category,
      firstSeenAt: firstSeenIso,
      lastSeenAt: nowIso,
      openHours,
      isStale:
        category === "job" &&
        !alreadyInPipeline &&
        !isDismissed &&
        openHours >= staleThresholdHours,
      sourceHint,
    };

    if (category === "job" && !alreadyInPipeline && !isDismissed) {
      jobTabs.push(item);
    } else if (category === "study") {
      studyTabs.push(item);
    }
  }

  jobTabs.sort((a, b) => b.openHours - a.openHours);
  studyTabs.sort((a, b) => b.openHours - a.openHours);

  const snapshot: ChromeTabsSnapshot = {
    scannedAt: nowIso,
    available: true,
    sessionFile,
    totalOpenTabs: parsedTabs.length,
    staleJobTabs: jobTabs.filter((t) => t.isStale),
    jobTabs: jobTabs.slice(0, 20),
    studyTabs: studyTabs.slice(0, 25),
  };

  await Promise.all([
    writeSettingJson(CHROME_TAB_FIRST_SEEN_KEY, nextFirstSeen),
    writeSettingJson(CHROME_TABS_SNAPSHOT_KEY, snapshot),
  ]);

  return snapshot;
}

/** Reads the latest cached Chrome open-tabs snapshot from Settings. */
export async function loadChromeTabsSnapshot(): Promise<ChromeTabsSnapshot | null> {
  return readSettingJson<ChromeTabsSnapshot | null>(CHROME_TABS_SNAPSHOT_KEY, null);
}

/** Dismisses a job tab URL so Almanac stops nudging about it. */
export async function dismissChromeJobTab(url: string): Promise<void> {
  const existing = await readSettingJson<string[]>(CHROME_DISMISSED_TABS_KEY, []);
  if (!existing.includes(url)) {
    const next = [...existing.slice(-200), url];
    await writeSettingJson(CHROME_DISMISSED_TABS_KEY, next);
  }
  const snap = await loadChromeTabsSnapshot();
  if (snap) {
    snap.jobTabs = snap.jobTabs.filter((t) => t.url !== url);
    snap.staleJobTabs = snap.staleJobTabs.filter((t) => t.url !== url);
    await writeSettingJson(CHROME_TABS_SNAPSHOT_KEY, snap);
  }
}
