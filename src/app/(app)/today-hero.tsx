"use client";

import {
  RiCloudyLine,
  RiDropLine,
  RiFoggyLine,
  RiMapPin2Line,
  RiMoonClearLine,
  RiRainyLine,
  RiSnowyLine,
  RiSunCloudyLine,
  RiSunLine,
  RiThunderstormsLine,
  RiWindyLine,
} from "@remixicon/react";
import { useEffect, useState, useSyncExternalStore } from "react";

import type { WeatherMood, WeatherPayload, WeatherSeason } from "@/app/api/weather/route";
import { ALMANAC_QUOTES, dailyQuoteIndex } from "@/lib/almanac-quotes";
import type { DayPeriod } from "@/lib/greeting";
import type { ColorScheme } from "@/lib/ui-preferences";
import { cx } from "@/utils/cx";

import { Greeting } from "./greeting";
import { RealisticSky } from "./realistic-sky";

const DARK_QUERY = "(prefers-color-scheme: dark)";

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

function WeatherIcon({ mood, className }: { mood: WeatherMood; className?: string }) {
  switch (mood) {
    case "clear-day":
      return <RiSunLine className={className} aria-hidden />;
    case "partly-cloudy":
      return <RiSunCloudyLine className={className} aria-hidden />;
    case "clear-night":
      return <RiMoonClearLine className={className} aria-hidden />;
    case "rain":
      return <RiRainyLine className={className} aria-hidden />;
    case "storm":
      return <RiThunderstormsLine className={className} aria-hidden />;
    case "snow":
      return <RiSnowyLine className={className} aria-hidden />;
    case "fog":
      return <RiFoggyLine className={className} aria-hidden />;
    case "cloudy":
    default:
      return <RiCloudyLine className={className} aria-hidden />;
  }
}

function defaultMoodForPeriod(period: DayPeriod): WeatherMood {
  return period === "evening" ? "clear-night" : "clear-day";
}

function defaultSeasonForDate(date: Date): WeatherSeason {
  const m = date.getMonth();
  if (m === 11 || m <= 1) return "winter";
  if (m >= 2 && m <= 4) return "spring";
  if (m >= 5 && m <= 7) return "summer";
  return "autumn";
}

function formatClock(date: Date, timeZone?: string) {
  try {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone,
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hour12: true,
    }).formatToParts(date);
    const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
    return {
      hm: `${get("hour")}:${get("minute")}`,
      sec: get("second"),
      dayPeriod: get("dayPeriod"),
    };
  } catch {
    return { hm: "--:--", sec: "00", dayPeriod: "" };
  }
}

function formatDayLine(date: Date, timeZone?: string) {
  try {
    return new Intl.DateTimeFormat("en-US", {
      timeZone,
      weekday: "long",
      month: "short",
      day: "numeric",
    }).format(date);
  } catch {
    return "";
  }
}

/**
 * Today Realistic Weather Hero Block:
 * A live atmospheric window into the actual sky outside right now — crisp cerulean
 * winter sun with sparkling GodRays & lens flare, drifting clouds, rain, or starry night —
 * paired with a live clock, real synced weather telemetry, and a randomly rotated quote.
 */
