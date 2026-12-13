import { useId } from "react";

import { cx } from "@/utils/cx";

/**
 * Almanac's bespoke emblem: a sculpted celestial compass prism & Polaris north-star
 * over a horizon arc inside a subtly beveled satin squircle. Matches src/app/icon.svg.
 * Decorative: pair with the "Almanac" wordmark.
 */
export function BrandMark({ className }: { className?: string }) {
  const uid = useId().replace(/:/g, "");
  const bgId = `almanac-bg-${uid}`;
  const sheenId = `almanac-sheen-${uid}`;
  const rimId = `almanac-rim-${uid}`;
  const starId = `almanac-star-${uid}`;

  return (
    <svg
      viewBox="0 0 64 64"
      fill="none"
      aria-hidden="true"
      className={cx("size-8 shrink-0 drop-shadow-[0_2px_4px_rgba(37,99,235,0.28)]", className)}
    >
      <defs>
        <linearGradient id={bgId} x1="8" y1="4" x2="56" y2="60" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#1E3A8A" />
          <stop offset="52%" stopColor="#2563EB" />
          <stop offset="100%" stopColor="#1D4ED8" />
        </linearGradient>
        <radialGradient id={sheenId} cx="0" cy="0" r="1" gradientUnits="userSpaceOnUse" gradientTransform="translate(20 12) rotate(52) scale(48 44)">
          <stop offset="0%" stopColor="#93C5FD" stopOpacity="0.42" />
          <stop offset="55%" stopColor="#60A5FA" stopOpacity="0.06" />
          <stop offset="100%" stopColor="#1E3A8A" stopOpacity="0" />
        </radialGradient>
        <linearGradient id={rimId} x1="32" y1="1" x2="32" y2="63" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.5" />
          <stop offset="50%" stopColor="#FFFFFF" stopOpacity="0.08" />
          <stop offset="100%" stopColor="#0F172A" stopOpacity="0.32" />
        </linearGradient>
        <linearGradient id={starId} x1="32" y1="11" x2="32" y2="30" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFFFFF" />
          <stop offset="100%" stopColor="#DBEAFE" />
        </linearGradient>
      </defs>

      {/* Sculpted satin squircle */}
      <rect width="64" height="64" rx="16" fill={`url(#${bgId})`} />
      <rect width="64" height="64" rx="16" fill={`url(#${sheenId})`} />
      <rect x="0.75" y="0.75" width="62.5" height="62.5" rx="15.25" stroke={`url(#${rimId})`} strokeWidth="1.5" />

      {/* Subtle celestial orbital ring */}
      <circle cx="32" cy="34" r="19" stroke="#FFFFFF" strokeOpacity="0.16" strokeWidth="1.5" strokeDasharray="3 4" />

      {/* Horizon / sundial arc anchoring the base */}
      <path
        d="M15.5 46.5C20.2 41.9 25.8 39.5 32 39.5C38.2 39.5 43.8 41.9 48.5 46.5"
        stroke="#BFDBFE"
        strokeOpacity="0.6"
        strokeWidth="2.4"
        strokeLinecap="round"
      />

      {/* Open-apex geometric compass prism ("A" trajectory) */}
      <path
        d="M19.5 48L29.1 24.4M44.5 48L34.9 24.4"
        stroke="#FFFFFF"
        strokeWidth="4.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />

      {/* Illuminated 4-point Polaris north-star at the apex */}
      <path
        d="M32 10.5L34.25 17.75L41.5 20L34.25 22.25L32 29.5L29.75 22.25L22.5 20L29.75 17.75L32 10.5Z"
        fill={`url(#${starId})`}
      />
    </svg>
  );
}
