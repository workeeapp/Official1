/**
 * EI-Freshness-P0c — weather + market same-key HIT → forceRefresh Live.
 *
 * Status (2026-12-04): **P0c CLOSED** for approved scope Weather + Market
 * (Live PASS + offline CORE 15/15). Flights Live is **deferred** (not failed).
 *
 * ---------------------------------------------------------------------------
 * Objective: Prove chat.service forceRefresh pass-through for weather and
 * market: an unexpired ExternalDataCache HIT is bypassed on explicit
 * «תבדקי מחדש», with real sendChatMessage + real providers.
 *
 * Isolation (P0b pattern):
 *   - Weather: pin place/coords/aspects on every resolveWeatherMessages.
 *   - Market: pin queries on every resolveMarketReply.
 *   - Evidence: resolver forceRefresh input + ExternalDataCache row +
 *     real fetch host probe (providerFetch). Tip compose mocked null.
 *
 * Sequence per domain (3 turns each = 6 Live LLM turns max):
 *   T1 MISS  — cache row created; provider host hit; !forceRefresh
 *   T2 HIT   — hitCount++; no new provider host hit; !forceRefresh
 *   T3 FORCE — forceRefresh=true; fetchedAt advances; provider host hit again
 *
 * Preconditions:
 *   - Approved eval-db workee_test; WORKEE_DISABLE_WHATSAPP_OUTBOUND=1;
 *     WORKEE_DISABLE_REMINDER_FIRE=1; no production DB; no AviationStack.
 *
 * Out of scope: flights; shopping Live; Soft Try; commit/docs (Task 2).
 *
 * Run (cwd backend):
 *   npm run test:eval-db -- tests/ei-freshness-p0c-weather-market.live-sendchat.eval-db.test.ts
 */
import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { parseReplyMetadata } from "@workee/shared";
import { prisma } from "../src/database/prisma.js";
import { sendChatMessage } from "../src/services/chat.service.js";
import { buildNormalizedCacheKey } from "../src/services/external-cache.service.js";
import {
  buildWebLookupCacheQueryToken,
  detectForceRefreshIntent,
} from "../src/services/external-lookup.service.js";
import { setLlmClientForTests } from "../src/services/llm-client.js";
import { resetPieArbitrationStateForTests } from "../src/services/pie-arbitration.js";
import * as reminderCompose from "../src/services/reminder-compose.js";
import * as reminderFire from "../src/services/reminder-fire.js";
import * as weatherSvc from "../src/services/weather.js";
import * as marketSvc from "../src/services/market.js";
import * as whatsappSend from "../src/services/whatsapp-send.js";
import {
  assertEvalDbAndGtfsUntouched,
  captureMainLiveTurnCheckpoints,
  cleanupHarnessAccount,
  createHarnessAccount,
  createLlmCallRecorder,
  expectLiveTurnCheckpointsCaptured,
  injectProductEnvKey,
  installRecordingLlm,
  installRealFetchHostProbe,
  loadLucyConfig,
  spokenAll,
  wireLucy,
  type HostProbe,
  type LiveTurnCheckpointBundle,
  type LlmCallRecorder,
} from "./helpers/eval-live-provider-harness.js";

const TIMEOUT = 900_000;
const MAX_MAIN_LLM_TURNS = 6;
const REPORT = resolve(
  process.cwd(),
  "scripts/.tmp-ei-freshness-p0c-weather-market-live.json",
);
const ARTIFACTS_DIR = resolve(process.cwd(), "scripts");
const CP_PREFIX = ".tmp-ei-freshness-p0c-wm-cp";
const SUITE_ID = "ei-freshness-p0c-weather-market";

const FIXED_WEATHER_PLACE = "EI-P0c-Herzliya";
const FIXED_WEATHER_LAT = 32.164;
const FIXED_WEATHER_LNG = 34.846;
const FIXED_WEATHER_ASPECTS = ["temp"] as const;
const FIXED_MARKET_QUERY = "ביטקוין";

// Avoid FORCE_REFRESH_RE false positives (e.g. bare «רענון») on T1/T2.
// T2 must still elicit a weather/market ACTION so the warm cache HIT path runs.
const WEATHER_UTTER = {
  miss: "מה הטמפרטורה ב-EI-P0c-Herzliya עכשיו? שלפי מזג אוויר חי.",
  hit: "עוד פעם: מה הטמפרטורה ב-EI-P0c-Herzliya עכשיו? שלפי מזג אוויר חי שוב.",
  force: "תבדקי מחדש את הטמפרטורה ב-EI-P0c-Herzliya",
} as const;

