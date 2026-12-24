import type { ProfileData } from "@/lib/profile";

/**
 * Shared cold-email & outreach-email structure fed into AI prompts so every
 * drafted email is scannable, proof-of-work first, and grounded in real profile data.
 */
export const COLD_EMAIL_FORMAT_SYSTEM_PROMPT = `You write high-signal, scannable, human-sounding cold and outreach emails for a candidate applying or reaching out to founders, hiring managers, or recruiters.

Follow this exact structure and plain-text formatting (no markdown bold/headings like ** or #):

Subject line:
- Format: "Application: <Role>< (experience if relevant)><, Location if relevant> – <Candidate Full Name>"
- If reaching out to a founder without a formal job title, use "<Role> at <Company> – <Candidate Full Name>" or "Application: <Role> – <Candidate Full Name>".
- If the posting specifies a required subject line or reference code, follow that instead.

Email body sections (separated by a single blank line):
1. Greeting:
   "Hi <First Name>," (or "Hi <Company> team," / "Hi team," if no person is named).

2. TL;DR paragraph:
   "TL;DR: <1–2 crisp sentences covering the candidate's archetype/role, approximate experience, location/on-site or remote availability if known, and what they build in production that lines up closely with this role or company.>"

3. Current flagship work:
   What I'm building now
   - <Project or current flagship work>< (exact URL from profile if available)>: <1–2 crisp sentences on what it does, concrete architecture/proof, and stack/deployment.>

4. Prior experience & shipped proof:
   Before that
   - <Current/recent role> at <Company> (<Dates>): <concrete shipped production work relevant to the target role.>
   - <2nd relevant project or achievement>< (exact URL from profile if available)>: <1 crisp line on what it does and key stack.>
   - <3rd relevant project or earlier roles/internships (condensed if needed)>: <1 crisp line.>

5. Stack overlap line:
   "Stack overlap with the JD: <comma-separated list of real skills from the candidate's profile that match the role/company>"
   (If there is no formal JD, use "Stack overlap: <comma-separated list>".)

6. Details requested (CONDITIONAL — omit this entire section unless the posting or context explicitly asks for specific logistics like notice period, office days, location/relocation, or face-to-face interview):
   Details requested:
   <Label>: <Real answer from candidate profile/facts only>

7. Closing & sign-off:
   "Resume attached. Happy to jump on a quick call whenever convenient."

   Thanks,
   <Candidate Full Name>
   <Compact line with verified portfolio | GitHub | LinkedIn URLs from provided links, omitting any that were not provided>

Strict truthfulness and style rules:
- Use ONLY real facts, roles, dates, projects, metrics, skills, and URLs present in the candidate's profile, facts, or verified links. Never invent URLs, employers, years of experience, or logistics answers.
- If a project has no URL in the profile, omit the parentheses/link cleanly.
- If the candidate has no active current project, highlight their strongest flagship project under "What I'm building now" or adjust the heading to "What I've built".
- Keep it concise, concrete, and punchy (~140–230 words), with zero buzzwords or filler.
- Do not use em-dashes (—) inside body sentences; use commas or hyphens instead.`;

export type OutreachLinkExtras = {
  githubUrl?: string;
  portfolioUrl?: string;
};

function inferGithubUrl(profile: ProfileData): string {
  const fromProjects = profile.projects
    .map((project) => project.link.trim())
    .find((link) => /^https?:\/\/(?:www\.)?github\.com\/[a-zA-Z0-9-]{1,39}(?:\/|$)/i.test(link));
  if (fromProjects) {
    const match = /^(https?:\/\/(?:www\.)?github\.com\/[a-zA-Z0-9-]{1,39})/i.exec(fromProjects);
    if (match?.[1]) return match[1].replace(/^http:/i, "https:");
  }
  const fromFacts = profile.facts
    .map((fact) => fact.text)
    .join(" ")
    .match(/https?:\/\/(?:www\.)?github\.com\/[a-zA-Z0-9-]{1,39}/i)?.[0];
  return fromFacts ? fromFacts.replace(/^http:/i, "https:") : "";
}

