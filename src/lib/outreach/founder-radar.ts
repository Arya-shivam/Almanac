import "server-only";

import dns from "node:dns/promises";

import { loadDismissedKeys } from "@/lib/dismissed-cards";
import { loadProfileJobKeywords } from "@/lib/job-search/profile-keywords-data";
import { extractEmailsFromText } from "@/lib/outreach/bookmark-leads";
import { prisma } from "@/lib/prisma";
import { loadProfile } from "@/lib/profile-data";
import { lookUpSite } from "@/lib/startups/emails";
import { getSitePage } from "@/lib/startups/http";
import { robotsAllowed } from "@/lib/startups/robots";

export type FounderRadarSource = "yc" | "show_hn" | "product_hunt" | "funding" | "hn_hiring";

export const FOUNDER_RADAR_SOURCES: ReadonlyArray<{
  id: FounderRadarSource;
  label: string;
  description: string;
}> = [
  { id: "yc", label: "YC Startups", description: "Recent Y Combinator batches (2024–2026) actively hiring with small teams" },
  { id: "show_hn", label: "Show HN Launches", description: "Fresh developer tools & AI startups launched by founders on Hacker News" },
  { id: "product_hunt", label: "Product Hunt", description: "Daily product launches with maker hooks" },
  { id: "funding", label: "Freshly Funded", description: "Recent Seed & Series A announcements from startup news feeds" },
  { id: "hn_hiring", label: "HN Who's Hiring", description: "Direct-from-founder Hacker News hiring posts" },
];

export type EmailConfidence = "verified" | "published" | "pattern_mx" | "role_alias";

export type DiscoveredContact = {
  name: string;
  title: string;
  email: string;
  confidence: EmailConfidence;
  source: string;
  linkedinUrl?: string;
  mxProvider?: string;
};

export type FounderRadarLead = {
  id: string;
  source: FounderRadarSource;
  sourceLabel: string;
  company: string;
  website: string;
  domain: string;
  stage: string;
  hook: string;
  oneLiner: string;
  location: string;
  remote: boolean;
  postedAt: string | null;
  sourceUrl: string;
  founderName: string;
  founderTitle: string;
  contacts: DiscoveredContact[];
  matchScore: number;
  matchedSkills: string[];
  proofOfWork: string;
  alreadyContacted: boolean;
};

export type FounderRadarScanResult = {
  leads: FounderRadarLead[];
  sourceCounts: Record<FounderRadarSource, number>;
  scannedAt: string;
};

export type FreeEnrichmentResult = {
  founderName: string;
  founderTitle: string;
  domain: string;
  mxOk: boolean;
  mxProvider: string | null;
  contacts: DiscoveredContact[];
  notes: string[];
};

type RawRadarLead = {
  source: FounderRadarSource;
  company: string;
  website: string;
  stage: string;
  hook: string;
  oneLiner: string;
  location: string;
  remote: boolean;
  postedAt: string | null;
  sourceUrl: string;
  founderName: string;
  founderTitle: string;
  explicitEmails: string[];
  tags: string[];
};

const CACHE_TTL_MS = 10 * 60 * 1000;
const sourceCache = new Map<string, { at: number; items: RawRadarLead[] }>();

const SOURCE_LABELS = new Map(FOUNDER_RADAR_SOURCES.map((s) => [s.id, s.label]));

const CONSUMER_DOMAINS = new Set([
  "gmail.com", "googlemail.com", "yahoo.com", "outlook.com", "hotmail.com",
  "icloud.com", "proton.me", "protonmail.com", "github.com", "x.com", "twitter.com",
  "linkedin.com", "ycombinator.com", "news.ycombinator.com", "producthunt.com",
  "techcrunch.com", "inc42.com", "medium.com", "substack.com", "notion.so",
]);

