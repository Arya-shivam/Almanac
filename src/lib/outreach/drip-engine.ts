import "server-only";

import { z } from "zod";

import { ApplicationStatus, ColdEmailStatus, EmailDirection } from "@/generated/prisma/enums";
import { getAiProvider } from "@/lib/ai";
import { isAiConfigured } from "@/lib/ai/config";
import { profileForPrompt } from "@/lib/ai/tasks/prompt-parts";
import { loadGoogleAccounts } from "@/lib/google/account";
import { loadBouncedEmails } from "@/lib/google/bounce-store";
import { hasScopes } from "@/lib/google/oauth";
import { sendColdEmail, sendColdEmailFollowUp } from "@/lib/google/send";
import { runWideJobSearch, type WideJobResult } from "@/lib/job-search/wide-search";
import { logServerError } from "@/lib/log";
import { extractBookmarkHiringLeads, extractEmailsFromText } from "@/lib/outreach/bookmark-leads";
import {
  COLD_EMAIL_FORMAT_SYSTEM_PROMPT,
  outreachLinksForPrompt,
  pickBestComplexProject,
} from "@/lib/outreach/email-format";
import {
  discoverFounderContactFree,
  extractDomain,
  scanFounderRadar,
  type FounderRadarLead,
} from "@/lib/outreach/founder-radar";
import { prisma } from "@/lib/prisma";
import type { ProfileData } from "@/lib/profile";
import { loadProfile } from "@/lib/profile-data";

export const DRIP_QUEUE_PREFIX = "[DRIP_QUEUE]";
const DRIP_CONFIG_KEY = "outreach.drip.config.v1";
const DRIP_STATE_KEY = "outreach.drip.state.v1";
const DRIP_INTERVAL_MS = 60_000;

export type DripConfig = {
  enabled: boolean;
  dailyCap: number;
  minGapMinutes: number;
  windowStartHour: number;
  windowEndHour: number;
  rotateAccounts: boolean;
  attachBaseResume: boolean;
  autoFollowUpDays: number;
  portfolioUrl: string;
  githubUrl: string;
};

export type DripState = {
  lastSentAt: string | null;
  lastTickAt: string | null;
  lastError: string | null;
};

export const DEFAULT_DRIP_CONFIG: DripConfig = {
  enabled: false,
  dailyCap: 30,
  minGapMinutes: 5,
  windowStartHour: 9,
  windowEndHour: 19,
  rotateAccounts: true,
  attachBaseResume: true,
  autoFollowUpDays: 4,
  portfolioUrl: "",
  githubUrl: "",
};

const DEFAULT_DRIP_STATE: DripState = {
  lastSentAt: null,
  lastTickAt: null,
  lastError: null,
};

export type DripQueuedDraft = {
  id: string;
  toEmail: string;
  toName: string;
  company: string;
  role: string;
  subject: string;
  body: string;
  notes: string;
  source: string;
  confidence: string;
  createdAt: string;
};

export type DripDashboardState = {
  config: DripConfig;
  state: DripState;
  sentToday: number;
  bouncedCount: number;
  sendableAccounts: { id: string; email: string; isPrimary: boolean; sentToday: number }[];
  queuedDrafts: DripQueuedDraft[];
  nextSendAtIso: string | null;
};

// ─── Pure Scheduling & Dedup Helpers (Unit-Tested) ───────────────────────────

function normalizeCompany(name: string): string {
  return name.trim().toLowerCase().replace(/[^a-z0-9]/g, "");
}

/** Returns true when `company` matches a blocked/recently-contacted company set. */
export function isCompanyBlocked(company: string, blockedCompanies: ReadonlySet<string>): boolean {
  const norm = normalizeCompany(company);
  if (norm.length < 2) return false;
  return blockedCompanies.has(norm);
}

