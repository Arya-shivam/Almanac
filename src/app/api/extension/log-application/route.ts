import { revalidatePath } from "next/cache";
import { NextResponse } from "next/server";
import { z } from "zod";

import { ApplicationOrigin, ApplicationStatus, FunnelStage } from "@/generated/prisma/enums";
import { extensionCorsHeaders, verifyExtensionBearer } from "@/lib/extension-auth";
import { prisma } from "@/lib/prisma";

const bodySchema = z.object({
  company: z.string().trim().min(1).max(200),
  role: z.string().trim().min(1).max(300),
  url: z.string().trim().url().max(1_000),
  location: z.string().trim().max(200).optional().default(""),
  description: z.string().trim().max(20_000).optional().default(""),
  status: z.enum(["DRAFT", "SENT"]).optional().default("SENT"),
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

  let data: z.infer<typeof bodySchema>;
  try {
    data = bodySchema.parse(await request.json());
  } catch {
    return NextResponse.json({ ok: false, error: "Invalid application payload." }, { status: 400, headers });
  }

  const now = new Date();
  const normalizedUrl = data.url.trim();
  const targetStatus = data.status === "DRAFT" ? ApplicationStatus.DRAFT : ApplicationStatus.SENT;

  const existing = await prisma.application.findFirst({
    where: {
      archivedAt: null,
      OR: [
        { postingUrl: normalizedUrl },
        {
          company: { equals: data.company, mode: "insensitive" },
          role: { equals: data.role, mode: "insensitive" },
        },
      ],
    },
    select: { id: true, status: true },
  });

  if (existing) {
    if (existing.status === ApplicationStatus.DRAFT && targetStatus === ApplicationStatus.SENT) {
      await prisma.application.update({
        where: { id: existing.id },
        data: {
          status: ApplicationStatus.SENT,
          furthestStage: FunnelStage.SENT,
          sentAt: now,
          postingUrl: normalizedUrl,
        },
      });
    }
    revalidatePath("/", "layout");
    return NextResponse.json({ ok: true, applicationId: existing.id, created: false }, { headers });
  }

  const created = await prisma.application.create({
    data: {
      origin: ApplicationOrigin.MANUAL,
      awaitingReview: false,
      status: targetStatus,
      ...(targetStatus === ApplicationStatus.SENT
        ? { furthestStage: FunnelStage.SENT, sentAt: now }
        : {}),
      company: data.company,
      role: data.role,
      location: data.location,
      title: `${data.role} — ${data.company}`.slice(0, 300),
      postingUrl: normalizedUrl,
      postingText: data.description
        ? `${data.description}\n\nLogged via Almanac Chrome Extension: ${normalizedUrl}`
        : `${data.role} at ${data.company}\n\nLogged via Almanac Chrome Extension: ${normalizedUrl}`,
    },
    select: { id: true },
  });

  revalidatePath("/", "layout");
  return NextResponse.json({ ok: true, applicationId: created.id, created: true }, { headers });
}
