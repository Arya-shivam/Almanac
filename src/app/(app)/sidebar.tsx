import { RiLogoutBoxRLine, RiSearchLine } from "@remixicon/react";
import Link from "next/link";

import { BrandMark } from "@/components/brand-mark";
import { signOut } from "@/lib/auth/actions";
import type { Release } from "@/lib/releases";
import type { BackdropShader, ColorScheme } from "@/lib/ui-preferences";

import { BackdropToggle } from "./backdrop-toggle";
import { NavLinks } from "./nav-links";
import { RepositoryLink } from "./repository-link";
import { SidebarFrame } from "./sidebar-frame";
import { ThemeToggle } from "./theme-toggle";
import { DesktopUpdateButton } from "./update-button";
import { UpdateNotice } from "./update-notice";

/** Up to two initials for the avatar, e.g. "Jane Doe" → "JD". */
function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return parts.slice(0, 2).map((part) => part[0]!.toUpperCase()).join("") || "?";
}

/**
 * BoardUI-styled floating sidebar: workspace header, quick jump to Jobs,
 * 5 focused hub links, utility controls, and compact profile footer.
 */
export function Sidebar({
  userName,
  update,
  currentVersion,
  collapsed,
  colorScheme,
  backdropShader,
  counts,
  desktopMode = false,
}: {
  userName: string;
  update: Release | null;
  currentVersion: string;
  collapsed: boolean;
  colorScheme?: ColorScheme;
  backdropShader?: BackdropShader;
  counts?: Record<string, number>;
  desktopMode?: boolean;
}) {
  return (
    <SidebarFrame
      initialCollapsed={collapsed}
      brand={
        <>
          <BrandMark className="size-8" />
          <div className="flex min-w-0 flex-col group-data-collapsed/sidebar:hidden">
            <span className="truncate text-headline-medium tracking-[-0.015em] text-text-primary">Almanac</span>
            <span className="truncate text-caption-1-regular text-text-tertiary">Learning &amp; Career</span>
          </div>
        </>
      }
    >
      <div className="px-3 pb-2 group-data-collapsed/sidebar:px-2">
        <Link
          href="/applications"
          title="Quick Search"
          className="neu-inset flex items-center gap-2 rounded-2lg border border-separator-border bg-background-primary-default/80 px-2.5 py-2 text-body-2-regular text-text-tertiary transition-colors duration-150 ease hover:border-border-button-hover hover:text-text-primary group-data-collapsed/sidebar:justify-center group-data-collapsed/sidebar:px-0"
        >
          <RiSearchLine className="size-4 shrink-0 text-foreground-icon-tertiary" aria-hidden />
          <span className="flex-1 truncate group-data-collapsed/sidebar:hidden">Search jobs…</span>
          <kbd className="rounded-sm border border-separator-border bg-background-secondary-default px-1.5 py-0.5 font-sans text-caption-1-medium text-text-tertiary group-data-collapsed/sidebar:hidden">
            ⌘K
          </kbd>
        </Link>
      </div>

      <div className="flex flex-1 flex-col gap-1 px-2.5 py-1 group-data-collapsed/sidebar:px-1.5">
        <NavLinks counts={counts} />
      </div>

      {!desktopMode && update && (
        <div className="px-2.5 pb-2 group-data-collapsed/sidebar:px-1.5">
          <UpdateNotice release={update} currentVersion={currentVersion} />
        </div>
      )}

      <div className="flex flex-col gap-0.5 border-t border-separator-border px-2.5 py-2 group-data-collapsed/sidebar:px-1.5">
        {desktopMode && <DesktopUpdateButton currentVersion={currentVersion} initialUpdate={update} />}
        <RepositoryLink />
        <BackdropToggle serverPreset={backdropShader} />
        <ThemeToggle serverScheme={colorScheme} />
      </div>

      <div className="p-2.5 pt-1 group-data-collapsed/sidebar:px-1.5">
        <div className="neu-card flex items-center gap-2.5 rounded-xl border border-border-button-default bg-background-primary-default px-2.5 py-2 group-data-collapsed/sidebar:flex-col group-data-collapsed/sidebar:border-0 group-data-collapsed/sidebar:bg-transparent group-data-collapsed/sidebar:px-0 group-data-collapsed/sidebar:shadow-none">
          <span
            aria-hidden="true"
            title={userName}
            className="neu-pill-active grid size-8 shrink-0 place-items-center rounded-lg bg-accent-600 text-caption-1-semibold text-white"
          >
            {initials(userName)}
          </span>
          <span className="flex min-w-0 flex-1 flex-col group-data-collapsed/sidebar:hidden">
            <span className="truncate text-body-2-medium text-text-primary">{userName}</span>
            <span className="truncate text-caption-1-regular text-text-tertiary">v{currentVersion}</span>
          </span>
          {!desktopMode && (
            <form action={signOut}>
              <button
                type="submit"
                aria-label="Sign out"
                title="Sign out"
                className="grid size-7 place-items-center rounded-lg text-foreground-icon-secondary transition-colors duration-150 ease hover:bg-background-secondary-hover hover:text-foreground-icon-primary"
              >
                <RiLogoutBoxRLine className="size-4" aria-hidden />
              </button>
            </form>
          )}
        </div>
      </div>
    </SidebarFrame>
  );
}
