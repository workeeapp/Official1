/**
 * Hybrid A+B — DeliveryAttempt notify/occ ledger + content-watch SHA gate (eval-db).
 *
 * Real Prisma on approved workee_test (:5436). fireDueReminders production body.
 * WhatsApp Graph never called (mocked sendWhatsAppButtons). Mashov/facts mocked.
 *
 * Do not run until explicitly approved:
 *   npm run test:eval-db -- tests/hybrid-ab-delivery-ledger.eval-db.test.ts
 *
 * Patterns: uwm-wave1-send-path.eval-db.test.ts, job-answer-report-lifecycle.eval-db.test.ts
 */
import { randomUUID } from "node:crypto";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import {
  assertApprovedEvalDatabaseUrl,
  evalDatabaseNameFromUrl,
} from "../src/eval/studio-db-guard.js";

assertApprovedEvalDatabaseUrl(process.env.DATABASE_URL);
expect(process.env.WORKEE_EVAL_ENV_LOCKED).toBe("1");
expect(process.env.WORKEE_DISABLE_WHATSAPP_OUTBOUND).toBe("1");
expect(process.env.WORKEE_DISABLE_REMINDER_FIRE).toBe("1");
{
  const u = new URL(process.env.DATABASE_URL!);
  expect(u.hostname).toBe("127.0.0.1");
  expect(u.port).toBe("5436");
  expect(evalDatabaseNameFromUrl(process.env.DATABASE_URL!)).toBe("workee_test");
}

const sendWhatsAppButtons = vi.fn(async () => "sent" as const);
const loadComposeFacts = vi.fn();
const composeScheduledOutbound = vi.fn(async () => null as string | null);

vi.mock("../src/services/whatsapp-send.js", () => ({
  sendWhatsAppButtons: (...args: unknown[]) => sendWhatsAppButtons(...args),
}));
vi.mock("../src/services/compose-facts.js", () => ({
  loadComposeFacts: (...args: unknown[]) => loadComposeFacts(...args),
}));
vi.mock("../src/services/reminder-compose.js", () => ({
  composeScheduledOutbound: (...args: unknown[]) =>
    composeScheduledOutbound(...args),
}));
vi.mock("../src/services/llm-client.js", () => ({
  getLlmClient: () => ({
    createConversation: vi.fn(async () => "openai-conv-hybrid-ab"),
    createResponse: vi.fn(async () => ({ reply: "", raw: {} })),
  }),
  rememberInModelConversation: vi.fn(async () => undefined),
}));
vi.mock("../src/services/chat-events.service.js", () => ({
  publishChatEvent: vi.fn(),
}));
vi.mock("../src/config/env.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../src/config/env.js")>();
  return {
    ...actual,
    getEnv: () => ({
      ...actual.getEnv(),
      NODE_ENV: "development",
      WHATSAPP_ACCESS_TOKEN: "test-token-not-for-graph",
      WHATSAPP_PHONE_NUMBER_ID: "test-phone-id",
    }),
  };
});

import { prisma } from "../src/database/prisma.js";
import {
  buildDeliveryLedgerKey,
  buildReminderFireSourceKey,
} from "../src/services/delivery-attempt.service.js";
import * as reminderFire from "../src/services/reminder-fire.js";
import { fireDueReminders } from "../src/services/reminder-fire.js";
import {
  createHarnessAccount,
  destroyHarnessAccount,
  type HarnessAccount,
} from "../src/eval/run-multi-turn.js";

const RUN = randomUUID().slice(0, 8);
const FP_OLD = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
const FP_NEW = "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";
const DUE = new Date("2026-06-15T10:00:00.000Z");

vi.spyOn(reminderFire, "scheduleSoon").mockImplementation(() => undefined);

