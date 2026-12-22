"use client";

import {
  ArrowUpRight,
  CheckCircle2,
  Copy,
  Globe,
  Loader2,
  Mail,
  MessageSquare,
  Radar,
  RefreshCw,
  Search,
  ShieldCheck,
  Sparkles,
  UserSearch,
  X,
} from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useState, useTransition } from "react";

import { toast, toastResult } from "@/components/toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/cn";
import { dismissCardAction } from "@/lib/dismiss-actions";
import type {
  DiscoveredContact,
  EmailConfidence,
  FounderRadarLead,
  FounderRadarSource,
} from "@/lib/outreach/founder-radar";
import type { MonidFounderProfile, MonidFounderQuote } from "@/lib/outreach/monid-enrichment";

import {
  draftLinkedInOutreachAction,
  enrichFounderFreeAction,
  enrichFounderMonidAction,
  logLinkedInOutreachAction,
  quoteMonidFounderAction,
  scanFounderRadarAction,
} from "./founder-actions";

const SOURCE_TABS: ReadonlyArray<{ id: FounderRadarSource | "all"; label: string }> = [
  { id: "all", label: "All signals" },
  { id: "yc", label: "YC Startups" },
  { id: "show_hn", label: "Show HN" },
  { id: "product_hunt", label: "Product Hunt" },
  { id: "funding", label: "Freshly Funded" },
  { id: "hn_hiring", label: "HN Hiring" },
];

const CONFIDENCE_META: Record<EmailConfidence, { label: string; className: string }> = {
  verified: {
    label: "Verified",
    className: "border-emerald-500/35 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
  },
  published: {
    label: "Published",
    className: "border-sky-500/35 bg-sky-500/10 text-sky-700 dark:text-sky-300",
  },
  pattern_mx: {
    label: "Pattern · MX OK",
    className: "border-amber-500/35 bg-amber-500/10 text-amber-700 dark:text-amber-300",
  },
  role_alias: {
    label: "Role alias",
    className: "border-line-field bg-canvas text-muted",
  },
};

export type FounderDraftSeed = {
  toEmail: string;
  toName: string;
  company: string;
  role: string;
  context: string;
  subject: string;
  body: string;
};

type EnrichmentState = {
  contacts: DiscoveredContact[];
  profiles: MonidFounderProfile[];
  founderName?: string;
  founderTitle?: string;
  notes: string[];
};

function buildBackdoorSeed(lead: FounderRadarLead, contact?: DiscoveredContact, founderOverride?: string): FounderDraftSeed {
  const toName = contact?.name || founderOverride || lead.founderName || "";
  const firstName = toName.trim().split(/\s+/)[0] || "";
  const greeting = firstName ? `Hi ${firstName},` : `Hi ${lead.company} team,`;
  const proofBullet = lead.proofOfWork
    ? `- ${lead.proofOfWork}`
    : "- Building production full-stack & AI systems that line up with what you're shipping.";
  const subject = lead.stage.startsWith("YC")
    ? `Application: Founding / Software Engineer (${lead.stage}) – ${lead.company}`
    : `Application: Founding / Software Engineer – ${lead.company}`;
  const stackLine =
    lead.matchedSkills.length > 0 ? `Stack overlap: ${lead.matchedSkills.join(", ")}.` : "";
  const body = [
    greeting,
    "",
    `TL;DR: Saw ${lead.hook.replace(/\.$/, "")}. I build production software and AI systems that line up closely with what ${lead.company} is working on.`,
    "",
    "What I'm building now",
    proofBullet,
    ...(stackLine ? ["", stackLine] : []),
    "",
    "Resume attached. Happy to jump on a quick call whenever convenient.",
  ].join("\n");

  const context = [
    `Trigger / Hook: ${lead.hook}`,
    lead.oneLiner ? `About ${lead.company}: ${lead.oneLiner}` : "",
    lead.matchedSkills.length > 0 ? `Matched stack: ${lead.matchedSkills.join(", ")}` : "",
    lead.proofOfWork ? `Best matching proof-of-work from profile: ${lead.proofOfWork}` : "",
    contact?.linkedinUrl ? `Founder LinkedIn: ${contact.linkedinUrl}` : "",
    lead.sourceUrl ? `Source: ${lead.sourceUrl}` : "",
  ]
    .filter(Boolean)
    .join("\n");

  return {
    toEmail: contact?.email ?? "",
    toName,
    company: lead.company,
    role: "Founding / Software Engineer",
    context,
    subject,
    body,
  };
}

