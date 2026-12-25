import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/prisma", () => ({ prisma: {} }));

import { demoProfile } from "@/lib/demo-profile";
import { coldEmailTemplate, outreachLinksForPrompt, outreachSignature, pickBestComplexProject, withSignature } from "./email-format";
import {
  computeNextEligibleSendMs,
  isCompanyBlocked,
  isWithinSendWindow,
  pickNextGoogleAccount,
} from "./drip-engine";

describe("drip-engine scheduling helpers", () => {
  it("enforces local send window [startHour, endHour)", () => {
    const at10am = new Date(2026, 11, 24, 10, 30, 0);
    const at8am = new Date(2026, 11, 24, 8, 59, 0);
    const at7pm = new Date(2026, 11, 24, 19, 0, 0);
    expect(isWithinSendWindow(at10am, { windowStartHour: 9, windowEndHour: 19 })).toBe(true);
    expect(isWithinSendWindow(at8am, { windowStartHour: 9, windowEndHour: 19 })).toBe(false);
    expect(isWithinSendWindow(at7pm, { windowStartHour: 9, windowEndHour: 19 })).toBe(false);
  });

  it("computes next eligible send time with deterministic 0..3 min jitter", () => {
    const base = 1_700_000_000_000;
    expect(computeNextEligibleSendMs(null, 5, 0.5)).toBe(0);
    expect(computeNextEligibleSendMs(base, 5, 0)).toBe(base + 5 * 60_000);
    expect(computeNextEligibleSendMs(base, 5, 1)).toBe(base + 8 * 60_000);
  });

  it("rotates across Gmail accounts by choosing the least-used inbox today", () => {
    const accounts = [
      { id: "acc-1", email: "one@gmail.com" },
      { id: "acc-2", email: "two@gmail.com" },
      { id: "acc-3", email: "three@gmail.com" },
    ];
    expect(
      pickNextGoogleAccount(accounts, { "acc-1": 8, "acc-2": 3, "acc-3": 5 }, true)?.id,
    ).toBe("acc-2");
    expect(
      pickNextGoogleAccount(accounts, { "acc-1": 8, "acc-2": 3 }, false)?.id,
    ).toBe("acc-1");
    expect(pickNextGoogleAccount([], {}, true)).toBeNull();
  });

  it("normalizes company names when deduplicating blocked companies", () => {
    const blocked = new Set(["acmeai", "stripe"]);
    expect(isCompanyBlocked("Acme AI!", blocked)).toBe(true);
    expect(isCompanyBlocked("STRIPE", blocked)).toBe(true);
    expect(isCompanyBlocked("Linear", blocked)).toBe(false);
  });
});

describe("outreachLinksForPrompt & pickBestComplexProject", () => {
  it("includes iamarya.online portfolio, GitHub, and LinkedIn when supplied", () => {
    const profile = demoProfile();
    profile.basics.website = "https://iamarya.online";
    profile.basics.linkedin = "https://linkedin.com/in/shivam-arya";
    const block = outreachLinksForPrompt(profile, { githubUrl: "https://github.com/Arya-shivam" });
    expect(block).toContain("Portfolio / website: https://iamarya.online");
    expect(block).toContain("GitHub: https://github.com/Arya-shivam");
    expect(block).toContain("LinkedIn: https://linkedin.com/in/shivam-arya");
  });

  it("picks the most complex and relevant matching project", () => {
    const profile = demoProfile();
    profile.projects = [
      {
        id: "p1",
        name: "Static Blog",
        link: "",
        startYear: 2024,
        startMonth: 1,
        endYear: 2024,
        endMonth: 2,
        current: false,
        bullets: "Simple HTML blog.",
        skillIds: [],
      },
      {
        id: "p2",
        name: "Almanac Agent Pipeline",
        link: "https://iamarya.online",
        startYear: 2026,
        startMonth: 1,
        endYear: null,
        endMonth: null,
        current: true,
        bullets: "Built distributed RAG agent pipeline in Tauri, PostgreSQL, and FastAPI.\nAutomated real-time workflow queues and LLM drafting.",
        skillIds: [],
      },
    ];
    const picked = pickBestComplexProject(profile, "AI Engineer building RAG agent pipelines and PostgreSQL APIs");
    expect(picked?.name).toBe("Almanac Agent Pipeline");
    expect(picked?.link).toBe("https://iamarya.online");
  });
});

describe("cold email format", () => {
  const profile = demoProfile();
  profile.basics.name = "Jane Doe";
  profile.basics.linkedin = "https://linkedin.com/in/jane";
  const signature = outreachSignature(profile, { portfolioUrl: "https://jane.example", githubUrl: "https://github.com/jane" });

  it("signs with the portfolio, GitHub and LinkedIn", () => {
    expect(signature).toBe(
      "Best,\nJane Doe\nPortfolio: https://jane.example\nGitHub: https://github.com/jane\nLinkedIn: https://linkedin.com/in/jane",
    );
  });

  it("adds the signature once, replacing a sign-off the AI wrote", () => {
    const body = "tldr;\n\nThanks to your launch post I found you.\n\nLooking forward to hearing from you!";
    const signed = `${body}\n\n${signature}`;
    expect(withSignature(body, signature)).toBe(signed);
    expect(withSignature(`${body}\n\nThanks,\nJane\nhttps://jane.example`, signature)).toBe(signed);
    expect(withSignature(signed, signature)).toBe(signed);
  });

  it("puts the tldr before the greeting, with or without a name, company or build", () => {
    const full = coldEmailTemplate({ toName: "Sam Lee", company: "Acme", role: "AI Engineer", signature, build: "I built X." });
    expect(full).toMatch(/^tldr;\n\nI love what Acme[^]*\n\nHi Sam,\n\n[^]*\n\nI built X\.\n\nI would love[^]*LinkedIn: \S+$/);
    const bare = coldEmailTemplate({ toName: "", company: "", role: "", signature });
    expect(bare).toContain("\n\nHi,\n\n");
    expect(bare).not.toMatch(/undefined| at[ .]|\n{3}/);
  });
});
