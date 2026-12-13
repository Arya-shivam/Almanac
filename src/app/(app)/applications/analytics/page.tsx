import type { Metadata } from "next";

import { periodFromParam } from "@/lib/dashboard";
import { loadDashboard } from "@/lib/dashboard-data";
import { waitingByApplication } from "@/lib/google/inbox-data";
import { loadSettings } from "@/lib/settings-data";
import { userTimeZone } from "@/lib/time-zone";

import { JobAnalytics } from "./job-analytics";

export const metadata: Metadata = { title: "Job analytics" };

/** Jobs → Analytics: conversion funnel, weekly cadence, and pipeline standing. */
export default async function JobAnalyticsPage({
  searchParams,
}: PageProps<"/applications/analytics">) {
  const [{ period: param }, settings, timeZone] = await Promise.all([
    searchParams,
    loadSettings(),
    userTimeZone(),
  ]);
  const range = periodFromParam(param) ?? settings.dashboardPeriod;
  const replies = await waitingByApplication().catch(() => undefined);
  const figures = await loadDashboard({
    period: range,
    quietDays: settings.quietDays,
    timeZone,
    replies,
  });

  return <JobAnalytics figures={figures} range={range} />;
}
