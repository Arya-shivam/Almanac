import { revalidatePath } from "next/cache";
import { NextResponse } from "next/server";
import { z } from "zod";

import { WorkArea } from "@/generated/prisma/enums";
import { githubDeviceClientId, pollGitHubDevice, startGitHubDevice } from "@/lib/github/device";
import { route } from "@/lib/route";

const input = z.discriminatedUnion("action", [
  z.object({ action: z.literal("start"), area: z.enum(WorkArea) }),
  z.object({ action: z.literal("poll"), id: z.string().length(32) }),
  z.object({ action: z.literal("cancel"), id: z.string().length(32) }),
]);

export const POST = route(async (request) => {
  const clientId = githubDeviceClientId();
  if (!clientId) return NextResponse.json({ error: "Built-in GitHub sign-in is unavailable in this build." }, { status: 404 });
  const parsed = input.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid GitHub connection request." }, { status: 400 });
  const data = parsed.data;
  if (data.action === "start") return NextResponse.json(await startGitHubDevice(clientId, data.area));
  const result = await pollGitHubDevice(data.id, clientId, data.action === "cancel");
  if (result.status === "connected") revalidatePath("/settings");
  return NextResponse.json(result);
});
