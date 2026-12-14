import "server-only";

import { DigestKind, WorkArea } from "@/generated/prisma/enums";
import { loadChromeTabsSnapshot } from "@/lib/chrome/open-tabs";
import { decryptGitHubToken } from "@/lib/github/oauth";
import type { RepoActivity } from "@/lib/github/sync";
import { logServerError } from "@/lib/log";
import { prisma } from "@/lib/prisma";

export const TOOLS_ARSENAL_KEY = "automation.toolsArsenal";

export type ArsenalKind = "repo" | "tool" | "idea";
export type ArsenalSource = "bookmark" | "github-star" | "chrome-tab";
export type ArsenalStatus = "saved" | "tried" | "archived";

export type ArsenalStackTag =
  | "AI / Agents"
  | "UI / Design"
  | "DevOps / Infra"
  | "Backend / Systems"
  | "CLI / DevTools"
  | "Web3 / Crypto"
  | "Ideas";

export type ArsenalItem = {
  id: string;
  kind: ArsenalKind;
  source: ArsenalSource;
  title: string;
  url: string;
  sourceUrl: string;
  repoFullName: string | null;
  description: string;
  stackTag: ArsenalStackTag;
  stars: number | null;
  language: string | null;
  topics: string[];
  pushedAt: string | null;
  authorHandle: string;
  status: ArsenalStatus;
  starredOnGitHub: boolean;
  savedAt: string;
};

export type WeekendPick = {
  item: ArsenalItem;
  reason: string;
  matchedKeywords: string[];
};

const GITHUB_REPO_RE = /https?:\/\/(?:www\.)?github\.com\/([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)/i;
const URL_RE = /https?:\/\/[^\s<>()]+/gi;
const TCO_RE = /^https?:\/\/t\.co\/[A-Za-z0-9]+$/i;
const IGNORED_GH_OWNERS = new Set([
  "topics",
  "explore",
  "trending",
  "settings",
  "notifications",
  "marketplace",
  "features",
  "orgs",
  "search",
  "login",
  "signup",
]);

/** Extracts canonical `owner/repo` from a GitHub URL if it points to a real repository. */
export function parseGitHubRepoFromUrl(url: string): string | null {
  const m = GITHUB_REPO_RE.exec(url);
  if (!m?.[1] || !m?.[2]) return null;
  const owner = m[1];
  const repo = m[2].replace(/\.git$/i, "").replace(/[.,);!?]+$/, "");
  if (IGNORED_GH_OWNERS.has(owner.toLowerCase())) return null;
  if (!repo || repo.startsWith("?")) return null;
  return `${owner}/${repo}`;
}

/** Classifies a tool/repo/idea into a clean builder stack bucket. */
export function inferStackTag(text: string, topics: string[] = [], kind: ArsenalKind = "tool"): ArsenalStackTag {
  if (kind === "idea") return "Ideas";
  const hay = `${text} ${topics.join(" ")}`.toLowerCase();
  if (/\b(ai|llm|agent|agents|mcp|rag|whisper|gemini|openai|claude|anthropic|prompt|embedding|vector|robotics|model)\b/.test(hay)) {
    return "AI / Agents";
  }
  if (/\b(ui|ux|css|tailwind|shadcn|radix|icon|icons|lucide|animation|animated|framer|motion|webgl|shader|design|figma|react|next\.?js|frontend|component)\b/.test(hay)) {
    return "UI / Design";
  }
  if (/\b(docker|kubernetes|k8s|terraform|devops|linux|nginx|cloud|aws|gcp|ci\/cd|infra|ansible|prometheus|grafana|deploy|self[- ]?host)\b/.test(hay)) {
    return "DevOps / Infra";
  }
  if (/\b(solana|ethereum|web3|blockchain|anchor|solidity|crypto|defi|smart contract)\b/.test(hay)) {
    return "Web3 / Crypto";
  }
  if (/\b(cli|terminal|shell|neovim|vim|vscode|cursor|extension|crawler|scraper|devtools|productivity|automation|sdk)\b/.test(hay)) {
    return "CLI / DevTools";
  }
  return "Backend / Systems";
}

