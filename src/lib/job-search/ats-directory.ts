import "server-only";

import { prisma } from "@/lib/prisma";

export type WatchlistAtsKind =
  | "greenhouse"
  | "ashby"
  | "lever"
  | "smartrecruiters"
  | "workable"
  | "careers";

export type WatchlistCompany = {
  id: string;
  company: string;
  url: string;
  ats: WatchlistAtsKind;
  slug: string;
  addedAt: string;
};

const WATCHLIST_SETTING_KEY = "jobs.watchlist.v1";
const MAX_WATCHLIST_ITEMS = 60;

// Expanded verified/high-signal public Greenhouse boards (56 boards)
export const EXPANDED_GREENHOUSE_BOARDS: ReadonlyArray<[string, string]> = [
  ["stripe", "Stripe"],
  ["anthropic", "Anthropic"],
  ["cloudflare", "Cloudflare"],
  ["datadog", "Datadog"],
  ["vercel", "Vercel"],
  ["figma", "Figma"],
  ["mongodb", "MongoDB"],
  ["coinbase", "Coinbase"],
  ["scaleai", "Scale AI"],
  ["gitlab", "GitLab"],
  ["rubrik", "Rubrik"],
  ["elastic", "Elastic"],
  ["airbnb", "Airbnb"],
  ["twilio", "Twilio"],
  ["brex", "Brex"],
  ["intercom", "Intercom"],
  ["fivetran", "Fivetran"],
  ["robinhood", "Robinhood"],
  ["discord", "Discord"],
  ["dropbox", "Dropbox"],
  ["inmobi", "InMobi"],
  ["highradius", "HighRadius"],
  ["druva", "Druva"],
  ["nurix", "Nurix"],
  ["groww", "Groww"],
  ["slice", "Slice"],
  ["razorpay", "Razorpay"],
  ["postman", "Postman"],
  ["browserstack", "BrowserStack"],
  ["chargebee", "Chargebee"],
  ["freshworks", "Freshworks"],
  ["hasura", "Hasura"],
  ["phonepe", "PhonePe"],
  ["swiggy", "Swiggy"],
  ["cockroachlabs", "Cockroach Labs"],
  ["temporaltechnologies", "Temporal"],
  ["weightsandbiases", "Weights & Biases"],
  ["pinecone", "Pinecone"],
  ["anyscale", "Anyscale"],
  ["fireworksai", "Fireworks AI"],
  ["togetherai", "Together AI"],
  ["airtable", "Airtable"],
  ["webflow", "Webflow"],
  ["planetscale", "PlanetScale"],
  ["neon", "Neon"],
  ["clickhouse", "ClickHouse"],
  ["grafana", "Grafana Labs"],
  ["sentry", "Sentry"],
  ["dbtlabs", "dbt Labs"],
  ["duolingo", "Duolingo"],
  ["pinterest", "Pinterest"],
  ["reddit", "Reddit"],
  ["snapchat", "Snap"],
  ["square", "Block / Square"],
  ["uber", "Uber"],
  ["affirm", "Affirm"],
  ["chime", "Chime"],
];

// Expanded high-signal public Ashby boards (42 boards)
export const EXPANDED_ASHBY_BOARDS: ReadonlyArray<[string, string]> = [
  ["openai", "OpenAI"],
  ["linear", "Linear"],
  ["perplexity", "Perplexity"],
  ["baseten", "Baseten"],
  ["modal", "Modal"],
  ["ramp", "Ramp"],
  ["notion", "Notion"],
  ["supabase", "Supabase"],
  ["elevenlabs", "ElevenLabs"],
  ["langchain", "LangChain"],
  ["cohere", "Cohere"],
  ["harvey", "Harvey"],
  ["replit", "Replit"],
  ["posthog", "PostHog"],
  ["vanta", "Vanta"],
  ["resend", "Resend"],
  ["clerk", "Clerk"],
  ["sarvam", "Sarvam AI"],
  ["tekion", "Tekion"],
  ["atlan", "Atlan"],
  ["bolna", "Bolna AI"],
  ["anysphere", "Cursor"],
  ["cognition", "Cognition"],
  ["mistral", "Mistral AI"],
  ["glean", "Glean"],
  ["vapi", "Vapi"],
  ["livekit", "LiveKit"],
  ["helicone", "Helicone"],
  ["langfuse", "Langfuse"],
  ["mintlify", "Mintlify"],
  ["trigger", "Trigger.dev"],
  ["mastra", "Mastra"],
  ["composio", "Composio"],
  ["daytona", "Daytona"],
  ["e2b", "E2B"],
  ["browserbase", "Browserbase"],
  ["render", "Render"],
  ["flyio", "Fly.io"],
  ["convex", "Convex"],
  ["zep", "Zep"],
  ["weaviate", "Weaviate"],
  ["qdrant", "Qdrant"],
];

