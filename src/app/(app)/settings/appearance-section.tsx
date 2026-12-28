"use client";

import { RiCheckLine, RiMoonLine, RiSparkling2Line, RiSunLine } from "@remixicon/react";
import { useEffect, useRef, useState } from "react";

import { attachSpaceShader, type SpaceShaderController, type SpaceShaderPreset } from "@/lib/space-shader";
import {
  BACKDROP_SHADER_EVENT,
  BACKDROP_SHADER_OPTIONS,
  COLOR_SCHEME_COOKIE,
  DEFAULT_BACKDROP_SHADER,
  parseBackdropShader,
  readClientBackdropShader,
  rememberPreference,
  setBackdropShaderPreference,
  type BackdropShader,
  type ColorScheme,
} from "@/lib/ui-preferences";
import { cx } from "@/utils/cx";

import { SettingsSectionIntro } from "./settings-screen";

const DARK_QUERY = "(prefers-color-scheme: dark)";

function readActiveScheme(fallback?: ColorScheme): ColorScheme {
  if (typeof document === "undefined") return fallback ?? "dark";
  const root = document.documentElement;
  if (root.classList.contains("dark") || root.dataset.theme === "dark") return "dark";
  if (root.dataset.theme === "light") return "light";
  return window.matchMedia?.(DARK_QUERY).matches ? "dark" : "light";
}

