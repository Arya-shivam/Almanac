import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/prisma", () => ({ prisma: {} }));
vi.mock("@/lib/profile-data", () => ({ loadProfile: vi.fn().mockResolvedValue(null) }));

import { scoreWideJobRelevance } from "./wide-search";

describe("scoreWideJobRelevance", () => {
  const nowMs = Date.parse("2026-12-15T10:00:00Z");

  it("ranks exact role + location + skill matches high and drops irrelevant roles", () => {
    const relevant = scoreWideJobRelevance(
      {
        title: "Senior Software Engineer - Backend",
        company: "Stripe",
        location: "Bengaluru, India",
        remote: false,
        description: "Build distributed TypeScript, Go, and PostgreSQL payment systems.",
        tags: ["Engineering"],
        postedAt: "2026-12-14T12:00:00Z",
      },
      {
        query: "Software Engineer",
        location: "Bengaluru",
        remoteFriendly: true,
        profileSkills: ["TypeScript", "Go", "PostgreSQL"],
        timeframe: "7d",
        nowMs,
      },
    );

    const irrelevant = scoreWideJobRelevance(
      {
        title: "Enterprise Account Executive - Sales",
        company: "Stripe",
        location: "Bengaluru, India",
        remote: false,
        description: "Manage enterprise quota and outbound territory pipeline.",
        tags: ["Sales"],
        postedAt: "2026-12-14T12:00:00Z",
      },
      {
        query: "Software Engineer",
        location: "Bengaluru",
        remoteFriendly: true,
        profileSkills: ["TypeScript", "Go", "PostgreSQL"],
        timeframe: "7d",
        nowMs,
      },
    );

    expect(relevant.passedFilters).toBe(true);
    expect(relevant.score).toBeGreaterThanOrEqual(80);
    expect(irrelevant.passedFilters).toBe(false);
  });

  it("allows worldwide remote roles when remoteFriendly is true but drops US-only remote", () => {
    const globalRemote = scoreWideJobRelevance(
      {
        title: "Full Stack Software Engineer",
        company: "Linear",
        location: "Remote · Worldwide",
        remote: true,
        description: "React, TypeScript, Node.js",
        tags: ["Remote"],
        postedAt: "2026-12-13T10:00:00Z",
      },
      {
        query: "Software Engineer",
        location: "Bengaluru",
        remoteFriendly: true,
        profileSkills: ["React", "TypeScript"],
        timeframe: "7d",
        nowMs,
      },
    );

    const usOnlyRemote = scoreWideJobRelevance(
      {
        title: "Full Stack Software Engineer",
        company: "Acme US",
        location: "Remote (US only)",
        remote: true,
        description: "Must be authorized to work in the US only.",
        tags: ["Remote"],
        postedAt: "2026-12-13T10:00:00Z",
      },
      {
        query: "Software Engineer",
        location: "Bengaluru",
        remoteFriendly: true,
        profileSkills: ["React", "TypeScript"],
        timeframe: "7d",
        nowMs,
      },
    );

    expect(globalRemote.passedFilters).toBe(true);
    expect(usOnlyRemote.passedFilters).toBe(false);
  });

  it("respects the selected timeframe window", () => {
    const oldJob = scoreWideJobRelevance(
      {
        title: "Backend Software Engineer",
        company: "Datadog",
        location: "Bengaluru",
        remote: false,
        description: "Go, Kubernetes",
        tags: [],
        postedAt: "2026-11-01T10:00:00Z",
      },
      {
        query: "Software Engineer",
        location: "Bengaluru",
        remoteFriendly: true,
        profileSkills: ["Go"],
        timeframe: "7d",
        nowMs,
      },
    );
    expect(oldJob.passedFilters).toBe(false);
  });
});
