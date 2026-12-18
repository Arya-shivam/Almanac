import "server-only";

import dns from "node:dns/promises";
import { setTimeout as delay } from "node:timers/promises";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { z } from "zod";

import { ActionError } from "@/lib/action";
import { loadJobSearchConfig } from "@/lib/job-search/config";
import { extractEmailsFromText } from "@/lib/outreach/bookmark-leads";
import {
  detectMxProvider,
  extractDomain,
  generateFounderEmailPatterns,
  type DiscoveredContact,
} from "@/lib/outreach/founder-radar";

export const MONID_FOUNDER_MAX_COST_USD = 0.05;

export type MonidFounderProfile = {
  name: string;
  title: string;
  linkedinUrl: string;
  snippet: string;
};

export type MonidFounderQuote = {
  company: string;
  domain: string;
  quotedCostUsd: number;
  provider: string;
  endpoint: string;
  ready: boolean;
  error?: string;
};

export type MonidFounderEnrichResult = {
  company: string;
  domain: string;
  profiles: MonidFounderProfile[];
  contacts: DiscoveredContact[];
  costUsd: number | null;
  mxProvider: string | null;
};

const moneySchema = z.object({ value: z.number().finite().nonnegative(), currency: z.literal("USD") });
const toolResultSchema = z.object({
  isError: z.boolean().optional(),
  structuredContent: z.unknown().optional(),
  content: z.array(z.object({ type: z.string(), text: z.string().optional() })).optional(),
});
const inspectionSchema = z.object({
  provider: z.string(),
  endpoint: z.string(),
  price: z.record(z.string(), z.unknown()),
});
const runSchema = z.object({
  runId: z.string().min(1),
  status: z.enum(["READY", "QUEUED", "RUNNING", "STOPPING", "COMPLETED", "FAILED", "BLOCKED", "STOPPED", "TIMED_OUT"]),
  providerResponse: z.object({ httpStatus: z.number().int(), error: z.unknown().optional() }).nullable().optional(),
  output: z.unknown().optional(),
  cost: moneySchema.nullable().optional(),
  billing: z
    .object({
      reportedCost: z
        .object({ value: z.number().finite().nonnegative(), currency: z.literal("USD"), unit: z.literal("MICRO_DOLLAR") })
        .nullable()
        .optional(),
    })
    .nullable()
    .optional(),
});

const indexedResultsSchema = z.object({
  results: z.array(
    z.object({
      url: z.string(),
      title: z.string(),
      description: z.string().nullable().optional(),
    }),
  ),
});

/**
 * Pure parser turning LinkedIn search results (e.g. "Jane Doe - Co-Founder & CTO at Acme | LinkedIn")
 * into structured founder profiles with clean names, titles, and `/in/` URLs.
 */
export function parseLinkedInFounderResults(output: unknown, company: string): MonidFounderProfile[] {
  const parsed = indexedResultsSchema.safeParse(output);
  if (!parsed.success) return [];

  const seen = new Set<string>();
  const profiles: MonidFounderProfile[] = [];
  const companyLower = company.trim().toLowerCase();

  for (const item of parsed.data.results) {
    let url: URL;
    try {
      url = new URL(item.url);
    } catch {
      continue;
    }
    const host = url.hostname.toLowerCase();
    if (!(host === "linkedin.com" || host.endsWith(".linkedin.com"))) continue;
    if (!url.pathname.toLowerCase().includes("/in/")) continue;

    const canonicalUrl = `https://www.linkedin.com${url.pathname.replace(/\/+$/, "")}`;
    if (seen.has(canonicalUrl)) continue;
    seen.add(canonicalUrl);

    // LinkedIn titles typically follow: "Alex Rivera - Co-Founder & CTO at Acme | LinkedIn"
    const cleanedTitle = item.title
      .replace(/\s*\|\s*LinkedIn.*$/i, "")
      .replace(/\s*-\s*LinkedIn.*$/i, "")
      .trim();
    const parts = cleanedTitle.split(/\s+[-–—|]\s+/);
    const rawName = (parts[0] ?? "").trim();
    const roleHint = parts.slice(1).join(" · ").trim();

    if (rawName.length < 3 || rawName.length > 56) continue;
    const snippet = (item.description ?? "").trim();
    const hay = `${cleanedTitle} ${snippet}`.toLowerCase();

    // Prioritize profiles that actually mention founder/CTO/CEO/engineering or the company name
    const looksRelevant =
      /\b(founder|co-?founder|cto|ceo|chief|head of|vp|engineering|founding|hiring)\b/i.test(hay) ||
      (companyLower.length >= 2 && hay.includes(companyLower));
    if (!looksRelevant) continue;

    profiles.push({
      name: rawName,
      title: roleHint || "Founder / Leadership",
      linkedinUrl: canonicalUrl,
      snippet: snippet.slice(0, 260),
    });
  }

  return profiles.slice(0, 6);
}

