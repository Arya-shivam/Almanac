import { NextResponse } from "next/server";

export type WeatherMood =
  | "clear-day"
  | "partly-cloudy"
  | "clear-night"
  | "cloudy"
  | "rain"
  | "storm"
  | "snow"
  | "fog";

export type WeatherSeason = "winter" | "spring" | "summer" | "autumn";

export type WeatherPayload = {
  city: string;
  temperatureC: number;
  feelsLikeC: number;
  highC: number | null;
  lowC: number | null;
  humidity: number | null;
  cloudCover: number;
  cloudCoverHigh: number;
  directRadiation: number;
  windKmh: number;
  condition: string;
  mood: WeatherMood;
  isDay: boolean;
  /** 0 = sunrise, 0.5 = solar noon (highest sun), 1 = sunset; null at night. */
  sunProgress: number | null;
  season: WeatherSeason;
  live: boolean;
};

/**
 * Classifies live weather using both WMO code AND real solar/altitude physics
 * (direct_radiation + low/mid/high cloud layers). Prevents high thin cirrus
 * clouds with 600 W/m² blazing sunshine from being misclassified as dark overcast.
 */
function classifySky({
  code,
  isDay,
  cloudCoverLow,
  cloudCoverMid,
  cloudCoverHigh,
  directRadiation,
}: {
  code: number;
  isDay: boolean;
  cloudCoverLow: number;
  cloudCoverMid: number;
  cloudCoverHigh: number;
  directRadiation: number;
}): { condition: string; mood: WeatherMood } {
  if (code === 45 || code === 48) {
    return { condition: "Misty fog", mood: "fog" };
  }
  if ((code >= 51 && code <= 67) || (code >= 80 && code <= 82)) {
    return { condition: code <= 57 ? "Light drizzle" : "Rain showers", mood: "rain" };
  }
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) {
    return { condition: "Snowfall", mood: "snow" };
  }
  if (code >= 95 && code <= 99) {
    return { condition: "Thunderstorm", mood: "storm" };
  }

  if (!isDay) {
    if (cloudCoverLow >= 65 || cloudCoverMid >= 70) {
      return { condition: "Cloudy night", mood: "cloudy" };
    }
    return { condition: code === 0 ? "Clear night" : "Mostly clear", mood: "clear-night" };
  }

  // Daytime non-precipitation: trust direct solar radiation & low/mid cloud deck.
  const lowMidCover = Math.max(cloudCoverLow, cloudCoverMid);
  if (directRadiation >= 350 && lowMidCover < 35) {
    return {
      condition: cloudCoverHigh > 45 ? "Sunny & bright" : "Clear sky",
      mood: "clear-day",
    };
  }
  if (directRadiation >= 160 && lowMidCover < 65) {
    return {
      condition: lowMidCover < 25 ? "Mostly sunny" : "Partly sunny",
      mood: lowMidCover < 20 ? "clear-day" : "partly-cloudy",
    };
  }
  if (code === 0 || code === 1) {
    return { condition: code === 0 ? "Clear sky" : "Mostly sunny", mood: "clear-day" };
  }
  if (code === 2) {
    return { condition: "Partly cloudy", mood: "partly-cloudy" };
  }
  return { condition: "Overcast", mood: "cloudy" };
}

function seasonFor(lat: number, monthIndex: number): WeatherSeason {
  const north = lat >= 0;
  if (monthIndex === 11 || monthIndex <= 1) return north ? "winter" : "summer";
  if (monthIndex >= 2 && monthIndex <= 4) return north ? "spring" : "autumn";
  if (monthIndex >= 5 && monthIndex <= 7) return north ? "summer" : "winter";
  return north ? "autumn" : "spring";
}

function parseMinutesOfDay(isoLocal: string | undefined): number | null {
  if (!isoLocal) return null;
  const match = /T(\d{2}):(\d{2})/.exec(isoLocal);
  if (!match) return null;
  return Number(match[1]) * 60 + Number(match[2]);
}

function computeSunProgress(
  currentIso: string | undefined,
  sunriseIso: string | undefined,
  sunsetIso: string | undefined,
  isDay: boolean,
): number | null {
  if (!isDay) return null;
  const nowMin = parseMinutesOfDay(currentIso);
  const riseMin = parseMinutesOfDay(sunriseIso);
  const setMin = parseMinutesOfDay(sunsetIso);
  if (nowMin === null || riseMin === null || setMin === null || setMin <= riseMin) {
    return 0.55;
  }
  return Math.max(0.02, Math.min(0.98, (nowMin - riseMin) / (setMin - riseMin)));
}

async function fetchJson<T>(url: string, timeoutMs = 4500): Promise<T | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: controller.signal, cache: "no-store" });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Real-time local weather + solar arc endpoint (Open-Meteo + IP geolocation fallback).
 * Zero API keys required; combines WMO codes with solar radiation & cloud-layer altitude.
 */
