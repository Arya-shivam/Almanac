"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { ApplicationOrigin, ApplicationStatus } from "@/generated/prisma/enums";
import { action } from "@/lib/action";
import { addDismissedKeys } from "@/lib/dismissed-cards";
import {
  runWideJobSearch,
  WIDE_JOB_CHANNELS,
  type WideJobChannelId,
} from "@/lib/job-search/wide-search";
import { prisma } from "@/lib/prisma";

const CHANNEL_IDS = WIDE_JOB_CHANNELS.map((c) => c.id) as [WideJobChannelId, ...WideJobChannelId[]];

export const runWideJobSearchAction = action(
  z.object({
    query: z.string().trim().min(1, "Enter a role or keywords (e.g. Software Engineer, Backend, AI).").max(200),
    location: z.string().trim().max(120).optional(),
    remoteFriendly: z.boolean().optional(),
    timeframe: z.enum(["24h", "3d", "7d", "30d", "any"]).optional(),
    channels: z.array(z.enum(CHANNEL_IDS)).min(1).optional(),
    limit: z.number().int().min(10).max(100).optional(),
  }),
  async (input) => {
    return await runWideJobSearch(input);
  },
);

export const saveWideJobToPipelineAction = action(
  z.object({
    id: z.string().min(1),
    title: z.string().trim().min(1).max(300),
    company: z.string().trim().min(1).max(200),
    location: z.string().trim().max(200).default(""),
    url: z.string().url(),
    description: z.string().max(50_000).default(""),
    channelLabel: z.string().max(80).default("Wide Search"),
  }),
  async ({ title, company, location, url, description, channelLabel }, { toast }) => {
    const normalizedUrl = url.trim();
    const existing = await prisma.application.findFirst({
      where: { archivedAt: null, postingUrl: normalizedUrl },
      select: { id: true },
    });
    if (existing) {
      toast("Already in your Jobs Pipeline.");
      return { applicationId: existing.id, created: false };
    }

    const created = await prisma.application.create({
      data: {
        origin: ApplicationOrigin.MANUAL,
        awaitingReview: false,
        status: ApplicationStatus.DRAFT,
        company,
        role: title,
        location,
        title: `${title} — ${company}`,
        postingUrl: normalizedUrl,
        postingText: description.trim()
          ? `${description.trim()}\n\nSource (${channelLabel}): ${normalizedUrl}`
          : `${title} at ${company} (${location})\n\nSource (${channelLabel}): ${normalizedUrl}`,
      },
      select: { id: true },
    });

    revalidatePath("/");
    revalidatePath("/applications");
    revalidatePath("/jobs");
    toast(`Added ${title} at ${company} to Jobs Pipeline.`);
    return { applicationId: created.id, created: true };
  },
);

export const dismissWideJobAction = action(
  z.object({ url: z.string().trim().min(1).max(1000) }),
  async ({ url }, { toast }) => {
    const normUrl = url.trim().toLowerCase().replace(/\/+$/, "");
    await addDismissedKeys("jobs", [normUrl]);
    toast("Job hidden from future searches.");
    return { dismissed: true };
  },
);
