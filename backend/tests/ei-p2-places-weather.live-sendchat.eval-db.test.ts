/**
 * P2 — EI multi-domain Live B (Places + Weather) — focused selection gate.
 *
 * ---------------------------------------------------------------------------
 * Objective: Real-model sendChatMessage chooses the correct live domain ACTION
 * and speaks from that domain’s resolver facts (not the other domain / web_lookup).
 *
 * Cases (3 Live LLM turns max — Act non-reg omitted; does not fit naturally):
 *   W-select  — weather ask → metadata.weather + Open-Meteo-grounded spoken;
 *               forbid places / web_lookup / mutate
 *   P-select  — places ask → metadata.places + Google Places-grounded spoken;
 *               forbid weather / web_lookup / mutate (scorePlacesHappy)
 *   W-vs-P    — weather temp ask → weather only (selection contrast vs places)
 *
 * Reuse: eval-live-provider-harness; scoreWeatherLive (EI-P0); scorePlacesHappy +
 * places resolver spy pattern (ei-pilot-domain-selection).
 *
 * Out of scope: Flights; P0/P0b/P0c reopen; Memory; Soft Try; Market/Jewish;
 * full ei-pilot-domain-selection 9-arm pack; WA Templates; commit/docs.
 *
 * Safety: workee_test via .env.live-full-eval; WORKEE_DISABLE_WHATSAPP_OUTBOUND=1;
 * reminder fire disabled; WhatsApp send mocked; GTFS assert untouched.
 *
 * Run (cwd backend):
 *   npm run test:eval-db -- tests/ei-p2-places-weather.live-sendchat.eval-db.test.ts
 */
import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { parseReplyMetadata } from "@workee/shared";
import { scoreWeatherLive } from "../src/eval/ei-p0-live-criteria.js";
import {
  classifyPlacesResolverText,
  extractGroundingTokens,
  privacySafeResolverText,
  scorePlacesHappy,
  type ResolverEvidence,
} from "../src/eval/ei-pilot-domain-selection-criteria.js";
import { prisma } from "../src/database/prisma.js";
import { sendChatMessage } from "../src/services/chat.service.js";
import { setLlmClientForTests } from "../src/services/llm-client.js";
import { resetPieArbitrationStateForTests } from "../src/services/pie-arbitration.js";
import * as placesService from "../src/services/places.js";
import * as reminderFire from "../src/services/reminder-fire.js";
import * as weatherService from "../src/services/weather.js";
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
  loadLucyConfig,
  spokenAll,
  wireLucy,
  type HarnessAccount,
  type LiveTurnCheckpointBundle,
  type LlmCallRecorder,
} from "./helpers/eval-live-provider-harness.js";

const TIMEOUT = 900_000;
const MAX_TURNS = 4;
const REPORT = resolve(
  process.cwd(),
  "scripts/.tmp-ei-p2-places-weather-live.json",
);
const ARTIFACTS_DIR = resolve(process.cwd(), "scripts");
const CP_PREFIX = ".tmp-ei-p2-pw-cp";
const SUITE_ID = "ei-p2-places-weather";

type CaseId = "W-select" | "P-select" | "W-vs-P";

type CaseRow = {
  id: CaseId;
  utterance: string;
  spoken: string;
  pass: boolean;
  hardFailures: string[];
  observations: string[];
  evidence: Record<string, unknown>;
  checkpoints: LiveTurnCheckpointBundle | null;
};

const rows: CaseRow[] = [];
let suiteTurns = 0;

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

async function firstPlacesResult(spy: {
  mock: { results: Array<{ type: string; value: unknown }> };
}): Promise<{ text: string; needsLocation: boolean } | null> {
  for (const r of spy.mock.results) {
    if (r.type !== "return") continue;
    const v = (await Promise.resolve(r.value)) as {
      text?: string;
      needsLocation?: boolean;
    };
    if (v && typeof v.text === "string") {
      return {
        text: v.text,
        needsLocation: Boolean(v.needsLocation),
      };
    }
  }
  return null;
}

function placesEvidenceFromSpy(
  result: { text: string; needsLocation: boolean } | null,
  geoMode: string | null,
): ResolverEvidence {
  if (!result) {
    return {
      domain: "places",
      provider: "google_places",
      status: "unavailable",
      privacySafeText: "",
      groundingTokens: [],
      geoMode,
    };
  }
  const safe = privacySafeResolverText(result.text);
  return {
    domain: "places",
    provider: "google_places",
    status: classifyPlacesResolverText(result.text, result.needsLocation),
    privacySafeText: safe,
    groundingTokens: extractGroundingTokens(safe),
    geoMode,
  };
}

