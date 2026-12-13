"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

import { currentHub } from "@/lib/nav";
import { cx } from "@/utils/cx";

/**
 * BoardUI-style underline hub tab strip rendered directly under PageBar for
 * multi-route hubs (Jobs, Signals, Career Kit). Keeps the sidebar to 5 items
 * while keeping every sub-workspace 1 click away.
 */
export function HubSubnav({ className }: { className?: string }) {
  const pathname = usePathname();
  if (!pathname) return null;

  const hub = currentHub(pathname);
  if (!hub) return null;

  return (
    <div className={cx("border-b border-separator-border bg-transparent", className)}>
      <nav
        aria-label={`${hub.id} sections`}
        className="mx-auto flex w-full max-w-[1440px] items-center gap-1 overflow-x-auto px-5 sm:px-7 lg:px-8"
      >
        {hub.tabs.map((tab) => {
          const active = tab.isActive(pathname);
          const Icon = tab.icon;
          return (
            <Link
              key={tab.href}
              href={tab.href}
              aria-current={active ? "page" : undefined}
              className={cx(
                "relative inline-flex items-center gap-1.5 px-3 py-2.5 whitespace-nowrap transition-colors duration-150 ease",
                "outline-none focus-visible:rounded-sm focus-visible:ring-2 focus-visible:ring-border-focus-ring",
                active
                  ? "text-body-medium text-text-accent hover:text-text-accent"
                  : "text-body-regular text-text-secondary hover:text-text-primary",
              )}
            >
              <Icon className="size-4 shrink-0" aria-hidden />
              <span>{tab.label}</span>
              {active && (
                <span
                  aria-hidden
                  className="pointer-events-none absolute right-1 bottom-0 left-1 h-0.5 rounded-full bg-text-accent"
                />
              )}
            </Link>
          );
        })}
      </nav>
    </div>
  );
}
