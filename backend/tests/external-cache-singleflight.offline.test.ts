/**
 * In-process singleflight for withExternalCache + cachedHostedWebSearch miss race.
 * Uses an in-memory ExternalDataCache stand-in so production cache code runs without eval-db.
 *
 *   npm test -- tests/external-cache-singleflight.offline.test.ts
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
  buildNormalizedCacheKey,
  externalCacheInFlightSizeForTests,
  withExternalCache,
} from "../src/services/external-cache.service.js";
import { cachedHostedWebSearch } from "../src/services/external-lookup.service.js";

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

beforeEach(() => {
  store.clear();
  expect(externalCacheInFlightSizeForTests()).toBe(0);
});

describe("withExternalCache in-process singleflight", () => {
  const base = {
    provider: "web_page",
    scope: "monitor_url",
    query: "https://example.com/shared",
    region: "IL",
    ttlTier: "DAILY" as const,
    ttlSeconds: 1800,
  };

  it("1: N concurrent cold MISS → exactly one fetch", async () => {
    let fetches = 0;
    const fetcher = async () => {
      fetches += 1;
      await delay(40);
      return { ok: true, text: "body", v: fetches };
    };
    const results = await Promise.all(
      Array.from({ length: 8 }, () =>
        withExternalCache({ ...base, fetcher }),
      ),
    );
    expect(fetches).toBe(1);
    expect(results.every((r) => r.cacheHit === false)).toBe(true);
    expect(new Set(results.map((r) => JSON.stringify(r.payload))).size).toBe(1);
    expect(externalCacheInFlightSizeForTests()).toBe(0);
    const row = store.get(results[0]!.cacheKey);
    expect(row?.hitCount).toBe(0);
  });

  it("2: warm HIT increments hitCount and skips fetch", async () => {
    let fetches = 0;
    const cold = await withExternalCache({
      ...base,
      fetcher: async () => {
        fetches += 1;
        return { ok: true, text: "warm" };
      },
    });
    expect(fetches).toBe(1);
    expect(cold.cacheHit).toBe(false);

    const hit = await withExternalCache({
      ...base,
      fetcher: async () => {
        fetches += 1;
        return { ok: true, text: "should-not-run" };
      },
    });
    expect(fetches).toBe(1);
    expect(hit.cacheHit).toBe(true);
    expect(hit.payload).toEqual({ ok: true, text: "warm" });
    expect(store.get(hit.cacheKey)?.hitCount).toBe(1);
  });

  it("3: forced warm request performs a fetch", async () => {
    let fetches = 0;
    await withExternalCache({
      ...base,
      query: "https://example.com/force",
      fetcher: async () => {
        fetches += 1;
        return { v: 1 };
      },
    });
    const forced = await withExternalCache({
      ...base,
      query: "https://example.com/force",
      forceRefresh: true,
      fetcher: async () => {
        fetches += 1;
        return { v: 2 };
      },
    });
    expect(fetches).toBe(2);
    expect(forced.cacheHit).toBe(false);
    expect(forced.payload).toEqual({ v: 2 });
  });

  it("4: concurrent forced requests share one fetch", async () => {
    const query = "https://example.com/force-concurrent";
    await withExternalCache({
      ...base,
      query,
      fetcher: async () => ({ seed: true }),
    });
    let fetches = 0;
    const results = await Promise.all(
      Array.from({ length: 5 }, () =>
        withExternalCache({
          ...base,
          query,
          forceRefresh: true,
          fetcher: async () => {
            fetches += 1;
            await delay(30);
            return { v: fetches };
          },
        }),
      ),
    );
    expect(fetches).toBe(1);
    expect(results.every((r) => r.cacheHit === false)).toBe(true);
    expect(results.every((r) => (r.payload as { v: number }).v === 1)).toBe(
      true,
    );
    expect(externalCacheInFlightSizeForTests()).toBe(0);
  });

  it("5: different keys do not coalesce", async () => {
    let fetches = 0;
    const gate = { release: null as null | (() => void) };
    const waitGate = new Promise<void>((resolve) => {
      gate.release = resolve;
    });
    const mk = (query: string) =>
      withExternalCache({
        ...base,
        query,
        fetcher: async () => {
          fetches += 1;
          await waitGate;
          return { query };
        },
      });
    const p1 = mk("https://a.example/1");
    const p2 = mk("https://b.example/2");
    await delay(10);
    expect(fetches).toBe(2);
    gate.release?.();
    const [r1, r2] = await Promise.all([p1, p2]);
    expect(r1.cacheKey).not.toBe(r2.cacheKey);
    expect(r1.payload).toEqual({ query: "https://a.example/1" });
    expect(r2.payload).toEqual({ query: "https://b.example/2" });
  });

  it("6: fetcher failure rejects waiters, cleans map, permits retry", async () => {
    let fetches = 0;
    const failing = () =>
      withExternalCache({
        ...base,
        query: "https://example.com/fail",
        fetcher: async () => {
          fetches += 1;
          await delay(20);
          throw new Error("upstream_down");
        },
      });
    const settled = await Promise.allSettled([failing(), failing(), failing()]);
    expect(fetches).toBe(1);
    expect(settled.every((s) => s.status === "rejected")).toBe(true);
    expect(externalCacheInFlightSizeForTests()).toBe(0);
    expect(
      store.has(
        buildNormalizedCacheKey({
          provider: base.provider,
          scope: base.scope,
          query: "https://example.com/fail",
          region: base.region,
        }),
      ),
    ).toBe(false);

    const ok = await withExternalCache({
      ...base,
      query: "https://example.com/fail",
      fetcher: async () => {
        fetches += 1;
        return { recovered: true };
      },
    });
    expect(fetches).toBe(2);
    expect(ok.payload).toEqual({ recovered: true });
  });
});

describe("cachedHostedWebSearch miss race + rediscovery", () => {
  it("7: peer-filled cache after outer MISS → no second search", async () => {
    let searches = 0;
    const query = "hapoel registration opens singleflight peer";
    const searchImpl = async (q: string, _model: string) => {
      searches += 1;
      await delay(25);
      return {
        text: `result for ${q}`,
        sources: ["https://example.com/a"],
        usage: null,
        raw: null,
      };
    };

    // Peer fills the global monitor key while another caller is past outer peek.
    // Simulate: first call completes; second call starts after store is warm
    // but we also prove concurrent join — start B's withExternalCache path via
    // overlapping cachedHostedWebSearch without forceRefresh.
    const a = cachedHostedWebSearch({
      query,
      cacheScope: "global",
      scope: "monitor",
      searchImpl,
      now: new Date("2026-11-27T12:00:00.000Z"),
    });
    // Overlap: B starts while A is still fetching (singleflight) OR after A
    // wrote — either way searches must stay 1.
    await delay(5);
    const b = cachedHostedWebSearch({
      query,
      cacheScope: "global",
      scope: "monitor",
      searchImpl,
      now: new Date("2026-11-27T12:00:00.000Z"),
    });
    const [ra, rb] = await Promise.all([a, b]);
    expect(searches).toBe(1);
    expect(ra.payload.text).toContain("result for");
    expect(rb.payload.text).toBe(ra.payload.text);
    expect(externalCacheInFlightSizeForTests()).toBe(0);

    // Staggered peer-fill: C arrives after warm row — HIT, still one search total.
    const c = await cachedHostedWebSearch({
      query,
      cacheScope: "global",
      scope: "monitor",
      searchImpl,
      now: new Date("2026-11-27T12:00:00.000Z"),
    });
    expect(searches).toBe(1);
    expect(c.cacheHit).toBe(true);
  });

  it("8: UWM forced rediscovery still bypasses warm cached data", async () => {
    let searches = 0;
    const query = "bound url rediscovery force refresh";
    const searchImpl = async (_q: string, _model: string) => {
      searches += 1;
      return {
        text: `generation-${searches}`,
        sources: [`https://example.com/g${searches}`],
        usage: null,
        raw: null,
      };
    };
    const now = new Date("2026-11-27T15:00:00.000Z");
    const warm = await cachedHostedWebSearch({
      query,
      cacheScope: "global",
      scope: "monitor",
      searchImpl,
      now,
    });
    expect(searches).toBe(1);
    expect(warm.cacheHit).toBe(false);

    const rediscovery = await cachedHostedWebSearch({
      query,
      cacheScope: "global",
      scope: "monitor",
      forceRefresh: true,
      searchImpl,
      now,
    });
    expect(searches).toBe(2);
    expect(rediscovery.cacheHit).toBe(false);
    expect(rediscovery.payload.text).toBe("generation-2");
    expect(rediscovery.payload.text).not.toBe(warm.payload.text);
  });
});
