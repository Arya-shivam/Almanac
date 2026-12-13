"use client";

import { GrainGradient } from "@paper-design/shaders-react";
import { useEffect, useState, useSyncExternalStore } from "react";

import type { ColorScheme } from "@/lib/ui-preferences";

const DARK_QUERY = "(prefers-color-scheme: dark)";
const REDUCED_MOTION_QUERY = "(prefers-reduced-motion: reduce)";

const LIGHT_PALETTE = {
  colorBack: "#fafbfd",
  colors: ["#e4eeff", "#eae9ff", "#e2f5ff", "#eef9dc"],
};

const DARK_PALETTE = {
  colorBack: "#0b0d12",
  colors: ["#172554", "#1e1b4b", "#0f293d", "#14291e"],
};

function subscribeScheme(listener: () => void) {
  const observer = new MutationObserver(listener);
  observer.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ["class", "data-theme"],
  });
  const media = typeof window !== "undefined" ? window.matchMedia?.(DARK_QUERY) : undefined;
  media?.addEventListener("change", listener);
  return () => {
    observer.disconnect();
    media?.removeEventListener("change", listener);
  };
}

function getClientScheme(): ColorScheme {
  if (document.documentElement.classList.contains("dark")) return "dark";
  const chosen = document.documentElement.dataset.theme;
  if (chosen === "dark" || chosen === "light") return chosen;
  return typeof window !== "undefined" && window.matchMedia?.(DARK_QUERY).matches ? "dark" : "light";
}

function subscribeReducedMotion(listener: () => void) {
  const media = typeof window !== "undefined" ? window.matchMedia?.(REDUCED_MOTION_QUERY) : undefined;
  media?.addEventListener("change", listener);
  return () => media?.removeEventListener("change", listener);
}

function getReducedMotion(): boolean {
  return typeof window !== "undefined" && Boolean(window.matchMedia?.(REDUCED_MOTION_QUERY).matches);
}

/**
 * Ambient Paper Design WebGL GrainGradient canvas behind the floating sidebar
 * and tactile Bento workspace. Adapts live to light/dark mode, caps pixel count
 * for low GPU usage, and freezes cleanly under prefers-reduced-motion.
 */
export function ShaderBackdrop({ serverScheme }: { serverScheme?: ColorScheme }) {
  const [mounted, setMounted] = useState(false);
  const scheme = useSyncExternalStore(
    subscribeScheme,
    getClientScheme,
    () => serverScheme ?? "light",
  );
  const reducedMotion = useSyncExternalStore(
    subscribeReducedMotion,
    getReducedMotion,
    () => false,
  );

  useEffect(() => {
    setMounted(true);
  }, []);

  const palette = scheme === "dark" ? DARK_PALETTE : LIGHT_PALETTE;

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-0 overflow-hidden select-none print:hidden"
      style={{ backgroundColor: palette.colorBack }}
    >
      {mounted && (
        <GrainGradient
          width="100%"
          height="100%"
          colorBack={palette.colorBack}
          colors={palette.colors}
          shape="corners"
          softness={0.88}
          intensity={0.34}
          noise={0.2}
          speed={reducedMotion ? 0 : 0.14}
          scale={1.15}
          minPixelRatio={1}
          maxPixelCount={960 * 540}
          style={{ width: "100%", height: "100%" }}
        />
      )}
    </div>
  );
}
