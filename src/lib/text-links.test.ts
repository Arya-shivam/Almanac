import { describe, expect, it } from "vitest";

import { extractAllEmails, extractAllUrls, tokenizeLinksAndEmails } from "./text-links";

describe("text-links multi-email and multi-link extraction", () => {
  it("extracts multiple unique URLs and emails without trailing punctuation", () => {
    const post =
      "We're hiring! Apply at https://jobs.ashbyhq.com/acme/backend, or https://acme.dev/careers. Email founder@acme.dev or recruiting@acme.dev (ignore logo@2x.png).";
    expect(extractAllUrls(post)).toEqual([
      "https://jobs.ashbyhq.com/acme/backend",
      "https://acme.dev/careers",
    ]);
    expect(extractAllEmails(post)).toEqual([
      "founder@acme.dev",
      "recruiting@acme.dev",
    ]);
  });

  it("tokenizes URLs and emails into clickable segments while preserving plain text", () => {
    const tokens = tokenizeLinksAndEmails("Send CV to hr@acme.dev or visit https://acme.dev/jobs!");
    expect(tokens).toEqual([
      { kind: "text", value: "Send CV to " },
      { kind: "email", value: "hr@acme.dev", href: "mailto:hr@acme.dev" },
      { kind: "text", value: " or visit " },
      { kind: "url", value: "https://acme.dev/jobs", href: "https://acme.dev/jobs" },
      { kind: "text", value: "!" },
    ]);
  });
});
