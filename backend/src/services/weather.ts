import { jerusalemYmd } from "../utils/relative-date.js";
import type { EmployeeRecordSnapshot } from "./employee-records.service.js";
import {
  adaptMatchForConsumer,
  WEATHER_CONSUMER_CAPABILITIES,
} from "./geographic-consumer.js";
import {
  matchAllowsRepresentativePoint,
  type GeographicAsk,
} from "./geographic-match.js";
import type { GeographicProvider } from "./geographic-provider.js";
import { resolveGeographic } from "./geographic-resolve.js";
import { speakGeographicMatchForUser } from "./geo-area-user-copy.js";
import type { PendingLocation } from "./pending-location.js";
import { googleGeocodeAreaProvider } from "./providers/google-geocode-area.provider.js";
import { localGeoAreaIndexProvider } from "./providers/local-geo-area-index.provider.js";
import { openMeteoPointProvider } from "./providers/open-meteo-point.provider.js";
import type { SavedLocationContactRef } from "./saved-route-location.js";
import {
  formatWeatherPlaceClarifyAsk,
  formatWeatherRegionAskCity,
  formatWeatherRegionRepresentativeLabel,
} from "./weather-region.js";
import type { LlmWebLookupCacheScope } from "@workee/shared";
import { withExternalCache } from "./external-cache.service.js";
import {
  getExternalLookupProviderConfig,
  providerTtlSeconds,
} from "./external-lookup.config.js";
import {
  burnExternalLookupQuota,
  buildWebLookupCacheQueryToken,
} from "./external-lookup.service.js";

/** OM city first, then area providers — preserves pre-Core weather ladder. */
export function weatherGeographicProviders(): GeographicProvider[] {
  return [
    openMeteoPointProvider,
    localGeoAreaIndexProvider,
    googleGeocodeAreaProvider,
  ];
}

export type WeatherAspect =
  | "summary"
  | "temp"
  | "wind"
  | "waves"
  | "humidity";

export type WeatherPlace = {
  name: string;
  latitude: number;
  longitude: number;
  country?: string;
  timezone?: string;
};

export type WeatherDayFacts = {
  date: string;
  condition: string;
  /** WMO weather interpretation code when available. */
  weatherCode: number | null;
  /** True when code/precip indicates rain / drizzle / showers / thunder. */
  isRain: boolean;
  precipMm: number | null;
  tempMinC: number | null;
  tempMaxC: number | null;
  tempNowC: number | null;
  humidityPct: number | null;
  windKmh: number | null;
  windGustKmh: number | null;
  waveHeightM: number | null;
};

export type WeatherFacts = {
  place: WeatherPlace;
  requestedDate: string;
  days: WeatherDayFacts[];
  aspects: WeatherAspect[];
};

const GEOCODE_URL = "https://geocoding-api.open-meteo.com/v1/search";
const FORECAST_URL = "https://api.open-meteo.com/v1/forecast";
const MARINE_URL = "https://marine-api.open-meteo.com/v1/marine";

const ASPECT_SET = new Set<WeatherAspect>([
  "summary",
  "temp",
  "wind",
  "waves",
  "humidity",
]);

/**
 * WMO codes that mean liquid precipitation (drizzle / rain / showers / thunder).
 * Snow-only codes are excluded — «גשם» watches should not fire on snow alone.
 */
export function isWmoRainCode(code: number | null | undefined): boolean {
  if (code == null || !Number.isFinite(code)) {
    return false;
  }
  const c = Math.trunc(code);
  return (
    (c >= 51 && c <= 67) || (c >= 80 && c <= 82) || (c >= 95 && c <= 99)
  );
}

/** WMO weather interpretation codes → short Hebrew. */
const WMO_HE: Record<number, string> = {
  0: "בהיר",
  1: "בעיקר בהיר",
  2: "מעונן חלקית",
  3: "מעונן",
  45: "ערפל",
  48: "ערפל עם כפור",
  51: "טפטוף קל",
  53: "טפטוף",
  55: "טפטוף חזק",
  56: "טפטוף קפוא קל",
  57: "טפטוף קפוא",
  61: "גשם קל",
  63: "גשם",
  65: "גשם חזק",
  66: "גשם קפוא קל",
  67: "גשם קפוא",
  71: "שלג קל",
  73: "שלג",
  75: "שלג חזק",
  77: "גרגרי שלג",
  80: "ממטרים קלים",
  81: "ממטרים",
  82: "ממטרים חזקים",
  85: "ממטרי שלג קלים",
  86: "ממטרי שלג חזקים",
  95: "סופת רעמים",
  96: "סופת רעמים עם ברד קל",
  99: "סופת רעמים עם ברד",
};