async function withMonidClient<T>(work: (client: Client, signal: AbortSignal) => Promise<T>): Promise<T> {
  const { monid } = await loadJobSearchConfig();
  const key = monid.key?.trim();
  if (!key) {
    throw new ActionError("Add your Monid API key in Settings → Job search (or on /jobs?mode=monid) to run LinkedIn founder lookup.");
  }
  const client = new Client({ name: "almanac-founder-radar", version: "1.0.0" });
  const signal = AbortSignal.timeout(90_000);
  try {
    await client.connect(
      new StreamableHTTPClientTransport(new URL("https://mcp.monid.ai/v1"), {
        requestInit: { headers: { Authorization: `Bearer ${key}` }, signal },
      }),
      { timeout: 25_000 },
    );
    return await work(client, signal);
  } catch (error) {
    if (error instanceof ActionError) throw error;
    throw new ActionError("Could not reach Monid. Check your Monid API key and workspace balance.");
  } finally {
    await client.close().catch(() => undefined);
  }
}

async function callMonid(client: Client, signal: AbortSignal, name: string, args: Record<string, unknown>): Promise<unknown> {
  const result = toolResultSchema.parse(await client.callTool({ name, arguments: args }, { timeout: 25_000, signal }));
  if (result.isError) throw new ActionError("Monid rejected this request.");
  if (result.structuredContent != null) return result.structuredContent;
  const texts = result.content?.filter((part) => part.type === "text");
  if (texts?.length === 1 && texts[0]?.text) return JSON.parse(texts[0].text);
  throw new ActionError("Monid returned an unreadable response.");
}

function extractCreditQuote(rawInspection: unknown): number {
  const inspection = inspectionSchema.parse(rawInspection);
  const price = inspection.price;
  if (price.type === "PER_UNIT") {
    const unitPrice = z.object({ type: z.literal("PER_UNIT"), amount: moneySchema, per: z.literal(1), unit: z.literal("credit") }).parse(price);
    return unitPrice.amount.value;
  }
  if (price.type === "PER_CALL") {
    const callPrice = z.object({ type: z.literal("PER_CALL"), amount: moneySchema }).parse(price);
    return callPrice.amount.value;
  }
  throw new ActionError("Unexpected Monid pricing structure for founder lookup.");
}

/**
 * Quotes a Monid LinkedIn founder profile lookup without starting any paid run.
 * Uses `context.dev /web/search` scoped strictly to `linkedin.com` (~$0.002/lookup).
 */
export async function quoteMonidFounderLookup(input: { company: string; website?: string }): Promise<MonidFounderQuote> {
  const company = input.company.trim();
  const domain = extractDomain(input.website ?? "");
  if (!company) {
    return { company, domain, quotedCostUsd: 0, provider: "context.dev", endpoint: "/web/search", ready: false, error: "Company name is required." };
  }

  return withMonidClient(async (client, signal) => {
    const raw = await callMonid(client, signal, "monid_inspect", { provider: "context.dev", endpoint: "/web/search" });
    const quotedCostUsd = extractCreditQuote(raw);
    if (quotedCostUsd > MONID_FOUNDER_MAX_COST_USD) {
      return {
        company,
        domain,
        quotedCostUsd,
        provider: "context.dev",
        endpoint: "/web/search",
        ready: false,
        error: `Quote $${quotedCostUsd} exceeds the $0.05 safety limit.`,
      };
    }
    return {
      company,
      domain,
      quotedCostUsd,
      provider: "context.dev",
      endpoint: "/web/search",
      ready: true,
    };
  });
}

/**
 * Executes a quote-approved Monid LinkedIn founder profile search, parses the founders' names,
 * titles, and LinkedIn `/in/` URLs, extracts any public emails, and combines with DNS MX
 * verification to produce actionable founder contact candidates.
 */
