import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/prisma", () => ({ prisma: {} }));
vi.mock("@/lib/profile-data", () => ({ loadProfile: vi.fn().mockResolvedValue(null) }));

import type { ProfileData } from "@/lib/profile";

import {
  classifyJobSeniority,
  evaluateJobLocation,
  expandSkillVariants,
  inferProfileMatchContext,
  scoreWideJobRelevance,
} from "./wide-search";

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
    expect(relevant.score).toBeGreaterThanOrEqual(75);
    expect(irrelevant.passedFilters).toBe(false);
  });

  it("allows worldwide remote roles when remoteFriendly is true but drops US/EU/UK/other-country remote", () => {
    const baseOpts = {
      query: "Software Engineer",
      location: "Bengaluru",
      remoteFriendly: true,
      profileSkills: ["React", "TypeScript"],
      timeframe: "7d" as const,
      nowMs,
    };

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
      baseOpts,
    );
    expect(globalRemote.passedFilters).toBe(true);

    const foreignCases = [
      { location: "Remote (US only)", description: "Must be authorized to work in the US only." },
      { location: "Remote - US", description: "React, TypeScript" },
      { location: "San Francisco, CA (Remote)", description: "React, TypeScript" },
      { location: "San Francisco, CA, USA · Remote", description: "YC startup hiring engineers" },
      { location: "Remote (Germany)", description: "React, TypeScript" },
      { location: "Berlin, Germany", description: "Remote full stack engineer" },
      { location: "London, UK · Remote", description: "React, TypeScript" },
      { location: "Remote (Canada)", description: "React, TypeScript" },
      { location: "Remote - EMEA", description: "React, TypeScript" },
      { location: "Remote", description: "Wir suchen einen Software Engineer (m/w/d) in Deutschland." },
    ];

    for (const c of foreignCases) {
      const res = scoreWideJobRelevance(
        {
          title: "Full Stack Software Engineer",
          company: "ForeignCo",
          location: c.location,
          remote: true,
          description: c.description,
          tags: ["Remote"],
          postedAt: "2026-12-13T10:00:00Z",
        },
        baseOpts,
      );
      expect(res.passedFilters, `expected ${c.location} to be filtered out`).toBe(false);
      expect(res.rejectReason).toBe("location");
    }
  });

  it("keeps Bengaluru, India Remote, Hyderabad, and multi-location India postings and ranks Bengaluru highest", () => {
    const blr = evaluateJobLocation(
      { title: "Software Engineer", location: "Bengaluru, India", remote: false, description: "" },
      "Bengaluru",
      true,
    );
    const indiaRemote = evaluateJobLocation(
      { title: "Software Engineer", location: "Remote - India", remote: true, description: "" },
      "Bengaluru",
      true,
    );
    const hyd = evaluateJobLocation(
      { title: "Software Engineer", location: "Hyderabad, India", remote: false, description: "" },
      "Bengaluru",
      true,
    );
    const multiLoc = evaluateJobLocation(
      { title: "Software Engineer", location: "San Francisco, CA; Bengaluru, India", remote: false, description: "" },
      "Bengaluru",
      true,
    );
    const worldwide = evaluateJobLocation(
      { title: "Software Engineer", location: "Remote · Worldwide", remote: true, description: "" },
      "Bengaluru",
      true,
    );

    expect(blr.allowed).toBe(true);
    expect(indiaRemote.allowed).toBe(true);
    expect(hyd.allowed).toBe(true);
    expect(multiLoc.allowed).toBe(true);
    expect(worldwide.allowed).toBe(true);
    expect(blr.bonus).toBeGreaterThan(indiaRemote.bonus);
    expect(indiaRemote.bonus).toBeGreaterThan(hyd.bonus);
    expect(hyd.bonus).toBeGreaterThan(worldwide.bonus);
  });

  it("drops senior, staff, lead, manager, and 4+ years roles when calibrated to entry level", () => {
    const baseOpts = {
      query: "Software Engineer",
      location: "Bengaluru",
      remoteFriendly: true,
      profileSkills: ["Python 3", "FastAPI", "TypeScript", "Next.js", "PostgreSQL"],
      experienceLevel: "entry" as const,
      timeframe: "7d" as const,
      nowMs,
    };

    const blockedTitles = [
      "Senior Software Engineer",
      "Sr. Backend Engineer",
      "Staff Software Engineer",
      "Principal Software Engineer",
      "Lead Software Engineer",
      "Engineering Manager - Platform",
      "Software Engineer II",
      "SDE-3 Backend",
    ];

    for (const title of blockedTitles) {
      const res = scoreWideJobRelevance(
        {
          title,
          company: "Razorpay",
          location: "Bengaluru, India",
          remote: false,
          description: "Python, FastAPI, PostgreSQL",
          tags: ["Engineering"],
          postedAt: "2026-12-14T10:00:00Z",
        },
        baseOpts,
      );
      expect(res.passedFilters, `expected "${title}" to be filtered out for entry level`).toBe(false);
      expect(res.rejectReason).toBe("seniority");
    }

    const requiresFiveYears = scoreWideJobRelevance(
      {
        title: "Software Engineer - Backend",
        company: "Stripe",
        location: "Bengaluru, India",
        remote: false,
        description: "Requirements: 5+ years of production software engineering experience with Python and PostgreSQL.",
        tags: ["Engineering"],
        postedAt: "2026-12-14T10:00:00Z",
      },
      baseOpts,
    );
    expect(requiresFiveYears.passedFilters).toBe(false);
    expect(requiresFiveYears.rejectReason).toBe("seniority");

    const entryRole = scoreWideJobRelevance(
      {
        title: "Software Engineer I - Full Stack",
        company: "Sarvam AI",
        location: "Bengaluru, India",
        remote: false,
        description: "Build Python, FastAPI, Next.js, and PostgreSQL apps. 0-2 years of experience.",
        tags: ["Engineering"],
        postedAt: "2026-12-14T10:00:00Z",
      },
      baseOpts,
    );
    expect(entryRole.passedFilters).toBe(true);
    expect(entryRole.experienceTag).toBe("Entry / Intern");
    expect(entryRole.score).toBeGreaterThanOrEqual(85);
    expect(entryRole.matchedTerms).toContain("Python");
    expect(entryRole.matchedTerms).toContain("FastAPI");
  });

  it("ranks strong profile-stack local entry roles well above weak generic worldwide matches", () => {
    const opts = {
      query: "Software Engineer",
      location: "Bengaluru",
      remoteFriendly: true,
      profileSkills: ["Python 3", "FastAPI", "TypeScript", "Next.js", "PostgreSQL", "Docker", "AWS (S3, EC2)"],
      profileRoleTerms: ["full", "stack", "ai", "developer"],
      experienceLevel: "entry" as const,
      timeframe: "7d" as const,
      nowMs,
    };

    const strongFit = scoreWideJobRelevance(
      {
        title: "Full Stack AI Software Engineer",
        company: "Bolna AI",
        location: "Bengaluru, India",
        remote: false,
        description: "Work with Python, FastAPI, TypeScript, Next.js, PostgreSQL, Docker, and AWS.",
        tags: ["AI"],
        postedAt: "2026-12-14T10:00:00Z",
      },
      opts,
    );

    const weakFit = scoreWideJobRelevance(
      {
        title: "Software Engineer",
        company: "GenericCo",
        location: "Remote · Worldwide",
        remote: true,
        description: "Maintain legacy PHP and Drupal websites.",
        tags: ["Remote"],
        postedAt: "2026-12-14T10:00:00Z",
      },
      opts,
    );

    expect(strongFit.passedFilters).toBe(true);
    expect(weakFit.passedFilters).toBe(true);
    expect(strongFit.score - weakFit.score).toBeGreaterThanOrEqual(25);
  });

  it("infers entry level and Bengaluru accurately from overlapping early-career profile experience", () => {
    const profile = {
      basics: {
        name: "Shivam Arya",
        headline: "Software Engineer Intern",
        email: "iamarya3000@gmail.com",
        phone: "",
        dob: "",
        website: "https://iamarya.online",
        address: "",
        city: "",
        country: "",
        linkedin: "https://www.linkedin.com/in/shivamarya/",
        summary: "Full-stack and AI engineer.",
        showAge: false,
      },
      photo: null,
      skills: [
        { id: "1", name: "Python 3" },
        { id: "2", name: "AWS (S3, EC2)" },
        { id: "3", name: "FastAPI" },
      ],
      languages: [],
      experience: [
        {
          id: "e1",
          role: "Software Engineer Intern",
          company: "Housekraft",
          location: "Bengaluru",
          bullets: "Next.js and PostgreSQL",
          startYear: 2026,
          startMonth: 7,
          endYear: null,
          endMonth: null,
          current: true,
          skillIds: [],
        },
        {
          id: "e2",
          role: "Full-Stack Developer",
          company: "Cresco",
          location: "Remote",
          bullets: "Multi-tenant FastAPI and NestJS",
          startYear: 2025,
          startMonth: 11,
          endYear: 2026,
          endMonth: 11,
          current: false,
          skillIds: [],
        },
        {
          id: "e3",
          role: "AI Engineering Intern",
          company: "GlowRadius",
          location: "Remote",
          bullets: "RAG and LLM pipelines",
          startYear: 2025,
          startMonth: 11,
          endYear: 2026,
          endMonth: 1,
          current: false,
          skillIds: [],
        },
      ],
      projects: [
        {
          id: "p1",
          name: "Job Match Agent",
          link: "https://github.com/Arya-shivam/job-tinder",
          bullets: "FastAPI, Redis, pgvector, Docker",
          startYear: 2026,
          startMonth: 1,
          endYear: null,
          endMonth: null,
          current: true,
          skillIds: [],
        },
      ],
      education: [],
      publications: [],
      references: [],
      facts: [],
    } satisfies ProfileData;

    const ctx = inferProfileMatchContext(profile, [], nowMs);
    expect(ctx.yearsOfExperience).toBeLessThanOrEqual(1.5);
    expect(ctx.inferredLevel).toBe("entry");
    expect(ctx.inferredLocation).toBe("Bengaluru");
    expect(ctx.profileSkills).toContain("Docker");
    expect(ctx.profileSkills).toContain("pgvector");

    const variants = expandSkillVariants(["Python 3", "AWS (S3, EC2)"]);
    expect(variants[0]?.display).toBe("Python");
    expect(variants[0]?.patterns).toContain("python");
    expect(variants[1]?.display).toBe("AWS");
    expect(variants[1]?.patterns).toContain("s3");
    expect(classifyJobSeniority("Senior Software Engineer", "").tier).toBe("senior");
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