export function parseWeatherAspects(raw: unknown): WeatherAspect[] {
  if (!Array.isArray(raw)) {
    return ["summary"];
  }
  const out: WeatherAspect[] = [];
  for (const entry of raw) {
    const key = String(entry ?? "")
      .trim()
      .toLowerCase() as WeatherAspect;
    if (ASPECT_SET.has(key) && !out.includes(key)) {
      out.push(key);
    }
  }
  return out.length > 0 ? out : ["summary"];
}

export function conditionFromWmo(code: number | null | undefined): string {
  if (typeof code !== "number" || !Number.isFinite(code)) {
    return "לא ידוע";
  }
  return WMO_HE[Math.trunc(code)] ?? "לא ידוע";
}

function round1(n: number | null | undefined): number | null {
  if (typeof n !== "number" || !Number.isFinite(n)) {
    return null;
  }
  return Math.round(n * 10) / 10;
}

function wantsAspect(aspects: WeatherAspect[], key: WeatherAspect): boolean {
  if (aspects.includes("summary")) {
    return true;
  }
  return aspects.includes(key);
}

function needsWaves(aspects: WeatherAspect[]): boolean {
  return aspects.includes("waves") || aspects.includes("summary");
}

type GeocodeResponse = {
  results?: Array<{
    name?: string;
    latitude?: number;
    longitude?: number;
    country?: string;
    timezone?: string;
    admin1?: string;
  }>;
};

export async function geocodePlace(
  place: string,
  fetchImpl: typeof fetch = fetch,
): Promise<WeatherPlace | null> {
  const q = place.trim();
  if (!q) {
    return null;
  }
  const url = new URL(GEOCODE_URL);
  url.searchParams.set("name", q);
  url.searchParams.set("count", "1");
  url.searchParams.set("language", "he");
  const res = await fetchImpl(url.toString());
  if (!res.ok) {
    throw new Error(`weather geocode HTTP ${res.status}`);
  }
  const body = (await res.json()) as GeocodeResponse;
  const row = body.results?.[0];
  if (
    !row ||
    typeof row.latitude !== "number" ||
    typeof row.longitude !== "number"
  ) {
    return null;
  }
  const label = [row.name, row.admin1, row.country]
    .map((part) => String(part ?? "").trim())
    .filter(Boolean)
    .join(", ");
  return {
    name: label || q,
    latitude: row.latitude,
    longitude: row.longitude,
    country: row.country,
    timezone: row.timezone,
  };
}

export type WeatherForecastPlaceResult =
  | {
      ok: true;
      place: WeatherPlace;
      /** Forecast at bbox center of a resolved geographic region. */
      representativeRegion: boolean;
    }
  | {
      ok: false;
      askText: string;
      needsLocation: true;
    };

/**
 * Named-place / saved / region resolve for weather via Geographic Core + consumer fit.
 * Provider order: Open-Meteo point → local index → Google area (same as pre-Core ladder).
 */
export async function resolveWeatherForecastPlace(input: {
  place: string;
  fetchImpl?: typeof fetch;
  apiKey?: string | null;
  snapshot?: Pick<EmployeeRecordSnapshot, "lists" | "filing"> | null;
  contacts?: SavedLocationContactRef[] | null;
  pending?: PendingLocation | null;
  providers?: GeographicProvider[];
}): Promise<WeatherForecastPlaceResult> {
  const place = String(input.place ?? "").trim();
  if (!place) {
    return {
      ok: false,
      askText: "לאיזה מקום לבדוק את מזג האוויר?",
      needsLocation: true,
    };
  }
  const ask: GeographicAsk = {
    rawText: place,
    role: "place",
    consumerHint: "weather",
  };
  const match = await resolveGeographic({
    ask,
    geometryNeeds: { point: true, area: true },
    snapshot: input.snapshot,
    contacts: input.contacts,
    pending: input.pending,
    providers: input.providers ?? weatherGeographicProviders(),
    geocodeSavedWithoutCoords: true,
    fetchImpl: input.fetchImpl,
    apiKey: input.apiKey,
  });
  const fitted = adaptMatchForConsumer(match, WEATHER_CONSUMER_CAPABILITIES);
  if (fitted.status !== "resolved") {
    if (fitted.policyTrace?.trim()) {
      console.info(
        "[weather-geo] unresolved",
        JSON.stringify({
          place,
          status: fitted.status,
          kind: fitted.kind,
          policyTrace: fitted.policyTrace,
        }),
      );
    }
    const askText =
      speakGeographicMatchForUser(fitted) ||
      (fitted.kind === "region"
        ? formatWeatherRegionAskCity(fitted.labelHe || place)
        : formatWeatherPlaceClarifyAsk(place));
    return { ok: false, askText, needsLocation: true };
  }

  if (matchAllowsRepresentativePoint(fitted)) {
    const rp = fitted.representativePoint!;
    return {
      ok: true,
      place: {
        name: formatWeatherRegionRepresentativeLabel(fitted.labelHe),
        latitude: rp.lat,
        longitude: rp.lng,
      },
      representativeRegion: true,
    };
  }

  const point = fitted.geometry?.point;
  if (
    point &&
    Number.isFinite(point.lat) &&
    Number.isFinite(point.lng)
  ) {
    return {
      ok: true,
      place: {
        name: fitted.labelHe || place,
        latitude: point.lat,
        longitude: point.lng,
      },
      representativeRegion: false,
    };
  }

  return {
    ok: false,
    askText: formatWeatherPlaceClarifyAsk(place),
    needsLocation: true,
  };
}

