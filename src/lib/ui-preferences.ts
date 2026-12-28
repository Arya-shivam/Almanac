// How the app looks, as the browser last chose it: the colour scheme,
// the ambient space shader backdrop, and whether the sidebar is collapsed.
// All live in cookies, so the server renders the right one from the first
// paint, with no flash and no inline script. Read on the server and client alike.

export const COLOR_SCHEME_COOKIE = "dossier_theme";
export const SIDEBAR_COOKIE = "dossier_sidebar";
export const BACKDROP_SHADER_COOKIE = "dossier_backdrop";
export const BACKDROP_SHADER_EVENT = "almanac:backdrop-change";

export type ColorScheme = "light" | "dark";

export type BackdropShader = "nebula" | "horizon" | "aurora" | "none";

export const DEFAULT_BACKDROP_SHADER: BackdropShader = "nebula";

export const BACKDROP_SHADER_OPTIONS: ReadonlyArray<{
  id: BackdropShader;
  label: string;
  darkLabel: string;
  lightLabel: string;
  description: string;
}> = [
  {
    id: "nebula",
    label: "Nebula",
    darkLabel: "Deep Nebula",
    lightLabel: "Solar Nebula",
    description: "Drifting indigo-violet cosmic dust in Dark mode; sunlit periwinkle & orchid mist in Light mode.",
  },
  {
    id: "horizon",
    label: "Orbital Horizon",
    darkLabel: "Orbital Horizon",
    lightLabel: "Orbital Sunrise",
    description: "Curved planetary rim with atmospheric blue-gold corona in Dark mode; ISS-cupola sunrise in Light mode.",
  },
  {
    id: "aurora",
    label: "Cosmic Aurora",
    darkLabel: "Cosmic Aurora",
    lightLabel: "Daylight Aurora",
    description: "Solar-wind ribbons across a starry midnight sky in Dark mode; pastel glacier-cyan ribbons in Light mode.",
  },
  {
    id: "none",
    label: "Minimal",
    darkLabel: "Minimal (CSS)",
    lightLabel: "Minimal (CSS)",
    description: "Static ambient CSS corner-glow backdrop with WebGL disabled.",
  },
];

/** The scheme the sidebar's switch chose; undefined follows the system. */
export function parseColorScheme(value: string | undefined): ColorScheme | undefined {
  return value === "light" || value === "dark" ? value : undefined;
}

/** The space shader preset chosen by the user; defaults to Nebula. */
export function parseBackdropShader(value: string | undefined): BackdropShader {
  if (value === "nebula" || value === "horizon" || value === "aurora" || value === "none") {
    return value;
  }
  return DEFAULT_BACKDROP_SHADER;
}

/** Whether the sidebar was left collapsed. */
export function parseSidebarCollapsed(value: string | undefined): boolean {
  return value === "collapsed";
}

const YEAR_SECONDS = 365 * 24 * 60 * 60;

/** Remembers a preference for a year, from the browser. */
export function rememberPreference(name: string, value: string): void {
  document.cookie = `${name}=${value}; path=/; max-age=${YEAR_SECONDS}; samesite=lax`;
}

/** Reads the current backdrop preset cookie on the client. */
export function readClientBackdropShader(fallback: BackdropShader = DEFAULT_BACKDROP_SHADER): BackdropShader {
  if (typeof document === "undefined") return fallback;
  const match = document.cookie.match(new RegExp(`(?:^|;\\s*)${BACKDROP_SHADER_COOKIE}=([^;]+)`));
  return parseBackdropShader(match?.[1] ?? fallback);
}

/** Saves the backdrop shader choice and notifies all mounted shader canvases immediately. */
export function setBackdropShaderPreference(preset: BackdropShader): void {
  if (typeof document === "undefined") return;
  rememberPreference(BACKDROP_SHADER_COOKIE, preset);
  window.dispatchEvent(new CustomEvent<BackdropShader>(BACKDROP_SHADER_EVENT, { detail: preset }));
}
