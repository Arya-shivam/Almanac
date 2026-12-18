"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { ActionError, action } from "@/lib/action";
import { GoogleError } from "@/lib/google/errors";
import { sendColdEmailFollowUp } from "@/lib/google/send";
import {
  discoverFounderContactFree,
  FOUNDER_RADAR_SOURCES,
  scanFounderRadar,
  type FounderRadarSource,
} from "@/lib/outreach/founder-radar";
import {
  enrichFounderViaMonid,
  MONID_FOUNDER_MAX_COST_USD,
  quoteMonidFounderLookup,
} from "@/lib/outreach/monid-enrichment";

const SOURCE_IDS = FOUNDER_RADAR_SOURCES.map((s) => s.id) as [FounderRadarSource, ...FounderRadarSource[]];

export const scanFounderRadarAction = action(
  z.strictObject({
    sources: z.array(z.enum(SOURCE_IDS)).min(1).optional(),
    query: z.string().trim().max(150).optional(),
    limit: z.number().int().min(10).max(80).optional(),
  }),
  async (input) => {
    return await scanFounderRadar(input);
  },
);

export const enrichFounderFreeAction = action(
  z.strictObject({
    company: z.string().trim().min(1).max(150),
    website: z.string().trim().max(500).default(""),
    founderName: z.string().trim().max(150).optional(),
    sourceText: z.string().trim().max(4_000).optional(),
  }),
  async (input, { toast }) => {
    const result = await discoverFounderContactFree(input);
    if (result.contacts.length > 0) {
      toast(`Found ${result.contacts.length} contact option${result.contacts.length === 1 ? "" : "s"} for ${input.company}.`);
    } else {
      toast(`No free public email found for ${input.company} — try Monid Lookup.`);
    }
    return result;
  },
);

export const quoteMonidFounderAction = action(
  z.strictObject({
    company: z.string().trim().min(1).max(150),
    website: z.string().trim().max(500).optional(),
  }),
  async (input) => {
    return await quoteMonidFounderLookup(input);
  },
);

export const enrichFounderMonidAction = action(
  z.strictObject({
    company: z.string().trim().min(1).max(150),
    website: z.string().trim().max(500).optional(),
    approvedQuoteUsd: z.number().finite().nonnegative().max(MONID_FOUNDER_MAX_COST_USD),
  }),
  async (input, { toast }) => {
    const result = await enrichFounderViaMonid(input);
    toast(
      result.profiles.length > 0
        ? `Found ${result.profiles.length} LinkedIn leadership profile${result.profiles.length === 1 ? "" : "s"} for ${input.company}.`
        : `No LinkedIn founder profile matched ${input.company}.`,
    );
    return result;
  },
);

export const sendColdEmailFollowUpAction = action(
  z.strictObject({
    id: z.string().min(1),
    body: z.string().trim().max(8_000).optional(),
  }),
  async ({ id, body }, { toast }) => {
    try {
      const result = await sendColdEmailFollowUp(id, body);
      revalidatePath("/");
      revalidatePath("/outreach");
      toast("Sent threaded follow-up via Gmail.");
      return result;
    } catch (error) {
      if (error instanceof GoogleError) throw new ActionError(error.message);
      throw error;
    }
  },
);
