import "server-only";

import { BookmarkStatus } from "@/generated/prisma/enums";
import { addDismissedKeys, loadDismissedKeys } from "@/lib/dismissed-cards";
import {
  EXPANDED_ASHBY_BOARDS,
  EXPANDED_GREENHOUSE_BOARDS,
  EXPANDED_LEVER_BOARDS,
  extractCareersPageJobs,
  loadWatchlist,
  SMARTRECRUITERS_BOARDS,
  WORKABLE_BOARDS,
} from "@/lib/job-search/ats-directory";
import { loadProfileJobKeywords } from "@/lib/job-search/profile-keywords-data";
import { loadProfile } from "@/lib/profile-data";
import { prisma } from "@/lib/prisma";

export type WideJobChannelId =
  | "yc"
  | "greenhouse"
  | "ashby"
  | "lever"
  | "smartrecruiters"
  | "workable"
  | "watchlist"
  | "remotive"
  | "himalayas"
  | "remoteok"
  | "jobicy"
  | "arbeitnow"
  | "wwr"
  | "hn"
  | "x_bookmarks";

export const WIDE_JOB_CHANNELS: ReadonlyArray<{
  id: WideJobChannelId;
  label: string;
  description: string;
}> = [
  { id: "yc", label: "YC Startups", description: "Actively hiring Y Combinator startups (Bengaluru, India & Remote)" },
  { id: "greenhouse", label: "Greenhouse ATS", description: `Direct openings from ${EXPANDED_GREENHOUSE_BOARDS.length} top tech, AI & India-hub companies` },
  { id: "ashby", label: "Ashby ATS", description: `Direct openings from ${EXPANDED_ASHBY_BOARDS.length} AI & high-growth startups` },
  { id: "lever", label: "Lever ATS", description: `Direct openings from ${EXPANDED_LEVER_BOARDS.length} tech & India-hub companies` },
  { id: "smartrecruiters", label: "SmartRecruiters", description: `Direct openings from ${SMARTRECRUITERS_BOARDS.length} global engineering employers` },
  { id: "workable", label: "Workable", description: `Direct openings from ${WORKABLE_BOARDS.length} developer & startup teams` },
  { id: "watchlist", label: "Company Watchlist", description: "Your saved custom careers pages & ATS boards" },
  { id: "remotive", label: "Remotive", description: "Curated remote software & engineering roles" },
  { id: "himalayas", label: "Himalayas", description: "Global & remote tech jobs with salary ranges" },
  { id: "remoteok", label: "RemoteOK", description: "Global remote dev, AI & DevOps boards" },
  { id: "jobicy", label: "Jobicy", description: "Categorized remote engineering roles" },
  { id: "arbeitnow", label: "Arbeitnow", description: "International & remote tech roles" },
  { id: "wwr", label: "We Work Remotely", description: "Curated remote programming roles" },
  { id: "hn", label: "HN Who's Hiring", description: "Direct-from-founder Hacker News hiring threads" },
  { id: "x_bookmarks", label: "X Bookmarks", description: "Hiring posts saved in your Almanac X bookmarks" },
];

export type WideTimeframe = "24h" | "3d" | "7d" | "30d" | "any";

export type WideJobSearchInput = {
  query: string;
  location?: string;
  remoteFriendly?: boolean;
  timeframe?: WideTimeframe;
  channels?: WideJobChannelId[];
  limit?: number;
};

export type WideJobResult = {
  id: string;
  channel: WideJobChannelId;
  channelLabel: string;
  title: string;
  company: string;
  location: string;
  remote: boolean;
  salary: string;
  postedAt: string | null;
  url: string;
  description: string;
  tags: string[];
  matchScore: number;
  matchedTerms: string[];
  alreadyInPipeline: boolean;
  isNew?: boolean;
};

export type WideChannelStat = {
  channel: WideJobChannelId;
  label: string;
  count: number;
  ok: boolean;
};

export type WideJobSearchResponse = {
  query: string;
  location: string;
  timeframe: WideTimeframe;
  totalFound: number;
  results: WideJobResult[];
  channelStats: WideChannelStat[];
  profileSkillsUsed: string[];
  searchedAt: string;
};

async function mapConcurrent<T, R>(
  items: readonly T[],
  concurrency: number,
  fn: (item: T) => Promise<R>,
): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let nextIndex = 0;
  const workerCount = Math.min(concurrency, items.length);
  await Promise.all(
    Array.from({ length: workerCount }, async () => {
      while (nextIndex < items.length) {
        const idx = nextIndex++;
        results[idx] = await fn(items[idx]!);
      }
    }),
  );
  return results;
}

async function fetchJsonPostSafe<T>(url: string, body: unknown, timeoutMs = 4_500): Promise<T | null> {
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: {
        accept: "application/json",
        "content-type": "application/json",
        "user-agent": "Almanac/1.9 (local career workspace)",
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
      cache: "no-store",
    });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

type RawJob = {
  channel: WideJobChannelId;
  title: string;
  company: string;
  location: string;
  remote: boolean;
  salary: string;
  postedAt: string | null;
  url: string;
  description: string;
  tags: string[];
};

const CHANNEL_LABEL_MAP = new Map(WIDE_JOB_CHANNELS.map((c) => [c.id, c.label]));

const TIMEFRAME_MS: Record<WideTimeframe, number | null> = {
  "24h": 24 * 60 * 60 * 1000,
  "3d": 3 * 24 * 60 * 60 * 1000,
  "7d": 7 * 24 * 60 * 60 * 1000,
  "30d": 30 * 24 * 60 * 60 * 1000,
  any: null,
};

// Short-lived in-memory cache (10 min) so tweaking filters/location feels instant without re-hitting ATS boards
const BOARD_CACHE_TTL_MS = 10 * 60 * 1000;
const boardCache = new Map<string, { at: number; jobs: RawJob[] }>();

function getCached(key: string): RawJob[] | null {
  const entry = boardCache.get(key);
  if (!entry) return null;
  if (Date.now() - entry.at > BOARD_CACHE_TTL_MS) {
    boardCache.delete(key);
    return null;
  }
  return entry.jobs;
}

function setCached(key: string, jobs: RawJob[]): RawJob[] {
  boardCache.set(key, { at: Date.now(), jobs });
  return jobs;
}

function stripHtml(raw: string): string {
  return raw
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|li|h[1-6])>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&nbsp;/g, " ")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function safeIsoDate(raw: unknown): string | null {
  if (typeof raw === "number" && Number.isFinite(raw)) {
    const ms = raw > 1e12 ? raw : raw * 1000;
    const d = new Date(ms);
    return Number.isNaN(d.getTime()) ? null : d.toISOString();
  }
  if (typeof raw === "string" && raw.trim()) {
    const d = new Date(raw.trim());
    return Number.isNaN(d.getTime()) ? null : d.toISOString();
  }
  return null;
}

