"use client";

import { RiSparkling2Line } from "@remixicon/react";
import { useEffect, useState } from "react";

import {
  BACKDROP_SHADER_EVENT,
  BACKDROP_SHADER_OPTIONS,
  DEFAULT_BACKDROP_SHADER,
  parseBackdropShader,
  readClientBackdropShader,
  setBackdropShaderPreference,
  type BackdropShader,
} from "@/lib/ui-preferences";
import { cx } from "@/utils/cx";

import { useSidebarCollapsed } from "./sidebar-frame";

const CYCLE_ORDER: readonly BackdropShader[] = ["nebula", "horizon", "aurora", "none"];

/**
 * Quick 1-click sidebar switcher to cycle Almanac's ambient space shader
 * (Nebula → Orbital Horizon → Cosmic Aurora → Minimal CSS).
 */
export function BackdropToggle({ serverPreset = DEFAULT_BACKDROP_SHADER }: { serverPreset?: BackdropShader }) {
  const collapsed = useSidebarCollapsed();
  const [preset, setPreset] = useState<BackdropShader>(serverPreset);

  useEffect(() => {
    setPreset(readClientBackdropShader(serverPreset));
    const onChange = (event: Event) => {
      const detail = (event as CustomEvent<BackdropShader>).detail;
      setPreset(parseBackdropShader(detail));
    };
    window.addEventListener(BACKDROP_SHADER_EVENT, onChange);
    return () => window.removeEventListener(BACKDROP_SHADER_EVENT, onChange);
  }, [serverPreset]);

  const current = BACKDROP_SHADER_OPTIONS.find((item) => item.id === preset) ?? BACKDROP_SHADER_OPTIONS[0]!;
  const nextPreset = CYCLE_ORDER[(CYCLE_ORDER.indexOf(preset) + 1) % CYCLE_ORDER.length]!;
  const label = `Backdrop · ${current.label}`;

  return (
    <button
      type="button"
      onClick={() => setBackdropShaderPreference(nextPreset)}
      title={collapsed ? `${label} (click to switch)` : "Cycle space shader backdrop"}
      className={cx(
        "flex w-full items-center gap-2 rounded-2lg px-2.5 py-2 text-left text-body-2-medium text-text-secondary transition-colors duration-150 ease hover:bg-background-secondary-hover hover:text-text-primary",
        collapsed && "justify-center px-1.5",
      )}
    >
      <RiSparkling2Line className="size-4 shrink-0 text-foreground-icon-secondary" aria-hidden />
      <span className={cx("truncate", collapsed && "sr-only")}>{label}</span>
    </button>
  );
}
