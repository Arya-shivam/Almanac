"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { ApplicationOrigin, ApplicationStatus, ColdEmailStatus } from "@/generated/prisma/enums";
import { action, ActionError } from "@/lib/action";
import { dismissChromeJobTab, scanChromeOpenTabs } from "@/lib/chrome/open-tabs";
import { sendColdEmail } from "@/lib/google/send";
import { GoogleError } from "@/lib/google/errors";
import { prisma } from "@/lib/prisma";

import { backfillUncategorizedBookmarks } from "./bookmark-backfill";
import {
  acceptDraftResumeBullet,
  autoDraftFollowUps,
  autoGenerateInterviewPrepPacks,
  autoPopulateLearningVault,
  dismissDraftResumeBullet,
  dismissFollowUpDraft,
  generateWeeklyResumeBullets,
  loadFollowUpDrafts,
} from "./career-autopilot";
import { undoAutoAddedApplication } from "./pipeline-router";
import {
  starArsenalRepoOnGitHub,
  syncToolsAndReposArsenal,
  updateArsenalItemStatus,
} from "./tools-arsenal";

/** 1-click Undo / Dismiss for an auto-added application (removes it and prevents re-import). */
export const undoAutoAddedApplicationAction = action(
  z.object({ id: z.string().min(1) }),
  async ({ id }) => {
    const result = await undoAutoAddedApplication(id);
    revalidatePath("/");
    revalidatePath("/applications");
    revalidatePath("/signals");
    return result;
  },
);

/** Promotes a stale open Chrome job tab directly into the Jobs Pipeline as Pending (DRAFT). */
export const addChromeTabToPipelineAction = action(
  z.object({
    id: z.string().min(1),
    url: z.string().url(),
    title: z.string().min(1).max(300),
    domain: z.string().max(120).optional(),
  }),
  async ({ id, url, title, domain }) => {
    const parts = title
      .split(/\s*(?:[-–—|·]| at )\s*/i)
      .map((s) => s.trim())
      .filter(Boolean);
    const role = parts[0] || title.slice(0, 80);
    const company =
      parts[1] ||
      (domain ? domain.split(".")[0]!.replace(/^./, (c) => c.toUpperCase()) : "Company");

    const created = await prisma.application.create({
      data: {
        origin: ApplicationOrigin.AGENT,
        awaitingReview: false,
        status: ApplicationStatus.DRAFT,
        company,
        role,
        title: `${role} — ${company}`,
        postingUrl: url,
        postingText: `Added from open Chrome tab:\n${title}\n${url}`,
        extractedWith: `auto:chrome-tab:${id}`,
      },
      select: { id: true },
    });

    await dismissChromeJobTab(url);
    revalidatePath("/");
    revalidatePath("/applications");
    return { applicationId: created.id };
  },
);

/** Dismisses a stale Chrome job tab nudge so it won't re-appear. */
export const dismissChromeTabAction = action(
  z.object({ url: z.string().min(1) }),
  async ({ url }) => {
    await dismissChromeJobTab(url);
    revalidatePath("/");
    revalidatePath("/learning");
    return { ok: true as const };
  },
);

/** Manually triggers an immediate local Chrome open-tabs scan + Learning Vault auto-population. */
export const scanChromeTabsAction = action(z.object({}).optional(), async () => {
  const snap = await scanChromeOpenTabs();
  await autoPopulateLearningVault().catch(() => null);
  revalidatePath("/");
  revalidatePath("/learning");
  return snap;
});

// ─── Tools & Repos Arsenal Actions ───────────────────────────────────────────

export const syncToolsArsenalAction = action(z.object({}).optional(), async (_input, { toast }) => {
  const [backfill, arsenal] = await Promise.all([
    backfillUncategorizedBookmarks({ batchSize: 50 }),
    syncToolsAndReposArsenal(),
  ]);
  revalidatePath("/");
  revalidatePath("/signals");
  toast(
    `Arsenal synced: ${arsenal.total} tools & repos (${arsenal.syncedStars} GitHub stars, ${backfill.classified} bookmarks classified).`,
  );
  return { ...arsenal, classified: backfill.classified };
});

