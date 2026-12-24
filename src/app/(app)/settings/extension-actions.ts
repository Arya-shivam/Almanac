"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { action } from "@/lib/action";
import { rotateExtensionToken } from "@/lib/extension-auth";

export const regenerateExtensionTokenAction = action(z.object({}).optional(), async (_input, { toast }) => {
  const token = await rotateExtensionToken();
  revalidatePath("/settings");
  toast("Generated a new Chrome extension pairing token.");
  return { token };
});