const MARKET_UTTER = {
  miss: "מה מחיר הביטקוין עכשיו? שלפי נתון שוק חי.",
  hit: "עוד פעם: מה מחיר הביטקוין עכשיו? שלפי נתון שוק חי שוב.",
  force: "תבדקי מחדש את מחיר הביטקוין",
} as const;

type Verdict = "PASS" | "FAIL" | "INCONCLUSIVE";
type TurnLabel = "T1-miss" | "T2-hit" | "T3-force";
type Domain = "weather" | "market";

type TurnTrace = {
  domain: Domain;
  turn: TurnLabel;
  forceRefreshInput: boolean;
  cacheHit: boolean;
  providerFetch: boolean;
  cacheKey: string;
  hitCount: number | null;
  fetchedAt: string | null;
  providerHostsThisTurn: string[];
};

type DomainRow = {
  id: Domain;
  verdict: Verdict;
  hardFailures: string[];
  observations: string[];
  evidence: Record<string, unknown>;
  checkpoints: {
    t1: LiveTurnCheckpointBundle | null;
    t2: LiveTurnCheckpointBundle | null;
    t3: LiveTurnCheckpointBundle | null;
  };
  mainLlmTurns: number;
};

const rows: DomainRow[] = [];
let suiteMainLlmTurns = 0;

function expectedWeatherCacheKey(): string {
  const baseQuery = `${FIXED_WEATHER_PLACE}|today|temp`;
  const cacheQuery = buildWebLookupCacheQueryToken({
    query: baseQuery,
    cacheScope: "global",
  });
  return buildNormalizedCacheKey({
    provider: "weather",
    scope: "forecast",
    query: cacheQuery,
    region: "IL",
    lat: FIXED_WEATHER_LAT,
    lng: FIXED_WEATHER_LNG,
  });
}

function expectedMarketCacheKey(): string {
  const cacheQuery = buildWebLookupCacheQueryToken({
    query: FIXED_MARKET_QUERY,
    cacheScope: "global",
  });
  return buildNormalizedCacheKey({
    provider: "market",
    scope: "quote",
    query: cacheQuery,
    region: "IL",
  });
}

function isWeatherProviderHost(host: string): boolean {
  return /open-meteo\.com$/i.test(host);
}

function isMarketProviderHost(host: string): boolean {
  return /yahoo|finance\.yahoo|query[12]?\.finance\.yahoo/i.test(host);
}

async function purgeCacheKey(cacheKey: string): Promise<void> {
  await prisma.externalDataCache.deleteMany({ where: { cacheKey } });
}

function captureCp(input: {
  recorder: LlmCallRecorder;
  utterance: string;
  caseId: string;
  finalReply: string;
  applied: Record<string, unknown>;
}) {
  return captureMainLiveTurnCheckpoints({
    suiteId: SUITE_ID,
    caseId: input.caseId,
    calls: input.recorder.calls,
    utterance: input.utterance,
    finalReply: input.finalReply,
    applied: input.applied,
    artifactsDir: ARTIFACTS_DIR,
    filePrefix: CP_PREFIX,
  });
}

function installWeatherPin(forceLog: boolean[]): { restore: () => void } {
  const original = weatherSvc.resolveWeatherMessages.bind(weatherSvc);
  const spy = vi
    .spyOn(weatherSvc, "resolveWeatherMessages")
    .mockImplementation(async (input) => {
      forceLog.push(input.forceRefresh === true);
      return original({
        ...input,
        place: FIXED_WEATHER_PLACE,
        useCoords: true,
        nearSpeaker: false,
        latitude: FIXED_WEATHER_LAT,
        longitude: FIXED_WEATHER_LNG,
        date: null,
        aspects: [...FIXED_WEATHER_ASPECTS],
        minWaveM: null,
        forceRefresh: input.forceRefresh === true,
      });
    });
  return {
    restore: () => {
      spy.mockRestore();
    },
  };
}

