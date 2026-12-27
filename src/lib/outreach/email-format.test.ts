import { describe, expect, it } from "vitest";

import type { ProfileData } from "@/lib/profile";

import { extractJdKeywordOverlap, outreachSignature, withSignature } from "./email-format";

const sampleProfile: ProfileData = {
  basics: {
    name: "Shivam Arya",
    headline: "Software Engineer Intern",
    email: "iamarya3000@gmail.com",
    phone: "",
    dob: "",
    website: "https://iamarya.online",
    address: "",
    city: "Bengaluru",
    country: "India",
    linkedin: "https://www.linkedin.com/in/shivamarya/",
    summary: "Full-stack and AI engineer building FastAPI and Next.js systems.",
    showAge: false,
  },
  photo: null,
  skills: [
    { id: "1", name: "Python 3" },
    { id: "2", name: "FastAPI" },
    { id: "3", name: "PostgreSQL" },
    { id: "4", name: "Next.js" },
    { id: "5", name: "AWS (S3, EC2)" },
    { id: "6", name: "Docker" },
  ],
  languages: [],
  experience: [
    {
      id: "e1",
      role: "Full-Stack Developer",
      company: "Cresco",
      location: "Remote",
      bullets: "Built multi-tenant FastAPI APIs with Redis caching.",
      startYear: 2025,
      startMonth: 11,
      endYear: 2026,
      endMonth: 11,
      current: false,
      skillIds: [],
    },
  ],
  projects: [
    {
      id: "p1",
      name: "Job Match Agent",
      link: "https://github.com/Arya-shivam/job-tinder",
      bullets: "RAG pipeline with pgvector, LLM reranking, and Docker Compose.",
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
};

describe("extractJdKeywordOverlap", () => {
  it("extracts verified profile & project keyword overlaps from a pasted JD without false positives", () => {
    const jd = `
      We are hiring a Full-Stack AI Engineer in Bengaluru (5 days in-office).
      Stack: Python, FastAPI, NextJS, Postgres, Redis, RAG pipelines, AWS S3, and Docker.
      Nice to have: Kubernetes, Go, Ruby.
      Please share your notice period and expected CTC.
      Subject: "AI Engineer - Bengaluru"
    `;
    const res = extractJdKeywordOverlap(jd, sampleProfile);
    expect(res.matchedKeywords).toEqual(
      expect.arrayContaining(["Python", "FastAPI", "PostgreSQL", "Next.js", "AWS", "Docker", "Redis", "RAG"]),
    );
    // Must not claim skills the candidate doesn't have
    expect(res.matchedKeywords).not.toContain("Kubernetes");
    expect(res.matchedKeywords).not.toContain("Go");
    expect(res.matchedKeywords).not.toContain("Ruby");
    expect(res.requiredSubjectHint).toBe("AI Engineer - Bengaluru");
    expect(res.logisticsRequested).toContain("notice period / availability");
    expect(res.logisticsRequested).toContain("location / office attendance");
    expect(res.logisticsRequested).toContain("compensation expectations");
  });

  it("appends verified portfolio, GitHub, and LinkedIn signature cleanly", () => {
    const sig = outreachSignature(sampleProfile, {
      githubUrl: "https://github.com/Arya-shivam",
      portfolioUrl: "https://iamarya.online",
    });
    const finalBody = withSignature("tldr;\n\nHook here.\n\nBest,\nShivam", sig);
    expect(finalBody).toContain("Portfolio: https://iamarya.online");
    expect(finalBody).toContain("GitHub: https://github.com/Arya-shivam");
    expect(finalBody).toContain("LinkedIn: https://www.linkedin.com/in/shivamarya/");
  });
});
