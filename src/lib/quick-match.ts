/**
 * Fast, deterministic profile-to-application match scorer used whenever an
 * application (e.g. auto-added from Gmail, X Bookmarks, or Wide Search) does
 * not yet have a full AI-tailored `Application.match` JSON stored.
 */

const TECH_TERMS = [
  "typescript", "javascript", "react", "next.js", "nextjs", "node.js", "nodejs",
  "python", "go", "golang", "rust", "java", "spring", "c++", "sql", "postgresql",
  "postgres", "mongodb", "redis", "docker", "kubernetes", "k8s", "aws", "gcp",
  "azure", "linux", "devops", "ci/cd", "terraform", "graphql", "rest", "api",
  "ai", "llm", "ml", "machine learning", "rag", "agents", "agentic", "nlp",
  "tailwind", "html", "css", "git", "microservices", "distributed", "system design",
  "frontend", "backend", "full-stack", "fullstack", "full stack", "software engineer",
  "sde", "swe", "cloud", "sre", "platform", "infrastructure", "fastapi", "django",
  "prisma", "graphql", "kafka", "elasticsearch", "three.js", "webgl", "tauri",
] as const;

const ENGINEERING_ROLE_RE =
  /\b(software|engineer|developer|sde|swe|full[- ]?stack|back[- ]?end|front[- ]?end|devops|sre|platform|cloud|ai|ml|data|systems|founding|intern(?:ship)?|associate|tech|product engineer)\b/i;

const NON_ENG_ROLE_RE =
  /\b(account executive|sales|recruiter|hr|human resources|marketing|finance|accountant|legal|counsel|customer support|operations manager)\b/i;

function normalizeSkill(raw: string): string {
  return raw.trim().toLowerCase();
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function containsTerm(haystack: string, term: string): boolean {
  if (term.length <= 2) {
    return new RegExp(`(?:^|[^a-z0-9])${escapeRegExp(term)}(?:$|[^a-z0-9])`, "i").test(haystack);
  }
  return haystack.includes(term);
}

/**
 * Computes a concise `{ hit, total }` profile fit score (matching the AI match
 * pill format on `/applications`, e.g. `4/5` or `5/7`).
 * Returns `null` only if the application has virtually no text at all.
 */
export function computeQuickApplicationMatch(input: {
  role: string;
  company: string;
  postingText: string;
  profileSkills: readonly string[];
  profileRoles?: readonly string[];
  profileHeadline?: string;
}): { hit: number; total: number } | null {
  const role = input.role.trim();
  const text = `${role}\n${input.company}\n${input.postingText.slice(0, 4000)}`.trim();
  if (text.length < 4) return null;

  const hay = text.toLowerCase();
  const profileSkillSet = new Set(input.profileSkills.map(normalizeSkill).filter((s) => s.length >= 2));
  const profileContext = [
    ...input.profileSkills,
    ...(input.profileRoles ?? []),
    input.profileHeadline ?? "",
  ]
    .join(" ")
    .toLowerCase();

  // 1. Find concrete technical requirements mentioned in the role/posting
  const mentionedRequirements: string[] = [];
  const seen = new Set<string>();
  for (const term of TECH_TERMS) {
    if (containsTerm(hay, term) && !seen.has(term)) {
      seen.add(term);
      mentionedRequirements.push(term);
    }
  }
  // Also check any custom profile skills explicitly mentioned in the posting
  for (const skill of profileSkillSet) {
    if (skill.length >= 3 && containsTerm(hay, skill) && !seen.has(skill)) {
      seen.add(skill);
      mentionedRequirements.push(skill);
    }
  }

  // Case A: Rich posting with explicit tech requirements (>= 2 signals)
  if (mentionedRequirements.length >= 2) {
    const capped = mentionedRequirements.slice(0, 8);
    let hits = 0;
    for (const req of capped) {
      if (profileSkillSet.has(req) || containsTerm(profileContext, req)) {
        hits++;
      }
    }
    // Always count role-track alignment as 1 extra requirement when engineering-aligned
    const engRole = ENGINEERING_ROLE_RE.test(role) && !NON_ENG_ROLE_RE.test(role);
    const profileIsEng =
      profileSkillSet.size > 0 || ENGINEERING_ROLE_RE.test(profileContext);
    if (engRole && profileIsEng) {
      return { hit: hits + 1, total: capped.length + 1 };
    }
    return { hit: hits, total: capped.length };
  }

  // Case B: Short Gmail/bookmark lead (e.g. "Associate Software Engineer — Duck Creek", "AI Engineer role")
  const total = 4;
  let hit = 0;
  const isEngRole = ENGINEERING_ROLE_RE.test(`${role} ${hay}`) && !NON_ENG_ROLE_RE.test(role);
  const profileIsEng = profileSkillSet.size > 0 || ENGINEERING_ROLE_RE.test(profileContext);

  if (isEngRole && profileIsEng) hit += 2;
  if (mentionedRequirements.length === 1) {
    const only = mentionedRequirements[0]!;
    if (profileSkillSet.has(only) || containsTerm(profileContext, only)) hit += 1;
  }
  // Check role keyword overlap against profile roles/headline
  const roleWords = role
    .toLowerCase()
    .split(/[^a-z0-9+#]+/)
    .filter((w) => w.length >= 3 && !/^(role|our|for|the|and|with|hiring|we|are|multiple)$/.test(w));
  if (roleWords.some((w) => profileContext.includes(w))) {
    hit += 1;
  }

  return { hit: Math.min(total, hit), total };
}
