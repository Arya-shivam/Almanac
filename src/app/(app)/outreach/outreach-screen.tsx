"use client";

import { ArrowUpRight, Building2, Briefcase, CheckCircle2, FileText, Mail, Paperclip, PenLine, RefreshCw, Send, Sparkles, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Dialog } from "radix-ui";
import { useMemo, useState, useTransition, type ReactNode } from "react";

import { LinkifiedText } from "@/components/linkified-text";
import { PageContainer, PageHeader } from "@/components/page-header";
import { SyncRangePicker } from "@/components/sync-range-picker";
import { toastResult } from "@/components/toast";
import { Button, buttonClassName } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { BookmarkStatus, ColdEmailStatus } from "@/generated/prisma/enums";
import { cn } from "@/lib/cn";
import {
  createBulkColdEmailDraftsAction,
  createColdEmailAction,
  deleteColdEmailAction,
  draftColdEmailAiAction,
  sendColdEmailAction,
  sendDirectColdEmailAction,
  updateBookmarkStatusAction,
  updateColdEmailAction,
} from "@/lib/daily-briefing/actions";
import { checkInbox } from "@/lib/google/actions";
import type { BookmarkHiringLead, LeadContactEntry } from "@/lib/outreach/bookmark-leads";
import { coldEmailTemplate } from "@/lib/outreach/email-format";
import type { SyncRangeInput } from "@/lib/sync-range";

import { DripQueuePanel } from "./drip-queue-panel";
import { sendColdEmailFollowUpAction } from "./founder-actions";
import { FounderRadarPanel, type FounderDraftSeed } from "./founder-radar-panel";

type ColdEmailView = {
  id: string;
  googleAccountId: string | null;
  senderEmail: string | null;
  toName: string;
  toEmail: string;
  company: string;
  role: string;
  subject: string;
  body: string;
  status: ColdEmailStatus;
  sentAt: string | null;
  repliedAt: string | null;
  followUpAt: string | null;
  followUpCount?: number;
  lastFollowUpAt?: string | null;
  notes: string;
  replies: { id: string; from: string; summary: string; sentAt: string; fromSpam: boolean }[];
};

type ComposerState = {
  /** Existing ColdEmail draft id when editing a saved draft. */
  draftId?: string;
  /** Source X Bookmark when opened from a hiring lead card. */
  sourceLead?: BookmarkHiringLead;
  googleAccountId: string;
  toName: string;
  toEmail: string;
  company: string;
  role: string;
  context: string;
  jobDescription: string;
  matchedKeywords: string[];
  subject: string;
  body: string;
  followUpDays: number;
  attachBaseResume: boolean;
  markBookmarkDone: boolean;
};

type LeadFilter = "pending" | "contacted" | "all";

const STATUS_BADGE: Record<ColdEmailStatus, string> = {
  DRAFT: "bg-selected text-ink",
  SENT: "bg-blue-500/15 text-blue-600 dark:text-blue-300",
  REPLIED: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300",
  ARCHIVED: "bg-line text-muted",
};