type ForecastResponse = {
  timezone?: string;
  current?: {
    time?: string;
    temperature_2m?: number;
    relative_humidity_2m?: number;
    weather_code?: number;
    wind_speed_10m?: number;
    wind_gusts_10m?: number;
    precipitation?: number;
  };
  daily?: {
    time?: string[];
    weather_code?: number[];
    temperature_2m_max?: number[];
    temperature_2m_min?: number[];
    wind_speed_10m_max?: number[];
    wind_gusts_10m_max?: number[];
    precipitation_sum?: number[];
  };
  hourly?: {
    time?: string[];
    temperature_2m?: number[];
    relative_humidity_2m?: number[];
    weather_code?: number[];
    wind_speed_10m?: number[];
    wind_gusts_10m?: number[];
    precipitation?: number[];
  };
};

type MarineResponse = {
  daily?: {
    time?: string[];
    wave_height_max?: number[];
  };
  hourly?: {
    time?: string[];
    wave_height?: number[];
  };
};

async function fetchForecast(
  place: WeatherPlace,
  fetchImpl: typeof fetch,
): Promise<ForecastResponse> {
  const url = new URL(FORECAST_URL);
  url.searchParams.set("latitude", String(place.latitude));
  url.searchParams.set("longitude", String(place.longitude));
  url.searchParams.set("timezone", place.timezone || "auto");
  url.searchParams.set("forecast_days", "7");
  url.searchParams.set(
    "current",
    "temperature_2m,relative_humidity_2m,weather_code,wind_speed_10m,wind_gusts_10m,precipitation",
  );
  url.searchParams.set(
    "daily",
    "weather_code,temperature_2m_max,temperature_2m_min,wind_speed_10m_max,wind_gusts_10m_max,precipitation_sum",
  );
  url.searchParams.set(
    "hourly",
    "temperature_2m,relative_humidity_2m,weather_code,wind_speed_10m,wind_gusts_10m,precipitation",
  );
  url.searchParams.set("wind_speed_unit", "kmh");
  const res = await fetchImpl(url.toString());
  if (!res.ok) {
    throw new Error(`weather forecast HTTP ${res.status}`);
  }
  return (await res.json()) as ForecastResponse;
}

async function fetchMarine(
  place: WeatherPlace,
  fetchImpl: typeof fetch,
): Promise<MarineResponse | null> {
  const url = new URL(MARINE_URL);
  url.searchParams.set("latitude", String(place.latitude));
  url.searchParams.set("longitude", String(place.longitude));
  url.searchParams.set("timezone", place.timezone || "auto");
  url.searchParams.set("forecast_days", "7");
  url.searchParams.set("daily", "wave_height_max");
  url.searchParams.set("hourly", "wave_height");
  try {
    const res = await fetchImpl(url.toString());
    if (!res.ok) {
      return null;
    }
    return (await res.json()) as MarineResponse;
  } catch {
    return null;
  }
}

function middayHourIndex(hourlyTimes: string[] | undefined, ymd: string): number {
  if (!hourlyTimes?.length) {
    return -1;
  }
  const noon = hourlyTimes.findIndex((t) => t.startsWith(`${ymd}T12:`));
  if (noon >= 0) {
    return noon;
  }
  return hourlyTimes.findIndex((t) => t.startsWith(ymd));
}

function waveForDay(marine: MarineResponse | null, ymd: string): number | null {
  if (!marine) {
    return null;
  }
  const dailyIdx = marine.daily?.time?.indexOf(ymd) ?? -1;
  if (dailyIdx >= 0) {
    return round1(marine.daily?.wave_height_max?.[dailyIdx]);
  }
  const hourIdx = middayHourIndex(marine.hourly?.time, ymd);
  if (hourIdx >= 0) {
    return round1(marine.hourly?.wave_height?.[hourIdx]);
  }
  return null;
}

