import "server-only";

import { randomBytes, timingSafeEqual } from "node:crypto";

import { prisma } from "@/lib/prisma";

const EXTENSION_TOKEN_KEY = "extension.pairing_token.v1";
const ALLOWED_ORIGIN_RE =
  /^(chrome-extension:\/\/[a-z]{32}|https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?)$/i;

/** Generates a 256-bit random hex pairing token for the local Chrome extension. */
function generateToken(): string {
  return randomBytes(32).toString("hex");
}

/** Loads the existing Chrome extension pairing token or creates one on first access. */
export async function getOrCreateExtensionToken(): Promise<string> {
  const row = await prisma.setting
    .findUnique({ where: { key: EXTENSION_TOKEN_KEY }, select: { value: true } })
    .catch(() => null);
  if (row?.value && row.value.length >= 32) {
    return row.value;
  }
  const token = generateToken();
  await prisma.setting.upsert({
    where: { key: EXTENSION_TOKEN_KEY },
    create: { key: EXTENSION_TOKEN_KEY, value: token },
    update: { value: token },
  });
  return token;
}

/** Rotates the pairing token immediately (invalidating any previously paired extension). */
export async function rotateExtensionToken(): Promise<string> {
  const token = generateToken();
  await prisma.setting.upsert({
    where: { key: EXTENSION_TOKEN_KEY },
    create: { key: EXTENSION_TOKEN_KEY, value: token },
    update: { value: token },
  });
  return token;
}

/** Pure constant-time bearer comparison against an expected token string. */
export function verifyBearerTokenConstantTime(
  authHeader: string | null,
  expectedToken: string,
): boolean {
  if (!authHeader || !expectedToken) return false;
  const match = /^Bearer\s+(.+)$/i.exec(authHeader.trim());
  const supplied = match?.[1]?.trim() ?? "";
  if (!supplied) return false;
  const a = Buffer.from(supplied, "utf8");
  const b = Buffer.from(expectedToken, "utf8");
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

/** Verifies an incoming `Authorization: Bearer <token>` header against the persisted token. */
export async function verifyExtensionBearer(authHeader: string | null): Promise<boolean> {
  if (!authHeader) return false;
  const row = await prisma.setting
    .findUnique({ where: { key: EXTENSION_TOKEN_KEY }, select: { value: true } })
    .catch(() => null);
  if (!row?.value) return false;
  return verifyBearerTokenConstantTime(authHeader, row.value);
}

/**
 * Strict CORS headers allowing ONLY Chrome extension origins and loopback origins
 * (`127.0.0.1` / `localhost`). Arbitrary external websites receive no ACAO header.
 */
export function extensionCorsHeaders(origin: string | null): Record<string, string> {
  const headers: Record<string, string> = {
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Authorization, Content-Type",
    Vary: "Origin",
  };
  if (origin && ALLOWED_ORIGIN_RE.test(origin)) {
    headers["Access-Control-Allow-Origin"] = origin;
  }
  return headers;
}
