"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { ApplicationOrigin, ApplicationStatus, FunnelStage } from "@/generated/prisma/enums";
import { ActionError, action } from "@/lib/action";
import { getAiProvider } from "@/lib/ai";
import { isAiConfigured } from "@/lib/ai/config";
import { profileForPrompt } from "@/lib/ai/tasks/prompt-parts";
import { GoogleError } from "@/lib/google/errors";
import { sendColdEmailFollowUp } from "@/lib/google/send";
import { outreachLinksForPrompt } from "@/lib/outreach/email-format";
import {
  discoverFounderContactFree,
  FOUNDER_RADAR_SOURCES,
  scanFounderRadar,
  type FounderRadarSource,
} from "@/lib/outreach/founder-radar";
import {
  enrichFounderViaMonid,
  MONID_FOUNDER_MAX_COST_USD,
  quoteMonidFounderLookup,
} from "@/lib/outreach/monid-enrichment";
import { prisma } from "@/lib/prisma";
import { loadProfile } from "@/lib/profile-data";

const SOURCE_IDS = FOUNDER_RADAR_SOURCES.map((s) => s.id) as [FounderRadarSource, ...FounderRadarSource[]];

export const scanFounderRadarAction = action(
  z.strictObject({
    sources: z.array(z.enum(SOURCE_IDS)).min(1).optional(),
    query: z.string().trim().max(150).optional(),
    limit: z.number().int().min(10).max(80).optional(),
  }),
  async (input) => {
    return await scanFounderRadar(input);
  },
);

export const enrichFounderFreeAction = action(
  z.strictObject({
    company: z.string().trim().min(1).max(150),
    website: z.string().trim().max(500).default(""),
    founderName: z.string().trim().max(150).optional(),
    sourceText: z.string().trim().max(4_000).optional(),
  }),
  async (input, { toast }) => {
    const result = await discoverFounderContactFree(input);
    if (result.contacts.length > 0) {
      toast(`Found ${result.contacts.length} contact option${result.contacts.length === 1 ? "" : "s"} for ${input.company}.`);
    } else {
      toast(`No free public email found for ${input.company} — try Monid Lookup.`);
    }
    return result;
  },
);

export const quoteMonidFounderAction = action(
  z.strictObject({
    company: z.string().trim().min(1).max(150),
    website: z.string().trim().max(500).optional(),
  }),
  async (input) => {
    return await quoteMonidFounderLookup(input);
  },
);

export const enrichFounderMonidAction = action(
  z.strictObject({
    company: z.string().trim().min(1).max(150),
    website: z.string().trim().max(500).optional(),
    approvedQuoteUsd: z.number().finite().nonnegative().max(MONID_FOUNDER_MAX_COST_USD),
  }),
  async (input, { toast }) => {
    const result = await enrichFounderViaMonid(input);
    toast(
      result.profiles.length > 0
        ? `Found ${result.profiles.length} LinkedIn profile${result.profiles.length === 1 ? "" : "s"}${result.contacts.length > 0 ? ` + ${result.contacts.length} email candidate${result.contacts.length === 1 ? "" : "s"}` : ""} for ${input.company}.`
        : `No LinkedIn founder profile matched ${input.company}.`,
    );
    return result;
  },
);

const linkedInDraftSchema = z.object({
  connectionNote: z.string(),
  dmMessage: z.string(),
});

