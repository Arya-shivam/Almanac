import { describe, expect, it } from "vitest";

import {
  detectMxProvider,
  extractDomain,
  extractFoundersFromHtml,
  generateFounderEmailPatterns,
  parseFundingRss,
  parseProductHuntAtom,
  scoreFounderLead,
} from "./founder-radar";

describe("founder-radar pure helpers", () => {
  it("extracts clean company domains while filtering out consumer & aggregator hosts", () => {
    expect(extractDomain("https://www.acme.ai/about")).toBe("acme.ai");
    expect(extractDomain("orbital.dev")).toBe("orbital.dev");
    expect(extractDomain("https://github.com/acme")).toBe("");
    expect(extractDomain("https://ycombinator.com/companies/acme")).toBe("");
  });

  it("generates ranked startup founder email patterns from a full name and domain", () => {
    expect(generateFounderEmailPatterns("Alex Rivera", "acme.ai")).toEqual([
      "alex@acme.ai",
      "alex.rivera@acme.ai",
      "arivera@acme.ai",
      "founders@acme.ai",
    ]);
    expect(generateFounderEmailPatterns("", "acme.ai")).toEqual(["founders@acme.ai"]);
  });

  it("detects common MX providers accurately", () => {
    expect(detectMxProvider([{ exchange: "aspmx.l.google.com", priority: 1 }])).toBe("Google Workspace");
    expect(detectMxProvider([{ exchange: "acme-ai.mail.protection.outlook.com", priority: 10 }])).toBe("Microsoft 365");
    expect(detectMxProvider([])).toBeNull();
  });

  it("parses Product Hunt Atom entries into founder launch leads", () => {
    const atom = `
      <feed>
        <entry>
          <title>VectorDB Studio</title>
          <link href="https://www.producthunt.com/posts/vectordb-studio" />
          <published>2026-12-18T08:00:00Z</published>
          <author><name>Maya Lin</name></author>
          <content type="html">&lt;p&gt;Visual debugger for RAG embeddings. Visit &lt;a href="https://vectordb.studio"&gt;site&lt;/a&gt; or email maya@vectordb.studio&lt;/p&gt;</content>
        </entry>
      </feed>
    `;
    const leads = parseProductHuntAtom(atom);
    expect(leads).toHaveLength(1);
    expect(leads[0]).toMatchObject({
      company: "VectorDB Studio",
      website: "https://vectordb.studio",
      founderName: "Maya Lin",
      explicitEmails: ["maya@vectordb.studio"],
    });
  });

  it("parses startup funding RSS headlines and ignores non-funding news", () => {
    const rss = `
      <rss><channel>
        <item>
          <title>OrbitFlow raises $6M Seed round to automate DevOps deployments</title>
          <link>https://techcrunch.com/2026/12/18/orbitflow-seed</link>
          <pubDate>Fri, 18 Dec 2026 09:00:00 GMT</pubDate>
          <description>Bengaluru-based OrbitFlow announced $6M in seed funding.</description>
        </item>
        <item>
          <title>How to cook pasta faster at home</title>
          <link>https://techcrunch.com/2026/12/18/pasta</link>
          <description>Not a funding round.</description>
        </item>
      </channel></rss>
    `;
    const leads = parseFundingRss(rss, "TechCrunch");
    expect(leads).toHaveLength(1);
    expect(leads[0]).toMatchObject({
      company: "OrbitFlow",
      location: "India",
      stage: "Seed · TechCrunch",
    });
  });

  it("extracts founders from JSON-LD and HTML bio text", () => {
    const html = `
      <script type="application/ld+json">
        {"@type":"Organization","founder":{"@type":"Person","name":"Priya Nair","jobTitle":"Co-Founder & CTO"}}
      </script>
      <div>Rohan Mehta, Co-Founder &amp; CEO</div>
    `;
    expect(extractFoundersFromHtml(html)).toEqual([
      { name: "Priya Nair", title: "Co-Founder & CTO" },
      { name: "Rohan Mehta", title: "Co-Founder & CEO" },
    ]);
  });

  it("scores startup leads against profile skills and picks the most relevant proof-of-work project", () => {
    const res = scoreFounderLead(
      {
        company: "AgentGrid",
        oneLiner: "TypeScript & Next.js platform for AI coding agents on PostgreSQL",
        hook: "YC W26 startup actively hiring",
        tags: ["AI", "DevTools"],
        stage: "YC W26",
        remote: true,
        location: "Remote",
        explicitEmails: ["founders@agentgrid.dev"],
      },
      {
        skills: ["TypeScript", "Next.js", "PostgreSQL", "AI", "Docker"],
        roles: ["Software Engineer"],
        projects: [
          { name: "Almanac", bullets: "Built a Next.js + PostgreSQL AI career agent desktop app" },
          { name: "Chess Bot", bullets: "Wrote a minimax chess engine in C" },
        ],
        experiences: [],
      },
    );

    expect(res.score).toBeGreaterThanOrEqual(85);
    expect(res.matchedSkills).toEqual(expect.arrayContaining(["TypeScript", "Next.js", "PostgreSQL", "AI"]));
    expect(res.proofOfWork).toContain("Almanac");
  });
});
