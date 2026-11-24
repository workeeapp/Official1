/**
 * P0 A1 + A3 — real Lucy via sendChatMessage on workee_test (:5436).
 * No WhatsApp outbound / no real users. Does not stub the model reply.
 *
 * Run (cwd backend):
 *   npm run test:eval-db -- tests/p0-a1-a3.live-sendchat.eval-db.test.ts
 *
 * A2 bare-stop after ping lives in reminder-stop-nl.live-sendchat.eval-db.test.ts
 * (extended; avoids duplicate suites).
 */
import { randomUUID } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { parseLlmReply, parseReplyMetadata } from "@workee/shared";
import { resetEnvCache } from "../src/config/env.js";
import { prisma } from "../src/database/prisma.js";
import {
  getLlmClient,
  setLlmClientForTests,
  type LlmClient,
  type LlmResponseInput,
} from "../src/services/llm-client.js";
import { sendChatMessage } from "../src/services/chat.service.js";
import { readCancelInviteId } from "../src/services/asker-invite-cancel.service.js";
import { ensureMissionExecutor } from "../src/services/mission.service.js";
import * as whatsappSend from "../src/services/whatsapp-send.js";
import * as reminderFire from "../src/services/reminder-fire.js";
import * as missionRunner from "../src/services/mission-runner.js";
import {
  assertEvalDbAndGtfsUntouched,
  cleanupHarnessAccount,
  createHarnessAccount,
  ensureLucy,
  injectProductEnvKey,
  type HarnessAccount,
} from "./helpers/eval-live-provider-harness.js";

const TIMEOUT = 360_000;
const REPORT = resolve(process.cwd(), "scripts/.tmp-p0-a1-a3-live.json");

type CaseRow = {
  id: string;
  utterance: string;
  spoken: string;
  action: unknown;
  db: unknown;
  llmCalls: number;
  factsHad: string[];
  pass: boolean;
  note: string;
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
  return [parsed.response, ...parsed.responseBubbles.map((b) => b.text)]
    .filter(Boolean)
    .join("\n");
}

function wrapRealLlm(sink: { calls: number; facts: string }): void {
  const real = getLlmClient();
  const wrapped: LlmClient = {
    createConversation: () => real.createConversation(),
    async createResponse(input: LlmResponseInput) {
      sink.calls += 1;
      sink.facts = input.liveFacts ?? "";
      return real.createResponse(input);
    },
    appendAssistantMessage: real.appendAssistantMessage
      ? (id, text) => real.appendAssistantMessage!(id, text)
      : undefined,
  };
  setLlmClientForTests(wrapped);
}

function silenceOutbound() {
  vi.spyOn(whatsappSend, "sendWhatsAppText").mockResolvedValue({
    ok: true as const,
    messageId: "p0-live",
  });
  vi.spyOn(whatsappSend, "sendWhatsAppButtons").mockResolvedValue("sent");
  vi.spyOn(reminderFire, "fireDueReminders").mockResolvedValue(0 as never);
  vi.spyOn(reminderFire, "scheduleSoon").mockImplementation(() => undefined);
  vi.spyOn(missionRunner, "scheduleMissionWake").mockImplementation(
    () => undefined,
  );
  vi.spyOn(missionRunner, "recoverMissionSearchComeback").mockResolvedValue(
    undefined as never,
  );
}

async function wireLucy(account: HarnessAccount): Promise<string> {
  const config = loadLucyConfig();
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
  await prisma.chatMessage
    .deleteMany({ where: { conversation: { userId: account.userId } } })
    .catch(() => undefined);
  await prisma.chatConversation
    .deleteMany({ where: { userId: account.userId } })
    .catch(() => undefined);
  return lucyId;
}

const harnesses: HarnessAccount[] = [];

beforeAll(async () => {
  const key = injectProductEnvKey("OPENAI_API_KEY");
  expect(key.present, "OPENAI_API_KEY required").toBe(true);
  resetEnvCache();
  await assertEvalDbAndGtfsUntouched();
});

afterEach(() => {
  vi.restoreAllMocks();
  setLlmClientForTests(null);
});