function relativeDate(iso: string | null): string {
  if (!iso) return "";
  const ts = Date.parse(iso);
  if (Number.isNaN(ts)) return "";
  const diffHours = Math.floor((Date.now() - ts) / 3_600_000);
  if (diffHours < 1) return "Just now";
  if (diffHours < 24) return `${diffHours}h ago`;
  const diffDays = Math.floor(diffHours / 24);
  if (diffDays === 1) return "Yesterday";
  if (diffDays < 7) return `${diffDays}d ago`;
  return new Date(ts).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

function defaultSubjectForEntry(company: string, role: string): string {
  if (role && company) return `${role} at ${company}`;
  if (role) return `Regarding ${role}`;
  if (company) return `Interested in engineering roles at ${company}`;
  return "";
}

function defaultBodyForEntry(company: string, role: string, sourceUrl: string, toName: string, signature: string): string {
  return coldEmailTemplate({ toName, company, role, signature, note: `I found it through this post: ${sourceUrl}` });
}

function entryForEmail(lead: BookmarkHiringLead, email: string): LeadContactEntry | undefined {
  return lead.entries?.find((e) => e.email?.toLowerCase() === email.toLowerCase());
}

function shortHrefLabel(url: string): string {
  try {
    const parsed = new URL(url);
    return `${parsed.hostname.replace(/^www\./, "")}${parsed.pathname === "/" ? "" : parsed.pathname}`.slice(0, 44);
  } catch {
    return url.slice(0, 44);
  }
}

function emptyComposer(
  defaultAccountId: string,
  prefill?: { toEmail: string; toName: string; company: string; role: string; context: string },
): ComposerState {
  return {
    googleAccountId: defaultAccountId,
    toName: prefill?.toName ?? "",
    toEmail: prefill?.toEmail ?? "",
    company: prefill?.company ?? "",
    role: prefill?.role ?? "",
    context: prefill?.context ?? "",
    jobDescription: "",
    matchedKeywords: [],
    subject: "",
    body: "",
    followUpDays: 4,
    attachBaseResume: true,
    markBookmarkDone: false,
  };
}

export function OutreachScreen({
  leads,
  records,
  accounts,
  aiReady,
  monidConfigured = false,
  prefill,
  followUpId = "",
  signature,
  overview,
}: {
  /** The sign-off with the name, portfolio, GitHub and LinkedIn. */
  signature: string;
  overview?: ReactNode;
  leads: BookmarkHiringLead[];
  records: ColdEmailView[];
  accounts: { id: string; email: string; isPrimary: boolean }[];
  aiReady: boolean;
  monidConfigured?: boolean;
  followUpId?: string;
  prefill: { toEmail: string; toName: string; company: string; role: string; context: string };
}) {
  const router = useRouter();
  const [busy, startBusy] = useTransition();
  const [drafting, startDrafting] = useTransition();
  const followUpTarget = useMemo(
    () => (followUpId ? records.find((r) => r.id === followUpId) ?? null : null),
    [followUpId, records],
  );
  const [section, setSection] = useState<"radar" | "drip" | "bookmarks" | "tracker">(
    followUpTarget ? "tracker" : "radar",
  );
  const [syncRange, setSyncRange] = useState<SyncRangeInput>({ preset: "14d" });
  const [leadFilter, setLeadFilter] = useState<LeadFilter>("pending");
  const [leadQuery, setLeadQuery] = useState("");
  const [expandedLeads, setExpandedLeads] = useState<Record<string, boolean>>({});
  const [dismissedLeadIds, setDismissedLeadIds] = useState<Record<string, boolean>>({});
  const [sentCompanies, setSentCompanies] = useState<Set<string>>(
    () =>
      new Set(
        records
          .filter((r) => r.status === ColdEmailStatus.SENT || r.status === ColdEmailStatus.REPLIED)
          .map((r) => r.company.trim().toLowerCase())
          .filter(Boolean),
      ),
  );
  const [sentEmails, setSentEmails] = useState<Set<string>>(
    () =>
      new Set(
        records
          .filter((r) => r.status === ColdEmailStatus.SENT || r.status === ColdEmailStatus.REPLIED)
          .map((r) => r.toEmail.trim().toLowerCase())
          .filter(Boolean),
      ),
  );
  const [sentBookmarkIds, setSentBookmarkIds] = useState<Set<string>>(() => new Set());
  const [sendingFollowUpId, setSendingFollowUpId] = useState<string | null>(null);
  const [followedUpAtById, setFollowedUpAtById] = useState<Record<string, string>>({});
  const [showSourcePost, setShowSourcePost] = useState(true);
  const [showJdBox, setShowJdBox] = useState(true);

  const defaultAccountId = accounts.find((a) => a.isPrimary)?.id ?? accounts[0]?.id ?? "";
  const hasPrefill = Boolean(followUpTarget || prefill.toEmail || prefill.context || prefill.company || prefill.role);
  const [composerOpen, setComposerOpen] = useState(hasPrefill);
  const [composer, setComposer] = useState<ComposerState>(() => {
    if (followUpTarget) {
      const firstName = followUpTarget.toName.trim().split(/\s+/)[0] || "";
      const greeting = firstName ? `Hi ${firstName},` : "Hi,";
      const subject = /^re:/i.test(followUpTarget.subject.trim())
        ? followUpTarget.subject.trim()
        : `Re: ${followUpTarget.subject.trim() || defaultSubjectForEntry(followUpTarget.company, followUpTarget.role)}`;
      const roleBit = followUpTarget.role
        ? ` about the ${followUpTarget.role} role${followUpTarget.company ? ` at ${followUpTarget.company}` : ""}`
        : followUpTarget.company
          ? ` about ${followUpTarget.company}`
          : "";
      const body = [
        greeting,
        "",
        `Following up on my earlier note${roleBit}. Still very interested — happy to share a quick walkthrough of my recent work or jump on a brief call whenever convenient.`,
        "",
        signature,
      ]
        .filter((line, idx, arr) => !(line === "" && arr[idx - 1] === ""))
        .join("\n")
        .trim();
      return {
        googleAccountId: followUpTarget.googleAccountId || defaultAccountId,
        toName: followUpTarget.toName,
        toEmail: followUpTarget.toEmail,
        company: followUpTarget.company,
        role: followUpTarget.role,
        context: followUpTarget.notes || `Follow-up to: ${followUpTarget.subject}`,
        jobDescription: "",
        matchedKeywords: [],
        subject,
        body,
        followUpDays: 4,
        attachBaseResume: true,
        markBookmarkDone: false,
      };
    }
    return emptyComposer(defaultAccountId, prefill);
  });
  const [composerError, setComposerError] = useState<string | null>(null);

  const patchComposer = (patch: Partial<ComposerState>) => {
    setComposerError(null);
    setComposer((prev) => ({ ...prev, ...patch }));
  };

  const openBlankComposer = () => {
    setComposer(emptyComposer(defaultAccountId));
    setShowJdBox(true);
    setComposerOpen(true);
  };

  const openFounderComposer = (seed: FounderDraftSeed) => {
    setComposer({
      googleAccountId: defaultAccountId,
      toName: seed.toName,
      toEmail: seed.toEmail,
      company: seed.company,
      role: seed.role,
      context: seed.context.slice(0, 1900),
      jobDescription: "",
      matchedKeywords: [],
      subject: seed.subject,
      body: seed.body,
      followUpDays: 4,
      attachBaseResume: true,
      markBookmarkDone: false,
    });
    setShowJdBox(false);
    setComposerOpen(true);
  };

  const sendFollowUp = (id: string) =>
    startBusy(async () => {
      setSendingFollowUpId(id);
      try {
        const res = toastResult(await sendColdEmailFollowUpAction({ id }));
        if (res.ok) {
          setFollowedUpAtById((prev) => ({ ...prev, [id]: new Date().toISOString() }));
          router.refresh();
        }
      } finally {
        setSendingFollowUpId(null);
      }
    });

  const openLeadComposer = (lead: BookmarkHiringLead, chosenEmail?: string) => {
    const targetEmail = chosenEmail ?? lead.primaryEmail;
    const matchedEntry = entryForEmail(lead, targetEmail);
    const isMultiCompany = lead.emails.length > 1;
    const company = matchedEntry?.company || (isMultiCompany ? "" : lead.company);
    const role = matchedEntry?.role || lead.role;
    const toName = isMultiCompany ? "" : lead.recipientName;
    const contextParts = [
      `Hiring post on X by ${lead.authorName || lead.authorHandle}${lead.authorHandle ? ` (${lead.authorHandle})` : ""}`,
      `Link: ${lead.url}`,
      matchedEntry?.line ? `Specific listing: ${matchedEntry.line}` : "",
      lead.text,
    ].filter(Boolean);
    setComposer({
      sourceLead: lead,
      googleAccountId: defaultAccountId,
      toName,
      toEmail: targetEmail,
      company,
      role,
      context: contextParts.join("\n").slice(0, 1900),
      jobDescription: "",
      matchedKeywords: [],
      subject: defaultSubjectForEntry(company, role),
      body: "",
      followUpDays: 4,
      attachBaseResume: true,
      markBookmarkDone: !isMultiCompany,
    });
    setShowSourcePost(true);
    setShowJdBox(false);
    setComposerOpen(true);
  };

  const switchComposerEmail = (lead: BookmarkHiringLead, email: string) => {
    const matchedEntry = entryForEmail(lead, email);
    const company = matchedEntry?.company || "";
    const role = matchedEntry?.role || lead.role;
    const isMultiCompany = lead.emails.length > 1;
    const toName = isMultiCompany ? "" : lead.recipientName;
    const contextParts = [
      `Hiring post on X by ${lead.authorName || lead.authorHandle}${lead.authorHandle ? ` (${lead.authorHandle})` : ""}`,
      `Link: ${lead.url}`,
      matchedEntry?.line ? `Specific listing: ${matchedEntry.line}` : "",
      lead.text,
    ].filter(Boolean);
    patchComposer({
      toEmail: email,
      toName,
      company,
      role,
      subject: defaultSubjectForEntry(company, role),
      context: contextParts.join("\n").slice(0, 1900),
    });
  };

  const createBulkDraftsForLead = (lead: BookmarkHiringLead) =>
    startBusy(async () => {
      const items = lead.emails.slice(0, 20).map((email) => {
        const entry = entryForEmail(lead, email);
        const company = entry?.company || (lead.emails.length === 1 ? lead.company : "");
        const role = entry?.role || lead.role;
        const toName = lead.emails.length === 1 ? lead.recipientName : "";
        return {
          toEmail: email,
          toName,
          company,
          role,
          subject: defaultSubjectForEntry(company, role) || `Application${company ? ` — ${company}` : ""}`,
          body: defaultBodyForEntry(company, role, lead.url, toName, signature),
          notes: `From X post (${lead.url})${entry?.line ? `\nLine: ${entry.line}` : ""}`.slice(0, 1900),
        };
      });
      const res = await createBulkColdEmailDraftsAction({
        ...(defaultAccountId ? { googleAccountId: defaultAccountId } : {}),
        followUpDays: 4,
        items,
      });
      if (toastResult(res).ok) {
        if (composer.company.trim()) {
          setSentCompanies((prev) => new Set([...prev, composer.company.trim().toLowerCase()]));
        }
        setComposerOpen(false);
        router.refresh();
      }
    });

  const openDraftComposer = (record: ColdEmailView) => {
    setComposer({
      draftId: record.id,
      googleAccountId: record.googleAccountId ?? defaultAccountId,
      toName: record.toName,
      toEmail: record.toEmail,
      company: record.company,
      role: record.role,
      context: record.notes,
      jobDescription: "",
      matchedKeywords: [],
      subject: record.subject,
      body: record.body,
      followUpDays: 4,
      attachBaseResume: true,
      markBookmarkDone: false,
    });
    setShowJdBox(false);
    setComposerOpen(true);
  };

  const draftWithAi = () =>
    startDrafting(async () => {
      const res = await draftColdEmailAiAction({
        toName: composer.toName,
        company: composer.company,
        role: composer.role,
        context: composer.context,
        jobDescription: composer.jobDescription,
      });
      const checked = toastResult(res);
      if (checked.ok && checked.data) {
        patchComposer({
          subject: checked.data.subject,
          body: checked.data.body,
          matchedKeywords: checked.data.matchedKeywords ?? [],
          ...(checked.data.inferredCompany && !composer.company.trim()
            ? { company: checked.data.inferredCompany }
            : {}),
          ...(checked.data.inferredRole && !composer.role.trim()
            ? { role: checked.data.inferredRole }
            : {}),
        });
      }
    });

  const saveDraft = () =>
    startBusy(async () => {
      setComposerError(null);
      const payload = {
        ...(composer.googleAccountId ? { googleAccountId: composer.googleAccountId } : {}),
        toName: composer.toName.trim(),
        toEmail: composer.toEmail.trim(),
        company: composer.company.trim(),
        role: composer.role.trim(),
        subject: composer.subject.trim(),
        body: composer.body.trim(),
        notes: [composer.context.trim(), composer.jobDescription.trim() ? `JD:\n${composer.jobDescription.trim()}` : ""]
          .filter(Boolean)
          .join("\n\n")
          .slice(0, 5_000),
      };
      const res = composer.draftId
        ? await updateColdEmailAction({ id: composer.draftId, ...payload })
        : await createColdEmailAction({ ...payload, followUpDays: composer.followUpDays });
      if (toastResult(res).ok) {
        setComposerOpen(false);
        router.refresh();
      } else if (!res.ok) {
        const fieldMsgs = res.fieldErrors
          ? Object.entries(res.fieldErrors)
              .filter(([, msgs]) => msgs && msgs.length > 0)
              .map(([k, msgs]) => `${k}: ${msgs!.join(", ")}`)
          : [];
        setComposerError(fieldMsgs.length > 0 ? fieldMsgs.join(" · ") : res.error);
      }
    });

  const sendDirect = () =>
    startBusy(async () => {
      setComposerError(null);
      const res = await sendDirectColdEmailAction({
        ...(composer.draftId ? { id: composer.draftId } : {}),
        ...(composer.googleAccountId ? { googleAccountId: composer.googleAccountId } : {}),
        toName: composer.toName.trim(),
        toEmail: composer.toEmail.trim(),
        company: composer.company.trim(),
        role: composer.role.trim(),
        subject: composer.subject.trim(),
        body: composer.body.trim(),
        notes: [composer.context.trim(), composer.jobDescription.trim() ? `JD:\n${composer.jobDescription.trim()}` : ""]
          .filter(Boolean)
          .join("\n\n")
          .slice(0, 5_000),
        followUpDays: composer.followUpDays,
        attachBaseResume: composer.attachBaseResume,
        ...(composer.sourceLead ? { bookmarkId: composer.sourceLead.bookmarkId, markBookmarkDone: composer.markBookmarkDone } : {}),
      });
      if (toastResult(res).ok) {
        if (composer.company.trim()) {
          setSentCompanies((prev) => new Set([...prev, composer.company.trim().toLowerCase()]));
        }
        if (composer.toEmail.trim()) {
          setSentEmails((prev) => new Set([...prev, composer.toEmail.trim().toLowerCase()]));
        }
        if (composer.sourceLead?.bookmarkId) {
          setSentBookmarkIds((prev) => new Set([...prev, composer.sourceLead!.bookmarkId]));
        }
        setComposerOpen(false);
        router.refresh();
      } else if (!res.ok) {
        const fieldMsgs = res.fieldErrors
          ? Object.entries(res.fieldErrors)
              .filter(([, msgs]) => msgs && msgs.length > 0)
              .map(([k, msgs]) => `${k}: ${msgs!.join(", ")}`)
          : [];
        setComposerError(fieldMsgs.length > 0 ? fieldMsgs.join(" · ") : res.error);
      }
    });

  const sendSavedDraft = (id: string) =>
    startBusy(async () => {
      if (toastResult(await sendColdEmailAction({ id })).ok) router.refresh();
    });

  const archive = (id: string) =>
    startBusy(async () => {
      if (toastResult(await updateColdEmailAction({ id, status: ColdEmailStatus.ARCHIVED })).ok) router.refresh();
    });

  const remove = (id: string) =>
    startBusy(async () => {
      if (toastResult(await deleteColdEmailAction({ id })).ok) router.refresh();
    });

  const checkReplies = () =>
    startBusy(async () => {
      toastResult(await checkInbox({ range: syncRange }));
      router.refresh();
    });

  const leadCounts = useMemo(() => {
    const contacted = leads.filter((l) => l.outreach?.status === ColdEmailStatus.SENT || l.outreach?.status === ColdEmailStatus.REPLIED).length;
    return {
      pending: leads.length - contacted,
      contacted,
      all: leads.length,
    };
  }, [leads]);

  const dismissBookmarkLead = (bookmarkId: string) =>
    startBusy(async () => {
      setDismissedLeadIds((prev) => ({ ...prev, [bookmarkId]: true }));
      if (toastResult(await updateBookmarkStatusAction({ id: bookmarkId, status: BookmarkStatus.DONE })).ok) {
        router.refresh();
      }
    });

  const visibleLeads = useMemo(() => {
    const q = leadQuery.trim().toLowerCase();
    return leads.filter((lead) => {
      if (dismissedLeadIds[lead.bookmarkId]) return false;
      const isContacted = lead.outreach?.status === ColdEmailStatus.SENT || lead.outreach?.status === ColdEmailStatus.REPLIED;
      if (leadFilter === "pending" && isContacted) return false;
      if (leadFilter === "contacted" && !isContacted) return false;
      if (!q) return true;
      return (
        lead.primaryEmail.toLowerCase().includes(q) ||
        lead.emails.some((e) => e.includes(q)) ||
        lead.company.toLowerCase().includes(q) ||
        lead.role.toLowerCase().includes(q) ||
        lead.authorName.toLowerCase().includes(q) ||
        lead.authorHandle.toLowerCase().includes(q) ||
        lead.text.toLowerCase().includes(q)
      );
    });
  }, [leads, leadFilter, leadQuery, dismissedLeadIds]);

  const canSendDirect = accounts.length > 0 && Boolean(composer.toEmail.trim() && composer.subject.trim() && composer.body.trim());

  return (
    <PageHeader
      title="Outreach"
      description={`${leads.length} hiring ${leads.length === 1 ? "lead" : "leads"} from your bookmarks`}
      actions={
        <div className="flex flex-wrap items-center gap-2">
          {accounts.length > 0 && (
            <SyncRangePicker
              value={syncRange}
              onChange={setSyncRange}
              disabled={busy}
              ariaLabel="Outreach reply sync range"
            />
          )}
          <Button variant="secondary" onClick={checkReplies} disabled={busy || accounts.length === 0}>
            <RefreshCw size={14} className={cn("mr-1.5", busy && "animate-spin")} />
            {busy ? "Checking…" : "Check replies"}
          </Button>
          {accounts.length === 0 ? (
            <Link href="/settings?section=google" className={buttonClassName("primary", "md", "hover:text-on-primary")}>
              Connect Gmail
            </Link>
          ) : (
            <Button variant="primary" onClick={openBlankComposer}>
              <PenLine size={14} className="mr-1.5" />
              Compose email
            </Button>
          )}
        </div>
      }
    >
      {overview}

      <PageContainer>
        {/* ─── Top Workspace Switcher: Founder Radar (Backdoor) · X Hiring Leads · Tracker ─── */}
        <div className="flex flex-wrap items-center gap-2 border-b border-line pb-3">
          {(
            [
              { id: "radar", label: "Founder Radar · Backdoor" },
              { id: "drip", label: "Auto Drip Queue" },
              { id: "bookmarks", label: `X Hiring Leads (${leads.length})` },
              { id: "tracker", label: `Outreach Tracker (${records.length})` },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSection(tab.id)}
              className={cn(
                "rounded-full border px-3.5 py-1.5 text-xs font-semibold transition-colors",
                section === tab.id
                  ? "border-primary bg-primary text-on-primary"
                  : "border-line-field bg-card text-muted hover:border-line-strong hover:text-ink",
              )}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {/* ─── 1. Backdoor-Style Founder Radar ─── */}
        {section === "radar" && (
          <FounderRadarPanel
            monidConfigured={monidConfigured}
            signature={signature}
            sentCompanies={sentCompanies}
            sentEmails={sentEmails}
            onOpenComposer={openFounderComposer}
          />
        )}

        {/* ─── 1b. Automated 30–50/day Tailored Cold Outreach Drip Queue ─── */}
        {section === "drip" && <DripQueuePanel />}

        {/* ─── 2. Hiring leads auto-extracted from X Bookmarks ─── */}
        {section === "bookmarks" && (
        <section aria-label="Hiring leads with emails" className="flex flex-col gap-4">
          <div className="flex flex-wrap items-end justify-between gap-3 border-b border-line">
            <div className="flex flex-col gap-1 pb-2">
              <h2 className="font-serif text-section text-ink">Hiring leads from X Bookmarks</h2>
              <div className="-mb-2 flex items-center gap-5 pt-1">
                {(
                  [
                    { id: "pending", label: "To contact", count: leadCounts.pending },
                    { id: "contacted", label: "Contacted", count: leadCounts.contacted },
                    { id: "all", label: "All leads", count: leadCounts.all },
                  ] as const
                ).map((t) => {
                  const active = leadFilter === t.id;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setLeadFilter(t.id)}
                      className={cn(
                        "flex cursor-pointer items-center gap-1.5 border-b-2 pb-2.5 text-sm font-medium motion-safe:transition-[color,border-color] motion-safe:duration-200",
                        active ? "border-ink text-ink" : "border-transparent text-muted hover:text-ink",
                      )}
                    >
                      <span>{t.label}</span>
                      <span className={cn("text-xs font-medium tabular-nums motion-safe:transition-colors motion-safe:duration-200", active ? "text-ink" : "text-muted")}>{t.count}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="w-full pb-2.5 sm:w-[260px]">
              <Input
                aria-label="Search hiring leads"
                placeholder="Search email, company, role…"
                value={leadQuery}
                onChange={(e) => setLeadQuery(e.target.value)}
              />
            </div>
          </div>

          {visibleLeads.length === 0 ? (
            <Card className="flex flex-col items-start gap-2">
              <h3 className="text-card text-ink">
                {leads.length === 0 ? "No hiring bookmarks with email addresses yet" : "No hiring leads match this filter"}
              </h3>
              <p className="text-sm text-muted">
                {leads.length === 0
                  ? "Whenever you bookmark an X hiring post that includes a contact email (e.g. founder@company.com or jobs [at] company.io), it will appear here automatically with a 1-click Send email button."
                  : "Switch filter tabs or clear the search box to view other leads."}
              </p>
              {leads.length === 0 && (
                <Link href="/bookmarks" className={buttonClassName("secondary", "sm")}>
                  Go to X Bookmarks
                </Link>
              )}
            </Card>
          ) : (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              {visibleLeads.map((lead) => {
                const isExpanded = Boolean(expandedLeads[lead.bookmarkId]);
                const isLong = lead.text.trim().length > 160;
                const isLeadSent =
                  lead.outreach?.status === ColdEmailStatus.SENT ||
                  lead.outreach?.status === ColdEmailStatus.REPLIED ||
                  sentBookmarkIds.has(lead.bookmarkId) ||
                  lead.emails.some((addr) => sentEmails.has(addr.trim().toLowerCase()));
                return (
                  <article
                    key={lead.bookmarkId}
                    className={cn(
                      "flex flex-col justify-between gap-3 rounded-card border p-5 transition-colors",
                      isLeadSent
                        ? "border-emerald-500/40 bg-emerald-500/[0.06] hover:border-emerald-500/55 dark:bg-emerald-500/[0.08]"
                        : "border-line-card bg-card hover:border-line-strong",
                    )}
                  >
                    <div className="flex flex-col gap-2.5">
                      {/* Metadata header: author + relative date + outreach badge */}
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5">
                          <span className="size-1.5 rounded-full bg-fresh" aria-hidden="true" />
                          <span className="truncate font-semibold text-ink">{lead.authorName || lead.authorHandle || "X post"}</span>
                          {lead.authorHandle && lead.authorHandle !== lead.authorName && (
                            <span className="truncate text-muted">{lead.authorHandle}</span>
                          )}
                          {lead.bookmarkedAt && (
                            <>
                              <span className="text-faint" aria-hidden="true">·</span>
                              <span className="text-muted tabular-nums">{relativeDate(lead.bookmarkedAt)}</span>
                            </>
                          )}
                        </div>
                        <div className="flex items-center gap-1.5">
                          {lead.outreach && (
                            <span className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${STATUS_BADGE[lead.outreach.status]}`}>
                              {lead.outreach.status === ColdEmailStatus.SENT && lead.outreach.sentAt
                                ? `Sent · Done (${relativeDate(lead.outreach.sentAt)})`
                                : lead.outreach.status}
                            </span>
                          )}
                          <button
                            type="button"
                            onClick={() => dismissBookmarkLead(lead.bookmarkId)}
                            aria-label={`Dismiss ${lead.company || lead.headline}`}
                            title="Dismiss lead"
                            className="grid size-6 place-items-center rounded-md text-muted transition-colors hover:bg-hover hover:text-ink"
                          >
                            <X size={13} aria-hidden="true" />
                          </button>
                        </div>
                      </div>

                      {/* Extracted emails + inferred Company & Role metadata chips */}
                      <div className="flex flex-wrap items-center gap-1.5">
                        {lead.emails.map((email) => (
                          <button
                            key={email}
                            type="button"
                            onClick={() => openLeadComposer(lead, email)}
                            title={`Compose email to ${email}`}
                            className="inline-flex items-center gap-1 rounded-[6px] border border-line-field bg-hover px-2 py-0.5 font-mono text-xs font-medium text-ink hover:border-line-strong"
                          >
                            <Mail size={11} className="text-muted" aria-hidden="true" />
                            {email}
                          </button>
                        ))}
                        {lead.company && (
                          <span className="inline-flex items-center gap-1 rounded-[6px] bg-canvas px-2 py-0.5 text-xs text-muted">
                            <Building2 size={11} aria-hidden="true" />
                            {lead.company}
                          </span>
                        )}
                        {lead.role && (
                          <span className="inline-flex items-center gap-1 rounded-[6px] bg-canvas px-2 py-0.5 text-xs text-muted">
                            <Briefcase size={11} aria-hidden="true" />
                            {lead.role}
                          </span>
                        )}
                      </div>

                      {/* Headline + tweet body */}
                      <h3 className="text-field leading-snug font-semibold text-ink text-pretty">{lead.headline}</h3>
                      {lead.text.trim() && lead.text.trim() !== lead.headline && (
                        <div className="flex flex-col gap-1">
                          <p className={cn("whitespace-pre-wrap break-words text-control leading-relaxed text-muted", !isExpanded && "line-clamp-3")}>
                            <LinkifiedText text={lead.text} />
                          </p>
                          {isLong && (
                            <button
                              type="button"
                              onClick={() => setExpandedLeads((prev) => ({ ...prev, [lead.bookmarkId]: !prev[lead.bookmarkId] }))}
                              className="self-start text-meta font-medium text-muted hover:text-ink"
                            >
                              {isExpanded ? "Show less" : "Show full post"}
                            </button>
                          )}
                        </div>
                      )}
                      {lead.links && lead.links.length > 0 && (
                        <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                          {lead.links.slice(0, 4).map((href) => {
                            const matched = lead.entries?.find((e) => e.url === href);
                            return (
                              <a
                                key={href}
                                href={href}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 rounded-[6px] border border-line-field bg-canvas px-2 py-0.5 text-xs font-medium text-primary-text hover:border-line-strong hover:underline"
                              >
                                {matched?.company ? `Apply · ${matched.company}` : shortHrefLabel(href)}
                                <ArrowUpRight size={11} aria-hidden="true" />
                              </a>
                            );
                          })}
                        </div>
                      )}
                    </div>

                    {/* Footer: Open on X + Bulk Drafts (when multi-email) + Send email button */}
                    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3">
                      <a
                        href={lead.url}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 text-xs font-medium text-muted hover:text-ink hover:underline underline-offset-2"
                      >
                        Open on X <ArrowUpRight size={12} />
                      </a>
                      <div className="flex flex-wrap items-center gap-2">
                        {lead.emails.length > 1 && (
                          <Button
                            variant="secondary"
                            size="sm"
                            disabled={busy}
                            onClick={() => createBulkDraftsForLead(lead)}
                          >
                            Draft all {lead.emails.length} companies
                          </Button>
                        )}
                        {isLeadSent ? (
                          <button
                            type="button"
                            onClick={() => openLeadComposer(lead)}
                            title="Email sent. Click to send a follow-up."
                            className="inline-flex items-center gap-1.5 rounded-control border border-emerald-500/40 bg-emerald-500/15 px-3 py-1.5 text-xs font-semibold text-emerald-700 transition-colors hover:bg-emerald-500/25 dark:text-emerald-300"
                          >
                            <CheckCircle2 size={13} aria-hidden="true" />
                            Email sent
                          </button>
                        ) : (
                          <Button variant="primary" size="sm" onClick={() => openLeadComposer(lead)}>
                            <Send size={13} className="mr-1.5" />
                            Send email
                          </Button>
                        )}
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>
        )}

        {/* ─── 3. Outreach tracker ─── */}
        {section === "tracker" && (
        <Card className="flex flex-col gap-3">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="text-field font-medium">Outreach tracker ({records.length})</h2>
            <Button variant="text" size="sm" onClick={openBlankComposer}>
              + Manual cold email
            </Button>
          </div>

          {records.length === 0 ? (
            <p className="py-4 text-sm text-muted">
              No cold emails sent yet. Click <strong>Send email</strong> on any hiring lead above or compose a manual email.
            </p>
          ) : (
            <ul className="flex flex-col divide-y divide-line">
              {records.map((item) => {
                const optimisticFollowUpAt = followedUpAtById[item.id] ?? null;
                const effectiveLastFollowUpAt = optimisticFollowUpAt ?? item.lastFollowUpAt ?? null;
                const effectiveFollowUpCount =
                  (item.followUpCount ?? 0) + (optimisticFollowUpAt && !item.lastFollowUpAt ? 1 : optimisticFollowUpAt ? 1 : 0);
                const followedUpRecently = Boolean(
                  optimisticFollowUpAt ||
                    (effectiveLastFollowUpAt && Date.now() - new Date(effectiveLastFollowUpAt).getTime() < 12 * 3_600_000),
                );
                const isSendingThisFollowUp = sendingFollowUpId === item.id;
                const followUpDue =
                  !followedUpRecently &&
                  item.status === ColdEmailStatus.SENT &&
                  item.followUpAt &&
                  new Date(item.followUpAt) <= new Date();
                return (
                  <li
                    key={item.id}
                    className={cn(
                      "flex flex-col gap-2 py-4 transition-colors",
                      followedUpRecently && "rounded-lg bg-emerald-500/[0.05] px-3 -mx-3",
                    )}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        {item.notes.startsWith("[BOUNCED]") ? (
                          <span className="rounded-full border border-red-500/35 bg-red-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-red-700 dark:text-red-300">
                            Bounced
                          </span>
                        ) : (
                          <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium ${STATUS_BADGE[item.status]}`}>{item.status}</span>
                        )}
                        <span className="text-control font-medium">
                          {item.toName ? `${item.toName} <${item.toEmail}>` : item.toEmail}
                        </span>
                        {item.company && <span className="text-meta text-muted">· {item.company}</span>}
                        {item.role && <span className="text-meta text-muted">· {item.role}</span>}
                        {followedUpRecently ? (
                          <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/35 bg-emerald-500/15 px-2 py-0.5 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
                            <CheckCircle2 size={11} aria-hidden="true" />
                            Follow-up sent{effectiveFollowUpCount > 1 ? ` (${effectiveFollowUpCount})` : ""}
                          </span>
                        ) : effectiveFollowUpCount > 0 ? (
                          <span className="rounded-full bg-canvas px-2 py-0.5 text-[11px] font-medium text-muted border border-line">
                            {effectiveFollowUpCount} follow-up{effectiveFollowUpCount === 1 ? "" : "s"} sent
                          </span>
                        ) : null}
                        {followUpDue && (
                          <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-[11px] font-medium text-amber-700 dark:text-amber-300">
                            Follow-up due
                          </span>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        {item.status === ColdEmailStatus.DRAFT && (
                          <Button variant="secondary" size="sm" onClick={() => openDraftComposer(item)} disabled={busy}>
                            Edit &amp; send
                          </Button>
                        )}
                        {item.status === ColdEmailStatus.DRAFT && accounts.length > 0 && item.subject.trim() && item.body.trim() && (
                          <Button variant="primary" size="sm" onClick={() => sendSavedDraft(item.id)} disabled={busy}>
                            Send via Gmail
                          </Button>
                        )}
                        {item.status === ColdEmailStatus.SENT && accounts.length > 0 && (
                          followedUpRecently ? (
                            <span
                              title="Follow-up already sent on this thread today"
                              className="inline-flex items-center gap-1.5 rounded-control border border-emerald-500/40 bg-emerald-500/15 px-3 py-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-300"
                            >
                              <CheckCircle2 size={13} aria-hidden="true" />
                              Follow-up sent
                            </span>
                          ) : (
                            <Button
                              variant="secondary"
                              size="sm"
                              onClick={() => sendFollowUp(item.id)}
                              disabled={busy || isSendingThisFollowUp}
                            >
                              {isSendingThisFollowUp ? "Sending follow-up…" : "Send follow-up in thread"}
                            </Button>
                          )
                        )}
                        {item.status !== ColdEmailStatus.ARCHIVED && (
                          <Button variant="secondary" size="sm" onClick={() => archive(item.id)} disabled={busy}>
                            Archive
                          </Button>
                        )}
                        <Button variant="danger-outline" size="sm" onClick={() => remove(item.id)} disabled={busy}>
                          Delete
                        </Button>
                      </div>
                    </div>

                    <div className="text-sm font-medium">{item.subject || "(No subject)"}</div>
                    <p className="line-clamp-3 whitespace-pre-wrap text-meta text-muted">{item.body}</p>
                    <div className="flex flex-wrap gap-3 text-meta text-muted">
                      {item.senderEmail && <span>From: {item.senderEmail}</span>}
                      {item.sentAt && <span>Sent: {new Date(item.sentAt).toLocaleDateString()}</span>}
                      {effectiveLastFollowUpAt && (
                        <span>Last follow-up: {new Date(effectiveLastFollowUpAt).toLocaleDateString()}</span>
                      )}
                      {item.followUpAt && item.status === ColdEmailStatus.SENT && (
                        <span>Next follow-up: {new Date(item.followUpAt).toLocaleDateString()}</span>
                      )}
                    </div>

                    {item.replies.length > 0 && (
                      <div className="mt-1 rounded-control border border-emerald-500/30 bg-emerald-500/5 px-3 py-2 text-meta">
                        <div className="font-medium text-emerald-700 dark:text-emerald-300">Reply received:</div>
                        {item.replies.map((r) => (
                          <div key={r.id} className="mt-0.5">
                            <strong>{r.from}</strong>: {r.summary}
                            {r.fromSpam && <span className="ml-2 rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px]">Rescued from Spam</span>}
                          </div>
                        ))}
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </Card>
        )}
      </PageContainer>

      {/* ─── In-App Direct Gmail Sender Modal ─── */}
      <Dialog.Root open={composerOpen} onOpenChange={setComposerOpen}>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-40 bg-black/45" />
          <Dialog.Content className="fixed top-1/2 left-1/2 z-50 flex max-h-[90vh] w-[min(660px,calc(100vw-32px))] -translate-x-1/2 -translate-y-1/2 flex-col gap-4 overflow-y-auto rounded-dialog border border-line-popover bg-card p-6 shadow-menu">
            <div className="flex items-start justify-between gap-3">
              <div>
                <Dialog.Title className="font-serif text-section leading-tight text-ink">
                  {composer.draftId ? "Edit & send cold email" : "Send cold email"}
                </Dialog.Title>
                <Dialog.Description className="mt-0.5 text-meta text-muted">
                  Sends directly from your connected Gmail account and watches for replies automatically.
                </Dialog.Description>
              </div>
              <Dialog.Close
                aria-label="Close"
                className="grid size-8 shrink-0 place-items-center rounded-control text-muted hover:bg-hover hover:text-ink"
              >
                <X size={16} />
              </Dialog.Close>
            </div>

            {accounts.length === 0 && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-control border border-warning/30 bg-warning-surface px-3.5 py-2.5 text-xs text-warning">
                <span>Connect a Gmail account with send permission to send directly from Almanac.</span>
                <Link href="/settings?section=google" className="font-semibold underline underline-offset-2">
                  Settings → Google
                </Link>
              </div>
            )}

            {/* Original X bookmark reference */}
            {composer.sourceLead && (
              <div className="rounded-control border border-line bg-canvas px-3.5 py-2.5 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-medium text-ink">
                    Source post · {composer.sourceLead.authorName || composer.sourceLead.authorHandle}
                  </span>
                  <div className="flex items-center gap-3">
                    <a
                      href={composer.sourceLead.url}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 text-muted hover:text-ink hover:underline"
                    >
                      Open on X <ArrowUpRight size={11} />
                    </a>
                    <button
                      type="button"
                      onClick={() => setShowSourcePost((v) => !v)}
                      className="font-medium text-muted hover:text-ink"
                    >
                      {showSourcePost ? "Hide" : "Show"}
                    </button>
                  </div>
                </div>
                {showSourcePost && (
                  <div className="mt-1.5 flex flex-col gap-2">
                    <p className="max-h-32 overflow-y-auto whitespace-pre-wrap text-muted leading-relaxed">
                      <LinkifiedText text={composer.sourceLead.text} />
                    </p>
                    {composer.sourceLead.links && composer.sourceLead.links.length > 0 && (
                      <div className="flex flex-col gap-1.5 border-t border-line/70 pt-2">
                        <span className="text-[11px] font-semibold tracking-wide text-muted uppercase">
                          Application links in this post
                        </span>
                        <div className="flex flex-wrap gap-1.5">
                          {composer.sourceLead.links.map((href) => {
                            const matched = composer.sourceLead?.entries?.find((e) => e.url === href);
                            const label = [matched?.company, matched?.role].filter(Boolean).join(" — ");
                            return (
                              <a
                                key={href}
                                href={href}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex max-w-full items-center gap-1 rounded-[6px] border border-line-field bg-card px-2.5 py-1 text-xs font-medium text-primary-text hover:border-line-strong hover:underline"
                              >
                                <span className="truncate">
                                  {label ? `${label} · Open application` : shortHrefLabel(href)}
                                </span>
                                <ArrowUpRight size={11} className="shrink-0" aria-hidden="true" />
                              </a>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* Quick email switcher + 1-click bulk drafts if tweet listed multiple contact addresses */}
            {composer.sourceLead && composer.sourceLead.emails.length > 1 && (
              <div className="flex flex-col gap-2 rounded-control border border-line bg-canvas/70 px-3 py-2.5 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-medium text-ink">
                    Multiple companies in post ({composer.sourceLead.emails.length})
                  </span>
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    disabled={busy}
                    onClick={() => createBulkDraftsForLead(composer.sourceLead!)}
                  >
                    Create {composer.sourceLead.emails.length} separate drafts
                  </Button>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  {composer.sourceLead.emails.map((email) => {
                    const entry = entryForEmail(composer.sourceLead!, email);
                    return (
                      <button
                        key={email}
                        type="button"
                        onClick={() => switchComposerEmail(composer.sourceLead!, email)}
                        className={cn(
                          "rounded-[6px] border px-2 py-0.5 font-mono transition-colors",
                          composer.toEmail.toLowerCase() === email
                            ? "border-ink bg-selected font-semibold text-ink"
                            : "border-line-field bg-card text-muted hover:text-ink",
                        )}
                      >
                        {entry?.company ? `${entry.company} · ${email}` : email}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="grid gap-3 sm:grid-cols-2">
              <Input
                label="Recipient email *"
                placeholder="founder@company.com"
                value={composer.toEmail}
                onChange={(e) => patchComposer({ toEmail: e.target.value })}
              />
              <Input
                label="Recipient name"
                placeholder="Alex"
                value={composer.toName}
                onChange={(e) => patchComposer({ toName: e.target.value })}
              />
              <Input
                label="Company"
                placeholder="Acme AI"
                value={composer.company}
                onChange={(e) => patchComposer({ company: e.target.value })}
              />
              <Input
                label="Role / Reason"
                placeholder="Founding Engineer"
                value={composer.role}
                onChange={(e) => patchComposer({ role: e.target.value })}
              />
              {accounts.length > 0 && (
                <Select
                  label="Send from Gmail"
                  value={composer.googleAccountId}
                  onChange={(e) => patchComposer({ googleAccountId: e.target.value })}
                >
                  {accounts.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.email} {a.isPrimary ? "(Primary)" : ""}
                    </option>
                  ))}
                </Select>
              )}
              <Select
                label="Follow-up reminder"
                value={composer.followUpDays}
                onChange={(e) => patchComposer({ followUpDays: Number(e.target.value) })}
              >
                <option value={2}>In 2 days</option>
                <option value={4}>In 4 days</option>
                <option value={7}>In 7 days</option>
                <option value={14}>In 14 days</option>
              </Select>
            </div>

            {/* Paste Job Description (JD) for AI keyword matching & layout tailoring */}
            <div className="flex flex-col gap-2 rounded-control border border-line bg-canvas/80 px-3.5 py-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => setShowJdBox((v) => !v)}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-ink hover:text-primary-text"
                >
                  <FileText size={13} className="text-primary-text" aria-hidden="true" />
                  <span>Job Description (optional — for AI keyword matching)</span>
                  {composer.jobDescription.trim() && (
                    <span className="rounded-full bg-selected px-2 py-0.5 text-[10px] font-medium text-primary-text">
                      {composer.jobDescription.trim().length.toLocaleString()} chars
                    </span>
                  )}
                </button>
                <div className="flex items-center gap-2">
                  {composer.jobDescription.trim() && (
                    <button
                      type="button"
                      onClick={() => patchComposer({ jobDescription: "", matchedKeywords: [] })}
                      className="text-xs text-muted hover:text-ink"
                    >
                      Clear
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setShowJdBox((v) => !v)}
                    className="text-xs font-medium text-muted hover:text-ink"
                  >
                    {showJdBox ? "Hide" : "Paste JD"}
                  </button>
                </div>
              </div>

              {showJdBox && (
                <div className="flex flex-col gap-2">
                  <Textarea
                    aria-label="Job Description"
                    rows={4}
                    placeholder="Paste the job description here — AI will pull matching keywords from your profile & projects and draft in your tldr; cold-email layout…"
                    value={composer.jobDescription}
                    onChange={(e) => patchComposer({ jobDescription: e.target.value })}
                  />
                  {composer.matchedKeywords.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-[11px] font-medium text-muted">Matched from JD:</span>
                      {composer.matchedKeywords.map((kw) => (
                        <span
                          key={kw}
                          className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[11px] font-medium text-emerald-700 dark:text-emerald-300"
                        >
                          {kw}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-label text-muted">Email copy</span>
              {aiReady && (
                <Button variant="secondary" size="sm" onClick={draftWithAi} disabled={drafting || busy}>
                  <Sparkles size={13} className="mr-1.5" />
                  {drafting
                    ? "Drafting…"
                    : composer.jobDescription.trim()
                      ? "Draft matched email from JD"
                      : "Draft with AI from profile"}
                </Button>
              )}
            </div>

            <Input
              label="Subject *"
              placeholder="Founding Engineer at Acme"
              value={composer.subject}
              onChange={(e) => patchComposer({ subject: e.target.value })}
            />
            <Textarea
              label="Message *"
              rows={6}
              placeholder="Write a crisp, direct note…"
              value={composer.body}
              onChange={(e) => patchComposer({ body: e.target.value })}
              textareaClassName={aiReady ? "ai-gemini-border ai-gemini-surface-input" : undefined}
            />

            <div className="flex flex-col gap-2 rounded-control border border-line bg-canvas px-3.5 py-2.5">
              <Checkbox
                checked={composer.attachBaseResume}
                onChange={(e) => patchComposer({ attachBaseResume: e.target.checked })}
                label={
                  <span className="inline-flex items-center gap-1.5">
                    <Paperclip size={13} className="text-muted" aria-hidden="true" />
                    Attach my Base Resume PDF
                  </span>
                }
              />
              {composer.sourceLead && (
                <Checkbox
                  checked={composer.markBookmarkDone}
                  onChange={(e) => patchComposer({ markBookmarkDone: e.target.checked })}
                  label="Mark this X bookmark as Done after sending"
                />
              )}
            </div>

            {composerError && (
              <p role="alert" className="rounded-control border border-danger/30 bg-danger/10 px-3 py-2 text-caption text-danger">
                {composerError}
              </p>
            )}

            <div className="flex flex-wrap items-center justify-end gap-2 border-t border-line pt-3">
              <Button variant="text" onClick={() => setComposerOpen(false)} disabled={busy}>
                Cancel
              </Button>
              <Button variant="secondary" onClick={saveDraft} disabled={busy || !composer.toEmail.trim()}>
                Save draft
              </Button>
              <Button variant="primary" onClick={sendDirect} disabled={busy || drafting || !canSendDirect}>
                <Send size={13} className="mr-1.5" />
                {busy ? "Sending…" : "Send via Gmail"}
              </Button>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </PageHeader>
  );
}