export const draftLinkedInOutreachAction = action(
  z.strictObject({
    founderName: z.string().trim().min(1).max(150),
    founderTitle: z.string().trim().max(150).default(""),
    company: z.string().trim().min(1).max(150),
    hook: z.string().trim().max(500).default(""),
    proofOfWork: z.string().trim().max(500).default(""),
    matchedSkills: z.array(z.string().max(60)).max(12).default([]),
  }),
  async ({ founderName, founderTitle, company, hook, proofOfWork, matchedSkills }) => {
    const firstName = founderName.trim().split(/\s+/)[0] || founderName;
    const profile = await loadProfile();
    const myName = profile.basics.name.trim() || "a software engineer";
    const website = profile.basics.website.trim();

    if (await isAiConfigured()) {
      try {
        const provider = await getAiProvider();
        const linksBlock = outreachLinksForPrompt(profile);
        const answer = await provider.complete({
          system: `You write ultra-crisp, human, proof-of-work LinkedIn outreach messages from a software engineer to a startup founder.
Return JSON with:
1. connectionNote: STRICTLY under 285 characters total (LinkedIn's hard limit is 300). No fluff, mentions what they're building + 1 concrete proof-of-work from the candidate's profile + soft ask to connect.
2. dmMessage: 60–110 words plain text (no markdown bold). Short greeting, 1-sentence TL;DR, 1–2 concrete proof-of-work bullets with verified URLs if available, stack overlap, and a casual 10-min chat ask.
Use ONLY real facts & links from the candidate's profile. No em-dashes.`,
          messages: [
            {
              role: "user",
              content: [
                `Founder: ${founderName}${founderTitle ? ` (${founderTitle})` : ""}`,
                `Company: ${company}`,
                hook && `Hook / Launch: ${hook}`,
                proofOfWork && `Best proof-of-work: ${proofOfWork}`,
                matchedSkills.length > 0 && `Matched skills: ${matchedSkills.join(", ")}`,
                `Candidate profile:\n${profileForPrompt(profile)}`,
                linksBlock && `Verified links:\n${linksBlock}`,
              ]
                .filter(Boolean)
                .join("\n\n"),
            },
          ],
          schema: linkedInDraftSchema,
          schemaName: "linkedin_outreach_draft",
          creativity: "BALANCED",
          effort: "low",
        });

        return {
          connectionNote: answer.connectionNote.trim().slice(0, 295),
          dmMessage: answer.dmMessage.trim(),
          usedAi: true,
        };
      } catch {
        // Fall through to deterministic high-signal fallback
      }
    }

    const proofShort = proofOfWork
      ? proofOfWork.slice(0, 125).replace(/\.$/, "")
      : `building production ${matchedSkills.slice(0, 3).join("/") || "full-stack & AI"} systems`;
    const connectionNote = `Hi ${firstName} — saw ${company} and really liked what you're building. I'm ${myName} (${proofShort}). Would love to connect and share relevant work if you're adding engineers.`.slice(
      0,
      295,
    );
    const dmMessage = [
      `Hi ${firstName},`,
      "",
      `Saw ${hook ? hook.replace(/\.$/, "") : company} — looks super interesting.`,
      "",
      proofOfWork
        ? `Relevant proof: ${proofOfWork}`
        : `I build production ${matchedSkills.slice(0, 4).join(", ") || "full-stack & AI"} systems.`,
      matchedSkills.length > 0 ? `Stack overlap: ${matchedSkills.slice(0, 6).join(", ")}.` : "",
      "",
      `If you're open to adding engineers, happy to send a quick note/resume or hop on a 10-min call.`,
      "",
      `Thanks,\n${myName}${website ? `\n${website}` : ""}`,
    ]
      .filter((line, idx, arr) => !(line === "" && arr[idx - 1] === ""))
      .join("\n");

    return { connectionNote, dmMessage, usedAi: false };
  },
);

export const logLinkedInOutreachAction = action(
  z.strictObject({
    founderName: z.string().trim().min(1).max(150),
    company: z.string().trim().min(1).max(150),
    role: z.string().trim().max(150).default("Founding / Software Engineer"),
    linkedinUrl: z.string().url(),
    message: z.string().trim().max(4_000).default(""),
  }),
  async ({ founderName, company, role, linkedinUrl, message }, { toast }) => {
    const now = new Date();
    const roleLabel = role.trim() || "Founding / Software Engineer";
    const existing = await prisma.application.findFirst({
      where: {
        archivedAt: null,
        OR: [
          { postingUrl: linkedinUrl },
          {
            company: { equals: company, mode: "insensitive" },
            role: { equals: roleLabel, mode: "insensitive" },
          },
        ],
      },
      select: { id: true, status: true },
    });

    let applicationId = existing?.id ?? null;
    if (!existing) {
      const created = await prisma.application.create({
        data: {
          origin: ApplicationOrigin.MANUAL,
          awaitingReview: false,
          status: ApplicationStatus.SENT,
          furthestStage: FunnelStage.SENT,
          sentAt: now,
          company: company.slice(0, 200),
          role: roleLabel.slice(0, 200),
          title: `${roleLabel} — ${company}`.slice(0, 300),
          postingUrl: linkedinUrl,
          postingText: `LinkedIn outreach to ${founderName} (${linkedinUrl})\n\n${message}`.slice(0, 20_000),
        },
        select: { id: true },
      });
      applicationId = created.id;
    } else if (existing.status === ApplicationStatus.DRAFT) {
      await prisma.application.update({
        where: { id: existing.id },
        data: { status: ApplicationStatus.SENT, furthestStage: FunnelStage.SENT, sentAt: now },
      });
    }

    revalidatePath("/");
    revalidatePath("/applications");
    revalidatePath("/outreach");
    toast(`Logged LinkedIn outreach to ${founderName} & added to Sent Pipeline.`);
    return { applicationId };
  },
);

export const sendColdEmailFollowUpAction = action(
  z.strictObject({
    id: z.string().min(1),
    body: z.string().trim().max(8_000).optional(),
  }),
  async ({ id, body }, { toast }) => {
    try {
      const result = await sendColdEmailFollowUp(id, body);
      revalidatePath("/");
      revalidatePath("/outreach");
      toast("Sent threaded follow-up via Gmail.");
      return result;
    } catch (error) {
      if (error instanceof GoogleError) throw new ActionError(error.message);
      throw error;
    }
  },
);
