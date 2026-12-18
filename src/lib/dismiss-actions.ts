"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { action } from "@/lib/action";
import { addDismissedKeys, clearDismissedKeys, type DismissScope } from "@/lib/dismissed-cards";

const SCOPES: [DismissScope, ...DismissScope[]] = [
  "needs_you",
  "prep_packs",
  "jobs",
  "founder_radar",
  "jobs_seen",
];

export const dismissCardAction = action(
  z.strictObject({
    scope: z.enum(SCOPES),
    key: z.string().trim().min(1).max(500),
  }),
  async ({ scope, key }, { toast }) => {
    await addDismissedKeys(scope, [key]);
    if (scope === "needs_you" || scope === "prep_packs") revalidatePath("/");
    if (scope === "founder_radar") revalidatePath("/outreach");
    if (scope === "jobs") revalidatePath("/jobs");
    toast("Dismissed.");
    return { dismissed: true };
  },
);

export const restoreDismissedCardsAction = action(
  z.strictObject({ scope: z.enum(SCOPES) }),
  async ({ scope }, { toast }) => {
    await clearDismissedKeys(scope);
    if (scope === "needs_you" || scope === "prep_packs") revalidatePath("/");
    if (scope === "founder_radar") revalidatePath("/outreach");
    if (scope === "jobs") revalidatePath("/jobs");
    toast("Restored dismissed items.");
    return { restored: true };
  },
);
