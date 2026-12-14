import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/prisma", () => ({ prisma: {} }));
vi.mock("@/lib/ai", () => ({ getAiProvider: vi.fn() }));
vi.mock("@/lib/ai/config", () => ({ isAiConfigured: vi.fn().mockResolvedValue(false) }));
vi.mock("@/lib/chrome/open-tabs", () => ({ loadChromeTabsSnapshot: vi.fn().mockResolvedValue(null) }));
vi.mock("@/lib/github/oauth", () => ({ decryptGitHubToken: vi.fn() }));
vi.mock("@/lib/profile-data", () => ({ loadProfile: vi.fn().mockResolvedValue(null) }));
vi.mock("@/lib/settings-data", () => ({ loadSettings: vi.fn().mockResolvedValue({ quietDays: 7 }) }));

import { WorkArea } from "@/generated/prisma/enums";
import { classifyBookmarkHeuristically } from "./bookmark-backfill";
import {
  buildFallbackFollowUpDraft,
  buildFallbackInterviewPrep,
  synthesizeResumeBulletFromCommits,
} from "./career-autopilot";
import {
  computeWeekendPicks,
  inferStackTag,
  parseGitHubRepoFromUrl,
  type ArsenalItem,
} from "./tools-arsenal";

describe("bookmark backfiller heuristics", () => {
  it("classifies jobs, repos, tools, tutorials, and ideas cleanly", () => {
    expect(classifyBookmarkHeuristically("We're hiring a Senior Backend Engineer! Apply here: https://jobs.ashbyhq.com/foo").category).toBe("job");
    expect(classifyBookmarkHeuristically("Just open-sourced our fast Rust proxy: https://github.com/acme/fast-proxy").category).toBe("repo");
    expect(classifyBookmarkHeuristically("Built an MCP server and AI CLI tool for instant API discovery").category).toBe("tool");
    expect(classifyBookmarkHeuristically("Complete System Design roadmap and step-by-step tutorial for 2026").category).toBe("tutorial");
    expect(classifyBookmarkHeuristically("Weekend project startup idea: micro-saas for changelog videos").category).toBe("idea");
  });
});

describe("Tools & Repos Arsenal helpers", () => {
  it("extracts valid owner/repo pairs and ignores GitHub utility routes", () => {
    expect(parseGitHubRepoFromUrl("https://github.com/pqoqubbw/icons.git")).toBe("pqoqubbw/icons");
    expect(parseGitHubRepoFromUrl("https://github.com/explore")).toBeNull();
    expect(parseGitHubRepoFromUrl("https://github.com/topics/react")).toBeNull();
  });

  it("infers stack buckets and surfaces commit-matched weekend picks first", () => {
    expect(inferStackTag("Animated Lucide icons for React & Tailwind", [], "repo")).toBe("UI / Design");
    expect(inferStackTag("Kubernetes Terraform deploy pipeline", [], "repo")).toBe("DevOps / Infra");
    expect(inferStackTag("MCP agent framework for Gemini", [], "tool")).toBe("AI / Agents");

    const items: ArsenalItem[] = [
      {
        id: "1",
        kind: "repo",
        source: "bookmark",
        title: "solana/anchor-demo",
        url: "https://github.com/solana/anchor-demo",
        sourceUrl: "https://x.com/a/status/1",
        repoFullName: "solana/anchor-demo",
        description: "Solana blockchain smart contract starter",
        stackTag: "Web3 / Crypto",
        stars: 200,
        language: "Rust",
        topics: ["solana"],
        pushedAt: null,
        authorHandle: "@dev",
        status: "saved",
        starredOnGitHub: false,
        savedAt: "2026-12-12T00:00:00Z",
      },
      {
        id: "2",
        kind: "repo",
        source: "bookmark",
        title: "pqoqubbw/icons",
        url: "https://github.com/pqoqubbw/icons",
        sourceUrl: "https://x.com/b/status/2",
        repoFullName: "pqoqubbw/icons",
        description: "Smooth animated Lucide icons for React and Tailwind dashboards",
        stackTag: "UI / Design",
        stars: 9500,
        language: "TypeScript",
        topics: ["react", "tailwind", "icons"],
        pushedAt: null,
        authorHandle: "@ui",
        status: "saved",
        starredOnGitHub: false,
        savedAt: "2026-12-10T00:00:00Z",
      },
    ];

    const picks = computeWeekendPicks(items, "feat: refreshed dashboard UI with Tailwind and React icons", 2);
    expect(picks[0]!.item.id).toBe("2");
    expect(picks[0]!.matchedKeywords.length).toBeGreaterThan(0);
  });
});

describe("Career Autopilot pure builders", () => {
  it("builds a polite follow-up email draft", () => {
    const draft = buildFallbackFollowUpDraft({
      firstName: "Arya",
      toName: "Alex Rivera",
      company: "Stripe",
      role: "Backend Engineer",
      originalSubject: "Application for Backend Engineer",
      daysQuiet: 8,
    });
    expect(draft.subject).toBe("Re: Application for Backend Engineer");
    expect(draft.body).toContain("Hi Alex,");
    expect(draft.body).toContain("8 days ago");
    expect(draft.body).toContain("Arya");
  });

  it("builds a fallback interview prep brief grounded in profile overlap", () => {
    const prep = buildFallbackInterviewPrep({
      company: "Baseten",
      role: "Software Engineer - AI Infrastructure",
      postingText: "We build distributed Kubernetes and Python AI inference infrastructure.",
      profileProjects: ["Almanac Desktop", "Distributed Task Queue"],
      profileSkills: ["TypeScript", "Kubernetes", "Python", "PostgreSQL"],
    });
    expect(prep.focusAreas[0]).toContain("Kubernetes");
    expect(prep.focusAreas[0]).toContain("Python");
    expect(prep.matchingStories[0]).toContain("Almanac Desktop");
    expect(prep.likelyQuestions.length).toBeGreaterThanOrEqual(3);
  });

  it("synthesizes a clean resume bullet while skipping noise commits", () => {
    const bullet = synthesizeResumeBulletFromCommits({
      accountId: "acc1",
      username: "Arya-shivam",
      fullName: "Arya-shivam/Almanac",
      area: WorkArea.PERSONAL,
      commits: [
        { sha: "1", message: "wip", date: "2026-12-13", url: "" },
        { sha: "2", message: "bump v1.9.5", date: "2026-12-13", url: "" },
        { sha: "3", message: "feat: built zero-install Chrome SNSS tab scanner and job pipeline auto-router", date: "2026-12-13", url: "" },
      ],
      openPrs: [],
      openIssues: [],
      nextStep: "",
      pinned: false,
    });
    expect(bullet).toContain("Almanac");
    expect(bullet).toContain("built zero-install Chrome SNSS tab scanner");
    expect(bullet).not.toContain("wip");
  });
});
