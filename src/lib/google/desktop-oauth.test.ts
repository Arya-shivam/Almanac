import { createHash } from "node:crypto";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/env", () => ({ env: {} }));

import { beginDesktopGoogleGrant, consumeDesktopGoogleGrant } from "./desktop-oauth";

describe("Google desktop authorization", () => {
  it("keeps the verifier local and consumes each state once", () => {
    const redirect = "http://127.0.0.1:53121/api/google/callback";
    const { state, challenge } = beginDesktopGoogleGrant("desktop-client", redirect);
    const grant = consumeDesktopGoogleGrant(state);
    expect(grant).toMatchObject({ redirect, clientId: "desktop-client" });
    expect(createHash("sha256").update(grant!.verifier).digest("base64url")).toBe(challenge);
    expect(consumeDesktopGoogleGrant(state)).toBeNull();
  });

  it("rejects non-local redirects and expires unused states", () => {
    expect(() => beginDesktopGoogleGrant("desktop-client", "https://example.com/api/google/callback")).toThrow();
    vi.useFakeTimers();
    try {
      const { state } = beginDesktopGoogleGrant("desktop-client", "http://127.0.0.1:53121/api/google/callback");
      vi.advanceTimersByTime(600_001);
      expect(consumeDesktopGoogleGrant(state)).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });
});
