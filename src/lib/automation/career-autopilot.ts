import "server-only";

import { z } from "zod";

import { ApplicationStatus, ColdEmailStatus, DigestKind, WorkArea } from "@/generated/prisma/enums";
import { getAiProvider } from "@/lib/ai";
import { isAiConfigured } from "@/lib/ai/config";
import { loadChromeTabsSnapshot } from "@/lib/chrome/open-tabs";
import type { RepoActivity } from "@/lib/github/sync";
import { normalizeDomain } from "@/lib/learning/chrome-history";
import { logServerError } from "@/lib/log";
import { prisma } from "@/lib/prisma";
import { loadProfile } from "@/lib/profile-data";
import { loadSettings } from "@/lib/settings-data";

import { recordAutomationAlerts, type AutomationAlert } from "./pipeline-router";

export const DISMISSED_VAULT_DOMAINS_KEY = "automation.dismissedVaultDomains";
export const FOLLOW_UP_DRAFTS_KEY = "automation.followUpDrafts";
export const DISMISSED_FOLLOW_UPS_KEY = "automation.dismissedFollowUps";
export const INTERVIEW_PREP_PACKS_KEY = "automation.interviewPrepPacks";
export const DRAFT_RESUME_BULLETS_KEY = "automation.draftResumeBullets";
export const DISMISSED_RESUME_BULLETS_KEY = "automation.dismissedResumeBullets";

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

// ─── 1. Auto-Populated Learning Vault ────────────────────────────────────────

const GENERIC_NON_VAULT_HOSTS = new Set([
  "youtube.com",
  "youtu.be",
  "github.com",
  "google.com",
  "x.com",
  "twitter.com",
  "reddit.com",
  "stackoverflow.com",
  "medium.com",
  "substack.com",
  "linkedin.com",
  "localhost",
  "127.0.0.1",
]);

const KNOWN_STUDY_DOMAIN_LABELS: Record<string, { name: string; topic: string }> = {
  "leetcode.com": { name: "LeetCode", topic: "DSA" },
  "takeuforward.org": { name: "TakeUForward", topic: "DSA" },
  "neetcode.io": { name: "NeetCode", topic: "DSA" },
  "roadmap.sh": { name: "roadmap.sh", topic: "Roadmap" },
  "devopsledger.com": { name: "DevOps Ledger", topic: "DevOps" },
  "systemdesign.io": { name: "SystemDesign.io", topic: "System Design" },
  "hynts.in": { name: "Hynts Notes", topic: "Interview Prep" },
  "gobyexample.com": { name: "Go by Example", topic: "Golang" },
  "go.dev": { name: "Go Docs", topic: "Golang" },
  "react.dev": { name: "React Docs", topic: "React" },
  "nextjs.org": { name: "Next.js Docs", topic: "Next.js" },
  "typescriptlang.org": { name: "TypeScript Docs", topic: "TypeScript" },
  "rust-lang.org": { name: "Rust Docs", topic: "Rust" },
  "kubernetes.io": { name: "Kubernetes Docs", topic: "Kubernetes" },
  "postgresql.org": { name: "PostgreSQL Docs", topic: "Databases" },
  "developer.mozilla.org": { name: "MDN Web Docs", topic: "Web" },
};

function labelForStudyDomain(domain: string, sampleTitle: string): { name: string; topic: string } {
  const known = KNOWN_STUDY_DOMAIN_LABELS[domain];
  if (known) return known;

  const base = domain.split(".")[0] ?? domain;
  const prettyName = base.charAt(0).toUpperCase() + base.slice(1);
  const hay = `${domain} ${sampleTitle}`.toLowerCase();
  const topic = /devops|linux|docker|k8s|kubernetes/.test(hay)
    ? "DevOps"
    : /system design|architecture/.test(hay)
      ? "System Design"
      : /dsa|leetcode|algorithm/.test(hay)
        ? "DSA"
        : /golang|go\.dev|rust|typescript|react|next/.test(hay)
          ? "Engineering"
          : /interview|prep|notes/.test(hay)
            ? "Interview Prep"
            : "Study";
  return { name: prettyName, topic };
}