function isRemoteText(text: string): boolean {
  return /\b(remote|work from home|wfh|distributed|anywhere|global)\b/i.test(text);
}

async function fetchJsonSafe<T>(url: string, timeoutMs = 6_500): Promise<T | null> {
  try {
    const res = await fetch(url, {
      headers: {
        accept: "application/json",
        "user-agent": "Almanac/1.9 (local career workspace)",
      },
      signal: AbortSignal.timeout(timeoutMs),
      cache: "no-store",
    });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

async function fetchTextSafe(url: string, timeoutMs = 6_500): Promise<string | null> {
  try {
    const res = await fetch(url, {
      headers: {
        accept: "application/rss+xml, application/xml, text/xml, */*",
        "user-agent": "Almanac/1.9 (local career workspace)",
      },
      signal: AbortSignal.timeout(timeoutMs),
      cache: "no-store",
    });
    if (!res.ok) return null;
    return await res.text();
  } catch {
    return null;
  }
}

// ─── Individual Channel Fetchers ─────────────────────────────────────────────

async function fetchYcStartups(): Promise<{ jobs: RawJob[]; ok: boolean }> {
  const cached = getCached("yc");
  if (cached) return { jobs: cached, ok: true };

  type YcOssCompany = {
    name?: string;
    slug?: string;
    website?: string;
    all_locations?: string;
    one_liner?: string;
    long_description?: string;
    team_size?: number | null;
    industry?: string;
    subindustry?: string;
    tags?: string[];
    industries?: string[];
    regions?: string[];
    batch?: string;
    status?: string;
    isHiring?: boolean;
    top_company?: boolean;
  };

  const shortenBatch = (batch: string): string => {
    const m = /^(Winter|Summer|Fall|Spring)\s+(\d{4})$/i.exec(batch.trim());
    if (!m) return batch.trim();
    const letter = m[1]![0]!.toUpperCase();
    return `${letter}${m[2]!.slice(-2)}`;
  };

  const jobs: RawJob[] = [];
  let ok = false;

  // 1. Include any specific YC startup listings already stored by Almanac's /startups refresh
  try {
    const localYc = await prisma.startup.findMany({
      where: { source: "YC", status: { in: ["NEW", "SAVED"] } },
      orderBy: [{ score: "desc" }, { seenAt: "desc" }],
      take: 40,
      select: {
        company: true,
        summary: true,
        details: true,
        roles: true,
        location: true,
        remote: true,
        links: true,
        website: true,
        stage: true,
        postedAt: true,
        seenAt: true,
      },
    });
    for (const s of localYc) {
      const roleLine =
        Array.isArray(s.roles) && s.roles.length > 0
          ? String(s.roles[0])
          : `Software / Founding Engineer${s.stage ? ` (${s.stage})` : ""}`;
      const firstLink =
        Array.isArray(s.links) && s.links.length > 0 && typeof (s.links[0] as { url?: unknown })?.url === "string"
          ? String((s.links[0] as { url: string }).url)
          : "";
      jobs.push({
        channel: "yc",
        title: roleLine,
        company: s.company,
        location: s.location || (s.remote ? "Remote" : "YC Startup"),
        remote: Boolean(s.remote) || isRemoteText(s.location ?? ""),
        salary: "",
        postedAt: (s.postedAt ?? s.seenAt).toISOString(),
        url: firstLink || s.website || "https://www.ycombinator.com/jobs",
        description: `${s.summary || s.details.slice(0, 260)}${s.stage ? ` · ${s.stage}` : ""}`.trim(),
        tags: [s.stage || "YC"].filter(Boolean),
      });
    }
    if (localYc.length > 0) ok = true;
  } catch {
    // Continue to live YC OSS directory
  }

  // 2. Live daily YC actively-hiring companies feed (1,400+ companies with direct YC jobs URLs)
  const data = await fetchJsonSafe<YcOssCompany[]>(
    "https://yc-oss.github.io/api/companies/hiring.json",
    7_500,
  );
  if (Array.isArray(data) && data.length > 0) {
    ok = true;
    const seenSlugs = new Set<string>();
    // Prioritize India/Remote + recent batches (2023-2026) + top companies
    const sorted = data
      .filter((c) => c.isHiring && c.status === "Active" && c.name && c.slug)
      .sort((a, b) => {
        const aRecent = /202[456]/.test(a.batch ?? "") ? 2 : /202[23]/.test(a.batch ?? "") ? 1 : 0;
        const bRecent = /202[456]/.test(b.batch ?? "") ? 2 : /202[23]/.test(b.batch ?? "") ? 1 : 0;
        if (bRecent !== aRecent) return bRecent - aRecent;
        return Number(Boolean(b.top_company)) - Number(Boolean(a.top_company));
      });

    for (const c of sorted) {
      const slug = c.slug!.toLowerCase();
      if (seenSlugs.has(slug)) continue;
      seenSlugs.add(slug);

      const batchShort = c.batch ? shortenBatch(c.batch) : "";
      const regions = c.regions ?? [];
      const isRemote =
        regions.some((r) => /remote/i.test(r)) || isRemoteText(c.all_locations ?? "");
      const loc =
        c.all_locations?.trim() ||
        (isRemote ? "Remote" : regions.slice(0, 2).join(", ") || "See YC page");
      const industry = c.industry?.trim() || "Tech";
      const tags = [
        batchShort ? `YC ${batchShort}` : "YC",
        industry,
        ...(c.tags ?? []).slice(0, 3),
      ].filter(Boolean);

      const isAi = /\b(ai|artificial intelligence|llm|machine learning|generative|agent)\b/i.test(
        `${c.one_liner ?? ""} ${tags.join(" ")} ${c.subindustry ?? ""}`,
      );
      const roleHint = isAi
        ? "Software / AI Engineer & Founding Roles"
        : "Software / Full-Stack / Backend Engineer Roles";

      jobs.push({
        channel: "yc",
        title: `${roleHint}${batchShort ? ` (YC ${batchShort})` : ""}`,
        company: c.name!.trim(),
        location: isRemote && !/remote/i.test(loc) ? `${loc} · Remote` : loc,
        remote: isRemote,
        salary: "",
        postedAt: null,
        url: `https://www.ycombinator.com/companies/${encodeURIComponent(c.slug!)}/jobs`,
        description: [
          c.one_liner?.trim(),
          c.batch ? `Y Combinator ${c.batch}` : "",
          c.team_size ? `Team of ${c.team_size}` : "",
          c.website ? `Site: ${c.website}` : "",
        ]
          .filter(Boolean)
          .join(" · "),
        tags,
      });
    }
  }

  if (ok) setCached("yc", jobs);
  return { jobs, ok };
}

async function fetchGreenhouseBoard(
  slug: string,
  company: string,
  channel: WideJobChannelId = "greenhouse",
): Promise<RawJob[] | null> {
  type GhJob = {
    id: number;
    title: string;
    absolute_url: string;
    location?: { name?: string };
    updated_at?: string;
    first_published?: string;
    departments?: Array<{ name?: string }>;
  };
  const data = await fetchJsonSafe<{ jobs?: GhJob[] }>(
    `https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(slug)}/jobs`,
    4_500,
  );
  if (!data?.jobs) return null;
  return data.jobs
    .filter((j) => j.title && j.absolute_url)
    .map((j): RawJob => {
      const loc = j.location?.name?.trim() || "Unspecified";
      const dept = j.departments?.map((d) => d.name).filter(Boolean).join(", ") ?? "";
      return {
        channel,
        title: j.title.trim(),
        company,
        location: loc,
        remote: isRemoteText(`${loc} ${j.title}`),
        salary: "",
        postedAt: safeIsoDate(j.first_published ?? j.updated_at),
        url: j.absolute_url,
        description: `${j.title} at ${company} (${loc})${dept ? ` · ${dept}` : ""}. Direct opening on ${company}'s Greenhouse board.`,
        tags: [dept, "Greenhouse"].filter(Boolean),
      };
    });
}

async function fetchGreenhouse(): Promise<{ jobs: RawJob[]; ok: boolean }> {
  const cached = getCached("greenhouse");
  if (cached) return { jobs: cached, ok: true };

  let okBoards = 0;
  const results = await mapConcurrent(EXPANDED_GREENHOUSE_BOARDS, 12, async ([slug, company]) => {
    const jobs = await fetchGreenhouseBoard(slug, company, "greenhouse");
    if (!jobs) return [] as RawJob[];
    okBoards++;
    return jobs;
  });

  const flat = results.flat();
  if (okBoards > 0) setCached("greenhouse", flat);
  return { jobs: flat, ok: okBoards > 0 };
}

async function fetchAshbyBoard(
  slug: string,
  company: string,
  channel: WideJobChannelId = "ashby",
): Promise<RawJob[] | null> {
  type AshbyJob = {
    title?: string;
    jobUrl?: string;
    applyUrl?: string;
    location?: string;
    isRemote?: boolean;
    department?: string;
    team?: string;
    publishedAt?: string;
    descriptionPlain?: string;
  };
  const data = await fetchJsonSafe<{ jobs?: AshbyJob[] }>(
    `https://api.ashbyhq.com/posting-api/job-board/${encodeURIComponent(slug)}`,
    4_500,
  );
  if (!data?.jobs) return null;
  return data.jobs
    .filter((j) => j.title && (j.jobUrl || j.applyUrl))
    .map((j): RawJob => {
      const loc = j.location?.trim() || (j.isRemote ? "Remote" : "Unspecified");
      const plain = j.descriptionPlain?.trim()
        ? j.descriptionPlain.trim().slice(0, 1200)
        : `${j.title} at ${company} (${loc})${j.department ? ` · ${j.department}` : ""}. Direct opening on ${company}'s Ashby board.`;
      return {
        channel,
        title: j.title!.trim(),
        company,
        location: loc,
        remote: Boolean(j.isRemote) || isRemoteText(`${loc} ${j.title}`),
        salary: "",
        postedAt: safeIsoDate(j.publishedAt),
        url: (j.jobUrl ?? j.applyUrl)!,
        description: plain,
        tags: [j.department ?? "", j.team ?? "", "Ashby"].filter(Boolean),
      };
    });
}

async function fetchAshby(): Promise<{ jobs: RawJob[]; ok: boolean }> {
  const cached = getCached("ashby");
  if (cached) return { jobs: cached, ok: true };

  let okBoards = 0;
  const results = await mapConcurrent(EXPANDED_ASHBY_BOARDS, 12, async ([slug, company]) => {
    const jobs = await fetchAshbyBoard(slug, company, "ashby");
    if (!jobs) return [] as RawJob[];
    okBoards++;
    return jobs;
  });

  const flat = results.flat();
  if (okBoards > 0) setCached("ashby", flat);
  return { jobs: flat, ok: okBoards > 0 };
}

async function fetchLeverBoard(
  slug: string,
  company: string,
  channel: WideJobChannelId = "lever",
): Promise<RawJob[] | null> {
  type LeverJob = {
    text?: string;
    hostedUrl?: string;
    applyUrl?: string;
    createdAt?: number;
    workplaceType?: string;
    descriptionPlain?: string;
    categories?: { location?: string; team?: string; department?: string };
  };
  const data = await fetchJsonSafe<LeverJob[]>(
    `https://api.lever.co/v0/postings/${encodeURIComponent(slug)}?mode=json`,
    4_500,
  );
  if (!Array.isArray(data)) return null;
  return data
    .filter((j) => j.text && (j.hostedUrl || j.applyUrl))
    .map((j): RawJob => {
      const loc = j.categories?.location?.trim() || "Unspecified";
      const remote = j.workplaceType === "remote" || isRemoteText(`${loc} ${j.text}`);
      return {
        channel,
        title: j.text!.trim(),
        company,
        location: loc,
        remote,
        salary: "",
        postedAt: safeIsoDate(j.createdAt),
        url: (j.hostedUrl ?? j.applyUrl)!,
        description: j.descriptionPlain?.trim().slice(0, 1200) || `${j.text} at ${company} (${loc}).`,
        tags: [j.categories?.department ?? "", j.categories?.team ?? "", "Lever"].filter(Boolean),
      };
    });
}

async function fetchLever(): Promise<{ jobs: RawJob[]; ok: boolean }> {
  const cached = getCached("lever");
  if (cached) return { jobs: cached, ok: true };

  let okBoards = 0;
  const results = await mapConcurrent(EXPANDED_LEVER_BOARDS, 12, async ([slug, company]) => {
    const jobs = await fetchLeverBoard(slug, company, "lever");
    if (!jobs) return [] as RawJob[];
    okBoards++;
    return jobs;
  });

  const flat = results.flat();
  if (okBoards > 0) setCached("lever", flat);
  return { jobs: flat, ok: okBoards > 0 };
}

async function fetchSmartRecruitersBoard(
  slug: string,
  company: string,
  channel: WideJobChannelId = "smartrecruiters",
): Promise<RawJob[] | null> {
  type SrPosting = {
    id?: string;
    name?: string;
    releasedDate?: string;
    location?: { city?: string; region?: string; country?: string; remote?: boolean };
    department?: { label?: string };
    ref?: string;
  };
  const data = await fetchJsonSafe<{ content?: SrPosting[] }>(
    `https://api.smartrecruiters.com/v1/companies/${encodeURIComponent(slug)}/postings?limit=25`,
    4_500,
  );
  if (!Array.isArray(data?.content)) return null;
  return data.content
    .filter((j) => j.name && j.id)
    .map((j): RawJob => {
      const loc = [j.location?.city, j.location?.region, j.location?.country].filter(Boolean).join(", ") || "Unspecified";
      const remote = Boolean(j.location?.remote) || isRemoteText(`${loc} ${j.name}`);
      const dept = j.department?.label?.trim() ?? "";
      return {
        channel,
        title: j.name!.trim(),
        company,
        location: remote && !/remote/i.test(loc) ? `${loc} · Remote` : loc,
        remote,
        salary: "",
        postedAt: safeIsoDate(j.releasedDate),
        url: `https://jobs.smartrecruiters.com/${encodeURIComponent(slug)}/${encodeURIComponent(j.id!)}`,
        description: `${j.name} at ${company} (${loc})${dept ? ` · ${dept}` : ""}. Direct opening on SmartRecruiters.`,
        tags: [dept, "SmartRecruiters"].filter(Boolean),
      };
    });
}

async function fetchSmartRecruiters(): Promise<{ jobs: RawJob[]; ok: boolean }> {
  const cached = getCached("smartrecruiters");
  if (cached) return { jobs: cached, ok: true };

  let okBoards = 0;
  const results = await mapConcurrent(SMARTRECRUITERS_BOARDS, 12, async ([slug, company]) => {
    const jobs = await fetchSmartRecruitersBoard(slug, company, "smartrecruiters");
    if (!jobs) return [] as RawJob[];
    okBoards++;
    return jobs;
  });

  const flat = results.flat();
  if (okBoards > 0) setCached("smartrecruiters", flat);
  return { jobs: flat, ok: okBoards > 0 };
}

async function fetchWorkableBoard(
  slug: string,
  company: string,
  channel: WideJobChannelId = "workable",
): Promise<RawJob[] | null> {
  type WkJob = {
    shortcode?: string;
    title?: string;
    remote?: boolean;
    city?: string;
    state?: string;
    country?: string;
    department?: string[];
    published?: string;
  };
  const data = await fetchJsonPostSafe<{ results?: WkJob[] }>(
    `https://apply.workable.com/api/v3/accounts/${encodeURIComponent(slug)}/jobs`,
    { query: "", location: [], department: [], worktype: [], remote: [] },
    4_500,
  );
  if (!Array.isArray(data?.results)) return null;
  return data.results
    .filter((j) => j.title && j.shortcode)
    .map((j): RawJob => {
      const loc = [j.city, j.state, j.country].filter(Boolean).join(", ") || (j.remote ? "Remote" : "Unspecified");
      const remote = Boolean(j.remote) || isRemoteText(`${loc} ${j.title}`);
      const dept = Array.isArray(j.department) ? j.department.filter(Boolean).join(", ") : "";
      return {
        channel,
        title: j.title!.trim(),
        company,
        location: remote && !/remote/i.test(loc) ? `${loc} · Remote` : loc,
        remote,
        salary: "",
        postedAt: safeIsoDate(j.published),
        url: `https://apply.workable.com/${encodeURIComponent(slug)}/j/${encodeURIComponent(j.shortcode!)}/`,
        description: `${j.title} at ${company} (${loc})${dept ? ` · ${dept}` : ""}. Direct opening on Workable.`,
        tags: [dept, "Workable"].filter(Boolean),
      };
    });
}

async function fetchWorkable(): Promise<{ jobs: RawJob[]; ok: boolean }> {
  const cached = getCached("workable");
  if (cached) return { jobs: cached, ok: true };

  let okBoards = 0;
  const results = await mapConcurrent(WORKABLE_BOARDS, 12, async ([slug, company]) => {
    const jobs = await fetchWorkableBoard(slug, company, "workable");
    if (!jobs) return [] as RawJob[];
    okBoards++;
    return jobs;
  });

  const flat = results.flat();
  if (okBoards > 0) setCached("workable", flat);
  return { jobs: flat, ok: okBoards > 0 };
}

async function fetchWatchlistJobs(): Promise<{ jobs: RawJob[]; ok: boolean }> {
  const items = await loadWatchlist();
  if (items.length === 0) return { jobs: [], ok: true };

  let okCount = 0;
  const results = await mapConcurrent(items, 12, async (entry): Promise<RawJob[]> => {
    if (entry.ats === "greenhouse") {
      const res = await fetchGreenhouseBoard(entry.slug, entry.company, "watchlist");
      if (res) { okCount++; return res; }
      return [];
    }
    if (entry.ats === "ashby") {
      const res = await fetchAshbyBoard(entry.slug, entry.company, "watchlist");
      if (res) { okCount++; return res; }
      return [];
    }
    if (entry.ats === "lever") {
      const res = await fetchLeverBoard(entry.slug, entry.company, "watchlist");
      if (res) { okCount++; return res; }
      return [];
    }
    if (entry.ats === "smartrecruiters") {
      const res = await fetchSmartRecruitersBoard(entry.slug, entry.company, "watchlist");
      if (res) { okCount++; return res; }
      return [];
    }
    if (entry.ats === "workable") {
      const res = await fetchWorkableBoard(entry.slug, entry.company, "watchlist");
      if (res) { okCount++; return res; }
      return [];
    }
    const html = await fetchTextSafe(entry.url, 4_500);
    if (!html) return [];
    okCount++;
    return extractCareersPageJobs(html, entry.url, entry.company).map((job) => ({
      channel: "watchlist",
      title: job.title,
      company: job.company,
      location: job.location,
      remote: job.remote,
      salary: "",
      postedAt: job.postedAt,
      url: job.url,
      description: job.description,
      tags: ["Watchlist", "Careers"],
    }));
  });

  return { jobs: results.flat(), ok: okCount > 0 };
}

async function fetchRemotive(query: string): Promise<{ jobs: RawJob[]; ok: boolean }> {
  const shortQuery = query.split(/\s+/).slice(0, 3).join(" ");
  const cacheKey = `remotive:${shortQuery.toLowerCase()}`;
  const cached = getCached(cacheKey);
  if (cached) return { jobs: cached, ok: true };

  type RemotiveJob = {
    title?: string;
    company_name?: string;
    candidate_required_location?: string;
    salary?: string;
    publication_date?: string;
    url?: string;
    description?: string;
    tags?: string[];
    category?: string;
  };

  const data = await fetchJsonSafe<{ jobs?: RemotiveJob[] }>(
    `https://remotive.com/api/remote-jobs?search=${encodeURIComponent(shortQuery)}&limit=40`,
  );
  if (!data?.jobs) return { jobs: [], ok: false };

  const jobs = data.jobs
    .filter((j) => j.title && j.url)
    .map((j): RawJob => ({
      channel: "remotive",
      title: j.title!.trim(),
      company: j.company_name?.trim() || "Company",
      location: j.candidate_required_location?.trim() || "Remote",
      remote: true,
      salary: j.salary?.trim() || "",
      postedAt: safeIsoDate(j.publication_date),
      url: j.url!,
      description: stripHtml(j.description ?? "").slice(0, 1400),
      tags: [...(j.tags ?? []).slice(0, 5), j.category ?? ""].filter(Boolean),
    }));

  return { jobs: setCached(cacheKey, jobs), ok: true };
}

async function fetchHimalayas(): Promise<{ jobs: RawJob[]; ok: boolean }> {
  const cached = getCached("himalayas");
  if (cached) return { jobs: cached, ok: true };

  type HimJob = {
    title?: string;
    companyName?: string;
    locationRestrictions?: string[];
    minSalary?: number | null;
    maxSalary?: number | null;
    currency?: string | null;
    pubDate?: number;
    applicationLink?: string;
    guid?: string;
    excerpt?: string;
    description?: string;
    categories?: string[];
  };

  const data = await fetchJsonSafe<{ jobs?: HimJob[] }>(
    "https://himalayas.app/jobs/api?limit=50",
  );
  if (!data?.jobs) return { jobs: [], ok: false };

  const jobs = data.jobs
    .filter((j) => j.title && (j.applicationLink || j.guid))
    .map((j): RawJob => {
      const loc =
        j.locationRestrictions && j.locationRestrictions.length > 0
          ? `Remote (${j.locationRestrictions.slice(0, 3).join(", ")})`
          : "Remote · Worldwide";
      const salary =
        j.minSalary && j.maxSalary
          ? `${j.currency ?? "USD"} ${j.minSalary.toLocaleString()}–${j.maxSalary.toLocaleString()}`
          : "";
      return {
        channel: "himalayas",
        title: j.title!.trim(),
        company: j.companyName?.trim() || "Company",
        location: loc,
        remote: true,
        salary,
        postedAt: safeIsoDate(j.pubDate),
        url: (j.applicationLink || j.guid)!,
        description: stripHtml(j.excerpt || j.description || "").slice(0, 1200),
        tags: (j.categories ?? []).slice(0, 5),
      };
    });

  return { jobs: setCached("himalayas", jobs), ok: true };
}

async function fetchRemoteOk(): Promise<{ jobs: RawJob[]; ok: boolean }> {
  const cached = getCached("remoteok");
  if (cached) return { jobs: cached, ok: true };

  type RokJob = {
    position?: string;
    company?: string;
    location?: string;
    salary_min?: number;
    salary_max?: number;
    date?: string;
    url?: string;
    apply_url?: string;
    description?: string;
    tags?: string[];
  };

  const data = await fetchJsonSafe<RokJob[]>("https://remoteok.com/api", 7_000);
  if (!Array.isArray(data)) return { jobs: [], ok: false };

  const jobs = data
    .filter((j) => j.position && (j.apply_url || j.url))
    .slice(0, 80)
    .map((j): RawJob => ({
      channel: "remoteok",
      title: j.position!.trim(),
      company: j.company?.trim() || "Company",
      location: j.location?.trim() || "Remote · Worldwide",
      remote: true,
      salary:
        j.salary_min && j.salary_max
          ? `$${Math.round(j.salary_min / 1000)}k–$${Math.round(j.salary_max / 1000)}k`
          : "",
      postedAt: safeIsoDate(j.date),
      url: (j.apply_url || j.url)!,
      description: stripHtml(j.description ?? "").slice(0, 1200),
      tags: (j.tags ?? []).slice(0, 6),
    }));

  return { jobs: setCached("remoteok", jobs), ok: true };
}

async function fetchJobicy(query: string): Promise<{ jobs: RawJob[]; ok: boolean }> {
  const tag = query
    .toLowerCase()
    .replace(/[^a-z0-9 ]+/g, " ")
    .split(/\s+/)
    .find((w) => w.length >= 3 && !/^(senior|junior|lead|staff|remote|india)$/.test(w)) ?? "engineer";
  const cacheKey = `jobicy:${tag}`;
  const cached = getCached(cacheKey);
  if (cached) return { jobs: cached, ok: true };

  type JobicyItem = {
    jobTitle?: string;
    companyName?: string;
    jobGeo?: string;
    annualSalaryMin?: string;
    annualSalaryMax?: string;
    salaryCurrency?: string;
    pubDate?: string;
    url?: string;
    jobExcerpt?: string;
    jobIndustry?: string[];
  };

  const data = await fetchJsonSafe<{ jobs?: JobicyItem[] }>(
    `https://jobicy.com/api/v2/remote-jobs?count=40&tag=${encodeURIComponent(tag)}`,
  );
  if (!data?.jobs) return { jobs: [], ok: false };

  const jobs = data.jobs
    .filter((j) => j.jobTitle && j.url)
    .map((j): RawJob => ({
      channel: "jobicy",
      title: stripHtml(j.jobTitle!),
      company: stripHtml(j.companyName ?? "Company"),
      location: j.jobGeo?.trim() || "Remote",
      remote: true,
      salary:
        j.annualSalaryMin && j.annualSalaryMax
          ? `${j.salaryCurrency ?? "USD"} ${j.annualSalaryMin}–${j.annualSalaryMax}`
          : "",
      postedAt: safeIsoDate(j.pubDate),
      url: j.url!,
      description: stripHtml(j.jobExcerpt ?? "").slice(0, 1200),
      tags: (j.jobIndustry ?? []).slice(0, 4).map(stripHtml),
    }));

  return { jobs: setCached(cacheKey, jobs), ok: true };
}

async function fetchArbeitnow(): Promise<{ jobs: RawJob[]; ok: boolean }> {
  const cached = getCached("arbeitnow");
  if (cached) return { jobs: cached, ok: true };

  type ArbItem = {
    title?: string;
    company_name?: string;
    location?: string;
    remote?: boolean;
    created_at?: number;
    url?: string;
    description?: string;
    tags?: string[];
  };

  const data = await fetchJsonSafe<{ data?: ArbItem[] }>(
    "https://www.arbeitnow.com/api/job-board-api?page=1",
  );
  if (!data?.data) return { jobs: [], ok: false };

  const jobs = data.data
    .filter((j) => j.title && j.url)
    .slice(0, 80)
    .map((j): RawJob => ({
      channel: "arbeitnow",
      title: j.title!.trim(),
      company: j.company_name?.trim() || "Company",
      location: j.location?.trim() || (j.remote ? "Remote" : "Europe"),
      remote: Boolean(j.remote) || isRemoteText(j.location ?? ""),
      salary: "",
      postedAt: safeIsoDate(j.created_at),
      url: j.url!,
      description: stripHtml(j.description ?? "").slice(0, 1200),
      tags: (j.tags ?? []).slice(0, 5),
    }));

  return { jobs: setCached("arbeitnow", jobs), ok: true };
}

async function fetchWwr(): Promise<{ jobs: RawJob[]; ok: boolean }> {
  const cached = getCached("wwr");
  if (cached) return { jobs: cached, ok: true };

  const xml = await fetchTextSafe(
    "https://weworkremotely.com/categories/remote-programming-jobs.rss",
  );
  if (!xml) return { jobs: [], ok: false };

  const jobs: RawJob[] = [];
  const itemRe = /<item>([\s\S]*?)<\/item>/gi;
  const pickTag = (block: string, tag: string) => {
    const m = new RegExp(`<${tag}[^>]*>(?:<!\\[CDATA\\[)?([\\s\\S]*?)(?:\\]\\]>)?<\\/${tag}>`, "i").exec(block);
    return m?.[1]?.trim() ?? "";
  };

  for (const match of xml.matchAll(itemRe)) {
    const block = match[1] ?? "";
    const rawTitle = stripHtml(pickTag(block, "title"));
    const link = pickTag(block, "link");
    if (!rawTitle || !link) continue;
    const colon = rawTitle.indexOf(":");
    const company = colon > 0 ? rawTitle.slice(0, colon).trim() : "Company";
    const title = colon > 0 ? rawTitle.slice(colon + 1).trim() : rawTitle;
    const region = stripHtml(pickTag(block, "region")) || "Remote";
    jobs.push({
      channel: "wwr",
      title,
      company,
      location: region,
      remote: true,
      salary: "",
      postedAt: safeIsoDate(pickTag(block, "pubDate")),
      url: link,
      description: stripHtml(pickTag(block, "description")).slice(0, 1200),
      tags: ["Remote", "Programming"],
    });
    if (jobs.length >= 60) break;
  }

  return { jobs: setCached("wwr", jobs), ok: true };
}

async function fetchHnHiring(query: string): Promise<{ jobs: RawJob[]; ok: boolean }> {
  const compact = query.split(/\s+/).slice(0, 3).join(" ");
  const cacheKey = `hn:${compact.toLowerCase()}`;
  const cached = getCached(cacheKey);
  if (cached) return { jobs: cached, ok: true };

  type HnHit = {
    objectID: string;
    author?: string;
    comment_text?: string;
    created_at?: string;
    story_title?: string;
  };

  const data = await fetchJsonSafe<{ hits?: HnHit[] }>(
    `https://hn.algolia.com/api/v1/search_by_date?tags=comment&query=${encodeURIComponent(`${compact} hiring`)}&hitsPerPage=25`,
    6_500,
  );
  if (!data?.hits) return { jobs: [], ok: false };

  const jobs = data.hits
    .filter((h) => h.comment_text && /hiring|remote|onsite|engineer|developer|full[- ]?time/i.test(h.comment_text))
    .map((h): RawJob => {
      const plain = stripHtml(h.comment_text ?? "");
      const firstLine = plain.split("\n")[0]?.trim() ?? "";
      const parts = firstLine.split("|").map((p) => p.trim()).filter(Boolean);
      const company = (parts[0] && parts[0].length <= 60 ? parts[0] : h.author || "HN Startup").trim();
      const role = parts[1] && parts[1].length <= 90 ? parts[1] : `${compact || "Engineering"} role (HN Hiring)`;
      const loc = parts.find((p) => /remote|india|bengaluru|bangalore|us|uk|sf|nyc|europe|hybrid|onsite/i.test(p)) ?? "See post";
      return {
        channel: "hn",
        title: role,
        company,
        location: loc,
        remote: isRemoteText(plain),
        salary: "",
        postedAt: safeIsoDate(h.created_at),
        url: `https://news.ycombinator.com/item?id=${h.objectID}`,
        description: plain.slice(0, 1500),
        tags: ["Hacker News", "Direct"],
      };
    });

  return { jobs: setCached(cacheKey, jobs), ok: true };
}

async function fetchLocalXBookmarks(): Promise<{ jobs: RawJob[]; ok: boolean }> {
  try {
    const rows = await prisma.xBookmark.findMany({
      where: { status: { not: BookmarkStatus.DONE } },
      orderBy: [{ bookmarkedAt: "desc" }, { createdAt: "desc" }],
      take: 120,
    });
    const hiringKwRe = /\b(hiring|we're hiring|looking for|open role|dm me|send.*resume|apply)\b/i;
    const emailOrLinkRe = /([a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}|https?:\/\/\S+)/i;
    const filtered = rows
      .filter((b) => b.category === "job" || (hiringKwRe.test(b.text) && emailOrLinkRe.test(b.text)))
      .slice(0, 40);
    const jobs: RawJob[] = filtered.map((b) => ({
      channel: "x_bookmarks",
      title: (b.summary || b.text).replace(/https?:\/\/\S+/g, "").trim().slice(0, 95) || "Hiring post from X",
      company: b.authorName || b.authorHandle || "X Lead",
      location: isRemoteText(b.text) ? "Remote" : "See X post",
      remote: isRemoteText(b.text),
      salary: "",
      postedAt: (b.bookmarkedAt ?? b.createdAt).toISOString(),
      url: b.url,
      description: b.text.slice(0, 1500),
      tags: ["X Bookmark"],
    }));
    return { jobs, ok: true };
  } catch {
    return { jobs: [], ok: false };
  }
}

// ─── Pure Relevance Scoring & Deduplication (Unit-Tested) ────────────────────

const QUERY_STOPWORDS = new Set([
  "the", "and", "for", "with", "job", "jobs", "role", "roles", "hiring", "looking",
  "position", "work", "team", "company", "in", "at", "of", "to", "a", "an", "or",
]);

const ROLE_SYNONYMS: Record<string, string[]> = {
  sde: ["software engineer", "software developer", "backend", "full stack"],
  swe: ["software engineer", "software developer"],
  fullstack: ["full stack", "full-stack", "frontend", "backend"],
  "full-stack": ["full stack", "fullstack", "frontend", "backend"],
  frontend: ["front-end", "front end", "react", "typescript", "ui engineer"],
  backend: ["back-end", "back end", "systems", "api", "distributed"],
  ai: ["artificial intelligence", "machine learning", "llm", "agent", "ml"],
  ml: ["machine learning", "ai", "deep learning"],
  devops: ["sre", "site reliability", "infrastructure", "platform", "kubernetes", "cloud"],
  sre: ["devops", "site reliability", "infrastructure"],
  golang: ["go", "golang"],
  nextjs: ["next.js", "react", "typescript"],
  nodejs: ["node.js", "node", "typescript", "javascript"],
};

const INDIA_ALIASES = ["india", "bengaluru", "bangalore", "hyderabad", "pune", "mumbai", "delhi", "gurgaon", "gurugram", "noida", "chennai", "apac"];

export function tokenizeSearchTerms(text: string): string[] {
  return [
    ...new Set(
      text
        .toLowerCase()
        .replace(/[^a-z0-9+#.-]+/g, " ")
        .split(/\s+/)
        .filter((t) => t.length >= 2 && !QUERY_STOPWORDS.has(t)),
    ),
  ];
}

/**
 * Pure relevance scorer (0–100) comparing a candidate job against the user's query,
 * profile skills, target location/remote preference, and recency window.
 */
export function scoreWideJobRelevance(
  job: Pick<RawJob, "title" | "company" | "location" | "remote" | "description" | "tags" | "postedAt">,
  opts: {
    query: string;
    location: string;
    remoteFriendly: boolean;
    profileSkills: readonly string[];
    timeframe: WideTimeframe;
    nowMs?: number;
  },
): { score: number; matchedTerms: string[]; passedFilters: boolean } {
  const nowMs = opts.nowMs ?? Date.now();
  const maxAgeMs = TIMEFRAME_MS[opts.timeframe];

  // 1. Timeframe filter (keep undated ATS postings when timeframe >= 7d; enforce strict date when postedAt exists)
  let ageDays: number | null = null;
  if (job.postedAt) {
    const ts = Date.parse(job.postedAt);
    if (Number.isFinite(ts)) {
      const ageMs = Math.max(0, nowMs - ts);
      ageDays = ageMs / 86_400_000;
      if (maxAgeMs !== null && ageMs > maxAgeMs) {
        return { score: 0, matchedTerms: [], passedFilters: false };
      }
    }
  } else if (opts.timeframe === "24h") {
    return { score: 0, matchedTerms: [], passedFilters: false };
  }

  const titleLower = job.title.toLowerCase();
  const bodyLower = `${job.title} ${job.company} ${job.tags.join(" ")} ${job.description.slice(0, 1200)}`.toLowerCase();
  const locLower = `${job.location} ${job.title}`.toLowerCase();

  // 2. Location filter (when a city/country is specified)
  const targetLoc = opts.location.trim().toLowerCase();
  let locationBonus = 0;
  if (targetLoc) {
    const targetTokens = tokenizeSearchTerms(targetLoc);
    const wantsIndia = targetTokens.some((t) => INDIA_ALIASES.includes(t));
    const directLocMatch =
      targetTokens.some((t) => locLower.includes(t)) ||
      (wantsIndia && INDIA_ALIASES.some((alias) => locLower.includes(alias)));
    const worldwideRemote =
      job.remote &&
      !/\b(us only|usa only|united states only|uk only|eu only|canada only|americas only|north america only)\b/i.test(
        `${job.location} ${job.description.slice(0, 400)}`,
      );

    if (directLocMatch) {
      locationBonus = 18;
    } else if (opts.remoteFriendly && worldwideRemote) {
      locationBonus = 6;
    } else {
      return { score: 0, matchedTerms: [], passedFilters: false };
    }
  } else if (opts.remoteFriendly && job.remote) {
    locationBonus = 6;
  }

  // 3. Query & synonym relevance (heavily weight title matches so irrelevant roles drop cleanly!)
  const queryTerms = tokenizeSearchTerms(opts.query);
  const expandedTerms = new Set(queryTerms);
  for (const term of queryTerms) {
    for (const syn of ROLE_SYNONYMS[term] ?? []) expandedTerms.add(syn);
  }

  const matchedTerms: string[] = [];
  let titleHits = 0;
  let bodyHits = 0;

  // Exact full phrase boost in title
  const cleanQueryLower = opts.query.trim().toLowerCase();
  if (cleanQueryLower.length >= 3 && titleLower.includes(cleanQueryLower)) {
    titleHits += 2.5;
  }

  for (const term of expandedTerms) {
    if (titleLower.includes(term)) {
      titleHits += queryTerms.includes(term) ? 1.4 : 0.8;
      matchedTerms.push(term);
    } else if (bodyLower.includes(term)) {
      bodyHits += queryTerms.includes(term) ? 0.7 : 0.4;
      matchedTerms.push(term);
    }
  }

  // Must match the user's query (or synonyms) meaningfully — eliminates irrelevant sales/HR/finance roles!
  if (queryTerms.length > 0 && titleHits === 0 && bodyHits < 1.2) {
    return { score: 0, matchedTerms: [], passedFilters: false };
  }

  // 4. Profile skills bonus (heavily weighted so roles matching your real Profile + Base Resume stack outrank generic matches)
  let skillBonus = 0;
  for (const rawSkill of opts.profileSkills.slice(0, 25)) {
    const skill = rawSkill.trim().toLowerCase();
    if (skill.length < 2) continue;
    const hit =
      skill.length <= 2
        ? new RegExp(`(?:^|[^a-z0-9])${skill.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?:$|[^a-z0-9])`, "i").test(bodyLower)
        : bodyLower.includes(skill);
    if (hit) {
      skillBonus += 6;
      if (matchedTerms.length < 6 && !matchedTerms.some((m) => m.toLowerCase() === skill)) {
        matchedTerms.push(rawSkill);
      }
    }
  }

  // 5. Freshness boost (dated fresh postings strongly outrank undated evergreen directory entries)
  const freshnessBonus =
    ageDays === null ? 0 : ageDays <= 1 ? 18 : ageDays <= 3 ? 13 : ageDays <= 7 ? 7 : 2;

  const queryRatio =
    queryTerms.length > 0 ? Math.min(1, (titleHits * 0.7 + bodyHits * 0.3) / Math.max(1, Math.min(queryTerms.length, 3))) : 0.5;
  const rawScore =
    Math.round(25 + queryRatio * 28 + Math.min(30, skillBonus) + locationBonus + freshnessBonus);
  const score = Math.max(1, Math.min(99, rawScore));

  return {
    score,
    matchedTerms: [...new Set(matchedTerms)].slice(0, 5),
    passedFilters: score >= 45,
  };
}

function stableJobId(channel: string, url: string): string {
  let h = 2166136261;
  const key = `${channel}:${url}`;
  for (let i = 0; i < key.length; i++) {
    h ^= key.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return `wide-${(h >>> 0).toString(36)}`;
}

/**
 * Runs a fast, zero-key, relevance-ranked wide job search across up to 11 live public channels.
 * Never fails the entire search if one board times out; silently degrades per channel.
 */
export async function runWideJobSearch(input: WideJobSearchInput): Promise<WideJobSearchResponse> {
  const query = input.query.trim() || "Software Engineer";
  const location = input.location?.trim() ?? "";
  const remoteFriendly = input.remoteFriendly ?? true;
  const timeframe: WideTimeframe = input.timeframe ?? "7d";
  const limit = Math.min(100, Math.max(10, input.limit ?? 60));
  const channels: WideJobChannelId[] =
    input.channels && input.channels.length > 0
      ? input.channels
      : WIDE_JOB_CHANNELS.map((c) => c.id);

  const [profile, kw, existingApps, dismissedUrls, seenUrls] = await Promise.all([
    loadProfile().catch(() => null),
    loadProfileJobKeywords().catch(() => ({ query: "", skills: [] as string[], city: "", country: "us" as const, source: "fallback" as const })),
    prisma.application.findMany({
      where: { archivedAt: null, postingUrl: { not: "" } },
      select: { postingUrl: true },
    }),
    loadDismissedKeys("jobs"),
    loadDismissedKeys("jobs_seen"),
  ]);

  const profileSkills = [
    ...new Set([
      ...(profile?.skills.map((s) => s.name).filter(Boolean) ?? []),
      ...kw.skills,
    ]),
  ];
  const appliedUrls = new Set(
    existingApps.map((a) => a.postingUrl.trim().toLowerCase().replace(/\/+$/, "")),
  );

  const fetcherMap: Record<WideJobChannelId, () => Promise<{ jobs: RawJob[]; ok: boolean }>> = {
    yc: () => fetchYcStartups(),
    greenhouse: () => fetchGreenhouse(),
    ashby: () => fetchAshby(),
    lever: () => fetchLever(),
    smartrecruiters: () => fetchSmartRecruiters(),
    workable: () => fetchWorkable(),
    watchlist: () => fetchWatchlistJobs(),
    remotive: () => fetchRemotive(query),
    himalayas: () => fetchHimalayas(),
    remoteok: () => fetchRemoteOk(),
    jobicy: () => fetchJobicy(query),
    arbeitnow: () => fetchArbeitnow(),
    wwr: () => fetchWwr(),
    hn: () => fetchHnHiring(query),
    x_bookmarks: () => fetchLocalXBookmarks(),
  };

  const settled = await Promise.all(
    channels.map(async (channel) => {
      const outcome = await fetcherMap[channel]().catch(() => ({ jobs: [] as RawJob[], ok: false }));
      return { channel, ...outcome };
    }),
  );

  const nowMs = Date.now();
  const deduped = new Map<string, WideJobResult>();
  const channelCounts = new Map<WideJobChannelId, number>();

  for (const { channel, jobs } of settled) {
    for (const job of jobs) {
      const { score, matchedTerms, passedFilters } = scoreWideJobRelevance(job, {
        query,
        location,
        remoteFriendly,
        profileSkills,
        timeframe,
        nowMs,
      });
      if (!passedFilters) continue;

      const dedupeKey = `${job.company.toLowerCase().replace(/[^a-z0-9]/g, "")}:${job.title.toLowerCase().replace(/[^a-z0-9]/g, "")}`;
      const existing = deduped.get(dedupeKey);
      if (existing && existing.matchScore >= score) continue;

      const normUrl = job.url.trim().toLowerCase().replace(/\/+$/, "");
      if (dismissedUrls.has(normUrl)) continue;
      deduped.set(dedupeKey, {
        id: stableJobId(channel, job.url),
        channel,
        channelLabel: CHANNEL_LABEL_MAP.get(channel) ?? channel,
        title: job.title,
        company: job.company,
        location: job.location,
        remote: job.remote,
        salary: job.salary,
        postedAt: job.postedAt,
        url: job.url,
        description: job.description,
        tags: job.tags.slice(0, 5),
        matchScore: score,
        matchedTerms,
        alreadyInPipeline: appliedUrls.has(normUrl),
        isNew: !seenUrls.has(normUrl) && !appliedUrls.has(normUrl),
      });
    }
  }

  const ranked = [...deduped.values()].sort((a, b) => {
    // 1. Push already-applied roles below fresh opportunities
    if (a.alreadyInPipeline !== b.alreadyInPipeline) return a.alreadyInPipeline ? 1 : -1;
    // 2. Surface unseen jobs ahead of previously seen jobs so the list refreshes daily
    if (Boolean(a.isNew) !== Boolean(b.isNew)) return a.isNew ? -1 : 1;
    // 3. Keep dated postings ahead of undated evergreen directory rows
    const aDated = a.postedAt !== null;
    const bDated = b.postedAt !== null;
    if (aDated !== bDated) return aDated ? -1 : 1;
    // 4. Rank by Profile + Query match score, then newest postedAt
    if (b.matchScore !== a.matchScore) return b.matchScore - a.matchScore;
    const aTs = a.postedAt ? Date.parse(a.postedAt) : 0;
    const bTs = b.postedAt ? Date.parse(b.postedAt) : 0;
    return bTs - aTs;
  });

  for (const item of ranked) {
    channelCounts.set(item.channel, (channelCounts.get(item.channel) ?? 0) + 1);
  }

  // Keep top results diverse across channels so no single massive ATS board crowds out YC / Ashby / HN / Remote boards
  const perChannelCap = Math.max(15, Math.ceil(limit / 3));
  const pickedPerChannel = new Map<WideJobChannelId, number>();
  const diverseTop: WideJobResult[] = [];
  const overflow: WideJobResult[] = [];
  for (const item of ranked) {
    const used = pickedPerChannel.get(item.channel) ?? 0;
    if (used < perChannelCap) {
      pickedPerChannel.set(item.channel, used + 1);
      diverseTop.push(item);
    } else {
      overflow.push(item);
    }
  }
  const finalResults = [...diverseTop, ...overflow].slice(0, limit);

  // Record the top shown URLs as seen so tomorrow's search surfaces newly posted roles first
  const newlyShownUrls = finalResults
    .slice(0, 30)
    .map((r) => r.url.trim().toLowerCase().replace(/\/+$/, ""))
    .filter((u) => !seenUrls.has(u));
  if (newlyShownUrls.length > 0) {
    void addDismissedKeys("jobs_seen", newlyShownUrls).catch(() => {});
  }

  const channelStats: WideChannelStat[] = settled.map(({ channel, ok }) => ({
    channel,
    label: CHANNEL_LABEL_MAP.get(channel) ?? channel,
    count: channelCounts.get(channel) ?? 0,
    ok,
  }));

  return {
    query,
    location,
    timeframe,
    totalFound: ranked.length,
    results: finalResults,
    channelStats,
    profileSkillsUsed: profileSkills.slice(0, 10),
    searchedAt: new Date(nowMs).toISOString(),
  };
}