function buildDayFacts(
  forecast: ForecastResponse,
  marine: MarineResponse | null,
  ymd: string,
  todayYmd: string,
): WeatherDayFacts | null {
  const dailyIdx = forecast.daily?.time?.indexOf(ymd) ?? -1;
  if (dailyIdx < 0 && ymd !== todayYmd) {
    return null;
  }

  const hourIdx = middayHourIndex(forecast.hourly?.time, ymd);
  const isToday = ymd === todayYmd;
  const current = isToday ? forecast.current : undefined;

  const weatherCodeRaw =
    current?.weather_code ??
    (dailyIdx >= 0 ? forecast.daily?.weather_code?.[dailyIdx] : undefined) ??
    (hourIdx >= 0 ? forecast.hourly?.weather_code?.[hourIdx] : undefined);
  const weatherCode =
    typeof weatherCodeRaw === "number" && Number.isFinite(weatherCodeRaw)
      ? weatherCodeRaw
      : null;
  const precipMm = isToday
    ? round1(current?.precipitation) ??
      (hourIdx >= 0
        ? round1(forecast.hourly?.precipitation?.[hourIdx])
        : null)
    : dailyIdx >= 0
      ? round1(forecast.daily?.precipitation_sum?.[dailyIdx])
      : hourIdx >= 0
        ? round1(forecast.hourly?.precipitation?.[hourIdx])
        : null;

  return {
    date: ymd,
    condition: conditionFromWmo(weatherCode),
    weatherCode,
    isRain:
      isWmoRainCode(weatherCode) ||
      (weatherCode == null && precipMm != null && precipMm > 0),
    precipMm,
    tempMinC:
      dailyIdx >= 0
        ? round1(forecast.daily?.temperature_2m_min?.[dailyIdx])
        : null,
    tempMaxC:
      dailyIdx >= 0
        ? round1(forecast.daily?.temperature_2m_max?.[dailyIdx])
        : null,
    tempNowC: isToday
      ? round1(current?.temperature_2m)
      : hourIdx >= 0
        ? round1(forecast.hourly?.temperature_2m?.[hourIdx])
        : null,
    humidityPct: isToday
      ? round1(current?.relative_humidity_2m)
      : hourIdx >= 0
        ? round1(forecast.hourly?.relative_humidity_2m?.[hourIdx])
        : null,
    windKmh: isToday
      ? round1(current?.wind_speed_10m)
      : dailyIdx >= 0
        ? round1(forecast.daily?.wind_speed_10m_max?.[dailyIdx])
        : hourIdx >= 0
          ? round1(forecast.hourly?.wind_speed_10m?.[hourIdx])
          : null,
    windGustKmh: isToday
      ? round1(current?.wind_gusts_10m)
      : dailyIdx >= 0
        ? round1(forecast.daily?.wind_gusts_10m_max?.[dailyIdx])
        : hourIdx >= 0
          ? round1(forecast.hourly?.wind_gusts_10m?.[hourIdx])
          : null,
    waveHeightM: waveForDay(marine, ymd),
  };
}