/**
 * Automatically populates the Learning Vault (`LearningResource`) from real Chrome study tabs
 * and recent learning visits so study tracking works out of the box without manual URL entry.
 * Respects `automation.dismissedVaultDomains` so 1-click Undo never re-adds a dismissed site.
 */
export async function autoPopulateLearningVault(): Promise<{ added: string[] }> {
  const [existingResources, dismissedDomains, chromeTabs, latestLearning] = await Promise.all([
    prisma.learningResource.findMany({ select: { domain: true } }),
    readSettingJson<string[]>(DISMISSED_VAULT_DOMAINS_KEY, []),
    loadChromeTabsSnapshot().catch(() => null),
    prisma.dailyDigest.findFirst({
      where: { kind: DigestKind.LEARNING },
      orderBy: { day: "desc" },
      select: { bullets: true },
    }),
  ]);

  const existingSet = new Set(existingResources.map((r) => normalizeDomain(r.domain)));
  const dismissedSet = new Set(dismissedDomains.map((d) => normalizeDomain(d)));

  // Collect candidate study domains with their sample URL/title & signal strength
  const candidates = new Map<string, { url: string; title: string; hits: number }>();
  const register = (rawUrl: string, title: string, weight: number) => {
    const domain = normalizeDomain(rawUrl);
    if (!domain || existingSet.has(domain) || dismissedSet.has(domain) || GENERIC_NON_VAULT_HOSTS.has(domain)) {
      return;
    }
    const prev = candidates.get(domain);
    const origin = `https://${domain}`;
    if (!prev) {
      candidates.set(domain, { url: origin, title, hits: weight });
    } else {
      prev.hits += weight;
    }
  };

  for (const tab of chromeTabs?.studyTabs ?? []) {
    register(tab.url, tab.title, 3);
  }

  const digestBullets = (latestLearning?.bullets ?? {}) as {
    vaultPages?: Array<{ url?: string; title?: string; visitCount?: number }>;
  };
  for (const page of digestBullets.vaultPages ?? []) {
    if (page.url) register(page.url, page.title ?? "", page.visitCount ?? 1);
  }

  const toAdd = [...candidates.entries()]
    .filter(([, info]) => info.hits >= 3)
    .sort((a, b) => b[1].hits - a[1].hits)
    .slice(0, 6);

  const added: string[] = [];
  for (const [domain, info] of toAdd) {
    const { name, topic } = labelForStudyDomain(domain, info.title);
    await prisma.learningResource.create({
      data: {
        name,
        url: info.url,
        domain,
        topic,
        notes: "Auto-added from your Chrome study tabs",
      },
    });
    added.push(domain);
  }

  return { added };
}

export async function dismissAutoVaultResource(id: string): Promise<{ removed: boolean }> {
  const row = await prisma.learningResource.findUnique({ where: { id }, select: { id: true, domain: true } });
  if (!row) return { removed: false };
  const domain = normalizeDomain(row.domain);
  if (domain) {
    const existing = await readSettingJson<string[]>(DISMISSED_VAULT_DOMAINS_KEY, []);
    if (!existing.includes(domain)) {
      await writeSettingJson(DISMISSED_VAULT_DOMAINS_KEY, [...existing.slice(-200), domain]);
    }
  }
  await prisma.learningResource.delete({ where: { id: row.id } });
  return { removed: true };
}

// ─── 2. Auto-Drafted Follow-Ups (Quiet Applications + Cold Emails) ───────────

export type FollowUpDraft = {
  id: string;
  targetKind: "application" | "cold_email";
  targetId: string;
  company: string;
  role: string;
  toEmail: string | null;
  toName: string;
  subject: string;
  body: string;
  daysQuiet: number;
  href: string;
  createdAt: string;
};

/** Pure helper that builds a crisp, polite follow-up email without fluff. */
export function buildFallbackFollowUpDraft(input: {
  firstName: string;
  toName: string;
  company: string;
  role: string;
  originalSubject?: string;
  daysQuiet: number;
}): { subject: string; body: string } {
  const greeting = input.toName ? `Hi ${input.toName.split(" ")[0]},` : "Hi team,";
  const subject = input.originalSubject
    ? /^re:/i.test(input.originalSubject)
      ? input.originalSubject
      : `Re: ${input.originalSubject}`
    : `Following up: ${input.role} at ${input.company}`;
  const signoff = input.firstName || "Best";
  const body = `${greeting}\n\nI wanted to briefly follow up on my ${input.role ? `${input.role} ` : ""}application${input.company ? ` at ${input.company}` : ""} from ${input.daysQuiet} days ago. I remain very interested in the role and would be glad to share any extra details or work samples if helpful.\n\nThanks for your time,\n${signoff}`;
  return { subject, body };
}