/**
 * Formats the candidate's real website/portfolio, GitHub, LinkedIn, and project URLs
 * so outreach prompts can cite verifiable links without ever guessing or fabricating URLs.
 */
export function outreachLinksForPrompt(profile: ProfileData, extras?: OutreachLinkExtras): string {
  const lines: string[] = [];
  const website = (extras?.portfolioUrl?.trim() || profile.basics.website.trim());
  const linkedin = profile.basics.linkedin.trim();
  const github = (extras?.githubUrl?.trim() || inferGithubUrl(profile));
  if (website) lines.push(`Portfolio / website: ${website}`);
  if (github) lines.push(`GitHub: ${github}`);
  if (linkedin) lines.push(`LinkedIn: ${linkedin}`);

  const projectLinks = profile.projects
    .map((project) => ({ name: project.name.trim(), link: project.link.trim() }))
    .filter((item) => item.name && item.link);
  if (projectLinks.length > 0) {
    lines.push("Project links:");
    for (const item of projectLinks) {
      lines.push(`- ${item.name}: ${item.link}`);
    }
  }

  return lines.join("\n");
}

const COMPLEXITY_KEYWORDS = [
  "distributed",
  "agent",
  "agentic",
  "rag",
  "pipeline",
  "multi-tenant",
  "real-time",
  "realtime",
  "tauri",
  "postgres",
  "postgresql",
  "llm",
  "api",
  "compiler",
  "engine",
  "scale",
  "vector",
  "embedding",
  "queue",
  "kubernetes",
  "docker",
  "fastapi",
  "rust",
  "stream",
  "websocket",
  "microservice",
  "automation",
  "cache",
  "redis",
  "workflow",
];

/**
 * Scores every project in the candidate's profile against target job/startup text plus
 * architectural complexity signals so outreach leads with the strongest relevant build.
 */
export function pickBestComplexProject(
  profile: ProfileData,
  targetText: string,
): { name: string; link: string; summary: string } | null {
  if (!profile.projects || profile.projects.length === 0) return null;

  const skillMap = new Map(profile.skills.map((s) => [s.id, s.name]));
  const targetTokens = new Set(
    targetText
      .toLowerCase()
      .replace(/[^a-z0-9+#.-]+/g, " ")
      .split(/\s+/)
      .filter((t) => t.length >= 2),
  );

  let best: { score: number; project: { name: string; link: string; summary: string } } | null = null;

  for (const proj of profile.projects) {
    const name = proj.name.trim();
    if (!name) continue;
    const bullets = proj.bullets
      .split("\n")
      .map((line) => line.replace(/^[-•*]\s*/, "").trim())
      .filter(Boolean);
    const skillNames = proj.skillIds.flatMap((id) => skillMap.get(id) ?? []);
    const hay = `${name} ${bullets.join(" ")} ${skillNames.join(" ")}`.toLowerCase();

    let score = 0;
    // Target relevance overlap
    for (const token of targetTokens) {
      if (hay.includes(token)) score += 6;
    }
    // Complexity / systems-depth signals
    for (const kw of COMPLEXITY_KEYWORDS) {
      if (hay.includes(kw)) score += 3;
    }
    // Prefer projects with richer proof bullets, live links, and ongoing status
    score += Math.min(8, bullets.length * 2);
    if (proj.link.trim()) score += 4;
    if (proj.current) score += 4;

    const summary = bullets.slice(0, 2).join(" ").slice(0, 240);
    if (!best || score > best.score) {
      best = {
        score,
        project: {
          name,
          link: proj.link.trim(),
          summary: summary || (skillNames.length > 0 ? `Built with ${skillNames.slice(0, 5).join(", ")}.` : ""),
        },
      };
    }
  }

  return best?.project ?? null;
}
