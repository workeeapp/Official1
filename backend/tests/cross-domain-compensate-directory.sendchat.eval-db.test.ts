/**
 * F5b: directory throw after reminders succeeded → compensate list + reminder creates.
 *
 * Run (cwd backend):
 *   npm run test:eval-db -- tests/cross-domain-compensate-directory.sendchat.eval-db.test.ts
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "../src/database/prisma.js";
import { sendChatMessage } from "../src/services/chat.service.js";
import { setLlmClientForTests } from "../src/services/llm-client.js";
import * as contactService from "../src/services/contact.service.js";
import * as reminderFire from "../src/services/reminder-fire.js";
import * as whatsappSend from "../src/services/whatsapp-send.js";
import * as crossDomain from "../src/services/cross-domain-compensate.js";
import {
  CROSS_DOMAIN_CREATED_THEN_COMPENSATED,
  LATER_DOMAIN_FAILED,
} from "../src/services/cross-domain-compensate.js";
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
const ITEM = "לחם-ei-f5-dir";
const SIBLING_ITEM = "חלב-sibling-ei-f5-dir";
const REMINDER_LABEL = "להזכיר-ei-f5-dir";
const SIBLING_REMINDER = "להזכיר-sibling-ei-f5-dir";

describe("F5b directory failure after reminders (eval-db)", () => {
  let account: HarnessAccount | null = null;
  let directorySpy: ReturnType<typeof vi.spyOn> | null = null;
  let accountingSpy: ReturnType<typeof vi.spyOn> | null = null;

  beforeAll(async () => {
    await assertEvalDbAndGtfsUntouched();
  });

  beforeEach(async () => {
    await assertEvalDbAndGtfsUntouched();
  });

  afterEach(async () => {
    setLlmClientForTests(null);
    directorySpy?.mockRestore();
    accountingSpy?.mockRestore();
    vi.restoreAllMocks();
    directorySpy = null;
    accountingSpy = null;
    if (account) {
      await cleanupHarnessAccount(account);
      account = null;
    }
  });

  it(
    "compensates list+reminder creates; preserves siblings; directory later_domain_failed",
    async () => {
      const before = await assertEvalDbAndGtfsUntouched();
      account = await createHarnessAccount("טל-ei-f5-dir");
      const lucyId = await ensureLucy(
        account,
        "You are Lucy. Answer briefly in Hebrew.",
      );
      await prisma.user.update({
        where: { id: account.userId },
        data: { consentPending: false },
      });

      // Pre-existing siblings (must survive compensation).
      let shoppingList = await prisma.employeeList.findFirst({
        where: {
          employeeId: account.employeeId,
          listType: "shopping",
          deletedAt: null,
        },
      });
      if (!shoppingList) {
        shoppingList = await prisma.employeeList.create({
          data: {
            employeeId: account.employeeId,
            listType: "shopping",
            name: "",
            scope: "personal",
            visibleTo: [account.employeeId],
          },
        });
      }
      const siblingItem = await prisma.employeeListItem.create({
        data: {
          listId: shoppingList.id,
          itemKey: SIBLING_ITEM,
          data: { "שם פריט": SIBLING_ITEM },
          scope: "personal",
          addedById: account.employeeId,
          visibleTo: [account.employeeId],
        },
      });
      const siblingReminder = await prisma.reminder.create({
        data: {
          userId: account.userId,
          ownerId: account.employeeId,
          actorId: account.employeeId,
          itemKey: SIBLING_REMINDER,
          itemLabel: SIBLING_REMINDER,
          listType: "tasks",
          fireAt: new Date(Date.now() + 3600_000),
          pingIds: [account.employeeId],
          messageText: SIBLING_REMINDER,
        },
      });

      vi.spyOn(whatsappSend, "sendWhatsAppText");
      vi.spyOn(reminderFire, "fireDueReminders");
      vi.spyOn(reminderFire, "scheduleSoon");
      directorySpy = vi
        .spyOn(contactService, "applyDirectoryActions")
        .mockRejectedValueOnce(new Error("injected_directory_fail"));
      accountingSpy = vi.spyOn(
        crossDomain,
        "applyCrossDomainCompensateAccounting",
      );

      setLlmClientForTests(
        stubLlmReply({
          responses: [{ text: "שמרתי הכל", buttons: [] }],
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
                item: REMINDER_LABEL,
                text: REMINDER_LABEL,
                in_seconds: 3600,
                ping: [account.speaker],
                targets: [],
              },
            ],
            directory: [
              {
                action: "add",
                name: "דני-ei-f5-dir",
                phone: "0500000099",
                contact_id: "",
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
        message: "תוסיפי לחם לקניות תזכירי לי ותשמרי איש קשר",
      });

      expect(result.reply?.trim().length).toBeGreaterThan(0);
      expect(directorySpy).toHaveBeenCalled();

      const shopping = await listLiveShoppingItemNames(account.employeeId);
      expect(shopping.filter((n) => n.includes(ITEM)).length).toBe(0);
      expect(shopping.filter((n) => n.includes(SIBLING_ITEM)).length).toBe(1);

      const activeReminders = await prisma.reminder.findMany({
        where: { userId: account.userId, status: "active" },
        select: { id: true, itemLabel: true },
      });
      expect(
        activeReminders.some((r) => r.itemLabel.includes(REMINDER_LABEL)),
      ).toBe(false);
      expect(activeReminders.some((r) => r.id === siblingReminder.id)).toBe(
        true,
      );

      const siblingStill = await prisma.employeeListItem.findFirst({
        where: { id: siblingItem.id, deletedAt: null },
      });
      expect(siblingStill).toBeTruthy();

      const accounted = accountingSpy!.mock.results.at(-1)?.value as
        | ReturnType<typeof crossDomain.applyCrossDomainCompensateAccounting>
        | undefined;
      expect(accounted).toBeTruthy();
      expect(["partial", "unknown"]).toContain(accounted!.completeness);
      expect(
        (accounted!.domains.lists?.apply_misses ?? []).some(
          (m) => m.reason === CROSS_DOMAIN_CREATED_THEN_COMPENSATED,
        ),
      ).toBe(true);
      expect(
        (accounted!.domains.reminders?.apply_misses ?? []).some(
          (m) => m.reason === CROSS_DOMAIN_CREATED_THEN_COMPENSATED,
        ),
      ).toBe(true);
      expect(
        (accounted!.domains.directory?.apply_misses ?? []).some(
          (m) => m.reason === LATER_DOMAIN_FAILED,
        ),
      ).toBe(true);

      expect(await assertEvalDbAndGtfsUntouched()).toBe(before);
    },
    TIMEOUT,
  );
});
