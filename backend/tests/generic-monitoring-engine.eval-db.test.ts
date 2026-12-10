/**
 * Comprehensive Isolated Integration / eval-db Validation for Lucy's Generic
 * Monitoring Engine, Lifecycle, Notification Semantics, Event-Driven Triggers,
 * Multi-Source Conditions, Time Zones / DST, Delivery Safety & Backward Compat.
 *
 * Runs against approved workee_test (:5436) ONLY — zero prod DB writes,
 * zero real WhatsApp Graph sends.
 *
 *   npm run test:eval-db -- tests/generic-monitoring-engine.eval-db.test.ts
 */
import { randomUUID } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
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

const sendWhatsAppButtons = vi.fn<
  (...args: unknown[]) => Promise<"sent" | "no_session" | "failed">
>(async () => "sent");
const consumeLastWhatsAppProviderMessageId = vi.fn<
  (to: string) => string | null
>(() => `wamid.test.${randomUUID().slice(0, 8)}`);
const loadComposeFacts = vi.fn();
const composeScheduledOutbound = vi.fn(async () => null as string | null);
const fetchFlightEtaWatch = vi.fn();

vi.mock("../src/services/whatsapp-send.js", () => ({
  sendWhatsAppButtons: (...args: unknown[]) => sendWhatsAppButtons(...args),
  consumeLastWhatsAppProviderMessageId: (to: string) =>
    consumeLastWhatsAppProviderMessageId(to),
}));
vi.mock("../src/services/compose-facts.js", () => ({
  loadComposeFacts: (...args: unknown[]) => loadComposeFacts(...args),
}));
vi.mock("../src/services/reminder-compose.js", () => ({
  composeScheduledOutbound: (...args: unknown[]) =>
    composeScheduledOutbound(...args),
}));
vi.mock("../src/services/flights.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../src/services/flights.js")>();
  return {
    ...actual,
    fetchFlightEtaWatch: (...args: unknown[]) => fetchFlightEtaWatch(...args),
  };
});
vi.mock("../src/services/llm-client.js", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("../src/services/llm-client.js")>();
  return {
    ...actual,
    getLlmClient: () => ({
      createConversation: vi.fn(async () => "openai-conv-generic-mon"),
      createResponse: vi.fn(async () => ({ reply: "", raw: {} })),
    }),
    rememberInModelConversation: vi.fn(async () => undefined),
  };
});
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
import { conditionFromReminderJson } from "../src/services/compose-condition.js";
import * as reminderFire from "../src/services/reminder-fire.js";
import {
  fireDueReminders,
  setWebMonitorPollImplForTests,
  triggerExternalMonitoringEvent,
  triggerMonitoringEvent,
} from "../src/services/reminder-fire.js";
import {
  createHarnessAccount,
  destroyHarnessAccount,
  type HarnessAccount,
} from "../src/eval/run-multi-turn.js";
import { applyReminders } from "../src/services/reminder.service.js";
import {
  parseWatchTriggerExecLedger,
  parseWatchTriggerPackage,
} from "../src/services/watch-trigger-actions.service.js";
import { gradeRowsToStructuredFacts } from "../src/services/monitoring-adapters.js";
import { readSatisfiedEventIds } from "../src/services/compose-condition.js";

vi.spyOn(reminderFire, "scheduleSoon").mockImplementation(() => undefined);

const RUN = randomUUID().slice(0, 8);
const PHONE = "972509998877";

let acc: HarnessAccount | null = null;

async function setupUser(timeZone = "Asia/Jerusalem") {
  acc = await createHarnessAccount("טל", { digitalWorker: true });
  await prisma.employee.update({
    where: { id: acc.employeeId },
    data: { phone: PHONE, timeZone },
  });
  return { ...acc, tal: { id: acc.employeeId } };
}

beforeEach(() => {
  sendWhatsAppButtons.mockReset().mockResolvedValue("sent");
  consumeLastWhatsAppProviderMessageId
    .mockReset()
    .mockImplementation(() => `wamid.test.${randomUUID().slice(0, 8)}`);
  loadComposeFacts.mockReset().mockResolvedValue({ facts: null, factsLabel: "" });
  composeScheduledOutbound.mockReset().mockResolvedValue(null);
  fetchFlightEtaWatch.mockReset();
  setWebMonitorPollImplForTests(null);
});

afterEach(async () => {
  setWebMonitorPollImplForTests(null);
  if (acc) {
    await prisma.deliveryAttempt.deleteMany({ where: { userId: acc.userId } });
    await destroyHarnessAccount(acc);
    acc = null;
  }
});

