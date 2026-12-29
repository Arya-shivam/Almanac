"use client";

import { Check, Copy, Eye, EyeOff, Puzzle, RefreshCw } from "lucide-react";
import { useState, useTransition } from "react";

import { toast, toastResult } from "@/components/toast";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";

import { regenerateExtensionTokenAction } from "./extension-actions";

export function ExtensionSection({
  apiUrl,
  initialToken,
  extensionPath,
}: {
  apiUrl: string;
  initialToken: string;
  extensionPath: string;
}) {
  const [token, setToken] = useState(initialToken);
  const [revealed, setRevealed] = useState(false);
  const [copiedKey, setCopiedKey] = useState<"url" | "token" | "path" | null>(null);
  const [busy, startBusy] = useTransition();

  const copy = async (value: string, key: "url" | "token" | "path", label: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      toast(`Copied ${label}.`);
      setTimeout(() => setCopiedKey((cur) => (cur === key ? null : cur)), 1800);
    } catch {
      toast(`Could not copy ${label}.`);
    }
  };

  const regenerate = () =>
    startBusy(async () => {
      const res = toastResult(await regenerateExtensionTokenAction({}));
      if (res.ok) {
        setToken(res.data.token);
        setRevealed(true);
      }
    });

  return (
    <Card className="flex flex-col gap-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex items-start gap-2.5">
          <Puzzle size={18} className="mt-0.5 shrink-0 text-ink" aria-hidden="true" />
          <div>
            <h2 className="text-field font-medium text-ink">Chrome Extension · ATS Autofill &amp; X Post Drafter</h2>
            <p className="mt-0.5 text-meta text-muted">
              Pair the Almanac Chrome extension for 1-click ATS autofill + AI answers on job boards, and user-initiated X post collection + reply drafting powered by your configured Almanac AI provider (Codex CLI, Ollama, or API key).
            </p>
          </div>
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <div className="flex flex-col gap-1.5 rounded-control border border-line bg-canvas p-3">
          <span className="text-xs font-medium text-muted">Almanac API URL</span>
          <div className="flex items-center justify-between gap-2">
            <code className="truncate text-xs text-ink">{apiUrl}</code>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => void copy(apiUrl, "url", "API URL")}
            >
              {copiedKey === "url" ? <Check size={12} className="mr-1" /> : <Copy size={12} className="mr-1" />}
              Copy
            </Button>
          </div>
        </div>

        <div className="flex flex-col gap-1.5 rounded-control border border-line bg-canvas p-3">
          <span className="text-xs font-medium text-muted">Pairing Token</span>
          <div className="flex items-center justify-between gap-2">
            <code className="truncate text-xs text-ink">
              {revealed ? token : `${token.slice(0, 8)}••••••••••••••••${token.slice(-6)}`}
            </code>
            <div className="flex shrink-0 items-center gap-1">
              <Button
                type="button"
                variant="text"
                size="sm"
                aria-label={revealed ? "Hide token" : "Reveal token"}
                onClick={() => setRevealed((v) => !v)}
              >
                {revealed ? <EyeOff size={13} /> : <Eye size={13} />}
              </Button>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => void copy(token, "token", "pairing token")}
              >
                {copiedKey === "token" ? <Check size={12} className="mr-1" /> : <Copy size={12} className="mr-1" />}
                Copy
              </Button>
            </div>
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-control border border-line bg-canvas p-3 text-xs text-muted">
        <div className="min-w-0 flex-1">
          <strong className="text-ink">Setup (30 sec):</strong> Open{" "}
          <code className="rounded bg-card px-1 py-0.5 text-ink">chrome://extensions</code> → enable{" "}
          <strong className="text-ink">Developer mode</strong> → click{" "}
          <strong className="text-ink">Load unpacked</strong> → select{" "}
          <code className="break-all text-ink">{extensionPath}</code>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={() => void copy(extensionPath, "path", "extension folder path")}
          >
            {copiedKey === "path" ? <Check size={12} className="mr-1" /> : <Copy size={12} className="mr-1" />}
            Copy path
          </Button>
          <Button
            type="button"
            variant="text"
            size="sm"
            disabled={busy}
            onClick={regenerate}
          >
            <RefreshCw size={12} className="mr-1" />
            Regenerate token
          </Button>
        </div>
      </div>
    </Card>
  );
}
