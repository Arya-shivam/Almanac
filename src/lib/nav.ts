import {
  RiBarChartBoxLine,
  RiBookmarkLine,
  RiBookOpenLine,
  RiBriefcase4Line,
  RiFileTextLine,
  RiFileUserLine,
  RiGitBranchLine,
  RiHome5Line,
  RiInboxLine,
  RiMailSendLine,
  RiRadarLine,
  RiSearchLine,
  RiSettings3Line,
  RiSparkling2Line,
  RiUser3Line,
} from "@remixicon/react";
import type { ComponentType } from "react";

export type NavIcon = ComponentType<{
  className?: string;
  "aria-hidden"?: boolean | "true" | "false";
}>;

export type NavItem = {
  href: string;
  label: string;
  icon: NavIcon;
  /** Whether the item is the current section; defaults to its own path and below. */
  isActive?: (pathname: string) => boolean;
};

export type HubTab = {
  href: string;
  label: string;
  icon: NavIcon;
  isActive: (pathname: string) => boolean;
};

export type HubDefinition = {
  id: "jobs" | "signals" | "career";
  matches: (pathname: string) => boolean;
  tabs: HubTab[];
};

const within = (pathname: string, base: string) =>
  pathname === base || pathname.startsWith(`${base}/`);

/**
 * Pareto 80/20 navigation:
 * 5 focused hubs (Today, Jobs, Learning, Signals, Career Kit) + Settings pinned at bottom.
 * Deep routes (/jobs, /outreach, /work, /bookmarks, /inbox, /profile) remain live as hub tabs.
 */
export const NAV: { label?: string; items: NavItem[] }[] = [
  {
    items: [
      {
        href: "/",
        label: "Today",
        icon: RiHome5Line,
        isActive: (pathname) => pathname === "/",
      },
    ],
  },
  {
    label: "Core focus",
    items: [
      {
        href: "/applications",
        label: "Jobs",
        icon: RiBriefcase4Line,
        isActive: (pathname) =>
          within(pathname, "/applications") ||
          within(pathname, "/jobs") ||
          within(pathname, "/outreach") ||
          within(pathname, "/new"),
      },
      {
        href: "/learning",
        label: "Learning",
        icon: RiBookOpenLine,
      },
    ],
  },
  {
    label: "Digests & kit",
    items: [
      {
        href: "/signals",
        label: "Signals",
        icon: RiRadarLine,
        isActive: (pathname) =>
          within(pathname, "/signals") ||
          within(pathname, "/inbox") ||
          within(pathname, "/work") ||
          within(pathname, "/bookmarks"),
      },
      {
        href: "/resume",
        label: "Career Kit",
        icon: RiFileUserLine,
        isActive: (pathname) =>
          within(pathname, "/resume") || within(pathname, "/profile"),
      },
    ],
  },
  {
    items: [
      {
        href: "/settings",
        label: "Settings",
        icon: RiSettings3Line,
      },
    ],
  },
];

/** Sub-navigation tabs rendered inside PageHeader for multi-page hubs. */
export const HUB_DEFINITIONS: HubDefinition[] = [
  {
    id: "jobs",
    matches: (pathname) =>
      within(pathname, "/applications") ||
      within(pathname, "/jobs") ||
      within(pathname, "/outreach"),
    tabs: [
      {
        href: "/applications",
        label: "Pipeline",
        icon: RiBriefcase4Line,
        isActive: (pathname) =>
          within(pathname, "/applications") && !within(pathname, "/applications/analytics"),
      },
      {
        href: "/jobs",
        label: "Find Jobs",
        icon: RiSearchLine,
        isActive: (pathname) => within(pathname, "/jobs"),
      },
      {
        href: "/outreach",
        label: "Outreach & Leads",
        icon: RiMailSendLine,
        isActive: (pathname) => within(pathname, "/outreach"),
      },
      {
        href: "/applications/analytics",
        label: "Analytics",
        icon: RiBarChartBoxLine,
        isActive: (pathname) => within(pathname, "/applications/analytics"),
      },
    ],
  },
  {
    id: "signals",
    matches: (pathname) =>
      within(pathname, "/signals") ||
      within(pathname, "/inbox") ||
      within(pathname, "/work") ||
      within(pathname, "/bookmarks"),
    tabs: [
      {
        href: "/signals",
        label: "Digest",
        icon: RiSparkling2Line,
        isActive: (pathname) => within(pathname, "/signals"),
      },
      {
        href: "/inbox",
        label: "Inbox",
        icon: RiInboxLine,
        isActive: (pathname) => within(pathname, "/inbox"),
      },
      {
        href: "/work",
        label: "Work",
        icon: RiGitBranchLine,
        isActive: (pathname) => within(pathname, "/work"),
      },
      {
        href: "/bookmarks",
        label: "Bookmarks",
        icon: RiBookmarkLine,
        isActive: (pathname) => within(pathname, "/bookmarks"),
      },
    ],
  },
  {
    id: "career",
    matches: (pathname) => within(pathname, "/resume") || within(pathname, "/profile"),
    tabs: [
      {
        href: "/resume",
        label: "Base Resume",
        icon: RiFileTextLine,
        isActive: (pathname) => within(pathname, "/resume"),
      },
      {
        href: "/profile",
        label: "Profile",
        icon: RiUser3Line,
        isActive: (pathname) => within(pathname, "/profile"),
      },
    ],
  },
];

export const isCurrent = (
  { href, isActive = (path) => within(path, href) }: NavItem,
  pathname: string,
) => isActive(pathname);

/** The section a path belongs to, for the page bar's title; undefined outside them all. */
export function currentSection(pathname: string): NavItem | undefined {
  return NAV.flatMap((group) => group.items).find((item) => isCurrent(item, pathname));
}

/** The active multi-page hub for a given pathname, if any. */
export function currentHub(pathname: string): HubDefinition | undefined {
  return HUB_DEFINITIONS.find((hub) => hub.matches(pathname));
}
