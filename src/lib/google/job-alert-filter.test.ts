import { describe, expect, it } from "vitest";

import { isJobAlertOrPromoEmail } from "./job-alert-filter";

describe("isJobAlertOrPromoEmail", () => {
  it("blocks job-board alert digests and promotional hiring blasts", () => {
    expect(
      isJobAlertOrPromoEmail({
        fromName: "LinkedIn Job Alerts",
        fromAddress: "jobalerts-noreply@linkedin.com",
        subject: "“Software Engineer”: 18 new jobs in Bengaluru",
        body: "See all jobs matching your profile. Unsubscribe from job alerts.",
      }),
    ).toBe(true);

    expect(
      isJobAlertOrPromoEmail({
        fromName: "Naukri",
        fromAddress: "alerts@naukri.com",
        subject: "Top jobs matching your profile — Apply now!",
        body: "Recommended jobs for you based on your search.",
      }),
    ).toBe(true);

    expect(
      isJobAlertOrPromoEmail({
        fromName: "Indeed",
        fromAddress: "donotreply@jobalert.indeed.com",
        subject: "Backend Engineer at Foo and 12 new openings",
        body: "View all 12 jobs",
      }),
    ).toBe(true);

    expect(
      isJobAlertOrPromoEmail({
        fromName: "Glassdoor",
        fromAddress: "noreply@glassdoor.com",
        subject: "Companies hiring near you — be an early applicant",
        body: "Apply now to these roles.",
      }),
    ).toBe(true);
  });

  it("never drops real application confirmations, saved drafts, or interview invites", () => {
    expect(
      isJobAlertOrPromoEmail({
        fromName: "Uber Talent",
        fromAddress: "no-reply@uber.com",
        subject: "Continue your application for the Applications Developer I role at Uber",
        body: "We saved a draft of your job application for the Applications Developer I role.",
      }),
    ).toBe(false);

    expect(
      isJobAlertOrPromoEmail({
        fromName: "Stripe Recruiting",
        fromAddress: "recruiting@stripe.com",
        subject: "Interview invitation: Backend Engineer at Stripe",
        body: "We'd love to invite you to interview next week.",
      }),
    ).toBe(false);

    expect(
      isJobAlertOrPromoEmail({
        fromName: "LinkedIn",
        fromAddress: "jobs-noreply@linkedin.com",
        subject: "Thank you for applying to Software Engineer at Linear",
        body: "Your application was sent to Linear.",
      }),
    ).toBe(false);
  });
});