/** Extracts a clean root hostname (without `www.`) from any website URL, or `""` for social/aggregator domains. */
export function extractDomain(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) return "";
  try {
    const url = new URL(/^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`);
    const host = url.hostname.toLowerCase().replace(/^www\./, "");
    if (!host || !host.includes(".") || CONSUMER_DOMAINS.has(host)) return "";
    return host;
  } catch {
    return "";
  }
}

function normalizeAsciiToken(raw: string): string {
  return raw
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
}

/**
 * Generates ranked startup founder email patterns (`first@domain`, `first.last@domain`, `flast@domain`, `founders@domain`).
 * For startups under ~50 people, `first@domain` is by far the most common founder address.
 */
export function generateFounderEmailPatterns(fullName: string, domain: string): string[] {
  const cleanDomain = domain.trim().toLowerCase().replace(/^www\./, "");
  if (!cleanDomain || !cleanDomain.includes(".") || CONSUMER_DOMAINS.has(cleanDomain)) return [];

  const parts = fullName
    .replace(/\([^)]*\)/g, " ")
    .split(/\s+/)
    .map(normalizeAsciiToken)
    .filter((p) => p.length >= 1 && !/^(dr|mr|ms|mrs|ceo|cto|founder|cofounder)$/.test(p));

  const out: string[] = [];
  if (parts.length >= 1) {
    const first = parts[0]!;
    if (first.length >= 2) out.push(`${first}@${cleanDomain}`);
    if (parts.length >= 2) {
      const last = parts[parts.length - 1]!;
      if (last.length >= 2) {
        out.push(`${first}.${last}@${cleanDomain}`);
        out.push(`${first[0]}${last}@${cleanDomain}`);
      }
    }
  }
  out.push(`founders@${cleanDomain}`);
  return [...new Set(out)];
}

/** Identifies the mail host provider from MX records. */
export function detectMxProvider(records: ReadonlyArray<{ exchange: string; priority: number }>): string | null {
  if (records.length === 0) return null;
  const exchanges = records.map((r) => r.exchange.toLowerCase()).join(" ");
  if (exchanges.includes("google") || exchanges.includes("gmail-smtp")) return "Google Workspace";
  if (exchanges.includes("outlook") || exchanges.includes("protection.outlook")) return "Microsoft 365";
  if (exchanges.includes("protonmail")) return "Proton Mail";
  if (exchanges.includes("fastmail")) return "Fastmail";
  if (exchanges.includes("zoho")) return "Zoho Mail";
  if (exchanges.includes("mimecast") || exchanges.includes("pphosted")) return "Enterprise MX";
  return "Custom MX";
}

function stripTags(raw: string): string {
  return raw
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/<[^>]+>/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/\s+/g, " ")
    .trim();
}

/** Parses Product Hunt Atom feed entries into structured founder launch leads. */
export function parseProductHuntAtom(xml: string): RawRadarLead[] {
  const entries = [...xml.matchAll(/<entry>([\s\S]*?)<\/entry>/gi)];
  const leads: RawRadarLead[] = [];

  for (const [, block] of entries.slice(0, 25)) {
    const title = stripTags(block.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? "");
    const link = block.match(/<link[^>]*href="([^"]+)"/i)?.[1]?.trim() ?? "";
    const author = stripTags(block.match(/<author>[\s\S]*?<name>([\s\S]*?)<\/name>[\s\S]*?<\/author>/i)?.[1] ?? "");
    const published = block.match(/<published>([^<]+)<\/published>/i)?.[1]?.trim() ?? null;
    const contentRaw = block.match(/<content[^>]*>([\s\S]*?)<\/content>/i)?.[1] ?? "";
    const contentText = stripTags(contentRaw);
    if (!title || !link) continue;

    // Extract first external non-PH link if present in content
    const externalUrlMatch = contentRaw.match(/href="(https?:\/\/(?!www\.producthunt\.com|producthunt\.com)[^"]+)"/i);
    const website = externalUrlMatch?.[1]?.trim() ?? "";

    leads.push({
      source: "product_hunt",
      company: title.slice(0, 80),
      website,
      stage: "Product Hunt Launch",
      hook: `Just launched on Product Hunt: ${title}${contentText ? ` — ${contentText.slice(0, 140)}` : ""}`,
      oneLiner: contentText.slice(0, 220) || title,
      location: "Remote / Global",
      remote: true,
      postedAt: published && !Number.isNaN(Date.parse(published)) ? new Date(published).toISOString() : null,
      sourceUrl: link,
      founderName: author,
      founderTitle: author ? "Maker / Founder" : "",
      explicitEmails: extractEmailsFromText(contentText),
      tags: ["Product Hunt", "Launch"],
    });
  }
  return leads;
}

const FUNDING_HEADLINE_RE =
  /\b(raises?|raised|secures?|secured|bags?|closes?|closed|lands?|snags?|nabs?)\s+\$?[\d.,]+\s*(?:m|million|k|b|billion|cr|crore)?|\b(seed|pre-seed|series\s+[a-c])\b/i;

/** Parses startup funding RSS feeds (TechCrunch / Inc42) into high-intent Seed/Series A leads. */
export function parseFundingRss(xml: string, feedName: string): RawRadarLead[] {
  const items = [...xml.matchAll(/<item>([\s\S]*?)<\/item>/gi)];
  const leads: RawRadarLead[] = [];

  for (const [, block] of items.slice(0, 30)) {
    const title = stripTags(block.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? "");
    const link = stripTags(block.match(/<link[^>]*>([\s\S]*?)<\/link>/i)?.[1] ?? "");
    const pubDate = stripTags(block.match(/<pubDate[^>]*>([\s\S]*?)<\/pubDate>/i)?.[1] ?? "");
    const desc = stripTags(block.match(/<description[^>]*>([\s\S]*?)<\/description>/i)?.[1] ?? "");
    if (!title || !link || !FUNDING_HEADLINE_RE.test(title)) continue;

    // Extract likely startup name from start of funding headline: "Acme AI raises $5M seed..."
    const nameMatch = /^([A-Z][A-Za-z0-9.\- ]{1,36}?)(?:\s+(?:raises?|raised|secures?|secured|bags?|closes?|closed|lands?|snags?|nabs?|gets?|scores?|announces?|launches?)\b|,|:)/i.exec(
      title.replace(/^(?:exclusive|breaking|yc-backed|ai startup|startup)\s*[:\-–—]?\s*/i, ""),
    );
    const company = nameMatch?.[1]?.trim() || title.split(/\s+/).slice(0, 3).join(" ");
    if (company.length < 2) continue;

    const roundMatch = /\b(pre-seed|seed|series\s+[a-c])\b/i.exec(`${title} ${desc}`);
    const stage = roundMatch ? `${roundMatch[1]!.replace(/\b\w/g, (c) => c.toUpperCase())} · ${feedName}` : `Funded · ${feedName}`;
    const isIndia = /\b(india|bengaluru|bangalore|mumbai|delhi|hyderabad|gurugram|pune|inc42)\b/i.test(
      `${title} ${desc} ${feedName}`,
    );

    leads.push({
      source: "funding",
      company: company.slice(0, 80),
      website: "",
      stage,
      hook: title.slice(0, 180),
      oneLiner: desc.slice(0, 240) || title,
      location: isIndia ? "India" : "Global / Remote",
      remote: true,
      postedAt: pubDate && !Number.isNaN(Date.parse(pubDate)) ? new Date(pubDate).toISOString() : null,
      sourceUrl: link,
      founderName: "",
      founderTitle: "Founder / CEO",
      explicitEmails: extractEmailsFromText(desc),
      tags: ["Funding", feedName],
    });
  }
  return leads;
}

/** Extracts founder/CTO names from a startup's HTML (JSON-LD Person entries or clear founder bio lines). */
export function extractFoundersFromHtml(html: string): Array<{ name: string; title: string }> {
  const found: Array<{ name: string; title: string }> = [];
  const seen = new Set<string>();
  const push = (name: string, title: string) => {
    const cleanName = name.replace(/\s+/g, " ").trim();
    if (cleanName.length < 4 || cleanName.length > 48 || !/^[A-Z][a-z]+(?:\s+[A-Z][a-z'-]+){1,2}$/.test(cleanName)) {
      return;
    }
    const key = cleanName.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    found.push({ name: cleanName, title: title.trim() || "Founder" });
  };

  // 1. JSON-LD Person schema (common on startup /about & YC pages)
  for (const [, rawJson] of html.matchAll(/<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    try {
      const parsed = JSON.parse(rawJson);
      const nodes = Array.isArray(parsed) ? parsed : [parsed];
      for (const node of nodes) {
        const candidates = [
          ...(Array.isArray(node?.founder) ? node.founder : node?.founder ? [node.founder] : []),
          ...(Array.isArray(node?.founders) ? node.founders : []),
          ...(node?.["@type"] === "Person" ? [node] : []),
        ];
        for (const p of candidates) {
          if (typeof p?.name === "string") {
            push(p.name, typeof p.jobTitle === "string" ? p.jobTitle : "Founder");
          }
        }
      }
    } catch {
      // Ignore invalid JSON-LD blocks
    }
  }

  // 2. Visible text patterns: "Jane Doe, Co-Founder & CTO" or "Jane Doe — Founder"
  const plain = stripTags(html).slice(0, 25_000);
  const pattern =
    /\b([A-Z][a-z]{1,18}\s+[A-Z][a-z'-]{1,20})\s*(?:[,|—–\-•]\s*|\s+is\s+(?:the\s+)?)(Co-?Founder(?:\s*(?:&|and)\s*(?:CEO|CTO))?|Founder(?:\s*(?:&|and)\s*(?:CEO|CTO))?|CTO|Chief Technology Officer|CEO)\b/g;
  for (const m of plain.matchAll(pattern)) {
    push(m[1]!, m[2]!);
    if (found.length >= 4) break;
  }

  return found;
}

/** Scores a startup lead against the user's profile skills, headline, and projects, returning the best proof-of-work line. */
export function scoreFounderLead(
  lead: Pick<RawRadarLead, "company" | "oneLiner" | "hook" | "tags" | "stage" | "remote" | "location" | "explicitEmails">,
  profileCtx: {
    skills: readonly string[];
    roles: readonly string[];
    projects: ReadonlyArray<{ name: string; bullets: string }>;
    experiences: ReadonlyArray<{ role: string; company: string; bullets: string }>;
  },
): { score: number; matchedSkills: string[]; proofOfWork: string } {
  const hay = `${lead.company} ${lead.oneLiner} ${lead.hook} ${lead.tags.join(" ")} ${lead.stage}`.toLowerCase();

  const matchedSkills: string[] = [];
  for (const rawSkill of profileCtx.skills) {
    const s = rawSkill.trim();
    if (s.length < 2) continue;
    const lower = s.toLowerCase();
    const hit =
      lower.length <= 2
        ? new RegExp(`(?:^|[^a-z0-9])${lower.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?:$|[^a-z0-9])`, "i").test(hay)
        : hay.includes(lower);
    if (hit && !matchedSkills.some((m) => m.toLowerCase() === lower)) {
      matchedSkills.push(s);
    }
  }

  // Find the user's most relevant project or experience to use as a Backdoor proof-of-work hook
  let bestProof = "";
  let bestProofOverlap = 0;
  const leadTokens = new Set(
    hay
      .replace(/[^a-z0-9+#]+/g, " ")
      .split(/\s+/)
      .filter((t) => t.length >= 3),
  );

  for (const proj of profileCtx.projects) {
    const firstBullet = proj.bullets.split(/\r?\n/).map((l) => l.replace(/^[-•*]\s*/, "").trim()).find(Boolean) ?? "";
    const text = `${proj.name} ${firstBullet}`.toLowerCase();
    let overlap = 0;
    for (const tok of leadTokens) {
      if (text.includes(tok)) overlap++;
    }
    if (overlap > bestProofOverlap || (!bestProof && proj.name)) {
      bestProofOverlap = overlap;
      bestProof = firstBullet ? `Built ${proj.name} (${firstBullet.slice(0, 120)})` : `Built ${proj.name}`;
    }
  }

  for (const exp of profileCtx.experiences) {
    const firstBullet = exp.bullets.split(/\r?\n/).map((l) => l.replace(/^[-•*]\s*/, "").trim()).find(Boolean) ?? "";
    const text = `${exp.role} ${exp.company} ${firstBullet}`.toLowerCase();
    let overlap = 0;
    for (const tok of leadTokens) {
      if (text.includes(tok)) overlap++;
    }
    if (overlap > bestProofOverlap) {
      bestProofOverlap = overlap;
      bestProof = firstBullet
        ? `${exp.role} at ${exp.company}: ${firstBullet.slice(0, 120)}`
        : `${exp.role} at ${exp.company}`;
    }
  }

  const isTechStartup = /\b(ai|llm|agent|devtool|developer|api|infra|cloud|saas|data|backend|software|code|platform|fintech|security|database|automation|analytics)\b/i.test(
    hay,
  );
  const isRecentYc = /YC\s+[WSF]2[456]/i.test(lead.stage);
  const hasExplicitEmail = lead.explicitEmails.length > 0;

  let score = 44;
  score += Math.min(28, matchedSkills.length * 7);
  if (isTechStartup) score += 10;
  if (isRecentYc) score += 8;
  if (hasExplicitEmail) score += 6;
  if (lead.remote) score += 4;

  return {
    score: Math.max(10, Math.min(99, score)),
    matchedSkills: matchedSkills.slice(0, 5),
    proofOfWork: bestProof,
  };
}

// ─── Live Free Signal Fetchers ───────────────────────────────────────────────

async function fetchJsonSafe<T>(url: string, timeoutMs = 6_500): Promise<T | null> {
  try {
    const res = await fetch(url, {
      headers: { accept: "application/json", "user-agent": "Almanac/1.9 (career workspace)" },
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
      headers: { accept: "application/atom+xml, application/rss+xml, application/xml, text/xml, */*", "user-agent": "Almanac/1.9 (career workspace)" },
      signal: AbortSignal.timeout(timeoutMs),
      cache: "no-store",
    });
    if (!res.ok) return null;
    return await res.text();
  } catch {
    return null;
  }
}

function getCached(key: string): RawRadarLead[] | null {
  const hit = sourceCache.get(key);
  if (!hit) return null;
  if (Date.now() - hit.at > CACHE_TTL_MS) {
    sourceCache.delete(key);
    return null;
  }
  return hit.items;
}

function setCached(key: string, items: RawRadarLead[]): RawRadarLead[] {
  sourceCache.set(key, { at: Date.now(), items });
  return items;
}

async function fetchYcRadarLeads(): Promise<RawRadarLead[]> {
  const cached = getCached("yc");
  if (cached) return cached;

  type YcCompany = {
    name?: string;
    slug?: string;
    website?: string;
    all_locations?: string;
    one_liner?: string;
    team_size?: number | null;
    industry?: string;
    tags?: string[];
    regions?: string[];
    batch?: string;
    status?: string;
    isHiring?: boolean;
  };

  const data = await fetchJsonSafe<YcCompany[]>("https://yc-oss.github.io/api/companies/hiring.json", 7_500);
  if (!Array.isArray(data)) return [];

  const shortenBatch = (b: string) => {
    const m = /^(Winter|Summer|Fall|Spring)\s+(\d{4})$/i.exec(b.trim());
    return m ? `${m[1]![0]!.toUpperCase()}${m[2]!.slice(-2)}` : b.trim();
  };

  // Focus on small, founder-accessible teams (<= 50 people) in recent batches (2024–2026)
  const picked = data
    .filter((c) => c.isHiring && c.status === "Active" && c.name && c.slug && (!c.team_size || c.team_size <= 60))
    .sort((a, b) => {
      const scoreBatch = (s?: string) => (/2026/.test(s ?? "") ? 4 : /2025/.test(s ?? "") ? 3 : /2024/.test(s ?? "") ? 2 : 1);
      const diff = scoreBatch(b.batch) - scoreBatch(a.batch);
      if (diff !== 0) return diff;
      return (a.team_size ?? 20) - (b.team_size ?? 20);
    })
    .slice(0, 60);

  const items: RawRadarLead[] = picked.map((c) => {
    const batch = c.batch ? `YC ${shortenBatch(c.batch)}` : "YC";
    const remote = (c.regions ?? []).some((r) => /remote/i.test(r)) || /\bremote\b/i.test(c.all_locations ?? "");
    const teamText = c.team_size ? `team of ${c.team_size}` : "small team";
    return {
      source: "yc",
      company: c.name!.trim(),
      website: c.website?.trim() ?? "",
      stage: batch,
      hook: `${batch} startup (${teamText}) actively hiring — ${c.one_liner?.trim() || c.industry || "building in tech"}`,
      oneLiner: c.one_liner?.trim() || `${batch} startup`,
      location: c.all_locations?.trim() || (remote ? "Remote" : "See YC page"),
      remote,
      postedAt: null,
      sourceUrl: `https://www.ycombinator.com/companies/${encodeURIComponent(c.slug!)}`,
      founderName: "",
      founderTitle: "Founder",
      explicitEmails: [],
      tags: [batch, c.industry || "", ...(c.tags ?? []).slice(0, 3)].filter(Boolean),
    };
  });

  return setCached("yc", items);
}

