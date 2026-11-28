/**
 * Keep-Clock Exception — Live sendChatMessage (real provider).
 *
 * K1: explicit Hebrew keep-reminder request → keep_reminder_time:true + preserved fireAt.
 * K2: ordinary reschedule → clocks still shift (control).
 *
 * Run (cwd backend):
 *   npm run test:eval-db -- tests/keep-reminder-time.live-sendchat.eval-db.test.ts
 */
import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { emptyLlmMetadata, parseReplyMetadata } from "@workee/shared";
import { prisma } from "../src/database/prisma.js";
import { assertApprovedEvalDatabaseUrl } from "../src/eval/studio-db-guard.js";
import { sendChatMessage } from "../src/services/chat.service.js";
import { applyEmployeeRecords } from "../src/services/employee-records.service.js";
import { setLlmClientForTests } from "../src/services/llm-client.js";
import * as reminderFire from "../src/services/reminder-fire.js";
import * as whatsappSend from "../src/services/whatsapp-send.js";
import { jerusalemYmd } from "../src/utils/relative-date.js";
import {
  assertEvalDbAndGtfsUntouched,
  cleanupHarnessAccount,
  createHarnessAccount,
  createLlmCallRecorder,
  injectProductEnvKey,
  installRealFetchHostProbe,
  installRecordingLlm,
  loadLucyConfig,
  spokenAll,
  wireLucy,
} from "./helpers/eval-live-provider-harness.js";

const TIMEOUT = 600_000;
const REPORT = resolve(
  process.cwd(),
  "scripts/.tmp-keep-reminder-time-live.json",
);

beforeAll(() => {
  assertApprovedEvalDatabaseUrl(process.env.DATABASE_URL);
  expect(process.env.WORKEE_EVAL_ENV_LOCKED).toBe("1");
  expect(process.env.WORKEE_DISABLE_WHATSAPP_OUTBOUND).toBe("1");
  injectProductEnvKey("OPENAI_API_KEY");
  injectProductEnvKey("OPENAI_MODEL");
});

afterAll(() => {
  setLlmClientForTests(null);
  vi.restoreAllMocks();
});

async function seedTaskWithClock(
  account: { userId: string; employeeId: string },
  label: string,
) {
  const today = jerusalemYmd();
  const fireAt = new Date(Date.now() + 4 * 24 * 60 * 60 * 1000);
  const added = await applyEmployeeRecords(
    account.employeeId,
    {
      ...emptyLlmMetadata(),
      lists: [
        {
          action: "add",
          listType: "tasks",
          listName: "",
          targets: [],
          items: [
            {
              "שם משימה": label,
              "תאריך לביצוע": today,
              "שעה לביצוע": "10:00",
            },
          ],
        },
      ],
    },
    {
      scope: "personal",
      addedById: account.employeeId,
      visibleTo: [account.employeeId],
    },
    account.employeeId,
  );
  const taskId = added.mutations.find(
    (m) => m.action === "add" && m.listType === "tasks",
  )?.itemId;
  expect(taskId).toBeTruthy();
  const reminder = await prisma.reminder.create({
    data: {
      userId: account.userId,
      ownerId: account.employeeId,
      actorId: account.employeeId,
      itemKey: `תזכורת ${label}`,
      itemLabel: `תזכורת ${label}`,
      listType: "reminders",
      messageText: label,
      fireAt,
      status: "active",
      sendStatus: "pending",
      repeat: "once",
      pingIds: [account.employeeId],
    },
  });
  await prisma.employeeListItem.update({
    where: { id: taskId! },
    data: { reminderId: reminder.id, linkedReminderId: reminder.id },
  });
  await prisma.employeeListItemReminderLink.create({
    data: { listItemId: taskId!, reminderId: reminder.id },
  });
  return { taskId: taskId!, reminderId: reminder.id, fireAt, today };
}

function listsKeepFlag(reply: string): boolean {
  const meta = parseReplyMetadata(reply);
  for (const list of meta.lists ?? []) {
    if (list.listType !== "tasks" || list.action !== "update") continue;
    for (const raw of list.items ?? []) {
      const item =
        raw && typeof raw === "object"
          ? (raw as Record<string, unknown>)
          : {};
      if (item.keep_reminder_time === true) return true;
    }
  }
  return false;
}

