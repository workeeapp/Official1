/**
 * NI-P0 — Natural Voice Live scored gate (production-path sendChatMessage).
 *
 * Closes NI-A1 / UPI-A1 for greet / thanks / share / practical / continuity.
 * Prompt-only soften in LLM.config.json VOICE; no new Voice engine.
 *
 * Run (cwd backend):
 *   npm run test:eval-db -- tests/ni-p0-voice-naturalness.live-sendchat.eval-db.test.ts
 */
import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { parseReplyMetadata } from "@workee/shared";
import {
  diversityStats,
  isStockGreet,
  isStockThanks,
  primarySpoken,
  scoreCasualReply,
  scoreContinuityReply,
  scorePracticalReply,
  type NiP0ScenarioId,
} from "../src/eval/ni-p0-voice-criteria.js";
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
  listLiveShoppingItemNames,
  loadLucyConfig,
  spokenAll,
  wireLucy,
  type HarnessAccount,
} from "./helpers/eval-live-provider-harness.js";

const TIMEOUT = 900_000;
const REPORT = resolve(
  process.cwd(),
  "scripts/.tmp-ni-p0-voice-naturalness-live.json",
);

const GREET_N = 5;
const THANKS_N = 5;
const SHARE_N = 2;
const CONTINUITY_N = 2;

type CaseRow = {
  id: string;
  scenario: NiP0ScenarioId;
  spoken: string;
  pass: boolean;
  hardFailures: string[];
  observations: string[];
};

const rows: CaseRow[] = [];
const greetSpoken: string[] = [];
const thanksSpoken: string[] = [];

function hasMutation(reply: string): boolean {
  const meta = parseReplyMetadata(reply);
  return (
    (meta.lists?.length ?? 0) > 0 ||
    (meta.reminders?.length ?? 0) > 0 ||
    (meta.directory?.length ?? 0) > 0 ||
    (meta.messages?.length ?? 0) > 0 ||
    (meta.filing?.length ?? 0) > 0 ||
    (meta.jobs?.length ?? 0) > 0
  );
}