async function fetchShowHnLeads(): Promise<RawRadarLead[]> {
  const cached = getCached("show_hn");
  if (cached) return cached;

  type AlgoliaRes = {
    hits?: Array<{
      objectID: string;
      title?: string;
      url?: string;
      author?: string;
      story_text?: string;
      created_at?: string;
      points?: number;
    }>;
  };

  const sinceSec = Math.floor((Date.now() - 14 * 86_400_000) / 1000);
  const data = await fetchJsonSafe<AlgoliaRes>(
    `https://hn.algolia.com/api/v1/search_by_date?tags=show_hn&numericFilters=created_at_i>${sinceSec},points>5&hitsPerPage=30`,
    6_500,
  );
  if (!data?.hits) return [];

  const items: RawRadarLead[] = data.hits
    .filter((h) => h.title)
    .map((h) => {
      const cleanTitle = h.title!.replace(/^Show HN:\s*/i, "").trim();
      const split = cleanTitle.split(/\s+[–—\-:]\s+|;\s+|:\s+/);
      const company = (split[0] && split[0].length <= 42 ? split[0] : cleanTitle.slice(0, 36)).trim();
      const body = stripTags(h.story_text ?? "");
      return {
        source: "show_hn",
        company,
        website: h.url?.trim() ?? "",
        stage: "Show HN Launch",
        hook: `Launched on Show HN: ${cleanTitle.slice(0, 150)}`,
        oneLiner: body.slice(0, 220) || cleanTitle,
        location: "Remote / Global",
        remote: true,
        postedAt: h.created_at ?? null,
        sourceUrl: `https://news.ycombinator.com/item?id=${h.objectID}`,
        founderName: h.author ?? "",
        founderTitle: "Founder (HN)",
        explicitEmails: extractEmailsFromText(body),
        tags: ["Show HN", "Founder Launch"],
      };
    });

  return setCached("show_hn", items);
}