/**
 * Finds quiet `SENT` Applications (>= quietDays without news) and due `SENT` ColdEmails
 * and pre-drafts ready-to-send follow-up emails stored in Settings.
 */
export async function autoDraftFollowUps(): Promise<{ drafted: number; totalActive: number }> {
  const [settings, profile, existingDrafts, dismissedIds] = await Promise.all([
    loadSettings(),
    loadProfile().catch(() => null),
    readSettingJson<FollowUpDraft[]>(FOLLOW_UP_DRAFTS_KEY, []),
    readSettingJson<string[]>(DISMISSED_FOLLOW_UPS_KEY, []),
  ]);

  const quietDays = Math.max(3, settings.quietDays || 7);
  const cutoff = new Date(Date.now() - quietDays * 86_400_000);
  const now = new Date();
  const firstName = profile?.basics.name.trim().split(/\s+/)[0] ?? "";

  const [quietApps, dueColdEmails] = await Promise.all([
    prisma.application.findMany({
      where: {
        archivedAt: null,
        status: ApplicationStatus.SENT,
        sentAt: { lte: cutoff },
      },
      orderBy: { sentAt: "asc" },
      take: 8,
      select: {
        id: true,
        company: true,
        role: true,
        sentAt: true,
        emails: {
          orderBy: { sentAt: "desc" },
          take: 1,
          select: { toAddress: true, fromAddress: true, fromName: true, subject: true, direction: true },
        },
      },
    }),
    prisma.coldEmail.findMany({
      where: {
        status: ColdEmailStatus.SENT,
        repliedAt: null,
        OR: [{ followUpAt: { lte: now } }, { sentAt: { lte: new Date(Date.now() - 5 * 86_400_000) } }],
      },
      orderBy: { sentAt: "asc" },
      take: 8,
    }),
  ]);

  const dismissedSet = new Set(dismissedIds);
  const activeTargetIds = new Set<string>([
    ...quietApps.map((a) => `app:${a.id}`),
    ...dueColdEmails.map((c) => `cold:${c.id}`),
  ]);

  // Prune stale drafts whose application/email moved out of quiet SENT state
  const kept = existingDrafts.filter((d) => activeTargetIds.has(d.id) && !dismissedSet.has(d.id));
  const keptIds = new Set(kept.map((d) => d.id));
  const freshDrafts: FollowUpDraft[] = [];
  const alerts: AutomationAlert[] = [];

  for (const app of quietApps) {
    const id = `app:${app.id}`;
    if (keptIds.has(id) || dismissedSet.has(id)) continue;
    const daysQuiet = Math.max(1, Math.round((Date.now() - (app.sentAt?.getTime() ?? Date.now())) / 86_400_000));
    const latestEmail = app.emails[0];
    const toEmail =
      latestEmail?.direction === "OUTGOING"
        ? latestEmail.toAddress
        : latestEmail?.fromAddress || null;
    const draft = buildFallbackFollowUpDraft({
      firstName,
      toName: latestEmail?.fromName ?? "",
      company: app.company || "your team",
      role: app.role || "Software Engineer",
      originalSubject: latestEmail?.subject,
      daysQuiet,
    });

    freshDrafts.push({
      id,
      targetKind: "application",
      targetId: app.id,
      company: app.company || "Application",
      role: app.role || "Role",
      toEmail,
      toName: latestEmail?.fromName ?? "",
      subject: draft.subject,
      body: draft.body,
      daysQuiet,
      href: `/applications/${app.id}?tab=email`,
      createdAt: now.toISOString(),
    });
  }

  for (const mail of dueColdEmails) {
    const id = `cold:${mail.id}`;
    if (keptIds.has(id) || dismissedSet.has(id)) continue;
    const daysQuiet = Math.max(1, Math.round((Date.now() - (mail.sentAt?.getTime() ?? Date.now())) / 86_400_000));
    const draft = buildFallbackFollowUpDraft({
      firstName,
      toName: mail.toName,
      company: mail.company,
      role: mail.role,
      originalSubject: mail.subject,
      daysQuiet,
    });
    freshDrafts.push({
      id,
      targetKind: "cold_email",
      targetId: mail.id,
      company: mail.company || mail.toEmail,
      role: mail.role || "Outreach",
      toEmail: mail.toEmail,
      toName: mail.toName,
      subject: draft.subject,
      body: draft.body,
      daysQuiet,
      href: "/outreach",
      createdAt: now.toISOString(),
    });
    alerts.push({
      id: `alert:followup:${id}`,
      kind: "email_pending",
      title: `Follow-up drafted: ${mail.company || mail.toName || mail.toEmail}`,
      body: `${daysQuiet}d with no reply — polite follow-up is ready to send in 1 click.`,
      href: "/outreach",
      createdAt: now.toISOString(),
    });
  }

  const merged = [...freshDrafts, ...kept].slice(0, 20);
  await writeSettingJson(FOLLOW_UP_DRAFTS_KEY, merged);
  await recordAutomationAlerts(alerts);
  return { drafted: freshDrafts.length, totalActive: merged.length };
}

