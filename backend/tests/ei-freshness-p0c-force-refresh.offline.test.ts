/**
 * EI-Freshness-P0c — forceRefresh pass-through for weather / market / flights.
 *
 * Proves domain fetch layers (reached from chat resolvers) bypass an unexpired
 * ExternalDataCache HIT when forceRefresh=true, while ordinary HIT and expired
 * MISS behavior stay unchanged. In-memory ExternalDataCache stand-in (no eval-db).
 *
 *   npm test -- tests/ei-freshness-p0c-force-refresh.offline.test.ts
 *
 * Out of scope: TTL changes, open-now policy, as-of wording, web_lookup/places,
 * Live/eval-db chat path (see ei-freshness-p0c-weather-market.live-sendchat —
 * Weather+Market Live CLOSED; Flights Live deferred).
 * This file covers resolver → fetch → cache for weather/market/flights wiring.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

type CacheRow = {
  cacheKey: string;
  provider: string;
  scope: string;
  ttlTier: string;
  payload: unknown;
  fetchedAt: Date;
  expiresAt: Date;
  hitCount: number;
  lastHitAt: Date | null;
};

const store = new Map<string, CacheRow>();

vi.mock("../src/database/prisma.js", () => ({
  prisma: {
    externalDataCache: {
      findUnique: vi.fn(async ({ where }: { where: { cacheKey: string } }) => {
        const row = store.get(where.cacheKey);
        return row ? { ...row } : null;
      }),
      update: vi.fn(
        async ({
          where,
          data,
        }: {
          where: { cacheKey: string };
          data: {
            hitCount?: { increment: number };
            lastHitAt?: Date;
            payload?: unknown;
            fetchedAt?: Date;
            expiresAt?: Date;
            provider?: string;
            scope?: string;
            ttlTier?: string;
          };
        }) => {
          const row = store.get(where.cacheKey);
          if (!row) throw new Error("missing row");
          if (data.hitCount?.increment) {
            row.hitCount += data.hitCount.increment;
          }
          if (data.lastHitAt !== undefined) row.lastHitAt = data.lastHitAt;
          if (data.payload !== undefined) row.payload = data.payload;
          if (data.fetchedAt) row.fetchedAt = data.fetchedAt;
          if (data.expiresAt) row.expiresAt = data.expiresAt;
          if (data.provider) row.provider = data.provider;
          if (data.scope) row.scope = data.scope;
          if (data.ttlTier) row.ttlTier = data.ttlTier;
          return { ...row };
        },
      ),
      upsert: vi.fn(
        async ({
          where,
          create,
          update,
        }: {
          where: { cacheKey: string };
          create: CacheRow;
          update: Partial<CacheRow> & {
            hitCount?: number;
            lastHitAt?: Date | null;
          };
        }) => {
          const existing = store.get(where.cacheKey);
          if (!existing) {
            const row: CacheRow = {
              cacheKey: create.cacheKey,
              provider: create.provider,
              scope: create.scope,
              ttlTier: create.ttlTier,
              payload: create.payload,
              fetchedAt: create.fetchedAt,
              expiresAt: create.expiresAt,
              hitCount: create.hitCount ?? 0,
              lastHitAt: create.lastHitAt ?? null,
            };
            store.set(where.cacheKey, row);
            return { ...row };
          }
          existing.provider = String(update.provider ?? existing.provider);
          existing.scope = String(update.scope ?? existing.scope);
          existing.ttlTier = String(update.ttlTier ?? existing.ttlTier);
          if (update.payload !== undefined) existing.payload = update.payload;
          if (update.fetchedAt) existing.fetchedAt = update.fetchedAt;
          if (update.expiresAt) existing.expiresAt = update.expiresAt;
          if (typeof update.hitCount === "number") {
            existing.hitCount = update.hitCount;
          }
          if (update.lastHitAt !== undefined) {
            existing.lastHitAt = update.lastHitAt;
          }
          return { ...existing };
        },
      ),
    },
  },
}));

import {
  fetchWeatherFacts,
  resolveWeatherMessages,
} from "../src/services/weather.js";
import { fetchQuote, resolveMarketReply } from "../src/services/market.js";
import {
  fetchFlightsBoard,
  resolveFlightsReply,
} from "../src/services/flights.js";
import { detectForceRefreshIntent } from "../src/services/external-lookup.service.js";

function expireAllCacheRows(): void {
  const past = new Date(Date.now() - 60_000);
  for (const row of store.values()) {
    row.expiresAt = past;
  }
}

function weatherFetchImpl() {
  return vi.fn(async (url: string) => {
    const href = String(url);
    if (href.includes("geocoding-api") || href.includes("marine-api")) {
      return {
        ok: true,
        json: async () => ({ results: [], daily: { time: [], wave_height_max: [] } }),
      } as Response;
    }
    return {
      ok: true,
      json: async () => ({
        timezone: "Asia/Jerusalem",
        current: {
          time: "2026-12-04T12:00",
          temperature_2m: 22,
          relative_humidity_2m: 40,
          weather_code: 0,
          wind_speed_10m: 10,
          wind_gusts_10m: 15,
        },
        daily: {
          time: ["2026-12-04"],
          weather_code: [0],
          temperature_2m_max: [25],
          temperature_2m_min: [18],
          wind_speed_10m_max: [12],
          wind_gusts_10m_max: [18],
        },
        hourly: {
          time: ["2026-12-04T12:00"],
          temperature_2m: [22],
          relative_humidity_2m: [40],
          weather_code: [0],
          wind_speed_10m: [10],
          wind_gusts_10m: [15],
        },
      }),
    } as Response;
  });
}

function marketFetchImpl(price: number) {
  return vi.fn(async (url: string) => {
    const href = String(url);
    if (href.includes("/chart/")) {
      return {
        ok: true,
        json: async () => ({
          chart: {
            result: [
              {
                meta: {
                  symbol: "BTC-USD",
                  shortName: "Bitcoin USD",
                  regularMarketPrice: price,
                  chartPreviousClose: price - 100,
                  regularMarketDayHigh: price + 50,
                  regularMarketDayLow: price - 50,
                  currency: "USD",
                },
              },
            ],
          },
        }),
      } as Response;
    }
    return { ok: true, json: async () => ({ quotes: [] }) } as Response;
  });
}

function flightsFetchImpl() {
  return vi.fn(async () => {
    return new Response(
      JSON.stringify({
        data: [
          {
            flight: { iata: "LY001", number: "001" },
            departure: {
              iata: "TLV",
              scheduled: "2026-12-04T18:00:00+00:00",
              estimated: "2026-12-04T18:00:00+00:00",
              gate: "A1",
              delay: null,
            },
            arrival: {
              iata: "CDG",
              scheduled: "2026-12-04T22:00:00+00:00",
              estimated: "2026-12-04T22:00:00+00:00",
            },
            airline: { name: "El Al", iata: "LY" },
            flight_status: "scheduled",
          },
        ],
      }),
      { status: 200, headers: { "Content-Type": "application/json" } },
    );
  });
}

beforeEach(() => {
  store.clear();
});

describe("detectForceRefreshIntent (retired NL cue)", () => {
  it("always false — model emits force_refresh on live ACTION", () => {
    expect(detectForceRefreshIntent("תבדקי מחדש את מזג האוויר")).toBe(false);
    expect(detectForceRefreshIntent("מה מזג האוויר בתל אביב")).toBe(false);
  });
});

describe("weather fetchWeatherFacts forceRefresh", () => {
  const base = {
    place: "TLV-P0c",
    latitude: 32.08,
    longitude: 34.78,
    aspects: ["temp"] as const,
    now: new Date("2026-12-04T12:00:00+02:00"),
  };

  it("warm HIT skips fetch; forceRefresh bypasses; expired refetches", async () => {
    const fetchImpl = weatherFetchImpl();
    const first = await fetchWeatherFacts({
      ...base,
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    expect(first?.days[0]?.tempNowC).toBe(22);
    const afterMiss = fetchImpl.mock.calls.length;
    expect(afterMiss).toBeGreaterThan(0);

    await fetchWeatherFacts({
      ...base,
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    expect(fetchImpl.mock.calls.length).toBe(afterMiss);

    await fetchWeatherFacts({
      ...base,
      forceRefresh: true,
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    expect(fetchImpl.mock.calls.length).toBeGreaterThan(afterMiss);
    const afterForce = fetchImpl.mock.calls.length;

    expireAllCacheRows();
    await fetchWeatherFacts({
      ...base,
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    expect(fetchImpl.mock.calls.length).toBeGreaterThan(afterForce);

    // Resolver path (chat → resolveWeatherMessages) also bypasses warm HIT.
    store.clear();
    const resolveFetch = weatherFetchImpl();
    await resolveWeatherMessages({
      place: "TLV-P0c-r",
      useCoords: true,
      latitude: 32.08,
      longitude: 34.78,
      aspects: ["temp"],
      now: base.now,
      fetchImpl: resolveFetch as unknown as typeof fetch,
      composeTip: async () => null,
    });
    const afterResolveMiss = resolveFetch.mock.calls.length;
    await resolveWeatherMessages({
      place: "TLV-P0c-r",
      useCoords: true,
      latitude: 32.08,
      longitude: 34.78,
      aspects: ["temp"],
      now: base.now,
      fetchImpl: resolveFetch as unknown as typeof fetch,
      composeTip: async () => null,
    });
    expect(resolveFetch.mock.calls.length).toBe(afterResolveMiss);
    await resolveWeatherMessages({
      place: "TLV-P0c-r",
      useCoords: true,
      latitude: 32.08,
      longitude: 34.78,
      aspects: ["temp"],
      now: base.now,
      forceRefresh: true,
      fetchImpl: resolveFetch as unknown as typeof fetch,
      composeTip: async () => null,
    });
    expect(resolveFetch.mock.calls.length).toBeGreaterThan(afterResolveMiss);
  });
});

describe("market fetchQuote / resolveMarketReply forceRefresh", () => {
  it("warm HIT skips chart; forceRefresh via resolveMarketReply bypasses; expired refetches", async () => {
    const fetchImpl = marketFetchImpl(65000);
    const q1 = await fetchQuote("ביטקוין", fetchImpl as unknown as typeof fetch);
    expect(q1?.symbol).toBe("BTC-USD");
    const afterMiss = fetchImpl.mock.calls.filter((c) =>
      String(c[0]).includes("/chart/"),
    ).length;
    expect(afterMiss).toBe(1);

    await fetchQuote("ביטקוין", fetchImpl as unknown as typeof fetch);
    expect(
      fetchImpl.mock.calls.filter((c) => String(c[0]).includes("/chart/"))
        .length,
    ).toBe(1);

    await resolveMarketReply({
      queries: ["ביטקוין"],
      forceRefresh: true,
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    expect(
      fetchImpl.mock.calls.filter((c) => String(c[0]).includes("/chart/"))
        .length,
    ).toBe(2);
    const afterForce = 2;

    expireAllCacheRows();
    await fetchQuote("ביטקוין", fetchImpl as unknown as typeof fetch);
    expect(
      fetchImpl.mock.calls.filter((c) => String(c[0]).includes("/chart/"))
        .length,
    ).toBeGreaterThan(afterForce);
  });
});

describe("flights fetchFlightsBoard forceRefresh", () => {
  const boardInput = {
    airport: "TLV",
    direction: "departures" as const,
    airline: "LY",
    apiKey: "p0c-test-key",
    now: new Date("2026-12-04T10:00:00+02:00"),
  };

  it("warm HIT skips AviationStack; forceRefresh bypasses; expired refetches", async () => {
    const fetchImpl = flightsFetchImpl();
    const b1 = await fetchFlightsBoard({
      ...boardInput,
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    expect(b1.rows.length).toBeGreaterThanOrEqual(1);
    expect(fetchImpl.mock.calls.length).toBe(1);

    await fetchFlightsBoard({
      ...boardInput,
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    expect(fetchImpl.mock.calls.length).toBe(1);

    const reply = await resolveFlightsReply({
      ...boardInput,
      forceRefresh: true,
      fetchImpl: fetchImpl as unknown as typeof fetch,
      requireLiveSelect: false,
    });
    expect(reply.length).toBeGreaterThan(0);
    expect(fetchImpl.mock.calls.length).toBe(2);

    expireAllCacheRows();
    await fetchFlightsBoard({
      ...boardInput,
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    expect(fetchImpl.mock.calls.length).toBe(3);
  });
});
