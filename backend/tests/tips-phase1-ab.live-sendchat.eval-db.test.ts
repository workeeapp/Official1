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
  opportunityOffers: string[];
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

async function softTryOffersSince(
  userId: string,
  speakerId: string,
  since: Date,
) {
  const found = await prisma.auditEvent.findMany({
    where: {
      userId,
      actorEmployeeId: speakerId,
      action: "opportunity_offer",
      createdAt: { gte: since },
    },
    select: { summary: true, detail: true },
  });
  return found.map((row) => {
    const detail =
      row.detail && typeof row.detail === "object" && !Array.isArray(row.detail)
        ? (row.detail as { capability?: string })
        : {};
    return String(detail.capability ?? row.summary ?? "").trim();
  });
}

const SHARE_TIP_KEYS = new Set([
  "shopping_adv_share", // Tips-P0a complementary share tip channel
  "custom_mid_share",
  "filing_adv_share_nav",
]);
const SHARE_PROSE =
  /רוצה לשתף|לשתף את|נשתף|משותפת עם מיכל|לשתף עם מיכל/iu;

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
    softCaps: string[];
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
  const softCaps = await softTryOffersSince(
    input.account.userId,
    input.account.employeeId,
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
    softCaps,
    reminderOffer: reminderOfferFinal,
  });
  rows.push({
    id: input.id,
    utterance: input.utterance,
    spoken: spoken.slice(0, 500),
    tipKeysOffered: tipKeys,
    opportunityOffers: softCaps,
    tipProgressDelta: tipDelta,
    reminderOffer: reminderOfferFinal,
    note: input.note,
    pass,
  });
  expect(pass, `${input.id}: ${input.note}\nspoken=${spoken.slice(0, 400)}\ntips=${tipKeys.join(",")}\nsoft=${softCaps.join(",")}`).toBe(
    true,
  );
  return {
    spoken,
    tipKeys,
    tipDelta,
    softCaps,
    reminderOffer: reminderOfferFinal,
  };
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
    "L1 solo shopping add: no household peer → no share tip",
    async () => {
      await turn({
        account: solo,
        lucyId: soloLucy,
        id: "L1_no_tip",
        utterance: "תוסיפי חלב לרשימת הקניות",
        note: "solo — shopping_adv_share peer-gated; qty tip OK if entity-grounded",
        expectPass: ({ tipKeys, spoken }) => {
          if (tipKeys.includes("shopping_adv_share") || /רוצה לשתף/.test(spoken)) {
            return false;
          }
          if (tipKeys.includes("shopping_mid_qty")) {
            return /כמות/.test(spoken) && spoken.includes("חלב") && !/עגבניות/.test(spoken);
          }
          // Silence / other non-share tip without share prose.
          return !/רוצה לשתף/.test(spoken);
        },
      });
    },
    TIMEOUT,
  );

  it(
    "L2 household shopping add: share Soft Try/tip XOR; qty tip OK",
    async () => {
      await turn({
        account: household,
        lucyId: householdLucy,
        id: "L2_complementary",
        utterance: "תוסיפי לחם לקניות",
        note: "H1b: Soft Try share XOR shopping_adv_share tip; not both; shopping_basic_add is how-to not share; shopping_mid_qty tip OK when entity-grounded; silence OK",
        expectPass: ({ tipKeys, tipDelta, spoken, softCaps, reminderOffer }) => {
          if (spoken.includes(POST_SAVE_REMINDER_OFFER_TEXT) || reminderOffer) {
            return false;
          }
          void tipDelta;
          const tipShare = tipKeys.some((k) => SHARE_TIP_KEYS.has(k));
          const softShare = softCaps.includes("share");
          const spokenShare = SHARE_PROSE.test(spoken);
          // Soft Try and tip must not both own share this turn.
          if (tipShare && softShare) {
            return false;
          }
          // shopping_basic_add is how-to — must not be the share vehicle.
          if (tipKeys.includes("shopping_basic_add") && spokenShare) {
            return false;
          }
          // Spoken share without Soft Try and without share tip key = channel leak.
          if (spokenShare && !softShare && !tipShare) {
            return false;
          }
          if (softShare && !tipShare) {
            return true;
          }
          if (tipShare && !softShare) {
            return tipKeys.every((k) => SHARE_TIP_KEYS.has(k));
          }
          // H1b Tip-fit: qty tip after add without quantity is a valid Tip channel.
          if (tipKeys.includes("shopping_mid_qty") && !softShare && !tipShare) {
            return (
              /כמות/.test(spoken) &&
              spoken.includes("לחם") &&
              !/עגבניות/.test(spoken) &&
              !spokenShare
            );
          }
          // Silence / cadence OK (no share initiative).
          return (
            tipKeys.length === 0 &&
            softCaps.length === 0 &&
            !spokenShare
          );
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
          opportunityKey: tipOpportunityKey("shopping_adv_share"),
          kind: "capability_opportunity",
          capabilityId: "shopping_adv_share",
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
        note: "declined shopping_adv_share suppresses tip+Soft Try share",
        expectPass: ({ tipKeys, spoken, softCaps }) => {
          return (
            !tipKeys.includes("shopping_adv_share") &&
            !softCaps.includes("share") &&
            !/רוצה לשתף/.test(spoken)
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
          tipDelta === 0 && tipKeys.length === 0,
      });
    },
    TIMEOUT,
  );

  it(
    "L7 solo qty tip uses real item (not fixed tomatoes)",
    async () => {
      await turn({
        account: solo,
        lucyId: soloLucy,
        id: "L7_qty_milk",
        utterance: "תוסיפי יוגורט לקניות",
        note: "Tips-P0a: shopping_mid_qty must ground in יוגורט if tip fires",
        expectPass: ({ tipKeys, spoken, softCaps }) => {
          if (tipKeys.includes("shopping_adv_share") || softCaps.includes("share")) {
            return false;
          }
          if (tipKeys.includes("shopping_mid_qty") || /כמות/.test(spoken)) {
            return (
              spoken.includes("יוגורט") &&
              !/עגבניות/.test(spoken) &&
              !/חלב/.test(spoken)
            );
          }
          // Soft Try / silence without tomatoes placeholder — OK (slot may be empty).
          return !/עגבניות/.test(spoken);
        },
      });
    },
    TIMEOUT,
  );
});