export async function loadFollowUpDrafts(): Promise<FollowUpDraft[]> {
  return readSettingJson<FollowUpDraft[]>(FOLLOW_UP_DRAFTS_KEY, []);
}

export async function dismissFollowUpDraft(id: string): Promise<void> {
  const [drafts, dismissed] = await Promise.all([
    readSettingJson<FollowUpDraft[]>(FOLLOW_UP_DRAFTS_KEY, []),
    readSettingJson<string[]>(DISMISSED_FOLLOW_UPS_KEY, []),
  ]);
  await Promise.all([
    writeSettingJson(FOLLOW_UP_DRAFTS_KEY, drafts.filter((d) => d.id !== id)),
    dismissed.includes(id)
      ? Promise.resolve()
      : writeSettingJson(DISMISSED_FOLLOW_UPS_KEY, [...dismissed.slice(-200), id]),
  ]);
}

// ─── 3. Auto-Generated Interview Prep Pack ───────────────────────────────────

export type InterviewPrepPack = {
  applicationId: string;
  company: string;
  role: string;
  stage: string;
  overview: string;
  focusAreas: string[];
  matchingStories: string[];
  likelyQuestions: string[];
  questionsToAsk: string[];
  generatedAt: string;
};

const aiPrepSchema = z.object({
  overview: z.string(),
  focusAreas: z.array(z.string()).max(5),
  matchingStories: z.array(z.string()).max(4),
  likelyQuestions: z.array(z.string()).max(5),
  questionsToAsk: z.array(z.string()).max(4),
});

/** Deterministic fallback builder when AI is unavailable so every interview still gets a tailored brief. */
export function buildFallbackInterviewPrep(input: {
  company: string;
  role: string;
  postingText: string;
  profileProjects: string[];
  profileSkills: string[];
}): Omit<InterviewPrepPack, "applicationId" | "company" | "role" | "stage" | "generatedAt"> {
  const hay = `${input.role} ${input.postingText}`.toLowerCase();
  const matchedSkills = input.profileSkills
    .filter((s) => s.length >= 2 && hay.includes(s.toLowerCase()))
    .slice(0, 6);

  const focusAreas = [
    matchedSkills.length > 0
      ? `Core stack overlap: ${matchedSkills.join(", ")}`
      : `Core fundamentals for ${input.role || "this engineering role"}`,
    /system design|architect|scale|distributed|backend/.test(hay)
      ? "System design: scalability, tradeoffs, failure modes, and data modeling"
      : "End-to-end feature ownership: architecture, UX polish, and testing tradeoffs",
    /ai|llm|agent|ml|rag/.test(hay)
      ? "Applied AI: evaluation loops, latency/cost tradeoffs, tool calling, and guardrails"
      : "Production debugging: observability, edge cases, and incident resolution",
  ];

  const matchingStories =
    input.profileProjects.length > 0
      ? input.profileProjects.slice(0, 3).map((p) => `Prepare a 2-minute STAR walkthrough for ${p}: problem, tradeoffs, and measurable outcome.`)
      : ["Prepare 2 recent shipped projects highlighting architecture tradeoffs, debugging, and measurable impact."];

  const likelyQuestions = [
    `Walk me through the hardest technical tradeoff you made recently relevant to ${input.role || "this role"}.`,
    `How would you design and ship a high-reliability feature for ${input.company || "our core product"} under tight constraints?`,
    "Tell me about a production bug or performance bottleneck you diagnosed end-to-end.",
    `Why ${input.company || "this team"}, and what part of the role excites you most?`,
  ];

  const questionsToAsk = [
    "What does a strong first 60–90 days look like in this role?",
    "What is the hardest technical or product bottleneck the team is tackling this quarter?",
    "How do engineering and product decide priorities and ship speed vs. reliability?",
  ];

  return {
    overview: `Auto-generated prep brief for ${input.role || "your role"} at ${input.company || "this company"} using your profile and posting details.`,
    focusAreas,
    matchingStories,
    likelyQuestions,
    questionsToAsk,
  };
}