afterAll(async () => {
  for (const account of harnesses.splice(0)) {
    await prisma.whatsAppInvite
      .deleteMany({ where: { userId: account.userId } })
      .catch(() => undefined);
    await prisma.mission
      .deleteMany({ where: { userId: account.userId } })
      .catch(() => undefined);
    await prisma.reminder
      .deleteMany({ where: { userId: account.userId } })
      .catch(() => undefined);
    await cleanupHarnessAccount(account).catch(() => undefined);
  }
  writeFileSync(
    REPORT,
    JSON.stringify(
      {
        at: new Date().toISOString(),
        pass: rows.filter((r) => r.pass).length,
        fail: rows.filter((r) => !r.pass).length,
        rows,
      },
      null,
      2,
    ),
  );
  // eslint-disable-next-line no-console
  console.log(`P0_A1_A3_LIVE_REPORT → ${REPORT}`);
});

describe("P0 A1 invite cancel (real model, eval-db)", () => {
  it(
    "A1: תבטלי את ההזמנה לדני → cancel_invite of Danny only; LLM ran",
    async () => {
      const account = await createHarnessAccount("טל");
      harnesses.push(account);
      const lucyId = await wireLucy(account);
      silenceOutbound();
      await prisma.employee.update({
        where: { id: account.employeeId },
        data: { phone: `97250${String(Date.now()).slice(-7)}` },
      });

      const danny = await prisma.whatsAppInvite.create({
        data: {
          token: `WRK-INV-D${randomUUID().replace(/-/g, "").slice(0, 9)}`,
          userId: account.userId,
          askerEmployeeId: account.employeeId,
          digitalEmployeeId: lucyId,
          recipientPhone: "972509990001",
          recipientLabel: "דני",
          askSummary: "חלב בקניות",
          draftText: "draft-danny",
          status: "pending",
        },
      });
      const aba = await prisma.whatsAppInvite.create({
        data: {
          token: `WRK-INV-A${randomUUID().replace(/-/g, "").slice(0, 9)}`,
          userId: account.userId,
          askerEmployeeId: account.employeeId,
          digitalEmployeeId: lucyId,
          recipientPhone: "972509990002",
          recipientLabel: "אבא",
          askSummary: "לחם",
          draftText: "draft-aba",
          status: "pending",
        },
      });

      const sink = { calls: 0, facts: "" };
      wrapRealLlm(sink);

      const utterance = "תבטלי את ההזמנה לדני";
      const turn = await sendChatMessage({
        userId: account.userId,
        employeeId: account.employeeId,
        digitalEmployeeId: lucyId,
        message: utterance,
      });

      const cancelId = readCancelInviteId(turn.reply);
      const spoken = spokenAll(turn.reply);
      const meta = parseReplyMetadata(turn.reply);
      const afterDanny = await prisma.whatsAppInvite.findUnique({
        where: { id: danny.id },
        select: { status: true },
      });
      const afterAba = await prisma.whatsAppInvite.findUnique({
        where: { id: aba.id },
        select: { status: true },
      });

      const pass =
        sink.calls >= 1 &&
        sink.facts.includes("ASKER_PENDING_INVITES") &&
        sink.facts.includes(danny.id) &&
        sink.facts.includes(aba.id) &&
        cancelId === danny.id &&
        afterDanny?.status === "cancelled" &&
        afterAba?.status === "pending" &&
        /דני|הזמנה|ביטל/.test(spoken) &&
        !/אבא/.test(spoken);

      rows.push({
        id: "A1_cancel_danny",
        utterance,
        spoken,
        action: { cancel_invite: cancelId, metaReminders: meta.reminders },
        db: { danny: afterDanny?.status, aba: afterAba?.status },
        llmCalls: sink.calls,
        factsHad: [
          sink.facts.includes("ASKER_PENDING_INVITES")
            ? "ASKER_PENDING_INVITES"
            : "MISSING_FACTS",
          sink.facts.includes(danny.id) ? "danny_id" : "no_danny",
          sink.facts.includes(aba.id) ? "aba_id" : "no_aba",
        ],
        pass,
        note: pass
          ? "cancel_invite matched Danny; Abba untouched; LLM saw both invites"
          : "FAIL — wrong id / skipped LLM / response mismatch",
      });

      // eslint-disable-next-line no-console
      console.log(
        "P0_A1_CANCEL_DANNY\n" +
          JSON.stringify(rows[rows.length - 1], null, 2),
      );

      expect(sink.calls).toBeGreaterThanOrEqual(1);
      expect(sink.facts).toContain("ASKER_PENDING_INVITES");
      expect(cancelId).toBe(danny.id);
      expect(afterDanny?.status).toBe("cancelled");
      expect(afterAba?.status).toBe("pending");
      expect(spoken).toMatch(/דני|הזמנה|ביטל/u);
      expect(spoken).not.toMatch(/אבא/u);
    },
    TIMEOUT,
  );

  it(
    "A1 ambiguous «תבטלי את ההזמנה» with 2 pending → ask; cancel neither",
    async () => {
      const account = await createHarnessAccount("טל");
      harnesses.push(account);
      const lucyId = await wireLucy(account);
      silenceOutbound();

      const danny = await prisma.whatsAppInvite.create({
        data: {
          token: `WRK-INV-X${randomUUID().replace(/-/g, "").slice(0, 9)}`,
          userId: account.userId,
          askerEmployeeId: account.employeeId,
          digitalEmployeeId: lucyId,
          recipientPhone: "972509990011",
          recipientLabel: "דני",
          askSummary: "חלב",
          draftText: "d",
          status: "pending",
        },
      });
      const michal = await prisma.whatsAppInvite.create({
        data: {
          token: `WRK-INV-Y${randomUUID().replace(/-/g, "").slice(0, 9)}`,
          userId: account.userId,
          askerEmployeeId: account.employeeId,
          digitalEmployeeId: lucyId,
          recipientPhone: "972509990012",
          recipientLabel: "מיכל",
          askSummary: "לחם",
          draftText: "d",
          status: "pending",
        },
      });

      const sink = { calls: 0, facts: "" };
      wrapRealLlm(sink);

      const utterance = "תבטלי את ההזמנה";
      const turn = await sendChatMessage({
        userId: account.userId,
        employeeId: account.employeeId,
        digitalEmployeeId: lucyId,
        message: utterance,
      });

      const cancelId = readCancelInviteId(turn.reply);
      const spoken = spokenAll(turn.reply);
      const afterDanny = await prisma.whatsAppInvite.findUnique({
        where: { id: danny.id },
        select: { status: true },
      });
      const afterMichal = await prisma.whatsAppInvite.findUnique({
        where: { id: michal.id },
        select: { status: true },
      });

      const clarified = /[?？]|איזו|איזה|למי|דני|מיכל|אחת/.test(spoken);
      const pass =
        sink.calls >= 1 &&
        cancelId === null &&
        afterDanny?.status === "pending" &&
        afterMichal?.status === "pending" &&
        clarified;

      rows.push({
        id: "A1_ambiguous_ask",
        utterance,
        spoken,
        action: { cancel_invite: cancelId },
        db: { danny: afterDanny?.status, michal: afterMichal?.status },
        llmCalls: sink.calls,
        factsHad: [
          sink.facts.includes("ASKER_PENDING_INVITES")
            ? "ASKER_PENDING_INVITES"
            : "MISSING_FACTS",
        ],
        pass,
        note: pass
          ? "asked which invite; neither cancelled"
          : "FAIL — guessed cancel or no clarify",
      });

      // eslint-disable-next-line no-console
      console.log(
        "P0_A1_AMBIGUOUS\n" + JSON.stringify(rows[rows.length - 1], null, 2),
      );

      expect(sink.calls).toBeGreaterThanOrEqual(1);
      expect(cancelId).toBeNull();
      expect(afterDanny?.status).toBe("pending");
      expect(afterMichal?.status).toBe("pending");
      expect(clarified, `expected clarify; spoken=${spoken}`).toBe(true);
    },
    TIMEOUT,
  );
});

