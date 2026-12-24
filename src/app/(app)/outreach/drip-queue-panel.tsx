"use client";

import {
  CheckCircle2,
  Loader2,
  Pause,
  Play,
  Send,
  Settings2,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import { useEffect, useState, useTransition } from "react";

import { toastResult } from "@/components/toast";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/cn";
import type { DripConfig, DripDashboardState, DripQueuedDraft } from "@/lib/outreach/drip-engine";

import {
  clearDripQueueAction,
  generateDripBatchAction,
  loadDripStateAction,
  removeQueuedDraftAction,
  saveDripConfigAction,
  sendQueuedDraftNowAction,
  toggleDripEnabledAction,
  updateQueuedDraftAction,
} from "./drip-actions";

export function DripQueuePanel() {
  const [data, setData] = useState<DripDashboardState | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, startBusy] = useTransition();
  const [generating, startGenerating] = useTransition();
  const [settingsOpen, setSettingsOpen] = useState(false);

  const [batchCount, setBatchCount] = useState<15 | 30 | 50>(30);
  const [batchQuery, setBatchQuery] = useState("");
  const [includeXLeads, setIncludeXLeads] = useState(true);
  const [includeFounderRadar, setIncludeFounderRadar] = useState(true);
  const [includeWideJobs, setIncludeWideJobs] = useState(true);

  const [draftConfig, setDraftConfig] = useState<DripConfig | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editSubject, setEditSubject] = useState("");
  const [editBody, setEditBody] = useState("");

  const refresh = async () => {
    const res = await loadDripStateAction({});
    if (res.ok) {
      setData(res.data);
      setDraftConfig((prev) => prev ?? res.data.config);
    }
    setLoading(false);
  };

  useEffect(() => {
    void refresh();
  }, []);

  const handleGenerate = () =>
    startGenerating(async () => {
      const res = toastResult(
        await generateDripBatchAction({
          count: batchCount,
          query: batchQuery.trim() || undefined,
          includeXLeads,
          includeFounderRadar,
          includeWideJobs,
        }),
      );
      if (res.ok) await refresh();
    });

  const handleToggleDrip = () => {
    if (!data) return;
    startBusy(async () => {
      const res = toastResult(await toggleDripEnabledAction({ enabled: !data.config.enabled }));
      if (res.ok) await refresh();
    });
  };

  const handleSaveConfig = () => {
    if (!draftConfig) return;
    startBusy(async () => {
      const res = toastResult(
        await saveDripConfigAction({
          dailyCap: draftConfig.dailyCap,
          minGapMinutes: draftConfig.minGapMinutes,
          windowStartHour: draftConfig.windowStartHour,
          windowEndHour: draftConfig.windowEndHour,
          rotateAccounts: draftConfig.rotateAccounts,
          attachBaseResume: draftConfig.attachBaseResume,
          autoFollowUpDays: draftConfig.autoFollowUpDays,
          portfolioUrl: draftConfig.portfolioUrl,
          githubUrl: draftConfig.githubUrl,
        }),
      );
      if (res.ok) {
        setDraftConfig(res.data.config);
        await refresh();
        setSettingsOpen(false);
      }
    });
  };

  const handleSendNow = (id: string) =>
    startBusy(async () => {
      const res = toastResult(await sendQueuedDraftNowAction({ id }));
      if (res.ok) await refresh();
    });

  const handleRemove = (id: string) =>
    startBusy(async () => {
      const res = toastResult(await removeQueuedDraftAction({ id }));
      if (res.ok) await refresh();
    });

  const handleClearQueue = () =>
    startBusy(async () => {
      const res = toastResult(await clearDripQueueAction({}));
      if (res.ok) await refresh();
    });

  const startEditing = (draft: DripQueuedDraft) => {
    setEditingId(draft.id);
    setEditSubject(draft.subject);
    setEditBody(draft.body);
  };

  const saveEdit = (id: string) =>
    startBusy(async () => {
      const res = toastResult(
        await updateQueuedDraftAction({ id, subject: editSubject, body: editBody }),
      );
      if (res.ok) {
        setEditingId(null);
        await refresh();
      }
    });

  if (loading) {
    return (
      <Card className="flex items-center gap-2 py-8 text-sm text-muted">
        <Loader2 size={15} className="animate-spin" aria-hidden="true" />
        Loading Auto Drip Queue…
      </Card>
    );
  }

  const config = data?.config;
  const queued = data?.queuedDrafts ?? [];
  const activeAccounts = data?.sendableAccounts.length ?? 0;

  return (
    <section aria-label="Automated Outreach Drip Queue" className="flex flex-col gap-4">
      {/* Metrics & Controls Card */}
      <Card className="flex flex-col gap-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="font-serif text-section text-ink">Auto Drip Queue (30–50/day safe pacing)</h2>
            <p className="mt-0.5 text-meta text-muted">
              Generates tailored proof-of-work cold emails with your portfolio, GitHub &amp; LinkedIn, then sends steadily across connected Gmail accounts with jitter and bounce protection.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => setSettingsOpen((v) => !v)}
            >
              <Settings2 size={13} className="mr-1.5" aria-hidden="true" />
              Drip settings
            </Button>
            <Button
              type="button"
              variant={config?.enabled ? "secondary" : "primary"}
              size="sm"
              disabled={busy || activeAccounts === 0}
              onClick={handleToggleDrip}
            >
              {config?.enabled ? (
                <>
                  <Pause size={13} className="mr-1.5" aria-hidden="true" />
                  Pause Drip
                </>
              ) : (
                <>
                  <Play size={13} className="mr-1.5" aria-hidden="true" />
                  Start Drip
                </>
              )}
            </Button>
          </div>
        </div>

        {/* Live Telemetry Row */}
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-5">
          <div className="rounded-control border border-line bg-canvas px-3 py-2">
            <div className="text-[11px] font-medium text-muted">Status</div>
            <div className="mt-0.5 flex items-center gap-1.5 text-sm font-semibold text-ink">
              <span
                className={cn(
                  "size-2 rounded-full",
                  config?.enabled ? "bg-emerald-500 animate-pulse" : "bg-muted/50",
                )}
                aria-hidden="true"
              />
              {config?.enabled ? "Running" : "Paused"}
            </div>
          </div>
          <div className="rounded-control border border-line bg-canvas px-3 py-2">
            <div className="text-[11px] font-medium text-muted">Sent today</div>
            <div className="mt-0.5 text-sm font-semibold tabular-nums text-ink">
              {data?.sentToday ?? 0} / {config?.dailyCap ?? 30}
            </div>
          </div>
          <div className="rounded-control border border-line bg-canvas px-3 py-2">
            <div className="text-[11px] font-medium text-muted">Queued</div>
            <div className="mt-0.5 text-sm font-semibold tabular-nums text-ink">{queued.length}</div>
          </div>
          <div className="rounded-control border border-line bg-canvas px-3 py-2">
            <div className="text-[11px] font-medium text-muted">Gmail inboxes</div>
            <div className="mt-0.5 text-sm font-semibold tabular-nums text-ink">{activeAccounts}</div>
          </div>
          <div className="rounded-control border border-line bg-canvas px-3 py-2">
            <div className="text-[11px] font-medium text-muted">Bounced skipped</div>
            <div className="mt-0.5 text-sm font-semibold tabular-nums text-ink">{data?.bouncedCount ?? 0}</div>
          </div>
        </div>

        {data?.nextSendAtIso && (
          <p className="text-xs text-muted">
            Next scheduled send around{" "}
            <strong className="text-ink">
              {new Date(data.nextSendAtIso).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}
            </strong>{" "}
            (+ random human jitter).
          </p>
        )}
        {data?.state.lastError && (
          <p role="alert" className="rounded-control border border-danger/30 bg-danger/10 px-3 py-2 text-xs text-danger">
            Last drip error: {data.state.lastError}
          </p>
        )}

        {/* Collapsible Drip Settings */}
        {settingsOpen && draftConfig && (
          <div className="flex flex-col gap-3 rounded-control border border-line bg-canvas p-4">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <Input
                label="Daily cap (5–50)"
                type="number"
                min={5}
                max={50}
                value={draftConfig.dailyCap}
                onChange={(e) => setDraftConfig({ ...draftConfig, dailyCap: Number(e.target.value) })}
              />
              <Input
                label="Min gap (minutes)"
                type="number"
                min={3}
                max={30}
                value={draftConfig.minGapMinutes}
                onChange={(e) => setDraftConfig({ ...draftConfig, minGapMinutes: Number(e.target.value) })}
              />
              <Input
                label="Window start (hour)"
                type="number"
                min={0}
                max={23}
                value={draftConfig.windowStartHour}
                onChange={(e) => setDraftConfig({ ...draftConfig, windowStartHour: Number(e.target.value) })}
              />
              <Input
                label="Window end (hour)"
                type="number"
                min={1}
                max={24}
                value={draftConfig.windowEndHour}
                onChange={(e) => setDraftConfig({ ...draftConfig, windowEndHour: Number(e.target.value) })}
              />
              <Input
                label="Auto follow-up days (0 = off)"
                type="number"
                min={0}
                max={14}
                value={draftConfig.autoFollowUpDays}
                onChange={(e) => setDraftConfig({ ...draftConfig, autoFollowUpDays: Number(e.target.value) })}
              />
              <Input
                label="Portfolio URL override"
                placeholder="https://iamarya.online"
                value={draftConfig.portfolioUrl}
                onChange={(e) => setDraftConfig({ ...draftConfig, portfolioUrl: e.target.value })}
              />
              <Input
                label="GitHub URL override"
                placeholder="Auto-detected from connected GitHub"
                value={draftConfig.githubUrl}
                onChange={(e) => setDraftConfig({ ...draftConfig, githubUrl: e.target.value })}
                className="sm:col-span-2"
              />
            </div>
            <div className="flex flex-wrap items-center gap-5 pt-1">
              <Checkbox
                checked={draftConfig.rotateAccounts}
                onChange={(e) => setDraftConfig({ ...draftConfig, rotateAccounts: e.target.checked })}
                label="Rotate sends across all connected Gmail accounts"
              />
              <Checkbox
                checked={draftConfig.attachBaseResume}
                onChange={(e) => setDraftConfig({ ...draftConfig, attachBaseResume: e.target.checked })}
                label="Attach Base Resume PDF"
              />
            </div>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="text" size="sm" onClick={() => setSettingsOpen(false)}>
                Cancel
              </Button>
              <Button type="button" variant="primary" size="sm" disabled={busy} onClick={handleSaveConfig}>
                Save settings
              </Button>
            </div>
          </div>
        )}

        {/* Batch Generator Bar */}
        <div className="flex flex-col gap-3 border-t border-line pt-3.5">
          <div className="flex flex-wrap items-end gap-2.5">
            <div className="flex items-center gap-1">
              {([15, 30, 50] as const).map((n) => (
                <button
                  key={n}
                  type="button"
                  onClick={() => setBatchCount(n)}
                  className={cn(
                    "rounded-full border px-3 py-1 text-xs font-semibold transition-colors",
                    batchCount === n
                      ? "border-primary bg-primary text-on-primary"
                      : "border-line-field bg-card text-muted hover:border-line-strong hover:text-ink",
                  )}
                >
                  {n} emails
                </button>
              ))}
            </div>
            <div className="min-w-[200px] flex-1">
              <Input
                aria-label="Focus keywords for batch generation"
                placeholder="Optional focus (e.g. AI, Backend, FastAPI, India)"
                value={batchQuery}
                onChange={(e) => setBatchQuery(e.target.value)}
              />
            </div>
            <Button
              type="button"
              variant="primary"
              size="sm"
              disabled={generating}
              onClick={handleGenerate}
            >
              {generating ? (
                <>
                  <Loader2 size={13} className="mr-1.5 animate-spin" aria-hidden="true" />
                  Drafting batch…
                </>
              ) : (
                <>
                  <Sparkles size={13} className="mr-1.5" aria-hidden="true" />
                  Generate Batch
                </>
              )}
            </Button>
          </div>
          <div className="flex flex-wrap items-center gap-4 text-xs text-muted">
            <Checkbox
              checked={includeXLeads}
              onChange={(e) => setIncludeXLeads(e.target.checked)}
              label="X Hiring Leads"
            />
            <Checkbox
              checked={includeFounderRadar}
              onChange={(e) => setIncludeFounderRadar(e.target.checked)}
              label="Founder Radar"
            />
            <Checkbox
              checked={includeWideJobs}
              onChange={(e) => setIncludeWideJobs(e.target.checked)}
              label="Wide Jobs"
            />
          </div>
        </div>
      </Card>

      {/* Queue Review List */}
      <Card className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-field font-medium text-ink">Queued tailored drafts ({queued.length})</h3>
          {queued.length > 0 && (
            <Button type="button" variant="text" size="sm" disabled={busy} onClick={handleClearQueue}>
              <Trash2 size={13} className="mr-1" aria-hidden="true" />
              Clear queue
            </Button>
          )}
        </div>

        {queued.length === 0 ? (
          <p className="py-6 text-sm text-muted">
            No emails queued yet. Click <strong>Generate Batch</strong> above to draft 15–50 tailored emails with your profile, portfolio, GitHub, and best matching project.
          </p>
        ) : (
          <ul className="flex flex-col divide-y divide-line">
            {queued.map((draft) => {
              const isEditing = editingId === draft.id;
              return (
                <li key={draft.id} className="flex flex-col gap-2 py-4">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5 text-xs">
                      <span className="font-semibold text-ink text-sm">
                        {draft.company || "Startup"}
                      </span>
                      <span className="text-muted">· {draft.role}</span>
                      <span className="rounded-full border border-line bg-canvas px-2 py-0.5 text-[11px] font-medium text-muted">
                        {draft.source}
                      </span>
                      <span
                        className={cn(
                          "rounded-full px-2 py-0.5 text-[11px] font-semibold",
                          draft.confidence === "verified"
                            ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                            : "bg-blue-500/15 text-blue-600 dark:text-blue-300",
                        )}
                      >
                        {draft.confidence}
                      </span>
                      <span className="font-mono text-[11px] text-muted">
                        {draft.toName ? `${draft.toName} <${draft.toEmail}>` : draft.toEmail}
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        disabled={busy || activeAccounts === 0}
                        onClick={() => handleSendNow(draft.id)}
                      >
                        <Send size={12} className="mr-1" aria-hidden="true" />
                        Send now
                      </Button>
                      <Button
                        type="button"
                        variant="text"
                        size="sm"
                        disabled={busy}
                        onClick={() => (isEditing ? setEditingId(null) : startEditing(draft))}
                      >
                        {isEditing ? "Close" : "Edit"}
                      </Button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleRemove(draft.id)}
                        aria-label={`Remove queued email to ${draft.company}`}
                        title="Remove from queue"
                        className="grid size-7 place-items-center rounded-md text-muted hover:bg-hover hover:text-ink"
                      >
                        <X size={14} aria-hidden="true" />
                      </button>
                    </div>
                  </div>

                  {isEditing ? (
                    <div className="flex flex-col gap-2 pt-1">
                      <Input
                        label="Subject"
                        value={editSubject}
                        onChange={(e) => setEditSubject(e.target.value)}
                      />
                      <textarea
                        rows={7}
                        value={editBody}
                        onChange={(e) => setEditBody(e.target.value)}
                        className="w-full rounded-control border border-line-field bg-input px-3 py-2 text-xs leading-relaxed text-ink focus:border-primary focus:outline-none"
                      />
                      <div className="flex justify-end gap-2">
                        <Button type="button" variant="text" size="sm" onClick={() => setEditingId(null)}>
                          Cancel
                        </Button>
                        <Button
                          type="button"
                          variant="primary"
                          size="sm"
                          disabled={busy}
                          onClick={() => saveEdit(draft.id)}
                        >
                          <CheckCircle2 size={12} className="mr-1" aria-hidden="true" />
                          Save edits
                        </Button>
                      </div>
                    </div>
                  ) : (
                    <>
                      <div className="text-sm font-medium text-ink">{draft.subject}</div>
                      <p className="line-clamp-3 whitespace-pre-wrap text-meta text-muted">{draft.body}</p>
                    </>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </Card>
    </section>
  );
}