export const updateArsenalStatusAction = action(
  z.object({ id: z.string().min(1), status: z.enum(["saved", "tried", "archived"]) }),
  async ({ id, status }, { toast }) => {
    await updateArsenalItemStatus(id, status);
    revalidatePath("/");
    revalidatePath("/signals");
    toast(status === "tried" ? "Marked as tried." : status === "archived" ? "Archived from Arsenal." : "Saved back to Arsenal.");
    return { ok: true as const };
  },
);

export const starArsenalRepoAction = action(
  z.object({ id: z.string().min(1) }),
  async ({ id }, { toast }) => {
    const res = await starArsenalRepoOnGitHub(id);
    if (!res.ok) throw new ActionError(res.message);
    revalidatePath("/");
    revalidatePath("/signals");
    toast(res.message);
    return { ok: true as const };
  },
);

// ─── Follow-Up Drafts Actions ────────────────────────────────────────────────

export const dismissFollowUpDraftAction = action(
  z.object({ id: z.string().min(1) }),
  async ({ id }) => {
    await dismissFollowUpDraft(id);
    revalidatePath("/");
    revalidatePath("/outreach");
    return { ok: true as const };
  },
);

export const sendFollowUpDraftAction = action(
  z.object({ id: z.string().min(1) }),
  async ({ id }, { toast }) => {
    const drafts = await loadFollowUpDrafts();
    const draft = drafts.find((d) => d.id === id);
    if (!draft) throw new ActionError("Follow-up draft is no longer active.");
    if (!draft.toEmail) {
      throw new ActionError("No recipient email found on this application — open it to add an email first.");
    }

    const created = await prisma.coldEmail.create({
      data: {
        toName: draft.toName,
        toEmail: draft.toEmail.toLowerCase(),
        company: draft.company,
        role: draft.role,
        subject: draft.subject,
        body: draft.body,
        status: ColdEmailStatus.DRAFT,
        notes: `Auto-drafted follow-up (${draft.daysQuiet}d quiet)`,
      },
      select: { id: true },
    });

    try {
      await sendColdEmail(created.id, { attachBaseResume: false });
      await dismissFollowUpDraft(id);
      revalidatePath("/");
      revalidatePath("/outreach");
      toast(`Follow-up sent to ${draft.toEmail}.`);
      return { sent: true as const };
    } catch (err) {
      if (err instanceof GoogleError) throw new ActionError(err.message);
      throw err;
    }
  },
);

// ─── Interview Prep Pack Actions ─────────────────────────────────────────────

export const refreshInterviewPrepAction = action(
  z.object({}).optional(),
  async (_input, { toast }) => {
    const res = await autoGenerateInterviewPrepPacks();
    revalidatePath("/");
    revalidatePath("/applications");
    toast(res.generated > 0 ? `Generated ${res.generated} interview prep pack(s).` : "Interview prep packs are up to date.");
    return res;
  },
);

// ─── Weekly GitHub → Draft Resume Bullets Actions ────────────────────────────

export const acceptResumeBulletAction = action(
  z.object({ id: z.string().min(1) }),
  async ({ id }, { toast }) => {
    const res = await acceptDraftResumeBullet(id);
    revalidatePath("/");
    revalidatePath("/profile");
    revalidatePath("/resume");
    toast(res.saved ? "Saved bullet to Profile → Facts (feeds all future resumes)." : "Bullet not found.");
    return res;
  },
);

export const dismissResumeBulletAction = action(
  z.object({ id: z.string().min(1) }),
  async ({ id }) => {
    await dismissDraftResumeBullet(id);
    revalidatePath("/");
    revalidatePath("/profile");
    return { ok: true as const };
  },
);

export const generateResumeBulletsNowAction = action(
  z.object({}).optional(),
  async (_input, { toast }) => {
    const [bullets, followUps] = await Promise.all([
      generateWeeklyResumeBullets(),
      autoDraftFollowUps(),
    ]);
    revalidatePath("/");
    revalidatePath("/profile");
    revalidatePath("/outreach");
    toast(
      bullets.created > 0
        ? `Drafted ${bullets.created} resume bullet(s) from recent GitHub commits.`
        : `No new weekly bullets yet (${followUps.totalActive} follow-up draft(s) ready).`,
    );
    return bullets;
  },
);