/** Checks whether `now` falls inside the configured local send window [startHour, endHour). */
export function isWithinSendWindow(now: Date, config: Pick<DripConfig, "windowStartHour" | "windowEndHour">): boolean {
  const start = Math.max(0, Math.min(23, config.windowStartHour));
  const end = Math.max(1, Math.min(24, config.windowEndHour));
  const hour = now.getHours();
  if (start < end) {
    return hour >= start && hour < end;
  }
  // Overnight wrap window (e.g. 22 -> 6)
  return hour >= start || hour < end;
}

/**
 * Computes the earliest epoch ms for the next drip send, adding 0..3 minutes of
 * random jitter on top of `minGapMinutes` so sends look naturally human-paced.
 */
export function computeNextEligibleSendMs(
  lastSentAtMs: number | null,
  minGapMinutes: number,
  jitterFactor = Math.random(),
): number {
  if (lastSentAtMs === null || !Number.isFinite(lastSentAtMs)) return 0;
  const clampedGap = Math.max(3, Math.min(30, minGapMinutes));
  const clampedJitter = Math.max(0, Math.min(1, jitterFactor));
  const jitterMs = Math.round(clampedJitter * 3 * 60_000);
  return lastSentAtMs + clampedGap * 60_000 + jitterMs;
}

/**
 * Picks the next Gmail account to send from. When `rotate` is true, chooses the
 * account with the fewest sends today to split 30–50/day load safely across inboxes.
 */
export function pickNextGoogleAccount<T extends { id: string; email: string }>(
  accounts: readonly T[],
  sentTodayByAccount: Record<string, number>,
  rotate: boolean,
): T | null {
  if (accounts.length === 0) return null;
  if (!rotate || accounts.length === 1) return accounts[0]!;
  let best = accounts[0]!;
  let bestCount = sentTodayByAccount[best.id] ?? 0;
  for (let i = 1; i < accounts.length; i++) {
    const candidate = accounts[i]!;
    const count = sentTodayByAccount[candidate.id] ?? 0;
    if (count < bestCount) {
      best = candidate;
      bestCount = count;
    }
  }
  return best;
}

// ─── Settings & State Persistence ────────────────────────────────────────────

export async function loadDripConfig(): Promise<DripConfig> {
  const row = await prisma.setting
    .findUnique({ where: { key: DRIP_CONFIG_KEY }, select: { value: true } })
    .catch(() => null);
  if (!row?.value) return { ...DEFAULT_DRIP_CONFIG };
  try {
    const raw = JSON.parse(row.value) as Partial<DripConfig>;
    return {
      enabled: Boolean(raw.enabled),
      dailyCap: Math.max(5, Math.min(50, Number(raw.dailyCap) || DEFAULT_DRIP_CONFIG.dailyCap)),
      minGapMinutes: Math.max(3, Math.min(30, Number(raw.minGapMinutes) || DEFAULT_DRIP_CONFIG.minGapMinutes)),
      windowStartHour: Math.max(0, Math.min(23, Number.isFinite(Number(raw.windowStartHour)) ? Number(raw.windowStartHour) : DEFAULT_DRIP_CONFIG.windowStartHour)),
      windowEndHour: Math.max(1, Math.min(24, Math.max(Number(raw.windowEndHour) || DEFAULT_DRIP_CONFIG.windowEndHour, 1))),
      rotateAccounts: raw.rotateAccounts !== false,
      attachBaseResume: raw.attachBaseResume !== false,
      autoFollowUpDays: Math.max(0, Math.min(14, Number.isFinite(Number(raw.autoFollowUpDays)) ? Number(raw.autoFollowUpDays) : DEFAULT_DRIP_CONFIG.autoFollowUpDays)),
      portfolioUrl: typeof raw.portfolioUrl === "string" ? raw.portfolioUrl.trim().slice(0, 200) : "",
      githubUrl: typeof raw.githubUrl === "string" ? raw.githubUrl.trim().slice(0, 200) : "",
    };
  } catch {
    return { ...DEFAULT_DRIP_CONFIG };
  }
}

