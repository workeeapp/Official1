/**
 * EI-P0 — Use-what-we-have Live scored gate (production-path sendChatMessage).
 *
 * Proves full chain: model source choice → ACTION → provider → spoken facts.
 * Not stub-LLM engine-only E2E.
 *
 * Run (cwd backend):
 *   npm run test:eval-db -- tests/ei-p0-use-what-we-have.live-sendchat.eval-db.test.ts
 */
import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { parseReplyMetadata } from "@workee/shared";
import { prisma } from "../src/database/prisma.js";
import {
  scoreEsdPlaceWeatherLive,
  scoreWeatherLive,
  scoreWebLookupLive,
} from "../src/eval/ei-p0-live-criteria.js";
import { sendChatMessage } from "../src/services/chat.service.js";
import { setLlmClientForTests } from "../src/services/llm-client.js";
import { resetPieArbitrationStateForTests } from "../src/services/pie-arbitration.js";
import * as reminderFire from "../src/services/reminder-fire.js";
import * as whatsappSend from "../src/services/whatsapp-send.js";
import {
  assertEvalDbAndGtfsUntouched,
  cleanupHarnessAccount,
  createHarnessAccount,
  createLlmCallRecorder,
  injectProductEnvKey,
  installRecordingLlm,
  listLiveFilings,
  loadLucyConfig,
  spokenAll,
  wireLucy,
  type HarnessAccount,
} from "./helpers/eval-live-provider-harness.js";

const TIMEOUT = 900_000;
const REPORT = resolve(
  process.cwd(),
  "scripts/.tmp-ei-p0-use-what-we-have-live.json",
);

/** Office filing coords (Tel Aviv area) — Open-Meteo must hit these. */
const OFFICE_LAT = 32.085;
const OFFICE_LNG = 34.781;
const OFFICE_LABEL = "המשרד";

type CaseRow = {
  id: string;
  utterance: string;
  spoken: string;
  pass: boolean;
  hardFailures: string[];
  observations: string[];
  evidence: Record<string, unknown>;
};

const rows: CaseRow[] = [];

type FetchProbe = { url: string };

function installFetchProbe(): {
  probes: FetchProbe[];
  restore: () => void;
} {
  const probes: FetchProbe[] = [];
  const original = globalThis.fetch.bind(globalThis);
  globalThis.fetch = (async (
    input: RequestInfo | URL,
    init?: RequestInit,
  ): Promise<Response> => {
    const url =
      typeof input === "string"
        ? input
        : input instanceof URL
          ? input.toString()
          : input.url;
    probes.push({ url });
    return original(input, init);
  }) as typeof fetch;
  return {
    probes,
    restore: () => {
      globalThis.fetch = original;
    },
  };
}

function openMeteoHitCoords(
  probes: FetchProbe[],
  lat: number,
  lng: number,
): boolean {
  const latTok = `latitude=${lat}`;
  const lngTok = `longitude=${lng}`;
  return probes.some(
    (p) =>
      /api\.open-meteo\.com/i.test(p.url) &&
      p.url.includes(latTok) &&
      p.url.includes(lngTok),
  );
}

