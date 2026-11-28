/**
 * Keep-Clock Exception — eval-db persistence proof on workee_test.
 *
 * Run (cwd backend):
 *   npm run test:eval-db -- tests/keep-reminder-time.eval-db.test.ts
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "../src/database/prisma.js";
import {
  createHarnessAccount,
  destroyHarnessAccount,
  type HarnessAccount,
} from "../src/eval/run-multi-turn.js";
import { assertApprovedEvalDatabaseUrl } from "../src/eval/studio-db-guard.js";
import { emptyLlmMetadata } from "@workee/shared";
import { applyEmployeeRecords } from "../src/services/employee-records.service.js";
import * as reminderFire from "../src/services/reminder-fire.js";
import * as whatsappSend from "../src/services/whatsapp-send.js";
import { jerusalemYmd } from "../src/utils/relative-date.js";

const harnesses: HarnessAccount[] = [];

beforeAll(() => {
  assertApprovedEvalDatabaseUrl(process.env.DATABASE_URL);
  expect(process.env.WORKEE_EVAL_ENV_LOCKED).toBe("1");
  expect(process.env.WORKEE_DISABLE_WHATSAPP_OUTBOUND).toBe("1");
});

beforeEach(() => {
  vi.spyOn(whatsappSend, "sendWhatsAppText").mockResolvedValue("sent" as never);
  vi.spyOn(whatsappSend, "sendWhatsAppButtons").mockResolvedValue("sent" as never);
  vi.spyOn(reminderFire, "fireDueReminders").mockResolvedValue(0 as never);
  vi.spyOn(reminderFire, "scheduleSoon").mockImplementation(() => undefined);
});

afterAll(async () => {
  vi.restoreAllMocks();
  while (harnesses.length > 0) {
    const account = harnesses.pop();
    if (account) {
      await destroyHarnessAccount(account).catch(() => undefined);
    }
  }
});

describe("Keep-Clock eval-db", () => {
  it("updates task date while preserving exact reminder fireAt", async () => {
    const account = await createHarnessAccount("טל-keep-clock");
    harnesses.push(account);

    const today = jerusalemYmd();
    const fireAt = new Date(Date.now() + 3 * 24 * 60 * 60 * 1000);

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
                "שם משימה": "תור לווטרינר keep-clock",
                "תאריך לביצוע": today,
                "שעה לביצוע": "09:00",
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
        itemKey: "תזכורת תור keep-clock",
        itemLabel: "תזכורת תור keep-clock",
        listType: "reminders",
        messageText: "תור",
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

    const before = await prisma.reminder.findUnique({
      where: { id: reminder.id },
    });
    expect(before?.fireAt.getTime()).toBe(fireAt.getTime());

    const nextYmd = jerusalemYmd(new Date(Date.now() + 7 * 24 * 60 * 60 * 1000));
    await applyEmployeeRecords(
      account.employeeId,
      {
        ...emptyLlmMetadata(),
        lists: [
          {
            action: "update",
            listType: "tasks",
            listName: "",
            targets: [],
            items: [
              {
                item_id: taskId!,
                "תאריך לביצוע": nextYmd,
                "שעה לביצוע": "09:00",
                keep_reminder_time: true,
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

    const taskAfter = await prisma.employeeListItem.findUnique({
      where: { id: taskId! },
    });
    const data = (taskAfter?.data ?? {}) as Record<string, unknown>;
    expect(data["תאריך לביצוע"]).toBe(nextYmd);
    expect(data.keep_reminder_time).toBeUndefined();

    const after = await prisma.reminder.findUnique({
      where: { id: reminder.id },
    });
    expect(after?.fireAt.getTime()).toBe(before!.fireAt.getTime());
    expect(after?.status).toBe("active");
  });
});
