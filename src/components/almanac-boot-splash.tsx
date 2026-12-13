"use client";

import { Heatmap } from "@paper-design/shaders-react";
import { useCallback, useEffect, useState } from "react";

import { cx } from "@/utils/cx";

const SESSION_KEY = "almanac:boot-splash-seen";
const DISPLAY_MS = 2400;
const EXIT_MS = 520;

const HEATMAP_COLORS = [
  "#112069",
  "#1f3ca3",
  "#3265e7",
  "#6bd8ff",
  "#ffe77a",
  "#ff9a1f",
  "#ff4d00",
];

/**
 * Full-bleed Almanac logo Heatmap shader visual (Paper Design WebGL shader).
 * Used both for the first-time session boot splash and cold-load fallback.
 */
export function AlmanacHeatmapCanvas({
  label = "Almanac",
  sublabel = "Preparing your workspace…",
  speed = 1,
  className,
}: {
  label?: string;
  sublabel?: string;
  speed?: number;
  className?: string;
}) {
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  return (
    <div
      className={cx(
        "relative flex h-full w-full items-center justify-center overflow-hidden bg-black text-white select-none",
        className,
      )}
    >
      <div className="relative h-full w-full max-w-[1280px] max-h-[720px]">
        {mounted && (
          <Heatmap
            width={1280}
            height={720}
            image="/almanac-logo-heatmap.svg"
            colors={HEATMAP_COLORS}
            colorBack="#000000"
            speed={speed}
            scale={0.75}
            angle={0}
            noise={0}
            innerGlow={0.5}
            outerGlow={0.5}
            contour={0.5}
            fit="contain"
            minPixelRatio={1}
            maxPixelCount={1280 * 720}
            style={{ width: "100%", height: "100%" }}
          />
        )}
      </div>

      <div className="pointer-events-none absolute inset-x-0 bottom-10 flex flex-col items-center gap-1.5 text-center">
        <span className="text-caption-1-semibold tracking-[0.28em] text-white/90 uppercase">
          {label}
        </span>
        <span className="text-caption-1-regular text-white/50">{sublabel}</span>
      </div>
    </div>
  );
}

/**
 * First-time session loading overlay: plays the Almanac Heatmap logo animation once
 * per browser / desktop app session, then fades cleanly into the workspace.
 * Clicking anywhere or pressing Escape dismisses it immediately.
 */
export function AlmanacBootSplash() {
  const [phase, setPhase] = useState<"hidden" | "showing" | "exiting">("hidden");
  const [reducedMotion, setReducedMotion] = useState(false);

  const dismiss = useCallback(() => {
    try {
      sessionStorage.setItem(SESSION_KEY, "1");
    } catch {
      // Ignore storage access errors in restricted contexts.
    }
    setPhase((prev) => (prev === "showing" ? "exiting" : prev));
  }, []);

  useEffect(() => {
    let seen = false;
    try {
      seen = sessionStorage.getItem(SESSION_KEY) === "1";
    } catch {
      seen = false;
    }
    if (seen) return;

    const prefersReduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
    setReducedMotion(prefersReduced);
    setPhase("showing");

    const holdTimer = window.setTimeout(
      () => dismiss(),
      prefersReduced ? 650 : DISPLAY_MS,
    );

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" || event.key === "Enter" || event.key === " ") {
        dismiss();
      }
    };
    window.addEventListener("keydown", onKeyDown);

    return () => {
      window.clearTimeout(holdTimer);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [dismiss]);

  useEffect(() => {
    if (phase !== "exiting") return;
    const doneTimer = window.setTimeout(() => setPhase("hidden"), EXIT_MS);
    return () => window.clearTimeout(doneTimer);
  }, [phase]);

  if (phase === "hidden") return null;

  return (
    <div
      role="status"
      aria-live="polite"
      aria-label="Loading Almanac"
      onClick={dismiss}
      className={cx(
        "fixed inset-0 z-[100] cursor-pointer bg-black transition-[opacity,filter] duration-500 ease-out print:hidden",
        phase === "exiting" ? "pointer-events-none opacity-0 blur-[4px]" : "opacity-100 blur-0",
      )}
    >
      <AlmanacHeatmapCanvas
        speed={reducedMotion ? 0 : 1}
        sublabel="Learning & Career · Click anywhere to continue"
      />
    </div>
  );
}