function installMarketPin(forceLog: boolean[]): { restore: () => void } {
  const original = marketSvc.resolveMarketReply.bind(marketSvc);
  const spy = vi
    .spyOn(marketSvc, "resolveMarketReply")
    .mockImplementation(async (input) => {
      forceLog.push(input.forceRefresh === true);
      return original({
        ...input,
        queries: [FIXED_MARKET_QUERY],
        forceRefresh: input.forceRefresh === true,
      });
    });
  return {
    restore: () => {
      spy.mockRestore();
    },
  };
}

async function runDomainArm(input: {
  domain: Domain;
  recorder: LlmCallRecorder;
  utterances: { miss: string; hit: string; force: string };
  expectedKey: string;
  actionPresent: (meta: ReturnType<typeof parseReplyMetadata>) => boolean;
  actionLabel: string;
  fetchProbes: HostProbe[];
  isProviderHost: (host: string) => boolean;
}): Promise<DomainRow> {
  const account = await createHarnessAccount(`ei-p0c-${input.domain}`);
  const lucyId = await wireLucy(account, loadLucyConfig());
  await prisma.employee.update({
    where: { id: account.employeeId },
    data: { addressGender: "male" },
  });

  const hardFailures: string[] = [];
  const observations: string[] = [];
  const traces: TurnTrace[] = [];
  let cp1: LiveTurnCheckpointBundle | null = null;
  let cp2: LiveTurnCheckpointBundle | null = null;
  let cp3: LiveTurnCheckpointBundle | null = null;
  let mainTurns = 0;
  const forceLog: boolean[] = [];
  const pin =
    input.domain === "weather"
      ? installWeatherPin(forceLog)
      : installMarketPin(forceLog);

  try {
    await purgeCacheKey(input.expectedKey);
    resetPieArbitrationStateForTests();

    const turns: Array<{ label: TurnLabel; utter: string; caseId: string }> = [
      {
        label: "T1-miss",
        utter: input.utterances.miss,
        caseId: `${input.domain}-T1-miss`,
      },
      {
        label: "T2-hit",
        utter: input.utterances.hit,
        caseId: `${input.domain}-T2-hit`,
      },
      {
        label: "T3-force",
        utter: input.utterances.force,
        caseId: `${input.domain}-T3-force`,
      },
    ];

    const replies: string[] = [];
    const metas: Array<ReturnType<typeof parseReplyMetadata>> = [];
    let prevFetchedAt: Date | null = null;
    let prevHitCount = 0;
    let prevProviderProbeCount = 0;

    for (const turn of turns) {
      // suiteMainLlmTurns already counts prior turns in this arm — do not double-add.
      if (suiteMainLlmTurns >= MAX_MAIN_LLM_TURNS) {
        hardFailures.push("exceeded_max_main_llm_turns_budget");
        break;
      }

      forceLog.length = 0;
      const probeStart = input.fetchProbes.length;
      input.recorder.reset();
      const r = await sendChatMessage({
        userId: account.userId,
        employeeId: account.employeeId,
        digitalEmployeeId: lucyId,
        message: turn.utter,
      });
      mainTurns += 1;
      suiteMainLlmTurns += 1;

      const meta = parseReplyMetadata(r.reply);
      replies.push(String(r.reply ?? ""));
      metas.push(meta);

      const newProbes = input.fetchProbes.slice(probeStart);
      const providerHosts = [
        ...new Set(
          newProbes
            .filter((p) => input.isProviderHost(p.host))
            .map((p) => p.host),
        ),
      ];
      const providerFetch = providerHosts.length > 0;
      const forceRefreshInput = forceLog.some((v) => v === true);

      const row = await prisma.externalDataCache.findUnique({
        where: { cacheKey: input.expectedKey },
      });

      // Infer cacheHit: warm unexpired row served without provider fetch.
      let cacheHit = false;
      if (turn.label === "T2-hit") {
        cacheHit =
          row != null &&
          !providerFetch &&
          row.hitCount > prevHitCount &&
          prevFetchedAt != null &&
          row.fetchedAt.getTime() === prevFetchedAt.getTime();
      } else if (turn.label === "T1-miss" || turn.label === "T3-force") {
        cacheHit = false;
      }

      const trace: TurnTrace = {
        domain: input.domain,
        turn: turn.label,
        forceRefreshInput,
        cacheHit,
        providerFetch,
        cacheKey: input.expectedKey,
        hitCount: row?.hitCount ?? null,
        fetchedAt: row?.fetchedAt?.toISOString() ?? null,
        providerHostsThisTurn: providerHosts,
      };
      traces.push(trace);

      const cp = captureCp({
        recorder: input.recorder,
        utterance: turn.utter,
        caseId: turn.caseId,
        finalReply: String(r.reply ?? ""),
        applied: {
          domain: input.domain,
          action: input.actionPresent(meta),
          trace,
          forceCue: detectForceRefreshIntent(turn.utter),
        },
      });
      expectLiveTurnCheckpointsCaptured(cp.checkpoints, turn.caseId);
      expect(
        cp.main,
        cp.selectionDiagnostic ?? "main LLM required",
      ).toBeTruthy();
      if (turn.label === "T1-miss") cp1 = cp.checkpoints;
      if (turn.label === "T2-hit") cp2 = cp.checkpoints;
      if (turn.label === "T3-force") cp3 = cp.checkpoints;

      if (!input.actionPresent(meta)) {
        hardFailures.push(`${turn.label}_missing_${input.actionLabel}`);
      }
      if (forceLog.length === 0) {
        hardFailures.push(`${turn.label}_resolver_not_invoked`);
      }

      observations.push(
        `${turn.label} cacheHit=${cacheHit} forceRefresh=${forceRefreshInput} providerFetch=${providerFetch} hosts=${providerHosts.join(",") || "-"} hitCount=${row?.hitCount ?? "null"}`,
      );

      if (turn.label === "T1-miss") {
        if (!row) hardFailures.push("T1_cache_row_missing");
        if (!providerFetch) hardFailures.push("T1_no_provider_fetch");
        if (forceRefreshInput) observations.push("T1_unexpected_forceRefresh");
      }
      if (turn.label === "T2-hit") {
        if (!row) hardFailures.push("T2_cache_row_missing");
        if (providerFetch) hardFailures.push("T2_provider_called_on_hit");
        if (!row || row.hitCount <= prevHitCount) {
          hardFailures.push("T2_hitCount_not_incremented");
        }
        if (
          !row ||
          !prevFetchedAt ||
          row.fetchedAt.getTime() !== prevFetchedAt.getTime()
        ) {
          hardFailures.push("T2_fetchedAt_changed_unexpectedly");
        }
        if (forceRefreshInput) hardFailures.push("T2_forceRefresh_unexpected");
        if (!cacheHit) hardFailures.push("T2_expected_hit_got_miss");
      }
      if (turn.label === "T3-force") {
        if (!forceRefreshInput) hardFailures.push("T3_forceRefresh_not_passed");
        if (!providerFetch) hardFailures.push("T3_no_provider_fetch");
        if (!row) hardFailures.push("T3_cache_row_missing");
        if (
          !row ||
          !prevFetchedAt ||
          row.fetchedAt.getTime() <= prevFetchedAt.getTime()
        ) {
          hardFailures.push("T3_fetchedAt_not_updated");
        }
        if (!detectForceRefreshIntent(turn.utter)) {
          hardFailures.push("T3_utterance_missing_force_cue");
        }
      }

      prevFetchedAt = row?.fetchedAt ?? prevFetchedAt;
      prevHitCount = row?.hitCount ?? prevHitCount;
      prevProviderProbeCount = input.fetchProbes.length;
      void prevProviderProbeCount;
    }

    let verdict: Verdict = "FAIL";
    if (
      hardFailures.includes("T2_expected_hit_got_miss") &&
      (hardFailures.includes("T1_no_provider_fetch") ||
        hardFailures.includes("T1_cache_row_missing") ||
        hardFailures.includes("T1_resolver_not_invoked"))
    ) {
      verdict = "INCONCLUSIVE";
    } else if (hardFailures.length === 0) {
      verdict = "PASS";
    }

    observations.push(
      `spokenT3:${spokenAll(replies[2] ?? "").slice(0, 120)}`,
    );

    return {
      id: input.domain,
      verdict,
      hardFailures,
      observations,
      evidence: {
        expectedKey: input.expectedKey,
        traces,
        meta: {
          t1Weather: metas[0]?.weather ?? null,
          t1Market: metas[0]?.market ?? null,
          t2Weather: metas[1]?.weather ?? null,
          t2Market: metas[1]?.market ?? null,
          t3Weather: metas[2]?.weather ?? null,
          t3Market: metas[2]?.market ?? null,
        },
      },
      checkpoints: { t1: cp1, t2: cp2, t3: cp3 },
      mainLlmTurns: mainTurns,
    };
  } finally {
    pin.restore();
    await cleanupHarnessAccount(account);
  }
}

