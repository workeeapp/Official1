/**
 * EI fault-injection T2/F5 (eval-db, stub LLM) — cross-domain compensate (F5b).
 *
 * After lists commit, applyReminders throw → compensate ordinary list adds →
 * HTTP 200 + honest ApplyResult (A1). Retry must not duplicate shopping.
 *
 * Run (cwd backend):
 *   npm run test:eval-db -- tests/ei-fault-f5-partial-apply.sendchat.eval-db.test.ts
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "../src/database/prisma.js";
import { sendChatMessage } from "../src/services/chat.service.js";
import { setLlmClientForTests } from "../src/services/llm-client.js";
import * as reminderService from "../src/services/reminder.service.js";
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
const ITEM = "יוגורט-ei-f5";
const REMINDER_LABEL = "להזכיר-ei-f5-יוגורט";
const INJECT_MSG = "injected_f5_apply_reminders_fail";

type DomainSnapshot = {
  shoppingNames: string[];
  shoppingCountMatching: number;
  activeReminderLabels: string[];
  activeReminderCountMatching: number;
};

function shoppingPlusReminderReply(speakerPing: string) {
  return {
    responses: [
      {
        text: `הוספתי ${ITEM} לקניות ואזכיר בעוד שעה`,
        buttons: [],
      },
    ],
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
          ping: [speakerPing],
          targets: [],
        },
      ],
      opportunity: null,
    },
  };
}

async function snapshotDomains(
  account: HarnessAccount,
): Promise<DomainSnapshot> {
  const shoppingNames = await listLiveShoppingItemNames(account.employeeId);
  const reminders = await prisma.reminder.findMany({
    where: {
      userId: account.userId,
      status: "active",
    },
    select: { itemLabel: true, itemKey: true },
  });
  const labels = reminders.map((r) =>
    String(r.itemLabel || r.itemKey || "").trim(),
  );
  return {
    shoppingNames,
    shoppingCountMatching: shoppingNames.filter((n) => n.includes(ITEM)).length,
    activeReminderLabels: labels,
    activeReminderCountMatching: labels.filter((n) =>
      n.includes(REMINDER_LABEL),
    ).length,
  };
}

describe("EI fault T2/F5 partial apply lists→reminders (eval-db)", () => {
  let account: HarnessAccount | null = null;
  let whatsappTextSpy: ReturnType<typeof vi.spyOn> | null = null;
  let fireDueSpy: ReturnType<typeof vi.spyOn> | null = null;
  let scheduleSoonSpy: ReturnType<typeof vi.spyOn> | null = null;
  let applyRemindersSpy: ReturnType<typeof vi.spyOn> | null = null;
  let accountingSpy: ReturnType<typeof vi.spyOn> | null = null;

  beforeAll(async () => {
    await assertEvalDbAndGtfsUntouched();
  });

  beforeEach(async () => {
    await assertEvalDbAndGtfsUntouched();
  });

  afterEach(async () => {
    setLlmClientForTests(null);
    applyRemindersSpy?.mockRestore();
    accountingSpy?.mockRestore();
    whatsappTextSpy?.mockRestore();
    fireDueSpy?.mockRestore();
    scheduleSoonSpy?.mockRestore();
    applyRemindersSpy = null;
    accountingSpy = null;
    whatsappTextSpy = null;
    fireDueSpy = null;
    scheduleSoonSpy = null;
    if (account) {
      await cleanupHarnessAccount(account);
      account = null;
    }
  });

  async function wireAccount() {
    account = await createHarnessAccount("טל-ei-f5");
    const lucyId = await ensureLucy(
      account,
      "You are Lucy. Answer briefly in Hebrew. Use metadata actions when saving.",
    );
    await prisma.user.update({
      where: { id: account.userId },
      data: { consentPending: false },
    });
    whatsappTextSpy = vi.spyOn(whatsappSend, "sendWhatsAppText");
    fireDueSpy = vi.spyOn(reminderFire, "fireDueReminders");
    scheduleSoonSpy = vi.spyOn(reminderFire, "scheduleSoon");
    accountingSpy = vi.spyOn(crossDomain, "applyCrossDomainCompensateAccounting");
    return lucyId;
  }

  it(
    "F5a: shopping compensated after applyReminders throw → 200 + create-then-compensated",
    async () => {
      const before = await assertEvalDbAndGtfsUntouched();
      const lucyId = await wireAccount();
      applyRemindersSpy = vi
        .spyOn(reminderService, "applyReminders")
        .mockRejectedValueOnce(new Error(INJECT_MSG));

      setLlmClientForTests(
        stubLlmReply(shoppingPlusReminderReply(account!.speaker)),
      );

      const beforeDomains = await snapshotDomains(account!);
      expect(beforeDomains.shoppingCountMatching).toBe(0);
      expect(beforeDomains.activeReminderCountMatching).toBe(0);

      const result = await sendChatMessage({
        userId: account!.userId,
        employeeId: account!.employeeId,
        digitalEmployeeId: lucyId,
        message: `תוסיפי ${ITEM} לקניות ותזכירי לי בעוד שעה`,
      });

      expect(whatsappTextSpy).not.toHaveBeenCalled();
      expect(fireDueSpy).not.toHaveBeenCalled();
      expect(applyRemindersSpy).toHaveBeenCalledTimes(1);
      expect(result.reply?.trim().length).toBeGreaterThan(0);
      // Must not keep the optimistic full-success draft alone.
      expect(String(result.reply)).not.toMatch(
        new RegExp(`הוספתי ${ITEM} לקניות ואזכיר`),
      );

      const afterDomains = await snapshotDomains(account!);
      expect(afterDomains.shoppingCountMatching).toBe(0);
      expect(afterDomains.activeReminderCountMatching).toBe(0);

      expect(accountingSpy).toHaveBeenCalled();
      const accounted = accountingSpy!.mock.results.at(-1)?.value as
        | ReturnType<typeof crossDomain.applyCrossDomainCompensateAccounting>
        | undefined;
      expect(accounted).toBeTruthy();
      expect(accounted!.completeness === "complete").toBe(false);
      const listMisses = accounted!.domains.lists?.apply_misses ?? [];
      expect(
        listMisses.some(
          (m) => m.reason === CROSS_DOMAIN_CREATED_THEN_COMPENSATED,
        ),
      ).toBe(true);
      const remMisses = accounted!.domains.reminders?.apply_misses ?? [];
      expect(remMisses.some((m) => m.reason === LATER_DOMAIN_FAILED)).toBe(
        true,
      );

      expect(await assertEvalDbAndGtfsUntouched()).toBe(before);
    },
    TIMEOUT,
  );

  it(
    "F5b: after compensate, retry same ACTION → one shopping + one reminder",
    async () => {
      const before = await assertEvalDbAndGtfsUntouched();
      const lucyId = await wireAccount();
      const payload = shoppingPlusReminderReply(account!.speaker);

      applyRemindersSpy = vi
        .spyOn(reminderService, "applyReminders")
        .mockRejectedValueOnce(new Error(INJECT_MSG));
      setLlmClientForTests(stubLlmReply(payload));

      const failResult = await sendChatMessage({
        userId: account!.userId,
        employeeId: account!.employeeId,
        digitalEmployeeId: lucyId,
        message: `תוסיפי ${ITEM} לקניות ותזכירי לי בעוד שעה`,
      });
      expect(failResult.reply?.trim().length).toBeGreaterThan(0);

      const afterFail = await snapshotDomains(account!);
      expect(afterFail.shoppingCountMatching).toBe(0);
      expect(afterFail.activeReminderCountMatching).toBe(0);
      expect(applyRemindersSpy).toHaveBeenCalledTimes(1);

      applyRemindersSpy.mockRestore();
      applyRemindersSpy = vi.spyOn(reminderService, "applyReminders");
      setLlmClientForTests(stubLlmReply(payload));

      const retryResult = await sendChatMessage({
        userId: account!.userId,
        employeeId: account!.employeeId,
        digitalEmployeeId: lucyId,
        message: `תוסיפי ${ITEM} לקניות ותזכירי לי בעוד שעה`,
      });

      expect(whatsappTextSpy).not.toHaveBeenCalled();
      expect(fireDueSpy).not.toHaveBeenCalled();
      expect(applyRemindersSpy).toHaveBeenCalledTimes(1);
      expect(retryResult.reply?.trim().length).toBeGreaterThan(0);

      const afterRetry = await snapshotDomains(account!);
      expect(afterRetry.shoppingCountMatching).toBe(1);
      expect(afterRetry.activeReminderCountMatching).toBe(1);

      expect(await assertEvalDbAndGtfsUntouched()).toBe(before);
    },
    TIMEOUT,
  );
});
