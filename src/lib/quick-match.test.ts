import { describe, expect, it } from "vitest";

import { computeQuickApplicationMatch } from "./quick-match";

describe("computeQuickApplicationMatch", () => {
  const profile = {
    profileSkills: ["TypeScript", "React", "Next.js", "Node.js", "PostgreSQL", "Docker", "AWS", "AI"],
    profileRoles: ["Software Engineer", "Full Stack Engineer"],
    profileHeadline: "Full Stack & AI Engineer",
  };

  it("scores rich job postings accurately against profile skills", () => {
    const score = computeQuickApplicationMatch({
      ...profile,
      role: "Full Stack Software Engineer",
      company: "Acme AI",
      postingText: "Build web apps with TypeScript, React, Next.js, PostgreSQL, Docker, and Kubernetes.",
    });

    expect(score).not.toBeNull();
    expect(score!.total).toBeGreaterThanOrEqual(5);
    expect(score!.hit).toBeGreaterThanOrEqual(4);
    expect(score!.hit).toBeLessThan(score!.total); // Kubernetes missing
  });

  it("computes a meaningful fit score for short Gmail auto-added rows", () => {
    const score = computeQuickApplicationMatch({
      ...profile,
      role: "our Associate Software Engineer",
      company: "Duck Creek Workday",
      postingText: "Thank you for applying to our Associate Software Engineer position.",
    });

    expect(score).toEqual({ hit: 4, total: 4 });
  });

  it("scores unrelated non-engineering roles low", () => {
    const score = computeQuickApplicationMatch({
      ...profile,
      role: "Account Executive",
      company: "SalesCorp",
      postingText: "Own enterprise sales quota and outbound pipeline.",
    });

    expect(score).not.toBeNull();
    expect(score!.hit).toBe(0);
    expect(score!.total).toBe(4);
  });

  it("returns null when application text is empty", () => {
    expect(
      computeQuickApplicationMatch({
        ...profile,
        role: "",
        company: "",
        postingText: "",
      }),
    ).toBeNull();
  });
});
