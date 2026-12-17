import "server-only";

import { randomBytes } from "node:crypto";
import { z } from "zod";

import type { WorkArea } from "@/generated/prisma/enums";
import { env } from "@/lib/env";
import { saveGitHubAccount } from "./oauth";

export function githubDeviceClientId() {
  return env.DOSSIER_DESKTOP ? env.DOSSIER_DESKTOP_GITHUB_CLIENT_ID : undefined;
}

const tokenUrl = "https://github.com/login/oauth/access_token";
const deviceGrant = "urn:ietf:params:oauth:grant-type:device_code";
const tokenSchema = z.object({
  access_token: z.string().min(1),
  refresh_token: z.string().min(1),
  expires_in: z.number().positive(),
});
const deviceResponse = z.object({
  device_code: z.string().min(1),
  user_code: z.string().min(1),
  expires_in: z.number().positive(),
  interval: z.number().positive(),
});

async function postGitHub(url: string, fields: Record<string, string>): Promise<unknown> {
  const response = await fetch(url, {
    method: "POST",
    headers: { accept: "application/json", "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(fields),
    signal: AbortSignal.timeout(15_000),
    cache: "no-store",
  });
  if (!response.ok) throw new Error("GitHub did not respond to the connection request. Try again.");
  return response.json();
}

function tokenFrom(data: z.infer<typeof tokenSchema>) {
  return {
    token: data.access_token,
    refreshToken: data.refresh_token,
    expiresAt: new Date(Date.now() + data.expires_in * 1000),
  };
}

export async function rotateGitHubDeviceToken(clientId: string, refreshToken: string) {
  const data = await postGitHub(tokenUrl, { client_id: clientId, refresh_token: refreshToken, grant_type: "refresh_token" });
  const parsed = tokenSchema.safeParse(data);
  if (!parsed.success) throw new Error("GitHub access expired. Reconnect your account in Settings.");
  return tokenFrom(parsed.data);
}

type Attempt = {
  clientId: string;
  area: WorkArea;
  deviceCode: string;
  intervalMs: number;
  expiresAt: number;
  nextPoll: number;
  busy: boolean;
};
const shared = globalThis as typeof globalThis & { almanacGitHubDeviceAttempts?: Map<string, Attempt> };
const attempts = (shared.almanacGitHubDeviceAttempts ??= new Map());

export async function startGitHubDevice(clientId: string, area: WorkArea) {
  const data = deviceResponse.parse(await postGitHub("https://github.com/login/device/code", {
    client_id: clientId, scope: "offline_access",
  }));
  const now = Date.now();
  for (const [id, attempt] of attempts) {
    if (attempt.expiresAt <= now) attempts.delete(id);
  }
  const id = randomBytes(24).toString("base64url");
  const intervalMs = data.interval * 1000;
  attempts.set(id, {
    clientId, area, intervalMs, deviceCode: data.device_code,
    expiresAt: now + data.expires_in * 1000, nextPoll: now + intervalMs, busy: false,
  });
  return { id, code: data.user_code, intervalMs };
}

export async function pollGitHubDevice(id: string, clientId: string, cancel = false) {
  const attempt = attempts.get(id);
  if (!attempt || attempt.clientId !== clientId) return { status: "expired" } as const;
  if (cancel || attempt.expiresAt <= Date.now()) {
    attempts.delete(id);
    return { status: cancel ? "cancelled" : "expired" } as const;
  }
  if (attempt.busy || attempt.nextPoll > Date.now()) return { status: "waiting", intervalMs: attempt.intervalMs } as const;

  attempt.busy = true;
  try {
    const data = await postGitHub(tokenUrl, {
      client_id: clientId, device_code: attempt.deviceCode, grant_type: deviceGrant,
    });
    if (attempts.get(id) !== attempt) return { status: "cancelled" } as const;
    const parsed = tokenSchema.safeParse(data);
    if (parsed.success) {
      attempts.delete(id);
      const result = tokenFrom(parsed.data);
      const account = await saveGitHubAccount({
        token: result.token, defaultArea: attempt.area,
        device: { clientId, refreshToken: result.refreshToken, expiresAt: result.expiresAt },
      });
      return { status: "connected", username: account.username } as const;
    }
    const error = z.object({ error: z.string() }).safeParse(data);
    if (error.success && ["authorization_pending", "slow_down"].includes(error.data.error)) {
      if (error.data.error === "slow_down") attempt.intervalMs += 5000;
      return { status: "waiting", intervalMs: attempt.intervalMs } as const;
    }
    attempts.delete(id);
    return { status: error.success && error.data.error === "access_denied" ? "denied" : "expired" } as const;
  } finally {
    attempt.nextPoll = Date.now() + attempt.intervalMs;
    attempt.busy = false;
  }
}