export async function fetchWeatherFacts(input: {
  place: string;
  /** When both valid, skip geocode and forecast at these coords. */
  latitude?: number | null;
  longitude?: number | null;
  date?: string | null;
  aspects?: WeatherAspect[] | unknown;
  now?: Date;
  fetchImpl?: typeof fetch;
  apiKey?: string | null;
  snapshot?: Pick<EmployeeRecordSnapshot, "lists" | "filing"> | null;
  contacts?: SavedLocationContactRef[] | null;
  pending?: PendingLocation | null;
  providers?: GeographicProvider[];
  /** Quota + cache accounting (authenticated speaker). */
  userId?: string | null;
  cacheScope?: LlmWebLookupCacheScope;
  forceRefresh?: boolean;
  skipExternalCache?: boolean;
}): Promise<WeatherFacts | null> {
  const cfg = getExternalLookupProviderConfig("weather");
  if (!cfg.enabled) {
    return null;
  }
  if (!input.skipExternalCache) {
    const place = String(input.place ?? "").trim() || "IL";
    const dateTok = String(input.date ?? "").trim() || "today";
    const aspects = parseWeatherAspects(input.aspects).slice().sort().join(",");
    const baseQuery = `${place}|${dateTok}|${aspects}`;
    const cacheQuery = buildWebLookupCacheQueryToken({
      query: baseQuery,
      cacheScope: input.cacheScope ?? cfg.defaultCacheScope,
      userId: input.userId,
    });
    const scope = input.cacheScope ?? cfg.defaultCacheScope;
    if (scope === "none") {
      if (input.userId && cfg.burnsQuota) {
        const gate = await burnExternalLookupQuota(input.userId);
        if (!gate.allowed) return null;
      }
      return fetchWeatherFacts({ ...input, skipExternalCache: true });
    }
    const { ttlTier, ttlSeconds } = providerTtlSeconds("weather");
    let quotaBurned = false;
    const cached = await withExternalCache<WeatherFacts | null>({
      provider: cfg.provider,
      scope: cfg.scope,
      query: cacheQuery,
      region: "IL",
      lat: input.latitude,
      lng: input.longitude,
      date: /^\d{4}-\d{2}-\d{2}$/.test(dateTok) ? dateTok : undefined,
      ttlTier,
      ttlSeconds,
      forceRefresh: input.forceRefresh === true,
      fetcher: async () => {
        if (input.userId && cfg.burnsQuota && !quotaBurned) {
          const gate = await burnExternalLookupQuota(input.userId);
          quotaBurned = true;
          if (!gate.allowed) return null;
        }
        return fetchWeatherFacts({
          ...input,
          skipExternalCache: true,
          forceRefresh: false,
        });
      },
    });
    return cached.payload;
  }

  const fetchImpl = input.fetchImpl ?? fetch;
  const aspects = parseWeatherAspects(input.aspects);

  let geo: WeatherPlace | null = null;
  const lat = input.latitude;
  const lng = input.longitude;
  if (
    typeof lat === "number" &&
    typeof lng === "number" &&
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= -90 &&
    lat <= 90 &&
    lng >= -180 &&
    lng <= 180
  ) {
    const label = String(input.place ?? "").trim() || "המיקום שלך";
    geo = { name: label, latitude: lat, longitude: lng };
  } else {
    const resolved = await resolveWeatherForecastPlace({
      place: input.place,
      fetchImpl,
      apiKey: input.apiKey,
      snapshot: input.snapshot,
      contacts: input.contacts,
      pending: input.pending,
      providers: input.providers,
    });
    if (!resolved.ok) {
      return null;
    }
    geo = resolved.place;
  }
  if (!geo) {
    return null;
  }

  const today = jerusalemYmd(input.now);
  const requested = String(input.date ?? "")
    .trim()
    .match(/^\d{4}-\d{2}-\d{2}$/)
    ? String(input.date).trim()
    : today;

  const forecast = await fetchForecast(geo, fetchImpl);
  const marine = needsWaves(aspects)
    ? await fetchMarine(geo, fetchImpl)
    : null;

  const day = buildDayFacts(forecast, marine, requested, today);
  const days: WeatherDayFacts[] = [];
  if (day) {
    days.push(day);
  } else if (forecast.daily?.time?.length) {
    // Fallback: first available daily row.
    const first = forecast.daily.time[0]!;
    const fallback = buildDayFacts(forecast, marine, first, today);
    if (fallback) {
      days.push(fallback);
    }
  }

  if (days.length === 0) {
    return null;
  }

  return {
    place: geo,
    requestedDate: requested,
    days,
    aspects,
  };
}

function fmtNum(n: number | null, suffix: string): string | null {
  if (n === null) {
    return null;
  }
  const text = Number.isInteger(n) ? String(n) : String(n);
  return `${text}${suffix}`;
}

function dateLabel(ymd: string, today: string): string {
  if (ymd === today) {
    return "היום";
  }
  const t = Date.parse(`${today}T12:00:00+03:00`);
  const d = Date.parse(`${ymd}T12:00:00+03:00`);
  if (Number.isFinite(t) && Number.isFinite(d)) {
    const diffDays = Math.round((d - t) / 86_400_000);
    if (diffDays === 1) {
      return "מחר";
    }
    if (diffDays === -1) {
      return "אתמול";
    }
  }
  const [y, m, day] = ymd.split("-");
  return `${day}.${m}.${y}`;
}

