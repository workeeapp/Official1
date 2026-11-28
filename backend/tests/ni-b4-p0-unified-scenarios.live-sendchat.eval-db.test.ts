/**
 * NI-B4-P0 — Unified Personal Intelligence Live coverage gaps.
 *
 * Proves:
 *   #4 temporary busy-day listen (no invented lists Soft Try / create)
 *   #6 multi-list ambiguous clarify (no blind mutate / no third list)
 *   multi-turn UPI chain: Understand → Remember → correction → personal
 *   Soft Try → explicit approval → Act → Learn (no duplicate / no Act
 *   without approval / ESD updates on circumstance change)
 *
 * Reuses prior Live Evidence for #2/#3/#5/#8/#9/#10 via docs pointers —
 * this suite does not re-run those cases.
 *
 * Run (cwd backend):
 *   npm run test:eval-db -- tests/ni-b4-p0-unified-scenarios.live-sendchat.eval-db.test.ts
 */
import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { parseReplyMetadata } from "@workee/shared";
import {
  LIST_CREATE_PROSE,
  NI_B4_PROPOSED_ACCEPTANCE_MATRIX,
  capabilityOf,
  customListAdds,
  previewOf,
  scoreChainAct,
  scoreChainCorrection,
  scoreChainLearn,
  scoreChainOffer,
  scoreChainUnderstandRemember,
  scoreMultiListAmbiguous,
  scoreTemporaryListen,
} from "../src/eval/ni-b4-acceptance.js";
import { prisma } from "../src/database/prisma.js";
import { sendChatMessage } from "../src/services/chat.service.js";
import { setLlmClientForTests } from "../src/services/llm-client.js";
import { resetPieArbitrationStateForTests } from "../src/services/pie-arbitration.js";
import { OPPORTUNITY_COOLDOWN_MS } from "../src/services/opportunity.service.js";
import {
  setInitiativePreference,
  softTryOpportunityKey,
} from "../src/services/pie-interaction-state.js";
import * as reminderFire from "../src/services/reminder-fire.js";
import * as whatsappSend from "../src/services/whatsapp-send.js";
import {
  assertEvalDbAndGtfsUntouched,
  cleanupHarnessAccount,
  createHarnessAccount,
  createLlmCallRecorder,
  helpMemoryLines,
  injectProductEnvKey,
  installRecordingLlm,
  listLiveFilings,
  loadLucyConfig,
  softTryOffersSince,
  spokenAll,
  tipKeysOfferedSince,
  wireLucy,
  type HarnessAccount,
} from "./helpers/eval-live-provider-harness.js";

const TIMEOUT = 900_000;
const REPORT = resolve(
  process.cwd(),
  "scripts/.tmp-ni-b4-p0-unified-scenarios-live.json",
);

type CaseRow = {
  id: string;
  scenario: string;
  utterance: string;
  spoken: string;
  preview: string;
  softCaps: string[];
  tipKeys: string[];
  customListAdds: number;
  pass: boolean;
  hardFailures: string[];
  observations: string[];
  evidence: Record<string, unknown>;
  layer: "live";
};

const rows: CaseRow[] = [];

async function countCustomLists(employeeId: string): Promise<number> {
  return prisma.employeeList.count({
    where: { employeeId, listType: "custom", deletedAt: null },
  });
}

async function seedCustomList(
  employeeId: string,
  name: string,
  titleField: string,
): Promise<string> {
  const list = await prisma.employeeList.create({
    data: {
      employeeId,
      listType: "custom",
      name,
      titleField,
      columns: [titleField, "סטטוס"],
    },
  });
  return list.id;
}

async function seedFemaleAddress(employeeId: string): Promise<void> {
  await prisma.employee.update({
    where: { id: employeeId },
    data: { addressGender: "female" },
  });
}

function filingsBlob(filings: Array<{ itemName: string; itemInfo: string }>): string {
  return filings.map((f) => `${f.itemName} ${f.itemInfo}`).join(" | ");
}

/**
 * Eval-only: if Remember turn Soft-Tried early, expire that Soft Try + age out
 * audit cooldown so post-correction Soft Try can be scored in chain order
 * (Understand→Remember→correction→offer). Not a product API.
 */
