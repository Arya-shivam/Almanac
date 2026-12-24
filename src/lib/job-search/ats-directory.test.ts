import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/prisma", () => ({ prisma: {} }));

import { detectAtsBoardFromUrl, extractCareersPageJobs } from "./ats-directory";

describe("detectAtsBoardFromUrl", () => {
  it("detects Greenhouse boards (legacy and job-boards hosts)", () => {
    expect(detectAtsBoardFromUrl("https://boards.greenhouse.io/razorpay")).toEqual({
      ats: "greenhouse",
      slug: "razorpay",
      normalizedUrl: "https://job-boards.greenhouse.io/razorpay",
      suggestedName: "Razorpay",
    });
    expect(detectAtsBoardFromUrl("https://job-boards.greenhouse.io/cockroachlabs/jobs/123")).toMatchObject({
      ats: "greenhouse",
      slug: "cockroachlabs",
    });
  });

  it("detects Ashby, Lever, SmartRecruiters, and Workable boards", () => {
    expect(detectAtsBoardFromUrl("https://jobs.ashbyhq.com/anysphere")).toMatchObject({
      ats: "ashby",
      slug: "anysphere",
      suggestedName: "Anysphere",
    });
    expect(detectAtsBoardFromUrl("https://jobs.lever.co/hevo")).toMatchObject({
      ats: "lever",
      slug: "hevo",
    });
    expect(detectAtsBoardFromUrl("https://jobs.smartrecruiters.com/Atlassian")).toMatchObject({
      ats: "smartrecruiters",
      slug: "Atlassian",
    });
    expect(detectAtsBoardFromUrl("https://apply.workable.com/cal-com/")).toMatchObject({
      ats: "workable",
      slug: "cal-com",
      suggestedName: "Cal Com",
    });
  });

  it("falls back cleanly to generic careers pages", () => {
    expect(detectAtsBoardFromUrl("careers.acme.dev/open-roles/")).toEqual({
      ats: "careers",
      slug: "careers.acme.dev",
      normalizedUrl: "https://careers.acme.dev/open-roles",
      suggestedName: "Acme",
    });
  });
});

describe("extractCareersPageJobs", () => {
  it("prefers JSON-LD JobPosting entries when present", () => {
    const html = `
      <html><head>
        <script type="application/ld+json">
          {
            "@context": "https://schema.org/",
            "@type": "JobPosting",
            "title": "Staff Backend Engineer",
            "url": "/jobs/staff-backend",
            "datePosted": "2026-12-20T10:00:00Z",
            "description": "<p>Build Go &amp; PostgreSQL distributed systems.</p>",
            "jobLocation": {
              "@type": "Place",
              "address": { "addressLocality": "Bengaluru", "addressCountry": "IN" }
            }
          }
        </script>
      </head><body></body></html>
    `;
    const jobs = extractCareersPageJobs(html, "https://acme.dev/careers", "Acme");
    expect(jobs).toHaveLength(1);
    expect(jobs[0]).toMatchObject({
      title: "Staff Backend Engineer",
      company: "Acme",
      location: "Bengaluru, IN",
      url: "https://acme.dev/jobs/staff-backend",
    });
    expect(jobs[0]?.description).toContain("Go & PostgreSQL");
  });

  it("falls back to role-like anchor links when JSON-LD is absent", () => {
    const html = `
      <html><body>
        <a href="/about">About us</a>
        <a href="/careers">Careers</a>
        <a href="/jobs/ai-engineer-remote">AI Systems Engineer (Remote)</a>
        <a href="/careers/full-stack-developer">Full-Stack Developer</a>
      </body></html>
    `;
    const jobs = extractCareersPageJobs(html, "https://startup.io/careers", "StartupIO");
    expect(jobs.map((j) => j.title)).toEqual([
      "AI Systems Engineer (Remote)",
      "Full-Stack Developer",
    ]);
    expect(jobs[0]?.remote).toBe(true);
    expect(jobs[0]?.url).toBe("https://startup.io/jobs/ai-engineer-remote");
  });
});