// Expanded public Lever boards (18 boards)
export const EXPANDED_LEVER_BOARDS: ReadonlyArray<[string, string]> = [
  ["palantir", "Palantir"],
  ["meesho", "Meesho"],
  ["zeta", "Zeta"],
  ["cred", "CRED"],
  ["fi", "Fi Money"],
  ["spotify", "Spotify"],
  ["netflix", "Netflix"],
  ["plaid", "Plaid"],
  ["zoox", "Zoox"],
  ["wealthfront", "Wealthfront"],
  ["highspot", "Highspot"],
  ["outreach", "Outreach"],
  ["attentive", "Attentive"],
  ["upstart", "Upstart"],
  ["color", "Color"],
  ["ro", "Ro"],
  ["nielsen", "Nielsen"],
  ["hevo", "Hevo Data"],
];

// SmartRecruiters public postings API employers (12 boards)
export const SMARTRECRUITERS_BOARDS: ReadonlyArray<[string, string]> = [
  ["Visa", "Visa"],
  ["Uber", "Uber"],
  ["LinkedIn", "LinkedIn"],
  ["BoschGroup", "Bosch"],
  ["PublicisSapient", "Publicis Sapient"],
  ["WesternDigital", "Western Digital"],
  ["ServiceNow", "ServiceNow"],
  ["Adobe", "Adobe"],
  ["Samsara", "Samsara"],
  ["Wise", "Wise"],
  ["Nutanix", "Nutanix"],
  ["Atlassian", "Atlassian"],
];

// Workable public jobs API accounts (15 boards)
export const WORKABLE_BOARDS: ReadonlyArray<[string, string]> = [
  ["huggingface", "Hugging Face"],
  ["raycast", "Raycast"],
  ["cal-com", "Cal.com"],
  ["apify", "Apify"],
  ["n8n", "n8n"],
  ["hoppscotch", "Hoppscotch"],
  ["dub", "Dub"],
  ["unkey", "Unkey"],
  ["inngest", "Inngest"],
  ["novu", "Novu"],
  ["tinybird", "Tinybird"],
  ["turso", "Turso"],
  ["infisical", "Infisical"],
  ["tooljet", "ToolJet"],
  ["appsmith", "Appsmith"],
];

function humanizeSlug(slug: string): string {
  return slug
    .replace(/[-_]+/g, " ")
    .replace(/\b\w/g, (c) => c.toUpperCase())
    .trim();
}

