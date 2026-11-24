/**
 * P0 (A1, A2, A3, A10) — production-path via sendChatMessage (stubbed LLM).
 *
 * Run: npm run test:eval-db -- tests/p0-nl-shortcuts.eval-db.test.ts
 */
import { randomUUID } from "node:crypto";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { prisma } from "../src/database/prisma.js";
import { setLlmClientForTests } from "../src/services/llm-client.js";
import { sendChatMessage } from "../src/services/chat.service.js";
import { ensureMissionExecutor } from "../src/services/mission.service.js";
import {
  BLOCK_SENDER_PREFIX,
  blockSenderCommand,
} from "../src/services/sender-block.service.js";
import * as whatsappSend from "../src/services/whatsapp-send.js";
import * as reminderFire from "../src/services/reminder-fire.js";
import * as missionRunner from "../src/services/mission-runner.js";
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
  vi.spyOn(missionRunner, "scheduleMissionWake").mockImplementation(
    () => undefined,
  );
  vi.spyOn(missionRunner, "recoverMissionSearchComeback").mockResolvedValue(
    undefined as never,
  );
}

describe("P0 NL shortcuts removal (sendChatMessage, eval-db)", () => {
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

  it("A1: cancel_invite cancels owned pending invite; facts include ASKER_PENDING_INVITES", async () => {
    account = await createHarnessAccount("טל");
    const lucyId = await ensureLucy(account);
    silenceOutbound();
    await prisma.employee.update({
      where: { id: account.employeeId },
      data: { phone: "972501111001" },
    });

    const invite = await prisma.whatsAppInvite.create({
      data: {
        token: `WRK-INV-${randomUUID().slice(0, 10).toUpperCase()}`,
        userId: account.userId,
        askerEmployeeId: account.employeeId,
        digitalEmployeeId: lucyId,
        recipientPhone: "972509999001",
        recipientLabel: "דני",
        askSummary: "חלב",
        draftText: "draft",
        status: "pending",
      },
    });

    const sink = { facts: "", calls: 0 };
    setLlmClientForTests(
      stubLlm(
        {
          responses: [{ text: "ביטלתי את ההזמנה לדני." }],
          metadata: { cancel_invite: invite.id, lists: [] },
        },
        sink,
      ),
    );

    await sendChatMessage({
      userId: account.userId,
      employeeId: account.employeeId,
      digitalEmployeeId: lucyId,
      message: "תבטלי את ההזמנה לדני",
    });

    expect(sink.calls).toBe(1);
    expect(sink.facts).toContain("ASKER_PENDING_INVITES");
    expect(sink.facts).toContain(invite.id);

    const after = await prisma.whatsAppInvite.findUnique({
      where: { id: invite.id },
      select: { status: true },
    });
    expect(after?.status).toBe("cancelled");
  }, 30000);

  it("A1: cancel_invite for non-owned invite is refused; NL still reaches LLM", async () => {
    account = await createHarnessAccount("טל");
    const other = await createHarnessAccount("מיכל");
    const lucyId = await ensureLucy(account);
    const otherLucy = await ensureLucy(other);
    silenceOutbound();

    const foreign = await prisma.whatsAppInvite.create({
      data: {
        token: `WRK-INV-${randomUUID().slice(0, 10).toUpperCase()}`,
        userId: other.userId,
        askerEmployeeId: other.employeeId,
        digitalEmployeeId: otherLucy,
        recipientPhone: "972509999002",
        recipientLabel: "אבא",
        askSummary: "לחם",
        draftText: "draft",
        status: "pending",
      },
    });

    const sink = { facts: "", calls: 0 };
    setLlmClientForTests(
      stubLlm(
        {
          responses: [{ text: "אין לי הזמנה כזו לביטול." }],
          metadata: { cancel_invite: foreign.id, lists: [] },
        },
        sink,
      ),
    );

    await sendChatMessage({
      userId: account.userId,
      employeeId: account.employeeId,
      digitalEmployeeId: lucyId,
      message: "תבטלי את ההזמנה לאבא",
    });

    expect(sink.calls).toBe(1);
    const after = await prisma.whatsAppInvite.findUnique({
      where: { id: foreign.id },
      select: { status: true },
    });
    expect(after?.status).toBe("pending");

    await cleanupHarnessAccount(other);
  }, 30000);

  it("A3: missions.resume from model resumes waiting_user", async () => {
    account = await createHarnessAccount("טל");
    const lucyId = await ensureLucy(account);
    silenceOutbound();
    await prisma.team.create({
      data: { userId: account.userId, name: "P0 A3 team" },
    });
    const executor = await ensureMissionExecutor(account.userId);

    const mission = await prisma.mission.create({
      data: {
        userId: account.userId,
        speakerId: account.employeeId,
        orchestratorId: lucyId,
        executorId: executor.id,
        goal: "למצוא קופת חולים",
        successCriteria: "שם וכתובת",
        status: "waiting_user",
        waitingOn: "ask_user",
        lastSummary: "איזו קופה?",
        wakeAt: null,
      },
    });

    setLlmClientForTests(
      stubLlm({
        responses: [{ text: "ממשיכה עם כללית." }],
        metadata: {
          missions: [
            {
              action: "resume",
              mission_id: mission.id,
              summary: "כללית",
            },
          ],
        },
      }),
    );

    await sendChatMessage({
      userId: account.userId,
      employeeId: account.employeeId,
      digitalEmployeeId: lucyId,
      message: "כללית",
    });

    const after = await prisma.mission.findUnique({
      where: { id: mission.id },
      select: { status: true },
    });
    expect(after?.status).not.toBe("waiting_user");
  }, 30000);

  it("A3: shopping message without resume leaves waiting_user", async () => {
    account = await createHarnessAccount("טל");
    const lucyId = await ensureLucy(account);
    silenceOutbound();
    await prisma.team.create({
      data: { userId: account.userId, name: "P0 A3 shop team" },
    });
    const executor = await ensureMissionExecutor(account.userId);

    const mission = await prisma.mission.create({
      data: {
        userId: account.userId,
        speakerId: account.employeeId,
        orchestratorId: lucyId,
        executorId: executor.id,
        goal: "למצוא קופת חולים",
        successCriteria: "שם וכתובת",
        status: "waiting_user",
        waitingOn: "ask_user",
        lastSummary: "איזו קופה?",
        wakeAt: null,
      },
    });

    setLlmClientForTests(
      stubLlm({
        responses: [{ text: "הוספתי חלב לקניות." }],
        metadata: {
          missions: [],
          lists: [
            {
              action: "add",
              list_type: "shopping",
              list_name: "",
              items: [{ item_name: "חלב" }],
            },
          ],
        },
      }),
    );

    await sendChatMessage({
      userId: account.userId,
      employeeId: account.employeeId,
      digitalEmployeeId: lucyId,
      message: "תוסיפי חלב לקניות",
    });

    const after = await prisma.mission.findUnique({
      where: { id: mission.id },
      select: { status: true },
    });
    expect(after?.status).toBe("waiting_user");
  }, 30000);

  it("A10: natural block request reaches LLM; no SenderBlock without opaque CTA", async () => {
    account = await createHarnessAccount("טל");
    const lucyId = await ensureLucy(account);
    silenceOutbound();
    await prisma.employee.update({
      where: { id: account.employeeId },
      data: { phone: "972501111010" },
    });

    const sink = { facts: "", calls: 0 };
    setLlmClientForTests(
      stubLlm(
        {
          responses: [{ text: "אין לי כרגע פעולת חסימה מהטקסט הזה." }],
          metadata: { lists: [] },
        },
        sink,
      ),
    );

    await sendChatMessage({
      userId: account.userId,
      employeeId: account.employeeId,
      digitalEmployeeId: lucyId,
      message: "תחסמי את דני",
      gateInstructionText: "תחסמי את דני",
    });

    expect(sink.calls).toBe(1);
    const blocks = await prisma.senderBlock.count({
      where: { blockerPhone: "972501111010" },
    });
    expect(blocks).toBe(0);
  }, 30000);

  it("A10: opaque block_sender: still creates SenderBlock without inventing ACTION", async () => {
    account = await createHarnessAccount("טל");
    const lucyId = await ensureLucy(account);
    silenceOutbound();
    const blockerPhone = `97250${String(Date.now()).slice(-7)}`;
    const blockedPhone = `97259${String(Date.now()).slice(-7)}`;
    await prisma.employee.update({
      where: { id: account.employeeId },
      data: { phone: blockerPhone },
    });
    await prisma.senderBlock.deleteMany({
      where: { blockerPhone, blockedPhone },
    });

    const sink = { facts: "", calls: 0 };
    setLlmClientForTests(stubLlm({ responses: [{ text: "should not run" }], metadata: {} }, sink));

    const cmd = blockSenderCommand(blockedPhone);
    expect(cmd.startsWith(BLOCK_SENDER_PREFIX)).toBe(true);

    const result = await sendChatMessage({
      userId: account.userId,
      employeeId: account.employeeId,
      digitalEmployeeId: lucyId,
      message: cmd,
    });

    expect(sink.calls).toBe(0);
    expect(result.reply).toMatch(/חסמתי את השולח|כבר חסום/);
    const blocks = await prisma.senderBlock.count({
      where: { blockerPhone, blockedPhone },
    });
    expect(blocks).toBe(1);
  }, 30000);
});