export async function saveDripConfig(patch: Partial<DripConfig>): Promise<DripConfig> {
  const current = await loadDripConfig();
  const next: DripConfig = {
    enabled: patch.enabled ?? current.enabled,
    dailyCap: Math.max(5, Math.min(50, Math.round(patch.dailyCap ?? current.dailyCap))),
    minGapMinutes: Math.max(3, Math.min(30, Math.round(patch.minGapMinutes ?? current.minGapMinutes))),
    windowStartHour: Math.max(0, Math.min(23, Math.round(patch.windowStartHour ?? current.windowStartHour))),
    windowEndHour: Math.max(1, Math.min(24, Math.round(patch.windowEndHour ?? current.windowEndHour))),
    rotateAccounts: patch.rotateAccounts ?? current.rotateAccounts,
    attachBaseResume: patch.attachBaseResume ?? current.attachBaseResume,
    autoFollowUpDays: Math.max(0, Math.min(14, Math.round(patch.autoFollowUpDays ?? current.autoFollowUpDays))),
    portfolioUrl: (patch.portfolioUrl ?? current.portfolioUrl).trim().slice(0, 200),
    githubUrl: (patch.githubUrl ?? current.githubUrl).trim().slice(0, 200),
  };
  await prisma.setting.upsert({
    where: { key: DRIP_CONFIG_KEY },
    create: { key: DRIP_CONFIG_KEY, value: JSON.stringify(next) },
    update: { value: JSON.stringify(next) },
  });
  return next;
}

async function loadDripState(): Promise<DripState> {
  const row = await prisma.setting
    .findUnique({ where: { key: DRIP_STATE_KEY }, select: { value: true } })
    .catch(() => null);
  if (!row?.value) return { ...DEFAULT_DRIP_STATE };
  try {
    const raw = JSON.parse(row.value) as Partial<DripState>;
    return {
      lastSentAt: typeof raw.lastSentAt === "string" ? raw.lastSentAt : null,
      lastTickAt: typeof raw.lastTickAt === "string" ? raw.lastTickAt : null,
      lastError: typeof raw.lastError === "string" ? raw.lastError : null,
    };
  } catch {
    return { ...DEFAULT_DRIP_STATE };
  }
}

async function saveDripState(patch: Partial<DripState>): Promise<void> {
  const current = await loadDripState();
  const next: DripState = { ...current, ...patch };
  await prisma.setting.upsert({
    where: { key: DRIP_STATE_KEY },
    create: { key: DRIP_STATE_KEY, value: JSON.stringify(next) },
    update: { value: JSON.stringify(next) },
  });
}

function startOfLocalDay(now: Date): Date {
  const d = new Date(now);
  d.setHours(0, 0, 0, 0);
  return d;
}

function parseMetaLine(notes: string, label: string): string {
  const re = new RegExp(`^${label}:\\s*(.+)$`, "im");
  return re.exec(notes)?.[1]?.trim() ?? "";
}

async function loadSentTodayStats(now: Date): Promise<{ total: number; byAccount: Record<string, number> }> {
  const since = startOfLocalDay(now);
  const rows = await prisma.coldEmail.findMany({
    where: {
      status: { in: [ColdEmailStatus.SENT, ColdEmailStatus.REPLIED] },
      sentAt: { gte: since },
    },
    select: { googleAccountId: true },
  });
  const byAccount: Record<string, number> = {};
  for (const row of rows) {
    const key = row.googleAccountId ?? "default";
    byAccount[key] = (byAccount[key] ?? 0) + 1;
  }
  return { total: rows.length, byAccount };
}

