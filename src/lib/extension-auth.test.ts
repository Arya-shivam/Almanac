import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/prisma", () => ({ prisma: {} }));

import { extensionCorsHeaders, verifyBearerTokenConstantTime } from "./extension-auth";

describe("verifyBearerTokenConstantTime", () => {
  const token = "a".repeat(64);

  it("accepts exact Bearer token matches", () => {
    expect(verifyBearerTokenConstantTime(`Bearer ${token}`, token)).toBe(true);
    expect(verifyBearerTokenConstantTime(`bearer ${token}`, token)).toBe(true);
  });

  it("rejects missing, wrong, malformed, or wrong-length tokens", () => {
    expect(verifyBearerTokenConstantTime(null, token)).toBe(false);
    expect(verifyBearerTokenConstantTime("", token)).toBe(false);
    expect(verifyBearerTokenConstantTime(token, token)).toBe(false);
    expect(verifyBearerTokenConstantTime(`Bearer ${"b".repeat(64)}`, token)).toBe(false);
    expect(verifyBearerTokenConstantTime(`Bearer short`, token)).toBe(false);
  });
});

describe("extensionCorsHeaders", () => {
  it("allows Chrome extension and loopback origins", () => {
    const extOrigin = "chrome-extension://abcdefghijklmnopqrstuvwxyzabcdef";
    expect(extensionCorsHeaders(extOrigin)["Access-Control-Allow-Origin"]).toBe(extOrigin);
    expect(extensionCorsHeaders("http://127.0.0.1:34821")["Access-Control-Allow-Origin"]).toBe("http://127.0.0.1:34821");
    expect(extensionCorsHeaders("http://localhost:3030")["Access-Control-Allow-Origin"]).toBe("http://localhost:3030");
  });

  it("does not emit Access-Control-Allow-Origin for arbitrary external sites", () => {
    expect(extensionCorsHeaders("https://evil.example.com")["Access-Control-Allow-Origin"]).toBeUndefined();
    expect(extensionCorsHeaders(null)["Access-Control-Allow-Origin"]).toBeUndefined();
  });
});
