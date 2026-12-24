import { NextResponse } from "next/server";
import { z } from "zod";

import { getAiProvider } from "@/lib/ai";
import { isAiConfigured } from "@/lib/ai/config";
import { profileForPrompt } from "@/lib/ai/tasks/prompt-parts";
import { extensionCorsHeaders, verifyExtensionBearer } from "@/lib/extension-auth";
import { loadDripConfig } from "@/lib/outreach/drip-engine";
import { outreachLinksForPrompt, pickBestComplexProject } from "@/lib/outreach/email-format";
import { prisma } from "@/lib/prisma";
import { loadProfile } from "@/lib/profile-data";

const bodySchema = z.object({
  question: z.string().trim().min(1).max(1_000),
  company: z.string().trim().max(200).optional().default(""),
  role: z.string().trim().max(200).optional().default(""),
  pageContext: z.string().trim().max(4_000).optional().default(""),
});

const answerSchema = z.object({
  answer: z.string(),
});

export function OPTIONS(request: Request) {
  return new NextResponse(null, {
    status: 204,
    headers: extensionCorsHeaders(request.headers.get("origin")),
  });
}

export async function POST(request: Request) {
  const headers = extensionCorsHeaders(request.headers.get("origin"));
  const ok = await verifyExtensionBearer(request.headers.get("authorization"));
  if (!ok) {
    return NextResponse.json({ ok: false, error: "Invalid or missing Almanac pairing token." }, { status: 401, headers });
  }

  let parsedBody: z.infer<typeof bodySchema>;
  try {
    parsedBody = bodySchema.parse(await request.json());
  } catch {
    return NextResponse.json({ ok: false, error: "Provide a valid question payload." }, { status: 400, headers });
  }

  const [profile, dripConfig, ghAccount, aiReady] = await Promise.all([
    loadProfile(),
    loadDripConfig(),
    prisma.gitHubAccount.findFirst({ orderBy: { createdAt: "asc" }, select: { username: true } }).catch(() => null),
    isAiConfigured(),
  ]);

  const githubUrl = dripConfig.githubUrl || (ghAccount?.username ? `https://github.com/${ghAccount.username}` : "");
  const portfolioUrl = dripConfig.portfolioUrl || profile.basics.website.trim();
  const contextText = [parsedBody.company, parsedBody.role, parsedBody.question, parsedBody.pageContext]
    .filter(Boolean)
    .join(" ");
  const bestProject = pickBestComplexProject(profile, contextText);

  if (aiReady) {
    try {
      const provider = await getAiProvider();
      const linksBlock = outreachLinksForPrompt(profile, { githubUrl, portfolioUrl });
      const res = await provider.complete({
        system:
          "You answer job application form questions for a candidate. Write concise, authentic, first-person plain text (60-140 words, no markdown bold/headings, no em-dashes). Use ONLY real facts, projects, roles, skills, and URLs present in the candidate's profile and verified links. Never invent metrics, employers, or visa/salary answers if unknown.",
        messages: [
          {
            role: "user",
            content: [
              `Application question: ${parsedBody.question}`,
              parsedBody.company && `Company: ${parsedBody.company}`,
              parsedBody.role && `Role: ${parsedBody.role}`,
              bestProject &&
                `Best matching complex build: ${bestProject.name}${bestProject.link ? ` (${bestProject.link})` : ""} — ${bestProject.summary}`,
              parsedBody.pageContext && `Job page context:\n${parsedBody.pageContext.slice(0, 2000)}`,
              `Candidate profile:\n${profileForPrompt(profile)}`,
              linksBlock && `Verified links:\n${linksBlock}`,
            ]
              .filter(Boolean)
              .join("\n\n"),
          },
        ],
        schema: answerSchema,
        schemaName: "application_form_answer",
        creativity: "BALANCED",
        effort: "low",
      });
      if (res.answer.trim()) {
        return NextResponse.json({ ok: true, answer: res.answer.trim(), usedAi: true }, { headers });
      }
    } catch {
      // Fall back to deterministic answer below
    }
  }

  const target = [parsedBody.role, parsedBody.company ? `at ${parsedBody.company}` : ""].filter(Boolean).join(" ") || "this role";
  const skills = profile.skills.map((s) => s.name).filter(Boolean).slice(0, 6).join(", ");
  const fallback = [
    `I'm excited about ${target} because it aligns closely with the production systems I've been building.`,
    bestProject
      ? `Most recently, I worked on ${bestProject.name}${bestProject.link ? ` (${bestProject.link})` : ""}: ${bestProject.summary}`
      : profile.basics.summary.trim().slice(0, 220),
    skills ? `My core stack includes ${skills}.` : "",
    portfolioUrl ? `More work: ${portfolioUrl}` : "",
  ]
    .filter(Boolean)
    .join(" ");

  return NextResponse.json({ ok: true, answer: fallback, usedAi: false }, { headers });
}