export async function loadDripDashboardState(): Promise<DripDashboardState> {
  const now = new Date();
  const [config, state, sentStats, bounced, allAccounts, queuedRows] = await Promise.all([
    loadDripConfig(),
    loadDripState(),
    loadSentTodayStats(now),
    loadBouncedEmails(),
    loadGoogleAccounts(),
    prisma.coldEmail.findMany({
      where: {
        status: ColdEmailStatus.DRAFT,
        notes: { startsWith: DRIP_QUEUE_PREFIX },
      },
      orderBy: { createdAt: "asc" },
      take: 100,
    }),
  ]);

  const sendableAccounts = allAccounts
    .filter((a) => hasScopes(a.scopes, "send"))
    .map((a) => ({
      id: a.id,
      email: a.email,
      isPrimary: a.isPrimary,
      sentToday: sentStats.byAccount[a.id] ?? 0,
    }));

  const queuedDrafts: DripQueuedDraft[] = queuedRows.map((row) => ({
    id: row.id,
    toEmail: row.toEmail,
    toName: row.toName,
    company: row.company,
    role: row.role,
    subject: row.subject,
    body: row.body,
    notes: row.notes,
    source: parseMetaLine(row.notes, "Source") || "Outreach",
    confidence: parseMetaLine(row.notes, "Confidence") || "verified",
    createdAt: row.createdAt.toISOString(),
  }));

  const lastSentMs = state.lastSentAt ? Date.parse(state.lastSentAt) : null;
  const nextMs = lastSentMs ? computeNextEligibleSendMs(lastSentMs, config.minGapMinutes, 0) : null;
  const nextSendAtIso =
    config.enabled && queuedDrafts.length > 0 && sentStats.total < config.dailyCap && nextMs && nextMs > now.getTime()
      ? new Date(nextMs).toISOString()
      : null;

  return {
    config,
    state,
    sentToday: sentStats.total,
    bouncedCount: bounced.size,
    sendableAccounts,
    queuedDrafts,
    nextSendAtIso,
  };
}

// ─── Batch Generator (Tailored Drafts from X + Founder Radar + Wide Jobs) ────

type CandidateTarget = {
  toEmail: string;
  toName: string;
  company: string;
  role: string;
  source: string;
  confidence: string;
  hook: string;
  context: string;
};

async function runWithConcurrency<T>(items: readonly T[], concurrency: number, fn: (item: T) => Promise<void>): Promise<void> {
  let idx = 0;
  const workers = Math.min(concurrency, items.length);
  await Promise.all(
    Array.from({ length: workers }, async () => {
      while (idx < items.length) {
        const current = items[idx++]!;
        await fn(current);
      }
    }),
  );
}

const draftSchema = z.object({
  subject: z.string(),
  body: z.string(),
});

function buildDeterministicDraft(
  target: CandidateTarget,
  profile: ProfileData,
  extras: { portfolioUrl: string; githubUrl: string },
): { subject: string; body: string } {
  const myName = profile.basics.name.trim() || "Shivam Arya";
  const firstName = target.toName.trim().split(/\s+/)[0] || "";
  const greeting = firstName ? `Hi ${firstName},` : `Hi ${target.company} team,`;
  const bestProject = pickBestComplexProject(profile, `${target.company} ${target.role} ${target.context}`);
  const skills = profile.skills.map((s) => s.name).filter(Boolean).slice(0, 8);
  const recentExp = profile.experience[0];
  const linksLine = [
    extras.portfolioUrl || profile.basics.website.trim(),
    extras.githubUrl,
    profile.basics.linkedin.trim(),
  ]
    .filter(Boolean)
    .join(" | ");

  const subject = `Application: ${target.role} – ${myName}`;
  const parts = [
    greeting,
    "",
    `TL;DR: I'm a software engineer building production full-stack, backend, and AI systems. Saw ${target.hook.replace(/\.$/, "")} and wanted to reach out directly regarding ${target.role} at ${target.company}.`,
    "",
    "What I'm building now",
    bestProject
      ? `- ${bestProject.name}${bestProject.link ? ` (${bestProject.link})` : ""}: ${bestProject.summary}`
      : "- Production full-stack & AI engineering systems focused on reliability and fast iteration.",
  ];
  if (recentExp) {
    parts.push(
      "",
      "Before that",
      `- ${recentExp.role || "Software Engineer"} at ${recentExp.company || "Previous team"}: ${recentExp.bullets.split("\n").map((l) => l.replace(/^[-•*]\s*/, "").trim()).filter(Boolean).slice(0, 1).join(" ") || "Shipped production APIs and product features."}`,
    );
  }
  if (skills.length > 0) {
    parts.push("", `Stack overlap: ${skills.join(", ")}`);
  }
  parts.push(
    "",
    "Resume attached. Happy to jump on a quick call whenever convenient.",
    "",
    `Thanks,\n${myName}${linksLine ? `\n${linksLine}` : ""}`,
  );
  return { subject, body: parts.join("\n") };
}

