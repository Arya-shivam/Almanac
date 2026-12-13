"use client";

import { GodRays } from "@paper-design/shaders-react";
import { useId } from "react";

import type { WeatherMood, WeatherSeason } from "@/app/api/weather/route";

/**
 * Physically-inspired Rayleigh sky gradient driven by real weather, solar elevation, and season.
 */
function skyGradientFor(
  mood: WeatherMood,
  sunProgress: number | null,
  season: WeatherSeason,
): string {
  const goldenHour = sunProgress !== null && (sunProgress < 0.14 || sunProgress > 0.84);
  const lateAfternoon = sunProgress !== null && sunProgress > 0.72 && sunProgress <= 0.84;

  switch (mood) {
    case "clear-day": {
      if (goldenHour) {
        return "linear-gradient(180deg, #1b5ab0 0%, #3e87d8 36%, #8ec4f2 68%, #f5d29c 90%, #f9cc82 100%)";
      }
      if (lateAfternoon) {
        return "linear-gradient(180deg, #1363c6 0%, #2d8ae8 36%, #6ebdf9 70%, #cceaff 92%, #f8f1dc 100%)";
      }
      if (season === "winter") {
        // Crisp, clear winter afternoon blue sky: deep cobalt zenith to bright pale-blue horizon
        return "linear-gradient(180deg, #0f5ec4 0%, #247fe6 30%, #56aff8 64%, #9fd7ff 88%, #d2eeff 100%)";
      }
      return "linear-gradient(180deg, #1466cc 0%, #2f8be8 34%, #68b8f8 70%, #bce3ff 100%)";
    }
    case "partly-cloudy": {
      if (goldenHour) {
        return "linear-gradient(180deg, #215dad 0%, #498ad6 42%, #9ac4eb 74%, #f4d6a8 100%)";
      }
      return "linear-gradient(180deg, #176ccf 0%, #3992e8 38%, #7ac3f8 74%, #cce9ff 100%)";
    }
    case "cloudy":
      return "linear-gradient(180deg, #4b6d91 0%, #6d8fb2 44%, #9bb7d1 78%, #d2e2f0 100%)";
    case "rain":
      return "linear-gradient(180deg, #274161 0%, #3d5d82 44%, #5d7fa3 78%, #8aa5c2 100%)";
    case "storm":
      return "linear-gradient(180deg, #1a2540 0%, #2c3c5e 46%, #415578 82%, #5c7091 100%)";
    case "snow":
      return "linear-gradient(180deg, #476d96 0%, #6d95bc 44%, #a1c2de 78%, #dcebf7 100%)";
    case "fog":
      return "linear-gradient(180deg, #627e99 0%, #87a1b8 46%, #b4c8d9 78%, #dfe9f2 100%)";
    case "clear-night":
    default:
      return "linear-gradient(180deg, #0b1838 0%, #142b5c 48%, #22427d 84%, #315696 100%)";
  }
}

const RAIN_BACK = Array.from({ length: 24 }, (_, i) => ({
  left: `${(i * 4.4 + 1.1) % 100}%`,
  delay: `${-((i * 0.19) % 1.2)}s`,
  duration: `${0.95 + (i % 4) * 0.14}s`,
}));

const RAIN_FRONT = Array.from({ length: 18 }, (_, i) => ({
  left: `${(i * 5.7 + 2.3) % 100}%`,
  delay: `${-((i * 0.23) % 0.9)}s`,
  duration: `${0.58 + (i % 3) * 0.1}s`,
}));

const SNOW_FLAKES = Array.from({ length: 28 }, (_, i) => ({
  left: `${(i * 3.7 + (i % 4) * 1.4) % 100}%`,
  size: `${2 + (i % 4) * 1.1}px`,
  delay: `${-((i * 0.55) % 6)}s`,
  duration: `${4.8 + (i % 5) * 1.1}s`,
  opacity: 0.45 + (i % 4) * 0.14,
}));