describe("Keep-Clock Live sendChatMessage", () => {
  it(
    "K1 explicit keep + K2 ordinary move",
    async () => {
      vi.spyOn(whatsappSend, "sendWhatsAppText").mockResolvedValue(
        "sent" as never,
      );
      vi.spyOn(whatsappSend, "sendWhatsAppButtons").mockResolvedValue(
        "sent" as never,
      );
      vi.spyOn(reminderFire, "fireDueReminders").mockResolvedValue(0 as never);
      vi.spyOn(reminderFire, "scheduleSoon").mockImplementation(() => undefined);

      const probe = installRealFetchHostProbe();
      const account = await createHarnessAccount("טל-keep-live");
      const report: Record<string, unknown> = { scenarios: [] };
      try {
        const lucyId = await wireLucy(account, loadLucyConfig());

        // --- K1 keep ---
        const k1 = await seedTaskWithClock(account, "תור שיניים keep");
        const nextYmd = jerusalemYmd(
          new Date(Date.now() + 10 * 24 * 60 * 60 * 1000),
        );
        installRecordingLlm(createLlmCallRecorder());
        const keepUtterance = `תזיזי את המשימה «תור שיניים keep» ל־${nextYmd} אבל תשאירי את התזכורת במועדה המקורי בלי להזיז אותה`;
        const keepResult = await sendChatMessage({
          userId: account.userId,
          employeeId: account.employeeId,
          digitalEmployeeId: lucyId,
          message: keepUtterance,
        });
        const keepFlag = listsKeepFlag(keepResult.reply);
        const remAfterKeep = await prisma.reminder.findUnique({
          where: { id: k1.reminderId },
        });
        const taskAfterKeep = await prisma.employeeListItem.findUnique({
          where: { id: k1.taskId },
        });
        const taskDateKeep = (
          (taskAfterKeep?.data ?? {}) as Record<string, unknown>
        )["תאריך לביצוע"];
        const spokenKeep = spokenAll(keepResult.reply);
        const fireUnchanged =
          remAfterKeep?.fireAt.getTime() === k1.fireAt.getTime();
        const spokenOk =
          /תזכורת|מועד|נשאר|לא הזז|שמר|השאר/u.test(spokenKeep) ||
          /original|remind/i.test(spokenKeep);
        (report.scenarios as unknown[]).push({
          id: "K1",
          utterance: keepUtterance,
          keepFlag,
          fireAtUnchanged: fireUnchanged,
          taskDate: taskDateKeep,
          spoken: spokenKeep,
          pass: keepFlag && fireUnchanged && spokenOk,
        });
        expect(keepFlag).toBe(true);
        expect(fireUnchanged).toBe(true);
        expect(String(taskDateKeep ?? "")).toBeTruthy();
        expect(spokenOk).toBe(true);

        // --- K2 ordinary move (control) ---
        const k2 = await seedTaskWithClock(account, "תור עיניים move");
        const moveYmd = jerusalemYmd(
          new Date(Date.now() + 14 * 24 * 60 * 60 * 1000),
        );
        installRecordingLlm(createLlmCallRecorder());
        const moveUtterance = `תזיזי את המשימה «תור עיניים move» ל־${moveYmd}`;
        await sendChatMessage({
          userId: account.userId,
          employeeId: account.employeeId,
          digitalEmployeeId: lucyId,
          message: moveUtterance,
        });
        const remAfterMove = await prisma.reminder.findUnique({
          where: { id: k2.reminderId },
        });
        const moved =
          remAfterMove != null &&
          remAfterMove.fireAt.getTime() !== k2.fireAt.getTime();
        (report.scenarios as unknown[]).push({
          id: "K2",
          utterance: moveUtterance,
          fireAtBefore: k2.fireAt.toISOString(),
          fireAtAfter: remAfterMove?.fireAt.toISOString() ?? null,
          moved,
          pass: moved,
        });
        expect(moved).toBe(true);

        await assertEvalDbAndGtfsUntouched();
      } finally {
        writeFileSync(REPORT, JSON.stringify(report, null, 2), "utf8");
        probe.restore();
        await cleanupHarnessAccount(account);
      }
    },
    TIMEOUT,
  );
});
