import type { Metadata } from "next";

import { isAiUsable } from "@/lib/ai/config";
import { handsOffToClaude } from "@/lib/connector/handoff";
import { loadJobSearchConfig } from "@/lib/job-search/config";
import { COUNTRIES } from "@/lib/job-search/countries";
import { loadProfileJobKeywords } from "@/lib/job-search/profile-keywords-data";
import { defaultSearch, queryFromParams, viewFromParams } from "@/lib/job-search/search";
import { inferProfileMatchContext } from "@/lib/job-search/wide-search";
import { loadProfile } from "@/lib/profile-data";
import { countSearches, listSearches, loadSearch } from "@/lib/posting-searches";
import { countPostings, listPostings } from "@/lib/postings";
import { userTimeZone } from "@/lib/time-zone";

import { JobsScreen } from "./jobs-screen";
import { MonidJobsScreen } from "./monid-jobs-screen";
import { WideJobsScreen } from "./wide-jobs-screen";

export const metadata: Metadata = { title: "Find jobs" };

/**
 * Find jobs (E14-6 + Wide Search):
 * Defaults to the zero-key, zero-error Wide Job Search across 50+ live ATS boards,
 * remote tech boards, HN Hiring, and X Bookmarks. Keeps `?mode=monid` and `?mode=classic`
 * (plus saved/history views) one click away.
 */
export default async function JobsPage({ searchParams }: PageProps<"/jobs">) {
  const config = await loadJobSearchConfig();
  const params = await searchParams;
  const view = viewFromParams(params);
  const typed = queryFromParams(params);
  const searchId = typeof params.search === "string" ? params.search : undefined;
  const mode = typeof params.mode === "string" ? params.mode : "";

  if (!mode && view === "search" && !searchId && !typed) {
    const [profileKeywords, profile] = await Promise.all([
      loadProfileJobKeywords(),
      loadProfile().catch(() => null),
    ]);
    const profileCtx = inferProfileMatchContext(profile, profileKeywords.skills);
    // Derive a clean concise role title (avoid dumping 6 concatenated skills into the search box)
    const cleanRole =
      profileKeywords.query.split(/\s+/).length <= 4 && profileKeywords.query.trim()
        ? profileKeywords.query.trim()
        : "Software Engineer";
    return (
      <WideJobsScreen
        defaultQuery={cleanRole}
        defaultLocation={profileKeywords.city || profileCtx.inferredLocation || "Bengaluru"}
        hasMonidOption
        hasClassicOption={config.source !== null}
      />
    );
  }

  if ((mode === "monid" || (config.monidSelected && mode !== "classic")) && view === "search" && !searchId) {
    const profileKeywords = await loadProfileJobKeywords();
    return (
      <MonidJobsScreen
        configured={config.monid.keyState === "set" || config.monid.keyState === "env"}
        keyState={config.monid.keyState}
        defaultKeywords={profileKeywords.query}
        defaultKeywordsSource={profileKeywords.source}
      />
    );
  }
  const [timeZone, postingCounts, searches, scoreInClaude] = await Promise.all([
    userTimeZone(),
    countPostings(),
    countSearches(),
    isAiUsable().then(handsOffToClaude),
  ]);
  const now = new Date();

  const search = view === "search" && !typed ? await loadSearch(searchId, { timeZone, now }) : null;
  const [kept, history] = await Promise.all([
    view === "saved" || view === "dismissed" ? listPostings(view) : undefined,
    view === "history" ? listSearches({ timeZone, now }) : undefined,
  ]);

  return (
    <JobsScreen
      source={config.source}
      arbeitsagenturNote={config.source === "ARBEITSAGENTUR" && !config.arbeitsagentur.acceptedAt}
      scoreInClaude={scoreInClaude}
      // Named here: the browser's ICU can name a few countries differently from the server's.
      countries={COUNTRIES}
      view={view}
      query={typed ?? search?.query ?? (await latestQuery()) ?? (await profileSearch())}
      search={search}
      missingSearch={Boolean(searchId) && !search}
      kept={kept}
      history={history}
      counts={{ ...postingCounts, searches }}
      today={now.toISOString()}
    />
  );
}

/** What was searched last, for the form when no search is open. */
async function latestQuery() {
  return (await loadSearch())?.query ?? null;
}

/** The first search: derived from profile/resume skills + role, city and country, prioritizing postings under 24h. */
async function profileSearch() {
  const profile = await loadProfileJobKeywords();
  return {
    ...defaultSearch({ role: profile.query, city: profile.city, country: profile.country }),
    postedWithin: "day" as const,
  };
}