export async function generateOutreachBatch(input: {
  count?: number;
  query?: string;
  includeFounderRadar?: boolean;
  includeXLeads?: boolean;
  includeWideJobs?: boolean;
}): Promise<{ created: number; skippedDuplicates: number; skippedNoEmail: number; totalQueued: number }> {
  const count = Math.max(5, Math.min(50, input.count ?? 30));
  const query = input.query?.trim() ?? "";
  const includeFounderRadar = input.includeFounderRadar !== false;
  const includeXLeads = input.includeXLeads !== false;
  const includeWideJobs = input.includeWideJobs !== false;

  const since30d = new Date(Date.now() - 30 * 86_400_000);
  const [config, profile, ghAccount, existingEmails, activeApps, bouncedEmails, aiReady] = await Promise.all([
    loadDripConfig(),
    loadProfile(),
    prisma.gitHubAccount.findFirst({ orderBy: { createdAt: "asc" }, select: { username: true } }).catch(() => null),
    prisma.coldEmail.findMany({
      select: { toEmail: true, company: true, status: true, sentAt: true, createdAt: true },
    }),
    prisma.application.findMany({
      where: {
        archivedAt: null,
        status: { in: [ApplicationStatus.SCREENING, ApplicationStatus.INTERVIEW, ApplicationStatus.OFFER, ApplicationStatus.ACCEPTED] },
      },
      select: { company: true },
    }),
    loadBouncedEmails(),
    isAiConfigured(),
  ]);

  const githubUrl = config.githubUrl || (ghAccount?.username ? `https://github.com/${ghAccount.username}` : "");
  const portfolioUrl = config.portfolioUrl || profile.basics.website.trim();

  const seenEmails = new Set<string>(bouncedEmails);
  const blockedCompanies = new Set<string>();
  for (const row of existingEmails) {
    seenEmails.add(row.toEmail.trim().toLowerCase());
    const recent = (row.sentAt ?? row.createdAt) >= since30d;
    if (recent && row.company.trim()) {
      blockedCompanies.add(normalizeCompany(row.company));
    }
  }
  for (const app of activeApps) {
    if (app.company.trim()) blockedCompanies.add(normalizeCompany(app.company));
  }

  let skippedDuplicates = 0;
  let skippedNoEmail = 0;
  const targets: CandidateTarget[] = [];

  const tryAdd = (cand: CandidateTarget): boolean => {
    if (targets.length >= count) return false;
    const email = cand.toEmail.trim().toLowerCase();
    if (!email || !email.includes("@")) {
      skippedNoEmail++;
      return false;
    }
    if (seenEmails.has(email) || isCompanyBlocked(cand.company, blockedCompanies)) {
      skippedDuplicates++;
      return false;
    }
    seenEmails.add(email);
    const normCo = normalizeCompany(cand.company);
    if (normCo.length >= 2) blockedCompanies.add(normCo);
    targets.push({ ...cand, toEmail: email });
    return true;
  };

  // Priority 1: X Hiring Leads (explicit founder/recruiter emails!)
  if (includeXLeads && targets.length < count) {
    const bookmarks = await prisma.xBookmark
      .findMany({
        orderBy: [{ bookmarkedAt: "desc" }, { createdAt: "desc" }],
        take: 300,
        select: {
          id: true,
          tweetId: true,
          authorHandle: true,
          authorName: true,
          url: true,
          text: true,
          category: true,
          summary: true,
          actionHint: true,
          status: true,
          bookmarkedAt: true,
        },
      })
      .catch(() => []);
    const xLeads = extractBookmarkHiringLeads(bookmarks, []);
    for (const lead of xLeads) {
      if (targets.length >= count) break;
      tryAdd({
        toEmail: lead.primaryEmail,
        toName: lead.recipientName,
        company: lead.company || lead.authorName || "Startup",
        role: lead.role || "Software Engineer",
        source: "X Hiring Lead",
        confidence: "verified",
        hook: lead.headline || lead.text.slice(0, 140),
        context: `${lead.text.slice(0, 1200)}\nSource: ${lead.url}`,
      });
    }
  }

  // Priority 2: Founder Radar (explicit emails first, then free discovery)
  if (includeFounderRadar && targets.length < count) {
    const radar = await scanFounderRadar({ query: query || undefined, limit: 60 }).catch(() => ({ leads: [] as FounderRadarLead[] }));
    const needLookup: FounderRadarLead[] = [];
    for (const lead of radar.leads) {
      if (targets.length >= count) break;
      const firstContact = lead.contacts[0];
      if (firstContact?.email) {
        tryAdd({
          toEmail: firstContact.email,
          toName: firstContact.name || lead.founderName,
          company: lead.company,
          role: "Founding / Software Engineer",
          source: `Founder Radar (${lead.sourceLabel})`,
          confidence: firstContact.confidence,
          hook: lead.hook,
          context: [lead.hook, lead.oneLiner, lead.proofOfWork ? `Best proof: ${lead.proofOfWork}` : "", lead.sourceUrl]
            .filter(Boolean)
            .join("\n"),
        });
      } else if (lead.website && needLookup.length < 20) {
        needLookup.push(lead);
      }
    }

    if (targets.length < count && needLookup.length > 0) {
      await runWithConcurrency(needLookup, 5, async (lead) => {
        if (targets.length >= count) return;
        const found = await discoverFounderContactFree({
          company: lead.company,
          website: lead.website,
          founderName: lead.founderName,
        }).catch(() => null);
        const best = found?.contacts[0];
        if (!best?.email) {
          skippedNoEmail++;
          return;
        }
        tryAdd({
          toEmail: best.email,
          toName: best.name || lead.founderName,
          company: lead.company,
          role: "Founding / Software Engineer",
          source: `Founder Radar (${lead.sourceLabel})`,
          confidence: best.confidence,
          hook: lead.hook,
          context: [lead.hook, lead.oneLiner, lead.proofOfWork ? `Best proof: ${lead.proofOfWork}` : "", lead.sourceUrl]
            .filter(Boolean)
            .join("\n"),
        });
      });
    }
  }

  // Priority 3: Wide Jobs (explicit emails in description, or free lookup for top matches)
  if (includeWideJobs && targets.length < count) {
    const wide = await runWideJobSearch({
      query: query || "Software Engineer",
      timeframe: "7d",
      limit: 60,
    }).catch(() => ({ results: [] as WideJobResult[] }));
    const lookupJobs: WideJobResult[] = [];
    for (const job of wide.results) {
      if (targets.length >= count) break;
      const explicitEmails = extractEmailsFromText(job.description);
      if (explicitEmails.length > 0) {
        tryAdd({
          toEmail: explicitEmails[0]!,
          toName: "",
          company: job.company,
          role: job.title,
          source: `Wide Jobs (${job.channelLabel})`,
          confidence: "verified",
          hook: `${job.title} at ${job.company}`,
          context: `${job.description.slice(0, 1200)}\nSource: ${job.url}`,
        });
      } else if (extractDomain(job.url) && !/(greenhouse|lever|ashbyhq|smartrecruiters|workable|ycombinator|remotive|remoteok|himalayas|jobicy|arbeitnow|weworkremotely|ycombinator)/i.test(job.url) && lookupJobs.length < 15) {
        lookupJobs.push(job);
      }
    }

    if (targets.length < count && lookupJobs.length > 0) {
      await runWithConcurrency(lookupJobs, 5, async (job) => {
        if (targets.length >= count) return;
        const found = await discoverFounderContactFree({
          company: job.company,
          website: job.url,
        }).catch(() => null);
        const best = found?.contacts[0];
        if (!best?.email) {
          skippedNoEmail++;
          return;
        }
        tryAdd({
          toEmail: best.email,
          toName: best.name,
          company: job.company,
          role: job.title,
          source: `Wide Jobs (${job.channelLabel})`,
          confidence: best.confidence,
          hook: `${job.title} at ${job.company}`,
          context: `${job.description.slice(0, 1200)}\nSource: ${job.url}`,
        });
      });
    }
  }

  // Draft tailored emails with AI (concurrency 3) + deterministic fallback
  const provider = aiReady ? await getAiProvider().catch(() => null) : null;
  const linksBlock = outreachLinksForPrompt(profile, { githubUrl, portfolioUrl });
  const profileJson = profileForPrompt(profile);

  let created = 0;
  await runWithConcurrency(targets, 3, async (target) => {
    let drafted = buildDeterministicDraft(target, profile, { portfolioUrl, githubUrl });
    if (provider) {
      try {
        const bestProject = pickBestComplexProject(profile, `${target.company} ${target.role} ${target.context}`);
        const answer = await provider.complete({
          system: COLD_EMAIL_FORMAT_SYSTEM_PROMPT,
          messages: [
            {
              role: "user",
              content: [
                `Recipient: ${target.toName || "Hiring team"}`,
                `Company: ${target.company}`,
                `Target role: ${target.role}`,
                bestProject &&
                  `Recommended flagship complex build to highlight first: ${bestProject.name}${bestProject.link ? ` (${bestProject.link})` : ""} — ${bestProject.summary}`,
                `Job / Lead context:\n${target.context}`,
                `Candidate profile:\n${profileJson}`,
                linksBlock && `Candidate verified links (use only these URLs):\n${linksBlock}`,
              ]
                .filter(Boolean)
                .join("\n\n"),
            },
          ],
          schema: draftSchema,
          schemaName: "drip_cold_email_draft",
          creativity: "BALANCED",
          effort: "low",
        });
        if (answer.subject.trim() && answer.body.trim()) {
          drafted = { subject: answer.subject.trim(), body: answer.body.trim() };
        }
      } catch {
        // Keep deterministic tailored draft
      }
    }

    const notes = [
      DRIP_QUEUE_PREFIX,
      `Source: ${target.source}`,
      `Confidence: ${target.confidence}`,
      `Hook: ${target.hook.replace(/\s+/g, " ").slice(0, 220)}`,
    ].join("\n");

    await prisma.coldEmail.create({
      data: {
        toName: target.toName.slice(0, 150),
        toEmail: target.toEmail,
        company: target.company.slice(0, 150),
        role: target.role.slice(0, 150),
        subject: drafted.subject.slice(0, 300),
        body: drafted.body.slice(0, 15_000),
        status: ColdEmailStatus.DRAFT,
        notes,
        followUpAt: null,
      },
    });
    created++;
  });

  const totalQueued = await prisma.coldEmail.count({
    where: { status: ColdEmailStatus.DRAFT, notes: { startsWith: DRIP_QUEUE_PREFIX } },
  });

  return { created, skippedDuplicates, skippedNoEmail, totalQueued };
}

