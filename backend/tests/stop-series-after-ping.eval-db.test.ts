/**
 * P0 A2: STOP SERIES via model ACTION only — no engine rewrite from «הפסיקי».
 *
 * Run: npm run test:eval-db -- tests/stop-series-after-ping.eval-db.test.ts
 */
import { randomUUID } from "node:crypto";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { parseLlmReply } from "@workee/shared";
import { prisma } from "../src/database/prisma.js";
import { setLlmClientForTests } from "../src/services/llm-client.js";
import { sendChatMessage } from "../src/services/chat.service.js";
import * as whatsappSend from "../src/services/whatsapp-send.js";
import * as reminderFire from "../src/services/reminder-fire.js";
import {
  assertEvalDbAndGtfsUntouched,
  cleanupHarnessAccount,
  createHarnessAccount,
  ensureLucy,
  type HarnessAccount,
} from "./helpers/eval-live-provider-harness.js";

function stubLlm(payload: unknown, sink?: { facts: string; calls: number }) {
  return {
    async createConversation() {
      return `conv-${randomUUID()}`;
    },
    async createResponse(input: { liveFacts?: string }) {
      if (sink) {
        sink.facts = input.liveFacts ?? "";
        sink.calls += 1;
      }
      return { reply: JSON.stringify(payload), raw: {} };
    },
  };
}

function silenceOutbound() {
  vi.spyOn(whatsappSend, "sendWhatsAppText").mockResolvedValue("sent");
  vi.spyOn(whatsappSend, "sendWhatsAppButtons").mockResolvedValue("sent");
  vi.spyOn(reminderFire, "fireDueReminders").mockResolvedValue(0 as never);
}

describe("stop-series-after-ping (eval-db, P0 A2)", () => {
  let account: HarnessAccount | undefined;

  beforeAll(() => {
    assertEvalDbAndGtfsUntouched();
  });

  afterEach(async () => {
    setLlmClientForTests(null);
    vi.restoreAllMocks();
    if (account) {
      await cleanupHarnessAccount(account);
      account = undefined;
    }
  });

  it("model remove of RECENT_OUTBOUND id cancels milk; SOLT watch stays", async () => {
    account = await createHarnessAccount("טל");
    const lucyId = await ensureLucy(account);
    silenceOutbound();

    const milk = await prisma.reminder.create({
      data: {
        userId: account.userId,
        ownerId: account.employeeId,
        actorId: lucyId,
        itemKey: "לשתות חלב",
        itemLabel: "לשתות חלב",
        listType: "tasks",
        fireAt: new Date(Date.now() + 30 * 60_000),
        repeat: "30:minutes",
        recurrence: { freq: "interval", interval: 30, unit: "minutes" },
        pingIds: [account.employeeId],
        messageText: "לשתות חלב",
        status: "active",
        sendStatus: "sent",
        sentAt: new Date(),
        lastComposedText: "תזכורת: לשתות חלב",
      },
    });
    const solt = await prisma.reminder.create({
      data: {
        userId: account.userId,
        ownerId: lucyId,
        actorId: lucyId,
        itemKey: "עדכון אם SOLT מגיע ל־20",
        itemLabel: "עדכון אם SOLT מגיע ל־20",
        listType: "tasks",
        fireAt: new Date(Date.now() + 5 * 60_000),
        repeat: "5:minutes",
        recurrence: { freq: "interval", interval: 5, unit: "minutes" },
        pingIds: [account.employeeId],
        messageText: "SOLT",
        status: "active",
        composeAtFire: true,
        composeSource: "market",
        composePlace: "SOLT",
        composeCondition: {
          type: "market_price",
          op: "eq",
          value: 20,
        },
        watchOnce: true,
      },
    });

    const sink = { facts: "", calls: 0 };
    setLlmClientForTests(
      stubLlm(
        {
          responses: [{ text: "הפסקתי להזכיר לך על לשתות חלב." }],
          metadata: {
            reminders: [
              {
                action: "remove",
                reminder_id: milk.id,
                item: "לשתות חלב",
              },
            ],
          },
        },
        sink,
      ),
    );

    const result = await sendChatMessage({
      userId: account.userId,
      employeeId: account.employeeId,
      digitalEmployeeId: lucyId,
      message: "הפסיקי",
    });

    expect(sink.calls).toBe(1);
    expect(sink.facts).toContain("RECENT_OUTBOUND");
    expect(sink.facts).toContain(milk.id);

    const milkAfter = await prisma.reminder.findUnique({
      where: { id: milk.id },
      select: { status: true },
    });
    const soltAfter = await prisma.reminder.findUnique({
      where: { id: solt.id },
      select: { status: true },
    });
    expect(milkAfter?.status).toBe("cancelled");
    expect(soltAfter?.status).toBe("active");

    const spoken = parseLlmReply(result.reply).response;
    expect(spoken).toMatch(/לשתות חלב/);
    expect(spoken).not.toMatch(/SOLT/i);
  }, 30000);

  it("without model remove ACTION, bare stop does not auto-cancel clocks", async () => {
    account = await createHarnessAccount("טל");
    const lucyId = await ensureLucy(account);
    silenceOutbound();

    const milk = await prisma.reminder.create({
      data: {
        userId: account.userId,
        ownerId: account.employeeId,
        actorId: lucyId,
        itemKey: "לשתות חלב",
        itemLabel: "לשתות חלב",
        listType: "tasks",
        fireAt: new Date(Date.now() + 30 * 60_000),
        repeat: "30:minutes",
        recurrence: { freq: "interval", interval: 30, unit: "minutes" },
        pingIds: [account.employeeId],
        messageText: "לשתות חלב",
        status: "active",
        sendStatus: "sent",
        sentAt: new Date(),
        lastComposedText: "תזכורת: לשתות חלב",
      },
    });

    setLlmClientForTests(
      stubLlm({
        responses: [{ text: "על איזו תזכורת לעצור?" }],
        metadata: { reminders: [] },
      }),
    );

    await sendChatMessage({
      userId: account.userId,
      employeeId: account.employeeId,
      digitalEmployeeId: lucyId,
      message: "הפסיקי",
    });

    const milkAfter = await prisma.reminder.findUnique({
      where: { id: milk.id },
      select: { status: true },
    });
    expect(milkAfter?.status).toBe("active");
  }, 30000);
});
