import { NextResponse } from "next/server";
import { z } from "zod";

import { extensionCorsHeaders, verifyExtensionBearer } from "@/lib/extension-auth";
import { saveXDrafterStats } from "@/lib/x-drafter-stats";

const statsSchema = z.object({
  day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  capturedToday: z.number().int().min(0).max(500),
  dailyCap: z.number().int().min(5).max(50),
  draftedToday: z.number().int().min(0).max(500),
  copiedToday: z.number().int().min(0).max(500),
  noReplyToday: z.number().int().min(0).max(500),
  readyCount: z.number().int().min(0).max(5_000),
  queuedCount: z.number().int().min(0).max(5_000),
  totalCopiedAllTime: z.number().int().min(0).max(1_000_000),
});

export function OPTIONS(request: Request) {
  return new NextResponse(null, {
    status: 204,
    headers: extensionCorsHeaders(request.headers.get("origin")),
  });
}

export async function POST(request: Request) {
  const headers = extensionCorsHeaders(request.headers.get("origin"));
  const authed = await verifyExtensionBearer(request.headers.get("authorization"));
  if (!authed) {
    return NextResponse.json(
      { ok: false, error: "Invalid or missing Almanac pairing token." },
      { status: 401, headers },
    );
  }

  let parsed: z.infer<typeof statsSchema>;
  try {
    parsed = statsSchema.parse(await request.json());
  } catch {
    return NextResponse.json({ ok: false, error: "Invalid drafter stats payload." }, { status: 400, headers });
  }

  const saved = await saveXDrafterStats(parsed);
  return NextResponse.json({ ok: true, stats: saved }, { headers });
}