const STARS = Array.from({ length: 34 }, (_, i) => ({
  left: `${(i * 17.3 + 4) % 97}%`,
  top: `${(i * 11.7 + 5) % 82}%`,
  size: `${1.3 + (i % 3) * 0.85}px`,
  delay: `${(i * 0.29) % 3.8}s`,
}));

/**
 * Photorealistic live sky backdrop for TodayHero:
 * - Sun core, Mie-scattering aureole, diffraction shimmer, and WebGL GodRays are all
 *   mounted on ONE exact shared origin (offsetX=0, offsetY=0 inside a centered square),
 *   so rays always radiate pixel-perfectly from the incandescent solar disc at any width.
 * - Soft optical lens flare lies along the true optical axis through the frame center.
 */
export function RealisticSky({
  mood,
  sunProgress,
  cloudCoverHigh = 0,
  season,
  mounted,
}: {
  mood: WeatherMood;
  sunProgress: number | null;
  cloudCoverHigh?: number;
  season: WeatherSeason;
  mounted: boolean;
}) {
  const uid = useId().replace(/:/g, "");
  const skyBg = skyGradientFor(mood, sunProgress, season);
  const isSunny = mood === "clear-day" || mood === "partly-cloudy";
  const p = sunProgress ?? 0.55;

  // Position the sun cleanly in the open upper sky corridor between greeting & clock card.
  const sunXPct = 38 + p * 28; // ~53-57% during midday/early afternoon
  const arcHeight = Math.sin(p * Math.PI);
  const sunYPct = 36 - arcHeight * 18; // ~18% high in sky at midday

  const isGolden = p < 0.14 || p > 0.84;

  // True optical lens-flare axis passes from the sun through the viewport center (50%, 50%).
  const dx = 50 - sunXPct;
  const dy = 50 - sunYPct;
  const flarePoint = (t: number) => ({
    left: `${sunXPct + dx * t}%`,
    top: `${sunYPct + dy * t}%`,
  });

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 overflow-hidden"
      style={{ background: skyBg }}
    >
      {/* 1. PIXEL-ALIGNED PHOTOREALISTIC SUN + RADIALLY MASKED GOD RAYS */}
      {isSunny && (
        <>
          {/* Atmospheric sky brightening surrounding the sun (Mie forward scattering) */}
          <div
            className="absolute size-[640px] -translate-x-1/2 -translate-y-1/2 rounded-full"
            style={{
              left: `${sunXPct}%`,
              top: `${sunYPct}%`,
              background: isGolden
                ? "radial-gradient(circle, rgba(255,244,214,0.45) 0%, rgba(255,212,138,0.2) 28%, rgba(186,230,253,0.08) 54%, transparent 72%)"
                : "radial-gradient(circle, rgba(255,255,255,0.48) 0%, rgba(236,248,255,0.22) 26%, rgba(168,218,255,0.09) 52%, transparent 72%)",
            }}
          />

          {/* Unified Sun Origin: WebGL GodRays + Photosphere + Starburst share exact (0,0) center */}
          <div
            className="absolute -translate-x-1/2 -translate-y-1/2"
            style={{ left: `${sunXPct}%`, top: `${sunYPct}%` }}
          >
            {/* Soft organic sunbeams centered at (0,0) with radial dissolve into the blue sky */}
            <div
              className="relative size-[540px] opacity-60 mix-blend-screen"
              style={{
                maskImage: "radial-gradient(circle, black 0%, black 22%, transparent 66%)",
                WebkitMaskImage: "radial-gradient(circle, black 0%, black 22%, transparent 66%)",
              }}
            >
              {mounted && (
                <GodRays
                  width={540}
                  height={540}
                  colorBack="#00000000"
                  colorBloom={isGolden ? "#ffe0a3" : "#ffffff"}
                  colors={
                    isGolden
                      ? ["#ffffff", "#ffebc2", "#ffd080", "#bae6fd"]
                      : ["#ffffff", "#fffcf0", "#e6f6ff", "#bae6fd"]
                  }
                  offsetX={0}
                  offsetY={0}
                  bloom={0.42}
                  intensity={mood === "clear-day" ? 0.42 : 0.28}
                  density={0.22}
                  spotty={0.55}
                  midSize={0.18}
                  midIntensity={0.48}
                  speed={0.18}
                  minPixelRatio={1}
                  maxPixelCount={540 * 540}
                  style={{ width: "100%", height: "100%" }}
                />
              )}
            </div>

            {/* Warm incandescent inner solar corona — smoothly feathered, no hard sticker edge */}
            <div
              className="absolute top-1/2 left-1/2 size-36 -translate-x-1/2 -translate-y-1/2 rounded-full"
              style={{
                background: isGolden
                  ? "radial-gradient(circle, rgba(255,255,255,1) 0%, rgba(255,247,214,0.88) 18%, rgba(255,220,145,0.42) 40%, rgba(255,196,112,0.1) 66%, transparent 82%)"
                  : "radial-gradient(circle, rgba(255,255,255,1) 0%, rgba(255,253,240,0.92) 16%, rgba(255,246,214,0.44) 36%, rgba(210,240,255,0.14) 62%, transparent 82%)",
              }}
            />

            {/* Blazing solar photosphere core */}
            <div
              className="almanac-sparkle-pulse absolute top-1/2 left-1/2 size-9 -translate-x-1/2 -translate-y-1/2 rounded-full"
              style={{
                background:
                  "radial-gradient(circle, #ffffff 0%, #ffffff 48%, rgba(255,252,235,0.75) 76%, rgba(255,252,235,0) 100%)",
                boxShadow: isGolden
                  ? "0 0 28px 10px rgba(255, 232, 175, 0.85)"
                  : "0 0 28px 10px rgba(255, 255, 255, 0.9)",
              }}
            />

            {/* Delicate, natural optical diffraction starburst centered pixel-perfectly on the sun */}
            <svg
              viewBox="0 0 200 200"
              className="almanac-sun-glint absolute top-1/2 left-1/2 size-48 -translate-x-1/2 -translate-y-1/2"
            >
              <defs>
                <linearGradient id={`spike-v-${uid}`} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#ffffff" stopOpacity="0" />
                  <stop offset="38%" stopColor="#ffffff" stopOpacity="0.45" />
                  <stop offset="50%" stopColor="#ffffff" stopOpacity="0.95" />
                  <stop offset="62%" stopColor="#ffffff" stopOpacity="0.45" />
                  <stop offset="100%" stopColor="#ffffff" stopOpacity="0" />
                </linearGradient>
                <linearGradient id={`spike-h-${uid}`} x1="0" y1="0" x2="1" y2="0">
                  <stop offset="0%" stopColor="#ffffff" stopOpacity="0" />
                  <stop offset="38%" stopColor="#ffffff" stopOpacity="0.45" />
                  <stop offset="50%" stopColor="#ffffff" stopOpacity="0.95" />
                  <stop offset="62%" stopColor="#ffffff" stopOpacity="0.45" />
                  <stop offset="100%" stopColor="#ffffff" stopOpacity="0" />
                </linearGradient>
              </defs>
              <polygon points="100,14 101.6,100 100,186 98.4,100" fill={`url(#spike-v-${uid})`} />
              <polygon points="14,100 100,98.4 186,100 100,101.6" fill={`url(#spike-h-${uid})`} />
              <g transform="rotate(60 100 100)" opacity="0.55">
                <polygon points="100,32 101.2,100 100,168 98.8,100" fill={`url(#spike-v-${uid})`} />
              </g>
              <g transform="rotate(-60 100 100)" opacity="0.55">
                <polygon points="100,32 101.2,100 100,168 98.8,100" fill={`url(#spike-v-${uid})`} />
              </g>
            </svg>
          </div>

          {/* Subtle chromatic optical lens-flare bokeh along the true sun->center axis */}
          <div
            className="absolute size-7 -translate-x-1/2 -translate-y-1/2 rounded-full opacity-55"
            style={{
              ...flarePoint(0.75),
              background:
                "radial-gradient(circle, rgba(255,255,255,0.28) 0%, rgba(186,230,253,0.22) 60%, rgba(253,230,138,0.18) 85%, transparent 100%)",
            }}
          />
          <div
            className="absolute size-12 -translate-x-1/2 -translate-y-1/2 rounded-full opacity-40"
            style={{
              ...flarePoint(1.45),
              background:
                "radial-gradient(circle, transparent 35%, rgba(147,197,253,0.2) 68%, rgba(254,240,138,0.22) 86%, transparent 100%)",
            }}
          />
          <div
            className="absolute size-3 -translate-x-1/2 -translate-y-1/2 rounded-full bg-amber-100/45"
            style={flarePoint(1.95)}
          />
        </>
      )}

      {/* 2. DELICATE HIGH-ALTITUDE WINTER CIRRUS WISPS */}
      {mood === "clear-day" && cloudCoverHigh > 20 && (
        <svg
          viewBox="0 0 1200 300"
          preserveAspectRatio="none"
          className="almanac-cirrus-drift absolute inset-0 h-full w-full opacity-40"
        >
          <defs>
            <linearGradient id={`cirrus-fade-${uid}`} x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stopColor="#ffffff" stopOpacity="0" />
              <stop offset="28%" stopColor="#ffffff" stopOpacity="0.58" />
              <stop offset="72%" stopColor="#ffffff" stopOpacity="0.45" />
              <stop offset="100%" stopColor="#ffffff" stopOpacity="0" />
            </linearGradient>
          </defs>
          <g fill={`url(#cirrus-fade-${uid})`}>
            <path d="M50 72 C175 62, 295 66, 425 74 C305 78, 185 80, 50 72 Z" />
            <path d="M100 82 C205 75, 315 78, 405 83 C300 86, 195 87, 100 82 Z" opacity="0.55" />
            <path d="M745 50 C875 40, 1005 44, 1155 54 C1025 58, 885 59, 745 50 Z" />
            <path d="M300 222 C455 212, 605 216, 755 224 C615 228, 460 229, 300 222 Z" opacity="0.48" />
          </g>
        </svg>
      )}

      {/* 3. CRISP SCULPTED CUMULUS CLOUDS (PARTLY CLOUDY, OVERCAST, RAIN, STORM) */}
      {(mood === "partly-cloudy" ||
        mood === "cloudy" ||
        mood === "rain" ||
        mood === "storm") && (
        <svg
          viewBox="0 0 1200 320"
          preserveAspectRatio="xMidYMid slice"
          className="almanac-cloud-band absolute inset-0 h-full w-full"
        >
          <defs>
            <linearGradient id={`cumulus-${uid}`} x1="0" y1="0" x2="0" y2="1">
              <stop
                offset="0%"
                stopColor={mood === "rain" || mood === "storm" ? "#dce6f2" : "#ffffff"}
                stopOpacity={mood === "partly-cloudy" ? "0.94" : "0.84"}
              />
              <stop
                offset="65%"
                stopColor={mood === "rain" || mood === "storm" ? "#94a9c2" : "#e8f4ff"}
                stopOpacity={mood === "partly-cloudy" ? "0.78" : "0.72"}
              />
              <stop
                offset="100%"
                stopColor={mood === "rain" || mood === "storm" ? "#5b718f" : "#9dc8f2"}
                stopOpacity="0.45"
              />
            </linearGradient>
          </defs>
          <g fill={`url(#cumulus-${uid})`}>
            <path d="M-20 265 C10 232, 65 222, 115 234 C145 194, 215 186, 262 214 C298 198, 355 208, 378 242 C412 246, 434 265, 434 282 L-20 282 Z" opacity="0.72" />
            <path d="M770 112 C792 86, 836 80, 868 94 C896 62, 954 58, 992 82 C1026 68, 1076 76, 1098 104 C1126 106, 1144 120, 1144 134 L770 134 Z" opacity="0.82" />
            {(mood === "cloudy" || mood === "rain" || mood === "storm") && (
              <>
                <path d="M290 92 C320 56, 384 48, 432 68 C472 34, 548 32, 594 62 C642 46, 706 58, 734 94 C762 98, 780 114, 780 128 L290 128 Z" opacity="0.78" />
                <path d="M510 250 C548 214, 616 206, 668 224 C710 190, 790 188, 840 218 C888 202, 954 214, 982 252 L510 252 Z" opacity="0.62" />
              </>
            )}
          </g>
        </svg>
      )}

      {/* 4. CRISP 2-DEPTH PARALLAX RAIN + STORM LIGHTNING */}
      {(mood === "rain" || mood === "storm") && (
        <>
          {RAIN_BACK.map((drop, i) => (
            <span
              key={`rb-${i}`}
              className="almanac-raindrop absolute -top-10 h-9 w-px rounded-full bg-gradient-to-b from-transparent via-sky-100/45 to-white/60"
              style={{
                left: drop.left,
                animationDelay: drop.delay,
                animationDuration: drop.duration,
              }}
            />
          ))}
          {RAIN_FRONT.map((drop, i) => (
            <span
              key={`rf-${i}`}
              className="almanac-raindrop absolute -top-12 h-14 w-[1.5px] rounded-full bg-gradient-to-b from-transparent via-sky-100/80 to-white/95"
              style={{
                left: drop.left,
                animationDelay: drop.delay,
                animationDuration: drop.duration,
              }}
            />
          ))}
          {mood === "storm" && (
            <div className="almanac-lightning absolute inset-0 bg-sky-100/25 mix-blend-screen" />
          )}
        </>
      )}

      {/* 5. CRISP SNOWFALL */}
      {mood === "snow" &&
        SNOW_FLAKES.map((flake, i) => (
          <span
            key={`sn-${i}`}
            className="almanac-snowflake absolute -top-3 rounded-full bg-white"
            style={{
              left: flake.left,
              width: flake.size,
              height: flake.size,
              opacity: flake.opacity,
              animationDelay: flake.delay,
              animationDuration: flake.duration,
            }}
          />
        ))}

      {/* 6. FOG LAYERS */}
      {mood === "fog" && (
        <div
          className="almanac-cloud-band absolute inset-0"
          style={{
            background:
              "linear-gradient(90deg, rgba(255,255,255,0.12) 0%, rgba(255,255,255,0.34) 45%, rgba(255,255,255,0.14) 100%)",
          }}
        />
      )}

      {/* 7. CLEAR NIGHT SKY: CRISP STARFIELD + CRESCENT MOON */}
      {mood === "clear-night" && (
        <>
          <svg
            viewBox="0 0 40 40"
            className="absolute top-7 right-[36%] size-9 text-amber-50 drop-shadow-[0_0_10px_rgba(224,242,254,0.6)]"
          >
            <path
              fill="currentColor"
              d="M25.8 27.6A12.4 12.4 0 0 1 13.8 11a12.5 12.5 0 0 1 1.6-6.1A13.6 13.6 0 1 0 33.4 26a12.3 12.3 0 0 1-7.6 1.6Z"
            />
          </svg>
          {STARS.map((star, i) => (
            <span
              key={`st-${i}`}
              className="almanac-star absolute rounded-full bg-white"
              style={{
                left: star.left,
                top: star.top,
                width: star.size,
                height: star.size,
                animationDelay: star.delay,
              }}
            />
          ))}
        </>
      )}
    </div>
  );
}