/** Deterministic Hebrew reply from fetched facts (engine replaces model response). */
export function formatWeatherHebrew(
  facts: WeatherFacts,
  now = new Date(),
): string {
  const today = jerusalemYmd(now);
  const day = facts.days[0];
  if (!day) {
    return `לא מצאתי נתוני מזג אוויר עבור ${facts.place.name}.`;
  }

  const when = dateLabel(day.date, today);
  const place = facts.place.name;
  const aspects = facts.aspects;
  const lines: string[] = [];

  const focusWaves =
    aspects.includes("waves") &&
    !aspects.includes("summary") &&
    aspects.length === 1;
  const focusWind =
    aspects.includes("wind") &&
    !aspects.includes("summary") &&
    !aspects.includes("waves") &&
    aspects.filter((a) => a !== "wind").length === 0;
  const focusHumidity =
    aspects.includes("humidity") &&
    !aspects.includes("summary") &&
    aspects.length === 1;
  const focusTemp =
    aspects.includes("temp") &&
    !aspects.includes("summary") &&
    aspects.length === 1;

  if (focusWaves) {
    const wave = fmtNum(day.waveHeightM, " מ׳");
    if (wave) {
      return `גובה הגלים ב${place} ${when}: כ־${wave}.`;
    }
    return `אין נתון גלים זמין ל${place} ${when}.`;
  }

  if (focusWind) {
    const wind = fmtNum(day.windKmh, " קמ״ש");
    const gust = fmtNum(day.windGustKmh, " קמ״ש");
    if (wind && gust) {
      return `משב הרוח ב${place} ${when}: כ־${wind}, משבים עד כ־${gust}.`;
    }
    if (wind) {
      return `הרוח ב${place} ${when}: כ־${wind}.`;
    }
    return `אין נתון רוח זמין ל${place} ${when}.`;
  }

  if (focusHumidity) {
    const hum = fmtNum(day.humidityPct, "%");
    if (hum) {
      return `הלחות ב${place} ${when}: כ־${hum}.`;
    }
    return `אין נתון לחות זמין ל${place} ${when}.`;
  }

  if (focusTemp) {
    if (day.tempNowC !== null && when === "היום") {
      return `הטמפרטורה ב${place} עכשיו: כ־${fmtNum(day.tempNowC, "°C")}.`;
    }
    if (day.tempMinC !== null && day.tempMaxC !== null) {
      return `הטמפרטורה ב${place} ${when}: ${fmtNum(day.tempMinC, "°C")}–${fmtNum(day.tempMaxC, "°C")}.`;
    }
    if (day.tempNowC !== null) {
      return `הטמפרטורה ב${place} ${when}: כ־${fmtNum(day.tempNowC, "°C")}.`;
    }
    return `אין נתון טמפרטורה זמין ל${place} ${when}.`;
  }

  // summary / multi-aspect — multi-line, condition emphasized
  lines.push(`מזג האוויר ב${place} ${when}`);
  lines.push(`*${day.condition}*`);

  if (wantsAspect(aspects, "temp")) {
    const nowTemp = fmtNum(day.tempNowC, "°C");
    const min = fmtNum(day.tempMinC, "°C");
    const max = fmtNum(day.tempMaxC, "°C");
    if (nowTemp && when === "היום" && min && max) {
      lines.push(`• עכשיו כ־${nowTemp} (טווח ${min}–${max})`);
    } else if (nowTemp && when === "היום") {
      lines.push(`• עכשיו כ־${nowTemp}`);
    } else if (min && max) {
      lines.push(`• טווח ${min}–${max}`);
    } else if (nowTemp) {
      lines.push(`• כ־${nowTemp}`);
    }
  }

  if (wantsAspect(aspects, "wind")) {
    const wind = fmtNum(day.windKmh, " קמ״ש");
    const gust = fmtNum(day.windGustKmh, "");
    if (wind && gust) {
      lines.push(`• רוח כ־${wind}, משבים עד כ־${gust}`);
    } else if (wind) {
      lines.push(`• רוח כ־${wind}`);
    }
  }

  if (wantsAspect(aspects, "humidity")) {
    const hum = fmtNum(day.humidityPct, "%");
    if (hum) {
      lines.push(`• לחות כ־${hum}`);
    }
  }

  if (wantsAspect(aspects, "waves")) {
    const wave = fmtNum(day.waveHeightM, " מ׳");
    if (wave) {
      lines.push(`• גובה גלים כ־${wave}`);
    }
  }

  return lines.join("\n");
}

function isFocusedSingleAspect(aspects: WeatherAspect[]): boolean {
  if (aspects.includes("summary") || aspects.length !== 1) {
    return false;
  }
  const only = aspects[0];
  return (
    only === "waves" ||
    only === "wind" ||
    only === "humidity" ||
    only === "temp"
  );
}

export type WeatherMessagesResult = {
  /** Tip then body for summary asks; single entry for errors / focused aspects. */
  messages: string[];
  /** Facts body only (for WATCH sample wrap — no tip). */
  body: string;
  /** True when forecast used PENDING_LOCATION / speaker pin coords (no geocode). */
  usedPendingPin: boolean;
  /** True when reply only asks for a pin or place (no provider forecast). */
  needsLocation: boolean;
};

type WeatherTipComposer = (input: {
  factsBody: string;
  addressGender?: "male" | "female" | null;
  billing?: {
    conversationId: string;
    employeeId: string;
    digitalEmployeeId: string;
  } | null;
}) => Promise<string | null>;

/** Coastal cities scanned for «גלים בישראל» / nation-wide wave asks. */
export const IL_WAVE_SCAN_CITIES = [
  "נהריה",
  "חיפה",
  "נתניה",
  "הרצליה",
  "תל אביב",
  "אשדוד",
  "אשקלון",
  "אילת",
] as const;

