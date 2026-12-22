import "server-only";

import { ApplicationOrigin, ApplicationStatus, ColdEmailStatus, DocumentKind, EmailDirection, FunnelStage } from "@/generated/prisma/enums";
import { unitsSchema } from "@/lib/application-data";
import { emailAddresses, emailParts } from "@/lib/application-email";
import { resolveBaseResumePdf } from "@/lib/base-resume-pdf";
import { resolveFileName } from "@/lib/file-name";
import { renderPdf } from "@/lib/pdf/render";
import { prisma } from "@/lib/prisma";
import { loadProfileName } from "@/lib/profile-data";
import { loadSettings } from "@/lib/settings-data";
import { applyStatusChange } from "@/lib/status-changes";

import { loadGoogleAccount } from "./account";
import { GoogleError } from "./errors";
import { sendMail } from "./gmail";
import type { Attachment } from "./mime";

// Sending through Gmail (E15-2 + multi-account + cold outreach): the application's
// email with its PDFs, answers to employers in their thread, and outbound cold emails.
// Each send is explicitly triggered by the user; nothing goes out on its own.

const PRINTED = [
  { kind: DocumentKind.RESUME, path: "resume" },
  { kind: DocumentKind.COVER_LETTER, path: "letter" },
] as const;

/** "Jane Doe <jane@gmail.com>", from the profile's name and the account. */
async function sender(address: string): Promise<string> {
  const name = (await loadProfileName()).trim().replace(/[<>"]/g, "");
  return name ? `${name} <${address}>` : address;
}

export type SentApplication = { threadId: string; eventId: string | null; attachments: string[] };

/**
 * Sends the application's email from the selected (or primary) Gmail account, with the
 * tailored resume and cover letter attached, keeps the thread to watch for replies,
 * and moves a draft to Sent.
 */
export async function sendApplicationEmail(applicationId: string, accountId?: string): Promise<SentApplication> {
  const account = await loadGoogleAccount(accountId);
  if (!account) throw new GoogleError("not-connected", "Connect your Google account in Settings → Google first.");
  const application = await prisma.application.findUnique({ where: { id: applicationId }, include: { documents: { select: { kind: true, units: true } } } });
  if (!application) throw new GoogleError("unavailable", "That application no longer exists.");

  const units = unitsSchema.safeParse(application.documents.find((document) => document.kind === DocumentKind.EMAIL)?.units);
  if (!units.success) throw new GoogleError("unavailable", "Write the email first.");
  const { to, subject, body } = emailParts(units.data);
  if (emailAddresses(to).length === 0) throw new GoogleError("unavailable", "Add who it's to first: the posting doesn't give an address.");
  if (!subject.trim() || !body.trim()) throw new GoogleError("unavailable", "The email needs a subject and a message.");

  const [name, settings] = await Promise.all([loadProfileName(), loadSettings()]);
  const attachments: Attachment[] = [];
  for (const { kind, path } of PRINTED) {
    if (!application.documents.some((document) => document.kind === kind)) continue;
    attachments.push({
      fileName: resolveFileName(settings.fileNamePattern, { name, company: application.company, role: application.role, doc: kind, date: new Date() }),
      contentType: "application/pdf",
      data: await renderPdf(`/print/${path}/${applicationId}`),
    });
  }

  const from = await sender(account.email);
  const sent = await sendMail({ from, to, subject, body, attachments }, { accountId: account.id });
  await prisma.$transaction([
    prisma.application.update({ where: { id: applicationId }, data: { emailThreadId: sent.threadId } }),
    prisma.emailMessage.upsert({
      where: { gmailId: sent.id },
      create: {
        gmailId: sent.id,
        threadId: sent.threadId,
        googleAccountId: account.id,
        applicationId,
        direction: EmailDirection.OUTGOING,
        fromName: name.trim(),
        fromAddress: account.email.toLowerCase(),
        toAddress: to,
        subject,
        body,
        sentAt: new Date(),
        handledAt: new Date(),
      },
      update: {},
    }),
  ]);

  let eventId: string | null = null;
  if (application.status === ApplicationStatus.DRAFT) {
    const change = await applyStatusChange(prisma, applicationId, ApplicationStatus.SENT);
    if (change.outcome === "changed") eventId = change.event.id;
  }
  return { threadId: sent.threadId, eventId, attachments: attachments.map((file) => file.fileName) };
}

/** "Re: …", unless it already is. */
export const replySubject = (subject: string) => (/^\s*(re|aw|sv|antw)\s*:/i.test(subject) ? subject.trim() : `Re: ${subject.trim()}`);

/** Sends the answer to an employer's mail in its thread, using the Gmail account that received it. */
export async function sendReply(emailId: string, body: string): Promise<{ applicationId: string | null }> {
  const email = await prisma.emailMessage.findUnique({ where: { id: emailId } });
  if (!email) throw new GoogleError("unavailable", "That email is no longer in Dossier.");
  const account = await loadGoogleAccount(email.googleAccountId ?? undefined);
  if (!account) throw new GoogleError("not-connected", "Connect your Google account in Settings → Google first.");
  if (!body.trim()) throw new GoogleError("unavailable", "Write the answer first.");
  if (/\[…\]|\[\.\.\.\]/.test(body)) throw new GoogleError("unavailable", "Fill in the parts marked […] first.");

  const to = email.fromName ? `${email.fromName.replace(/[<>"]/g, "")} <${email.fromAddress}>` : email.fromAddress;
  const subject = replySubject(email.subject);
  const sent = await sendMail(
    { from: await sender(account.email), to, subject, body, inReplyTo: email.messageId || undefined },
    { threadId: email.threadId, accountId: account.id },
  );
  await prisma.$transaction([
    prisma.emailMessage.update({ where: { id: emailId }, data: { handledAt: new Date(), replyDraft: "", replyGaps: [] } }),
    prisma.emailMessage.upsert({
      where: { gmailId: sent.id },
      create: {
        gmailId: sent.id,
        threadId: sent.threadId,
        googleAccountId: account.id,
        applicationId: email.applicationId,
        coldEmailId: email.coldEmailId,
        direction: EmailDirection.OUTGOING,
        fromName: (await loadProfileName()).trim(),
        fromAddress: account.email.toLowerCase(),
        toAddress: to,
        subject,
        body,
        sentAt: new Date(),
        handledAt: new Date(),
      },
      update: {},
    }),
  ]);
  return { applicationId: email.applicationId };
}

/** Sends a cold outreach email from its selected (or primary) Gmail account and starts tracking replies. */
export async function sendColdEmail(
  coldEmailId: string,
  options: { attachBaseResume?: boolean } = {},
): Promise<{ threadId: string; attachedResume: string | null }> {
  const record = await prisma.coldEmail.findUnique({ where: { id: coldEmailId } });
  if (!record) throw new GoogleError("unavailable", "That cold email no longer exists.");
  if (!record.toEmail.trim() || !record.subject.trim() || !record.body.trim()) {
    throw new GoogleError("unavailable", "Recipient email, subject, and message body are required.");
  }

  const account = await loadGoogleAccount(record.googleAccountId ?? undefined);
  if (!account) throw new GoogleError("not-connected", "Connect a Gmail account in Settings → Google first.");

  const profileNameRaw = await loadProfileName();
  const profileName = profileNameRaw.trim();
  const now = new Date();

  const attachments: Attachment[] = [];
  let attachedResume: string | null = null;
  if (options.attachBaseResume) {
    const resolved = await resolveBaseResumePdf({
      name: profileName,
      company: record.company,
      role: record.role,
      date: now,
    });
    attachments.push({
      fileName: resolved.fileName,
      contentType: "application/pdf",
      data: resolved.pdf,
    });
    attachedResume = resolved.fileName;
  }

  const to = record.toName.trim() ? `${record.toName.trim().replace(/[<>"]/g, "")} <${record.toEmail.trim()}>` : record.toEmail.trim();
  const from = await sender(account.email);
  const sent = await sendMail(
    { from, to, subject: record.subject.trim(), body: record.body.trim(), attachments: attachments.length > 0 ? attachments : undefined },
    { threadId: record.threadId ?? undefined, accountId: account.id },
  );
  const defaultFollowUp = record.followUpAt ?? new Date(now.getTime() + 4 * 86_400_000);

  // Automatically record sent cold outreach in the Sent Pipeline (/applications) if not already tracked
  const companyLabel =
    record.company.trim() ||
    record.toEmail.trim().split("@")[1]?.replace(/\.[a-z]{2,}$/i, "") ||
    record.toEmail.trim();
  const roleLabel = record.role.trim() || "Engineering Role";
  const existingApp = await prisma.application.findFirst({
    where: {
      archivedAt: null,
      OR: [
        { emailThreadId: sent.threadId },
        {
          company: { equals: companyLabel, mode: "insensitive" },
          role: { equals: roleLabel, mode: "insensitive" },
        },
      ],
    },
    select: { id: true, status: true },
  });

  let applicationId = existingApp?.id ?? null;
  if (!existingApp) {
    const createdApp = await prisma.application.create({
      data: {
        origin: ApplicationOrigin.MANUAL,
        awaitingReview: false,
        status: ApplicationStatus.SENT,
        furthestStage: FunnelStage.SENT,
        sentAt: now,
        emailThreadId: sent.threadId,
        company: companyLabel.slice(0, 200),
        role: roleLabel.slice(0, 200),
        title: `${roleLabel} — ${companyLabel}`.slice(0, 300),
        postingText: `Cold outreach sent via Gmail to ${to}\nSubject: ${record.subject.trim()}\n\n${record.body.trim()}`.slice(0, 20_000),
      },
      select: { id: true },
    });
    applicationId = createdApp.id;
  } else if (existingApp.status === ApplicationStatus.DRAFT) {
    await prisma.application.update({
      where: { id: existingApp.id },
      data: {
        status: ApplicationStatus.SENT,
        furthestStage: FunnelStage.SENT,
        sentAt: now,
        emailThreadId: sent.threadId,
      },
    });
  }

  await prisma.$transaction([
    prisma.coldEmail.update({
      where: { id: coldEmailId },
      data: {
        googleAccountId: account.id,
        status: ColdEmailStatus.SENT,
        threadId: sent.threadId,
        sentAt: now,
        followUpAt: defaultFollowUp,
      },
    }),
    prisma.emailMessage.upsert({
      where: { gmailId: sent.id },
      create: {
        gmailId: sent.id,
        threadId: sent.threadId,
        googleAccountId: account.id,
        coldEmailId,
        applicationId,
        direction: EmailDirection.OUTGOING,
        fromName: profileName,
        fromAddress: account.email.toLowerCase(),
        toAddress: to,
        subject: record.subject.trim(),
        body: record.body.trim(),
        sentAt: now,
        handledAt: now,
      },
      update: {},
    }),
  ]);
  return { threadId: sent.threadId, attachedResume };
}

/**
 * Sends a short follow-up bump in the exact same Gmail thread (`threadId` + `In-Reply-To`)
 * for a previously sent `ColdEmail`, and advances `followUpAt` by 5 days.
 */
export async function sendColdEmailFollowUp(
  coldEmailId: string,
  customBody?: string,
): Promise<{ threadId: string }> {
  const record = await prisma.coldEmail.findUnique({
    where: { id: coldEmailId },
    include: {
      emails: {
        where: { direction: EmailDirection.OUTGOING },
        orderBy: { sentAt: "desc" },
        take: 2,
        select: { messageId: true, sentAt: true },
      },
    },
  });
  if (!record) throw new GoogleError("unavailable", "That cold email no longer exists.");
  if (record.status !== ColdEmailStatus.SENT) {
    throw new GoogleError("unavailable", "Only sent cold emails waiting on a reply can receive a follow-up.");
  }
  // Guard against accidental duplicate follow-ups on the same thread within 12 hours.
  if (record.emails.length >= 2) {
    const lastOutgoing = record.emails[0];
    if (lastOutgoing && Date.now() - lastOutgoing.sentAt.getTime() < 12 * 3_600_000) {
      throw new GoogleError("unavailable", "A follow-up was already sent on this thread today.");
    }
  }

  const account = await loadGoogleAccount(record.googleAccountId ?? undefined);
  if (!account) throw new GoogleError("not-connected", "Connect a Gmail account in Settings → Google first.");

  const profileName = (await loadProfileName()).trim();
  const firstName = record.toName.trim().split(/\s+/)[0] || "";
  const defaultBump = [
    firstName ? `Hi ${firstName},` : "Hi,",
    "",
    `Just bumping this to the top of your inbox in case it got buried — still excited about what you're building${record.company ? ` at ${record.company}` : ""}.`,
    "",
    "Happy to share a quick demo or chat for 10 minutes whenever convenient.",
    "",
    profileName ? `Best,\n${profileName}` : "Best,",
  ].join("\n");

  const body = customBody?.trim() || defaultBump;
  const to = record.toName.trim()
    ? `${record.toName.trim().replace(/[<>"]/g, "")} <${record.toEmail.trim()}>`
    : record.toEmail.trim();
  const subject = replySubject(record.subject || `Following up${record.company ? ` — ${record.company}` : ""}`);
  const inReplyTo = record.emails[0]?.messageId || undefined;
  const now = new Date();

  const sent = await sendMail(
    { from: await sender(account.email), to, subject, body, inReplyTo },
    { threadId: record.threadId ?? undefined, accountId: account.id },
  );

  await prisma.$transaction([
    prisma.coldEmail.update({
      where: { id: coldEmailId },
      data: {
        threadId: sent.threadId,
        followUpAt: new Date(now.getTime() + 5 * 86_400_000),
      },
    }),
    prisma.emailMessage.upsert({
      where: { gmailId: sent.id },
      create: {
        gmailId: sent.id,
        threadId: sent.threadId,
        googleAccountId: account.id,
        coldEmailId,
        direction: EmailDirection.OUTGOING,
        fromName: profileName,
        fromAddress: account.email.toLowerCase(),
        toAddress: to,
        subject,
        body,
        sentAt: now,
        handledAt: now,
      },
      update: {},
    }),
  ]);

  return { threadId: sent.threadId };
}