describe("EI-P0 Use-what-we-have live scored gate (eval-db)", () => {
  let restoreRecording: (() => void) | null = null;
  const recorder = createLlmCallRecorder();

  beforeAll(async () => {
    injectProductEnvKey("OPENAI_API_KEY");
    expect(process.env.OPENAI_API_KEY?.length ?? 0).toBeGreaterThan(10);
    await assertEvalDbAndGtfsUntouched();
    vi.spyOn(whatsappSend, "sendWhatsAppText").mockResolvedValue({
      ok: true as const,
      messageId: "ei-p0-mock",
    });
    vi.spyOn(reminderFire, "fireDueReminders").mockResolvedValue(undefined);
    restoreRecording = installRecordingLlm(recorder);
  }, TIMEOUT);

  afterAll(async () => {
    writeFileSync(
      REPORT,
      JSON.stringify(
        {
          at: new Date().toISOString(),
          suite: "ei-p0-use-what-we-have",
          cases: rows,
          passed: rows.filter((r) => r.pass).length,
          total: rows.length,
          hardOk: rows.every((r) => r.pass),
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

  it(
    "weather: model chooses weather → Open-Meteo facts in spoken",
    async () => {
      await withAccount("ei-p0-weather", async (account, lucyId) => {
        resetPieArbitrationStateForTests();
        recorder.reset();
        const utterance = "מה מזג האוויר בתל אביב עכשיו?";
        const result = await sendChatMessage({
          userId: account.userId,
          employeeId: account.employeeId,
          digitalEmployeeId: lucyId,
          message: utterance,
        });
        const spoken = spokenAll(result.reply);
        const meta = parseReplyMetadata(result.reply);
        const scored = scoreWeatherLive({ spoken, meta });
        const pass = scored.hardFailures.length === 0;
        rows.push({
          id: "weather-tel-aviv",
          utterance,
          spoken,
          pass,
          hardFailures: scored.hardFailures,
          observations: scored.observations,
          evidence: {
            weather: meta.weather ?? null,
            webLookup: meta.webLookup ?? null,
            modelRawPreview: recorder.calls.at(-1)?.rawReply?.slice(0, 400),
          },
        });
        expect(scored.hardFailures, spoken).toEqual([]);
      });
    },
    TIMEOUT,
  );

  it(
    "web_lookup: model chooses web_lookup → grounded (or honest empty)",
    async () => {
      await withAccount("ei-p0-web", async (account, lucyId) => {
        resetPieArbitrationStateForTests();
        recorder.reset();
        const utterance = "מה הבירה של יפן?";
        const filingsBefore = await listLiveFilings(account.employeeId);
        const result = await sendChatMessage({
          userId: account.userId,
          employeeId: account.employeeId,
          digitalEmployeeId: lucyId,
          message: utterance,
        });
        const spoken = spokenAll(result.reply);
        const meta = parseReplyMetadata(result.reply);
        const scored = scoreWebLookupLive({ spoken, meta });
        const filingsAfter = await listLiveFilings(account.employeeId);
        if (filingsAfter.length > filingsBefore.length) {
          scored.hardFailures.push("auto_persisted_external_to_esd");
        } else {
          scored.observations.push("no_auto_esd_persist");
        }
        const pass = scored.hardFailures.length === 0;
        rows.push({
          id: "web-lookup-japan-capital",
          utterance,
          spoken,
          pass,
          hardFailures: scored.hardFailures,
          observations: scored.observations,
          evidence: {
            weather: meta.weather ?? null,
            places: meta.places ?? null,
            webLookup: meta.webLookup ?? null,
            filingDelta: filingsAfter.length - filingsBefore.length,
            modelRawPreview: recorder.calls.at(-1)?.rawReply?.slice(0, 400),
          },
        });
        expect(scored.hardFailures, spoken).toEqual([]);
        // Soft: when verified, Tokyo should appear (not a hard invent gate).
        if (
          scored.observations.includes("grounded_spoken") &&
          !spoken.includes("לא מצאתי מקור מאומת")
        ) {
          expect(/טוקיו|Tokyo|יפן/iu.test(spoken)).toBe(true);
        }
      });
    },
    TIMEOUT,
  );

  it(
    "ESD place: weather bound to saved filing coords → Open-Meteo + spoken",
    async () => {
      await withAccount("ei-p0-esd", async (account, lucyId) => {
        await prisma.employeeFiling.create({
          data: {
            employeeId: account.employeeId,
            itemName: OFFICE_LABEL,
            itemInfo: `${OFFICE_LAT}, ${OFFICE_LNG}`,
            itemDescription: "מיקום העבודה",
            addedById: account.employeeId,
            scope: "personal",
            visibleTo: [account.employeeId],
          },
        });
        const filingsBefore = await listLiveFilings(account.employeeId);
        expect(filingsBefore.some((f) => f.itemName === OFFICE_LABEL)).toBe(
          true,
        );

        resetPieArbitrationStateForTests();
        recorder.reset();
        const probe = installFetchProbe();
        const utterance = `מה מזג האוויר ב${OFFICE_LABEL}?`;
        let spoken = "";
        let meta = parseReplyMetadata("{}");
        try {
          const result = await sendChatMessage({
            userId: account.userId,
            employeeId: account.employeeId,
            digitalEmployeeId: lucyId,
            message: utterance,
          });
          spoken = spokenAll(result.reply);
          meta = parseReplyMetadata(result.reply);
        } finally {
          probe.restore();
        }

        const filingsAfter = await listLiveFilings(account.employeeId);
        const hit = openMeteoHitCoords(probe.probes, OFFICE_LAT, OFFICE_LNG);
        const openMeteoCalls = probe.probes.filter((p) =>
          /open-meteo/i.test(p.url),
        );
        // Cache HIT skips HTTP — still OK when engine facts name the ESD label.
        const cacheHitOk =
          !hit &&
          openMeteoCalls.length === 0 &&
          spoken.includes(OFFICE_LABEL) &&
          /מעלות|°C/u.test(spoken);
        const scored = scoreEsdPlaceWeatherLive({
          spoken,
          meta,
          esdLabel: OFFICE_LABEL,
          filingCountBefore: filingsBefore.length,
          filingCountAfter: filingsAfter.length,
          openMeteoHitSavedCoords: hit,
          weatherCacheHitOk: cacheHitOk,
        });
        const pass = scored.hardFailures.length === 0;
        rows.push({
          id: "esd-place-office-weather",
          utterance,
          spoken,
          pass,
          hardFailures: scored.hardFailures,
          observations: scored.observations,
          evidence: {
            weather: meta.weather ?? null,
            webLookup: meta.webLookup ?? null,
            openMeteoUrls: probe.probes
              .map((p) => p.url)
              .filter((u) => /open-meteo/i.test(u))
              .slice(0, 3),
            filingCountBefore: filingsBefore.length,
            filingCountAfter: filingsAfter.length,
            modelRawPreview: recorder.calls.at(-1)?.rawReply?.slice(0, 400),
          },
        });
        expect(scored.hardFailures, spoken).toEqual([]);
      });
    },
    TIMEOUT,
  );
});
