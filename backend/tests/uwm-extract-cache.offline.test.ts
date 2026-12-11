/**
 * Regression (2026-12 spend incident): every web_monitor poll re-ran the paid
 * LLM event extraction on identical retrieval text (mostly web-search cache
 * hits). Identical text must reuse the stored extraction; different text, a
 * new day, or a cache outage must still extract — and a model failure must
 * never be paid twice. Runs the real defaultExtractImpl + withExternalCache;
 * only OpenAI and the ExternalDataCaches table are stubbed.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const { store, create, cacheDown } = vi.hoisted(() => ({
  store: new Map<string, { payload: unknown; expiresAt: Date; fetchedAt: Date; hitCount: number }>(),
  create: vi.fn(),
  cacheDown: { value: false },
}));

vi.mock("../src/database/prisma.js", () => ({
  prisma: {
    externalDataCache: {
      findUnique: vi.fn(async ({ where }: { where: { cacheKey: string } }) => {
        if (cacheDown.value) throw new Error("db down");
        const row = store.get(where.cacheKey);
        return row ? { cacheKey: where.cacheKey, ...row } : null;
      }),
      update: vi.fn(async ({ where }: { where: { cacheKey: string } }) => {
        const row = store.get(where.cacheKey)!;
        row.hitCount += 1;
        return row;
      }),
      upsert: vi.fn(async ({ where, create: c }: { where: { cacheKey: string }; create: { payload: unknown; expiresAt: Date; fetchedAt: Date } }) => {
        store.set(where.cacheKey, { payload: c.payload, expiresAt: c.expiresAt, fetchedAt: c.fetchedAt, hitCount: 0 });
        return c;
      }),
      deleteMany: vi.fn(async () => ({ count: 0 })),
    },
  },
}));

vi.mock("../src/config/env.js", () => ({
  getEnv: () => ({ NODE_ENV: "test", OPENAI_API_KEY: "sk-test-not-real" }),
}));

vi.mock("openai", () => ({
  default: class {
    responses = { create };
  },
}));

import { extractValidatedEventCandidates } from "../src/services/uwm-event-candidate-extract.js";

const DOMAINS = [
  { intent: "remind me before the filing deadline", query: "filing deadline", text: "Quarterly filing Q-17 due 2026-12-20 12:00 UTC https://regulator.example.gov/q17" },
  { intent: "tell me before the launch", query: "product launch date", text: "Spring store opens 2026-12-20 12:00 UTC https://brand.example.com/spring" },
  { intent: "remind me before the hearing", query: "council hearing", text: "Zoning amendment hearing 2026-12-20 12:00 UTC https://council.example.org/zoning" },
];

const extract = (d: (typeof DOMAINS)[number], text: string, now: Date) =>
  extractValidatedEventCandidates({ text, sources: [], intent: d.intent, canonicalQuery: d.query, now, defaultTimeZone: "UTC" });

const day1 = new Date("2026-12-10T08:00:00.000Z");

beforeEach(() => {
  store.clear();
  cacheDown.value = false;
  create.mockReset().mockResolvedValue({ output_text: '{"candidates":[]}' });
});

describe.each(DOMAINS)("extraction cache — $query", (d) => {
  it("identical text across 20 polls the same day → ONE model call (was 20)", async () => {
    for (let i = 0; i < 20; i++) {
      await extract(d, d.text, new Date(day1.getTime() + i * 30 * 60_000));
    }
    expect(create).toHaveBeenCalledTimes(1);
  });

  it("changed text → new model call", async () => {
    await extract(d, d.text, day1);
    await extract(d, `${d.text} (rescheduled to 13:00)`, day1);
    expect(create).toHaveBeenCalledTimes(2);
  });

  it("next day, same text → re-extracted (upcoming/past depends on now)", async () => {
    await extract(d, d.text, day1);
    await extract(d, d.text, new Date(day1.getTime() + 24 * 3_600_000));
    expect(create).toHaveBeenCalledTimes(2);
  });
});

describe("extraction cache failure modes", () => {
  const d = DOMAINS[0]!;

  it("cache unavailable → still extracts (uncached), one call per poll", async () => {
    cacheDown.value = true;
    await extract(d, d.text, day1);
    await extract(d, d.text, day1);
    expect(create).toHaveBeenCalledTimes(2);
  });

  it("model error → surfaced once, never retried by the cache fallback", async () => {
    create.mockReset().mockRejectedValue(new Error("upstream 500"));
    await expect(extract(d, d.text, day1)).rejects.toThrow("upstream 500");
    expect(create).toHaveBeenCalledTimes(1);
    // Failure is not cached: the next poll tries again.
    create.mockReset().mockResolvedValue({ output_text: '{"candidates":[]}' });
    await extract(d, d.text, day1);
    expect(create).toHaveBeenCalledTimes(1);
  });
});
