"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

import { Counter } from "@/components/base/badges/counter";
import { isCurrent, NAV } from "@/lib/nav";
import { cx } from "@/utils/cx";

import { useSidebarCollapsed } from "./sidebar-frame";

/** BoardUI-styled sidebar navigation with 5 focused hubs and semantic tokens. */
export function NavLinks({ counts }: { counts?: Record<string, number> } = {}) {
  const pathname = usePathname();
  const collapsed = useSidebarCollapsed();

  return (
    <nav aria-label="Main" className="flex flex-1 flex-col gap-1">
      {NAV.map(({ label, items }, index) => (
        <div
          key={label ?? index}
          className={cx(
            "flex flex-col gap-0.5",
            index === NAV.length - 1 && cx("mt-auto pt-2", collapsed && "border-t border-separator-border"),
          )}
        >
          {label &&
            (collapsed ? (
              <div aria-hidden="true" className="mx-2 my-2 h-px bg-separator-border" />
            ) : (
              <div className="mt-3 mb-1 px-2.5 text-caption-1-medium tracking-normal text-text-tertiary">
                {label}
              </div>
            ))}
          {items.map((item) => {
            const { href, label: itemLabel, icon: Icon } = item;
            const active = isCurrent(item, pathname);
            const count = counts?.[href];

            return (
              <Link
                key={href}
                href={href}
                aria-current={active ? "page" : undefined}
                title={collapsed ? itemLabel : undefined}
                className={cx(
                  "flex items-center gap-2.5 rounded-2lg px-2.5 py-2 text-body-medium transition-colors duration-150 ease",
                  collapsed && "relative justify-center px-1.5",
                  active
                    ? "neu-pill-active bg-accent-600 text-white hover:brightness-[1.03] hover:text-white"
                    : "text-text-secondary hover:bg-background-secondary-hover hover:text-text-primary",
                )}
              >
                <Icon
                  className={cx(
                    "size-[18px] shrink-0",
                    active ? "text-white" : "text-foreground-icon-secondary",
                  )}
                  aria-hidden
                />
                <span className={cx("truncate", collapsed && "sr-only")}>{itemLabel}</span>
                {count ? (
                  <Counter
                    color={active ? "primary" : "neutral"}
                    className={cx(
                      "ml-auto tabular-nums",
                      collapsed && "absolute top-0.5 right-0.5 ml-0",
                    )}
                  >
                    {count}
                    <span className="sr-only"> waiting</span>
                  </Counter>
                ) : null}
              </Link>
            );
          })}
        </div>
      ))}
    </nav>
  );
}
