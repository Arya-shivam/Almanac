import "server-only";

import { createHash, randomBytes } from "node:crypto";

import { env } from "@/lib/env";

export function desktopGoogleClient() {
  const id = env.DOSSIER_DESKTOP_GOOGLE_CLIENT_ID;
  return env.DOSSIER_DESKTOP && id
    ? { id, secret: env.DOSSIER_DESKTOP_GOOGLE_CLIENT_SECRET }
    : null;
}

const prefix = "native.";
const lifetimeMs = 10 * 60_000;
type Grant = { clientId: string; redirect: string; verifier: string; expiresAt: number };
const shared = globalThis as typeof globalThis & { almanacGoogleGrants?: Map<string, Grant> };
const grants = (shared.almanacGoogleGrants ??= new Map());

export function beginDesktopGoogleGrant(clientId: string, redirect: string) {
  const url = new URL(redirect);
  if (url.protocol !== "http:" || url.hostname !== "127.0.0.1" || !url.port) {
    throw new Error("Google Desktop sign-in requires Almanac's local address.");
  }
  const now = Date.now();
  for (const [state, grant] of grants) {
    if (grant.expiresAt <= now) grants.delete(state);
  }
  const state = prefix + randomBytes(32).toString("base64url");
  const verifier = randomBytes(32).toString("base64url");
  grants.set(state, { clientId, redirect, verifier, expiresAt: now + lifetimeMs });
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  return { state, challenge };
}

export function isDesktopGoogleState(state: string | null): state is string {
  return state?.startsWith(prefix) ?? false;
}

export function consumeDesktopGoogleGrant(state: string): Grant | null {
  const grant = grants.get(state);
  grants.delete(state);
  return grant && grant.expiresAt > Date.now() ? grant : null;
}
