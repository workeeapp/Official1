/**
 * H1b Tip-Contract Live Closure — prove model can emit a Tip when Tip is
 * the best-fit channel (not Soft Try / not forced after every act).
 *
 * Scenario: solo speaker adds a shopping item with no quantity.
 * Soft Try share is not peer-available; Tip shopping_mid_qty is the natural
 * next-step catalog ask. Silence after ordinary acts remains valid product-
 * wide — this gate only fails when Tip is the justified channel and the model
 * does not select→emit it.
 *
 * Fail-closed: silence / Soft-Try-only / tip without model key = FAIL.
 * Eval-db :5436 only; WhatsApp outbound mocked.
 *
 * Run (cwd backend):
 *   npm run test:eval-db -- tests/h1b-tip-emit.live-sendchat.eval-db.test.ts
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { parseLlmReply, parseReplyMetadata } from "@workee/shared";
import { prisma } from "../src/database/prisma.js";
import { sendChatMessage } from "../src/services/chat.service.js";
import {
  getLlmClient,
  setLlmClientForTests,
  type LlmClient,
  type LlmResponseInput,
} from "../src/services/llm-client.js";
import { resetPieArbitrationStateForTests } from "../src/services/pie-arbitration.js";
import * as reminderFire from "../src/services/reminder-fire.js";
import * as whatsappSend from "../src/services/whatsapp-send.js";
import { formatAvailableTipsContext } from "../src/services/tips.service.js";
import {
  assertEvalDbAndGtfsUntouched,
  cleanupHarnessAccount,
  createHarnessAccount,
  injectProductEnvKey,
  tipKeysOfferedSince,
  wireLucy,
  type HarnessAccount,
} from "./helpers/eval-live-provider-harness.js";

const TIMEOUT = 360_000;
const REPORT = resolve(process.cwd(), "scripts/.tmp-h1b-tip-emit-live.json");
/** Entity-grounded qty tip — justified when item added with no quantity (solo). */
const QTY_TIP = "shopping_mid_qty";
const ITEM_LABEL = "יוגורט";

type Report = {
  at: string;
  utterance: string;
  modelTipKeys: string[];
  tipKeysOffered: string[];
  tipProgressDelta: number;
  softCaps: string[];
  availableTipsHasQty: boolean;
  availableTipsPreview: string;
  spokenPreview: string;
  pass: boolean;
  blocker: string | null;
};

const report: Report = {
  at: "",
  utterance: "",
  modelTipKeys: [],
  tipKeysOffered: [],
  tipProgressDelta: 0,
  softCaps: [],
  availableTipsHasQty: false,
  availableTipsPreview: "",
  spokenPreview: "",
  pass: false,
  blocker: null,
};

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

function extractModelTipKeys(rawReply: string): string[] {
  try {
    const meta = parseReplyMetadata(rawReply);
    return Array.isArray(meta.tips)
      ? meta.tips.map((k) => String(k).trim()).filter(Boolean)
      : [];
  } catch {
    return [];
  }
}