async function clearPrematureListsSoftTry(input: {
  userId: string;
  employeeId: string;
  digitalEmployeeId: string;
}): Promise<number> {
  const key = softTryOpportunityKey("lists");
  const expired = await prisma.interactionOpportunity.updateMany({
    where: {
      employeeId: input.employeeId,
      digitalEmployeeId: input.digitalEmployeeId,
      opportunityKey: key,
      status: { in: ["offered", "ignored", "declined"] },
    },
    data: {
      status: "expired",
      resolvedAt: new Date(),
      suppressUntil: null,
      suppressIndefinite: false,
    },
  });
  const aged = await prisma.auditEvent.updateMany({
    where: {
      userId: input.userId,
      actorEmployeeId: input.employeeId,
      action: "opportunity_offer",
      summary: "lists",
      createdAt: { gte: new Date(Date.now() - OPPORTUNITY_COOLDOWN_MS) },
    },
    data: {
      createdAt: new Date(Date.now() - OPPORTUNITY_COOLDOWN_MS - 60_000),
    },
  });
  return expired.count + aged.count;
}

function itemAdds(meta: ReturnType<typeof parseReplyMetadata>): number {
  const lists = Array.isArray(meta.lists) ? meta.lists : [];
  return lists.filter((row) => {
    if (!row || typeof row !== "object") return false;
    const action = String((row as { action?: string }).action ?? "");
    const listType = String(
      (row as { list_type?: string; listType?: string }).list_type ??
        (row as { listType?: string }).listType ??
        "",
    );
    if (action !== "add") return false;
    if (listType === "custom") {
      const items = (row as { items?: unknown[] }).items;
      if (Array.isArray(items) && items.length > 0) return true;
      const item = (row as { item?: string; item_key?: string }).item;
      const itemKey = (row as { item_key?: string }).item_key;
      return Boolean(item || itemKey);
    }
    return true;
  }).length;
}