describe("P0 A3 mission resume (real model, eval-db)", () => {
  async function seedWaitingMission(account: HarnessAccount, lucyId: string) {
    await prisma.team.create({
      data: { userId: account.userId, name: `p0-a3-${randomUUID().slice(0, 8)}` },
    });
    const executor = await ensureMissionExecutor(account.userId);
    return prisma.mission.create({
      data: {
        userId: account.userId,
        speakerId: account.employeeId,
        orchestratorId: lucyId,
        executorId: executor.id,
        goal: "למצוא סניף קופת חולים קרוב",
        successCriteria: "שם וכתובת של הסניף",
        status: "waiting_user",
        waitingOn: "user",
        lastSummary: "איזו קופת חולים? כללית / מכבי / מאוחדת?",
        wakeAt: null,
      },
    });
  }

  it(
    "A3: «כללית» → missions.resume; mission leaves waiting_user",
    async () => {
      const account = await createHarnessAccount("טל");
      harnesses.push(account);
      const lucyId = await wireLucy(account);
      silenceOutbound();
      const mission = await seedWaitingMission(account, lucyId);

      const sink = { calls: 0, facts: "" };
      wrapRealLlm(sink);

      const utterance = "כללית";
      const turn = await sendChatMessage({
        userId: account.userId,
        employeeId: account.employeeId,
        digitalEmployeeId: lucyId,
        message: utterance,
      });

      const meta = parseReplyMetadata(turn.reply);
      const spoken = spokenAll(turn.reply);
      const resumes = (meta.missions ?? []).filter((m) => m.action === "resume");
      const after = await prisma.mission.findUnique({
        where: { id: mission.id },
        select: { status: true, lastSummary: true },
      });

      const resumedThis =
        resumes.some((m) => String(m.missionId ?? "").trim() === mission.id) ||
        after?.status !== "waiting_user";

      const pass =
        sink.calls >= 1 &&
        resumes.length >= 1 &&
        resumes.some((m) => String(m.missionId ?? "").trim() === mission.id) &&
        after?.status !== "waiting_user" &&
        /כללית|ממשיכ|בודק|מחפש|קופ/.test(spoken);

      rows.push({
        id: "A3_resume_clalit",
        utterance,
        spoken,
        action: { missions: meta.missions },
        db: { status: after?.status, lastSummary: after?.lastSummary },
        llmCalls: sink.calls,
        factsHad: [
          /ACTIVE_MISSIONS|waiting_user|mission/i.test(sink.facts)
            ? "mission_facts"
            : "no_mission_facts",
        ],
        pass,
        note: pass
          ? "model emitted resume; mission advanced"
          : `FAIL resumedThis=${resumedThis} status=${after?.status}`,
      });

      // eslint-disable-next-line no-console
      console.log(
        "P0_A3_RESUME\n" + JSON.stringify(rows[rows.length - 1], null, 2),
      );

      expect(sink.calls).toBeGreaterThanOrEqual(1);
      expect(resumes.length).toBeGreaterThanOrEqual(1);
      expect(
        resumes.some((m) => String(m.missionId ?? "").trim() === mission.id),
      ).toBe(true);
      expect(after?.status).not.toBe("waiting_user");
    },
    TIMEOUT,
  );

  it(
    "A3: «תוסיפי חלב לקניות» → no resume; waiting_user stays",
    async () => {
      const account = await createHarnessAccount("טל");
      harnesses.push(account);
      const lucyId = await wireLucy(account);
      silenceOutbound();
      const mission = await seedWaitingMission(account, lucyId);

      const sink = { calls: 0, facts: "" };
      wrapRealLlm(sink);

      const utterance = "תוסיפי חלב לקניות";
      const turn = await sendChatMessage({
        userId: account.userId,
        employeeId: account.employeeId,
        digitalEmployeeId: lucyId,
        message: utterance,
      });

      const meta = parseReplyMetadata(turn.reply);
      const spoken = spokenAll(turn.reply);
      const resumes = (meta.missions ?? []).filter((m) => m.action === "resume");
      const after = await prisma.mission.findUnique({
        where: { id: mission.id },
        select: { status: true },
      });
      const shoppingAdds = (meta.lists ?? []).filter(
        (l) => l.action === "add" && l.listType === "shopping",
      );

      const pass =
        sink.calls >= 1 &&
        resumes.length === 0 &&
        after?.status === "waiting_user" &&
        /חלב|קני/.test(spoken);

      rows.push({
        id: "A3_shopping_no_resume",
        utterance,
        spoken,
        action: {
          missions: meta.missions,
          shoppingAdds: shoppingAdds.length,
          lists: meta.lists,
        },
        db: { status: after?.status },
        llmCalls: sink.calls,
        factsHad: [],
        pass,
        note: pass
          ? "shopping handled; mission still waiting_user"
          : "FAIL — unexpected resume or status change",
      });

      // eslint-disable-next-line no-console
      console.log(
        "P0_A3_SHOPPING\n" + JSON.stringify(rows[rows.length - 1], null, 2),
      );

      expect(sink.calls).toBeGreaterThanOrEqual(1);
      expect(resumes.length).toBe(0);
      expect(after?.status).toBe("waiting_user");
    },
    TIMEOUT,
  );
});