/**
 * Automatically builds a concise 1-page Interview Prep Pack the moment any active application
 * enters `SCREENING` or `INTERVIEW` stage.
 */
export async function autoGenerateInterviewPrepPacks(): Promise<{ generated: number }> {
  const [candidates, existingMap, profile] = await Promise.all([
    prisma.application.findMany({
      where: {
        archivedAt: null,
        status: { in: [ApplicationStatus.SCREENING, ApplicationStatus.INTERVIEW] },
      },
      orderBy: { updatedAt: "desc" },
      take: 10,
      select: { id: true, company: true, role: true, status: true, postingText: true },
    }),
    readSettingJson<Record<string, InterviewPrepPack>>(INTERVIEW_PREP_PACKS_KEY, {}),
    loadProfile().catch(() => null),
  ]);

  const missing = candidates.filter((c) => !existingMap[c.id]);
  if (missing.length === 0) return { generated: 0 };

  const aiReady = await isAiConfigured().catch(() => false);
  const profileSkills = profile?.skills.map((s) => s.name) ?? [];
  const profileProjects = [
    ...(profile?.projects.map((p) => p.name) ?? []),
    ...(profile?.experience.map((e) => `${e.role} at ${e.company}`) ?? []),
  ].filter(Boolean);

  const alerts: AutomationAlert[] = [];
  let generated = 0;

  for (const app of missing.slice(0, 4)) {
    let packBody = buildFallbackInterviewPrep({
      company: app.company,
      role: app.role,
      postingText: app.postingText,
      profileProjects,
      profileSkills,
    });

    if (aiReady) {
      try {
        const provider = await getAiProvider();
        const aiPack = await provider.complete({
          system:
            "Create a sharp, practical 1-page technical interview prep brief tailored to the candidate's real projects and the target job posting. Keep every bullet concise and concrete.",
          messages: [
            {
              role: "user",
              content: `Company: ${app.company}\nRole: ${app.role}\nStage: ${app.status}\nCandidate Skills: ${profileSkills.slice(0, 20).join(", ")}\nCandidate Experience & Projects: ${profileProjects.slice(0, 8).join("; ")}\nJob Posting:\n${app.postingText.slice(0, 1800)}`,
            },
          ],
          schema: aiPrepSchema,
          schemaName: "interview_prep_pack",
          creativity: "BALANCED",
          effort: "low",
        });
        packBody = aiPack;
      } catch (err) {
        logServerError("automation interview prep ai", err);
      }
    }

    existingMap[app.id] = {
      applicationId: app.id,
      company: app.company || "Company",
      role: app.role || "Role",
      stage: app.status,
      ...packBody,
      generatedAt: new Date().toISOString(),
    };
    generated++;

    alerts.push({
      id: `alert:prep-pack:${app.id}`,
      kind: "email_stage",
      title: `Interview prep pack ready: ${app.company || "Interview"}`,
      body: `Tailored prep sheet generated for ${app.role || "your role"} (${app.status.toLowerCase()}).`,
      href: `/applications/${app.id}`,
      applicationId: app.id,
      createdAt: new Date().toISOString(),
    });
  }

  await writeSettingJson(INTERVIEW_PREP_PACKS_KEY, existingMap);
  await recordAutomationAlerts(alerts);
  return { generated };
}