async function expandTcoUrl(url: string): Promise<string> {
  if (!TCO_RE.test(url)) return url;
  try {
    const res = await fetch(url, {
      method: "HEAD",
      redirect: "manual",
      signal: AbortSignal.timeout(3_500),
    });
    const loc = res.headers.get("location");
    if (loc && /^https?:\/\//i.test(loc) && !/^https?:\/\/(x\.com|twitter\.com|pic\.twitter\.com)\//i.test(loc)) {
      return loc;
    }
  } catch {
    // Keep original if network/timeout
  }
  return url;
}

type GhRepoMeta = {
  full_name: string;
  html_url: string;
  description: string | null;
  stargazers_count: number;
  language: string | null;
  topics?: string[];
  pushed_at: string | null;
  homepage?: string | null;
};

async function fetchGitHubJson<T>(path: string, token?: string | null): Promise<T | null> {
  try {
    const res = await fetch(`https://api.github.com${path}`, {
      headers: {
        accept: "application/vnd.github+json",
        "user-agent": "almanac-local",
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      },
      signal: AbortSignal.timeout(8_000),
      cache: "no-store",
    });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

async function readArsenalRaw(): Promise<ArsenalItem[]> {
  const row = await prisma.setting.findUnique({ where: { key: TOOLS_ARSENAL_KEY } });
  if (!row?.value) return [];
  try {
    const parsed = JSON.parse(row.value);
    return Array.isArray(parsed) ? (parsed as ArsenalItem[]) : [];
  } catch {
    return [];
  }
}

async function writeArsenalRaw(items: ArsenalItem[]): Promise<void> {
  await prisma.setting.upsert({
    where: { key: TOOLS_ARSENAL_KEY },
    create: { key: TOOLS_ARSENAL_KEY, value: JSON.stringify(items) },
    update: { value: JSON.stringify(items) },
  });
}

async function getPersonalGitHubToken(): Promise<{ token: string; username: string } | null> {
  const accounts = await prisma.gitHubAccount.findMany({
    orderBy: [{ defaultArea: "desc" }, { createdAt: "asc" }],
  });
  const preferred =
    accounts.find((a) => a.defaultArea === WorkArea.PERSONAL) ?? accounts[0];
  if (!preferred) return null;
  try {
    return { token: decryptGitHubToken(preferred.accessTokenEnc), username: preferred.username };
  } catch {
    return null;
  }
}

function stableId(prefix: string, raw: string): string {
  let h = 2166136261;
  for (let i = 0; i < raw.length; i++) {
    h ^= raw.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return `${prefix}-${(h >>> 0).toString(36)}`;
}

function cleanBookmarkTitle(summary: string, text: string, repoFullName: string | null, url: string): string {
  if (repoFullName) return repoFullName;
  const candidate = (summary || text)
    .replace(/https?:\/\/\S+/g, "")
    .replace(/\s+/g, " ")
    .trim();
  if (candidate.length > 0) {
    return candidate.length > 76 ? `${candidate.slice(0, 73)}…` : candidate;
  }
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "Saved tool";
  }
}

/**
 * Syncs and enriches the Tools & Repos Arsenal from 3 zero-friction sources:
 * 1. X Bookmarks categorized as `tool`, `repo`, or `idea` (expanding `t.co` links & enriching GitHub repos)
 * 2. Connected GitHub account's starred repos (most recent 40)
 * 3. Open GitHub repo tabs currently sitting in Chrome
 */
export async function syncToolsAndReposArsenal(): Promise<{
  total: number;
  added: number;
  enriched: number;
  syncedStars: number;
}> {
  const [existing, bookmarks, chromeSnap, ghCred] = await Promise.all([
    readArsenalRaw(),
    prisma.xBookmark.findMany({
      where: {
        category: { in: ["tool", "repo", "idea"] },
      },
      orderBy: [{ bookmarkedAt: "desc" }, { createdAt: "desc" }],
      take: 60,
    }),
    loadChromeTabsSnapshot().catch(() => null),
    getPersonalGitHubToken(),
  ]);

  const byKey = new Map<string, ArsenalItem>();
  for (const item of existing) {
    const key = item.repoFullName ? `gh:${item.repoFullName.toLowerCase()}` : `url:${item.url.toLowerCase()}`;
    byKey.set(key, item);
  }

  let added = 0;
  let enriched = 0;
  let syncedStars = 0;
  let tcoExpansionsLeft = 10;
  let ghLookupsLeft = 12;

  // 1. X Bookmarks (`tool`, `repo`, `idea`)
  for (const bm of bookmarks) {
    const rawUrls = (bm.text.match(URL_RE) ?? []).map((u) => u.replace(/[.,);!?]+$/, ""));
    let resolvedUrl = bm.url;
    let repoFullName: string | null = null;

    for (const candidate of rawUrls) {
      let current = candidate;
      if (TCO_RE.test(current) && tcoExpansionsLeft > 0) {
        tcoExpansionsLeft--;
        current = await expandTcoUrl(current);
      }
      const parsedRepo = parseGitHubRepoFromUrl(current);
      if (parsedRepo) {
        repoFullName = parsedRepo;
        resolvedUrl = `https://github.com/${parsedRepo}`;
        break;
      }
      if (!/^https?:\/\/(t\.co|x\.com|twitter\.com|pic\.twitter\.com)\//i.test(current) && resolvedUrl === bm.url) {
        resolvedUrl = current;
      }
    }

    const key = repoFullName ? `gh:${repoFullName.toLowerCase()}` : `url:${resolvedUrl.toLowerCase()}`;
    const prev = byKey.get(key);
    const kind: ArsenalKind =
      repoFullName || bm.category === "repo"
        ? "repo"
        : bm.category === "idea"
          ? "idea"
          : "tool";

    if (prev) {
      // Preserve user's tried/archived status, only backfill missing GitHub metadata
      if (repoFullName && prev.stars === null && ghLookupsLeft > 0) {
        ghLookupsLeft--;
        const meta = await fetchGitHubJson<GhRepoMeta>(`/repos/${repoFullName}`, ghCred?.token);
        if (meta) {
          prev.stars = meta.stargazers_count;
          prev.language = meta.language;
          prev.topics = (meta.topics ?? []).slice(0, 6);
          prev.pushedAt = meta.pushed_at;
          if (meta.description) prev.description = meta.description;
          prev.stackTag = inferStackTag(`${prev.title} ${prev.description}`, prev.topics, prev.kind);
          enriched++;
        }
      }
      continue;
    }

    let stars: number | null = null;
    let language: string | null = null;
    let topics: string[] = [];
    let pushedAt: string | null = null;
    let description = (bm.summary || bm.text).replace(/https?:\/\/\S+/g, "").replace(/\s+/g, " ").trim().slice(0, 220);

    if (repoFullName && ghLookupsLeft > 0) {
      ghLookupsLeft--;
      const meta = await fetchGitHubJson<GhRepoMeta>(`/repos/${repoFullName}`, ghCred?.token);
      if (meta) {
        stars = meta.stargazers_count;
        language = meta.language;
        topics = (meta.topics ?? []).slice(0, 6);
        pushedAt = meta.pushed_at;
        if (meta.description) description = meta.description;
        enriched++;
      }
    }

    const title = cleanBookmarkTitle(bm.summary, bm.text, repoFullName, resolvedUrl);
    const item: ArsenalItem = {
      id: stableId("arsenal", key),
      kind,
      source: "bookmark",
      title,
      url: resolvedUrl,
      sourceUrl: bm.url,
      repoFullName,
      description,
      stackTag: inferStackTag(`${title} ${description}`, topics, kind),
      stars,
      language,
      topics,
      pushedAt,
      authorHandle: bm.authorHandle,
      status: "saved",
      starredOnGitHub: false,
      savedAt: (bm.bookmarkedAt ?? bm.createdAt).toISOString(),
    };
    byKey.set(key, item);
    added++;
  }

  // 2. GitHub Starred Repos (from Personal GitHub account)
  if (ghCred) {
    const starred = await fetchGitHubJson<GhRepoMeta[]>(
      "/user/starred?per_page=35&sort=created&direction=desc",
      ghCred.token,
    );
    if (Array.isArray(starred)) {
      for (const repo of starred) {
        if (!repo.full_name) continue;
        const key = `gh:${repo.full_name.toLowerCase()}`;
        const prev = byKey.get(key);
        if (prev) {
          prev.starredOnGitHub = true;
          prev.stars = repo.stargazers_count;
          prev.language = repo.language;
          prev.topics = (repo.topics ?? []).slice(0, 6);
          prev.pushedAt = repo.pushed_at;
          if (!prev.description && repo.description) prev.description = repo.description;
          continue;
        }
        const desc = repo.description?.trim() || "Starred GitHub repository";
        byKey.set(key, {
          id: stableId("arsenal", key),
          kind: "repo",
          source: "github-star",
          title: repo.full_name,
          url: repo.html_url,
          sourceUrl: repo.html_url,
          repoFullName: repo.full_name,
          description: desc.slice(0, 220),
          stackTag: inferStackTag(`${repo.full_name} ${desc}`, repo.topics ?? [], "repo"),
          stars: repo.stargazers_count,
          language: repo.language,
          topics: (repo.topics ?? []).slice(0, 6),
          pushedAt: repo.pushed_at,
          authorHandle: `@${ghCred.username}`,
          status: "saved",
          starredOnGitHub: true,
          savedAt: repo.pushed_at ?? new Date().toISOString(),
        });
        syncedStars++;
        added++;
      }
    }
  }

  // 3. Open GitHub Repo Tabs in Chrome
  for (const tab of chromeSnap?.studyTabs ?? []) {
    const repoFullName = parseGitHubRepoFromUrl(tab.url);
    if (!repoFullName) continue;
    const key = `gh:${repoFullName.toLowerCase()}`;
    if (byKey.has(key)) continue;

    let stars: number | null = null;
    let language: string | null = null;
    let topics: string[] = [];
    let pushedAt: string | null = null;
    let description = tab.title;

    if (ghLookupsLeft > 0) {
      ghLookupsLeft--;
      const meta = await fetchGitHubJson<GhRepoMeta>(`/repos/${repoFullName}`, ghCred?.token);
      if (meta) {
        stars = meta.stargazers_count;
        language = meta.language;
        topics = (meta.topics ?? []).slice(0, 6);
        pushedAt = meta.pushed_at;
        if (meta.description) description = meta.description;
        enriched++;
      }
    }

    byKey.set(key, {
      id: stableId("arsenal", key),
      kind: "repo",
      source: "chrome-tab",
      title: repoFullName,
      url: `https://github.com/${repoFullName}`,
      sourceUrl: tab.url,
      repoFullName,
      description: description.slice(0, 220),
      stackTag: inferStackTag(`${repoFullName} ${description}`, topics, "repo"),
      stars,
      language,
      topics,
      pushedAt,
      authorHandle: "Chrome tab",
      status: "saved",
      starredOnGitHub: false,
      savedAt: tab.firstSeenAt,
    });
    added++;
  }

  const all = [...byKey.values()]
    .sort((a, b) => Date.parse(b.savedAt) - Date.parse(a.savedAt))
    .slice(0, 180);

  await writeArsenalRaw(all);
  return { total: all.length, added, enriched, syncedStars };
}

export async function loadToolsArsenal(): Promise<ArsenalItem[]> {
  return readArsenalRaw();
}

export async function updateArsenalItemStatus(id: string, status: ArsenalStatus): Promise<void> {
  const items = await readArsenalRaw();
  const next = items.map((item) => (item.id === id ? { ...item, status } : item));
  await writeArsenalRaw(next);
}

/** 1-click Star a saved repo directly on the user's connected Personal GitHub account. */
export async function starArsenalRepoOnGitHub(id: string): Promise<{ ok: boolean; message: string }> {
  const [items, ghCred] = await Promise.all([readArsenalRaw(), getPersonalGitHubToken()]);
  const target = items.find((i) => i.id === id);
  if (!target?.repoFullName) {
    return { ok: false, message: "No GitHub repository linked to this item." };
  }
  if (!ghCred) {
    return { ok: false, message: "Connect a GitHub account in Settings first." };
  }

  try {
    const res = await fetch(`https://api.github.com/user/starred/${target.repoFullName}`, {
      method: "PUT",
      headers: {
        authorization: `Bearer ${ghCred.token}`,
        accept: "application/vnd.github+json",
        "user-agent": "almanac-local",
        "content-length": "0",
      },
      signal: AbortSignal.timeout(8_000),
    });
    if (!res.ok && res.status !== 204) {
      return { ok: false, message: `GitHub returned HTTP ${res.status} (token may need public_repo scope).` };
    }
    target.starredOnGitHub = true;
    await writeArsenalRaw(items);
    return { ok: true, message: `Starred ${target.repoFullName} on @${ghCred.username}.` };
  } catch (err) {
    logServerError("star arsenal repo on github", err);
    return { ok: false, message: "Could not reach GitHub to star that repository." };
  }
}

const STOP_WORDS = new Set([
  "the", "and", "for", "with", "that", "this", "from", "into", "your", "have",
  "been", "will", "make", "more", "some", "when", "what", "add", "fix", "update",
  "merge", "pull", "request", "feat", "chore", "refactor", "test", "tests", "docs",
  "bump", "version", "build", "work", "using", "based", "code", "file", "files",
]);

function extractKeywords(text: string): string[] {
  const words = text
    .toLowerCase()
    .replace(/[^a-z0-9+#.-]+/g, " ")
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !STOP_WORDS.has(w));
  return [...new Set(words)];
}

/**
 * Pure matcher: surfaces up to 3 saved Tools/Repos/Ideas relevant to the developer's
 * actual recent GitHub commits (so bookmarks resurface right when they're useful!).
 */
export function computeWeekendPicks(
  items: readonly ArsenalItem[],
  recentCommitContext: string,
  limit = 3,
): WeekendPick[] {
  const active = items.filter((i) => i.status === "saved");
  if (active.length === 0) return [];

  const commitKeywords = new Set(extractKeywords(recentCommitContext));
  const scored = active.map((item) => {
    const itemTokens = extractKeywords(
      `${item.title} ${item.description} ${item.stackTag} ${item.language ?? ""} ${item.topics.join(" ")}`,
    );
    const matched = itemTokens.filter((t) => commitKeywords.has(t));
    // Prefer commit matches, with a gentle tie-breaker for bookmarks/tools with stars
    const score =
      matched.length * 10 +
      (item.source === "bookmark" ? 2 : 0) +
      (item.stars && item.stars >= 500 ? 1 : 0);
    return { item, matched, score };
  });

  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return Date.parse(b.item.savedAt) - Date.parse(a.item.savedAt);
  });

  return scored.slice(0, limit).map(({ item, matched }) => ({
    item,
    matchedKeywords: matched.slice(0, 3),
    reason:
      matched.length > 0
        ? `Matches your recent GitHub work (${matched.slice(0, 3).join(", ")})`
        : item.kind === "idea"
          ? "Saved weekend build idea"
          : `Saved in ${item.stackTag} — worth a quick try`,
  }));
}

/** Loads up to 3 commit-matched "Try This Weekend" picks using the latest WORK DailyDigest. */
export async function loadWeekendArsenalPicks(limit = 3): Promise<WeekendPick[]> {
  const [items, workDigest] = await Promise.all([
    readArsenalRaw(),
    prisma.dailyDigest.findFirst({
      where: { kind: DigestKind.WORK },
      orderBy: { day: "desc" },
      select: { summary: true, bullets: true },
    }),
  ]);
  const bullets = (workDigest?.bullets ?? {}) as { repos?: RepoActivity[] };
  const commitText = [
    workDigest?.summary ?? "",
    ...(bullets.repos ?? []).flatMap((r) => [
      r.fullName,
      ...r.commits.map((c) => c.message),
      ...r.openPrs.map((p) => p.title),
    ]),
  ].join(" ");

  return computeWeekendPicks(items, commitText, limit);
}