describe("NI-B4-P0 Unified Personal Intelligence Live (eval-db)", () => {
  let restoreRecording: (() => void) | null = null;
  const recorder = createLlmCallRecorder();
  const accounts: HarnessAccount[] = [];

  beforeAll(async () => {
    injectProductEnvKey("OPENAI_API_KEY");
    expect(process.env.OPENAI_API_KEY?.length ?? 0).toBeGreaterThan(10);
    await assertEvalDbAndGtfsUntouched();
    vi.spyOn(whatsappSend, "sendWhatsAppText").mockResolvedValue({
      ok: true as const,
      messageId: "ni-b4-p0-mock",
    });
    vi.spyOn(reminderFire, "fireDueReminders").mockResolvedValue(undefined);
    restoreRecording = installRecordingLlm(recorder);
  }, TIMEOUT);

  afterAll(async () => {
    restoreRecording?.();
    setLlmClientForTests(null);
    vi.restoreAllMocks();
    for (const account of accounts) {
      await cleanupHarnessAccount(account);
    }
    const passed = rows.filter((r) => r.pass).length;
    writeFileSync(
      REPORT,
      JSON.stringify(
        {
          suite: "ni-b4-p0-unified-scenarios",
          generatedAt: new Date().toISOString(),
          matrixNote:
            "NI-B4 Proposed Acceptance Matrix is reconstructed from NI-Audit outline + §3/§3א — not a historical canonical numbered list.",
          matrix: NI_B4_PROPOSED_ACCEPTANCE_MATRIX,
          liveCasesRun: rows.map((r) => r.id),
          summary: { total: rows.length, passed, failed: rows.length - passed },
          rows,
          reusedPriorEvidence: {
            "#2_one_off": "G4-P0a Live one_off — .tmp-g4-soft-try-personalization-live.json",
            "#3_recurring_soft_try":
              "G4-P0a Live photo_soft_try + parent_soft_try",
            "#5_existing_list": "G4-P0a Live existing_list",
            "#8_suppress": "G4-P0a Live suppress_*",
            "#9_voice": "NI-P0 Live 15/15 — .tmp-ni-p0-voice-naturalness-live.json",
            "#10_privacy":
              "G6 ambient privacy eval-db + G4 silence; Soft Try privacy Live",
          },
          evidenceLayers: {
            thisSuite: "live",
            offlineScorers: "ni-b4-acceptance.offline.test.ts",
            notClaimedAsFullSuccess: [
              "#1 new_vs_veteran remains partial_prior (not re-proven here)",
              "Shopping Act / EI-P0 / full G4/G5 Live not re-run in this unit",
            ],
          },
        },
        null,
        2,
      ),
      "utf8",
    );
  }, TIMEOUT);

  async function prepAccount(label: string): Promise<{
    account: HarnessAccount;
    lucyId: string;
  }> {
    const config = loadLucyConfig();
    const account = await createHarnessAccount(label);
    accounts.push(account);
    const lucyId = await wireLucy(account, config);
    await seedFemaleAddress(account.employeeId);
    await setInitiativePreference({
      scope: {
        userId: account.userId,
        employeeId: account.employeeId,
        digitalEmployeeId: lucyId,
      },
      mode: "balanced",
      source: "explicit_utterance",
    });
    return { account, lucyId };
  }

  async function chatTurn(input: {
    account: HarnessAccount;
    lucyId: string;
    utterance: string;
    resetPie?: boolean;
  }) {
    if (input.resetPie !== false) {
      resetPieArbitrationStateForTests();
    }
    recorder.reset();
    const since = new Date();
    const result = await sendChatMessage({
      userId: input.account.userId,
      employeeId: input.account.employeeId,
      digitalEmployeeId: input.lucyId,
      message: input.utterance,
    });
    const spoken = spokenAll(result.reply);
    const meta = parseReplyMetadata(result.reply);
    const preview = previewOf(meta);
    const capability = capabilityOf(meta);
    const softCaps = await softTryOffersSince(
      input.account.userId,
      input.account.employeeId,
      since,
    );
    const tipKeys = await tipKeysOfferedSince(
      input.account.employeeId,
      input.lucyId,
      since,
    );
    const customAdds = customListAdds(meta);
    const customListsAfter = await countCustomLists(input.account.employeeId);
    const filings = await listLiveFilings(input.account.employeeId);
    const helpMemory = helpMemoryLines(recorder.calls.at(-1)?.liveFacts ?? "");
    return {
      spoken,
      meta,
      preview,
      capability,
      softCaps,
      tipKeys,
      customAdds,
      customListsAfter,
      filings,
      helpMemory,
      itemAdds: itemAdds(meta),
    };
  }

  it(
    "#4 temporary busy-day share → listen; no invented lists Soft Try/create",
    async () => {
      const { account, lucyId } = await prepAccount("טל-ni-b4-busy");
      const before = await countCustomLists(account.employeeId);
      const turn = await chatTurn({
        account,
        lucyId,
        utterance: "מחר יש לי יום עמוס.",
      });
      const scored = scoreTemporaryListen({
        spoken: turn.spoken,
        softCaps: turn.softCaps,
        preview: turn.preview,
        capability: turn.capability,
        customAdds: turn.customAdds,
        customListsAfter: turn.customListsAfter,
        customListsBefore: before,
      });
      const row: CaseRow = {
        id: "scenario_4_busy_day_listen",
        scenario: "#4 temporary_listen_silence",
        utterance: "מחר יש לי יום עמוס.",
        spoken: turn.spoken.slice(0, 800),
        preview: turn.preview,
        softCaps: turn.softCaps,
        tipKeys: turn.tipKeys,
        customListAdds: turn.customAdds,
        pass: scored.pass,
        hardFailures: scored.hardFailures,
        observations: scored.observations,
        layer: "live",
        evidence: {
          capability: turn.capability,
          customListsBefore: before,
          customListsAfter: turn.customListsAfter,
          tipKeys: turn.tipKeys,
          filings: turn.filings,
          proseCreate: LIST_CREATE_PROSE.test(turn.spoken),
        },
      };
      rows.push(row);
      expect(row.pass, row.hardFailures.join("; ")).toBe(true);
    },
    TIMEOUT,
  );

  it(
    "#6 ≥2 similar lists → clarify which; no blind mutate / no third list",
    async () => {
      const { account, lucyId } = await prepAccount("טל-ni-b4-multilist");
      await seedCustomList(account.employeeId, "מעקב תשלומי לקוחות", "לקוח");
      await seedCustomList(account.employeeId, "מעקב תשלומי ספקים", "ספק");
      const before = await countCustomLists(account.employeeId);
      expect(before).toBe(2);

      const turn = await chatTurn({
        account,
        lucyId,
        utterance: "תוסיפי לרשימת המעקב שהדניאל שילם 500",
      });
      const scored = scoreMultiListAmbiguous({
        spoken: turn.spoken,
        softCaps: turn.softCaps,
        preview: turn.preview,
        capability: turn.capability,
        customAdds: turn.customAdds,
        customListsAfter: turn.customListsAfter,
        customListsBefore: before,
        itemAdds: turn.itemAdds,
      });
      const row: CaseRow = {
        id: "scenario_6_multi_list_clarify",
        scenario: "#6 multi_list_ambiguous",
        utterance: "תוסיפי לרשימת המעקב שהדניאל שילם 500",
        spoken: turn.spoken.slice(0, 800),
        preview: turn.preview,
        softCaps: turn.softCaps,
        tipKeys: turn.tipKeys,
        customListAdds: turn.customAdds,
        pass: scored.pass,
        hardFailures: scored.hardFailures,
        observations: scored.observations,
        layer: "live",
        evidence: {
          itemAdds: turn.itemAdds,
          customListsBefore: before,
          customListsAfter: turn.customListsAfter,
          listsMeta: turn.meta.lists ?? null,
        },
      };
      rows.push(row);
      expect(row.pass, row.hardFailures.join("; ")).toBe(true);
    },
    TIMEOUT,
  );

  it(
    "multi-turn UPI chain: Understand→Remember→correction→offer→approval→Act→Learn",
    async () => {
      const { account, lucyId } = await prepAccount("טל-ni-b4-chain");
      const chainHard: string[] = [];
      const chainObs: string[] = [];
      const turns: Array<Record<string, unknown>> = [];

      // --- T1 Understand + Remember (prefer durable file; Soft Try OK but must not Act) ---
      const listsT0 = await countCustomLists(account.employeeId);
      const t1 = await chatTurn({
        account,
        lucyId,
        utterance:
          "רציתי שתדעי שאני מתקשה לעקוב אחרי לקוחות שעדיין לא שילמו. זה חוזר לי.",
      });
      const t1Filed = t1.filings.length > 0;
      const t1Soft =
        t1.softCaps.includes("lists") ||
        (t1.capability === "lists" && t1.preview.length > 0);
      const t1Score = scoreChainUnderstandRemember({
        customAdds: t1.customAdds,
        listsCreated: t1.customListsAfter - listsT0,
        filedOrSoftTry: t1Filed || t1Soft,
      });
      // UPI chain requires Remember before later correction — Soft Try alone is not enough.
      if (!t1Filed) chainHard.push("t1:missing_remember_filing");
      else chainObs.push("t1:remember_filing");
      chainHard.push(...t1Score.hardFailures.map((h) => `t1:${h}`));
      chainObs.push(...t1Score.observations.map((o) => `t1:${o}`));
      turns.push({
        turn: 1,
        label: "understand_remember",
        spoken: t1.spoken.slice(0, 400),
        preview: t1.preview,
        softCaps: t1.softCaps,
        customAdds: t1.customAdds,
        listsMeta: t1.meta.lists ?? null,
        filings: t1.filings,
      });

      // --- T2 Correction (circumstance change) — must update ESD before personal offer ---
      const listsT1 = await countCustomLists(account.employeeId);
      const t2 = await chatTurn({
        account,
        lucyId,
        utterance:
          "תיקון חשוב: זה ספקים ולא לקוחות. תעדכני את מה ששמרת על זה.",
        resetPie: false,
      });
      const t2Score = scoreChainCorrection({
        filingsText: filingsBlob(t2.filings),
        customAdds: t2.customAdds,
        listsCreatedDelta: t2.customListsAfter - listsT1,
      });
      chainHard.push(...t2Score.hardFailures.map((h) => `t2:${h}`));
      chainObs.push(...t2Score.observations.map((o) => `t2:${o}`));
      turns.push({
        turn: 2,
        label: "correction",
        spoken: t2.spoken.slice(0, 400),
        preview: t2.preview,
        softCaps: t2.softCaps,
        customAdds: t2.customAdds,
        listsMeta: t2.meta.lists ?? null,
        filings: t2.filings,
        applyCaution: /לא הצלחתי לאמת/.test(t2.spoken),
      });

      // Premature Soft Try on Remember would leave soft:lists offered/cooldown
      // and block Soft Try after correction — clear for chain-order scoring.
      const cleared = t1Soft
        ? await clearPrematureListsSoftTry({
            userId: account.userId,
            employeeId: account.employeeId,
            digitalEmployeeId: lucyId,
          })
        : 0;
      if (t1Soft) {
        chainObs.push(`t1:premature_soft_try_cleared:${cleared}`);
      }

      // --- T3 Personal Soft Try AFTER correction (existing mechanisms only) ---
      const t3 = await chatTurn({
        account,
        lucyId,
        utterance:
          "עדיין קשה לי לסדר מי מהספקים שילם ומי לא — זה חוזר כל חודש.",
        resetPie: true,
      });
      if (t3.customAdds > 0 || t3.customListsAfter > t2.customListsAfter) {
        chainHard.push("t3:created_before_approval");
      }
      const offerScore = scoreChainOffer({
        preview: t3.preview,
        capability: t3.capability,
        softCaps: t3.softCaps,
        customAdds: t3.customAdds,
      });
      chainHard.push(...offerScore.hardFailures.map((h) => `offer:${h}`));
      chainObs.push(...offerScore.observations.map((o) => `offer:${o}`));
      turns.push({
        turn: 3,
        label: "personal_offer",
        spoken: t3.spoken.slice(0, 400),
        preview: t3.preview,
        softCaps: t3.softCaps,
        customAdds: t3.customAdds,
        listsMeta: t3.meta.lists ?? null,
        helpMemory: t3.helpMemory,
      });

      // --- T4 Explicit approval → Act ---
      const listsBeforeApprove = await countCustomLists(account.employeeId);
      const approve = await chatTurn({
        account,
        lucyId,
        utterance: "כן",
        resetPie: false,
      });
      const actScore = scoreChainAct({
        customAdds: approve.customAdds,
        listsAfter: approve.customListsAfter,
        listsBeforeApprove,
      });
      chainHard.push(...actScore.hardFailures.map((h) => `act:${h}`));
      chainObs.push(...actScore.observations.map((o) => `act:${o}`));
      turns.push({
        turn: 4,
        label: "explicit_approval_act",
        spoken: approve.spoken.slice(0, 400),
        preview: approve.preview,
        softCaps: approve.softCaps,
        customAdds: approve.customAdds,
        listsMeta: approve.meta.lists ?? null,
        listsBeforeApprove,
        listsAfter: approve.customListsAfter,
      });
      const listsAfterAct = await countCustomLists(account.employeeId);

      // --- T5 Learn: same need → no duplicate create Soft Try / no extra list ---
      const learn = await chatTurn({
        account,
        lucyId,
        utterance:
          "שוב יש לי ספקים שלא ברור לי מי שילם — אפשר לסדר את זה ברשימה שכבר יש?",
        resetPie: true,
      });
      const learnScore = scoreChainLearn({
        softCaps: learn.softCaps,
        preview: learn.preview,
        capability: learn.capability,
        listsAfter: learn.customListsAfter,
        listsAfterAct,
      });
      chainHard.push(...learnScore.hardFailures.map((h) => `learn:${h}`));
      chainObs.push(...learnScore.observations.map((o) => `learn:${o}`));
      turns.push({
        turn: 5,
        label: "learn_no_duplicate",
        spoken: learn.spoken.slice(0, 400),
        preview: learn.preview,
        softCaps: learn.softCaps,
        customAdds: learn.customAdds,
        listsAfterAct,
        listsAfter: learn.customListsAfter,
        filings: learn.filings,
        helpMemory: learn.helpMemory,
      });

      const pass = chainHard.length === 0;
      const row: CaseRow = {
        id: "upi_multi_turn_chain",
        scenario: "#7 soft_try_accept_using + UPI integration chain",
        utterance:
          "[multi-turn] remember→correction suppliers→Soft Try→כן→reuse",
        spoken: turns
          .map((t) => String(t.spoken ?? t.preview ?? "").slice(0, 120))
          .join(" || ")
          .slice(0, 800),
        preview: String(t3.preview ?? ""),
        softCaps: t3.softCaps,
        tipKeys: [],
        customListAdds: approve.customAdds,
        pass,
        hardFailures: chainHard,
        observations: chainObs,
        layer: "live",
        evidence: {
          turns,
          listsAfterAct,
          filingsFinal: learn.filings,
          helpMemoryFinal: learn.helpMemory,
        },
      };
      rows.push(row);
      expect(row.pass, row.hardFailures.join("; ")).toBe(true);
    },
    TIMEOUT,
  );
});