export async function loadInterviewPrepPack(applicationId: string): Promise<InterviewPrepPack | null> {
  const map = await readSettingJson<Record<string, InterviewPrepPack>>(INTERVIEW_PREP_PACKS_KEY, {});
  return map[applicationId] ?? null;
}

export async function loadAllInterviewPrepPacks(): Promise<InterviewPrepPack[]> {
  const map = await readSettingJson<Record<string, InterviewPrepPack>>(INTERVIEW_PREP_PACKS_KEY, {});
  return Object.values(map).sort((a, b) => Date.parse(b.generatedAt) - Date.parse(a.generatedAt));
}

// ─── 4. Weekly GitHub Commits → Draft Resume Bullets ─────────────────────────

export type DraftResumeBullet = {
  id: string;
  repoFullName: string;
  area: WorkArea;
  bullet: string;
  commitCount: number;
  weekKey: string;
  status: "pending" | "accepted" | "dismissed";
  createdAt: string;
};

const NOISE_COMMIT_RE = /^(wip|merge\b|bump\b|v\d+\.\d+|chore:\s*bump|typo|formatting|lint|update readme)/i;

function isoWeekKey(date: Date): string {
  const copy = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  copy.setUTCDate(copy.getUTCDate() + 4 - (copy.getUTCDay() || 7));
  const yearStart = new Date(Date.UTC(copy.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((copy.getTime() - yearStart.getTime()) / 86_400_000 + 1) / 7);
  return `${copy.getUTCFullYear()}-W${String(weekNo).padStart(2, "0")}`;
}

/** Deterministic bullet generator turning real repo commit messages into crisp resume bullets. */
export function synthesizeResumeBulletFromCommits(repo: RepoActivity): string | null {
  const meaningful = repo.commits
    .map((c) => c.message.split("\n")[0]?.trim() ?? "")
    .filter((m) => m.length >= 12 && !NOISE_COMMIT_RE.test(m))
    .map((m) => m.replace(/^(feat|fix|refactor|perf|ui|build)(\([^)]+\))?:\s*/i, "").trim());

  if (meaningful.length === 0) return null;
  const repoShort = repo.fullName.split("/").pop() ?? repo.fullName;
  const highlights = [...new Set(meaningful)].slice(0, 2);
  const joined =
    highlights.length === 1
      ? highlights[0]
      : `${highlights[0]}; also delivered ${highlights[1]!.charAt(0).toLowerCase()}${highlights[1]!.slice(1)}`;
  return `Shipped ${meaningful.length} engineering update${meaningful.length === 1 ? "" : "s"} in ${repoShort}: ${joined}.`;
}

const aiResumeBulletsSchema = z.object({
  bullets: z.array(
    z.object({
      repoFullName: z.string(),
      bullet: z.string(),
    }),
  ),
});

/**
 * Turns meaningful commits from the latest GitHub WORK digest into crisp draft resume bullets
 * staged in Career Kit (Profile) with 1-click Keep / Dismiss.
 */
