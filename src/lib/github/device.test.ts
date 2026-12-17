import { afterEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ save: vi.fn(async () => ({ username: "octocat" })) }));
vi.mock("@/lib/env", () => ({ env: {} }));
vi.mock("./oauth", () => ({ saveGitHubAccount: mocks.save }));

import { pollGitHubDevice, rotateGitHubDeviceToken, startGitHubDevice } from "./device";

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  mocks.save.mockClear();
});

describe("GitHub device authorization", () => {
  it("backs off on slow_down and gives tokens only to the account store", async () => {
    vi.useFakeTimers();
    const fetch = vi.fn()
      .mockResolvedValueOnce(Response.json({ device_code: "private-code", user_code: "USER-CODE", expires_in: 900, interval: 5 }))
      .mockResolvedValueOnce(Response.json({ error: "slow_down" }))
      .mockResolvedValueOnce(Response.json({ access_token: "private-access", refresh_token: "private-refresh", expires_in: 28800 }));
    vi.stubGlobal("fetch", fetch);
    const attempt = await startGitHubDevice("client", "OFFICE");
    expect(attempt).toEqual({ id: expect.any(String), code: "USER-CODE", intervalMs: 5000 });
    expect(await pollGitHubDevice(attempt.id, "another-client")).toEqual({ status: "expired" });
    expect(await pollGitHubDevice(attempt.id, "client")).toEqual({ status: "waiting", intervalMs: 5000 });
    expect(fetch).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(5000);
    expect(await pollGitHubDevice(attempt.id, "client")).toEqual({ status: "waiting", intervalMs: 10000 });
    vi.advanceTimersByTime(10000);
    expect(await pollGitHubDevice(attempt.id, "client")).toEqual({ status: "connected", username: "octocat" });
    expect(mocks.save).toHaveBeenCalledWith({
      token: "private-access", defaultArea: "OFFICE",
      device: { clientId: "client", refreshToken: "private-refresh", expiresAt: expect.any(Date) },
    });
    expect(await pollGitHubDevice(attempt.id, "client")).toEqual({ status: "expired" });
  });

  it("refreshes device tokens without sending a client secret", async () => {
    const fetch = vi.fn().mockResolvedValue(Response.json({ access_token: "rotated", refresh_token: "new-refresh", expires_in: 28800 }));
    vi.stubGlobal("fetch", fetch);
    expect(await rotateGitHubDeviceToken("client", "refresh")).toMatchObject({ token: "rotated", refreshToken: "new-refresh" });
    expect(Object.fromEntries(fetch.mock.calls[0][1].body)).toEqual({
      client_id: "client", refresh_token: "refresh", grant_type: "refresh_token",
    });
  });
});
