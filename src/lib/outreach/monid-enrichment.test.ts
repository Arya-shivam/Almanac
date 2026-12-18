import { describe, expect, it } from "vitest";

import { parseLinkedInFounderResults } from "./monid-enrichment";

describe("parseLinkedInFounderResults", () => {
  it("extracts founder LinkedIn /in/ profiles and filters out company pages and unrelated hits", () => {
    const output = {
      results: [
        {
          url: "https://www.linkedin.com/in/alex-rivera-acme/",
          title: "Alex Rivera - Co-Founder & CTO at Acme AI | LinkedIn",
          description: "Building agentic infrastructure at Acme AI. Reach me at alex@acme.ai",
        },
        {
          url: "https://www.linkedin.com/company/acme-ai/",
          title: "Acme AI | LinkedIn",
          description: "Company page — should be ignored",
        },
        {
          url: "https://in.linkedin.com/in/priya-sharma-founder",
          title: "Priya Sharma – Founder & CEO – Acme AI | LinkedIn",
          description: "Founder at Acme AI (YC W26).",
        },
      ],
    };

    const profiles = parseLinkedInFounderResults(output, "Acme AI");
    expect(profiles).toHaveLength(2);
    expect(profiles[0]).toMatchObject({
      name: "Alex Rivera",
      title: "Co-Founder & CTO at Acme AI",
      linkedinUrl: "https://www.linkedin.com/in/alex-rivera-acme",
    });
    expect(profiles[1]).toMatchObject({
      name: "Priya Sharma",
      linkedinUrl: "https://www.linkedin.com/in/priya-sharma-founder",
    });
  });
});
