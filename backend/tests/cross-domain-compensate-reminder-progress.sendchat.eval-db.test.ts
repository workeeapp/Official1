/**
 * F5b: only onCreatedAdd IDs are compensated when applyReminders throws mid-batch.
 *
 * Run (cwd backend):
 *   npm run test:eval-db -- tests/cross-domain-compensate-reminder-progress.sendchat.eval-db.test.ts
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "../src/database/prisma.js";
import { sendChatMessage } from "../src/services/chat.service.js";
import { setLlmClientForTests } from "../src/services/llm-client.js";
import * as reminderService from "../src/services/reminder.service.js";
import * as reminderFire from "../src/services/reminder-fire.js";
import * as whatsappSend from "../src/services/whatsapp-send.js";
import {
  assertEvalDbAndGtfsUntouched,
  cleanupHarnessAccount,
  createHarnessAccount,
  ensureLucy,
  listLiveShoppingItemNames,
  stubLlmReply,
  type HarnessAccount,
} from "./helpers/eval-live-provider-harness.js";

const TIMEOUT = 60_000;
const ITEM = "ביצים-ei-f5-prog";
const R1 = "להזכיר-ei-f5-prog-1";
const R2 = "להזכיר-ei-f5-prog-2";
const SIBLING_REMINDER = "להזכיר-sibling-ei-f5-prog";

describe("F5b reminder onCreatedAdd progress under throw (eval-db)", () => {
  let account: HarnessAccount | null = null;
  let findManySpy: ReturnType<typeof vi.spyOn> | null = null;

  beforeAll(async () => {
    await assertEvalDbAndGtfsUntouched();
  });

  beforeEach(async () => {
    await assertEvalDbAndGtfsUntouched();
  });

  afterEach(async () => {
    setLlmClientForTests(null);
    findManySpy?.mockRestore();
    vi.restoreAllMocks();
    findManySpy = null;
    if (account) {
      await cleanupHarnessAccount(account);
      account = null;
    }
  });

  it(
    "compensates only reminder IDs reported via onCreatedAdd; sibling untouched",
    async () => {
      const before = await assertEvalDbAndGtfsUntouched();
      account = await createHarnessAccount("טל-ei-f5-prog");
      const lucyId = await ensureLucy(account, "You are Lucy.");
      await prisma.user.update({
        where: { id: account.userId },
        data: { consentPending: false },
      });

      const sibling = await prisma.reminder.create({
        data: {
          userId: account.userId,
          ownerId: account.employeeId,
          actorId: account.employeeId,
          itemKey: SIBLING_REMINDER,
          itemLabel: SIBLING_REMINDER,
          listType: "tasks",
          fireAt: new Date(Date.now() + 7200_000),
          pingIds: [account.employeeId],
          messageText: SIBLING_REMINDER,
        },
      });

      vi.spyOn(whatsappSend, "sendWhatsAppText");
      vi.spyOn(reminderFire, "fireDueReminders");
      vi.spyOn(reminderFire, "scheduleSoon");

      // Only throw from findMany while inside applyReminders — after the first
      // add's create+onCreatedAdd, the second add's findMany rejects the call.
      let inApplyReminders = false;
      let findManyInApply = 0;
      const origFindMany = prisma.reminder.findMany.bind(prisma.reminder);
      findManySpy = vi
        .spyOn(prisma.reminder, "findMany")
        .mockImplementation(async (...args: Parameters<typeof origFindMany>) => {
          if (inApplyReminders) {
            findManyInApply += 1;
            if (findManyInApply > 1) {
              throw new Error("injected_after_first_reminder_create");
            }
          }
          return origFindMany(...args);
        });
      const origApply = reminderService.applyReminders.bind(reminderService);
      vi.spyOn(reminderService, "applyReminders").mockImplementation(
        async (input) => {
          inApplyReminders = true;
          findManyInApply = 0;
          try {
            return await origApply(input);
          } finally {
            inApplyReminders = false;
          }
        },
      );

      setLlmClientForTests(
        stubLlmReply({
          responses: [{ text: "שמרתי", buttons: [] }],
          metadata: {
            lists: [
              {
                action: "add",
                list_type: "shopping",
                list_name: "",
                items: [{ "שם פריט": ITEM }],
                targets: [],
              },
            ],
            reminders: [
              {
                action: "add",
                item: R1,
                text: R1,
                in_seconds: 1800,
                ping: [account.speaker],
                targets: [],
              },
              {
                action: "add",
                item: R2,
                text: R2,
                in_seconds: 3600,
                ping: [account.speaker],
                targets: [],
              },
            ],
            opportunity: null,
          },
        }),
      );

      const result = await sendChatMessage({
        userId: account.userId,
        employeeId: account.employeeId,
        digitalEmployeeId: lucyId,
        message: "תוסיפי ביצים ותזכירי פעמיים",
      });

      expect(result.reply?.trim().length).toBeGreaterThan(0);

      const shopping = await listLiveShoppingItemNames(account.employeeId);
      expect(shopping.filter((n) => n.includes(ITEM)).length).toBe(0);

      const active = await prisma.reminder.findMany({
        where: { userId: account.userId, status: "active" },
        select: { id: true, itemLabel: true },
      });
      expect(active.some((r) => r.id === sibling.id)).toBe(true);
      expect(active.some((r) => r.itemLabel.includes(R1))).toBe(false);
      expect(active.some((r) => r.itemLabel.includes(R2))).toBe(false);

      // Cancelled (compensated) first create may remain as status=cancelled.
      const cancelledR1 = await prisma.reminder.findFirst({
        where: {
          userId: account.userId,
          status: "cancelled",
          itemLabel: { contains: R1 },
        },
      });
      expect(cancelledR1).toBeTruthy();

      expect(await assertEvalDbAndGtfsUntouched()).toBe(before);
    },
    TIMEOUT,
  );
});
