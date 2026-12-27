import type { ColorScheme } from "@/lib/ui-preferences";

/**
 * Pure-CSS ambient backdrop behind the floating sidebar and tactile Bento workspace.
 * Styled directly via `.almanac-backdrop` and `.dark .almanac-backdrop` in `globals.css`
 * so the canvas is always 100% locked to the active theme with zero hydration mismatch
 * and zero WebGL context-loss whiteouts in Windows WebView2.
 */
export function ShaderBackdrop(_props: { serverScheme?: ColorScheme }) {
  return (
    <div
      aria-hidden="true"
      className="almanac-backdrop pointer-events-none fixed inset-0 z-0 overflow-hidden select-none print:hidden"
    />
  );
}