// ─── Background Human-Paced Drip Sender ──────────────────────────────────────

const globalForDrip = globalThis as unknown as {
  dripTimer?: ReturnType<typeof setInterval>;
  dripRunning?: boolean;
};

export async function processDripTickNow(): Promise<{ sent: boolean; reason?: string }> {
  if (globalForDrip.dripRunning) return { sent: false, reason: "already-running" };
  globalForDrip.dripRunning = true;

  try {
    const now = new Date();
    const config = await loadDripConfig();
    if (!config.enabled) return { sent: false, reason: "disabled" };
    if (!isWithinSendWindow(now, config)) return { sent: false, reason: "outside-window" };

    const [state, sentStats, bounced, allAccounts] = await Promise.all([
      loadDripState(),
      loadSentTodayStats(now),
      loadBouncedEmails(),
      loadGoogleAccounts(),
    ]);

    const sendable = allAccounts.filter((a) => hasScopes(a.scopes, "send"));
    if (sendable.length === 0) return { sent: false, reason: "no-gmail" };
    if (sentStats.total >= config.dailyCap) return { sent: false, reason: "daily-cap" };

    const lastSentMs = state.lastSentAt ? Date.parse(state.lastSentAt) : null;
    const nextEligibleMs = computeNextEligibleSendMs(lastSentMs, config.minGapMinutes);
    if (now.getTime() < nextEligibleMs) return { sent: false, reason: "pacing-wait" };

    await saveDripState({ lastTickAt: now.toISOString() });

    // 1. Send oldest queued draft (skipping bounced recipients)
    const queued = await prisma.coldEmail.findMany({
      where: { status: ColdEmailStatus.DRAFT, notes: { startsWith: DRIP_QUEUE_PREFIX } },
      orderBy: { createdAt: "asc" },
      take: 10,
    });

    const chosenAccount = pickNextGoogleAccount(sendable, sentStats.byAccount, config.rotateAccounts);
    if (!chosenAccount) return { sent: false, reason: "no-gmail" };

    for (const draft of queued) {
      if (bounced.has(draft.toEmail.trim().toLowerCase())) {
        await prisma.coldEmail.update({
          where: { id: draft.id },
          data: { status: ColdEmailStatus.ARCHIVED, notes: `[BOUNCED] ${draft.notes}` },
        });
        continue;
      }
      await prisma.coldEmail.update({
        where: { id: draft.id },
        data: { googleAccountId: chosenAccount.id },
      });
      await sendColdEmail(draft.id, { attachBaseResume: config.attachBaseResume });
      await saveDripState({ lastSentAt: now.toISOString(), lastError: null });
      return { sent: true };
    }

    // 2. If queue is empty and auto follow-ups are enabled, send at most 1 due bump per tick (max 2 bumps/thread)
    if (config.autoFollowUpDays > 0) {
      const due = await prisma.coldEmail.findMany({
        where: {
          status: ColdEmailStatus.SENT,
          followUpAt: { lte: now },
          NOT: { notes: { contains: "[BOUNCED]" } },
        },
        orderBy: { followUpAt: "asc" },
        take: 10,
        include: {
          emails: {
            where: { direction: EmailDirection.OUTGOING },
            select: { id: true },
          },
        },
      });
      for (const candidate of due) {
        if (bounced.has(candidate.toEmail.trim().toLowerCase())) continue;
        if (candidate.emails.length >= 3) continue; // Max 1 initial + 2 follow-up bumps
        await sendColdEmailFollowUp(candidate.id);
        await saveDripState({ lastSentAt: now.toISOString(), lastError: null });
        return { sent: true };
      }
    }

    return { sent: false, reason: "queue-empty" };
  } catch (error) {
    const msg = error instanceof Error ? error.message : "Drip send failed";
    logServerError("outreach drip tick", error);
    await saveDripState({ lastError: msg.slice(0, 300) }).catch(() => {});
    return { sent: false, reason: "error" };
  } finally {
    globalForDrip.dripRunning = false;
  }
}

/** Starts the singleton 60-second background drip scheduler (no-op unless user enables Drip). */
export function startDripSchedule(): void {
  if (globalForDrip.dripTimer) return;
  const tick = () => {
    void processDripTickNow().catch((err) => logServerError("outreach drip schedule", err));
  };
  globalForDrip.dripTimer = setInterval(tick, DRIP_INTERVAL_MS);
  globalForDrip.dripTimer.unref?.();
}
