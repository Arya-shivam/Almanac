"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect } from "react";

import { ConnectXButton } from "@/components/connect-x-button";
import { buttonClassName } from "@/components/ui/button";
import { Card } from "@/components/ui/card";

import { GitHubDeviceConnect } from "./github-device-connect";
import { SettingsSectionIntro } from "./settings-screen";

export function AccountConnections({ googleConnected, googleDesktop, githubCount, githubDesktop, githubInstallUrl, desktopX, xConnected }: {
  googleConnected: boolean;
  googleDesktop: boolean;
  githubCount: number;
  githubDesktop: boolean;
  githubInstallUrl?: string;
  desktopX: boolean;
  xConnected: boolean;
}) {
  const router = useRouter();
  useEffect(() => {
    if (!googleDesktop) return;
    const refresh = () => router.refresh();
    window.addEventListener("focus", refresh);
    return () => window.removeEventListener("focus", refresh);
  }, [googleDesktop, router]);

  return (
    <>
      <SettingsSectionIntro title="Connected accounts">
        Connect the accounts you want to use with Almanac. Each connection is optional.
      </SettingsSectionIntro>
      <Card className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h3 className="text-field font-medium">Google</h3>
          <p className="text-meta text-muted">{googleConnected ? "Connected" : "Gmail replies and Google Calendar interviews"}</p>
        </div>
        {googleDesktop && !googleConnected ? (
          <a href="/api/google/connect?add=1" className={buttonClassName("primary", "sm")}>Connect Google</a>
        ) : (
          <Link href="/settings?section=google" className={buttonClassName("secondary", "sm")}>
            {googleConnected ? "Manage Google" : "Connect Google"}
          </Link>
        )}
      </Card>
      {githubDesktop && !githubCount ? <GitHubDeviceConnect installUrl={githubInstallUrl} /> : (
        <Card className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h3 className="text-field font-medium">GitHub</h3>
            <p className="text-meta text-muted">{githubCount ? `${githubCount} connected` : "Commits, pull requests, and issues"}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {githubDesktop && githubInstallUrl && (
              <a href={githubInstallUrl} target="_blank" rel="noopener noreferrer" className={buttonClassName("secondary", "sm")}>
                Choose repositories
              </a>
            )}
            <Link href="/settings?section=github" className={buttonClassName("secondary", "sm")}>
              {githubCount ? "Manage GitHub" : "Connect GitHub"}
            </Link>
          </div>
        </Card>
      )}
      <Card className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h3 className="text-field font-medium">X</h3>
          <p className="text-meta text-muted">{xConnected ? "Connected for bookmark sync" : "Import saved posts and hiring leads"}</p>
        </div>
        {desktopX ? <ConnectXButton connected={xConnected} showDisconnect size="sm" /> : (
          <Link href="/bookmarks" className={buttonClassName("secondary", "sm")}>Manage bookmarks</Link>
        )}
      </Card>
    </>
  );
}
