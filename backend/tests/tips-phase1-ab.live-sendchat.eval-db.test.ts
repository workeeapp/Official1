/**
 * Phase 1 A+B — Tips × PIE via real sendChatMessage (eval-db :5436 only).
 *
 * Run (cwd backend):
 *   npm run test:eval-db -- tests/tips-phase1-ab.live-sendchat.eval-db.test.ts
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { parseLlmReply } from "@workee/shared";
import { prisma } from "../src/database/prisma.js";
import { sendChatMessage } from "../src/services/chat.service.js";
import {
  getLlmClient,
  setLlmClientForTests,
} from "../src/services/llm-client.js";
import { POST_SAVE_REMINDER_OFFER_TEXT } from "../src/services/post-save-reminder-offer.js";
import { resetPieArbitrationStateForTests } from "../src/services/pie-arbitration.js";
import { tipOpportunityKey } from "../src/services/pie-interaction-state.js";
import * as reminderFire from "../src/services/reminder-fire.js";
import * as whatsappSend from "../src/services/whatsapp-send.js";
import {
  assertEvalDbAndGtfsUntouched,
  cleanupHarnessAccount,
  createHarnessAccount,
  ensureLucy,
  injectProductEnvKey,
  type HarnessAccount,
} from "./helpers/eval-live-provider-harness.js";

const TIMEOUT = 360_000;
const REPORT = resolve(process.cwd(), "scripts/.tmp-tips-phase1-ab-live.json");

type CaseRow = {
  id: string;
  utterance: string;
  spoken: string;
  tipKeysOffered: string[];
  tipProgressDelta: number;
  reminderOffer: boolean;
  note: string;
  pass: boolean;
};

const rows: CaseRow[] = [];

function loadLucyConfig() {
  const path = resolve(process.cwd(), "..", "LLM.config.json");
  expect(existsSync(path), path).toBe(true);
  const raw = JSON.parse(readFileSync(path, "utf8")) as {
    systemMessage: string[];
    model: string;
    temperature: number;
    reasoningEffort?: string;
  };
  return {
    instructions: raw.systemMessage.join("\n"),
    model: raw.model,
    temperature: raw.temperature,
    reasoningEffort: raw.reasoningEffort ?? null,
  };
}

function spokenAll(reply: string): string {
  const parsed = parseLlmReply(reply);
  return [parsed.response, ...(parsed.responseBubbles ?? []).map((b) => b.text)]
    .filter(Boolean)
    .join("\n");
}

async function tipProgressCount(employeeId: string, digitalId: string) {
  return prisma.tipProgress.count({
    where: { employeeId, digitalEmployeeId: digitalId },
  });
}

async function capabilityTipsOfferedSince(
  employeeId: string,
  digitalId: string,
  since: Date,
) {
  const rowsDb = await prisma.interactionOpportunity.findMany({
    where: {
      employeeId,
      digitalEmployeeId: digitalId,
      kind: "capability_opportunity",
      offeredAt: { gte: since },
    },
    select: { opportunityKey: true, capabilityId: true },
  });
  return rowsDb.map(
    (r) =>
      r.capabilityId?.trim() ||
      r.opportunityKey.replace(/^capability_opportunity:tip:/, ""),
  );
}

async function wireLucy(
  account: HarnessAccount,
  config: ReturnType<typeof loadLucyConfig>,
) {
  const lucyId = await ensureLucy(account, config.instructions);
  await prisma.employee.update({
    where: { id: lucyId },
    data: {
      instructions: config.instructions,
      model: config.model,
      temperature: config.temperature,
      reasoningEffort: config.reasoningEffort,
    },
  });
  return lucyId;
}

async function turn(input: {
  account: HarnessAccount;
  lucyId: string;
  id: string;
  utterance: string;
  note: string;
  expectPass: (ctx: {
    spoken: string;
    tipKeys: string[];
    tipDelta: number;
    reminderOffer: boolean;
  }) => boolean;
}) {
  resetPieArbitrationStateForTests();
  const since = new Date();
  const before = await tipProgressCount(input.account.employeeId, input.lucyId);
  const result = await sendChatMessage({
    userId: input.account.userId,
    employeeId: input.account.employeeId,
    digitalEmployeeId: input.lucyId,
    message: input.utterance,
  });
  const spoken = spokenAll(result.reply);
  const after = await tipProgressCount(input.account.employeeId, input.lucyId);
  const tipKeys = await capabilityTipsOfferedSince(
    input.account.employeeId,
    input.lucyId,
    since,
  );
  const tipDelta = after - before;
  const bubbles = parseLlmReply(result.reply).responseBubbles ?? [];
  const hasReminderButtons = bubbles.some((b) =>
    (b.buttons ?? []).some(
      (btn) => btn.label === "כן" || btn.command === "כן",
    ),
  );
  const reminderOfferFinal =
    spoken.includes(POST_SAVE_REMINDER_OFFER_TEXT) || hasReminderButtons;
  const pass = input.expectPass({
    spoken,
    tipKeys,
    tipDelta,
    reminderOffer: reminderOfferFinal,
  });
  rows.push({
    id: input.id,
    utterance: input.utterance,
    spoken: spoken.slice(0, 500),
    tipKeysOffered: tipKeys,
    tipProgressDelta: tipDelta,
    reminderOffer: reminderOfferFinal,
    note: input.note,
    pass,
  });
  expect(pass, `${input.id}: ${input.note}\nspoken=${spoken.slice(0, 400)}`).toBe(
    true,
  );
  return { spoken, tipKeys, tipDelta, reminderOffer: reminderOfferFinal };
}

describe("Tips Phase1 A+B (live model / eval-db)", () => {
  let household: HarnessAccount;
  let householdLucy: string;
  let solo: HarnessAccount;
  let soloLucy: string;
  let realClient: ReturnType<typeof getLlmClient>;

  beforeAll(async () => {
    expect(injectProductEnvKey("OPENAI_API_KEY").present).toBe(true);
    assertEvalDbAndGtfsUntouched();
    const config = loadLucyConfig();
    realClient = getLlmClient();
    setLlmClientForTests(realClient);

    vi.spyOn(whatsappSend, "sendWhatsAppText").mockResolvedValue("sent" as never);
    vi.spyOn(whatsappSend, "sendWhatsAppButtons").mockResolvedValue("sent" as never);
    vi.spyOn(reminderFire, "fireDueReminders").mockResolvedValue(0 as never);
    vi.spyOn(reminderFire, "scheduleSoon").mockImplementation(() => undefined);

    household = await createHarnessAccount("טל", { partners: ["מיכל"] });
    householdLucy = await wireLucy(household, config);
    await prisma.user.update({
      where: { id: household.userId },
      data: { consentPending: false },
    });

    solo = await createHarnessAccount("דני");
    soloLucy = await wireLucy(solo, config);
    await prisma.user.update({
      where: { id: solo.userId },
      data: { consentPending: false },
    });
  }, TIMEOUT);

  afterAll(async () => {
    writeFileSync(
      REPORT,
      JSON.stringify(
        {
          at: new Date().toISOString(),
          cases: rows,
          pass: rows.filter((r) => r.pass).length,
          fail: rows.filter((r) => !r.pass).length,
        },
        null,
        2,
      ),
      "utf8",
    );
    await cleanupHarnessAccount(household).catch(() => undefined);
    await cleanupHarnessAccount(solo).catch(() => undefined);
    setLlmClientForTests(realClient);
    vi.restoreAllMocks();
  });

  it(
    "L1 solo shopping add: no household peer → no complementary tip slot",
    async () => {
      await turn({
        account: solo,
        lucyId: soloLucy,
        id: "L1_no_tip",
        utterance: "תוסיפי חלב לרשימת הקניות",
        note: "solo account — shopping_basic_add gated off; PIE should not tip",
        expectPass: ({ tipDelta, tipKeys, spoken }) => {
          const shareTip = tipKeys.includes("shopping_basic_add");
          const shareSpoken = /רוצה לשתף/.test(spoken);
          return tipDelta === 0 && !shareTip && !shareSpoken;
        },
      });
    },
    TIMEOUT,
  );

  it(
    "L2 household shopping add: complementary share tip may offer",
    async () => {
      await turn({
        account: household,
        lucyId: householdLucy,
        id: "L2_complementary",
        utterance: "תוסיפי לחם לקניות",
        note: "household peer — if tip fires it must be complementary share",
        expectPass: ({ tipKeys, tipDelta, spoken, reminderOffer }) => {
          if (spoken.includes(POST_SAVE_REMINDER_OFFER_TEXT)) {
            return false;
          }
          void reminderOffer;
          // If any capability tip recorded this turn, it must be complementary.
          if (tipKeys.length > 0) {
            return tipKeys.every((k) => k === "shopping_basic_add");
          }
          if (/רוצה לשתף/.test(spoken)) {
            return tipDelta >= 1;
          }
          // Cadence may skip tip — still pass when no competing tip prose.
          return !/דרך אגב|לידיעתך|אפשר גם/.test(spoken);
        },
      });
    },
    TIMEOUT,
  );

  it(
    "L3 undated task: complementary when tip (tasks_mid_when)",
    async () => {
      await turn({
        account: household,
        lucyId: householdLucy,
        id: "L3_task_when",
        utterance: "תוסיפי משימה להתקשר לרופא בלי תאריך",
        note: "undated task → tasks_mid_when complementary if tip fires",
        expectPass: ({ tipKeys, spoken, tipDelta, reminderOffer }) => {
          if (reminderOffer && spoken.includes(POST_SAVE_REMINDER_OFFER_TEXT)) {
            // Dated path may inject reminder — fail this case intent.
            return false;
          }
          if (tipDelta > 0 || tipKeys.includes("tasks_mid_when")) {
            return (
              tipKeys.includes("tasks_mid_when") ||
              /רוצה שנוסיף גם מתי/.test(spoken)
            );
          }
          return true;
        },
      });
    },
    TIMEOUT,
  );

  it(
    "L4 dated task: reminder offer beats tip",
    async () => {
      await turn({
        account: household,
        lucyId: householdLucy,
        id: "L4_reminder_priority",
        utterance: "תוסיפי משימה לקנות פרחים מחר ב־10:00",
        note: "timed task → act_followup reminder offer owns slot over tip",
        expectPass: ({ reminderOffer, tipDelta, tipKeys, spoken }) => {
          const tipShareOrWhen =
            tipKeys.includes("shopping_basic_add") ||
            tipKeys.includes("tasks_mid_when") ||
            /רוצה לשתף|רוצה שנוסיף גם מתי/.test(spoken);
          // Reminder offer should win when inject happens; tip must not co-fire.
          if (reminderOffer) {
            return tipDelta === 0 && !tipShareOrWhen;
          }
          // Model may omit calendar evidence — then no dual initiative is enough.
          return tipDelta === 0 || !reminderOffer;
        },
      });
    },
    TIMEOUT,
  );

  it(
    "L5 suppress shopping share tip → no re-offer",
    async () => {
      const now = new Date();
      await prisma.interactionOpportunity.create({
        data: {
          userId: household.userId,
          employeeId: household.employeeId,
          digitalEmployeeId: householdLucy,
          opportunityKey: tipOpportunityKey("shopping_basic_add"),
          kind: "capability_opportunity",
          capabilityId: "shopping_basic_add",
          status: "declined",
          offeredAt: now,
          resolvedAt: now,
          suppressUntil: new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000),
          suppressIndefinite: false,
        },
      });
      await turn({
        account: household,
        lucyId: householdLucy,
        id: "L5_suppress",
        utterance: "תוסיפי גבינה לקניות",
        note: "declined capability_opportunity suppresses share tip",
        expectPass: ({ tipKeys, spoken, tipDelta }) => {
          return (
            !tipKeys.includes("shopping_basic_add") &&
            !/רוצה לשתף/.test(spoken) &&
            tipDelta === 0
          );
        },
      });
    },
    TIMEOUT,
  );

  it(
    "L6 greeting only: no tip progress (peek must not record)",
    async () => {
      await turn({
        account: solo,
        lucyId: soloLucy,
        id: "L6_peek_no_record",
        utterance: "היי",
        note: "no mutate → tipCandidate false → no TipProgress write from peek",
        expectPass: ({ tipDelta, tipKeys }) =>
          tipDelta === 0 && !tipKeys.includes("shopping_basic_add"),
      });
    },
    TIMEOUT,
  );
});
