import { NextResponse } from "next/server";

import { loadGoogleAccount } from "@/lib/google/account";
import { beginDesktopGoogleGrant, desktopGoogleClient } from "@/lib/google/desktop-oauth";
import { authorizeUrl, loadGoogleClientConfig, redirectUri, SCOPES, signState, type ScopeGroup } from "@/lib/google/oauth";
import { publicOrigin } from "@/lib/google/origin";
import { route } from "@/lib/route";

const GROUPS: readonly ScopeGroup[] = ["send", "read", "calendar"];

/**
 * Starts connecting Google (E15-1): `?scopes=send,read,calendar` picks the
 * features, added to what was granted before. Sends the browser to Google's
 * consent page, which comes back to /api/google/callback.
 */
export const GET = route(async (request) => {
  const asked = (request.nextUrl.searchParams.get("scopes") ?? GROUPS.join(","))
    .split(",")
    .filter((group): group is ScopeGroup => (GROUPS as readonly string[]).includes(group));
  const adding = request.nextUrl.searchParams.get("add") === "1";
  const accountId = request.nextUrl.searchParams.get("accountId") ?? undefined;
  const account = adding ? null : await loadGoogleAccount(accountId);
  const scopes = [...SCOPES.identity, ...(account?.scopes.split(/\s+/) ?? []), ...asked.flatMap((group) => SCOPES[group])].filter(Boolean);
  const legacyClient = (await loadGoogleClientConfig()).client;
  const custom = request.nextUrl.searchParams.get("custom") === "1" || Boolean(account && !account.desktopClientId && legacyClient);
  const desktop = custom ? null : desktopGoogleClient();
  const client = desktop ?? legacyClient;
  if (!client) {
    const settings = new URL("/settings?section=google", publicOrigin(request));
    settings.searchParams.set("google", "not-configured");
    return NextResponse.redirect(settings);
  }
  // NextRequest normalizes loopback IPs to localhost. Keep the sidecar port and use the IP Google expects.
  const redirect = desktop ? `http://127.0.0.1:${request.nextUrl.port}/api/google/callback` : redirectUri(publicOrigin(request));
  const grant = desktop && beginDesktopGoogleGrant(client.id, redirect);
  const state = grant ? grant.state : await signState("/settings?section=google");
  return NextResponse.redirect(
    authorizeUrl({
      clientId: client.id,
      redirect,
      challenge: grant ? grant.challenge : undefined,
      state,
      scopes,
      includeGrantedScopes: !desktop && !adding,
    }),
  );
});
