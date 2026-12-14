import "server-only";

import {
  ApplicationOrigin,
  ApplicationStatus,
  BookmarkStatus,
  ColdEmailStatus,
  EmailDirection,
  FunnelStage,
  ReplyKind,
} from "@/generated/prisma/enums";
import { getAiProvider } from "@/lib/ai";
import { isAiConfigured } from "@/lib/ai/config";
import { sendDesktopNotification } from "@/lib/desktop-notify";
import { isJobAlertOrPromoEmail } from "@/lib/google/job-alert-filter";
import { logServerError } from "@/lib/log";
import { prisma } from "@/lib/prisma";
import { extractAllEmails, extractAllUrls } from "@/lib/text-links";
import { z } from "zod";

export const AUTOMATION_DISMISSED_SOURCES_KEY = "automation.dismissedSources";
export const AUTOMATION_ALERTS_KEY = "automation.recentAlerts";

export type AutomationAlertKind =
  | "bookmark_job"
  | "email_applied"
  | "email_pending"
  | "email_stage"
  | "stale_chrome_tab";

export type AutomationAlert = {
  id: string;
  kind: AutomationAlertKind;
  title: string;
  body: string;
  href: string;
  applicationId?: string;
  createdAt: string;
  notified?: boolean;
};

export type AutoAddedSource = {
  kind: "bookmark" | "email" | "chrome-tab";
  key: string;
  label: string;
};