describe("Generic Monitoring Engine — Full Isolated eval-db Integration", () => {
  it("1. One-time web monitoring: quiet 3h poll → T−48h grounded notify → completes done + persists wamid + skips ungrounded compose", async () => {
    const a = await setupUser("Asia/Jerusalem");
    const tPoll = new Date("2026-12-08T12:00:00.000Z");
    const tFire = new Date("2026-12-09T12:00:00.000Z");

    const watch = await prisma.reminder.create({
      data: {
        userId: a.userId,
        ownerId: a.tal.id,
        actorId: a.tal.id,
        itemKey: `wm_once_${RUN}`,
        itemLabel: "המשחק הבא של הפועל פ״ת",
        listType: "tasks",
        fireAt: tPoll,
        repeat: "3:hours",
        recurrence: { freq: "interval", interval: 3, unit: "hours" },
        pingIds: [a.tal.id],
        messageText: "לעדכן על המשחק הבא של הפועל פ״ת יומיים לפניו",
        composeAtFire: true,
        composeSource: "",
        composeCondition: {
          type: "web_monitor",
          intent: "המשחק הבא של הפועל פ״ת",
          canonicalQuery: "הפועל פתח תקווה משחק הבא",
          objectives: [{ id: "t48h", kind: "time_before_event", minutesBefore: 2880 }],
          lifecycle: { mode: "one_time" },
        },
        watchOnce: true,
      },
    });

    // Poll 1: quiet (still >48h before kickoff)
    setWebMonitorPollImplForTests(async () => ({
      notify: { shouldNotify: false, fingerprint: "", reason: "no_match" },
      monitorState: {
        version: 1,
        items: {},
        nextPrecise: {
          itemId: "item-m1",
          objectiveId: "t48h",
          minutesBefore: 2880,
          fireAtIso: tFire.toISOString(),
          eventAtIso: "2026-12-11T12:00:00.000Z",
        },
      },
      discoveryUsed: true,
      boundPageUsed: false,
      itemsFound: 1,
      itemsMatched: 1,
      nextPrecise: {
        itemId: "item-m1",
        objectiveId: "t48h",
        minutesBefore: 2880,
        fireAtIso: tFire.toISOString(),
        eventAtIso: "2026-12-11T12:00:00.000Z",
      },
    }));

    await fireDueReminders(tPoll);
    expect(sendWhatsAppButtons).toHaveBeenCalledTimes(0);
    const afterQuiet = await prisma.reminder.findUniqueOrThrow({ where: { id: watch.id } });
    expect(afterQuiet.status).toBe("active");
    expect(afterQuiet.sentAt).toBeNull();
    expect(afterQuiet.fireAt.toISOString()).toBe("2026-12-08T15:00:00.000Z"); // min(3h discovery, T-48h)

    // Move to T−48h fire
    await prisma.reminder.update({ where: { id: watch.id }, data: { fireAt: tFire } });
    setWebMonitorPollImplForTests(async () => ({
      notify: {
        shouldNotify: true,
        fingerprint: "wm:item-m1:t48h:pre:2880",
        bodyHe: "תזכורת לפני אירוע: הפועל פתח תקווה נגד עירוני טבריה — 2026-12-11 14:00",
        phase: "t48h:pre:2880",
        reason: "precise",
        item: {
          itemId: "item-m1",
          title: "הפועל פתח תקווה נגד עירוני טבריה",
          sourceUrls: ["https://hapoelpt.com/fixtures"],
          eventAt: "2026-12-11T12:00:00.000Z",
          attributes: { eventAtTimeZone: "Asia/Jerusalem" },
          contentFp: "fp1",
          confidence: 1,
          retrievedAt: tFire.toISOString(),
          verified: true,
          evidenceGrade: "observed",
          provenance: [],
          retrievalOk: true,
        },
      },
      monitorState: { version: 1, items: {}, nextPrecise: null },
      discoveryUsed: false,
      boundPageUsed: true,
      itemsFound: 1,
      itemsMatched: 1,
      nextPrecise: null,
    }));

    await fireDueReminders(tFire);
    expect(sendWhatsAppButtons).toHaveBeenCalledTimes(1);
    const sentText = String(sendWhatsAppButtons.mock.calls[0]?.[1] ?? "");
    expect(sentText).toContain("עירוני טבריה");
    expect(sentText).toContain("2026-12-11 14:00");
    // Ungrounded compose MUST NOT have been called when webMonitorDefaultBody won!
    expect(composeScheduledOutbound).not.toHaveBeenCalled();

    const afterDone = await prisma.reminder.findUniqueOrThrow({ where: { id: watch.id } });
    expect(afterDone.status).toBe("done");
    expect(afterDone.lastComposedText).toBe("");
    expect((afterDone.monitorState as { notificationsSent?: number })?.notificationsSent).toBe(1);

    const attempts = await prisma.deliveryAttempt.findMany({ where: { userId: a.userId } });
    expect(attempts).toHaveLength(1);
    expect(attempts[0]?.status).toBe("accepted");
    expect(attempts[0]?.providerMessageId).toMatch(/^wamid\.test\./);
  });

  it("2. Continuous web monitoring across Match 1 → Match 2 stays active indefinitely with 1 notify per match", async () => {
    const a = await setupUser("Asia/Jerusalem");
    const tM1 = new Date("2026-12-09T12:00:00.000Z");
    const tM2 = new Date("2026-12-16T17:00:00.000Z");

    const watch = await prisma.reminder.create({
      data: {
        userId: a.userId,
        ownerId: a.tal.id,
        actorId: a.tal.id,
        itemKey: `wm_cont_${RUN}`,
        itemLabel: "מעקב קבוע הפועל פ״ת",
        listType: "tasks",
        fireAt: tM1,
        repeat: "3:hours",
        recurrence: { freq: "interval", interval: 3, unit: "hours" },
        pingIds: [a.tal.id],
        messageText: "תעדכני יומיים לפני כל משחק של הפועל פ״ת",
        composeAtFire: true,
        composeSource: "",
        composeCondition: {
          type: "web_monitor",
          intent: "משחקי הפועל פ״ת",
          canonicalQuery: "הפועל פתח תקווה משחקים",
          objectives: [{ id: "t48h", kind: "time_before_event", minutesBefore: 2880 }],
          lifecycle: { mode: "continuous" },
        },
        watchOnce: false,
      },
    });

    // Match 1 fire
    setWebMonitorPollImplForTests(async () => ({
      notify: {
        shouldNotify: true,
        fingerprint: "wm:m1:t48h:pre:2880",
        bodyHe: "תזכורת לפני אירוע: הפועל פ״ת נגד עירוני טבריה — 2026-12-11 14:00",
        phase: "t48h:pre:2880",
        reason: "precise",
      },
      monitorState: { version: 1, items: {}, nextPrecise: null },
      discoveryUsed: false,
      boundPageUsed: true,
      itemsFound: 1,
      itemsMatched: 1,
      nextPrecise: null,
    }));
    await fireDueReminders(tM1);
    const afterM1 = await prisma.reminder.findUniqueOrThrow({ where: { id: watch.id } });
    expect(afterM1.status).toBe("active");
    expect((afterM1.monitorState as { notificationsSent?: number })?.notificationsSent).toBe(1);

    // Match 2 fire next week
    await prisma.reminder.update({ where: { id: watch.id }, data: { fireAt: tM2 } });
    setWebMonitorPollImplForTests(async () => ({
      notify: {
        shouldNotify: true,
        fingerprint: "wm:m2:t48h:pre:2880",
        bodyHe: "תזכורת לפני אירוע: הפועל פ״ת נגד מכבי חיפה — 2026-12-18 19:00",
        phase: "t48h:pre:2880",
        reason: "precise",
      },
      monitorState: { version: 1, items: {}, nextPrecise: null, notificationsSent: 1 },
      discoveryUsed: false,
      boundPageUsed: true,
      itemsFound: 1,
      itemsMatched: 1,
      nextPrecise: null,
    }));
    await fireDueReminders(tM2);
    const afterM2 = await prisma.reminder.findUniqueOrThrow({ where: { id: watch.id } });
    expect(afterM2.status).toBe("active");
    expect((afterM2.monitorState as { notificationsSent?: number })?.notificationsSent).toBe(2);

    const attempts = await prisma.deliveryAttempt.findMany({ where: { userId: a.userId } });
    expect(attempts).toHaveLength(2);
    expect(sendWhatsAppButtons).toHaveBeenCalledTimes(2);
  });

  it("3. Bounded watch (maxNotifications=2 & recurrence.count=2) + edge notifyMode: 5 quiet polls do NOT burn count; completes on 2nd crossing", async () => {
    const a = await setupUser("Asia/Jerusalem");
    const t0 = new Date("2026-12-10T10:00:00.000Z");

    const watch = await prisma.reminder.create({
      data: {
        userId: a.userId,
        ownerId: a.tal.id,
        actorId: a.tal.id,
        itemKey: `mkt_bounded_${RUN}`,
        itemLabel: "מעקב SOLT מוגבל ל־2 התראות",
        listType: "tasks",
        fireAt: t0,
        repeat: "5:minutes",
        recurrence: { freq: "interval", interval: 5, unit: "minutes", count: 2 },
        pingIds: [a.tal.id],
        messageText: "תודיעי כשSOLT מתחת ל־10",
        composeAtFire: true,
        composeSource: "market",
        composePlace: "SOLT",
        composeCondition: {
          type: "market_price",
          op: "lt",
          value: 10,
          lifecycle: { mode: "bounded", maxNotifications: 2 },
          notifyMode: "edge",
        },
        watchOnce: false,
        lastReportSha: "market:above",
      },
    });

    // 5 quiet polls (price 12 → not holding) MUST NOT exhaust count=2!
    loadComposeFacts.mockResolvedValue({
      kind: "market",
      facts: "SOLT 12",
      factsLabel: "Market",
      fixedBody: "SOLT: 12$",
      eval: { marketPrice: 12 },
    });
    for (let i = 0; i < 5; i += 1) {
      const tick = new Date(t0.getTime() + i * 5 * 60_000);
      await prisma.reminder.update({ where: { id: watch.id }, data: { fireAt: tick } });
      await fireDueReminders(tick);
    }
    expect(sendWhatsAppButtons).toHaveBeenCalledTimes(0);
    const afterQuiet = await prisma.reminder.findUniqueOrThrow({ where: { id: watch.id } });
    expect(afterQuiet.status).toBe("active");

    // Crossing #1 (price 9.5) → 1 send, stays active
    loadComposeFacts.mockResolvedValue({
      kind: "market",
      facts: "SOLT 9.5",
      factsLabel: "Market",
      fixedBody: "SOLT ירדה מתחת ל־10 (9.5$)",
      eval: { marketPrice: 9.5 },
    });
    const tCross1 = new Date(t0.getTime() + 30 * 60_000);
    await prisma.reminder.update({ where: { id: watch.id }, data: { fireAt: tCross1 } });
    await fireDueReminders(tCross1);
    expect(sendWhatsAppButtons).toHaveBeenCalledTimes(1);

    // Still holding at 9.2 (edge mode!) → 0 sends!
    loadComposeFacts.mockResolvedValue({
      kind: "market",
      facts: "SOLT 9.2",
      factsLabel: "Market",
      fixedBody: "SOLT: 9.2$",
      eval: { marketPrice: 9.2 },
    });
    const tHold = new Date(t0.getTime() + 35 * 60_000);
    await prisma.reminder.update({ where: { id: watch.id }, data: { fireAt: tHold } });
    await fireDueReminders(tHold);
    expect(sendWhatsAppButtons).toHaveBeenCalledTimes(1);

    // Recovers above 10 → resets edge silently
    loadComposeFacts.mockResolvedValue({
      kind: "market",
      facts: "SOLT 11",
      factsLabel: "Market",
      fixedBody: "SOLT: 11$",
      eval: { marketPrice: 11 },
    });
    const tRecov = new Date(t0.getTime() + 40 * 60_000);
    await prisma.reminder.update({ where: { id: watch.id }, data: { fireAt: tRecov } });
    await fireDueReminders(tRecov);
    expect(sendWhatsAppButtons).toHaveBeenCalledTimes(1);

    // Crossing #2 (price 9.4) → 2nd send → completes bounded watch to status="done"!
    loadComposeFacts.mockResolvedValue({
      kind: "market",
      facts: "SOLT 9.4",
      factsLabel: "Market",
      fixedBody: "SOLT ירדה שוב מתחת ל־10 (9.4$)",
      eval: { marketPrice: 9.4 },
    });
    const tCross2 = new Date(t0.getTime() + 45 * 60_000);
    await prisma.reminder.update({ where: { id: watch.id }, data: { fireAt: tCross2 } });
    await fireDueReminders(tCross2);
    expect(sendWhatsAppButtons).toHaveBeenCalledTimes(2);
    const doneRow = await prisma.reminder.findUniqueOrThrow({ where: { id: watch.id } });
    expect(doneRow.status).toBe("done");
    expect((doneRow.monitorState as { notificationsSent?: number })?.notificationsSent).toBe(2);
  });

  it("4. Backward compatibility: daily weather_rain (level) alerts consecutive rainy days & continuous mashov_new dedupes by fp", async () => {
    const a = await setupUser("Asia/Jerusalem");
    const day1 = new Date("2026-12-10T20:00:00.000Z"); // 22:00 IL
    const day2 = new Date("2026-12-11T20:00:00.000Z"); // 22:00 IL

    const weatherWatch = await prisma.reminder.create({
      data: {
        userId: a.userId,
        ownerId: a.tal.id,
        actorId: a.tal.id,
        itemKey: `wx_compat_${RUN}`,
        itemLabel: "מעקב גשם ערב",
        listType: "tasks",
        fireAt: day1,
        repeat: "1:days",
        recurrence: { freq: "daily", interval: 1, time: "22:00" },
        pingIds: [a.tal.id],
        messageText: "תעדכני ב־22:00 אם מחר גשם",
        composeAtFire: true,
        composeSource: "weather",
        composePlace: "פתח תקווה",
        composeCondition: { type: "weather_rain", dayOffset: 1 },
        watchOnce: false,
        lastReportSha: "weather:wet",
      },
    });

    loadComposeFacts.mockResolvedValue({
      kind: "weather",
      facts: "גשם מחר",
      factsLabel: "Weather",
      fixedBody: "מחר צפוי גשם בפתח תקווה.",
      eval: { weatherIsRain: true },
    });
    await fireDueReminders(day1);
    expect(sendWhatsAppButtons).toHaveBeenCalledTimes(1);

    await prisma.reminder.update({ where: { id: weatherWatch.id }, data: { fireAt: day2 } });
    await fireDueReminders(day2);
    expect(sendWhatsAppButtons).toHaveBeenCalledTimes(2);
    const wxRow = await prisma.reminder.findUniqueOrThrow({ where: { id: weatherWatch.id } });
    expect(wxRow.status).toBe("active");

    // Continuous Mashov watch
    const mashovWatch = await prisma.reminder.create({
      data: {
        userId: a.userId,
        ownerId: a.tal.id,
        actorId: a.tal.id,
        itemKey: `mashov_compat_${RUN}`,
        itemLabel: "מעקב משוב",
        listType: "tasks",
        fireAt: day2,
        repeat: "1:hours",
        recurrence: { freq: "interval", interval: 1, unit: "hours" },
        pingIds: [a.tal.id],
        messageText: "עדכון חדש במשוב",
        composeAtFire: true,
        composeSource: "mashov",
        composePlace: "מאיה",
        composeCondition: { type: "mashov_new" },
        watchOnce: false,
        lastReportSha: "fp-initial",
      },
    });
    // Unchanged → quiet
    loadComposeFacts.mockResolvedValue({
      kind: "mashov",
      facts: "old",
      factsLabel: "Mashov",
      fixedBody: "הודעה ישנה",
      eval: { mashovFingerprint: "fp-initial" },
    });
    await fireDueReminders(day2);
    expect(sendWhatsAppButtons).toHaveBeenCalledTimes(2);
    // New update → sends once and advances SHA
    loadComposeFacts.mockResolvedValue({
      kind: "mashov",
      facts: "new grade",
      factsLabel: "Mashov",
      fixedBody: "ציון חדש במתמטיקה: 98",
      eval: { mashovFingerprint: "fp-new-grade" },
    });
    const hourLater = new Date(day2.getTime() + 3_600_000);
    await prisma.reminder.update({ where: { id: mashovWatch.id }, data: { fireAt: hourLater } });
    await fireDueReminders(hourLater);
    expect(sendWhatsAppButtons).toHaveBeenCalledTimes(3);
    const mRow = await prisma.reminder.findUniqueOrThrow({ where: { id: mashovWatch.id } });
    expect(mRow.status).toBe("active");
    expect(mRow.lastReportSha).toBe("fp-new-grade");
  });

  it("5. Internal Lucy data + event-driven execution WITHOUT polling: task completion triggers immediately & completes one-time watch", async () => {
    const a = await setupUser("Asia/Jerusalem");
    const now = new Date("2026-12-10T10:00:00.000Z");

    const taskList = await prisma.employeeList.create({
      data: { employeeId: a.tal.id, listType: "tasks", name: "" },
    });
    const taskItem = await prisma.employeeListItem.create({
      data: {
        listId: taskList.id,
        itemKey: "דו״ח מס",
        data: { משימה: "דו״ח מס", תאריך: "2026-12-12" },
      },
    });

    const eventWatch = await prisma.reminder.create({
      data: {
        userId: a.userId,
        ownerId: a.tal.id,
        actorId: a.tal.id,
        itemKey: `int_evt_${RUN}`,
        itemLabel: "מעקב השלמת דו״ח מס",
        listType: "tasks",
        fireAt: now, // Even if fireAt <= now, triggerMode:"event" is skipped by periodic poller!
        repeat: "once",
        pingIds: [a.tal.id],
        messageText: "תודיעי כשמשימת דו״ח מס מושלמת",
        composeAtFire: true,
        composeSource: "",
        composeCondition: {
          type: "internal_data",
          domain: "tasks",
          matchKey: "דו״ח מס",
          check: "absent",
          lifecycle: { mode: "one_time" },
          triggerMode: "event",
        },
        watchOnce: true,
        lastReportSha: "internal:idle",
      },
    });

    // Periodic poller MUST skip pure event-driven watches (0 unnecessary polls!)
    const polled = await fireDueReminders(now);
    expect(polled).toBe(0);
    expect(sendWhatsAppButtons).toHaveBeenCalledTimes(0);

    // Complete/soft-delete task + trigger internal monitoring event!
    await prisma.employeeListItem.update({
      where: { id: taskItem.id },
      data: { deletedAt: now },
    });
    const triggered = await triggerMonitoringEvent({
      userId: a.userId,
      domain: "tasks",
      entityId: taskItem.id,
      now,
    });
    expect(triggered).toBe(1);
    expect(sendWhatsAppButtons).toHaveBeenCalledTimes(1);

    const doneWatch = await prisma.reminder.findUniqueOrThrow({ where: { id: eventWatch.id } });
    expect(doneWatch.status).toBe("done");
    expect((doneWatch.monitorState as { lastEventTriggeredAt?: string })?.lastEventTriggeredAt).toBe(
      now.toISOString(),
    );
  });

  it("6. External API one-time (flight_eta) + External webhook trigger (triggerExternalMonitoringEvent)", async () => {
    const a = await setupUser("Asia/Jerusalem");
    const now = new Date("2026-12-10T10:00:00.000Z");

    fetchFlightEtaWatch.mockResolvedValue({
      minutesUntil: 45,
      fingerprint: "flight:LY315:2026-12-10",
      summary: "LY315 מלונדון נוחתת בעוד 45 דקות",
    });

    const flightWatch = await prisma.reminder.create({
      data: {
        userId: a.userId,
        ownerId: a.tal.id,
        actorId: a.tal.id,
        itemKey: `flt_once_${RUN}`,
        itemLabel: "טיסה LY315",
        listType: "tasks",
        fireAt: now,
        repeat: "15:minutes",
        recurrence: { freq: "interval", interval: 15, unit: "minutes" },
        pingIds: [a.tal.id],
        messageText: "תודיעי שעה לפני נחיתת LY315",
        composeAtFire: true,
        composeSource: "",
        composeCondition: {
          type: "flight_eta",
          airport: "TLV",
          direction: "arrivals",
          flight: "LY315",
          airline: "LY",
          city: "London",
          minutesBefore: 60,
          hoursBefore: 0,
          lifecycle: { mode: "one_time" },
        },
        watchOnce: true,
      },
    });

    await fireDueReminders(now);
    expect(sendWhatsAppButtons).toHaveBeenCalledTimes(1);
    const doneFlight = await prisma.reminder.findUniqueOrThrow({ where: { id: flightWatch.id } });
    expect(doneFlight.status).toBe("done");

    // External webhook event-driven watch (no polling!)
    const webhookWatch = await prisma.reminder.create({
      data: {
        userId: a.userId,
        ownerId: a.tal.id,
        actorId: a.tal.id,
        itemKey: `wh_evt_${RUN}`,
        itemLabel: "התראת Webhook",
        listType: "tasks",
        fireAt: new Date(now.getTime() + 86_400_000),
        repeat: "once",
        pingIds: [a.tal.id],
        messageText: "עדכון סטטוס טיסה",
        composeAtFire: true,
        composeSource: "",
        composeCondition: {
          type: "flight_changed",
          airport: "TLV",
          direction: "arrivals",
          flight: "LY001",
          triggerMode: "event",
          lifecycle: { mode: "continuous" },
        },
        watchOnce: false,
        lastReportSha: "fp-on-time",
      },
    });
    await triggerExternalMonitoringEvent({
      userId: a.userId,
      reminderId: webhookWatch.id,
      facts: { flightChangedFingerprint: "fp-delayed-30m" },
      bodyHe: "עדכון בטיסה LY001: עיכוב של 30 דקות (שער B4).",
      now,
    });
    expect(sendWhatsAppButtons).toHaveBeenCalledTimes(2);
    const whRow = await prisma.reminder.findUniqueOrThrow({ where: { id: webhookWatch.id } });
    expect(whRow.status).toBe("active");
    expect(whRow.lastReportSha).toBe("fp-delayed-30m");
  });

  it("7. Multi-source composite watch (Weather API + real Prisma tasks row) fires only when BOTH hold", async () => {
    const a = await setupUser("Asia/Jerusalem");
    const now = new Date("2026-12-10T10:00:00.000Z");

    const taskList = await prisma.employeeList.create({
      data: { employeeId: a.tal.id, listType: "tasks", name: "" },
    });

    const compWatch = await prisma.reminder.create({
      data: {
        userId: a.userId,
        ownerId: a.tal.id,
        actorId: a.tal.id,
        itemKey: `comp_${RUN}`,
        itemLabel: "גשם + סידורים בחוץ",
        listType: "tasks",
        fireAt: now,
        repeat: "1:hours",
        recurrence: { freq: "interval", interval: 1, unit: "hours" },
        pingIds: [a.tal.id],
        messageText: "אם מחר גשם ויש משימת בחוץ תעדכני",
        composeAtFire: true,
        composeSource: "",
        composePlace: "פתח תקווה",
        composeCondition: {
          type: "composite",
          combinator: "and",
          notifyMode: "edge",
          lifecycle: { mode: "continuous" },
          conditions: [
            { type: "weather_rain", dayOffset: 1 },
            { type: "internal_data", domain: "tasks", matchKey: "בחוץ", check: "exists" },
          ],
        },
        watchOnce: false,
        lastReportSha: "composite:idle",
      },
    });

    loadComposeFacts.mockResolvedValue({
      kind: "weather",
      facts: "מחר גשם",
      factsLabel: "Weather",
      fixedBody: "מחר צפוי גשם בפתח תקווה.",
      eval: { weatherIsRain: true },
    });

    // Tick 1: rain=true, outdoor task=absent → 0 sends
    await fireDueReminders(now);
    expect(sendWhatsAppButtons).toHaveBeenCalledTimes(0);

    // Add real Prisma task matching "בחוץ"
    await prisma.employeeListItem.create({
      data: {
        listId: taskList.id,
        itemKey: "סידורים בחוץ",
        data: { משימה: "סידורים בחוץ" },
      },
    });

    // Tick 2: rain=true AND outdoor task=exists → 1 send!
    const t2 = new Date(now.getTime() + 3_600_000);
    await prisma.reminder.update({ where: { id: compWatch.id }, data: { fireAt: t2 } });
    await fireDueReminders(t2);
    expect(sendWhatsAppButtons).toHaveBeenCalledTimes(1);
    const body = String(sendWhatsAppButtons.mock.calls[0]?.[1] ?? "");
    expect(body).toContain("גשם");
    expect(body).toContain("סידורים בחוץ");
  });

  it("8. Time-zone persistence & DST in DB: America/New_York daily 09:00 across spring-forward stays 09:00 NY", async () => {
    const a = await setupUser("America/New_York");
    // 2026-03-07 09:00 EST = 14:00 UTC (day before US spring-forward DST!)
    const mar7Ny = new Date("2026-03-07T14:00:00.000Z");

    const nyWatch = await prisma.reminder.create({
      data: {
        userId: a.userId,
        ownerId: a.tal.id,
        actorId: a.tal.id,
        itemKey: `tz_ny_${RUN}`,
        itemLabel: "NY DST daily weather watch",
        listType: "tasks",
        fireAt: mar7Ny,
        repeat: "1:days",
        recurrence: { freq: "daily", interval: 1, time: "09:00" },
        scheduleTimeZone: "America/New_York",
        wallClockIntent: "explicit",
        pingIds: [a.tal.id],
        messageText: "NY rain check",
        composeAtFire: true,
        composeSource: "weather",
        composePlace: "New York",
        composeCondition: { type: "weather_rain", dayOffset: 0 },
        watchOnce: false,
        lastReportSha: "weather:dry",
      },
    });

    loadComposeFacts.mockResolvedValue({
      kind: "weather",
      facts: "clear",
      factsLabel: "Weather",
      fixedBody: "Clear",
      eval: { weatherIsRain: false },
    });

    await fireDueReminders(mar7Ny);
    const updated = await prisma.reminder.findUniqueOrThrow({ where: { id: nyWatch.id } });
    // Next day 2026-03-08 is EDT (UTC-4), so 09:00 America/New_York = 13:00:00Z (23h UTC later!)
    expect(updated.fireAt.toISOString()).toBe("2026-03-08T13:00:00.000Z");
    expect(updated.scheduleTimeZone).toBe("America/New_York");
  });

  it("9. Delivery failure (no_session defer+retry) & unknown outcome (fail-closed: 0 auto-resend!)", async () => {
    const a = await setupUser("Asia/Jerusalem");
    const t0 = new Date("2026-12-10T10:00:00.000Z");

    const w1 = await prisma.reminder.create({
      data: {
        userId: a.userId,
        ownerId: a.tal.id,
        actorId: a.tal.id,
        itemKey: `deliv_nosess_${RUN}`,
        itemLabel: "בדיקת no_session",
        listType: "tasks",
        fireAt: t0,
        repeat: "1:hours",
        recurrence: { freq: "interval", interval: 1, unit: "hours" },
        pingIds: [a.tal.id],
        messageText: "עדכון",
        composeAtFire: true,
        composeSource: "mashov",
        composeCondition: { type: "mashov_new", lifecycle: { mode: "one_time" } },
        watchOnce: true,
        lastReportSha: "fp-old",
      },
    });
    loadComposeFacts.mockResolvedValue({
      kind: "mashov",
      facts: "new",
      factsLabel: "Mashov",
      fixedBody: "עדכון משוב חדש",
      eval: { mashovFingerprint: "fp-deliv-1" },
    });

    // Tick 1: no_session → defers without completing or advancing SHA
    sendWhatsAppButtons.mockResolvedValueOnce("no_session");
    await fireDueReminders(t0);
    const afterDefer = await prisma.reminder.findUniqueOrThrow({ where: { id: w1.id } });
    expect(afterDefer.status).toBe("active");
    expect(afterDefer.lastReportSha).toBe("fp-old");

    // Tick 2: session opened → succeeds & completes one-time watch!
    sendWhatsAppButtons.mockResolvedValueOnce("sent");
    const tRetry = new Date(t0.getTime() + 60_000);
    await prisma.reminder.update({ where: { id: w1.id }, data: { fireAt: tRetry } });
    await fireDueReminders(tRetry);
    const afterSuccess = await prisma.reminder.findUniqueOrThrow({ where: { id: w1.id } });
    expect(afterSuccess.status).toBe("done");
    expect(afterSuccess.lastReportSha).toBe("fp-deliv-1");

    // Watch 2: Graph throws timeout → DeliveryAttempt marked `unknown` → next tick MUST NOT auto-resend!
    const w2 = await prisma.reminder.create({
      data: {
        userId: a.userId,
        ownerId: a.tal.id,
        actorId: a.tal.id,
        itemKey: `deliv_unk_${RUN}`,
        itemLabel: "בדיקת unknown",
        listType: "tasks",
        fireAt: t0,
        repeat: "1:hours",
        recurrence: { freq: "interval", interval: 1, unit: "hours" },
        pingIds: [a.tal.id],
        messageText: "עדכון",
        composeAtFire: true,
        composeSource: "mashov",
        composeCondition: { type: "mashov_new", lifecycle: { mode: "continuous" } },
        watchOnce: false,
        lastReportSha: "fp-old",
      },
    });
    loadComposeFacts.mockResolvedValue({
      kind: "mashov",
      facts: "new2",
      factsLabel: "Mashov",
      fixedBody: "עדכון משוב 2",
      eval: { mashovFingerprint: "fp-unk-1" },
    });
    sendWhatsAppButtons.mockReset();
    sendWhatsAppButtons.mockRejectedValueOnce(new Error("socket hang up after Graph POST"));
    await fireDueReminders(t0);
    expect(sendWhatsAppButtons).toHaveBeenCalledTimes(1);

    const unkAttempts = await prisma.deliveryAttempt.findMany({
      where: { userId: a.userId, ledgerKey: { contains: w2.id } },
    });
    expect(unkAttempts).toHaveLength(1);
    expect(unkAttempts[0]?.status).toBe("unknown");

    // Replay same fingerprint next hour → fail-closed: ZERO second Graph send!
    const tNext = new Date(t0.getTime() + 3_600_000);
    await prisma.reminder.update({ where: { id: w2.id }, data: { fireAt: tNext } });
    await fireDueReminders(tNext);
    expect(sendWhatsAppButtons).toHaveBeenCalledTimes(1);
  });

  it("10. Bounded `until` expires quietly to status=done WITHOUT stamping fake sentAt", async () => {
    const a = await setupUser("Asia/Jerusalem");
    const pastUntil = new Date("2026-12-11T10:00:00.000Z");

    const bounded = await prisma.reminder.create({
      data: {
        userId: a.userId,
        ownerId: a.tal.id,
        actorId: a.tal.id,
        itemKey: `bnd_until_${RUN}`,
        itemLabel: "מעקב תחום עד 10 בדצמבר",
        listType: "tasks",
        fireAt: pastUntil,
        repeat: "1:hours",
        recurrence: { freq: "interval", interval: 1, unit: "hours", until: "2026-12-10" },
        pingIds: [a.tal.id],
        messageText: "תבדקי גשם עד 10 בדצמבר",
        composeAtFire: true,
        composeSource: "weather",
        composePlace: "פתח תקווה",
        composeCondition: {
          type: "weather_rain",
          dayOffset: 0,
          lifecycle: { mode: "bounded", until: "2026-12-10" },
        },
        watchOnce: false,
        lastReportSha: "weather:dry",
      },
    });
    loadComposeFacts.mockResolvedValue({
      kind: "weather",
      facts: "clear",
      factsLabel: "Weather",
      fixedBody: "Clear",
      eval: { weatherIsRain: false },
    });

    await fireDueReminders(pastUntil);
    expect(sendWhatsAppButtons).toHaveBeenCalledTimes(0);
    const doneRow = await prisma.reminder.findUniqueOrThrow({ where: { id: bounded.id } });
    expect(doneRow.status).toBe("done");
    expect(doneRow.sentAt).toBeNull();
  });

  it("11. Composite multi-source watches preserve independent dayOffset (0, 1, 2) & per-child place/symbol in DB AND route exact params to loadComposeFacts at fire", async () => {
    const a = await setupUser("Asia/Jerusalem");
    const due = new Date("2026-12-10T10:00:00.000Z");

    const tasksList = await prisma.employeeList.create({
      data: {
        employeeId: a.tal.id,
        listType: "tasks",
        name: "",
        columns: ["שם משימה"],
        titleField: "שם משימה",
      },
    });
    await prisma.employeeListItem.create({
      data: {
        listId: tasksList.id,
        itemKey: `outdoor_${RUN}`,
        data: { "שם משימה": "לעבוד בחוץ בגינה" },
        visibleTo: [a.tal.id],
      },
    });

    const compositeWatch = await prisma.reminder.create({
      data: {
        userId: a.userId,
        ownerId: a.tal.id,
        actorId: a.tal.id,
        itemKey: `comp_dates_${RUN}`,
        itemLabel: "מעקב מורכב עם תאריכים יחסיים ומקורות שונים",
        listType: "tasks",
        fireAt: due,
        repeat: "1:hours",
        recurrence: { freq: "interval", interval: 1, unit: "hours" },
        pingIds: [a.tal.id],
        messageText: "מעקב משולב",
        composeAtFire: true,
        composeSource: "",
        composePlace: "",
        composeCondition: {
          type: "composite",
          combinator: "and",
          conditions: [
            { type: "weather_rain", dayOffset: 0, place: "תל אביב" },
            { type: "weather_rain", dayOffset: 1, place: "פתח תקווה" },
            { type: "weather_rain", dayOffset: 2, place: "חיפה" },
            { type: "market_price", op: "lt", value: 250, symbol: "TSLA" },
          ],
          lifecycle: { mode: "one_time", maxNotifications: 1 },
        },
        watchOnce: true,
        lastReportSha: "composite:idle",
      },
    });

    // 1) Verify exact DB JSON round-trip preserves every child field independently
    const persisted = await prisma.reminder.findUniqueOrThrow({
      where: { id: compositeWatch.id },
    });
    const parsed = conditionFromReminderJson(persisted.composeCondition);
    expect(parsed?.type).toBe("composite");
    if (parsed?.type === "composite") {
      expect(parsed.conditions[0]).toEqual({
        type: "weather_rain",
        dayOffset: 0,
        place: "תל אביב",
      });
      expect(parsed.conditions[1]).toEqual({
        type: "weather_rain",
        dayOffset: 1,
        place: "פתח תקווה",
      });
      expect(parsed.conditions[2]).toEqual({
        type: "weather_rain",
        dayOffset: 2,
        place: "חיפה",
      });
      expect(parsed.conditions[3]).toEqual({
        type: "market_price",
        op: "lt",
        value: 250,
        symbol: "TSLA",
      });
    }

    // 2) Verify fire-time loadChildConditionFacts calls loadComposeFacts with exact per-child
    //    composeSource, composePlace, weatherDayOffset, and composeCondition!
    const calls: Array<Record<string, unknown>> = [];
    loadComposeFacts.mockImplementation(async (arg: Record<string, unknown>) => {
      calls.push(arg);
      if (arg.composeSource === "weather") {
        return {
          kind: "weather",
          facts: `rain ${arg.composePlace} offset=${arg.weatherDayOffset}`,
          factsLabel: "Weather",
          fixedBody: `גשם ב${arg.composePlace} (+${arg.weatherDayOffset})`,
          eval: { weatherIsRain: true },
        };
      }
      if (arg.composeSource === "market") {
        return {
          kind: "market",
          facts: "TSLA 240",
          factsLabel: "Market",
          fixedBody: "TSLA: 240 USD",
          eval: { marketPrice: 240 },
        };
      }
      return { kind: "creative", facts: "", factsLabel: "" };
    });

    sendWhatsAppButtons.mockReset();
    sendWhatsAppButtons.mockResolvedValue("sent");

    await fireDueReminders(due);

    // Filter child-condition calls (exclude the top-level composeSource="" call)
    const weatherCalls = calls.filter((c) => c.composeSource === "weather");
    const marketCalls = calls.filter((c) => c.composeSource === "market");
    expect(weatherCalls).toHaveLength(3);
    expect(weatherCalls.map((c) => ({ place: c.composePlace, offset: c.weatherDayOffset }))).toEqual([
      { place: "תל אביב", offset: 0 },
      { place: "פתח תקווה", offset: 1 },
      { place: "חיפה", offset: 2 },
    ]);
    expect(marketCalls).toHaveLength(1);
    expect(marketCalls[0]?.composePlace).toBe("TSLA");
    expect(sendWhatsAppButtons).toHaveBeenCalledTimes(1);

    const after = await prisma.reminder.findUniqueOrThrow({ where: { id: compositeWatch.id } });
    expect(after.status).toBe("done");
  });

  it("12. Mashov mashov_new + on_trigger_actions: new grade fingerprint → notify + task; exactly-once per fp; later distinct fp fires again", async () => {
    const a = await setupUser("Asia/Jerusalem");
    expect(a.digitalEmployeeId).toBeTruthy();
    const now = new Date("2026-12-10T14:00:00.000Z");
    const taskTitle = `חגוג-ציון-יואב-${RUN}`;
    const lucy = await prisma.employee.findUniqueOrThrow({
      where: { id: a.digitalEmployeeId! },
    });

    const applied = await applyReminders({
      userId: a.userId,
      actor: {
        id: a.tal.id,
        name: "טל",
        surname: "",
        nickname: null,
        email: null,
        phone: PHONE,
        kind: "human",
      },
      employees: [
        {
          id: a.tal.id,
          name: "טל",
          surname: "",
          nickname: null,
          email: null,
          phone: PHONE,
          kind: "human",
        },
        {
          id: lucy.id,
          name: lucy.name,
          surname: lucy.surname ?? "",
          nickname: lucy.nickname,
          email: lucy.email,
          phone: lucy.phone,
          kind: "digital",
          protected: lucy.isProtected,
        },
      ],
      reminders: [
        {
          action: "add",
          item: `מעקב ציוני משוב יואב ${RUN}`,
          listType: "tasks",
          date: "",
          time: "",
          repeat: "hourly",
          ping: ["טל"],
          about: [],
          targets: [],
          text: "כשיש ציון חדש במשוב של יואב",
          inSeconds: null,
          everyCount: 1,
          everyUnit: "hours",
          weekdays: null,
          confirmed: false,
          compose: true,
          composeSource: "mashov",
          composeLookbackHours: 0,
          composePlace: "יואב",
          composeAspects: ["grades"],
          composeCondition: {
            type: "mashov_new",
            child: "יואב",
            aspects: ["grades"],
          },
          watchOnce: false,
          onTriggerActions: {
            lists: [
              {
                action: "add",
                listType: "tasks",
                listName: "",
                items: [{ "שם משימה": taskTitle }],
                targets: [],
                mode: "static",
              },
            ],
          },
          reminderId: "",
        },
      ],
    });
    expect(applied.skipped).toEqual([]);
    const row = await prisma.reminder.findFirst({
      where: { userId: a.userId, itemLabel: { contains: RUN } },
    });
    expect(row).toBeTruthy();
    expect(parseWatchTriggerPackage(row!.onTriggerActions)?.actions).toHaveLength(1);

    let taskList = await prisma.employeeList.findFirst({
      where: { employeeId: a.tal.id, listType: "tasks", deletedAt: null },
    });
    if (!taskList) {
      taskList = await prisma.employeeList.create({
        data: { employeeId: a.tal.id, listType: "tasks", name: "" },
      });
    }

    const countTasks = async () => {
      const rows = await prisma.employeeListItem.findMany({
        where: {
          deletedAt: null,
          list: { employeeId: a.tal.id, listType: "tasks", deletedAt: null },
        },
        select: { data: true },
      });
      return rows.filter((r) =>
        JSON.stringify(r.data ?? {}).includes(taskTitle),
      ).length;
    };

    await prisma.reminder.update({
      where: { id: row!.id },
      data: {
        fireAt: now,
        lastReportSha: "fp-mashov-baseline",
        sendStatus: "pending",
        status: "active",
      },
    });

    // Unchanged Mashov body → quiet skip; deferred task must not run.
    loadComposeFacts.mockResolvedValue({
      kind: "mashov",
      facts: "grades unchanged",
      factsLabel: "Mashov",
      fixedBody: "אין ציונים חדשים",
      eval: { mashovFingerprint: "fp-mashov-baseline" },
    });
    await fireDueReminders(now);
    expect(sendWhatsAppButtons).toHaveBeenCalledTimes(0);
    expect(await countTasks()).toBe(0);

    // New grade (simulated API body / fingerprint — no live Mashov call).
    loadComposeFacts.mockResolvedValue({
      kind: "mashov",
      facts: "grade 90",
      factsLabel: "Mashov",
      fixedBody: "ציון חדש במתמטיקה ליואב: 90",
      eval: { mashovFingerprint: "fp-mashov-grade-90" },
    });
    const later = new Date(now.getTime() + 3_600_000);
    await prisma.reminder.update({
      where: { id: row!.id },
      data: { fireAt: later, sendStatus: "pending" },
    });
    await fireDueReminders(later);
    expect(sendWhatsAppButtons).toHaveBeenCalledTimes(1);

    expect(await countTasks()).toBe(1);
    const fired = await prisma.reminder.findUniqueOrThrow({ where: { id: row!.id } });
    const ledger90 = parseWatchTriggerExecLedger(fired.onTriggerExec);
    const fp90 = "fp-mashov-grade-90";
    expect(ledger90.events[fp90]?.notified).toBe(true);
    expect(
      Object.values(ledger90.events[fp90]?.actions ?? {}).every((s) => s.status === "done"),
    ).toBe(true);

    // Re-poll with same fingerprint → no second task (exactly-once per event fp).
    sendWhatsAppButtons.mockClear();
    await prisma.reminder.update({
      where: { id: row!.id },
      data: { fireAt: new Date(later.getTime() + 3_600_000), sendStatus: "pending" },
    });
    await fireDueReminders(new Date(later.getTime() + 3_600_000));
    expect(sendWhatsAppButtons).toHaveBeenCalledTimes(0);
    expect(await countTasks()).toBe(1);

    // Distinct later qualifying grade (new fingerprint) → notify + second deferred add.
    loadComposeFacts.mockResolvedValue({
      kind: "mashov",
      facts: "grade 96",
      factsLabel: "Mashov",
      fixedBody: "ציון חדש באנגלית ליואב: 96",
      eval: { mashovFingerprint: "fp-mashov-grade-96" },
    });
    const later2 = new Date(later.getTime() + 7_200_000);
    await prisma.reminder.update({
      where: { id: row!.id },
      data: { fireAt: later2, sendStatus: "pending" },
    });
    await fireDueReminders(later2);
    expect(sendWhatsAppButtons).toHaveBeenCalledTimes(1);
    // Static deferred title: second fingerprint still notifies but skips duplicate list add.
    expect(await countTasks()).toBe(1);
    const fired96 = await prisma.reminder.findUniqueOrThrow({ where: { id: row!.id } });
    const ledger96 = parseWatchTriggerExecLedger(fired96.onTriggerExec);
    const fp96 = "fp-mashov-grade-96";
    expect(ledger96.events[fp96]?.notified).toBe(true);
    const action96 = Object.values(ledger96.events[fp96]?.actions ?? {})[0]!;
    expect(action96.status).toBe("done");
    expect(action96.resultHint).toBe("skipped_duplicate_title");
  });

  it("13. Structured mashov.grade expr: 90 notifies, same row does not, a later grade is a new event", async () => {
    const a = await setupUser("Asia/Jerusalem");
    const now = new Date("2026-12-10T15:00:00.000Z");
    const row = (
      grade: string,
      date: string,
    ) => ({ subject: "מתמטיקה", grade, date, type: "מבחן" });
    const pack = (rows: Array<{ subject: string; grade: string; date: string; type: string }>) =>
      gradeRowsToStructuredFacts({
        source: "mashov",
        field: "mashov.grade",
        entity: "יואב",
        observedAt: now.toISOString(),
        rows,
      });
    const firstFacts = pack([row("90", "2026-12-01")]);
    const watch = await prisma.reminder.create({
      data: {
        userId: a.userId,
        ownerId: a.tal.id,
        actorId: a.tal.id,
        itemKey: `grade_expr_${RUN}`,
        itemLabel: "סף ציון מתמטיקה",
        listType: "tasks",
        fireAt: now,
        repeat: "1:hours",
        recurrence: { freq: "interval", interval: 1, unit: "hours" },
        pingIds: [a.tal.id],
        messageText: "כשציון מתמטיקה של יואב מעל 84",
        composeAtFire: true,
        composeSource: "mashov",
        composePlace: "יואב",
        composeCondition: {
          type: "expr",
          compare: "gt",
          left: { field: "mashov.grade", entity: "יואב", qualifier: "מתמטיקה" },
          right: { const: 84 },
        },
        watchOnce: false,
        lastReportSha: "",
      },
    });
    loadComposeFacts.mockResolvedValue({
      kind: "mashov",
      facts: "fixture",
      factsLabel: "Mashov",
      fixedBody: "מתמטיקה 90",
      eval: { mashovFingerprint: "fp-body", structuredFacts: firstFacts },
    });
    await fireDueReminders(now);
    expect(sendWhatsAppButtons).toHaveBeenCalledTimes(1);
    const afterFirst = await prisma.reminder.findUniqueOrThrow({ where: { id: watch.id } });
    expect(readSatisfiedEventIds(afterFirst.monitorState)).toEqual([
      firstFacts[0]!.eventId,
    ]);

    sendWhatsAppButtons.mockClear();
    await prisma.reminder.update({
      where: { id: watch.id },
      data: { fireAt: new Date(now.getTime() + 3_600_000), sendStatus: "pending", status: "active" },
    });
    await fireDueReminders(new Date(now.getTime() + 3_600_000));
    expect(sendWhatsAppButtons).toHaveBeenCalledTimes(0);

    const secondFacts = pack([row("90", "2026-12-01"), row("96", "2026-12-08")]);
    loadComposeFacts.mockResolvedValue({
      kind: "mashov",
      facts: "fixture",
      factsLabel: "Mashov",
      fixedBody: "מתמטיקה 90 וגם 96",
      eval: { mashovFingerprint: "fp-body-2", structuredFacts: secondFacts },
    });
    const later = new Date(now.getTime() + 7_200_000);
    await prisma.reminder.update({
      where: { id: watch.id },
      data: { fireAt: later, sendStatus: "pending", status: "active" },
    });
    await fireDueReminders(later);
    expect(sendWhatsAppButtons).toHaveBeenCalledTimes(1);
    const afterSecond = await prisma.reminder.findUniqueOrThrow({ where: { id: watch.id } });
    expect(readSatisfiedEventIds(afterSecond.monitorState).sort()).toEqual(
      secondFacts.map((fact) => fact.eventId).sort(),
    );
  });

  it("14. Two qualifying mashov.grade events notify separately; a fixed title stays one task", async () => {
    const a = await setupUser("Asia/Jerusalem");
    const now = new Date("2026-12-10T16:00:00.000Z");
    const taskTitle = `לחגוג ציון ${RUN}`;
    const rowOf = (grade: string, date: string) => ({
      subject: "מתמטיקה",
      grade,
      date,
      type: "מבחן",
    });
    const pack = (rows: Array<{ subject: string; grade: string; date: string; type: string }>) =>
      gradeRowsToStructuredFacts({
        source: "mashov",
        field: "mashov.grade",
        entity: "יואב",
        observedAt: now.toISOString(),
        rows,
      });
    await applyReminders({
      userId: a.userId,
      actor: {
        id: a.tal.id,
        name: "טל",
        surname: "",
        nickname: null,
        email: null,
        phone: PHONE,
        kind: "human",
      },
      employees: [
        {
          id: a.tal.id,
          name: "טל",
          surname: "",
          nickname: null,
          email: null,
          phone: PHONE,
          kind: "human",
        },
      ],
      reminders: [
        {
          action: "add",
          item: `סף ציון ומשימה ${RUN}`,
          listType: "tasks",
          date: "",
          time: "",
          repeat: "hourly",
          ping: ["טל"],
          about: [],
          targets: [],
          text: "כשציון מתמטיקה של יואב מעל 84",
          inSeconds: null,
          everyCount: 1,
          everyUnit: "hours",
          weekdays: null,
          confirmed: false,
          compose: true,
          composeSource: "mashov",
          composeLookbackHours: 0,
          composePlace: "יואב",
          composeCondition: {
            type: "expr",
            compare: "gt",
            notifyMode: "edge",
            left: { field: "mashov.grade", entity: "יואב", qualifier: "מתמטיקה" },
            right: { const: 84 },
          },
          watchOnce: false,
          onTriggerActions: {
            lists: [
              {
                action: "add",
                listType: "tasks",
                listName: "",
                items: [{ "שם משימה": taskTitle }],
                targets: [],
                mode: "static",
              },
            ],
          },
          reminderId: "",
        },
      ],
    });
    const watch = await prisma.reminder.findFirst({
      where: { userId: a.userId, itemLabel: { contains: `סף ציון ומשימה ${RUN}` } },
    });
    expect(watch).toBeTruthy();
    let taskList = await prisma.employeeList.findFirst({
      where: { employeeId: a.tal.id, listType: "tasks", deletedAt: null },
    });
    if (!taskList) {
      taskList = await prisma.employeeList.create({
        data: { employeeId: a.tal.id, listType: "tasks", name: "" },
      });
    }
    const countTasks = async () => {
      const rows = await prisma.employeeListItem.findMany({
        where: {
          deletedAt: null,
          list: { employeeId: a.tal.id, listType: "tasks", deletedAt: null },
        },
        select: { data: true },
      });
      return rows.filter((r) => JSON.stringify(r.data ?? {}).includes(taskTitle)).length;
    };
    const firstFacts = pack([rowOf("90", "2026-12-01")]);
    loadComposeFacts.mockResolvedValue({
      kind: "mashov",
      facts: "fixture",
      factsLabel: "Mashov",
      fixedBody: "מתמטיקה 90",
      eval: { mashovFingerprint: "fp-body-a", structuredFacts: firstFacts },
    });
    await prisma.reminder.update({
      where: { id: watch!.id },
      data: { fireAt: now, sendStatus: "pending", status: "active", lastReportSha: "" },
    });
    await fireDueReminders(now);
    expect(sendWhatsAppButtons).toHaveBeenCalledTimes(1);
    expect(await countTasks()).toBe(1);
    const afterFirst = await prisma.reminder.findUniqueOrThrow({ where: { id: watch!.id } });
    const ledgerA = parseWatchTriggerExecLedger(afterFirst.onTriggerExec);
    const fpA = firstFacts[0]!.eventId.slice(0, 64);
    expect(ledgerA.events[fpA]?.notified).toBe(true);
    expect(Object.values(ledgerA.events[fpA]?.actions ?? {})[0]?.status).toBe("done");
    expect(Object.values(ledgerA.events[fpA]?.actions ?? {})[0]?.resultHint).toBe("mutated");

    const secondFacts = pack([rowOf("90", "2026-12-01"), rowOf("96", "2026-12-08")]);
    loadComposeFacts.mockResolvedValue({
      kind: "mashov",
      facts: "fixture",
      factsLabel: "Mashov",
      fixedBody: "מתמטיקה 90 וגם 96",
      eval: { mashovFingerprint: "fp-body-b", structuredFacts: secondFacts },
    });
    sendWhatsAppButtons.mockClear();
    const later = new Date(now.getTime() + 3_600_000);
    await prisma.reminder.update({
      where: { id: watch!.id },
      data: { fireAt: later, sendStatus: "pending", status: "active" },
    });
    await fireDueReminders(later);
    expect(sendWhatsAppButtons).toHaveBeenCalledTimes(1);
    expect(await countTasks()).toBe(1);
    const afterSecond = await prisma.reminder.findUniqueOrThrow({ where: { id: watch!.id } });
    const ledgerB = parseWatchTriggerExecLedger(afterSecond.onTriggerExec);
    const fpB = secondFacts[1]!.eventId.slice(0, 64);
    expect(fpB).not.toBe(fpA);
    expect(ledgerB.events[fpB]?.notified).toBe(true);
    expect(Object.values(ledgerB.events[fpB]?.actions ?? {})[0]?.status).toBe("done");
    expect(Object.values(ledgerB.events[fpB]?.actions ?? {})[0]?.resultHint).toBe(
      "skipped_duplicate_title",
    );
  });
});