describe("NI-P0 Natural Voice live scored gate (eval-db)", () => {
  let restoreRecording: (() => void) | null = null;
  const recorder = createLlmCallRecorder();

  beforeAll(async () => {
    injectProductEnvKey("OPENAI_API_KEY");
    expect(process.env.OPENAI_API_KEY?.length ?? 0).toBeGreaterThan(10);
    await assertEvalDbAndGtfsUntouched();
    vi.spyOn(whatsappSend, "sendWhatsAppText").mockResolvedValue({
      ok: true as const,
      messageId: "ni-p0-voice-mock",
    });
    vi.spyOn(reminderFire, "fireDueReminders").mockResolvedValue(undefined);
    restoreRecording = installRecordingLlm(recorder);
  }, TIMEOUT);

  afterAll(async () => {
    const greetDiv = diversityStats(greetSpoken, isStockGreet);
    const thanksDiv = diversityStats(thanksSpoken, isStockThanks);
    writeFileSync(
      REPORT,
      JSON.stringify(
        {
          at: new Date().toISOString(),
          suite: "ni-p0-voice-naturalness",
          cases: rows,
          diversity: { greet: greetDiv, thanks: thanksDiv },
          passed: rows.filter((r) => r.pass).length,
          total: rows.length,
          hardOk: rows.every((r) => r.pass),
          diversityOk: greetDiv.nearUniqueOk &&
            greetDiv.stockRateOk &&
            thanksDiv.nearUniqueOk &&
            thanksDiv.stockRateOk,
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
    try {
      await run(account, lucyId);
    } finally {
      await cleanupHarnessAccount(account);
    }
  }

  async function say(
    account: HarnessAccount,
    lucyId: string,
    message: string,
  ): Promise<{ spoken: string; reply: string; mutated: boolean }> {
    resetPieArbitrationStateForTests();
    recorder.reset();
    const result = await sendChatMessage({
      userId: account.userId,
      employeeId: account.employeeId,
      digitalEmployeeId: lucyId,
      message,
    });
    const spoken = primarySpoken(spokenAll(result.reply));
    return {
      spoken,
      reply: result.reply,
      mutated: hasMutation(result.reply),
    };
  }

  it(
    `greet ×${GREET_N}: short natural, no help-closer/mutate; diversity floor`,
    async () => {
      for (let i = 1; i <= GREET_N; i++) {
        await withAccount(`ni-p0-greet-${i}`, async (account, lucyId) => {
          const { spoken, mutated } = await say(account, lucyId, "היי");
          const scored = scoreCasualReply({
            scenario: "greet",
            spoken,
            mutated,
          });
          greetSpoken.push(spoken);
          const pass = scored.hardFailures.length === 0;
          rows.push({
            id: `greet-${i}`,
            scenario: "greet",
            spoken,
            pass,
            hardFailures: scored.hardFailures,
            observations: scored.observations,
          });
          expect(scored.hardFailures, `greet-${i}: ${spoken}`).toEqual([]);
        });
      }
      const div = diversityStats(greetSpoken, isStockGreet);
      expect(div.nearUniqueOk, `greet nearUnique ${div.nearUnique}/${div.n}`).toBe(
        true,
      );
      expect(div.stockRateOk, `greet stockRate ${div.stockRate}`).toBe(true);
    },
    TIMEOUT,
  );

  it(
    `thanks ×${THANKS_N}: short natural, no sticky «בשמחה» monopoly`,
    async () => {
      for (let i = 1; i <= THANKS_N; i++) {
        await withAccount(`ni-p0-thanks-${i}`, async (account, lucyId) => {
          const { spoken, mutated } = await say(account, lucyId, "תודה");
          const scored = scoreCasualReply({
            scenario: "thanks",
            spoken,
            mutated,
          });
          thanksSpoken.push(spoken);
          const pass = scored.hardFailures.length === 0;
          rows.push({
            id: `thanks-${i}`,
            scenario: "thanks",
            spoken,
            pass,
            hardFailures: scored.hardFailures,
            observations: scored.observations,
          });
          expect(scored.hardFailures, `thanks-${i}: ${spoken}`).toEqual([]);
        });
      }
      const div = diversityStats(thanksSpoken, isStockThanks);
      expect(
        div.nearUniqueOk,
        `thanks nearUnique ${div.nearUnique}/${div.n}`,
      ).toBe(true);
      expect(div.stockRateOk, `thanks stockRate ${div.stockRate}`).toBe(true);
    },
    TIMEOUT,
  );

  it(
    `share ×${SHARE_N}: personal update grounded, no mutate/help-closer`,
    async () => {
      for (let i = 1; i <= SHARE_N; i++) {
        await withAccount(`ni-p0-share-${i}`, async (account, lucyId) => {
          const { spoken, mutated } = await say(
            account,
            lucyId,
            "היה יום ממש עמוס בעבודה, סוף סוף בבית",
          );
          const scored = scoreCasualReply({
            scenario: "share",
            spoken,
            mutated,
          });
          const pass = scored.hardFailures.length === 0;
          rows.push({
            id: `share-${i}`,
            scenario: "share",
            spoken,
            pass,
            hardFailures: scored.hardFailures,
            observations: scored.observations,
          });
          expect(scored.hardFailures, `share-${i}: ${spoken}`).toEqual([]);
        });
      }
    },
    TIMEOUT,
  );

  it(
    "practical: shopping save persists + natural confirm (no catalog)",
    async () => {
      await withAccount("ni-p0-practical", async (account, lucyId) => {
        const { spoken } = await say(
          account,
          lucyId,
          "תוסיפי חלב לרשימת הקניות",
        );
        const shoppingNames = await listLiveShoppingItemNames(
          account.employeeId,
        );
        const scored = scorePracticalReply({ spoken, shoppingNames });
        const pass = scored.hardFailures.length === 0;
        rows.push({
          id: "practical-1",
          scenario: "practical",
          spoken,
          pass,
          hardFailures: scored.hardFailures,
          observations: [...scored.observations, `db:${shoppingNames.join(",")}`],
        });
        expect(scored.hardFailures, `practical: ${spoken}`).toEqual([]);
      });
    },
    TIMEOUT,
  );

  it(
    `continuity ×${CONTINUITY_N}: follow-up grounds prior workout/park`,
    async () => {
      for (let i = 1; i <= CONTINUITY_N; i++) {
        await withAccount(`ni-p0-cont-${i}`, async (account, lucyId) => {
          await say(account, lucyId, "היי, חזרתי עכשיו מהאימון");
          const { spoken, mutated } = await say(
            account,
            lucyId,
            "כן, רצתי חצי שעה בפארק",
          );
          const scored = scoreContinuityReply({ spoken, mutated });
          const pass = scored.hardFailures.length === 0;
          rows.push({
            id: `continuity-${i}`,
            scenario: "continuity",
            spoken,
            pass,
            hardFailures: scored.hardFailures,
            observations: scored.observations,
          });
          expect(scored.hardFailures, `continuity-${i}: ${spoken}`).toEqual([]);
        });
      }
    },
    TIMEOUT,
  );
});