export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const latParam = Number(searchParams.get("lat"));
  const lonParam = Number(searchParams.get("lon"));
  let lat = Number.isFinite(latParam) && searchParams.has("lat") ? latParam : null;
  let lon = Number.isFinite(lonParam) && searchParams.has("lon") ? lonParam : null;
  let city = searchParams.get("city")?.trim() || "";

  if (lat === null || lon === null) {
    const geo = await fetchJson<{
      success?: boolean;
      city?: string;
      latitude?: number;
      longitude?: number;
    }>("https://ipwho.is/?fields=success,city,latitude,longitude", 3500);
    if (geo?.success && typeof geo.latitude === "number" && typeof geo.longitude === "number") {
      lat = geo.latitude;
      lon = geo.longitude;
      city = geo.city || city;
    }
  } else if (!city) {
    const reverse = await fetchJson<{
      locality?: string;
      city?: string;
      principalSubdivision?: string;
    }>(
      `https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${lat}&longitude=${lon}&localityLanguage=en`,
      3000,
    );
    city = reverse?.city || reverse?.locality || reverse?.principalSubdivision || "";
  }

  const now = new Date();
  const defaultSeason = seasonFor(lat ?? 13, now.getMonth());

  if (lat === null || lon === null) {
    const hour = now.getHours() + now.getMinutes() / 60;
    const isDay = hour >= 6 && hour < 18.5;
    const fallback: WeatherPayload = {
      city: "Local sky",
      temperatureC: 24,
      feelsLikeC: 24,
      highC: 28,
      lowC: 16,
      humidity: 42,
      cloudCover: 12,
      cloudCoverHigh: 12,
      directRadiation: isDay ? 560 : 0,
      windKmh: 8,
      condition: isDay ? "Clear sky" : "Clear night",
      mood: isDay ? "clear-day" : "clear-night",
      isDay,
      sunProgress: isDay ? Math.max(0.05, Math.min(0.95, (hour - 6) / 12.5)) : null,
      season: defaultSeason,
      live: false,
    };
    return NextResponse.json(fallback, {
      headers: { "Cache-Control": "private, max-age=300" },
    });
  }

  const meteo = await fetchJson<{
    current?: {
      time?: string;
      temperature_2m?: number;
      apparent_temperature?: number;
      relative_humidity_2m?: number;
      weather_code?: number;
      cloud_cover?: number;
      cloud_cover_low?: number;
      cloud_cover_mid?: number;
      cloud_cover_high?: number;
      direct_radiation?: number;
      shortwave_radiation?: number;
      wind_speed_10m?: number;
      is_day?: number;
    };
    daily?: {
      temperature_2m_max?: number[];
      temperature_2m_min?: number[];
      sunrise?: string[];
      sunset?: string[];
    };
  }>(
    `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current=temperature_2m,apparent_temperature,relative_humidity_2m,weather_code,cloud_cover,cloud_cover_low,cloud_cover_mid,cloud_cover_high,direct_radiation,shortwave_radiation,wind_speed_10m,is_day&daily=temperature_2m_max,temperature_2m_min,sunrise,sunset&timezone=auto&forecast_days=1`,
    4500,
  );

  if (!meteo?.current || typeof meteo.current.temperature_2m !== "number") {
    const hour = now.getHours() + now.getMinutes() / 60;
    const isDay = hour >= 6 && hour < 18.5;
    return NextResponse.json(
      {
        city: city || "Local sky",
        temperatureC: 24,
        feelsLikeC: 24,
        highC: null,
        lowC: null,
        humidity: null,
        cloudCover: 15,
        cloudCoverHigh: 15,
        directRadiation: isDay ? 540 : 0,
        windKmh: 8,
        condition: isDay ? "Clear sky" : "Clear night",
        mood: isDay ? "clear-day" : "clear-night",
        isDay,
        sunProgress: isDay ? Math.max(0.05, Math.min(0.95, (hour - 6) / 12.5)) : null,
        season: defaultSeason,
        live: false,
      } satisfies WeatherPayload,
      { headers: { "Cache-Control": "private, max-age=300" } },
    );
  }

  const isDay = meteo.current.is_day === 1;
  const code = meteo.current.weather_code ?? 0;
  const cloudCover = Math.round(meteo.current.cloud_cover ?? 0);
  const cloudCoverLow = Math.round(meteo.current.cloud_cover_low ?? 0);
  const cloudCoverMid = Math.round(meteo.current.cloud_cover_mid ?? 0);
  const cloudCoverHigh = Math.round(meteo.current.cloud_cover_high ?? 0);
  const directRadiation = Math.round(
    Math.max(meteo.current.direct_radiation ?? 0, (meteo.current.shortwave_radiation ?? 0) * 0.8),
  );

  const { condition, mood } = classifySky({
    code,
    isDay,
    cloudCoverLow,
    cloudCoverMid,
    cloudCoverHigh,
    directRadiation,
  });

  const sunProgress = computeSunProgress(
    meteo.current.time,
    meteo.daily?.sunrise?.[0],
    meteo.daily?.sunset?.[0],
    isDay,
  );

  const payload: WeatherPayload = {
    city: city || "Local weather",
    temperatureC: Math.round(meteo.current.temperature_2m),
    feelsLikeC: Math.round(meteo.current.apparent_temperature ?? meteo.current.temperature_2m),
    highC:
      typeof meteo.daily?.temperature_2m_max?.[0] === "number"
        ? Math.round(meteo.daily.temperature_2m_max[0])
        : null,
    lowC:
      typeof meteo.daily?.temperature_2m_min?.[0] === "number"
        ? Math.round(meteo.daily.temperature_2m_min[0])
        : null,
    humidity:
      typeof meteo.current.relative_humidity_2m === "number"
        ? Math.round(meteo.current.relative_humidity_2m)
        : null,
    cloudCover,
    cloudCoverHigh,
    directRadiation,
    windKmh: Math.round(meteo.current.wind_speed_10m ?? 0),
    condition,
    mood,
    isDay,
    sunProgress,
    season: defaultSeason,
    live: true,
  };

  return NextResponse.json(payload, {
    headers: { "Cache-Control": "no-store" },
  });
}