export function TodayHero({
  firstName,
  period,
  summary,
  timeZone,
}: {
  firstName: string;
  period: DayPeriod;
  summary: string;
  timeZone?: string;
}) {
  const [mounted, setMounted] = useState(false);
  const [now, setNow] = useState<Date | null>(null);
  const [weather, setWeather] = useState<WeatherPayload | null>(null);
  const [quoteIdx, setQuoteIdx] = useState<number>(() => dailyQuoteIndex());

  const scheme = useSyncExternalStore(subscribeScheme, getClientScheme, () => "light");
  const isDarkUi = scheme === "dark";

  // Live 1-second clock + random quote on load (rotates quietly every 10 minutes)
  useEffect(() => {
    setMounted(true);
    setNow(new Date());
    setQuoteIdx(Math.floor(Math.random() * ALMANAC_QUOTES.length));

    const clockId = window.setInterval(() => setNow(new Date()), 1000);
    const quoteId = window.setInterval(
      () => setQuoteIdx(Math.floor(Math.random() * ALMANAC_QUOTES.length)),
      10 * 60 * 1000,
    );
    return () => {
      window.clearInterval(clockId);
      window.clearInterval(quoteId);
    };
  }, []);

  // Automatically sync live local weather on mount and every 15 minutes
  useEffect(() => {
    if (typeof window === "undefined" || typeof window.fetch !== "function") return;
    let active = true;

    const syncWeather = async () => {
      try {
        const res = await fetch("/api/weather?v=2", { cache: "no-store" });
        if (!res.ok) return;
        const data = (await res.json()) as WeatherPayload;
        if (active && data && typeof data.temperatureC === "number") {
          setWeather(data);
        }
      } catch {
        // Offline or test environment: keep graceful default sky.
      }
    };

    void syncWeather();
    const weatherId = window.setInterval(() => {
      void syncWeather();
    }, 15 * 60 * 1000);

    return () => {
      active = false;
      window.clearInterval(weatherId);
    };
  }, []);

  const quote = ALMANAC_QUOTES[quoteIdx % ALMANAC_QUOTES.length] ?? ALMANAC_QUOTES[0]!;
  const activeMood: WeatherMood = weather?.mood ?? defaultMoodForPeriod(period);
  const season: WeatherSeason = weather?.season ?? defaultSeasonForDate(now ?? new Date());

  // Compute reasonable fallback solar progress from local clock before weather returns
  const fallbackSunProgress = (() => {
    if (activeMood === "clear-night") return null;
    if (!now) return 0.55;
    const h = now.getHours() + now.getMinutes() / 60;
    return Math.max(0.05, Math.min(0.95, (h - 6) / 12.5));
  })();
  const sunProgress = weather ? weather.sunProgress : fallbackSunProgress;

  // Inner Quote & Clock tiles follow the app's light/dark theme so they sit harmoniously
  // above the light BoardUI cards (never a heavy black brick on a light workspace).
  const darkPanels = isDarkUi || activeMood === "clear-night";

  const clock = now ? formatClock(now, timeZone) : null;
  const dayLine = now ? formatDayLine(now, timeZone) : "";

  return (
    <section
      aria-label="Daily atmosphere"
      className="neu-card relative overflow-hidden rounded-3xl border border-white/40 text-white shadow-[0_12px_34px_-16px_rgba(20,98,196,0.38)]"
    >
      {/* Realistic living sky: crisp blue winter afternoon, sparkling high sun, clouds, rain, or stars */}
      <RealisticSky
        mood={activeMood}
        sunProgress={sunProgress}
        cloudCoverHigh={weather?.cloudCoverHigh ?? 0}
        season={season}
        mounted={mounted}
      />

      {/* Delicate directional readability sheen behind the greeting (keeps sky vibrant!) */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-gradient-to-r from-sky-950/24 via-transparent to-sky-950/12 shadow-[inset_0_1px_0_0_rgba(255,255,255,0.5)]"
      />

      {/* Content grid */}
      <div className="relative z-10 grid grid-cols-1 gap-6 p-6 sm:p-7 lg:grid-cols-[minmax(0,1fr)_292px] lg:items-stretch">
        {/* LEFT: Editorial Greeting + Random Quote */}
        <div className="flex min-w-0 flex-col justify-between gap-5">
          <div className="flex flex-col gap-2">
            <div className="flex flex-wrap items-center gap-2.5 font-[family-name:var(--typeface-plex-mono)] text-[11px] font-medium tracking-[0.14em] text-white/90 uppercase drop-shadow-[0_1px_4px_rgba(12,54,112,0.35)]">
              {dayLine && <span>{dayLine}</span>}
              {dayLine && (
                <span aria-hidden className="text-white/55">
                  ·
                </span>
              )}
              <span className="font-sans text-caption-1-medium tracking-normal text-white/95 normal-case">
                {summary}
              </span>
            </div>

            <h1 className="font-[family-name:var(--typeface-newsreader)] text-[34px] leading-[1.08] font-medium tracking-[-0.02em] text-pretty text-white drop-shadow-[0_2px_14px_rgba(10,52,112,0.34)] sm:text-[44px]">
              <Greeting name={firstName} serverPeriod={period} />
            </h1>
          </div>

          {/* Crisp sunlit porcelain quote strip in light mode; high-contrast slate in dark/night mode */}
          <div
            className={cx(
              "flex flex-col gap-1.5 rounded-2xl border px-4 py-3.5",
              darkPanels
                ? "border-white/22 bg-slate-950/66 text-white shadow-[inset_0_1px_0_0_rgba(255,255,255,0.18)]"
                : "border-white/85 bg-white/80 text-slate-900 shadow-[inset_0_1px_0_0_rgba(255,255,255,1),0_8px_22px_-12px_rgba(12,54,112,0.22)]",
            )}
          >
            <blockquote
              className={cx(
                "font-[family-name:var(--typeface-newsreader)] text-[16px] leading-[1.45] italic sm:text-[17px]",
                darkPanels ? "text-white" : "text-slate-900",
              )}
            >
              &ldquo;{quote.text}&rdquo;
            </blockquote>
            <p
              className={cx(
                "text-caption-1-medium",
                darkPanels ? "text-slate-200" : "text-slate-600",
              )}
            >
              — {quote.author}
            </p>
          </div>
        </div>

        {/* RIGHT: Live Clock & Real Synced Weather Readout */}
        <div
          className={cx(
            "flex flex-col justify-between gap-4 rounded-2xl border p-4",
            darkPanels
              ? "border-white/22 bg-slate-950/66 text-white shadow-[inset_0_1px_0_0_rgba(255,255,255,0.18)]"
              : "border-white/88 bg-white/82 text-slate-900 shadow-[inset_0_1px_0_0_rgba(255,255,255,1),0_8px_22px_-12px_rgba(12,54,112,0.24)]",
          )}
        >
          {/* Live Digital Clock */}
          <div className="flex items-baseline justify-between gap-2">
            <div className="flex items-baseline gap-1 font-[family-name:var(--typeface-plex-mono)] tabular-nums">
              <span
                className={cx(
                  "text-[38px] leading-none font-medium tracking-[-0.04em] sm:text-[42px]",
                  darkPanels ? "text-white" : "text-slate-900",
                )}
              >
                {clock ? clock.hm : "--:--"}
              </span>
              {clock && (
                <span
                  className={cx(
                    "text-[15px] font-normal",
                    darkPanels ? "text-slate-300" : "text-slate-500",
                  )}
                >
                  :{clock.sec}
                </span>
              )}
            </div>
            {clock?.dayPeriod && (
              <span
                className={cx(
                  "rounded-md border px-2 py-0.5 font-[family-name:var(--typeface-plex-mono)] text-[11px] font-medium tracking-wider",
                  darkPanels
                    ? "border-white/22 bg-white/14 text-white"
                    : "border-slate-200/90 bg-slate-100/90 text-slate-700",
                )}
              >
                {clock.dayPeriod}
              </span>
            )}
          </div>

          {/* Real Synced Weather Telemetry */}
          <div
            className={cx(
              "flex flex-col gap-2.5 border-t pt-3",
              darkPanels ? "border-white/18" : "border-slate-200/80",
            )}
          >
            <div className="flex items-center gap-2.5">
              <span
                className={cx(
                  "neu-icon-tile grid size-10 shrink-0 place-items-center rounded-xl border",
                  darkPanels
                    ? "border-white/20 bg-white/14 text-amber-200"
                    : activeMood === "clear-day" || activeMood === "partly-cloudy"
                      ? "border-amber-200/80 bg-gradient-to-b from-amber-50 to-amber-100/80 text-amber-500"
                      : "border-sky-200/80 bg-gradient-to-b from-sky-50 to-sky-100/80 text-sky-600",
                )}
              >
                <WeatherIcon mood={activeMood} className="size-5" />
              </span>
              <div className="flex min-w-0 flex-col">
                <div className="flex items-baseline gap-1.5">
                  <span
                    className={cx(
                      "font-[family-name:var(--typeface-plex-mono)] text-[22px] leading-none font-medium tabular-nums",
                      darkPanels ? "text-white" : "text-slate-900",
                    )}
                  >
                    {weather ? `${weather.temperatureC}°` : "—"}
                  </span>
                  <span
                    className={cx(
                      "truncate text-body-2-medium",
                      darkPanels ? "text-white" : "text-slate-800",
                    )}
                  >
                    {weather?.condition ?? "Syncing sky…"}
                  </span>
                </div>
                <div
                  className={cx(
                    "mt-0.5 flex items-center gap-1 text-caption-1-regular",
                    darkPanels ? "text-slate-200" : "text-slate-600",
                  )}
                >
                  <RiMapPin2Line className="size-3 shrink-0" aria-hidden />
                  <span className="truncate">{weather?.city ?? "Detecting location"}</span>
                </div>
              </div>
            </div>

            {weather && (
              <div
                className={cx(
                  "flex flex-wrap items-center gap-3 font-[family-name:var(--typeface-plex-mono)] text-[11px] tabular-nums",
                  darkPanels ? "text-slate-200" : "text-slate-600",
                )}
              >
                {weather.highC !== null && weather.lowC !== null && (
                  <span>
                    H {weather.highC}° · L {weather.lowC}°
                  </span>
                )}
                {weather.humidity !== null && (
                  <span className="inline-flex items-center gap-0.5">
                    <RiDropLine className="size-3" aria-hidden />
                    {weather.humidity}%
                  </span>
                )}
                <span className="inline-flex items-center gap-0.5">
                  <RiWindyLine className="size-3" aria-hidden />
                  {weather.windKmh} km/h
                </span>
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
