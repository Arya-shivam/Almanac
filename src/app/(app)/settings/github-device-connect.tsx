"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import { Button, buttonClassName } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Select } from "@/components/ui/select";
import { WorkArea } from "@/generated/prisma/enums";

type Attempt = { id: string; code: string; intervalMs: number };
type PollAnswer =
  | { status: "waiting"; intervalMs: number }
  | { status: "connected"; username: string }
  | { status: "denied" | "expired" | "cancelled" };

async function githubAuth<T>(body: object, signal?: AbortSignal): Promise<T> {
  const result = await fetch("/api/desktop/github-auth", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
    signal,
  });
  if (!result.ok) throw new Error("Could not reach GitHub. Try connecting again.");
  return result.json() as Promise<T>;
}

export function GitHubDeviceConnect({ installUrl }: { installUrl?: string }) {
  const router = useRouter();
  const [attempt, setAttempt] = useState<Attempt | null>(null);
  const [area, setArea] = useState<WorkArea>(WorkArea.PERSONAL);
  const [starting, setStarting] = useState(false);
  const [copied, setCopied] = useState(false);
  const [connected, setConnected] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    if (!attempt) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    async function poll(current: Attempt) {
      try {
        const result = await githubAuth<PollAnswer>({ action: "poll", id: current.id }, controller.signal);
        if (controller.signal.aborted) return;
        if (result.status === "waiting") {
          timer = setTimeout(() => void poll(current), result.intervalMs);
          return;
        }
        setAttempt(null);
        if (result.status === "connected") {
          setConnected(result.username);
          router.refresh();
        } else {
          setError(result.status === "denied" ? "GitHub authorization was declined." : "The code expired. Connect again to get a new one.");
        }
      } catch {
        if (!controller.signal.aborted) {
          setAttempt(null);
          setError("Could not finish connecting GitHub. Try again.");
        }
      }
    }
    timer = setTimeout(() => void poll(attempt), attempt.intervalMs);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [attempt, router]);

  function openGitHubDevicePage() {
    window.open("https://github.com/login/device", "_blank");
  }

  async function start() {
    setError("");
    setConnected("");
    setCopied(false);
    setStarting(true);
    try {
      const next = await githubAuth<Attempt>({ action: "start", area });
      setAttempt(next);
      // Copy code automatically and open GitHub in the user's default signed-in browser.
      void navigator.clipboard.writeText(next.code).then(() => setCopied(true)).catch(() => setCopied(false));
      openGitHubDevicePage();
    } catch {
      setError("Could not start GitHub sign-in. Try again.");
    } finally {
      setStarting(false);
    }
  }

  function cancel(current: Attempt) {
    setAttempt(null);
    void githubAuth({ action: "cancel", id: current.id }).catch(() => {});
  }

  return (
    <Card className="flex flex-col gap-3">
      <h3 className="text-field font-medium">Connect GitHub</h3>
      {attempt ? (
        <>
          <p className="text-meta text-muted">Enter this code on GitHub and approve access. Almanac will pick up the connection automatically.</p>
          <div className="flex flex-wrap items-center gap-3">
            <code className="font-mono text-control">{attempt.code}</code>
            <Button variant="secondary" size="sm" onClick={() => {
              void navigator.clipboard.writeText(attempt.code).then(() => setCopied(true)).catch(() => setCopied(false));
            }}>{copied ? "Copied" : "Copy code"}</Button>
            <Button variant="primary" size="sm" onClick={openGitHubDevicePage}>
              Open GitHub
            </Button>
            <Button variant="secondary" size="sm" onClick={() => cancel(attempt)}>Cancel</Button>
          </div>
        </>
      ) : (
        <div className="flex flex-wrap items-end gap-3">
          <Select label="Account type" value={area} onChange={event => setArea(event.target.value as WorkArea)}>
            <option value={WorkArea.PERSONAL}>Personal</option>
            <option value={WorkArea.OFFICE}>Work</option>
          </Select>
          <Button variant="primary" size="sm" onClick={() => void start()} disabled={starting}>
            {starting ? "Starting…" : "Connect GitHub account"}
          </Button>
        </div>
      )}
      {connected && <p role="status" className="text-control">Connected as {connected}. Give Almanac access to the repositories you want to sync.</p>}
      {installUrl && (
        <a href={installUrl} target="_blank" rel="noopener noreferrer" className="self-start text-control underline underline-offset-4">
          Choose repositories on GitHub
        </a>
      )}
      {error && <p role="alert" className="text-meta text-error">{error}</p>}
    </Card>
  );
}
