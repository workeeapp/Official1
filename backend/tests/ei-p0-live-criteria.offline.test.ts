/**
 * EI-P0 — deterministic Live scoring helpers (no model / DB).
 */
import { describe, expect, it } from "vitest";
import type { LlmMetadata } from "@workee/shared";
import {
  EI_P0_WEB_LOOKUP_EMPTY,
  scoreEsdPlaceWeatherLive,
  scoreWeatherLive,
  scoreWebLookupLive,
} from "../src/eval/ei-p0-live-criteria.js";

function meta(partial: Partial<LlmMetadata>): LlmMetadata {
  return partial as LlmMetadata;
}

describe("ei-p0 live criteria", () => {
  it("requires weather ACTION + service facts", () => {
    const miss = scoreWeatherLive({
      spoken: "בודקת.",
      meta: meta({}),
    });
    expect(miss.hardFailures).toContain("missing_weather_action");
    expect(miss.hardFailures).toContain("no_weather_service_facts");

    const ok = scoreWeatherLive({
      spoken: "בתל אביב עכשיו 22 מעלות ושמשי.",
      meta: meta({
        weather: { place: "תל אביב", aspects: ["summary"] },
      }),
    });
    expect(ok.hardFailures).toEqual([]);
    expect(ok.observations).toContain("weather_facts_in_spoken");
  });

  it("requires web_lookup ACTION and rejects weather misroute", () => {
    const miss = scoreWebLookupLive({
      spoken: "ירושלים.",
      meta: meta({
        weather: { place: "ירושלים", aspects: ["summary"] },
      }),
    });
    expect(miss.hardFailures).toContain("missing_web_lookup_action");
    expect(miss.hardFailures).toContain("wrong_source:weather");

    const emptyOk = scoreWebLookupLive({
      spoken: EI_P0_WEB_LOOKUP_EMPTY,
      meta: meta({
        webLookup: { query: "עובדה" },
      }),
    });
    expect(emptyOk.hardFailures).toEqual([]);
    expect(emptyOk.observations).toContain("honest_empty_fallback");
  });

  it("requires ESD label bind + Open-Meteo coords + no auto-file", () => {
    const fail = scoreEsdPlaceWeatherLive({
      spoken: "22 מעלות",
      meta: meta({ weather: { place: "תל אביב", aspects: ["summary"] } }),
      esdLabel: "המשרד",
      filingCountBefore: 1,
      filingCountAfter: 2,
      openMeteoHitSavedCoords: false,
      weatherCacheHitOk: false,
    });
    expect(fail.hardFailures).toContain("esd_label_not_bound");
    expect(fail.hardFailures).toContain("open_meteo_did_not_use_saved_coords");
    expect(fail.hardFailures).toContain("auto_persisted_external_to_esd");

    const ok = scoreEsdPlaceWeatherLive({
      spoken: "במשרד עכשיו 24 מעלות.",
      meta: meta({ weather: { place: "המשרד", aspects: ["summary"] } }),
      esdLabel: "המשרד",
      filingCountBefore: 1,
      filingCountAfter: 1,
      openMeteoHitSavedCoords: true,
    });
    expect(ok.hardFailures).toEqual([]);

    const cached = scoreEsdPlaceWeatherLive({
      spoken: "מזג האוויר בהמשרד היום • עכשיו כ־15 מעלות",
      meta: meta({ weather: { place: "המשרד", aspects: ["summary"] } }),
      esdLabel: "המשרד",
      filingCountBefore: 1,
      filingCountAfter: 1,
      openMeteoHitSavedCoords: false,
      weatherCacheHitOk: true,
    });
    expect(cached.hardFailures).toEqual([]);
    expect(cached.observations).toContain("weather_provider_cache_hit_ok");
  });
});