/** Parses `Application.extractedWith` to determine if an application was auto-added by Almanac's automation engine. */
export function parseAutoAddedSource(extractedWith: string | null | undefined): AutoAddedSource | null {
  if (!extractedWith || !extractedWith.startsWith("auto:")) return null;
  if (extractedWith.startsWith("auto:bookmark:")) {
    return { kind: "bookmark", key: extractedWith, label: "Auto-added · X Bookmark" };
  }
  if (extractedWith.startsWith("auto:email:")) {
    return { kind: "email", key: extractedWith, label: "Auto-added · Gmail" };
  }
  if (extractedWith.startsWith("auto:chrome-tab:")) {
    return { kind: "chrome-tab", key: extractedWith, label: "Auto-added · Chrome Tab" };
  }
  return null;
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

export async function recordAutomationAlerts(incoming: AutomationAlert[]): Promise<void> {
  if (incoming.length === 0) return;
  const existing = await readSettingJson<AutomationAlert[]>(AUTOMATION_ALERTS_KEY, []);
  const seenIds = new Set(existing.map((a) => a.id));
  const fresh = incoming.filter((a) => !seenIds.has(a.id));
  if (fresh.length === 0) return;
  const merged = [...fresh, ...existing].slice(0, 35);
  await writeSettingJson(AUTOMATION_ALERTS_KEY, merged);

  // Immediately fire native OS desktop notifications (capped at 3 per batch so we never spam)
  for (const alert of fresh.slice(0, 3)) {
    void sendDesktopNotification(alert.title, alert.body);
  }
}

export async function loadAutomationAlerts(): Promise<AutomationAlert[]> {
  return readSettingJson<AutomationAlert[]>(AUTOMATION_ALERTS_KEY, []);
}

export async function markAutomationAlertsNotified(ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  const idSet = new Set(ids);
  const existing = await readSettingJson<AutomationAlert[]>(AUTOMATION_ALERTS_KEY, []);
  let changed = false;
  const next = existing.map((item) => {
    if (idSet.has(item.id) && !item.notified) {
      changed = true;
      return { ...item, notified: true };
    }
    return item;
  });
  if (changed) await writeSettingJson(AUTOMATION_ALERTS_KEY, next);
}

/** Records a dismissed auto-added source key so Almanac never re-creates it. */
export async function rememberDismissedAutoSource(sourceKey: string): Promise<void> {
  if (!sourceKey) return;
  const existing = await readSettingJson<string[]>(AUTOMATION_DISMISSED_SOURCES_KEY, []);
  if (!existing.includes(sourceKey)) {
    await writeSettingJson(AUTOMATION_DISMISSED_SOURCES_KEY, [...existing.slice(-400), sourceKey]);
  }
}

/** 1-click Undo / Dismiss for an auto-added application: deletes it and remembers its source key. */
export async function undoAutoAddedApplication(applicationId: string): Promise<{ removed: boolean }> {
  const app = await prisma.application.findUnique({
    where: { id: applicationId },
    select: { id: true, extractedWith: true },
  });
  if (!app) return { removed: false };
  if (app.extractedWith?.startsWith("auto:")) {
    await rememberDismissedAutoSource(app.extractedWith);
  }
  await prisma.application.delete({ where: { id: app.id } });
  const alerts = await readSettingJson<AutomationAlert[]>(AUTOMATION_ALERTS_KEY, []);
  const filtered = alerts.filter((a) => a.applicationId !== applicationId);
  if (filtered.length !== alerts.length) {
    await writeSettingJson(AUTOMATION_ALERTS_KEY, filtered);
  }
  return { removed: true };
}

// ─── Pure Extraction & Classification Helpers (unit-tested) ───────────────────

export function extractHiringEmails(text: string): string[] {
  return extractAllEmails(text);
}

export function extractHiringEmail(text: string): string | null {
  return extractHiringEmails(text)[0] ?? null;
}

export function extractExternalJobUrls(text: string): string[] {
  return extractAllUrls(text).filter(
    (clean) => !/^https?:\/\/(t\.co|x\.com|twitter\.com|pic\.twitter\.com)\//i.test(clean),
  );
}

export function extractExternalJobUrl(text: string, fallbackUrl: string): string {
  return extractExternalJobUrls(text)[0] ?? fallbackUrl;
}

const ROLE_PATTERNS = [
  /\bhiring\s+(?:a\s+|an\s+)?([A-Z][A-Za-z0-9/+ .-]{2,48}?(?:Engineer|Developer|Designer|Architect|Lead|Manager|Scientist|Intern|SRE|DevOps|Researcher))\b/,
  /\blooking\s+for\s+(?:a\s+|an\s+)?([A-Z][A-Za-z0-9/+ .-]{2,48}?(?:Engineer|Developer|Designer|Architect|Lead|Manager|Scientist|Intern|SRE|DevOps|Researcher))\b/,
  /\b((?:Senior|Staff|Lead|Principal|Junior|Founding|Backend|Frontend|Full[- ]?Stack|Software|AI|ML|DevOps|Cloud|Platform|Product|Systems|Go|Golang|Rust|React|Node)\s+[A-Za-z0-9/+ .-]{2,36}?(?:Engineer|Developer|Designer|Architect|Intern|Role))\b/i,
];

const COMPANY_IS_HIRING_PATTERN =
  /(?:^|[\n.!?]\s*)([A-Z][A-Za-z0-9&._-]{1,28}(?:\s+[A-Z][A-Za-z0-9&._-]{1,18})?)\s+is\s+hiring\b/;
const COMPANY_AT_PATTERN = /\b(?:at|@|for|with|join)\s+([A-Z][A-Za-z0-9&._-]{1,32}(?:\s+[A-Z][A-Za-z0-9&._-]{1,20})?)/;
const COMPANY_STOPWORDS_RE =
  /^(US|UK|SF|NYC|Remote|India|Bangalore|Bengaluru|AI|ML|College|Tech|Startup|Startups|Students|Engineers|Developers|Hiring|Jobs|Role|Roles|Team|Our|The|This|That|Your|My|We|Anyone|Someone|Freshers)$/i;

export function extractBookmarkJobDetails(input: {
  text: string;
  summary: string;
  authorName: string;
  authorHandle: string;
  url: string;
}): {
  company: string;
  role: string;
  postingUrl: string;
  postingUrls: string[];
  hiringEmail: string | null;
  hiringEmails: string[];
} {
  const combined = `${input.summary}\n${input.text}`;
  const hiringEmails = extractHiringEmails(combined);
  const hiringEmail = hiringEmails[0] ?? null;
  const externalUrls = extractExternalJobUrls(input.text);
  const postingUrl = externalUrls[0] ?? input.url;
  const postingUrls = externalUrls.length > 0 ? externalUrls : [input.url];

  let role = "";
  for (const re of ROLE_PATTERNS) {
    const match = re.exec(combined);
    if (match?.[1]) {
      role = match[1].trim().replace(/\s+/g, " ");
      break;
    }
  }
  if (!role) {
    role = input.summary
      ? input.summary.replace(/\s+/g, " ").trim().slice(0, 72)
      : "Hiring lead from X";
  }

  let company = "";
  const isHiringMatch = COMPANY_IS_HIRING_PATTERN.exec(combined);
  if (isHiringMatch?.[1] && !COMPANY_STOPWORDS_RE.test(isHiringMatch[1].trim())) {
    company = isHiringMatch[1].trim();
  }
  if (!company) {
    const compMatch = COMPANY_AT_PATTERN.exec(combined);
    if (compMatch?.[1] && !COMPANY_STOPWORDS_RE.test(compMatch[1].trim())) {
      company = compMatch[1].trim();
    }
  }
  if (!company && hiringEmail) {
    const domainPart = hiringEmail.split("@")[1]?.split(".")[0] ?? "";
    if (domainPart && !/^(gmail|yahoo|outlook|hotmail|proton|icloud)$/i.test(domainPart)) {
      company = domainPart.charAt(0).toUpperCase() + domainPart.slice(1);
    }
  }
  if (!company) {
    company = (input.authorName || input.authorHandle.replace(/^@/, "") || "X Lead").trim();
  }

  return { company, role, postingUrl, postingUrls, hiringEmail, hiringEmails };
}

export type EmailJobIntent = {
  action: "applied" | "pending" | "screening" | "interview" | "offer" | "rejected";
  status: ApplicationStatus;
  furthestStage: FunnelStage | null;
  company: string;
  role: string;
};

const APPLIED_CONFIRM_RE =
  /\b(thank you for applying|thanks for applying|we(?:'ve| have)? received your application|application (?:received|submitted|confirmed|confirmation)|successfully applied|you applied to|your application to|application has been received)\b/i;

const PENDING_JOB_RE =
  /\b(continue your application|saved a draft of your job application|return to complete and submit|finish submitting your application|complete your application|finish your application|incomplete application|pending application|action required.*(?:application|assessment|coding|challenge|interview|profile)|reminder.*(?:complete|finish|submit).*(?:application|assessment)|take[- ]?home|coding challenge|online assessment|hackerrank|codesignal|codility|karat)\b/i;

const OUTGOING_APPLY_RE =
  /\b(application for|applying for|my resume|attached my resume|interested in the .*role|reaching out about the .*position|software engineer|backend engineer|full[- ]?stack|sde)\b/i;

const JOB_RECIPIENT_PREFIX_RE = /^(jobs|careers|hiring|recruiting|recruit|talent|hr|people|apply|founders?)@/i;

const INTERVIEW_EMAIL_RE =
  /\b(invite you to interview|schedule (?:a |an )?(?:call|interview|chat)|interview invitation|technical interview|next round|onsite interview|hiring manager call)\b/i;

const OFFER_EMAIL_RE = /\b(offer of employment|job offer|pleased to offer you|formal offer|offer letter)\b/i;

const REJECT_EMAIL_RE =
  /\b(unfortunately.*(?:not moving forward|other candidates|not selected)|decided not to move forward|will not be moving forward|regret to inform you|not moving forward with your application)\b/i;

const NOISE_SENDER_RE =
  /\b(newsletter|digest|unsubscribe|job alert|new jobs for you|recommended jobs|jobs matching your|daily jobs|weekly jobs|linkedin job alerts|naukri alert|indeed alert)\b/i;

function guessCompanyFromEmail(fromName: string, fromAddress: string, subject: string): string {
  // e.g. "Thank you for applying to Stripe" / "Your application at Linear"
  const subjMatch =
    /\b(?:applying to|application (?:to|at|with)|interview (?:with|at)|offer from)\s+([A-Z][A-Za-z0-9&._ -]{1,36}?)(?:\s*[-–—|:,!.]|\s+for\b|$)/i.exec(
      subject,
    );
  if (subjMatch?.[1]) return subjMatch[1].trim();

  const cleanFrom = fromName
    .replace(/\b(recruiting|careers|talent|hiring|team|hr|jobs|no[- ]?reply|noreply)\b/gi, "")
    .replace(/[|–—-]+$/g, "")
    .trim();
  if (cleanFrom.length >= 2 && cleanFrom.length <= 42 && !/@/.test(cleanFrom)) {
    return cleanFrom;
  }

  const host = fromAddress.split("@")[1]?.toLowerCase() ?? "";
  const root = host.replace(/^(mail|jobs|careers|hire|recruiting|apply|notifications)\./, "").split(".")[0] ?? "";
  if (
    root &&
    !/^(gmail|yahoo|outlook|hotmail|greenhouse|lever|ashbyhq|workday|myworkday|icims|smartrecruiters|linkedin|indeed|naukri|wellfound)$/i.test(
      root,
    )
  ) {
    return root.charAt(0).toUpperCase() + root.slice(1);
  }
  return fromName.trim() || "Company";
}

function guessRoleFromEmail(subject: string, body: string): string {
  const combined = `${subject}\n${body.slice(0, 600)}`;
  const forMatch =
    /\b(?:application for|applying for|position of|role of|for the)\s+(?:the\s+)?([A-Z][A-Za-z0-9/+ .-]{2,55}?)(?:\s+(?:at|with|role|position)\b|\s*[-–—|,.!(\n]|$)/i.exec(
      combined,
    );
  if (forMatch?.[1]) return forMatch[1].trim();

  for (const re of ROLE_PATTERNS) {
    const m = re.exec(combined);
    if (m?.[1]) return m[1].trim();
  }
  return subject.replace(/^(re|fwd?):\s*/i, "").trim().slice(0, 80) || "Job application";
}

/**
 * Deterministically detects whether an unlinked Gmail message represents:
 * - an Applied job confirmation / outgoing application email (`SENT`)
 * - a Pending / incomplete job application or assessment (`DRAFT`)
 * - an external interview / offer / rejection update (`INTERVIEW` / `OFFER` / `REJECTED`)
 */
export function detectEmailJobIntent(input: {
  direction: EmailDirection;
  fromName: string;
  fromAddress: string;
  toAddress?: string;
  subject: string;
  body: string;
  category?: string | null;
  kind?: ReplyKind | null;
}): EmailJobIntent | null {
  const text = `${input.subject}\n${input.body.slice(0, 1500)}`;

  // Drop mass job-alert digests & ad blasts (these are NOT applied/pending applications)
  if (
    input.direction === EmailDirection.INCOMING &&
    (NOISE_SENDER_RE.test(text) ||
      isJobAlertOrPromoEmail({
        fromName: input.fromName,
        fromAddress: input.fromAddress,
        subject: input.subject,
        body: input.body,
        category: input.category,
      }))
  ) {
    return null;
  }

  if (input.direction === EmailDirection.OUTGOING) {
    const toAddr = (input.toAddress ?? "").toLowerCase();
    const isJobRecipient = JOB_RECIPIENT_PREFIX_RE.test(toAddr);
    if (isJobRecipient || OUTGOING_APPLY_RE.test(text)) {
      const targetAddr = toAddr || input.fromAddress;
      return {
        action: "applied",
        status: ApplicationStatus.SENT,
        furthestStage: FunnelStage.SENT,
        company: guessCompanyFromEmail("", targetAddr, input.subject),
        role: guessRoleFromEmail(input.subject, input.body),
      };
    }
    return null;
  }

  // Incoming mail
  const isJobCategory =
    input.category === "job_reply" ||
    input.category === "recruiter" ||
    input.category === "interview" ||
    input.category === "offer";

  if (OFFER_EMAIL_RE.test(text) || input.kind === ReplyKind.OFFER) {
    return {
      action: "offer",
      status: ApplicationStatus.OFFER,
      furthestStage: FunnelStage.OFFER,
      company: guessCompanyFromEmail(input.fromName, input.fromAddress, input.subject),
      role: guessRoleFromEmail(input.subject, input.body),
    };
  }

  if (PENDING_JOB_RE.test(text)) {
    return {
      action: "pending",
      status: ApplicationStatus.DRAFT,
      furthestStage: null,
      company: guessCompanyFromEmail(input.fromName, input.fromAddress, input.subject),
      role: guessRoleFromEmail(input.subject, input.body),
    };
  }

  if (INTERVIEW_EMAIL_RE.test(text) || input.kind === ReplyKind.INTERVIEW) {
    return {
      action: "interview",
      status: ApplicationStatus.INTERVIEW,
      furthestStage: FunnelStage.INTERVIEW,
      company: guessCompanyFromEmail(input.fromName, input.fromAddress, input.subject),
      role: guessRoleFromEmail(input.subject, input.body),
    };
  }

  if (REJECT_EMAIL_RE.test(text) || input.kind === ReplyKind.REJECTION) {
    return {
      action: "rejected",
      status: ApplicationStatus.REJECTED,
      furthestStage: FunnelStage.SENT,
      company: guessCompanyFromEmail(input.fromName, input.fromAddress, input.subject),
      role: guessRoleFromEmail(input.subject, input.body),
    };
  }

  if (APPLIED_CONFIRM_RE.test(text) || input.kind === ReplyKind.ACKNOWLEDGEMENT) {
    return {
      action: "applied",
      status: ApplicationStatus.SENT,
      furthestStage: FunnelStage.SENT,
      company: guessCompanyFromEmail(input.fromName, input.fromAddress, input.subject),
      role: guessRoleFromEmail(input.subject, input.body),
    };
  }

  if (isJobCategory && /\b(application|role|position|hiring|opportunity)\b/i.test(text)) {
    return {
      action: "screening",
      status: ApplicationStatus.SCREENING,
      furthestStage: FunnelStage.SCREENING,
      company: guessCompanyFromEmail(input.fromName, input.fromAddress, input.subject),
      role: guessRoleFromEmail(input.subject, input.body),
    };
  }

  return null;
}

const aiBookmarkExtractSchema = z.object({
  company: z.string(),
  role: z.string(),
  hiringEmail: z.string().nullable(),
});

// ─── Pipeline Auto-Routers ───────────────────────────────────────────────────

/**
 * Auto-routes unread hiring X bookmarks (`category === "job"`) straight into:
 * 1. Jobs Pipeline as a `DRAFT` (Pending) application tagged `auto:bookmark:<tweetId>`
 * 2. Outreach & Leads as a `ColdEmail` draft when the tweet includes a hiring email
 * 3. Today alert feed + desktop notification
 */
export async function routeHiringBookmarksToPipeline(): Promise<{
  createdApps: number;
  createdOutreach: number;
}> {
  const [hiringBookmarks, existingAutoApps, dismissedKeys, existingApps, existingOutreach] =
    await Promise.all([
      prisma.xBookmark.findMany({
        where: { status: BookmarkStatus.UNREAD, category: "job" },
        orderBy: [{ bookmarkedAt: "desc" }, { createdAt: "desc" }],
        take: 25,
      }),
      prisma.application.findMany({
        where: { extractedWith: { startsWith: "auto:bookmark:" } },
        select: { extractedWith: true },
      }),
      readSettingJson<string[]>(AUTOMATION_DISMISSED_SOURCES_KEY, []),
      prisma.application.findMany({
        where: { archivedAt: null },
        select: { id: true, postingUrl: true, company: true, role: true },
      }),
      prisma.coldEmail.findMany({
        select: { toEmail: true, subject: true },
      }),
    ]);

  const seenSources = new Set([
    ...existingAutoApps.map((a) => a.extractedWith ?? ""),
    ...dismissedKeys,
  ]);
  const existingUrls = new Set(
    existingApps
      .map((a) => a.postingUrl.trim().toLowerCase().replace(/\/+$/, ""))
      .filter(Boolean),
  );
  const existingOutreachEmails = new Set(
    existingOutreach.map((c) => c.toEmail.trim().toLowerCase()),
  );

  const aiReady = await isAiConfigured().catch(() => false);
  const alerts: AutomationAlert[] = [];
  let createdApps = 0;
  let createdOutreach = 0;

  for (const bookmark of hiringBookmarks) {
    const sourceKey = `auto:bookmark:${bookmark.tweetId}`;
    if (seenSources.has(sourceKey)) continue;

    let details = extractBookmarkJobDetails({
      text: bookmark.text,
      summary: bookmark.summary,
      authorName: bookmark.authorName,
      authorHandle: bookmark.authorHandle,
      url: bookmark.url,
    });

    // Optional fast AI polish for company & role name if heuristic fell back to tweet handle
    if (aiReady && (!details.company || details.role === "Hiring lead from X")) {
      try {
        const provider = await getAiProvider();
        const extracted = await provider.complete({
          system:
            "Extract the hiring company name, target role title, and hiring email address (or null) from this X/Twitter hiring post. Be concise.",
          messages: [
            {
              role: "user",
              content: `Author: ${bookmark.authorName} (${bookmark.authorHandle})\nText: ${bookmark.text.slice(0, 700)}`,
            },
          ],
          schema: aiBookmarkExtractSchema,
          schemaName: "extract_hiring_bookmark",
          creativity: "FAITHFUL",
          effort: "low",
        });
        details = {
          ...details,
          company: extracted.company.trim() || details.company,
          role: extracted.role.trim() || details.role,
          hiringEmail: extracted.hiringEmail?.trim() || details.hiringEmail,
        };
      } catch (err) {
        logServerError("auto-route bookmark ai extract", err);
      }
    }

    const normalizedUrl = details.postingUrl.trim().toLowerCase().replace(/\/+$/, "");
    if (normalizedUrl && existingUrls.has(normalizedUrl)) {
      seenSources.add(sourceKey);
      continue;
    }

    const created = await prisma.application.create({
      data: {
        origin: ApplicationOrigin.AGENT,
        awaitingReview: false,
        status: ApplicationStatus.DRAFT,
        company: details.company,
        role: details.role,
        title: `${details.role} — ${details.company}`,
        postingUrl: details.postingUrl,
        postingText: `Auto-captured from X bookmark by ${bookmark.authorHandle || bookmark.authorName}:\n\n${bookmark.text}\n\nSource: ${bookmark.url}`,
        extractedWith: sourceKey,
      },
      select: { id: true, company: true, role: true },
    });

    createdApps++;
    seenSources.add(sourceKey);
    if (normalizedUrl) existingUrls.add(normalizedUrl);

    // If the hiring tweet includes one or more email addresses, stage an outreach draft for each unique email (up to 5)!
    const emailsToDraft = [
      ...new Set([
        ...details.hiringEmails,
        ...(details.hiringEmail ? [details.hiringEmail] : []),
      ]),
    ].slice(0, 5);
    let draftedForBookmark = 0;
    for (const emailAddr of emailsToDraft) {
      if (existingOutreachEmails.has(emailAddr)) continue;
      await prisma.coldEmail
        .create({
          data: {
            toName: bookmark.authorName || "",
            toEmail: emailAddr,
            company: details.company,
            role: details.role,
            subject: `Application for ${details.role} at ${details.company}`,
            body: `Hi${bookmark.authorName ? ` ${bookmark.authorName.split(" ")[0]}` : ""},\n\nI saw your post about hiring for ${details.role} at ${details.company} and would love to be considered.\n\nSource post: ${bookmark.url}`,
            status: ColdEmailStatus.DRAFT,
            notes: `Auto-drafted from X bookmark (${bookmark.url})`,
          },
        })
        .catch((err) => logServerError("auto-route bookmark outreach draft", err));
      existingOutreachEmails.add(emailAddr);
      createdOutreach++;
      draftedForBookmark++;
    }

    alerts.push({
      id: `alert:${sourceKey}`,
      kind: "bookmark_job",
      title: `Hiring bookmark added: ${created.company}`,
      body:
        draftedForBookmark > 1
          ? `${created.role} added to Jobs Pipeline (Pending) + ${draftedForBookmark} outreach drafts prepared.`
          : details.hiringEmail
            ? `${created.role} added to Jobs Pipeline (Pending) + email draft prepared for ${details.hiringEmail}.`
            : `${created.role} added to Jobs Pipeline (Pending).`,
      href: `/applications/${created.id}`,
      applicationId: created.id,
      createdAt: new Date().toISOString(),
    });
  }

  await recordAutomationAlerts(alerts);
  return { createdApps, createdOutreach };
}

const STAGE_RANK: Record<ApplicationStatus, number> = {
  DRAFT: 0,
  SENT: 1,
  SCREENING: 2,
  INTERVIEW: 3,
  OFFER: 4,
  ACCEPTED: 5,
  REJECTED: 5,
  DECLINED: 5,
};

/**
 * Scans recent unlinked Gmail messages (incoming confirmations/pending/updates + outgoing
 * job application emails) and automatically creates or updates Applications in the Pipeline.
 */
export async function routeJobEmailsToPipeline(): Promise<{
  createdApps: number;
  updatedApps: number;
}> {
  const since = new Date(Date.now() - 14 * 86_400_000);
  const [unlinkedEmails, existingApps, dismissedKeys] = await Promise.all([
    prisma.emailMessage.findMany({
      where: {
        applicationId: null,
        dismissedAt: null,
        sentAt: { gte: since },
      },
      orderBy: { sentAt: "desc" },
      take: 60,
      select: {
        id: true,
        threadId: true,
        direction: true,
        fromName: true,
        fromAddress: true,
        toAddress: true,
        subject: true,
        body: true,
        category: true,
        kind: true,
        sentAt: true,
      },
    }),
    prisma.application.findMany({
      where: { archivedAt: null },
      select: {
        id: true,
        company: true,
        role: true,
        status: true,
        furthestStage: true,
        emailThreadId: true,
        extractedWith: true,
      },
    }),
    readSettingJson<string[]>(AUTOMATION_DISMISSED_SOURCES_KEY, []),
  ]);

  const dismissedSet = new Set(dismissedKeys);
  const seenAutoKeys = new Set(existingApps.map((a) => a.extractedWith ?? ""));
  const alerts: AutomationAlert[] = [];
  let createdApps = 0;
  let updatedApps = 0;

  for (const mail of unlinkedEmails) {
    const sourceKey = `auto:email:${mail.id}`;
    const threadKey = `auto:email:thread:${mail.threadId}`;
    if (
      dismissedSet.has(sourceKey) ||
      dismissedSet.has(threadKey) ||
      seenAutoKeys.has(sourceKey) ||
      seenAutoKeys.has(threadKey)
    ) {
      continue;
    }

    const intent = detectEmailJobIntent({
      direction: mail.direction,
      fromName: mail.fromName,
      fromAddress: mail.fromAddress,
      toAddress: mail.toAddress,
      subject: mail.subject,
      body: mail.body,
      category: mail.category,
      kind: mail.kind,
    });
    if (!intent) continue;

    // Try matching an existing application by threadId or normalized company name first
    const normComp = intent.company.trim().toLowerCase();
    const existing = existingApps.find(
      (a) =>
        (mail.threadId && a.emailThreadId === mail.threadId) ||
        (normComp.length >= 3 && a.company.trim().toLowerCase() === normComp),
    );

    if (existing) {
      await prisma.emailMessage.update({
        where: { id: mail.id },
        data: { applicationId: existing.id },
      });

      const shouldAdvance = STAGE_RANK[intent.status] > STAGE_RANK[existing.status];
      if (shouldAdvance) {
        await prisma.application.update({
          where: { id: existing.id },
          data: {
            status: intent.status,
            ...(intent.furthestStage ? { furthestStage: intent.furthestStage } : {}),
            ...(intent.status === ApplicationStatus.SENT ? { sentAt: mail.sentAt } : {}),
            ...(mail.threadId && !existing.emailThreadId ? { emailThreadId: mail.threadId } : {}),
          },
        });
        existing.status = intent.status;
        updatedApps++;
        alerts.push({
          id: `alert:email-update:${mail.id}`,
          kind: "email_stage",
          title: `${existing.company} moved to ${intent.status.toLowerCase()}`,
          body: `Updated from Gmail: "${mail.subject}"`,
          href: `/applications/${existing.id}?tab=conversation`,
          applicationId: existing.id,
          createdAt: new Date().toISOString(),
        });
      }
      continue;
    }

    // Create a brand-new Pipeline entry with exact status (Applied = SENT, Pending = DRAFT, etc.)
    const created = await prisma.application.create({
      data: {
        origin: ApplicationOrigin.AGENT,
        awaitingReview: false,
        status: intent.status,
        furthestStage: intent.furthestStage,
        sentAt: intent.status === ApplicationStatus.SENT ? mail.sentAt : null,
        company: intent.company,
        role: intent.role,
        title: `${intent.role} — ${intent.company}`,
        postingText: `Auto-captured from Gmail (${mail.subject}):\n\n${mail.body.slice(0, 3000)}`,
        emailThreadId: mail.threadId || null,
        extractedWith: threadKey,
      },
      select: { id: true, company: true, role: true, status: true, furthestStage: true, emailThreadId: true, extractedWith: true },
    });

    await prisma.emailMessage.update({
      where: { id: mail.id },
      data: { applicationId: created.id },
    });

    existingApps.push(created);
    seenAutoKeys.add(sourceKey);
    seenAutoKeys.add(threadKey);
    createdApps++;

    const statusLabel =
      intent.action === "applied"
        ? "Applied"
        : intent.action === "pending"
          ? "Pending"
          : intent.status.toLowerCase();

    alerts.push({
      id: `alert:email-new:${mail.id}`,
      kind:
        intent.action === "applied"
          ? "email_applied"
          : intent.action === "pending"
            ? "email_pending"
            : "email_stage",
      title: `Job email added (${statusLabel}): ${created.company}`,
      body: `${created.role} — detected from "${mail.subject}"`,
      href: `/applications/${created.id}?tab=conversation`,
      applicationId: created.id,
      createdAt: new Date().toISOString(),
    });
  }

  await recordAutomationAlerts(alerts);
  return { createdApps, updatedApps };
}