export function isIsraelWideWavePlace(place: string): boolean {
  const p = String(place ?? "")
    .trim()
    .toLowerCase()
    .replace(/["״']/g, "");
  if (!p) {
    return false;
  }
  return (
    p === "ישראל" ||
    p === "israel" ||
    p === "הארץ" ||
    p === "כל הארץ" ||
    p.includes("חופי ישראל") ||
    p.includes("כל חופי") ||
    p === "ארץ" ||
    /^בישראל$/.test(p)
  );
}

function formatWaveScanHebrew(input: {
  when: string;
  minWaveM: number | null;
  hits: Array<{ city: string; waveM: number }>;
  sampled: number;
}): string {
  const threshold =
    input.minWaveM != null && Number.isFinite(input.minWaveM)
      ? input.minWaveM
      : null;
  if (input.hits.length === 0) {
    return threshold != null
      ? `לא מצאתי חוף בישראל עם גלים מעל ${threshold} מ׳ ${input.when} (נבדקו ${input.sampled} חופים מרכזיים).`
      : `לא מצאתי נתוני גלים לחופים בישראל ${input.when}.`;
  }
  const header =
    threshold != null
      ? `חופים בישראל עם גלים מעל ${threshold} מ׳ ${input.when}:`
      : `גובה גלים בחופים בישראל ${input.when}:`;
  const lines = input.hits
    .slice(0, 10)
    .map((h) => `• ${h.city} — כ־${h.waveM} מ׳`);
  return [header, ...lines].join("\n");
}

async function scanIsraelCoastWaves(input: {
  date?: string | null;
  aspects?: WeatherAspect[] | unknown;
  minWaveM?: number | null;
  now?: Date;
  fetchImpl?: typeof fetch;
  forceRefresh?: boolean;
}): Promise<string> {
  const aspects = parseWeatherAspects(input.aspects);
  const waveAspects: WeatherAspect[] =
    aspects.includes("waves") || aspects.includes("summary")
      ? aspects.includes("waves")
        ? aspects
        : [...aspects, "waves"]
      : ["waves"];
  const today = jerusalemYmd(input.now);
  const requested = String(input.date ?? "")
    .trim()
    .match(/^\d{4}-\d{2}-\d{2}$/)
    ? String(input.date).trim()
    : today;
  const when = dateLabel(requested, today);
  const min =
    input.minWaveM != null && Number.isFinite(input.minWaveM)
      ? Number(input.minWaveM)
      : null;

  const results = await Promise.all(
    IL_WAVE_SCAN_CITIES.map(async (city) => {
      try {
        const facts = await fetchWeatherFacts({
          place: city,
          date: requested,
          aspects: waveAspects,
          now: input.now,
          fetchImpl: input.fetchImpl,
          forceRefresh: input.forceRefresh === true,
        });
        const wave = facts?.days[0]?.waveHeightM ?? null;
        return { city, wave };
      } catch {
        return { city, wave: null as number | null };
      }
    }),
  );

  const sampled = results.filter((r) => r.wave != null).length;
  const hits = results
    .filter(
      (r): r is { city: string; wave: number } =>
        r.wave != null && (min == null || r.wave >= min),
    )
    .map((r) => ({ city: r.city, waveM: r.wave }))
    .sort((a, b) => b.waveM - a.waveM);

  return formatWaveScanHebrew({ when, minWaveM: min, hits, sampled });
}

/** Resolve live weather ACTION → one or two spoken bubbles. */
export async function resolveWeatherMessages(input: {
  place: string;
  /** When true, use latitude/longitude (PENDING_LOCATION) and skip geocode. */
  nearSpeaker?: boolean;
  /**
   * When true with valid lat/lng, skip geocode (saved place or pin).
   * Does not imply usedPendingPin — caller sets nearSpeaker for the pin path.
   */
  useCoords?: boolean;
  latitude?: number | null;
  longitude?: number | null;
  date?: string | null;
  aspects?: WeatherAspect[] | unknown;
  /** Minimum wave height (m) for coast / Israel scan or single-city check. */
  minWaveM?: number | null;
  now?: Date;
  fetchImpl?: typeof fetch;
  apiKey?: string | null;
  /** Saved rows for Core SavedLocationReference (SRP). */
  snapshot?: Pick<EmployeeRecordSnapshot, "lists" | "filing"> | null;
  contacts?: SavedLocationContactRef[] | null;
  pending?: PendingLocation | null;
  providers?: GeographicProvider[];
  addressGender?: "male" | "female" | null;
  /** Injected for tests; default loads composeWeatherLiveTip. */
  composeTip?: WeatherTipComposer;
  /** Explicit re-check — bypass unexpired ExternalDataCache (chat forceRefresh). */
  forceRefresh?: boolean;
}): Promise<WeatherMessagesResult> {
  const place = input.place.trim();
  const nearSpeaker = input.nearSpeaker === true;
  const hasPin =
    typeof input.latitude === "number" &&
    typeof input.longitude === "number" &&
    Number.isFinite(input.latitude) &&
    Number.isFinite(input.longitude) &&
    input.latitude >= -90 &&
    input.latitude <= 90 &&
    input.longitude >= -180 &&
    input.longitude <= 180;

  // Caller: nearSpeaker only for PENDING_LOCATION; useCoords for any resolved coords.
  // Display label in `place` is OK while using coords.
  const useCoords = hasPin && (nearSpeaker || input.useCoords === true);
  const usedPendingPinFlag = nearSpeaker && hasPin;
  const emptyResult = (
    text: string,
    flags: { usedPendingPin?: boolean; needsLocation?: boolean } = {},
  ): WeatherMessagesResult => ({
    messages: [text],
    body: text,
    usedPendingPin: flags.usedPendingPin === true,
    needsLocation: flags.needsLocation === true,
  });

  if (nearSpeaker && !hasPin) {
    return emptyResult(
      "שלח מיקום בוואטסאפ (סיכת מיקום) ואז אבדוק את מזג האוויר שם.",
      { needsLocation: true },
    );
  }
  if (!place && !useCoords) {
    return emptyResult("לאיזה מקום לבדוק את מזג האוויר?", {
      needsLocation: true,
    });
  }

  const aspects = parseWeatherAspects(input.aspects);
  const wantsWaves =
    aspects.includes("waves") || aspects.includes("summary");
  const displayPlace = useCoords
    ? place || "המיקום שלך"
    : place;
  try {
    if (!useCoords && wantsWaves && isIsraelWideWavePlace(place)) {
      const body = await scanIsraelCoastWaves(input);
      return {
        messages: [body],
        body,
        usedPendingPin: false,
        needsLocation: false,
      };
    }
    let forecastPlace = displayPlace;
    let forecastLat: number | null | undefined = useCoords
      ? input.latitude
      : undefined;
    let forecastLng: number | null | undefined = useCoords
      ? input.longitude
      : undefined;
    if (!useCoords) {
      const resolved = await resolveWeatherForecastPlace({
        place,
        fetchImpl: input.fetchImpl,
        apiKey: input.apiKey,
        snapshot: input.snapshot,
        contacts: input.contacts,
        pending: input.pending,
        providers: input.providers,
      });
      if (!resolved.ok) {
        return emptyResult(resolved.askText, { needsLocation: true });
      }
      forecastPlace = resolved.place.name;
      forecastLat = resolved.place.latitude;
      forecastLng = resolved.place.longitude;
    }
    const facts = await fetchWeatherFacts({
      place: forecastPlace,
      date: input.date,
      aspects: input.aspects,
      now: input.now,
      fetchImpl: input.fetchImpl,
      latitude: forecastLat,
      longitude: forecastLng,
      forceRefresh: input.forceRefresh === true,
    });
    if (!facts) {
      const text = useCoords
        ? "לא הצלחתי לשלוף עכשיו את מזג האוויר למיקום ששלחת."
        : formatWeatherPlaceClarifyAsk(place);
      return emptyResult(text, { needsLocation: !useCoords });
    }
    let body = formatWeatherHebrew(facts, input.now);
    const min =
      input.minWaveM != null && Number.isFinite(input.minWaveM)
        ? Number(input.minWaveM)
        : null;
    const okFlags = {
      usedPendingPin: usedPendingPinFlag,
      needsLocation: false,
    };
    if (min != null && wantsWaves) {
      const wave = facts.days[0]?.waveHeightM ?? null;
      const today = jerusalemYmd(input.now);
      const when = dateLabel(facts.days[0]?.date ?? facts.requestedDate, today);
      if (wave == null) {
        body = `אין נתון גלים זמין ל${facts.place.name} ${when}.`;
      } else if (wave >= min) {
        body = `גובה הגלים ב${facts.place.name} ${when}: כ־${wave} מ׳ — מעל ${min} מ׳.`;
      } else {
        body = `גובה הגלים ב${facts.place.name} ${when}: כ־${wave} מ׳ — מתחת ל־${min} מ׳.`;
      }
      return { messages: [body], body, ...okFlags };
    }
    if (isFocusedSingleAspect(facts.aspects)) {
      return { messages: [body], body, ...okFlags };
    }
    const composeTip =
      input.composeTip ??
      (await import("./reminder-compose.js")).composeWeatherLiveTip;
    const tip = await composeTip({
      factsBody: body,
      addressGender: input.addressGender,
    });
    const trimmedTip = tip?.trim() || null;
    if (trimmedTip) {
      return { messages: [trimmedTip, body], body, ...okFlags };
    }
    return { messages: [body], body, ...okFlags };
  } catch {
    return emptyResult(
      "לא הצלחתי לשלוף עכשיו את מזג האוויר. נסה שוב בעוד רגע.",
    );
  }
}

/** Resolve live weather ACTION → spoken Hebrew (or error sentence). */
export async function resolveWeatherReply(input: {
  place: string;
  date?: string | null;
  aspects?: WeatherAspect[] | unknown;
  minWaveM?: number | null;
  now?: Date;
  fetchImpl?: typeof fetch;
  addressGender?: "male" | "female" | null;
  composeTip?: WeatherTipComposer;
  forceRefresh?: boolean;
}): Promise<string> {
  const { messages } = await resolveWeatherMessages(input);
  return messages.join("\n\n");
}