describe(`Hybrid A+B delivery ledger (eval-db) ${RUN}`, () => {
  let account: HarnessAccount | null = null;
  let phone = "";
  let lucyId = "";

  beforeAll(() => {
    assertApprovedEvalDatabaseUrl(process.env.DATABASE_URL);
    const u = new URL(process.env.DATABASE_URL!);
    expect(u.port).toBe("5436");
    expect(evalDatabaseNameFromUrl(process.env.DATABASE_URL!)).toBe(
      "workee_test",
    );
  });

  beforeEach(() => {
    sendWhatsAppButtons.mockReset().mockResolvedValue("sent");
    loadComposeFacts.mockReset();
    composeScheduledOutbound.mockReset().mockResolvedValue(null);
    wireMashovFacts(FP_NEW);
  });

  afterEach(async () => {
    if (!account) return;
    const userId = account.userId;
    await prisma.deliveryAttempt
      .deleteMany({ where: { userId } })
      .catch(() => undefined);
    await prisma.auditEvent
      .deleteMany({ where: { userId } })
      .catch(() => undefined);
    await prisma.reminder
      .deleteMany({ where: { userId } })
      .catch(() => undefined);
    await prisma.chatMessage
      .deleteMany({ where: { conversation: { userId } } })
      .catch(() => undefined);
    await prisma.chatConversation
      .deleteMany({ where: { userId } })
      .catch(() => undefined);
    await destroyHarnessAccount(account);
    account = null;
  });

  function wireMashovFacts(fingerprint: string, body = "משוב: ציון חדש") {
    loadComposeFacts.mockResolvedValue({
      kind: "mashov",
      facts: body,
      factsLabel: "Mashov",
      fixedBody: body,
      eval: { mashovFingerprint: fingerprint },
    });
  }

  async function setupAccount(opts?: { withPhone?: boolean }) {
    account = await createHarnessAccount("טל", { digitalWorker: true });
    expect(account.digitalEmployeeId).toBeTruthy();
    lucyId = account.digitalEmployeeId!;
    phone = `+1555${RUN.replace(/\D/g, "").padEnd(7, "0").slice(0, 7)}`;
    if (opts?.withPhone !== false) {
      await prisma.employee.update({
        where: { id: account.employeeId },
        data: { phone },
      });
    }
    return account;
  }

  async function ensureChatConversation() {
    await prisma.chatConversation.create({
      data: {
        userId: account!.userId,
        employeeId: account!.employeeId,
        digitalEmployeeId: lucyId,
        openaiConversationId: `hybrid-ab-${RUN}`,
      },
    });
  }

  async function createMashovWatch(partial?: {
    lastReportSha?: string | null;
    fireAt?: Date;
  }) {
    return prisma.reminder.create({
      data: {
        userId: account!.userId,
        ownerId: account!.employeeId,
        actorId: account!.employeeId,
        itemKey: `hybrid-ab-mashov-${RUN}`,
        itemLabel: `מעקב משוב hybrid ${RUN}`,
        listType: "tasks",
        fireAt: partial?.fireAt ?? DUE,
        repeat: "hourly",
        recurrence: { freq: "interval", interval: 1, unit: "hours" },
        pingIds: [account!.employeeId],
        messageText: "לבדוק משוב",
        status: "active",
        sendStatus: "pending",
        composeAtFire: true,
        composeSource: "mashov",
        composePlace: "מאיה",
        composeCondition: { type: "mashov_new" },
        lastReportSha: partial?.lastReportSha ?? FP_OLD,
        watchOnce: false,
        occurrencesFired: 0,
      },
    });
  }

  async function createPlainOnce(partial?: { fireAt?: Date }) {
    // Match working oneshot eval-db shape (reminder-oneshot-delivery.eval-db.test.ts):
    // scalar ownerId/actorId — do NOT pass lastReportSha: null (column is non-null
    // String @default("")) or recurrence: undefined (omit optional Json entirely).
    return prisma.reminder.create({
      data: {
        userId: account!.userId,
        ownerId: account!.employeeId,
        actorId: account!.employeeId,
        itemKey: `hybrid-ab-plain-${RUN}`,
        itemLabel: `תזכורת רגילה ${RUN}`,
        listType: "tasks",
        fireAt: partial?.fireAt ?? DUE,
        repeat: "once",
        pingIds: [account!.employeeId],
        messageText: "להביא את התיק",
        status: "active",
        sendStatus: "pending",
        composeAtFire: false,
        composeSource: "",
        watchOnce: false,
        occurrencesFired: 0,
      },
    });
  }

  function notifyLedgerKey(reminderId: string, fingerprint: string) {
    return buildDeliveryLedgerKey({
      sourceKey: buildReminderFireSourceKey({
        reminderId,
        notifyFingerprint: fingerprint,
      }),
      destination: phone,
      purpose: "reminder_fire",
    });
  }

  function legacyLedgerKey(reminderId: string) {
    return buildDeliveryLedgerKey({
      sourceKey: `reminder:${reminderId}`,
      destination: phone,
      purpose: "reminder_fire",
    });
  }

  async function attemptsForUser() {
    return prisma.deliveryAttempt.findMany({
      where: { userId: account!.userId, purpose: "reminder_fire" },
      orderBy: { createdAt: "asc" },
    });
  }

  async function rearmForReplay(
    reminderId: string,
    opts?: { lastReportSha?: string | null },
  ) {
    await prisma.reminder.update({
      where: { id: reminderId },
      data: {
        fireAt: DUE,
        status: "active",
        sendStatus: "pending",
        ...(opts && "lastReportSha" in opts
          ? { lastReportSha: opts.lastReportSha }
          : {}),
      },
    });
  }

  /**
   * fireDueReminders selects every active due Reminder on the DB (not user-scoped).
   * READ-ONLY pre-fire guard: fail closed if any other user's due clock would be
   * claimed in the same tick. Does not delete or mutate foreign rows.
   */
  async function assertNoForeignDueReminders(now: Date, harnessUserId: string) {
    const foreign = await prisma.reminder.findMany({
      where: {
        status: "active",
        fireAt: { lte: now },
        userId: { not: harnessUserId },
      },
      select: { id: true, userId: true, fireAt: true, itemLabel: true },
      take: 5,
    });
    expect(
      foreign,
      `Refusing fireDueReminders: ${foreign.length} active due Reminder(s) belong to other users on workee_test (global due-scan). Clear or wait those clocks before Hybrid A+B eval-db.`,
    ).toEqual([]);
  }

  async function fireDueRemindersIsolated(now: Date) {
    expect(account?.userId).toBeTruthy();
    await assertNoForeignDueReminders(now, account!.userId);
    return fireDueReminders(now);
  }

  it("1: new fingerprint creates an independent DeliveryAttempt identity", async () => {
    await setupAccount();
    const row = await createMashovWatch();
    const expectedKey = notifyLedgerKey(row.id, FP_NEW);

    await fireDueRemindersIsolated(new Date(DUE.getTime() + 60_000));

    expect(sendWhatsAppButtons).toHaveBeenCalledTimes(1);
    const attempts = await attemptsForUser();
    expect(attempts).toHaveLength(1);
    expect(attempts[0]!.ledgerKey).toBe(expectedKey);
    expect(attempts[0]!.ledgerKey).toContain(`reminder:${row.id}:notify:${FP_NEW}`);
    expect(attempts[0]!.status).toBe("accepted");
    expect(attempts[0]!.destination).toBe(phone);
    expect(attempts[0]!.purpose).toBe("reminder_fire");

    const after = await prisma.reminder.findUniqueOrThrow({
      where: { id: row.id },
    });
    expect(after.lastReportSha).toBe(FP_NEW);
    // settleFiredReminder stamps notify sendStatus as "sent" after the accepted claim.
    expect(after.sendStatus).toBe("sent");
    expect(after.status).toBe("active");
  });

  it("2: same fingerprint + destination prevents duplicate delivery", async () => {
    await setupAccount();
    const row = await createMashovWatch();
    const expectedKey = notifyLedgerKey(row.id, FP_NEW);

    await fireDueRemindersIsolated(new Date(DUE.getTime() + 60_000));
    expect(sendWhatsAppButtons).toHaveBeenCalledTimes(1);
    expect(
      (await prisma.reminder.findUniqueOrThrow({ where: { id: row.id } }))
        .lastReportSha,
    ).toBe(FP_NEW);

    await rearmForReplay(row.id, { lastReportSha: FP_OLD });
    wireMashovFacts(FP_NEW);
    sendWhatsAppButtons.mockClear();
    await fireDueRemindersIsolated(new Date(DUE.getTime() + 120_000));

    expect(sendWhatsAppButtons).toHaveBeenCalledTimes(0);
    const attempts = await attemptsForUser();
    expect(attempts).toHaveLength(1);
    expect(attempts[0]!.ledgerKey).toBe(expectedKey);
    expect(attempts[0]!.status).toBe("accepted");

    const after = await prisma.reminder.findUniqueOrThrow({
      where: { id: row.id },
    });
    // already_accepted still counts as WA success → SHA may advance again.
    expect(after.lastReportSha).toBe(FP_NEW);
  });

  it("3: legacy unknown key does not block a new fingerprint", async () => {
    await setupAccount();
    const row = await createMashovWatch();
    const legacyKey = legacyLedgerKey(row.id);
    const fpKey = notifyLedgerKey(row.id, FP_NEW);

    await prisma.deliveryAttempt.create({
      data: {
        userId: account!.userId,
        ledgerKey: legacyKey,
        stepKey: `reminder_fire:${phone}`,
        destination: phone,
        purpose: "reminder_fire",
        status: "unknown",
        lastError: "fetch failed",
      },
    });

    await fireDueRemindersIsolated(new Date(DUE.getTime() + 60_000));

    expect(sendWhatsAppButtons).toHaveBeenCalledTimes(1);
    expect(fpKey).not.toBe(legacyKey);

    const legacy = await prisma.deliveryAttempt.findUniqueOrThrow({
      where: { ledgerKey: legacyKey },
    });
    expect(legacy.status).toBe("unknown");
    expect(legacy.userId).toBe(account!.userId);

    const fresh = await prisma.deliveryAttempt.findUniqueOrThrow({
      where: { ledgerKey: fpKey },
    });
    expect(fresh.status).toBe("accepted");
    expect(fresh.userId).toBe(account!.userId);

    const after = await prisma.reminder.findUniqueOrThrow({
      where: { id: row.id },
    });
    expect(after.lastReportSha).toBe(FP_NEW);
  });

  it("4: unknown / in-flight claim does not deliver and does not advance lastReportSha", async () => {
    await setupAccount();
    const unknownRow = await createMashovWatch({
      lastReportSha: FP_OLD,
      fireAt: DUE,
    });
    const sendingRow = await prisma.reminder.create({
      data: {
        userId: account!.userId,
        ownerId: account!.employeeId,
        actorId: account!.employeeId,
        itemKey: `hybrid-ab-mashov-send-${RUN}`,
        itemLabel: `מעקב משוב sending ${RUN}`,
        listType: "tasks",
        fireAt: new Date(DUE.getTime() + 1_000),
        repeat: "hourly",
        recurrence: { freq: "interval", interval: 1, unit: "hours" },
        pingIds: [account!.employeeId],
        messageText: "לבדוק משוב",
        status: "active",
        sendStatus: "pending",
        composeAtFire: true,
        composeSource: "mashov",
        composePlace: "מאיה",
        composeCondition: { type: "mashov_new" },
        lastReportSha: FP_OLD,
        watchOnce: false,
        occurrencesFired: 0,
      },
    });

    const unknownKey = notifyLedgerKey(unknownRow.id, FP_NEW);
    const sendingKey = notifyLedgerKey(sendingRow.id, FP_NEW);

    await prisma.deliveryAttempt.create({
      data: {
        userId: account!.userId,
        ledgerKey: unknownKey,
        stepKey: `reminder_fire:${phone}`,
        destination: phone,
        purpose: "reminder_fire",
        status: "unknown",
        lastError: "timeout",
      },
    });
    await prisma.deliveryAttempt.create({
      data: {
        userId: account!.userId,
        ledgerKey: sendingKey,
        stepKey: `reminder_fire:${phone}`,
        destination: phone,
        purpose: "reminder_fire",
        status: "sending",
        lastError: null,
      },
    });

    await fireDueRemindersIsolated(new Date(DUE.getTime() + 60_000));

    expect(sendWhatsAppButtons).toHaveBeenCalledTimes(0);

    expect(
      (
        await prisma.deliveryAttempt.findUniqueOrThrow({
          where: { ledgerKey: unknownKey },
        })
      ).status,
    ).toBe("unknown");
    expect(
      (
        await prisma.deliveryAttempt.findUniqueOrThrow({
          where: { ledgerKey: sendingKey },
        })
      ).status,
    ).toBe("sending");

    const unknownAfter = await prisma.reminder.findUniqueOrThrow({
      where: { id: unknownRow.id },
    });
    expect(unknownAfter.lastReportSha).toBe(FP_OLD);
    expect(unknownAfter.status).toBe("active");
    expect(unknownAfter.sendStatus).not.toBe("sent");
    expect(unknownAfter.sendStatus).not.toBe("accepted");
    expect(unknownAfter.sentAt).toBeNull();

    const sendingAfter = await prisma.reminder.findUniqueOrThrow({
      where: { id: sendingRow.id },
    });
    expect(sendingAfter.lastReportSha).toBe(FP_OLD);
    expect(sendingAfter.status).toBe("active");
    expect(sendingAfter.sendStatus).not.toBe("sent");
    expect(sendingAfter.sendStatus).not.toBe("accepted");
    expect(sendingAfter.sentAt).toBeNull();
  });

  it("5+6: WA failure freezes SHA; failed claim can retry to accepted + SHA advance", async () => {
    await setupAccount();
    const row = await createMashovWatch();
    const fpKey = notifyLedgerKey(row.id, FP_NEW);

    sendWhatsAppButtons.mockResolvedValueOnce("failed");
    await fireDueRemindersIsolated(new Date(DUE.getTime() + 60_000));

    expect(sendWhatsAppButtons).toHaveBeenCalledTimes(1);
    const afterFail = await prisma.reminder.findUniqueOrThrow({
      where: { id: row.id },
    });
    expect(afterFail.lastReportSha).toBe(FP_OLD);
    expect(afterFail.status).toBe("active");

    const failedAttempt = await prisma.deliveryAttempt.findUniqueOrThrow({
      where: { ledgerKey: fpKey },
    });
    expect(failedAttempt.status).toBe("failed");
    expect(failedAttempt.userId).toBe(account!.userId);

    // Retry under existing failed→reclaim policy with mocked WA success.
    await rearmForReplay(row.id, { lastReportSha: FP_OLD });
    wireMashovFacts(FP_NEW);
    sendWhatsAppButtons.mockReset().mockResolvedValue("sent");
    await fireDueRemindersIsolated(new Date(DUE.getTime() + 180_000));

    expect(sendWhatsAppButtons).toHaveBeenCalledTimes(1);
    const afterOk = await prisma.deliveryAttempt.findUniqueOrThrow({
      where: { ledgerKey: fpKey },
    });
    expect(afterOk.status).toBe("accepted");

    const reminderOk = await prisma.reminder.findUniqueOrThrow({
      where: { id: row.id },
    });
    expect(reminderOk.lastReportSha).toBe(FP_NEW);
    expect(reminderOk.sendStatus).toBe("sent");
  });

  it("7: ordinary non-fingerprint chat-only one-shot still completes successfully", async () => {
    // No employee phone → WA branch skipped; chat mirror alone must complete.
    await setupAccount({ withPhone: false });
    await ensureChatConversation();
    const row = await createPlainOnce();

    await fireDueRemindersIsolated(new Date(DUE.getTime() + 60_000));

    expect(sendWhatsAppButtons).not.toHaveBeenCalled();
    const attempts = await attemptsForUser();
    expect(attempts).toHaveLength(0);

    const after = await prisma.reminder.findUniqueOrThrow({
      where: { id: row.id },
    });
    expect(after.status).toBe("done");
    expect(after.sendStatus).toBe("sent");
    expect(after.sentAt).not.toBeNull();
    // Non-null column defaults to "" when omitted on create; content-watch SHA unused.
    expect(after.lastReportSha).toBe("");

    const messages = await prisma.chatMessage.findMany({
      where: { conversation: { userId: account!.userId } },
    });
    expect(messages.length).toBeGreaterThanOrEqual(1);
  });
});

