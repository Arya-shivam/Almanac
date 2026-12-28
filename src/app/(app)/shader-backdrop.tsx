"use client";

import { useEffect, useRef, useState } from "react";

import { attachSpaceShader, type SpaceShaderController } from "@/lib/space-shader";
import {
  BACKDROP_SHADER_EVENT,
  DEFAULT_BACKDROP_SHADER,
  parseBackdropShader,
  readClientBackdropShader,
  type BackdropShader,
  type ColorScheme,
} from "@/lib/ui-preferences";

const DARK_QUERY = "(prefers-color-scheme: dark)";

function resolveActiveScheme(fallback?: ColorScheme): ColorScheme {
  if (typeof document === "undefined") return fallback ?? "light";
  const root = document.documentElement;
  if (root.classList.contains("dark") || root.dataset.theme === "dark") return "dark";
  if (root.dataset.theme === "light") return "light";
  return window.matchMedia?.(DARK_QUERY).matches ? "dark" : "light";
}

/**
 * Ambient space-themed WebGL1 shader backdrop layered cleanly over the theme-locked
 * CSS `.almanac-backdrop` base. If WebGL is unavailable or Windows WebView2 drops
 * the GPU context after sleep, the canvas fades smoothly to reveal `.almanac-backdrop`
 * underneath — guaranteeing zero whiteouts — and auto-restores when WebGL recovers.
 */
export function ShaderBackdrop({
  serverScheme,
  serverPreset = DEFAULT_BACKDROP_SHADER,
}: {
  serverScheme?: ColorScheme;
  serverPreset?: BackdropShader;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const controllerRef = useRef<SpaceShaderController | null>(null);
  const [preset, setPreset] = useState<BackdropShader>(serverPreset);
  const [scheme, setScheme] = useState<ColorScheme>(() => serverScheme ?? "dark");
  const [webglReady, setWebglReady] = useState(false);

  const stateRef = useRef<{ preset: BackdropShader; scheme: ColorScheme }>({
    preset,
    scheme,
  });
  stateRef.current = { preset, scheme };

  // Keep scheme synchronized with `.dark`, `data-theme`, and system preference.
  useEffect(() => {
    const syncScheme = () => setScheme(resolveActiveScheme(serverScheme));
    syncScheme();

    const observer = new MutationObserver(syncScheme);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["class", "data-theme"],
    });

    const media = window.matchMedia?.(DARK_QUERY);
    media?.addEventListener("change", syncScheme);

    return () => {
      observer.disconnect();
      media?.removeEventListener("change", syncScheme);
    };
  }, [serverScheme]);

  // Keep preset synchronized with cookie + instant switcher events.
  useEffect(() => {
    setPreset(readClientBackdropShader(serverPreset));

    const onPresetChange = (event: Event) => {
      const detail = (event as CustomEvent<BackdropShader>).detail;
      setPreset(parseBackdropShader(detail));
    };
    window.addEventListener(BACKDROP_SHADER_EVENT, onPresetChange);
    return () => window.removeEventListener(BACKDROP_SHADER_EVENT, onPresetChange);
  }, [serverPreset]);

  // Mount/unmount WebGL1 loop whenever switching between shader presets and `none`.
  const enabled = preset !== "none";
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!enabled || !canvas) {
      controllerRef.current = null;
      setWebglReady(false);
      return;
    }

    const controller = attachSpaceShader(
      canvas,
      () => ({
        preset: stateRef.current.preset === "none" ? "nebula" : stateRef.current.preset,
        scheme: stateRef.current.scheme,
      }),
      {
        maxDpr: 1.5,
        frameIntervalMs: 33,
        onReadyChange: setWebglReady,
      },
    );
    controllerRef.current = controller;
    return () => {
      controllerRef.current = null;
      controller.dispose();
    };
  }, [enabled]);

  // Repaint immediately when switching presets or toggling dark/light theme.
  useEffect(() => {
    controllerRef.current?.redraw();
  }, [preset, scheme]);

  return (
    <div
      aria-hidden="true"
      className="almanac-backdrop pointer-events-none fixed inset-0 z-0 overflow-hidden select-none print:hidden"
    >
      {enabled && (
        <canvas
          ref={canvasRef}
          className="h-full w-full transition-opacity duration-500 ease-out"
          style={{ opacity: webglReady ? 1 : 0 }}
        />
      )}
    </div>
  );
}