export function FounderRadarPanel({
  monidConfigured,
  sentCompanies,
  sentEmails,
  onOpenComposer,
}: {
  monidConfigured: boolean;
  sentCompanies?: ReadonlySet<string>;
  sentEmails?: ReadonlySet<string>;
  onOpenComposer: (seed: FounderDraftSeed) => void;
}) {
  const [leads, setLeads] = useState<FounderRadarLead[]>([]);
  const [sourceCounts, setSourceCounts] = useState<Partial<Record<FounderRadarSource, number>>>({});
  const [activeSource, setActiveSource] = useState<FounderRadarSource | "all">("all");
  const [query, setQuery] = useState("");
  const [scannedAt, setScannedAt] = useState<string | null>(null);
  const [scanning, startScan] = useTransition();

  const [enriched, setEnriched] = useState<Record<string, EnrichmentState>>({});
  const [dismissedIds, setDismissedIds] = useState<Record<string, boolean>>({});
  const [busyLeadId, setBusyLeadId] = useState<string | null>(null);
  const [pendingQuote, setPendingQuote] = useState<{ leadId: string; quote: MonidFounderQuote } | null>(null);
  const [linkedInSentLeadIds, setLinkedInSentLeadIds] = useState<Record<string, boolean>>({});
  const [linkedInDrawer, setLinkedInDrawer] = useState<{
    leadId: string;
    profile: MonidFounderProfile;
    tab: "note" | "dm";
    connectionNote: string;
    dmMessage: string;
    loading: boolean;
    logging: boolean;
  } | null>(null);

  const openLinkedInDrawer = async (lead: FounderRadarLead, profile: MonidFounderProfile) => {
    setLinkedInDrawer({
      leadId: lead.id,
      profile,
      tab: "note",
      connectionNote: "",
      dmMessage: "",
      loading: true,
      logging: false,
    });
    const res = toastResult(
      await draftLinkedInOutreachAction({
        founderName: profile.name,
        founderTitle: profile.title,
        company: lead.company,
        hook: lead.hook,
        proofOfWork: lead.proofOfWork,
        matchedSkills: lead.matchedSkills,
      }),
    );
    if (res.ok) {
      setLinkedInDrawer((cur) =>
        cur && cur.leadId === lead.id && cur.profile.linkedinUrl === profile.linkedinUrl
          ? { ...cur, connectionNote: res.data.connectionNote, dmMessage: res.data.dmMessage, loading: false }
          : cur,
      );
    } else {
      setLinkedInDrawer(null);
    }
  };

  const copyLinkedInDraft = async () => {
    if (!linkedInDrawer) return;
    const text = linkedInDrawer.tab === "note" ? linkedInDrawer.connectionNote : linkedInDrawer.dmMessage;
    try {
      await navigator.clipboard.writeText(text);
      toast(
        linkedInDrawer.tab === "note"
          ? "Copied Connection Note (<300 chars) & opened in your browser."
          : "Copied LinkedIn DM & opened in your browser.",
      );
    } catch {
      toast("Opened LinkedIn in your browser (copy the text manually if clipboard was blocked).");
    }
  };

  const markLinkedInSent = async (lead: FounderRadarLead) => {
    if (!linkedInDrawer || linkedInDrawer.logging) return;
    setLinkedInDrawer((cur) => (cur ? { ...cur, logging: true } : cur));
    const text = linkedInDrawer.tab === "note" ? linkedInDrawer.connectionNote : linkedInDrawer.dmMessage;
    const res = toastResult(
      await logLinkedInOutreachAction({
        founderName: linkedInDrawer.profile.name,
        company: lead.company,
        role: "Founding / Software Engineer",
        linkedinUrl: linkedInDrawer.profile.linkedinUrl,
        message: text,
      }),
    );
    if (res.ok) {
      setLinkedInSentLeadIds((prev) => ({ ...prev, [lead.id]: true }));
      setLinkedInDrawer(null);
    } else {
      setLinkedInDrawer((cur) => (cur ? { ...cur, logging: false } : cur));
    }
  };

  const runScan = (nextQuery = query) => {
    startScan(async () => {
      const res = toastResult(await scanFounderRadarAction({ query: nextQuery.trim() || undefined, limit: 45 }));
      if (res.ok) {
        setLeads(res.data.leads);
        setSourceCounts(res.data.sourceCounts);
        setScannedAt(res.data.scannedAt);
      }
    });
  };

  useEffect(() => {
    runScan("");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const dismissLead = async (lead: FounderRadarLead) => {
    setDismissedIds((prev) => ({ ...prev, [lead.id]: true }));
    const key = lead.domain || lead.company.toLowerCase().replace(/[^a-z0-9]/g, "");
    toastResult(await dismissCardAction({ scope: "founder_radar", key }));
  };

  const visibleLeads = useMemo(() => {
    const active = leads.filter((l) => !dismissedIds[l.id]);
    if (activeSource === "all") return active;
    return active.filter((l) => l.source === activeSource);
  }, [leads, activeSource, dismissedIds]);

  const mergeEnrichment = (leadId: string, patch: Partial<EnrichmentState>) => {
    setEnriched((prev) => {
      const cur = prev[leadId] ?? { contacts: [], profiles: [], notes: [] };
      const existingEmails = new Set(cur.contacts.map((c) => c.email.toLowerCase()));
      const mergedContacts = [
        ...cur.contacts,
        ...(patch.contacts ?? []).filter((c) => !existingEmails.has(c.email.toLowerCase())),
      ];
      const existingUrls = new Set(cur.profiles.map((p) => p.linkedinUrl));
      const mergedProfiles = [
        ...cur.profiles,
        ...(patch.profiles ?? []).filter((p) => !existingUrls.has(p.linkedinUrl)),
      ];
      return {
        ...prev,
        [leadId]: {
          contacts: mergedContacts,
          profiles: mergedProfiles,
          founderName: patch.founderName || cur.founderName,
          founderTitle: patch.founderTitle || cur.founderTitle,
          notes: [...new Set([...cur.notes, ...(patch.notes ?? [])])],
        },
      };
    });
  };

  const handleFreeEnrich = async (lead: FounderRadarLead) => {
    setBusyLeadId(lead.id);
    try {
      const res = toastResult(
        await enrichFounderFreeAction({
          company: lead.company,
          website: lead.website,
          founderName: enriched[lead.id]?.founderName || lead.founderName || undefined,
          sourceText: `${lead.hook}\n${lead.oneLiner}`,
        }),
      );
      if (res.ok) {
        mergeEnrichment(lead.id, {
          contacts: res.data.contacts,
          founderName: res.data.founderName || undefined,
          founderTitle: res.data.founderTitle || undefined,
          notes: res.data.notes,
        });
      }
    } finally {
      setBusyLeadId(null);
    }
  };

  const handleQuoteMonid = async (lead: FounderRadarLead) => {
    setBusyLeadId(lead.id);
    try {
      const res = toastResult(
        await quoteMonidFounderAction({
          company: lead.company,
          website: lead.website || undefined,
        }),
      );
      if (res.ok && res.data.ready) {
        setPendingQuote({ leadId: lead.id, quote: res.data });
      }
    } finally {
      setBusyLeadId(null);
    }
  };

  const handleRunMonid = async (lead: FounderRadarLead, quote: MonidFounderQuote) => {
    setBusyLeadId(lead.id);
    setPendingQuote(null);
    try {
      const res = toastResult(
        await enrichFounderMonidAction({
          company: lead.company,
          website: lead.website || undefined,
          approvedQuoteUsd: quote.quotedCostUsd,
        }),
      );
      if (res.ok) {
        mergeEnrichment(lead.id, {
          contacts: res.data.contacts,
          profiles: res.data.profiles,
          founderName: res.data.profiles[0]?.name,
          founderTitle: res.data.profiles[0]?.title,
          notes: res.data.mxProvider
            ? [`Monid LinkedIn lookup ($${(res.data.costUsd ?? quote.quotedCostUsd).toFixed(4)}) + ${res.data.mxProvider} MX`]
            : [`Monid LinkedIn lookup ($${(res.data.costUsd ?? quote.quotedCostUsd).toFixed(4)})`],
        });
      }
    } finally {
      setBusyLeadId(null);
    }
  };

  return (
    <section aria-label="Founder Radar" className="flex flex-col gap-4">
      {/* Header & Filter Bar */}
      <div className="flex flex-col gap-3 rounded-card border border-line-card bg-card p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex flex-col gap-1">
            <div className="flex items-center gap-2">
              <Radar size={16} className="text-primary" aria-hidden="true" />
              <h2 className="text-card font-semibold text-ink">Founder Radar · Backdoor Outreach</h2>
              <span className="rounded-full border border-line-field bg-canvas px-2 py-0.5 text-[11px] font-medium text-muted">
                YC · Show HN · Product Hunt · Seed/Series A
              </span>
            </div>
            <p className="text-meta text-muted">
              Skip crowded ATS portals. Reach early-stage founders directly using free site/GitHub/MX discovery or 1-click Monid LinkedIn profile lookup (~$0.002).
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {!monidConfigured && (
              <Link
                href="/jobs?mode=monid"
                className="inline-flex items-center gap-1 rounded-control border border-line-field bg-canvas px-2.5 py-1.5 text-xs font-medium text-muted hover:border-line-strong hover:text-ink"
              >
                Connect Monid for LinkedIn lookup
                <ArrowUpRight size={12} aria-hidden="true" />
              </Link>
            )}
            <Button variant="secondary" size="sm" onClick={() => runScan(query)} disabled={scanning}>
              <RefreshCw size={13} className={cn("mr-1.5", scanning && "animate-spin")} aria-hidden="true" />
              {scanning ? "Scanning…" : "Refresh radar"}
            </Button>
          </div>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            runScan(query);
          }}
          className="flex flex-wrap items-center gap-2"
        >
          <div className="min-w-[220px] flex-1">
            <Input
              aria-label="Filter startups by domain, stack, or location"
              placeholder="Filter startups (e.g. AI, DevTools, Fintech, India, Remote…)"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>
          <Button type="submit" variant="primary" size="sm" disabled={scanning}>
            <Search size={13} className="mr-1.5" aria-hidden="true" />
            Filter
          </Button>
        </form>

        <div className="flex flex-wrap items-center gap-1.5">
          {SOURCE_TABS.map((tab) => {
            const count = tab.id === "all" ? leads.length : sourceCounts[tab.id] ?? 0;
            const active = activeSource === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveSource(tab.id)}
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition-colors",
                  active
                    ? "border-ink bg-selected text-ink"
                    : "border-line-field bg-canvas text-muted hover:border-line-strong hover:text-ink",
                )}
              >
                <span>{tab.label}</span>
                <span className="tabular-nums opacity-75">{count}</span>
              </button>
            );
          })}
          {scannedAt && (
            <span className="ml-auto text-[11px] text-muted">
              Updated {new Date(scannedAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
            </span>
          )}
        </div>
      </div>

      {/* Results Grid */}
      {scanning && leads.length === 0 ? (
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
          {Array.from({ length: 4 }, (_, i) => (
            <div key={i} className="almanac-shimmer h-[210px] rounded-card border border-line-card bg-card" />
          ))}
        </div>
      ) : visibleLeads.length === 0 ? (
        <div className="rounded-card border border-line-card bg-card px-5 py-8 text-center text-sm text-muted">
          No startups matched that filter. Try clearing the search box or clicking <strong>Refresh radar</strong>.
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
          {visibleLeads.map((lead) => {
            const extra = enriched[lead.id];
            const allContacts = [
              ...lead.contacts,
              ...(extra?.contacts ?? []).filter(
                (c) => !lead.contacts.some((orig) => orig.email.toLowerCase() === c.email.toLowerCase()),
              ),
            ];
            const founderName = extra?.founderName || lead.founderName;
            const founderTitle = extra?.founderTitle || lead.founderTitle;
            const isBusy = busyLeadId === lead.id;
            const quoteForThis = pendingQuote?.leadId === lead.id ? pendingQuote.quote : null;
            const isSentDone =
              lead.alreadyContacted ||
              Boolean(linkedInSentLeadIds[lead.id]) ||
              Boolean(sentCompanies?.has(lead.company.trim().toLowerCase())) ||
              allContacts.some((c) => Boolean(sentEmails?.has(c.email.trim().toLowerCase())));
            const drawerForThis = linkedInDrawer?.leadId === lead.id ? linkedInDrawer : null;

            return (
              <article
                key={lead.id}
                className={cn(
                  "flex flex-col justify-between gap-3 rounded-card border p-4 transition-colors",
                  isSentDone
                    ? "border-emerald-500/40 bg-emerald-500/[0.06] hover:border-emerald-500/55 dark:bg-emerald-500/[0.08]"
                    : "border-line-card bg-card hover:border-line-strong",
                )}
              >
                <div className="flex flex-col gap-2.5">
                  {/* Top metadata */}
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                      <h3 className="truncate text-[15px] font-semibold text-ink">{lead.company}</h3>
                      <span className="rounded-full border border-line-field bg-canvas px-2 py-0.5 text-[11px] font-medium text-muted">
                        {lead.stage}
                      </span>
                      <span
                        className={cn(
                          "rounded-full px-2 py-0.5 text-[11px] font-semibold tabular-nums",
                          lead.matchScore >= 75
                            ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                            : "bg-blue-500/15 text-blue-600 dark:text-blue-300",
                        )}
                      >
                        {lead.matchScore}% fit
                      </span>
                      {isSentDone && (
                        <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/35 bg-emerald-500/15 px-2 py-0.5 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
                          <CheckCircle2 size={11} aria-hidden="true" />
                          Sent · Done
                        </span>
                      )}
                    </div>
                    <div className="flex shrink-0 items-center gap-2 text-xs text-muted">
                      {lead.website && (
                        <a
                          href={lead.website}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-0.5 hover:text-ink hover:underline"
                          title={lead.domain || lead.website}
                        >
                          <Globe size={12} aria-hidden="true" />
                          {lead.domain || "Site"}
                        </a>
                      )}
                      <a
                        href={lead.sourceUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-0.5 hover:text-ink hover:underline"
                      >
                        Source <ArrowUpRight size={11} aria-hidden="true" />
                      </a>
                      <button
                        type="button"
                        onClick={() => void dismissLead(lead)}
                        aria-label={`Dismiss ${lead.company}`}
                        title="Dismiss startup"
                        className="grid size-6 place-items-center rounded-md text-muted transition-colors hover:bg-hover hover:text-ink"
                      >
                        <X size={13} aria-hidden="true" />
                      </button>
                    </div>
                  </div>

                  {/* Trigger Hook */}
                  <p className="line-clamp-2 text-sm leading-snug text-ink">{lead.hook}</p>

                  {/* Matched skills + proof-of-work */}
                  {(lead.matchedSkills.length > 0 || lead.proofOfWork) && (
                    <div className="flex flex-col gap-1.5 rounded-control border border-line bg-canvas/70 px-3 py-2 text-xs">
                      {lead.matchedSkills.length > 0 && (
                        <div className="flex flex-wrap items-center gap-1">
                          <span className="font-medium text-muted">Matches:</span>
                          {lead.matchedSkills.map((skill) => (
                            <span
                              key={skill}
                              className="rounded bg-selected px-1.5 py-0.5 text-[11px] font-medium text-ink"
                            >
                              {skill}
                            </span>
                          ))}
                        </div>
                      )}
                      {lead.proofOfWork && (
                        <p className="line-clamp-1 text-muted">
                          <strong className="font-medium text-ink">Proof hook:</strong> {lead.proofOfWork}
                        </p>
                      )}
                    </div>
                  )}

                  {/* Founder & Discovered Contacts */}
                  {(founderName || allContacts.length > 0 || (extra?.profiles.length ?? 0) > 0) && (
                    <div className="flex flex-col gap-1.5">
                      {founderName && (
                        <div className="flex flex-wrap items-center gap-1.5 text-xs text-ink">
                          <span className="font-medium">{founderName}</span>
                          {founderTitle && <span className="text-muted">· {founderTitle}</span>}
                        </div>
                      )}
                      {extra && extra.profiles.length > 0 && (
                        <div className="flex flex-wrap gap-1.5">
                          {extra.profiles.map((prof) => {
                            const isActive = drawerForThis?.profile.linkedinUrl === prof.linkedinUrl;
                            return (
                              <button
                                key={prof.linkedinUrl}
                                type="button"
                                onClick={() => void openLinkedInDrawer(lead, prof)}
                                title={`Draft LinkedIn Connection Note or DM for ${prof.name}`}
                                className={cn(
                                  "inline-flex items-center gap-1 rounded-[6px] border px-2 py-0.5 text-[11px] font-medium transition-colors",
                                  isActive
                                    ? "border-primary bg-primary text-on-primary"
                                    : "border-blue-500/30 bg-blue-500/10 text-blue-700 hover:bg-blue-500/20 dark:text-blue-300",
                                )}
                              >
                                <MessageSquare size={10} aria-hidden="true" />
                                in · {prof.name}
                              </button>
                            );
                          })}
                        </div>
                      )}
                      {drawerForThis && (
                        <div className="ai-gemini-border ai-gemini-surface-canvas mt-1 flex flex-col gap-2 rounded-control p-3 text-xs">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => setLinkedInDrawer((c) => (c ? { ...c, tab: "note" } : c))}
                                className={cn(
                                  "rounded px-2 py-0.5 text-[11px] font-medium transition-colors",
                                  drawerForThis.tab === "note"
                                    ? "bg-primary text-on-primary"
                                    : "border border-line bg-card text-muted hover:text-ink",
                                )}
                              >
                                Connection Note ({drawerForThis.connectionNote.length}/300)
                              </button>
                              <button
                                type="button"
                                onClick={() => setLinkedInDrawer((c) => (c ? { ...c, tab: "dm" } : c))}
                                className={cn(
                                  "rounded px-2 py-0.5 text-[11px] font-medium transition-colors",
                                  drawerForThis.tab === "dm"
                                    ? "bg-primary text-on-primary"
                                    : "border border-line bg-card text-muted hover:text-ink",
                                )}
                              >
                                Direct Message
                              </button>
                            </div>
                            <button
                              type="button"
                              onClick={() => setLinkedInDrawer(null)}
                              aria-label="Close LinkedIn draft"
                              className="grid size-6 place-items-center rounded text-muted hover:bg-hover hover:text-ink"
                            >
                              <X size={13} aria-hidden="true" />
                            </button>
                          </div>

                          {drawerForThis.loading ? (
                            <div className="flex items-center gap-2 py-3 text-muted">
                              <Loader2 size={13} className="animate-spin" aria-hidden="true" />
                              Drafting personalized LinkedIn outreach for {drawerForThis.profile.name}…
                            </div>
                          ) : (
                            <>
                              <textarea
                                rows={drawerForThis.tab === "note" ? 3 : 6}
                                value={drawerForThis.tab === "note" ? drawerForThis.connectionNote : drawerForThis.dmMessage}
                                onChange={(e) =>
                                  setLinkedInDrawer((c) =>
                                    c
                                      ? c.tab === "note"
                                        ? { ...c, connectionNote: e.target.value }
                                        : { ...c, dmMessage: e.target.value }
                                      : c,
                                  )
                                }
                                className="w-full rounded-control border border-line-field bg-input px-2.5 py-2 text-xs leading-relaxed text-ink focus:border-primary focus:outline-none"
                              />
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <a
                                  href={drawerForThis.profile.linkedinUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1 text-[11px] text-muted hover:text-ink hover:underline"
                                >
                                  Open profile <ArrowUpRight size={10} aria-hidden="true" />
                                </a>
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <a
                                    href={drawerForThis.profile.linkedinUrl}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    onClick={() => void copyLinkedInDraft()}
                                    className="inline-flex items-center gap-1.5 rounded-control bg-primary px-3 py-1.5 text-xs font-medium text-on-primary transition-colors hover:brightness-105"
                                  >
                                    <Copy size={11} aria-hidden="true" />
                                    Copy &amp; Open LinkedIn
                                    <ArrowUpRight size={11} aria-hidden="true" />
                                  </a>
                                  <Button
                                    type="button"
                                    size="sm"
                                    variant="secondary"
                                    disabled={drawerForThis.logging}
                                    onClick={() => void markLinkedInSent(lead)}
                                  >
                                    <CheckCircle2 size={11} className="mr-1.5" aria-hidden="true" />
                                    {drawerForThis.logging ? "Logging…" : "Mark sent"}
                                  </Button>
                                </div>
                              </div>
                            </>
                          )}
                        </div>
                      )}
                      {allContacts.length > 0 && (
                        <div className="flex flex-wrap gap-1.5">
                          {allContacts.slice(0, 4).map((contact) => {
                            const badge = CONFIDENCE_META[contact.confidence];
                            return (
                              <button
                                key={contact.email}
                                type="button"
                                onClick={() => onOpenComposer(buildBackdoorSeed(lead, contact, founderName))}
                                title={`Draft Backdoor email to ${contact.email} (${contact.source})`}
                                className={cn(
                                  "inline-flex items-center gap-1.5 rounded-[6px] border px-2 py-0.5 text-[11px] font-medium transition-colors hover:brightness-95",
                                  badge.className,
                                )}
                              >
                                <Mail size={10} aria-hidden="true" />
                                <span className="font-mono">{contact.email}</span>
                                <span className="opacity-80">· {badge.label}</span>
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  )}

                  {extra && extra.notes.length > 0 && (
                    <p className="text-[11px] text-muted">{extra.notes[extra.notes.length - 1]}</p>
                  )}

                  {/* Inline Monid Quote Confirmation */}
                  {quoteForThis && (
                    <div className="ai-gemini-border ai-gemini-surface-canvas flex flex-wrap items-center justify-between gap-2 rounded-control px-3 py-2 text-xs">
                      <span className="text-ink">
                        Monid LinkedIn founder lookup: <strong>${quoteForThis.quotedCostUsd.toFixed(4)}</strong>
                      </span>
                      <div className="flex items-center gap-1.5">
                        <Button
                          type="button"
                          size="sm"
                          variant="primary"
                          disabled={isBusy}
                          onClick={() => void handleRunMonid(lead, quoteForThis)}
                        >
                          Confirm &amp; find
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="text"
                          onClick={() => setPendingQuote(null)}
                        >
                          Cancel
                        </Button>
                      </div>
                    </div>
                  )}
                </div>

                {/* Action Bar */}
                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      disabled={isBusy}
                      onClick={() => void handleFreeEnrich(lead)}
                    >
                      {isBusy ? (
                        <Loader2 size={12} className="mr-1.5 animate-spin" aria-hidden="true" />
                      ) : (
                        <ShieldCheck size={12} className="mr-1.5" aria-hidden="true" />
                      )}
                      Find email (Free)
                    </Button>
                    {monidConfigured && (
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        disabled={isBusy}
                        onClick={() => void handleQuoteMonid(lead)}
                      >
                        <UserSearch size={12} className="mr-1.5" aria-hidden="true" />
                        LinkedIn (Monid)
                      </Button>
                    )}
                  </div>
                  {isSentDone ? (
                    <button
                      type="button"
                      onClick={() => onOpenComposer(buildBackdoorSeed(lead, allContacts[0], founderName))}
                      title="Email sent. Click to send a follow-up."
                      className="inline-flex items-center gap-1.5 rounded-control border border-emerald-500/40 bg-emerald-500/15 px-3 py-1.5 text-xs font-semibold text-emerald-700 transition-colors hover:bg-emerald-500/25 dark:text-emerald-300"
                    >
                      <CheckCircle2 size={13} aria-hidden="true" />
                      Email sent
                    </button>
                  ) : (
                    <Button
                      type="button"
                      variant="primary"
                      size="sm"
                      onClick={() => onOpenComposer(buildBackdoorSeed(lead, allContacts[0], founderName))}
                    >
                      <Sparkles size={12} className="mr-1.5" aria-hidden="true" />
                      Draft email
                    </Button>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