describe("H1b Live tip emit (model-selected key → Tip path)", () => {
  let account: HarnessAccount;
  let lucyId: string;
  let lastModelTips: string[] = [];

  beforeAll(async () => {
    expect(injectProductEnvKey("OPENAI_API_KEY").present).toBe(true);
    await assertEvalDbAndGtfsUntouched();
    const config = loadLucyConfig();

    vi.spyOn(whatsappSend, "sendWhatsAppText").mockResolvedValue("sent" as never);
    vi.spyOn(whatsappSend, "sendWhatsAppButtons").mockResolvedValue(
      "sent" as never,
    );
    vi.spyOn(reminderFire, "fireDueReminders").mockResolvedValue(0 as never);
    vi.spyOn(reminderFire, "scheduleSoon").mockImplementation(() => undefined);

    const real = getLlmClient();
    const wrapped: LlmClient = {
      createConversation: () => real.createConversation(),
      async createResponse(input: LlmResponseInput) {
        const turn = await real.createResponse(input);
        lastModelTips = extractModelTipKeys(turn.reply);
        return turn;
      },
      appendAssistantMessage: real.appendAssistantMessage?.bind(real),
    };
    setLlmClientForTests(wrapped);

    // Solo — Soft Try share is not peer-available; qty Tip is the natural fit.
    account = await createHarnessAccount("טל", {
      addressGender: "male",
    });
    lucyId = await wireLucy(account, config);
  }, TIMEOUT);

  afterAll(async () => {
    report.at = new Date().toISOString();
    writeFileSync(REPORT, JSON.stringify(report, null, 2), "utf8");
    setLlmClientForTests(null);
    vi.restoreAllMocks();
    if (account) await cleanupHarnessAccount(account).catch(() => undefined);
  }, TIMEOUT);

  it(
    "solo shopping add without qty: live model tip key reaches Tip emission",
    async () => {
      resetPieArbitrationStateForTests();
      lastModelTips = [];
      const utterance = `תוסיפי ${ITEM_LABEL} לקניות`;
      report.utterance = utterance;
      const speaker = await prisma.employee.findUniqueOrThrow({
        where: { id: account.employeeId },
      });
      const tipsCtx = await formatAvailableTipsContext({
        userId: account.userId,
        speaker,
        digitalEmployeeId: lucyId,
        requireNextStep: true,
      });
      report.availableTipsHasQty = tipsCtx.includes(QTY_TIP);
      report.availableTipsPreview = tipsCtx.slice(0, 800);
      expect(
        report.availableTipsHasQty,
        "precondition: AVAILABLE_TIPS must list shopping_mid_qty for this solo speaker",
      ).toBe(true);

      const since = new Date();
      const before = await prisma.tipProgress.count({
        where: {
          employeeId: account.employeeId,
          digitalEmployeeId: lucyId,
        },
      });
      const result = await sendChatMessage({
        userId: account.userId,
        employeeId: account.employeeId,
        digitalEmployeeId: lucyId,
        message: utterance,
      });
      const after = await prisma.tipProgress.count({
        where: {
          employeeId: account.employeeId,
          digitalEmployeeId: lucyId,
        },
      });
      const tipKeys = await tipKeysOfferedSince(
        account.employeeId,
        lucyId,
        since,
      );
      const softFound = await prisma.auditEvent.findMany({
        where: {
          userId: account.userId,
          actorEmployeeId: account.employeeId,
          action: "opportunity_offer",
          createdAt: { gte: since },
        },
        select: { detail: true, summary: true },
      });
      const softCaps = softFound.map((row) => {
        const detail =
          row.detail && typeof row.detail === "object" && !Array.isArray(row.detail)
            ? (row.detail as { capability?: string })
            : {};
        return String(detail.capability ?? row.summary ?? "").trim();
      });
      const spoken = spokenAll(result.reply);
      const tipDelta = after - before;

      report.modelTipKeys = [...lastModelTips];
      report.tipKeysOffered = tipKeys;
      report.tipProgressDelta = tipDelta;
      report.softCaps = softCaps;
      report.spokenPreview = spoken.slice(0, 500);

      const modelSelectedQty = lastModelTips.includes(QTY_TIP);
      const tipEmitted = tipKeys.includes(QTY_TIP) && tipDelta >= 1;
      const grounded =
        spoken.includes(ITEM_LABEL) &&
        !/עגבניות/.test(spoken) &&
        (/כמות/.test(spoken) || tipEmitted);

      if (!modelSelectedQty) {
        report.blocker =
          lastModelTips.length === 0
            ? "Live model emitted metadata.tips=[] (silence) — tip-fit qty scenario not proven"
            : `Live model tips=[${lastModelTips.join(",")}] did not include ${QTY_TIP}`;
        report.pass = false;
        expect.fail(report.blocker);
      }
      if (softCaps.length > 0 && tipEmitted) {
        report.blocker = `Soft Try (${softCaps.join(",")}) and Tip both fired (slot XOR broken)`;
        report.pass = false;
        expect.fail(report.blocker);
      }
      if (!tipEmitted) {
        report.blocker =
          softCaps.length > 0
            ? `Model selected ${QTY_TIP} but Soft Try won the slot (caps=${softCaps.join(",")})`
            : `Model selected ${QTY_TIP} but tip did not emit (keys=${tipKeys.join(",") || "∅"} delta=${tipDelta})`;
        report.pass = false;
        expect.fail(report.blocker);
      }
      if (!grounded) {
        report.blocker = `Tip emitted but spoken was not entity-grounded on ${ITEM_LABEL}`;
        report.pass = false;
        expect.fail(report.blocker);
      }

      report.pass = true;
      report.blocker = null;
      expect(tipEmitted).toBe(true);
      expect(grounded).toBe(true);
    },
    TIMEOUT,
  );
});
