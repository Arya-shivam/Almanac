"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { ColdEmailStatus } from "@/generated/prisma/enums";
import { ActionError, action } from "@/lib/action";
import { GoogleError } from "@/lib/google/errors";
import { sendColdEmail } from "@/lib/google/send";
import {
  DRIP_QUEUE_PREFIX,
  generateOutreachBatch,
  loadDripConfig,
  loadDripDashboardState,
  processDripTickNow,
  saveDripConfig,
} from "@/lib/outreach/drip-engine";
import { prisma } from "@/lib/prisma";

const refreshOutreach = () => {
  revalidatePath("/");
  revalidatePath("/outreach");
  revalidatePath("/applications");
};

export const loadDripStateAction = action(z.object({}).optional(), async () => {
  return await loadDripDashboardState();
});

export const saveDripConfigAction = action(
  z.strictObject({
    dailyCap: z.number().int().min(5).max(50).optional(),
    minGapMinutes: z.number().int().min(3).max(30).optional(),
    windowStartHour: z.number().int().min(0).max(23).optional(),
    windowEndHour: z.number().int().min(1).max(24).optional(),
    rotateAccounts: z.boolean().optional(),
    attachBaseResume: z.boolean().optional(),
    autoFollowUpDays: z.number().int().min(0).max(14).optional(),
    portfolioUrl: z.string().trim().max(200).optional(),
    githubUrl: z.string().trim().max(200).optional(),
  }),
  async (patch, { toast }) => {
    const config = await saveDripConfig(patch);
    toast("Drip outreach settings saved.");
    return { config };
  },
);

export const toggleDripEnabledAction = action(
  z.strictObject({ enabled: z.boolean() }),
  async ({ enabled }, { toast }) => {
    const config = await saveDripConfig({ enabled });
    if (enabled) {
      void processDripTickNow().catch(() => {});
      toast("Auto Drip Queue started — sending safely within your daily cap & window.");
    } else {
      toast("Auto Drip Queue paused.");
    }
    refreshOutreach();
    return { config };
  },
);

export const generateDripBatchAction = action(
  z.strictObject({
    count: z.number().int().min(5).max(50).default(30),
    query: z.string().trim().max(150).optional(),
    includeFounderRadar: z.boolean().default(true),
    includeXLeads: z.boolean().default(true),
    includeWideJobs: z.boolean().default(true),
  }),
  async (input, { toast }) => {
    const result = await generateOutreachBatch(input);
    refreshOutreach();
    toast(
      result.created > 0
        ? `Drafted ${result.created} tailored cold email${result.created === 1 ? "" : "s"} into Auto Drip Queue.`
        : "No new unique targets with emails found right now.",
    );
    return result;
  },
);

export const sendQueuedDraftNowAction = action(
  z.strictObject({ id: z.string().min(1) }),
  async ({ id }, { toast }) => {
    try {
      const config = await loadDripConfig();
      const { attachedResume } = await sendColdEmail(id, { attachBaseResume: config.attachBaseResume });
      refreshOutreach();
      toast(
        attachedResume
          ? `Sent via Gmail with ${attachedResume} attached.`
          : "Sent queued email via Gmail & added to Sent Pipeline.",
      );
      return { sent: true };
    } catch (error) {
      if (error instanceof GoogleError) throw new ActionError(error.message);
      throw error;
    }
  },
);

export const updateQueuedDraftAction = action(
  z.strictObject({
    id: z.string().min(1),
    subject: z.string().trim().min(1).transform((v) => v.slice(0, 300)),
    body: z.string().trim().min(1).transform((v) => v.slice(0, 15_000)),
  }),
  async ({ id, subject, body }, { toast }) => {
    await prisma.coldEmail.update({
      where: { id },
      data: { subject, body },
    });
    refreshOutreach();
    toast("Saved draft edits.");
    return { updated: true };
  },
);

export const removeQueuedDraftAction = action(
  z.strictObject({ id: z.string().min(1) }),
  async ({ id }, { toast }) => {
    await prisma.coldEmail.deleteMany({
      where: { id, status: ColdEmailStatus.DRAFT },
    });
    refreshOutreach();
    toast("Removed draft from Auto Drip Queue.");
    return { removed: true };
  },
);

export const clearDripQueueAction = action(z.object({}).optional(), async (_input, { toast }) => {
  const { count } = await prisma.coldEmail.deleteMany({
    where: {
      status: ColdEmailStatus.DRAFT,
      notes: { startsWith: DRIP_QUEUE_PREFIX },
    },
  });
  refreshOutreach();
  toast(`Cleared ${count} queued draft${count === 1 ? "" : "s"}.`);
  return { cleared: count };
});