function ShaderThumbnail({
  preset,
  scheme,
  index,
}: {
  preset: BackdropShader;
  scheme: ColorScheme;
  index: number;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const controllerRef = useRef<SpaceShaderController | null>(null);
  const stateRef = useRef<{ preset: SpaceShaderPreset; scheme: ColorScheme }>({
    preset: preset === "none" ? "nebula" : preset,
    scheme,
  });
  stateRef.current = {
    preset: preset === "none" ? "nebula" : preset,
    scheme,
  };

  useEffect(() => {
    const canvas = canvasRef.current;
    if (preset === "none" || !canvas) {
      controllerRef.current = null;
      return;
    }
    const ctrl = attachSpaceShader(canvas, () => stateRef.current, {
      maxDpr: 1.25,
      frameIntervalMs: 50,
      timeOffset: 4.2 + index * 1.9,
    });
    controllerRef.current = ctrl;
    return () => {
      controllerRef.current = null;
      ctrl.dispose();
    };
  }, [preset, index]);

  useEffect(() => {
    controllerRef.current?.redraw();
  }, [scheme]);

  if (preset === "none") {
    return (
      <div
        className={cx(
          "relative h-28 w-full overflow-hidden rounded-xl border border-line-card",
          scheme === "dark" ? "bg-[#0b0d12]" : "bg-[#fafbfd]",
        )}
        style={{
          backgroundImage:
            scheme === "dark"
              ? "radial-gradient(62% 52% at 10% 10%, rgba(23, 37, 84, 0.52) 0%, transparent 72%), radial-gradient(56% 48% at 92% 90%, rgba(30, 27, 75, 0.48) 0%, transparent 72%)"
              : "radial-gradient(62% 52% at 10% 10%, rgba(228, 238, 255, 0.92) 0%, transparent 72%), radial-gradient(56% 48% at 92% 90%, rgba(234, 233, 255, 0.86) 0%, transparent 72%)",
        }}
      >
        <div className="absolute right-2.5 bottom-2 rounded-full border border-line-field bg-card/80 px-2 py-0.5 text-[10px] font-medium text-muted backdrop-blur-sm">
          Pure CSS
        </div>
      </div>
    );
  }

  return (
    <div
      className={cx(
        "relative h-28 w-full overflow-hidden rounded-xl border border-line-card",
        scheme === "dark" ? "bg-[#060913]" : "bg-[#f2f6fd]",
      )}
    >
      <canvas ref={canvasRef} className="h-full w-full" />
    </div>
  );
}

/**
 * Settings → Appearance: theme switch + live WebGL space backdrop picker.
 * Every space shader automatically adapts between dedicated Dark & Light palettes.
 */
export function AppearanceSection({
  initialScheme,
  initialPreset = DEFAULT_BACKDROP_SHADER,
}: {
  initialScheme?: ColorScheme;
  initialPreset?: BackdropShader;
}) {
  const [scheme, setScheme] = useState<ColorScheme>(initialScheme ?? "dark");
  const [preset, setPreset] = useState<BackdropShader>(initialPreset);

  useEffect(() => {
    const syncScheme = () => setScheme(readActiveScheme(initialScheme));
    syncScheme();

    const observer = new MutationObserver(syncScheme);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["class", "data-theme"],
    });

    setPreset(readClientBackdropShader(initialPreset));
    const onBackdropChange = (event: Event) => {
      const detail = (event as CustomEvent<BackdropShader>).detail;
      setPreset(parseBackdropShader(detail));
    };
    window.addEventListener(BACKDROP_SHADER_EVENT, onBackdropChange);

    return () => {
      observer.disconnect();
      window.removeEventListener(BACKDROP_SHADER_EVENT, onBackdropChange);
    };
  }, [initialScheme, initialPreset]);

  const chooseScheme = (next: ColorScheme) => {
    document.documentElement.dataset.theme = next;
    document.documentElement.classList.toggle("dark", next === "dark");
    rememberPreference(COLOR_SCHEME_COOKIE, next);
    setScheme(next);
  };

  const choosePreset = (next: BackdropShader) => {
    setPreset(next);
    setBackdropShaderPreference(next);
  };

  return (
    <div className="flex flex-col gap-6">
      <SettingsSectionIntro title="Appearance">
        Pick your workspace theme and ambient space background shader. Each space shader pairs a dedicated Dark-mode cosmos with an airy Light-mode sky and falls back cleanly to CSS if WebGL sleeps.
      </SettingsSectionIntro>

      {/* Theme Mode */}
      <section className="neu-card flex flex-col gap-3 rounded-2xl border border-line-card bg-card p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-ink">Color theme</h3>
            <p className="text-xs text-muted">
              Switching themes immediately updates both UI surfaces and the active space shader palette.
            </p>
          </div>
          <div className="inline-flex items-center gap-1 rounded-xl border border-line-field bg-card-inner p-1">
            <button
              type="button"
              onClick={() => chooseScheme("dark")}
              className={cx(
                "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors",
                scheme === "dark"
                  ? "bg-primary text-on-primary shadow-cta"
                  : "text-muted hover:text-ink",
              )}
            >
              <RiMoonLine className="size-3.5" aria-hidden />
              Dark
            </button>
            <button
              type="button"
              onClick={() => chooseScheme("light")}
              className={cx(
                "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors",
                scheme === "light"
                  ? "bg-primary text-on-primary shadow-cta"
                  : "text-muted hover:text-ink",
              )}
            >
              <RiSunLine className="size-3.5" aria-hidden />
              Light
            </button>
          </div>
        </div>
      </section>

      {/* Space Shader Picker */}
      <section className="neu-card flex flex-col gap-4 rounded-2xl border border-line-card bg-card p-5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <RiSparkling2Line className="size-4 text-primary-text" aria-hidden />
            <h3 className="text-sm font-semibold text-ink">Space background shader</h3>
          </div>
          <span className="rounded-full border border-line-field bg-card-inner px-2.5 py-0.5 text-[11px] font-medium text-muted">
            Previewing {scheme === "dark" ? "Dark" : "Light"} mode
          </span>
        </div>

        <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
          {BACKDROP_SHADER_OPTIONS.map((option, index) => {
            const active = preset === option.id;
            const variantName = scheme === "dark" ? option.darkLabel : option.lightLabel;
            return (
              <button
                key={option.id}
                type="button"
                onClick={() => choosePreset(option.id)}
                aria-pressed={active}
                className={cx(
                  "group flex flex-col gap-2.5 rounded-2xl border p-2.5 text-left transition-all duration-150",
                  active
                    ? "border-primary bg-selected/50 ring-1 ring-primary/40"
                    : "border-line-card bg-card-inner/70 hover:border-line-strong",
                )}
              >
                <ShaderThumbnail preset={option.id} scheme={scheme} index={index} />
                <div className="flex items-start justify-between gap-2 px-1">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-semibold text-ink">{variantName}</span>
                      {option.id !== "none" && (
                        <span className="rounded-full bg-hover px-1.5 py-0.5 text-[10px] font-medium text-muted">
                          {scheme === "dark" ? `Light: ${option.lightLabel}` : `Dark: ${option.darkLabel}`}
                        </span>
                      )}
                    </div>
                    <p className="mt-0.5 text-xs leading-relaxed text-muted">{option.description}</p>
                  </div>
                  <span
                    className={cx(
                      "mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full border transition-colors",
                      active
                        ? "border-primary bg-primary text-on-primary"
                        : "border-line-field bg-transparent text-transparent",
                    )}
                  >
                    <RiCheckLine className="size-3.5" aria-hidden />
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      </section>
    </div>
  );
}