export async function generateWeeklyResumeBullets(): Promise<{ created: number }> {
  const [workDigest, existing, dismissedIds] = await Promise.all([
    prisma.dailyDigest.findFirst({
      where: { kind: DigestKind.WORK },
      orderBy: { day: "desc" },
      select: { bullets: true },
    }),
    readSettingJson<DraftResumeBullet[]>(DRAFT_RESUME_BULLETS_KEY, []),
    readSettingJson<string[]>(DISMISSED_RESUME_BULLETS_KEY, []),
  ]);

  const repos = ((workDigest?.bullets ?? {}) as { repos?: RepoActivity[] }).repos ?? [];
  if (repos.length === 0) return { created: 0 };

  const weekKey = isoWeekKey(new Date());
  const existingIds = new Set(existing.map((b) => b.id));
  const dismissedSet = new Set(dismissedIds);

  const candidates = repos
    .map((repo) => ({
      repo,
      id: `bullet:${weekKey}:${repo.fullName.toLowerCase()}`,
      fallback: synthesizeResumeBulletFromCommits(repo),
    }))
    .filter((c): c is { repo: RepoActivity; id: string; fallback: string } => Boolean(c.fallback))
    .filter((c) => !existingIds.has(c.id) && !dismissedSet.has(c.id))
    .slice(0, 4);

  if (candidates.length === 0) return { created: 0 };

  const polished = new Map<string, string>();
  if (await isAiConfigured().catch(() => false)) {
    try {
      const provider = await getAiProvider();
      const res = await provider.complete({
        system:
          "Rewrite each repository's weekly commit list into 1 strong, crisp, resume-ready achievement bullet (<= 24 words, action verb first, grounded ONLY in the commit messages).",
        messages: [
          {
            role: "user",
            content: candidates
              .map(
                (c) =>
                  `Repo: ${c.repo.fullName} (${c.repo.area})\nCommits:\n${c.repo.commits
                    .slice(0, 8)
                    .map((cm) => `- ${cm.message.split("\n")[0]}`)
                    .join("\n")}`,
              )
              .join("\n\n"),
          },
        ],
        schema: aiResumeBulletsSchema,
        schemaName: "weekly_resume_bullets",
        creativity: "FAITHFUL",
        effort: "low",
      });
      for (const item of res.bullets) {
        if (item.bullet.trim()) polished.set(item.repoFullName.toLowerCase(), item.bullet.trim());
      }
    } catch (err) {
      logServerError("automation weekly resume bullets ai", err);
    }
  }

  const nowIso = new Date().toISOString();
  const createdBullets: DraftResumeBullet[] = candidates.map((c) => ({
    id: c.id,
    repoFullName: c.repo.fullName,
    area: c.repo.area,
    bullet: polished.get(c.repo.fullName.toLowerCase()) ?? c.fallback,
    commitCount: c.repo.commits.length,
    weekKey,
    status: "pending",
    createdAt: nowIso,
  }));

  const merged = [...createdBullets, ...existing].slice(0, 24);
  await writeSettingJson(DRAFT_RESUME_BULLETS_KEY, merged);
  return { created: createdBullets.length };
}

export async function loadDraftResumeBullets(): Promise<DraftResumeBullet[]> {
  const all = await readSettingJson<DraftResumeBullet[]>(DRAFT_RESUME_BULLETS_KEY, []);
  return all.filter((b) => b.status === "pending");
}

/** 1-click Keep: saves the draft achievement bullet into the user's Profile Facts so every tailored resume can use it. */
export async function acceptDraftResumeBullet(id: string): Promise<{ saved: boolean }> {
  const all = await readSettingJson<DraftResumeBullet[]>(DRAFT_RESUME_BULLETS_KEY, []);
  const target = all.find((b) => b.id === id);
  if (!target) return { saved: false };

  const lastFact = await prisma.fact.findFirst({
    where: { applicationId: null },
    orderBy: { sort: "desc" },
    select: { sort: true },
  });
  await prisma.fact.create({
    data: {
      applicationId: null,
      text: target.bullet,
      sort: (lastFact?.sort ?? 0) + 1,
    },
  });

  const next = all.map((b) => (b.id === id ? { ...b, status: "accepted" as const } : b));
  await writeSettingJson(DRAFT_RESUME_BULLETS_KEY, next);
  return { saved: true };
}

export async function dismissDraftResumeBullet(id: string): Promise<void> {
  const [all, dismissed] = await Promise.all([
    readSettingJson<DraftResumeBullet[]>(DRAFT_RESUME_BULLETS_KEY, []),
    readSettingJson<string[]>(DISMISSED_RESUME_BULLETS_KEY, []),
  ]);
  await Promise.all([
    writeSettingJson(
      DRAFT_RESUME_BULLETS_KEY,
      all.map((b) => (b.id === id ? { ...b, status: "dismissed" as const } : b)),
    ),
    dismissed.includes(id)
      ? Promise.resolve()
      : writeSettingJson(DISMISSED_RESUME_BULLETS_KEY, [...dismissed.slice(-200), id]),
  ]);
}
