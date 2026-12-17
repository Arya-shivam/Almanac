"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { toast, toastResult } from "@/components/toast";
import { Button } from "@/components/ui/button";
import { syncBookmarksAction } from "@/lib/daily-briefing/actions";

type XAuthPollResponse = {
  status: "idle" | "waiting" | "connected" | "cancelled" | "disconnected" | "error";
  error?: string | null;
};

const POLL_MS = 1_000;
const CONNECT_TIMEOUT_MS = 10 * 60_000;

export function ConnectXButton({
  connected,
  autoSyncOnConnect = true,
  size = "md",
  variant,
  showDisconnect = false,
  className,
}: {
  connected: boolean;
  autoSyncOnConnect?: boolean;
  size?: "sm" | "md";
  variant?: "primary" | "secondary";
  showDisconnect?: boolean;
  className?: string;
}) {
  const router = useRouter();
  const [phase, setPhase] = useState<"idle" | "waiting" | "syncing" | "disconnecting">("idle");
  const pollTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const mountedRef = useRef(true);

  const stopPolling = () => {
    if (pollTimerRef.current) {
      clearInterval(pollTimerRef.current);
      pollTimerRef.current = null;
    }
  };

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      stopPolling();
    };
  }, []);

  const startConnect = async () => {
    stopPolling();
    setPhase("waiting");
    try {
      const res = await fetch("/api/desktop/x-auth", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "connect" }),
        cache: "no-store",
      });
      const data = (await res.json()) as XAuthPollResponse;
      if (!res.ok || data.status === "error") {
        setPhase("idle");
        toast(data.error ?? "Could not open X sign-in window.");
        return;
      }
      if (!mountedRef.current) return;
      toast("Sign into X in the Almanac window. Bookmark sync starts after sign-in.");

      const deadline = Date.now() + CONNECT_TIMEOUT_MS;
      let polling = false;
      pollTimerRef.current = setInterval(() => {
        if (polling || !mountedRef.current) return;
        if (Date.now() >= deadline) {
          stopPolling();
          setPhase("idle");
          toast("X sign-in timed out. Try connecting again.");
          return;
        }
        polling = true;
        void (async () => {
          try {
            const pollRes = await fetch("/api/desktop/x-auth", { cache: "no-store", signal: AbortSignal.timeout(8_000) });
            if (!pollRes.ok) return;
            const pollData = (await pollRes.json()) as XAuthPollResponse;
            if (!mountedRef.current) return;

            if (pollData.status === "connected") {
              stopPolling();
              if (autoSyncOnConnect) {
                setPhase("syncing");
                toast("X connected! Syncing your bookmarks now…");
                try {
                  const syncRes = await syncBookmarksAction({ runCli: true });
                  if (mountedRef.current) toastResult(syncRes);
                } catch {
                  if (mountedRef.current) toast("X is connected. Open Bookmarks to retry the first sync.");
                } finally {
                  if (mountedRef.current) {
                    setPhase("idle");
                    router.refresh();
                  }
                }
              } else {
                setPhase("idle");
                toast("Connected X session for automatic bookmark sync.");
                router.refresh();
              }
            } else if (pollData.status === "cancelled") {
              stopPolling();
              setPhase("idle");
              toast("X sign-in was cancelled.");
            } else if (pollData.status === "error") {
              stopPolling();
              setPhase("idle");
              toast(pollData.error ?? "X sign-in failed.");
            }
          } catch {
            // Retry transient local connection errors until the deadline.
          } finally {
            polling = false;
          }
        })();
      }, POLL_MS);
    } catch {
      setPhase("idle");
      toast("Could not start X sign-in.");
    }
  };

  const disconnect = async () => {
    stopPolling();
    setPhase("disconnecting");
    try {
      const res = await fetch("/api/desktop/x-auth", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "disconnect" }),
        cache: "no-store",
      });
      if (res.ok) {
        toast("Disconnected X session.");
        router.refresh();
      } else {
        toast("Could not disconnect X session.");
      }
    } catch {
      toast("Could not disconnect X session.");
    } finally {
      if (mountedRef.current) setPhase("idle");
    }
  };

  const busy = phase !== "idle";
  const label =
    phase === "waiting"
      ? "Waiting for X sign-in…"
      : phase === "syncing"
        ? "Syncing bookmarks…"
        : connected
          ? "Reconnect X"
          : "Connect X";

  return (
    <div className={className ? `inline-flex flex-wrap items-center gap-2 ${className}` : "inline-flex flex-wrap items-center gap-2"}>
      <Button
        variant={variant ?? (connected ? "secondary" : "primary")}
        size={size}
        onClick={() => void startConnect()}
        disabled={busy}
      >
        {label}
      </Button>
      {showDisconnect && connected && (
        <Button
          variant="danger-outline"
          size={size}
          onClick={() => void disconnect()}
          disabled={busy}
        >
          {phase === "disconnecting" ? "Disconnecting…" : "Disconnect X"}
        </Button>
      )}
    </div>
  );
}