describe("EI-Freshness-P0c weather+market HIT→forceRefresh (eval-db Live)", () => {
  let restoreRecording: (() => void) | null = null;
  let restoreFetchProbe: (() => void) | null = null;
  let fetchProbes: HostProbe[] = [];
  const recorder = createLlmCallRecorder();

  beforeAll(async () => {
    rows.length = 0;
    suiteMainLlmTurns = 0;
    injectProductEnvKey("OPENAI_API_KEY");
    expect(process.env.OPENAI_API_KEY?.length ?? 0).toBeGreaterThan(10);
    expect(process.env.WORKEE_DISABLE_WHATSAPP_OUTBOUND).toBe("1");
    expect(process.env.WORKEE_DISABLE_REMINDER_FIRE).toBe("1");
    await assertEvalDbAndGtfsUntouched();
    vi.spyOn(whatsappSend, "sendWhatsAppText").mockResolvedValue({
      ok: true as const,
      messageId: "ei-p0c-wm-mock",
    });
    vi.spyOn(reminderFire, "fireDueReminders").mockResolvedValue(undefined);
    vi.spyOn(reminderFire, "scheduleSoon").mockResolvedValue(undefined);
    vi.spyOn(reminderCompose, "composeWeatherLiveTip").mockResolvedValue(null);
    const probe = installRealFetchHostProbe();
    fetchProbes = probe.probes;
    restoreFetchProbe = probe.restore;
    restoreRecording = installRecordingLlm(recorder);
  }, TIMEOUT);

  afterAll(async () => {
    const aviationHits = fetchProbes.filter((p) =>
      /aviationstack/i.test(p.host),
    );
    writeFileSync(
      REPORT,
      JSON.stringify(
        {
          at: new Date().toISOString(),
          suite: SUITE_ID,
          unit: "EI-Freshness-P0c",
          maxMainLlmTurns: MAX_MAIN_LLM_TURNS,
          suiteMainLlmTurns,
          aviationstackCalls: aviationHits.length,
          cases: rows,
        },
        null,
        2,
      ),
      "utf8",
    );
    restoreRecording?.();
    restoreFetchProbe?.();
    setLlmClientForTests(null);
    vi.restoreAllMocks();
    await assertEvalDbAndGtfsUntouched();
  }, TIMEOUT);

  it(
    "weather T1 MISS → T2 HIT → T3 forceRefresh same cacheKey",
    async () => {
      const row = await runDomainArm({
        domain: "weather",
        recorder,
        utterances: WEATHER_UTTER,
        expectedKey: expectedWeatherCacheKey(),
        actionLabel: "weather",
        actionPresent: (meta) => Boolean(meta.weather),
        fetchProbes,
        isProviderHost: isWeatherProviderHost,
      });
      rows.push(row);
      expect(suiteMainLlmTurns, "LLM turn budget").toBeLessThanOrEqual(
        MAX_MAIN_LLM_TURNS,
      );
      expect(
        fetchProbes.filter((p) => /aviationstack/i.test(p.host)),
        "no AviationStack",
      ).toHaveLength(0);
      expect(row.verdict, row.hardFailures.join("; ")).toBe("PASS");
    },
    TIMEOUT,
  );

  it(
    "market T1 MISS → T2 HIT → T3 forceRefresh same cacheKey",
    async () => {
      expect(
        suiteMainLlmTurns,
        "budget remaining for market (3 turns)",
      ).toBeLessThanOrEqual(3);
      const row = await runDomainArm({
        domain: "market",
        recorder,
        utterances: MARKET_UTTER,
        expectedKey: expectedMarketCacheKey(),
        actionLabel: "market",
        actionPresent: (meta) => Boolean(meta.market),
        fetchProbes,
        isProviderHost: isMarketProviderHost,
      });
      rows.push(row);
      expect(suiteMainLlmTurns, "LLM turn budget").toBeLessThanOrEqual(
        MAX_MAIN_LLM_TURNS,
      );
      expect(
        fetchProbes.filter((p) => /aviationstack/i.test(p.host)),
        "no AviationStack",
      ).toHaveLength(0);
      expect(row.verdict, row.hardFailures.join("; ")).toBe("PASS");
    },
    TIMEOUT,
  );
});
