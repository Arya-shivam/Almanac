import { describe, expect, it } from "vitest";

import { isBounceNotification } from "./bounce";

describe("isBounceNotification", () => {
  it("detects mailer-daemon and postmaster NDRs", () => {
    expect(
      isBounceNotification({
        fromAddress: "mailer-daemon@googlemail.com",
        fromName: "Mail Delivery Subsystem",
        subject: "Delivery Status Notification (Failure)",
        body: "Address not found. Your message wasn't delivered to jane@deadcompany.io.",
      }),
    ).toBe(true);
    expect(
      isBounceNotification({
        fromAddress: "postmaster@company.com",
        fromName: "Postmaster",
        subject: "Undeliverable: Application",
        body: "550 5.1.1 User unknown",
      }),
    ).toBe(true);
  });

  it("detects SMTP 550 bounce bodies even from custom relay addresses", () => {
    expect(
      isBounceNotification({
        fromAddress: "bounce@mailrelay.example",
        fromName: "Mail Relay",
        subject: "Returned mail: see transcript",
        body: "Recipient address rejected: 550 5.1.1 The email account that you tried to reach does not exist.",
      }),
    ).toBe(true);
  });

  it("does not flag normal human replies mentioning delivery or address casually", () => {
    expect(
      isBounceNotification({
        fromAddress: "founder@acme.ai",
        fromName: "Alex Rivera",
        subject: "Re: Application: Software Engineer",
        body: "Thanks for reaching out! We care a lot about fast delivery and would love to send our office address for an interview.",
      }),
    ).toBe(false);
  });
});
