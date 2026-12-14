import "server-only";

import { z } from "zod";

import { getAiProvider } from "@/lib/ai";
import { isAiConfigured } from "@/lib/ai/config";
import { logServerError } from "@/lib/log";
import { prisma } from "@/lib/prisma";

export type BookmarkCategory = "job" | "repo" | "article" | "tutorial" | "tool" | "idea" | "other";

export type ClassifiedBookmark = {
  category: BookmarkCategory;
  summary: string;
  actionHint: string;
};

const JOB_RE =
  /\b(we(?:'re| are) hiring|is hiring|hiring\s+(?:a|an|for|engineers?|developers?|interns?|designers?)|open roles?|apply (?:here|now|at)|send your resume|dm (?:me|us) (?:your )?(?:resume|cv)|job opening|referrals? for|looking for (?:a |an )?(?:founding|senior|staff|backend|frontend|full[- ]?stack|software|ai|ml|devops|product)\s+(?:engineer|developer|designer|intern))\b/i;

const REPO_RE =
  /(github\.com\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+|\bopen[- ]?source(?:d)?\b|\bgithub repo\b|\bmit license\b|\bapache[- ]?2\b|\bstar(?:red)? (?:on|this) github\b|\bself[- ]?host(?:ed|able)\b)/i;

const TOOL_RE =
  /\b(launched|introducing|built a tool|ai tool|cli tool|chrome extension|vscode extension|mcp server|framework|library|sdk|playground|free tool|web app|saas|platform|api|plugin|shadcn|lucide|component library|ui library)\b/i;

const TUTORIAL_RE =
  /\b(roadmap|tutorial|guide|how to|step[- ]?by[- ]?step|cheatsheet|cheat sheet|course|crash course|masterclass|system design|interview prep|dsa|leetcode|learn\s+(?:rust|go|golang|kubernetes|docker|typescript|react|next\.?js|ai|agents?|devops|linux)|deep dive|walkthrough|prompt engineering)\b/i;

const ARTICLE_RE =
  /\b(essay|blog post|article|paper|arxiv\.org|substack\.com|medium\.com|engineering blog|postmortem|case study|benchmark|research|whitepaper|thread\s*🧵|1\/\d+)\b/i;

const IDEA_RE =
  /\b(startup idea|app idea|build an app|someone should build|idea:|weekend project|side project|indie hacker|micro[- ]?saas|mvp|product idea)\b/i;

function compactSummary(text: string): string {
  const cleaned = text
    .replace(/https?:\/\/\S+/g, "")
    .replace(/\s+/g, " ")
    .trim();
  if (!cleaned) return "Saved X bookmark";
  return cleaned.length > 135 ? `${cleaned.slice(0, 132)}…` : cleaned;
}

/** Deterministic fast classifier so all bookmarks categorize cleanly even when AI/Jev is offline. */
export function classifyBookmarkHeuristically(text: string): ClassifiedBookmark {
  const summary = compactSummary(text);

  if (JOB_RE.test(text)) {
    return {
      category: "job",
      summary,
      actionHint: "Auto-route to Jobs Pipeline",
    };
  }
  if (REPO_RE.test(text)) {
    return {
      category: "repo",
      summary,
      actionHint: "Add to Tools & Repos Arsenal",
    };
  }
  if (TUTORIAL_RE.test(text)) {
    return {
      category: "tutorial",
      summary,
      actionHint: "Queue in Learning",
    };
  }
  if (IDEA_RE.test(text)) {
    return {
      category: "idea",
      summary,
      actionHint: "Save to Weekend Ideas",
    };
  }
  if (TOOL_RE.test(text)) {
    return {
      category: "tool",
      summary,
      actionHint: "Add to Tools & Repos Arsenal",
    };
  }
  if (ARTICLE_RE.test(text)) {
    return {
      category: "article",
      summary,
      actionHint: "Read in Learning Queue",
    };
  }
  return {
    category: "other",
    summary,
    actionHint: "",
  };
}

const aiBatchSchema = z.object({
  items: z.array(
    z.object({
      id: z.string(),
      category: z.enum(["job", "repo", "article", "tutorial", "tool", "idea", "other"]),
      summary: z.string(),
      actionHint: z.string(),
    }),
  ),
});

/**
 * Quiet background batch classifier for older uncategorized X bookmarks (`category === ""`).
 * Processes up to `batchSize` bookmarks per automation tick so large backlogs classify smoothly
 * without stalling sync or hitting rate limits.
 */
export async function backfillUncategorizedBookmarks({
  batchSize = 40,
}: {
  batchSize?: number;
} = {}): Promise<{ classified: number; remaining: number; jobsFound: number; toolsOrReposFound: number }> {
  const uncategorized = await prisma.xBookmark.findMany({
    where: { OR: [{ category: "" }, { category: "uncategorized" }] },
    orderBy: [{ bookmarkedAt: "desc" }, { createdAt: "desc" }],
    take: batchSize,
    select: { id: true, authorHandle: true, text: true, summary: true },
  });

  if (uncategorized.length === 0) {
    return { classified: 0, remaining: 0, jobsFound: 0, toolsOrReposFound: 0 };
  }

  // First classify deterministically so every row has a reliable result
  const results = new Map<string, ClassifiedBookmark>();
  for (const row of uncategorized) {
    results.set(row.id, classifyBookmarkHeuristically(row.text));
  }

  // Optionally upgrade ambiguous `other` rows in a single small AI batch if AI is configured
  const ambiguous = uncategorized.filter((r) => results.get(r.id)?.category === "other").slice(0, 18);
  if (ambiguous.length > 0 && (await isAiConfigured().catch(() => false))) {
    try {
      const provider = await getAiProvider();
      const response = await provider.complete({
        system:
          "Classify each X/Twitter bookmark into one of: job, repo, tool, tutorial, article, idea, other. Write a concise 1-sentence summary (<=120 chars) and short actionHint.",
        messages: [
          {
            role: "user",
            content: ambiguous
              .map((b) => `ID: ${b.id}\nAuthor: ${b.authorHandle}\nText: ${b.text.slice(0, 360)}`)
              .join("\n---\n"),
          },
        ],
        schema: aiBatchSchema,
        schemaName: "backfill_bookmarks_batch",
        creativity: "FAITHFUL",
        effort: "low",
      });
      for (const item of response.items) {
        if (results.has(item.id)) {
          results.set(item.id, {
            category: item.category,
            summary: item.summary.trim() || results.get(item.id)!.summary,
            actionHint: item.actionHint.trim(),
          });
        }
      }
    } catch (err) {
      logServerError("automation bookmark backfill ai", err);
    }
  }

  let jobsFound = 0;
  let toolsOrReposFound = 0;

  await prisma.$transaction(
    uncategorized.map((row) => {
      const classified = results.get(row.id)!;
      if (classified.category === "job") jobsFound++;
      if (classified.category === "tool" || classified.category === "repo" || classified.category === "idea") {
        toolsOrReposFound++;
      }
      return prisma.xBookmark.update({
        where: { id: row.id },
        data: {
          category: classified.category,
          summary: row.summary?.trim() ? row.summary : classified.summary,
          actionHint: classified.actionHint,
        },
      });
    }),
  );

  const remaining = await prisma.xBookmark.count({
    where: { OR: [{ category: "" }, { category: "uncategorized" }] },
  });

  return {
    classified: uncategorized.length,
    remaining,
    jobsFound,
    toolsOrReposFound,
  };
}
