import { describe, expect, it } from "vitest";

import { ApplicationStatus, EmailDirection, FunnelStage, ReplyKind } from "@/generated/prisma/enums";

import {
  detectEmailJobIntent,
  extractBookmarkJobDetails,
  parseAutoAddedSource,
} from "./pipeline-router";

describe("extractBookmarkJobDetails", () => {
  it("extracts company, role, external job link, and hiring email from a hiring tweet", () => {
    const details = extractBookmarkJobDetails({
      text: "We're hiring a Senior Backend Engineer at Linear! Apply here https://jobs.ashbyhq.com/linear/123 or email founders@linear.app",
      summary: "",
      authorName: "Karri Saarinen",
      authorHandle: "@karrisaarinen",
      url: "https://x.com/karrisaarinen/status/999",
    });

    expect(details.company).toBe("Linear");
    expect(details.role).toBe("Senior Backend Engineer");
    expect(details.postingUrl).toBe("https://jobs.ashbyhq.com/linear/123");
    expect(details.hiringEmail).toBe("founders@linear.app");
  });
});

describe("detectEmailJobIntent", () => {
  it("classifies application confirmation emails as Applied (SENT)", () => {
    const intent = detectEmailJobIntent({
      direction: EmailDirection.INCOMING,
      fromName: "Stripe Recruiting",
      fromAddress: "no-reply@stripe.com",
      subject: "Thank you for applying to Stripe — Backend Engineer",
      body: "We have received your application for the Backend Engineer position.",
    });

    expect(intent).not.toBeNull();
    expect(intent?.action).toBe("applied");
    expect(intent?.status).toBe(ApplicationStatus.SENT);
    expect(intent?.furthestStage).toBe(FunnelStage.SENT);
    expect(intent?.company).toBe("Stripe");
  });

  it("classifies incomplete application or assessment reminders as Pending (DRAFT)", () => {
    const intent = detectEmailJobIntent({
      direction: EmailDirection.INCOMING,
      fromName: "Vercel Careers",
      fromAddress: "careers@vercel.com",
      subject: "Action required: Complete your application for Staff Frontend Engineer",
      body: "Please finish your application and submit the coding challenge by Friday.",
    });

    expect(intent).not.toBeNull();
    expect(intent?.action).toBe("pending");
    expect(intent?.status).toBe(ApplicationStatus.DRAFT);
    expect(intent?.furthestStage).toBeNull();
  });

  it("classifies outgoing job application emails as Applied (SENT)", () => {
    const intent = detectEmailJobIntent({
      direction: EmailDirection.OUTGOING,
      fromName: "Arya",
      fromAddress: "arya@example.com",
      toAddress: "jobs@anthropic.com",
      subject: "Application for Software Engineer",
      body: "Hi team, attached my resume for the Software Engineer role.",
    });

    expect(intent?.action).toBe("applied");
    expect(intent?.status).toBe(ApplicationStatus.SENT);
    expect(intent?.company).toBe("Anthropic");
  });

  it("ignores mass job-alert newsletters", () => {
    const intent = detectEmailJobIntent({
      direction: EmailDirection.INCOMING,
      fromName: "LinkedIn Job Alerts",
      fromAddress: "jobalerts-noreply@linkedin.com",
      subject: "15 new jobs for you in Bengaluru",
      body: "Recommended jobs matching your profile. Unsubscribe anytime.",
      kind: ReplyKind.OTHER,
    });

    expect(intent).toBeNull();
  });
});

describe("parseAutoAddedSource", () => {
  it("parses bookmark, email, and chrome-tab auto markers", () => {
    expect(parseAutoAddedSource("auto:bookmark:123")?.label).toBe("Auto-added · X Bookmark");
    expect(parseAutoAddedSource("auto:email:thread:abc")?.label).toBe("Auto-added · Gmail");
    expect(parseAutoAddedSource("auto:chrome-tab:xyz")?.label).toBe("Auto-added · Chrome Tab");
    expect(parseAutoAddedSource("extract-posting@1")).toBeNull();
  });
});