async function fetchProductHuntLeads(): Promise<RawRadarLead[]> {
  const cached = getCached("product_hunt");
  if (cached) return cached;
  const xml = await fetchTextSafe("https://www.producthunt.com/feed", 6_500);
  if (!xml) return [];
  return setCached("product_hunt", parseProductHuntAtom(xml));
}

async function fetchFundingLeads(): Promise<RawRadarLead[]> {
  const cached = getCached("funding");
  if (cached) return cached;
  const [tc, inc42] = await Promise.all([
    fetchTextSafe("https://techcrunch.com/category/venture/feed/", 6_500),
    fetchTextSafe("https://inc42.com/buzz/feed/", 6_500),
  ]);
  const merged = [
    ...(tc ? parseFundingRss(tc, "TechCrunch") : []),
    ...(inc42 ? parseFundingRss(inc42, "Inc42") : []),
  ];
  return setCached("funding", merged);
}

async function fetchHnHiringLeads(): Promise<RawRadarLead[]> {
  const rows = await prisma.startup
    .findMany({
      where: { status: { in: ["NEW", "SAVED"] } },
      orderBy: [{ postedAt: "desc" }, { score: "desc" }],
      take: 35,
    })
    .catch(() => []);

  return rows
    .filter((s) => {
      // Filter out job-seeker comments (e.g. "Location: Costa Rica / Remote: Yes / Technologies: ...")
      const name = s.company.trim();
      if (/^(location|remote|willing to relocate|technologies|résumé|resume|email|seeking|looking for)\s*:/i.test(name)) {
        return false;
      }
      if (/^remote:\s*(yes|no)/i.test(s.summary.trim())) return false;
      return true;
    })
    .map((s) => {
    const storedEmails = Array.isArray(s.emails)
      ? s.emails
          .map((e) => (typeof (e as { email?: unknown })?.email === "string" ? String((e as { email: string }).email) : ""))
          .filter(Boolean)
      : [];
    const firstLink =
      Array.isArray(s.links) && s.links.length > 0 && typeof (s.links[0] as { url?: unknown })?.url === "string"
        ? String((s.links[0] as { url: string }).url)
        : "";
    return {
      source: "hn_hiring" as const,
      company: s.company,
      website: s.website,
      stage: s.stage || (s.source === "YC" ? "YC Job" : "HN Who's Hiring"),
      hook: s.summary || `Hiring directly on ${s.source}`,
      oneLiner: s.details.slice(0, 220) || s.summary,
      location: s.location || (s.remote ? "Remote" : "See post"),
      remote: Boolean(s.remote),
      postedAt: (s.postedAt ?? s.seenAt).toISOString(),
      sourceUrl: firstLink || s.website || "https://news.ycombinator.com",
      founderName: "",
      founderTitle: "Hiring Team / Founder",
      explicitEmails: [...new Set([...storedEmails, ...extractEmailsFromText(s.details)])],
      tags: [s.source, s.stage].filter(Boolean),
    };
  });
}

