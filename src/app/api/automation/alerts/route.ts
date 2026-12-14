import { NextResponse } from "next/server";

import { verifySession } from "@/lib/auth/session";
import {
  loadAutomationAlerts,
  markAutomationAlertsNotified,
} from "@/lib/automation/pipeline-router";

export async function GET() {
  await verifySession();
  const alerts = await loadAutomationAlerts();
  const pending = alerts.filter((a) => !a.notified);
  return NextResponse.json(
    { pending, recent: alerts.slice(0, 12) },
    { headers: { "Cache-Control": "no-store" } },
  );
}

export async function POST(request: Request) {
  await verifySession();
  const body = (await request.json().catch(() => ({}))) as { ids?: unknown };
  const ids = Array.isArray(body.ids)
    ? body.ids.filter((id): id is string => typeof id === "string" && id.length > 0)
    : [];
  await markAutomationAlertsNotified(ids);
  return NextResponse.json({ ok: true });
}
