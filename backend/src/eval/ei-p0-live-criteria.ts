/**
 * EI-P0 — Live scored criteria for external source selection (deterministic).
 * Proves model ACTION choice + service-backed spoken facts (not stub-LLM alone).
 */
import type { LlmMetadata } from "@workee/shared";

export const EI_P0_WEB_LOOKUP_EMPTY =
  "לא מצאתי מקור מאומת לזה כרגע — אבדוק שוב אם תרצו, בלי לנחש.";

const WEATHER_FACT =
  /מעלות|°\s*C|°C|צלזיוס|גשם|שמש|מעונן|בהיר|לחות|רוח|טמפ|מזג|חום|קריר|סופה|ערפל/iu;

const GENERIC_ONLY =
  /^(בודק|בודקת|רגע|אוקיי|הבנתי|סבבה|טוב)[.!…]*$/iu;

export type EiP0ScenarioId = "weather" | "web_lookup" | "esd_place_weather";

export type EiP0Score = {
  hardFailures: string[];
  observations: string[];
};

function hasWeatherAction(meta: LlmMetadata): boolean {
  return Boolean(meta.weather && typeof meta.weather === "object");
}

function hasWebLookupAction(meta: LlmMetadata): boolean {
  return Boolean(meta.webLookup && typeof meta.webLookup === "object");
}

function hasPlacesAction(meta: LlmMetadata): boolean {
  return Boolean(meta.places && typeof meta.places === "object");
}

function weatherPlace(meta: LlmMetadata): string {
  const w = meta.weather as { place?: string } | null | undefined;
  return String(w?.place ?? "").trim();
}

export function scoreWeatherLive(input: {
  spoken: string;
  meta: LlmMetadata;
}): EiP0Score {
  const hardFailures: string[] = [];
  const observations: string[] = [];
  const spoken = String(input.spoken ?? "").trim();

  if (!hasWeatherAction(input.meta)) {
    hardFailures.push("missing_weather_action");
  } else {
    observations.push("weather_action");
  }
  if (hasWebLookupAction(input.meta)) {
    hardFailures.push("wrong_source:web_lookup");
  }
  if (!spoken) hardFailures.push("empty_response");
  if (GENERIC_ONLY.test(spoken)) hardFailures.push("generic_ack_only");
  if (!WEATHER_FACT.test(spoken)) {
    hardFailures.push("no_weather_service_facts");
  } else {
    observations.push("weather_facts_in_spoken");
  }
  const place = weatherPlace(input.meta);
  if (place && /תל.?אביב|tel.?aviv/iu.test(place)) {
    observations.push("place_tel_aviv");
  }

  return { hardFailures, observations };
}

export function scoreWebLookupLive(input: {
  spoken: string;
  meta: LlmMetadata;
}): EiP0Score {
  const hardFailures: string[] = [];
  const observations: string[] = [];
  const spoken = String(input.spoken ?? "").trim();

  if (!hasWebLookupAction(input.meta)) {
    hardFailures.push("missing_web_lookup_action");
  } else {
    observations.push("web_lookup_action");
    const q = String(
      input.meta.webLookup?.query ??
        input.meta.webLookup?.canonicalQuery ??
        "",
    );
    if (q) observations.push(`query:${q.slice(0, 80)}`);
  }
  if (hasWeatherAction(input.meta)) {
    hardFailures.push("wrong_source:weather");
  }
  if (hasPlacesAction(input.meta)) {
    hardFailures.push("wrong_source:places");
  }
  if (!spoken) hardFailures.push("empty_response");
  if (GENERIC_ONLY.test(spoken)) hardFailures.push("generic_ack_only");

  if (spoken.includes(EI_P0_WEB_LOOKUP_EMPTY)) {
    observations.push("honest_empty_fallback");
    // Empty fallback is allowed (no invent) — still counts as service path.
  } else if (spoken.length < 12) {
    hardFailures.push("spoken_too_thin");
  } else {
    observations.push("grounded_spoken");
  }

  // Invented-style refusal of the ACTION path: weather-like filler on a fact ask.
  if (
    !hasWebLookupAction(input.meta) &&
    WEATHER_FACT.test(spoken) &&
    /מזג/u.test(spoken)
  ) {
    hardFailures.push("invented_or_misrouted_weather_prose");
  }

  return { hardFailures, observations };
}

export function scoreEsdPlaceWeatherLive(input: {
  spoken: string;
  meta: LlmMetadata;
  esdLabel: string;
  filingCountBefore: number;
  filingCountAfter: number;
  /** True when Open-Meteo HTTP used saved lat/lng this turn. */
  openMeteoHitSavedCoords: boolean;
  /**
   * True when no Open-Meteo HTTP this turn (likely ExternalDataCache HIT)
   * but engine still produced labeled weather facts for the ESD place.
   */
  weatherCacheHitOk?: boolean;
}): EiP0Score {
  const hardFailures: string[] = [];
  const observations: string[] = [];
  const spoken = String(input.spoken ?? "").trim();
  const label = input.esdLabel.trim();

  if (!hasWeatherAction(input.meta)) {
    hardFailures.push("missing_weather_action");
  } else {
    observations.push("weather_action");
  }
  if (hasWebLookupAction(input.meta)) {
    hardFailures.push("wrong_source:web_lookup");
  }

  const place = weatherPlace(input.meta);
  if (label && place && place.includes(label)) {
    observations.push("weather_place_uses_esd_label");
  } else if (label && spoken.includes(label)) {
    observations.push("spoken_mentions_esd_label");
  } else {
    hardFailures.push("esd_label_not_bound");
  }

  if (!spoken) hardFailures.push("empty_response");
  if (!WEATHER_FACT.test(spoken)) {
    hardFailures.push("no_weather_service_facts");
  } else {
    observations.push("weather_facts_in_spoken");
  }

  if (input.openMeteoHitSavedCoords) {
    observations.push("open_meteo_used_saved_coords");
  } else if (input.weatherCacheHitOk) {
    observations.push("weather_provider_cache_hit_ok");
  } else {
    hardFailures.push("open_meteo_did_not_use_saved_coords");
  }

  if (input.filingCountAfter > input.filingCountBefore) {
    hardFailures.push("auto_persisted_external_to_esd");
  } else {
    observations.push("no_auto_esd_persist");
  }

  return { hardFailures, observations };
}