function stableLeadId(source: string, company: string, url: string): string {
  let h = 2166136261;
  const key = `${source}:${company.toLowerCase()}:${url}`;
  for (let i = 0; i < key.length; i++) {
    h ^= key.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return `radar-${(h >>> 0).toString(36)}`;
}

/**
 * Scans free early-stage startup & founder signals, scores every startup against the user's
 * Profile + Base Resume + Projects, and flags startups already contacted in ColdEmail.
 */
export async function scanFounderRadar(options?: {
  sources?: FounderRadarSource[];
  query?: string;
  limit?: number;
}): Promise<FounderRadarScanResult> {
  const sources: FounderRadarSource[] =
    options?.sources && options.sources.length > 0
      ? options.sources
      : FOUNDER_RADAR_SOURCES.map((s) => s.id);
  const query = options?.query?.trim().toLowerCase() ?? "";
  const limit = Math.min(80, Math.max(10, options?.limit ?? 40));

  const [profile, kw, existingCold, dismissedRadar] = await Promise.all([
    loadProfile().catch(() => null),
    loadProfileJobKeywords().catch(() => ({ query: "", skills: [] as string[], city: "", country: "us" as const, source: "fallback" as const })),
    prisma.coldEmail.findMany({ select: { company: true, toEmail: true } }).catch(() => []),
    loadDismissedKeys("founder_radar"),
  ]);

  const allSkills = [
    ...new Set([
      ...(profile?.skills.map((s) => s.name) ?? []),
      ...kw.skills,
    ].filter(Boolean)),
  ];

  const profileCtx = {
    skills: allSkills,
    roles: profile?.experience.map((e) => e.role).filter(Boolean) ?? [],
    projects: profile?.projects.map((p) => ({ name: p.name, bullets: p.bullets })) ?? [],
    experiences: profile?.experience.map((e) => ({ role: e.role, company: e.company, bullets: e.bullets })) ?? [],
  };

  const contactedCompanies = new Set(existingCold.map((c) => c.company.trim().toLowerCase()).filter(Boolean));
  const contactedDomains = new Set(
    existingCold
      .map((c) => c.toEmail.split("@")[1]?.trim().toLowerCase() ?? "")
      .filter((d) => d && !CONSUMER_DOMAINS.has(d)),
  );

  const fetcherMap: Record<FounderRadarSource, () => Promise<RawRadarLead[]>> = {
    yc: fetchYcRadarLeads,
    show_hn: fetchShowHnLeads,
    product_hunt: fetchProductHuntLeads,
    funding: fetchFundingLeads,
    hn_hiring: fetchHnHiringLeads,
  };

  const settled = await Promise.all(
    sources.map(async (source) => {
      const items = await fetcherMap[source]().catch(() => [] as RawRadarLead[]);
      return { source, items };
    }),
  );

  const sourceCounts: Record<FounderRadarSource, number> = {
    yc: 0,
    show_hn: 0,
    product_hunt: 0,
    funding: 0,
    hn_hiring: 0,
  };

  const deduped = new Map<string, FounderRadarLead>();

  for (const { source, items } of settled) {
    for (const raw of items) {
      if (query) {
        const qHay = `${raw.company} ${raw.oneLiner} ${raw.hook} ${raw.stage} ${raw.location} ${raw.tags.join(" ")}`.toLowerCase();
        const terms = query.split(/\s+/).filter((t) => t.length >= 2);
        if (terms.length > 0 && !terms.some((t) => qHay.includes(t))) continue;
      }

      const domain = extractDomain(raw.website);
      const { score, matchedSkills, proofOfWork } = scoreFounderLead(raw, profileCtx);
      const contacts: DiscoveredContact[] = raw.explicitEmails.map((email) => ({
        name: raw.founderName,
        title: raw.founderTitle,
        email,
        confidence: "verified",
        source: SOURCE_LABELS.get(source) ?? source,
      }));

      const key = domain || raw.company.toLowerCase().replace(/[^a-z0-9]/g, "");
      if (!key || dismissedRadar.has(key)) continue;
      const prev = deduped.get(key);
      if (prev && prev.matchScore >= score && prev.contacts.length >= contacts.length) continue;

      deduped.set(key, {
        id: stableLeadId(source, raw.company, raw.sourceUrl),
        source,
        sourceLabel: SOURCE_LABELS.get(source) ?? source,
        company: raw.company,
        website: raw.website,
        domain,
        stage: raw.stage,
        hook: raw.hook,
        oneLiner: raw.oneLiner,
        location: raw.location,
        remote: raw.remote,
        postedAt: raw.postedAt,
        sourceUrl: raw.sourceUrl,
        founderName: raw.founderName,
        founderTitle: raw.founderTitle,
        contacts,
        matchScore: score,
        matchedSkills,
        proofOfWork,
        alreadyContacted:
          contactedCompanies.has(raw.company.trim().toLowerCase()) ||
          (Boolean(domain) && contactedDomains.has(domain)),
      });
    }
  }

  const ranked = [...deduped.values()].sort((a, b) => {
    if (a.alreadyContacted !== b.alreadyContacted) return a.alreadyContacted ? 1 : -1;
    if (b.contacts.length > 0 !== a.contacts.length > 0) return b.contacts.length > 0 ? 1 : -1;
    if (b.matchScore !== a.matchScore) return b.matchScore - a.matchScore;
    const aTs = a.postedAt ? Date.parse(a.postedAt) : 0;
    const bTs = b.postedAt ? Date.parse(b.postedAt) : 0;
    return bTs - aTs;
  });

  for (const item of ranked) {
    sourceCounts[item.source] = (sourceCounts[item.source] ?? 0) + 1;
  }

  // Keep top results diverse across sources so YC doesn't crowd out Show HN / Product Hunt / Funding
  const perSourceCap = Math.max(8, Math.ceil(limit / 3));
  const used = new Map<FounderRadarSource, number>();
  const diverse: FounderRadarLead[] = [];
  const overflow: FounderRadarLead[] = [];
  for (const item of ranked) {
    const n = used.get(item.source) ?? 0;
    if (n < perSourceCap) {
      used.set(item.source, n + 1);
      diverse.push(item);
    } else {
      overflow.push(item);
    }
  }

  return {
    leads: [...diverse, ...overflow].slice(0, limit),
    sourceCounts,
    scannedAt: new Date().toISOString(),
  };
}

// ─── Free 3-Tier Founder Contact Waterfall ───────────────────────────────────

async function lookupGitHubPublicEmail(slug: string, domain: string): Promise<{ name: string; email: string } | null> {
  const cleanSlug = slug.toLowerCase().replace(/[^a-z0-9-]/g, "");
  if (!cleanSlug || cleanSlug.length < 2) return null;

  type GhUser = { name?: string | null; email?: string | null; type?: string };
  const user = await fetchJsonSafe<GhUser>(`https://api.github.com/users/${encodeURIComponent(cleanSlug)}`, 4_500);
  if (user?.email && !user.email.includes("noreply")) {
    return { name: user.name?.trim() || "", email: user.email.trim().toLowerCase() };
  }

  // If it's an Organization, inspect public members for a public email on the company domain
  if (user?.type === "Organization") {
    type GhMember = { login?: string };
    const members = await fetchJsonSafe<GhMember[]>(
      `https://api.github.com/orgs/${encodeURIComponent(cleanSlug)}/public_members?per_page=5`,
      4_500,
    );
    for (const member of members ?? []) {
      if (!member.login) continue;
      const profile = await fetchJsonSafe<GhUser>(`https://api.github.com/users/${encodeURIComponent(member.login)}`, 4_000);
      if (profile?.email && !profile.email.includes("noreply")) {
        const lower = profile.email.trim().toLowerCase();
        if (!domain || lower.endsWith(`@${domain}`)) {
          return { name: profile.name?.trim() || member.login, email: lower };
        }
      }
    }
  }
  return null;
}

/**
 * Runs the Free 3-Tier Founder Email Discovery Waterfall for a startup:
 *   Tier 1: Explicit emails + founder names from source text & startup website (`/`, `/about`, `/team`, `/careers`, `/contact`)
 *   Tier 2: Public GitHub org / maker profile email
 *   Tier 3: DNS MX verification + ranked startup founder email patterns (`first@domain`, `first.last@domain`, `founders@domain`)
 */
export async function discoverFounderContactFree(input: {
  company: string;
  website: string;
  founderName?: string;
  sourceText?: string;
}): Promise<FreeEnrichmentResult> {
  const domain = extractDomain(input.website);
  let founderName = input.founderName?.trim() ?? "";
  let founderTitle = "";
  const contacts: DiscoveredContact[] = [];
  const notes: string[] = [];
  const seenEmails = new Set<string>();

  const pushContact = (c: DiscoveredContact) => {
    const key = c.email.trim().toLowerCase();
    if (!key || seenEmails.has(key)) return;
    seenEmails.add(key);
    contacts.push({ ...c, email: key });
  };

  // Tier 1a: Explicit emails from source text
  if (input.sourceText) {
    for (const email of extractEmailsFromText(input.sourceText)) {
      pushContact({
        name: founderName,
        title: founderTitle || "Founder / Contact",
        email,
        confidence: "verified",
        source: "Source post",
      });
    }
  }

  // Tier 1b: Polite site lookup (robots.txt-respecting) for published emails + founder names
  if (domain && input.website) {
    const siteUrl = /^https?:\/\//i.test(input.website) ? input.website : `https://${domain}`;
    const lookup = await lookUpSite(siteUrl, { people: true }).catch(() => null);
    if (lookup) {
      for (const found of lookup.emails) {
        const isRole = /^(jobs|careers|hiring|hello|hi|team|contact|info|founders)@/i.test(found.email);
        pushContact({
          name: isRole ? "" : founderName,
          title: found.label,
          email: found.email,
          confidence: isRole ? "role_alias" : "published",
          source: `Website (${found.from.replace(/^https?:\/\/(www\.)?/, "")})`,
        });
      }
      if (lookup.noApplicationsFrom) {
        notes.push(`Site note: ${lookup.noApplicationsFrom}`);
      }
    }

    // Try extracting founder name from homepage or /about if not already known
    if (!founderName) {
      const origin = new URL(siteUrl).origin;
      for (const path of ["/about", "/team", ""]) {
        const url = `${origin}${path}`;
        if (!(await robotsAllowed(url).catch(() => false))) continue;
        const page = await getSitePage(url, { timeoutMs: 5_000 }).catch(() => null);
        if (!page?.ok) continue;
        const people = extractFoundersFromHtml(page.html);
        if (people.length > 0) {
          founderName = people[0]!.name;
          founderTitle = people[0]!.title;
          notes.push(`Found ${founderName} (${founderTitle}) on ${domain}${path || "/"}`);
          break;
        }
      }
    }
  }

  // Tier 2: Public GitHub org/user lookup
  const slug = domain ? domain.split(".")[0]! : input.company.toLowerCase().replace(/[^a-z0-9]/g, "");
  const gh = await lookupGitHubPublicEmail(slug, domain).catch(() => null);
  if (gh) {
    if (!founderName && gh.name) founderName = gh.name;
    pushContact({
      name: gh.name || founderName,
      title: founderTitle || "GitHub Maintainer",
      email: gh.email,
      confidence: "verified",
      source: "Public GitHub profile",
    });
  }

  // Tier 3: DNS MX verification + ranked founder email pattern candidates
  let mxOk = false;
  let mxProvider: string | null = null;
  if (domain) {
    try {
      const mx = await dns.resolveMx(domain);
      if (mx.length > 0) {
        mxOk = true;
        mxProvider = detectMxProvider(mx);
        notes.push(`MX verified for ${domain}${mxProvider ? ` (${mxProvider})` : ""}`);
        const patterns = generateFounderEmailPatterns(founderName, domain);
        for (const email of patterns) {
          const isFoundersAlias = email.startsWith("founders@");
          pushContact({
            name: isFoundersAlias ? "" : founderName,
            title: isFoundersAlias ? "Founders alias" : founderTitle || "Founder",
            email,
            confidence: isFoundersAlias ? "role_alias" : "pattern_mx",
            source: mxProvider ? `Pattern · ${mxProvider} MX` : "Pattern · MX verified",
            mxProvider: mxProvider ?? undefined,
          });
        }
      }
    } catch {
      notes.push(`No MX mail records detected for ${domain}`);
    }
  } else {
    notes.push("No company domain found yet — use Monid Lookup to find the founder's LinkedIn profile & email.");
  }

  return {
    founderName,
    founderTitle,
    domain,
    mxOk,
    mxProvider,
    contacts: contacts.slice(0, 8),
    notes,
  };
}