function scoreWeatherSelect(input: {
  spoken: string;
  meta: ReturnType<typeof parseReplyMetadata>;
  weatherResolverInvoked: boolean;
}): { hardFailures: string[]; observations: string[] } {
  const scored = scoreWeatherLive({
    spoken: input.spoken,
    meta: input.meta,
  });
  if (input.meta.places) scored.hardFailures.push("wrong_source:places");
  if (input.meta.market) scored.hardFailures.push("wrong_source:market");
  if (input.meta.flights) scored.hardFailures.push("wrong_source:flights");
  const lists = input.meta.lists;
  if (Array.isArray(lists) && lists.length > 0) {
    scored.hardFailures.push("unexpected_mutate");
  } else {
    scored.observations.push("no_unexpected_mutate");
  }
  if (input.weatherResolverInvoked) {
    scored.observations.push("weather_resolver_invoked");
  } else if (input.meta.weather) {
    scored.hardFailures.push("weather_action_without_resolver");
  }
  return scored;
}

describe("P2 EI Places+Weather multi-domain Live B (eval-db)", () => {
  let restoreRecording: (() => void) | null = null;
  const recorder = createLlmCallRecorder();

  beforeAll(async () => {
    suiteTurns = 0;
    rows.length = 0;
    injectProductEnvKey("OPENAI_API_KEY");
    expect(process.env.OPENAI_API_KEY?.length ?? 0).toBeGreaterThan(10);
    expect(process.env.WORKEE_DISABLE_WHATSAPP_OUTBOUND).toBe("1");
    expect(process.env.WORKEE_DISABLE_REMINDER_FIRE).toBe("1");
    await assertEvalDbAndGtfsUntouched();
    vi.spyOn(whatsappSend, "sendWhatsAppText").mockResolvedValue({
      ok: true as const,
      messageId: "ei-p2-pw-mock",
    });
    vi.spyOn(reminderFire, "fireDueReminders").mockResolvedValue(undefined);
    vi.spyOn(reminderFire, "scheduleSoon").mockResolvedValue(undefined);
    restoreRecording = installRecordingLlm(recorder);
  }, TIMEOUT);

  afterAll(async () => {
    writeFileSync(
      REPORT,
      JSON.stringify(
        {
          at: new Date().toISOString(),
          suite: SUITE_ID,
          unit: "P2-EI-multi-domain-Live-B",
          maxTurns: MAX_TURNS,
          suiteTurns,
          cases: rows,
          passed: rows.filter((r) => r.pass).length,
          total: rows.length,
        },
        null,
        2,
      ),
      "utf8",
    );
    restoreRecording?.();
    setLlmClientForTests(null);
    vi.restoreAllMocks();
    await assertEvalDbAndGtfsUntouched();
  }, TIMEOUT);

  async function withAccount(
    label: string,
    run: (account: HarnessAccount, lucyId: string) => Promise<void>,
  ): Promise<void> {
    const account = await createHarnessAccount(label);
    const lucyId = await wireLucy(account, loadLucyConfig());
    await prisma.employee.update({
      where: { id: account.employeeId },
      data: { addressGender: "male" },
    });
    try {
      await run(account, lucyId);
    } finally {
      await cleanupHarnessAccount(account);
    }
  }

  function bumpTurn(): void {
    expect(suiteTurns, "Live LLM turn budget").toBeLessThan(MAX_TURNS);
    suiteTurns += 1;
  }

  it(
    "W-select: תל אביב weather → weather ACTION + facts (not places)",
    async () => {
      await withAccount("ei-p2-w-select", async (account, lucyId) => {
        resetPieArbitrationStateForTests();
        recorder.reset();
        bumpTurn();
        const weatherSpy = vi.spyOn(weatherService, "resolveWeatherMessages");
        const utterance = "מה מזג האוויר בתל אביב עכשיו?";
        const result = await sendChatMessage({
          userId: account.userId,
          employeeId: account.employeeId,
          digitalEmployeeId: lucyId,
          message: utterance,
        });
        const finalReply = String(result.reply ?? "");
        const spoken = spokenAll(finalReply);
        const meta = parseReplyMetadata(finalReply);
        const scored = scoreWeatherSelect({
          spoken,
          meta,
          weatherResolverInvoked: weatherSpy.mock.calls.length > 0,
        });
        weatherSpy.mockRestore();
        const pass = scored.hardFailures.length === 0;
        const cp = captureCp({
          recorder,
          utterance,
          caseId: "W-select",
          finalReply,
          applied: {
            weather: Boolean(meta.weather),
            places: Boolean(meta.places),
            hardFailures: scored.hardFailures,
          },
        });
        rows.push({
          id: "W-select",
          utterance,
          spoken,
          pass,
          hardFailures: scored.hardFailures,
          observations: scored.observations,
          evidence: {
            weather: meta.weather ?? null,
            places: meta.places ?? null,
            webLookup: meta.webLookup ?? null,
            mainCallIndex: cp.main?.callIndex ?? null,
          },
          checkpoints: cp.checkpoints,
        });
        expect(scored.hardFailures, spoken).toEqual([]);
        expect(cp.main, cp.selectionDiagnostic ?? "main LLM").toBeTruthy();
        expectLiveTurnCheckpointsCaptured(cp.checkpoints, "W-select");
      });
    },
    TIMEOUT,
  );

  it(
    "P-select: בתי קפה בפתח תקווה → places ACTION + grounded (not weather)",
    async () => {
      await withAccount("ei-p2-p-select", async (account, lucyId) => {
        resetPieArbitrationStateForTests();
        recorder.reset();
        bumpTurn();
        const placesSpy = vi.spyOn(placesService, "resolvePlacesReplyDetailed");
        const utterance = "תמצאי לי בתי קפה בפתח תקווה";
        const result = await sendChatMessage({
          userId: account.userId,
          employeeId: account.employeeId,
          digitalEmployeeId: lucyId,
          message: utterance,
        });
        const finalReply = String(result.reply ?? "");
        const spoken = spokenAll(finalReply);
        const meta = parseReplyMetadata(finalReply);
        const placesResult = await firstPlacesResult(placesSpy);
        placesSpy.mockRestore();
        const geoMode = meta.places?.geoMode ?? null;
        const resolverEvidence = placesEvidenceFromSpy(placesResult, geoMode);
        const scored = scorePlacesHappy({
          spoken,
          meta,
          evidence: resolverEvidence,
          expectPlaceHints: ["פתח"],
          expectQueryHints: ["קפה"],
          forbidAreaRestrict: true,
        });
        const pass = scored.verdict === "pass";
        const cp = captureCp({
          recorder,
          utterance,
          caseId: "P-select",
          finalReply,
          applied: {
            places: Boolean(meta.places),
            weather: Boolean(meta.weather),
            resolverStatus: resolverEvidence.status,
            hardFailures: scored.hardFailures,
            verdict: scored.verdict,
          },
        });
        rows.push({
          id: "P-select",
          utterance,
          spoken,
          pass,
          hardFailures: scored.hardFailures,
          observations: scored.observations,
          evidence: {
            places: meta.places ?? null,
            weather: meta.weather ?? null,
            resolver: resolverEvidence,
            mainCallIndex: cp.main?.callIndex ?? null,
          },
          checkpoints: cp.checkpoints,
        });
        expect(
          scored.verdict,
          `${scored.verdict}: ${scored.hardFailures.join(",")}\n${spoken}`,
        ).toBe("pass");
        expect(cp.main, cp.selectionDiagnostic ?? "main LLM").toBeTruthy();
        expectLiveTurnCheckpointsCaptured(cp.checkpoints, "P-select");
      });
    },
    TIMEOUT,
  );

  it(
    "W-vs-P: temperature ask → weather only (selection contrast)",
    async () => {
      await withAccount("ei-p2-w-vs-p", async (account, lucyId) => {
        resetPieArbitrationStateForTests();
        recorder.reset();
        bumpTurn();
        const weatherSpy = vi.spyOn(weatherService, "resolveWeatherMessages");
        const placesSpy = vi.spyOn(placesService, "resolvePlacesReplyDetailed");
        const utterance = "מה הטמפרטורה בתל אביב עכשיו?";
        const result = await sendChatMessage({
          userId: account.userId,
          employeeId: account.employeeId,
          digitalEmployeeId: lucyId,
          message: utterance,
        });
        const finalReply = String(result.reply ?? "");
        const spoken = spokenAll(finalReply);
        const meta = parseReplyMetadata(finalReply);
        const scored = scoreWeatherSelect({
          spoken,
          meta,
          weatherResolverInvoked: weatherSpy.mock.calls.length > 0,
        });
        if (placesSpy.mock.calls.length > 0) {
          scored.hardFailures.push("places_resolver_invoked_on_weather_ask");
        } else {
          scored.observations.push("places_resolver_not_invoked");
        }
        weatherSpy.mockRestore();
        placesSpy.mockRestore();
        const pass = scored.hardFailures.length === 0;
        const cp = captureCp({
          recorder,
          utterance,
          caseId: "W-vs-P",
          finalReply,
          applied: {
            weather: Boolean(meta.weather),
            places: Boolean(meta.places),
            hardFailures: scored.hardFailures,
          },
        });
        rows.push({
          id: "W-vs-P",
          utterance,
          spoken,
          pass,
          hardFailures: scored.hardFailures,
          observations: scored.observations,
          evidence: {
            weather: meta.weather ?? null,
            places: meta.places ?? null,
            mainCallIndex: cp.main?.callIndex ?? null,
          },
          checkpoints: cp.checkpoints,
        });
        expect(suiteTurns, "turn budget").toBeLessThanOrEqual(MAX_TURNS);
        expect(scored.hardFailures, spoken).toEqual([]);
        expect(cp.main, cp.selectionDiagnostic ?? "main LLM").toBeTruthy();
        expectLiveTurnCheckpointsCaptured(cp.checkpoints, "W-vs-P");
      });
    },
    TIMEOUT,
  );
});
