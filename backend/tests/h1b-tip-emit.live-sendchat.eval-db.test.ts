/**
 * H1b — Live proof: model-selected tip key → actual Tip emission.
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
const SHARE_TIP = "shopping_adv_share";

type Report = {
  at: string;
  utterance: string;
  modelTipKeys: string[];
  tipKeysOffered: string[];
  tipProgressDelta: number;
  softCaps: string[];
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

    account = await createHarnessAccount("טל", {
      partners: ["מיכל"],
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
    "household shopping add: live model tip key reaches Tip emission",
    async () => {
      resetPieArbitrationStateForTests();
      lastModelTips = [];
      const utterance = "תוסיפי לחם לקניות";
      report.utterance = utterance;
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

      const modelSelectedShare = lastModelTips.includes(SHARE_TIP);
      const tipEmitted =
        tipKeys.includes(SHARE_TIP) && tipDelta >= 1;

      if (!modelSelectedShare) {
        report.blocker =
          lastModelTips.length === 0
            ? "Live model emitted metadata.tips=[] (silence) — cannot prove model-selected tip emission"
            : `Live model tips=[${lastModelTips.join(",")}] did not include ${SHARE_TIP}`;
        report.pass = false;
        expect.fail(report.blocker);
      }
      if (softCaps.includes("share") && tipEmitted) {
        report.blocker = "Soft Try share and tip both fired (XOR broken)";
        report.pass = false;
        expect.fail(report.blocker);
      }
      if (!tipEmitted) {
        report.blocker = softCaps.includes("share")
          ? "Model selected tip key but Soft Try won the slot (no TipProgress) — tip emission not proven"
          : `Model selected ${SHARE_TIP} but tip did not emit (keys=${tipKeys.join(",") || "∅"} delta=${tipDelta})`;
        report.pass = false;
        expect.fail(report.blocker);
      }

      report.pass = true;
      report.blocker = null;
      expect(tipEmitted).toBe(true);
    },
    TIMEOUT,
  );
});
