ALTER TABLE "GoogleAccount" ADD COLUMN "desktopClientId" TEXT;

ALTER TABLE "GitHubAccount"
  ADD COLUMN "deviceClientId" TEXT,
  ADD COLUMN "refreshTokenEnc" TEXT,
  ADD COLUMN "tokenExpiresAt" TIMESTAMP(3);