export async function enrichFounderViaMonid(input: {
  company: string;
  website?: string;
  approvedQuoteUsd: number;
}): Promise<MonidFounderEnrichResult> {
  const company = input.company.trim();
  const domain = extractDomain(input.website ?? "");
  const approved = z.number().finite().nonnegative().max(MONID_FOUNDER_MAX_COST_USD).parse(input.approvedQuoteUsd);

  return withMonidClient(async (client, signal) => {
    const rawInspect = await callMonid(client, signal, "monid_inspect", { provider: "context.dev", endpoint: "/web/search" });
    const liveQuote = extractCreditQuote(rawInspect);
    if (liveQuote > approved + 0.00000001 || liveQuote > MONID_FOUNDER_MAX_COST_USD) {
      throw new ActionError("Live Monid quote exceeded your approved amount. No paid run started.");
    }

    const searchQuery = `"${company}" ("Founder" OR "Co-Founder" OR "CTO" OR "CEO") site:linkedin.com/in`;
    let payload = await callMonid(client, signal, "monid_run", {
      provider: "context.dev",
      endpoint: "/web/search",
      input: {
        body: {
          query: searchQuery,
          numResults: 8,
          queryFanout: false,
          markdownOptions: { enabled: false },
          includeDomains: ["linkedin.com"],
        },
      },
    });

    let runId: string | undefined;
    let costUsd: number | null = null;
    let output: unknown;

    for (let poll = 0; poll <= 30; poll++) {
      const run = runSchema.parse(payload);
      runId = run.runId;
      if (["COMPLETED", "FAILED", "BLOCKED", "STOPPED", "TIMED_OUT"].includes(run.status)) {
        costUsd = run.cost?.value ?? (run.billing?.reportedCost ? run.billing.reportedCost.value / 1_000_000 : costUsd);
      }
      if (run.providerResponse && (run.providerResponse.httpStatus < 200 || run.providerResponse.httpStatus >= 300 || run.providerResponse.error != null)) {
        throw new ActionError(`Monid provider returned HTTP ${run.providerResponse.httpStatus}.`);
      }
      if (["FAILED", "BLOCKED", "STOPPED", "TIMED_OUT"].includes(run.status)) {
        throw new ActionError(`Monid lookup ${run.status.toLowerCase()}. No automatic paid retry was made.`);
      }
      if (run.status === "COMPLETED") {
        output = run.output;
        break;
      }
      if (poll === 30) throw new ActionError("Monid lookup timed out while polling.");
      await delay(1500, undefined, { signal });
      payload = await callMonid(client, signal, "monid_get_run", { runId });
    }

    const profiles = parseLinkedInFounderResults(output, company);

    // Check MX once for the company domain to pair verified LinkedIn founder names with MX-checked work email patterns
    let mxProvider: string | null = null;
    let mxOk = false;
    if (domain) {
      try {
        const mx = await dns.resolveMx(domain);
        if (mx.length > 0) {
          mxOk = true;
          mxProvider = detectMxProvider(mx);
        }
      } catch {
        // Domain MX unavailable
      }
    }

    const contacts: DiscoveredContact[] = [];
    const seen = new Set<string>();
    const push = (c: DiscoveredContact) => {
      const key = c.email.toLowerCase();
      if (!key || seen.has(key)) return;
      seen.add(key);
      contacts.push({ ...c, email: key });
    };

    for (const profile of profiles) {
      // Any explicit email mentioned in the LinkedIn bio snippet
      for (const email of extractEmailsFromText(profile.snippet)) {
        push({
          name: profile.name,
          title: profile.title,
          email,
          confidence: "verified",
          source: "LinkedIn bio (via Monid)",
          linkedinUrl: profile.linkedinUrl,
          mxProvider: mxProvider ?? undefined,
        });
      }
      // Ranked startup email patterns paired with the verified founder full name
      if (domain && mxOk) {
        const patterns = generateFounderEmailPatterns(profile.name, domain).filter((e) => !e.startsWith("founders@"));
        for (const email of patterns.slice(0, 2)) {
          push({
            name: profile.name,
            title: profile.title,
            email,
            confidence: "pattern_mx",
            source: mxProvider ? `Monid LinkedIn + ${mxProvider} MX` : "Monid LinkedIn + MX",
            linkedinUrl: profile.linkedinUrl,
            mxProvider: mxProvider ?? undefined,
          });
        }
      }
    }

    return {
      company,
      domain,
      profiles,
      contacts: contacts.slice(0, 8),
      costUsd,
      mxProvider,
    };
  });
}
