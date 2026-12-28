"use client";

import { RiMoonLine, RiSunLine } from "@remixicon/react";
import { useEffect, useSyncExternalStore } from "react";

import { COLOR_SCHEME_COOKIE, rememberPreference, type ColorScheme } from "@/lib/ui-preferences";
import { cx } from "@/utils/cx";

import { useSidebarCollapsed } from "./sidebar-frame";

const DARK_QUERY = "(prefers-color-scheme: dark)";
const listeners = new Set<() => void>();

function applyDarkClass(scheme: ColorScheme) {
  document.documentElement.classList.toggle("dark", scheme === "dark");
}

function subscribe(listener: () => void) {
  const query = matchMedia(DARK_QUERY);
  const onMediaChange = () => {
    applyDarkClass(currentScheme());
    listener();
  };
  const observer = new MutationObserver(listener);
  observer.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ["class", "data-theme"],
  });
  query.addEventListener("change", onMediaChange);
  listeners.add(listener);
  return () => {
    observer.disconnect();
    query.removeEventListener("change", onMediaChange);
    listeners.delete(listener);
  };
}

/** The scheme showing now: the one chosen here, or else the system's. */
function currentScheme(): ColorScheme {
  const chosen = document.documentElement.dataset.theme;
  if (chosen === "light" || chosen === "dark") return chosen;
  return matchMedia(DARK_QUERY).matches ? "dark" : "light";
}

/**
 * The sidebar's light/dark switch. Keeps both `data-theme` (legacy light-dark tokens)
 * and `.dark` class (BoardUI semantic tokens) synchronized.
 */
export function ThemeToggle({ serverScheme }: { serverScheme?: ColorScheme }) {
  const collapsed = useSidebarCollapsed();
  const scheme = useSyncExternalStore(subscribe, currentScheme, () => serverScheme ?? "light");
  const next: ColorScheme = scheme === "dark" ? "light" : "dark";
  const label = next === "dark" ? "Dark mode" : "Light mode";
  const Icon = next === "dark" ? RiMoonLine : RiSunLine;

  useEffect(() => {
    applyDarkClass(scheme);
  }, [scheme]);

  const toggle = () => {
    document.documentElement.dataset.theme = next;
    applyDarkClass(next);
    rememberPreference(COLOR_SCHEME_COOKIE, next);
    listeners.forEach((listener) => listener());
  };

  return (
    <button
      type="button"
      onClick={toggle}
      title={collapsed ? label : undefined}
      className={cx(
        "flex w-full items-center gap-2 rounded-2lg px-2.5 py-2 text-left text-body-2-medium text-text-secondary transition-colors duration-150 ease hover:bg-background-secondary-hover hover:text-text-primary",
        collapsed && "justify-center px-1.5",
      )}
    >
      <Icon className="size-4 shrink-0 text-foreground-icon-secondary" aria-hidden />
      <span className={cx(collapsed && "sr-only")}>{label}</span>
    </button>
  );
}