function stableWatchlistId(url: string): string {
  let h = 2166136261;
  for (let i = 0; i < url.length; i++) {
    h ^= url.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return `wl-${(h >>> 0).toString(36)}`;
}

/**
 * Pure detector turning any pasted company careers or ATS board URL into
 * a normalized ATS kind, slug, canonical URL, and suggested company name.
 */
export function detectAtsBoardFromUrl(rawUrl: string): {
  ats: WatchlistAtsKind;
  slug: string;
  normalizedUrl: string;
  suggestedName: string;
} {
  const trimmed = rawUrl.trim();
  const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  let parsed: URL;
  try {
    parsed = new URL(withScheme);
  } catch {
    throw new Error("Enter a valid careers or ATS board URL.");
  }
  if (!/^https?:$/i.test(parsed.protocol)) {
    throw new Error("Only http(s) URLs are supported.");
  }

  const host = parsed.hostname.toLowerCase().replace(/^www\./, "");
  const segments = parsed.pathname.split("/").map((s) => s.trim()).filter(Boolean);
  const first = segments[0] ?? "";

  if ((host === "boards.greenhouse.io" || host === "job-boards.greenhouse.io") && first) {
    return {
      ats: "greenhouse",
      slug: first,
      normalizedUrl: `https://job-boards.greenhouse.io/${first}`,
      suggestedName: humanizeSlug(first),
    };
  }
  if (host === "jobs.ashbyhq.com" && first) {
    return {
      ats: "ashby",
      slug: first,
      normalizedUrl: `https://jobs.ashbyhq.com/${first}`,
      suggestedName: humanizeSlug(first),
    };
  }
  if (host === "jobs.lever.co" && first) {
    return {
      ats: "lever",
      slug: first,
      normalizedUrl: `https://jobs.lever.co/${first}`,
      suggestedName: humanizeSlug(first),
    };
  }
  if (host === "jobs.smartrecruiters.com" && first) {
    return {
      ats: "smartrecruiters",
      slug: first,
      normalizedUrl: `https://jobs.smartrecruiters.com/${first}`,
      suggestedName: humanizeSlug(first),
    };
  }
  if (host === "apply.workable.com" && first) {
    return {
      ats: "workable",
      slug: first,
      normalizedUrl: `https://apply.workable.com/${first}`,
      suggestedName: humanizeSlug(first),
    };
  }

  const rootName = host
    .replace(/^(careers|jobs|apply)\./i, "")
    .split(".")[0] ?? host;
  parsed.hash = "";
  return {
    ats: "careers",
    slug: host,
    normalizedUrl: parsed.toString().replace(/\/+$/, ""),
    suggestedName: humanizeSlug(rootName),
  };
}

export type ExtractedCareersJob = {
  title: string;
  company: string;
  location: string;
  remote: boolean;
  postedAt: string | null;
  url: string;
  description: string;
};

function decodeEntities(raw: string): string {
  return raw
    .replace(/<[^>]+>/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&nbsp;/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function resolveUrl(href: string, baseUrl: string): string | null {
  try {
    const resolved = new URL(href.trim(), baseUrl);
    if (!/^https?:$/i.test(resolved.protocol)) return null;
    resolved.hash = "";
    return resolved.toString();
  } catch {
    return null;
  }
}

function collectJobPostings(node: unknown, out: Record<string, unknown>[]): void {
  if (!node || typeof node !== "object") return;
  if (Array.isArray(node)) {
    for (const item of node) collectJobPostings(item, out);
    return;
  }
  const obj = node as Record<string, unknown>;
  const type = obj["@type"];
  const isJob =
    type === "JobPosting" || (Array.isArray(type) && type.some((t) => t === "JobPosting"));
  if (isJob) {
    out.push(obj);
    return;
  }
  if (Array.isArray(obj["@graph"])) {
    collectJobPostings(obj["@graph"], out);
  }
}

function extractLocationFromJsonLd(rawLoc: unknown): string {
  const first = Array.isArray(rawLoc) ? rawLoc[0] : rawLoc;
  if (!first || typeof first !== "object") return "";
  const address = (first as { address?: Record<string, unknown> }).address;
  if (!address || typeof address !== "object") return "";
  return [address.addressLocality, address.addressRegion, address.addressCountry]
    .filter((v): v is string => typeof v === "string" && v.trim().length > 0)
    .join(", ");
}

/**
 * Pure parser extracting job postings from arbitrary company careers HTML:
 * 1) JSON-LD `JobPosting` blocks when present
 * 2) Role-like `<a href>` links pointing at `/jobs/`, `/careers/`, `/positions/`, `/role/` (max 25)
 */
export function extractCareersPageJobs(
  html: string,
  baseUrl: string,
  company: string,
): ExtractedCareersJob[] {
  const results: ExtractedCareersJob[] = [];
  const seenUrls = new Set<string>();

  const push = (job: ExtractedCareersJob) => {
    const key = job.url.toLowerCase().replace(/\/+$/, "");
    if (!job.title || !job.url || seenUrls.has(key)) return;
    seenUrls.add(key);
    results.push(job);
  };

  // 1. JSON-LD JobPosting extraction
  const scriptRe = /<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  for (const match of html.matchAll(scriptRe)) {
    const rawJson = (match[1] ?? "").trim();
    if (!rawJson) continue;
    try {
      const parsed = JSON.parse(rawJson);
      const postings: Record<string, unknown>[] = [];
      collectJobPostings(parsed, postings);
      for (const p of postings) {
        const title = typeof p.title === "string" ? decodeEntities(p.title) : "";
        const rawUrl = typeof p.url === "string" ? p.url : baseUrl;
        const url = resolveUrl(rawUrl, baseUrl) ?? baseUrl;
        const loc = extractLocationFromJsonLd(p.jobLocation);
        const typeStr = typeof p.jobLocationType === "string" ? p.jobLocationType : "";
        const remote = /telecommute|remote/i.test(`${typeStr} ${loc} ${title}`);
        const desc = typeof p.description === "string" ? decodeEntities(p.description).slice(0, 1200) : "";
        const dateRaw = typeof p.datePosted === "string" ? p.datePosted : null;
        const parsedDate = dateRaw ? new Date(dateRaw) : null;
        const postedAt = parsedDate && !Number.isNaN(parsedDate.getTime()) ? parsedDate.toISOString() : null;
        push({
          title,
          company,
          location: loc || (remote ? "Remote" : "See careers page"),
          remote,
          postedAt,
          url,
          description: desc || `${title} at ${company}.`,
        });
        if (results.length >= 25) return results;
      }
    } catch {
      // Ignore malformed JSON-LD blocks
    }
  }

  if (results.length > 0) return results;

  // 2. Fallback anchor link scan for role-specific links
  const anchorRe = /<a\b[^>]*href=["']([^"'#]+)["'][^>]*>([\s\S]*?)<\/a>/gi;
  const pathHintRe = /\/(jobs?|careers?|positions?|roles?|openings?)\//i;
  const roleHintRe = /\b(engineer|developer|architect|scientist|manager|designer|analyst|sre|devops|backend|frontend|full[- ]?stack|ai|ml|data|platform|security|product|intern)\b/i;

  for (const match of html.matchAll(anchorRe)) {
    const rawHref = (match[1] ?? "").trim();
    const text = decodeEntities(match[2] ?? "");
    if (!rawHref || text.length < 4 || text.length > 140) continue;
    if (/^(apply|apply now|view all|see all|careers|jobs|learn more|read more|home|about|contact)$/i.test(text)) {
      continue;
    }
    const url = resolveUrl(rawHref, baseUrl);
    if (!url) continue;
    const isRolePath = pathHintRe.test(url);
    const isRoleText = roleHintRe.test(text);
    if (!isRolePath || !isRoleText) continue;

    push({
      title: text,
      company,
      location: /remote/i.test(text) ? "Remote" : "See careers page",
      remote: /remote/i.test(text),
      postedAt: null,
      url,
      description: `${text} at ${company}. Found on ${baseUrl}.`,
    });
    if (results.length >= 25) break;
  }

  return results;
}

// ─── Company Watchlist Persistence (prisma.setting) ──────────────────────────

export async function loadWatchlist(): Promise<WatchlistCompany[]> {
  const row = await prisma.setting
    .findUnique({ where: { key: WATCHLIST_SETTING_KEY }, select: { value: true } })
    .catch(() => null);
  if (!row?.value) return [];
  try {
    const parsed = JSON.parse(row.value);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is WatchlistCompany =>
        Boolean(item) &&
        typeof item.id === "string" &&
        typeof item.company === "string" &&
        typeof item.url === "string" &&
        typeof item.ats === "string" &&
        typeof item.slug === "string",
    );
  } catch {
    return [];
  }
}

async function saveWatchlist(items: WatchlistCompany[]): Promise<void> {
  const bounded = items.slice(0, MAX_WATCHLIST_ITEMS);
  await prisma.setting.upsert({
    where: { key: WATCHLIST_SETTING_KEY },
    create: { key: WATCHLIST_SETTING_KEY, value: JSON.stringify(bounded) },
    update: { value: JSON.stringify(bounded) },
  });
}

export async function addWatchlistCompany(input: {
  url: string;
  company?: string;
}): Promise<{ item: WatchlistCompany; items: WatchlistCompany[]; duplicate: boolean }> {
  const detected = detectAtsBoardFromUrl(input.url);
  const current = await loadWatchlist();
  const normKey = detected.normalizedUrl.toLowerCase().replace(/\/+$/, "");
  const existing = current.find(
    (entry) => entry.url.toLowerCase().replace(/\/+$/, "") === normKey,
  );
  if (existing) {
    return { item: existing, items: current, duplicate: true };
  }

  const item: WatchlistCompany = {
    id: stableWatchlistId(normKey),
    company: input.company?.trim().slice(0, 120) || detected.suggestedName || detected.slug,
    url: detected.normalizedUrl,
    ats: detected.ats,
    slug: detected.slug,
    addedAt: new Date().toISOString(),
  };
  const next = [item, ...current].slice(0, MAX_WATCHLIST_ITEMS);
  await saveWatchlist(next);
  return { item, items: next, duplicate: false };
}

export async function removeWatchlistCompany(id: string): Promise<WatchlistCompany[]> {
  const current = await loadWatchlist();
  const next = current.filter((item) => item.id !== id);
  await saveWatchlist(next);
  return next;
}
