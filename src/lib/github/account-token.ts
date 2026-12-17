import "server-only";

import { prisma } from "@/lib/prisma";
import { decryptSecret, encryptSecret, GITHUB_REFRESH_TOKEN, GITHUB_TOKEN } from "@/lib/secrets";
import { githubDeviceClientId, rotateGitHubDeviceToken } from "./device";
import { decryptGitHubToken } from "./oauth";

type Account = {
  id: string;
  accessTokenEnc: string;
  deviceClientId: string | null;
  refreshTokenEnc: string | null;
  tokenExpiresAt: Date | null;
};
const refreshing = new Map<string, Promise<string>>();

export async function githubAccountToken(account: Account): Promise<string> {
  if (!account.deviceClientId || (account.tokenExpiresAt && account.tokenExpiresAt.getTime() > Date.now() + 60_000)) {
    return decryptGitHubToken(account.accessTokenEnc);
  }
  const pending = refreshing.get(account.id);
  if (pending) return pending;
  const refresh = refreshAccountToken(account.id).finally(() => refreshing.delete(account.id));
  refreshing.set(account.id, refresh);
  return refresh;
}

async function refreshAccountToken(id: string): Promise<string> {
  const account = await prisma.gitHubAccount.findUniqueOrThrow({ where: { id } });
  if (!account.deviceClientId || (account.tokenExpiresAt && account.tokenExpiresAt.getTime() > Date.now() + 60_000)) {
    return decryptGitHubToken(account.accessTokenEnc);
  }
  if (account.deviceClientId !== githubDeviceClientId() || !account.refreshTokenEnc) {
    throw new Error("Reconnect your GitHub account in Settings.");
  }
  const updated = await rotateGitHubDeviceToken(account.deviceClientId, decryptSecret(GITHUB_REFRESH_TOKEN, account.refreshTokenEnc));
  const saved = await prisma.gitHubAccount.updateMany({
    where: { id, refreshTokenEnc: account.refreshTokenEnc },
    data: {
      accessTokenEnc: encryptSecret(GITHUB_TOKEN, updated.token),
      refreshTokenEnc: encryptSecret(GITHUB_REFRESH_TOKEN, updated.refreshToken),
      tokenExpiresAt: updated.expiresAt,
    },
  });
  if (!saved.count) throw new Error("The GitHub account changed while syncing. Try again.");
  return updated.token;
}
