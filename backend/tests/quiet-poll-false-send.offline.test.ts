/**
 * P0: quiet monitoring poll ≠ user-visible send.
 *
 *   npm test -- tests/quiet-poll-false-send.offline.test.ts
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const { reminderUpdate, reminderFindUnique, claimDeliverySend } = vi.hoisted(
  () => ({
    reminderUpdate: vi.fn(),
    reminderFindUnique: vi.fn(),
    claimDeliverySend: vi.fn(),
  }),
);

vi.mock("../src/database/prisma.js", () => ({
  prisma: {
    reminder: {
      update: reminderUpdate,
      findUnique: reminderFindUnique,
    },
    employeeListItem: {
      updateMany: vi.fn(),
      update: vi.fn(),
      findMany: vi.fn().mockResolvedValue([]),
    },
  },
}));

vi.mock("../src/config/env.js", () => ({
  getEnv: () => ({ NODE_ENV: "test" }),
}));

vi.mock("../src/services/audit.service.js", () => ({
  recordAuditEvent: vi.fn(),
}));

vi.mock("../src/services/jobs.service.js", () => ({
  continueJobAfterNudge: vi.fn(),
  activateScheduledJob: vi.fn().mockResolvedValue(false),
}));

vi.mock("../src/services/delivery-attempt.service.js", async () => {
  const actual = await vi.importActual<
    typeof import("../src/services/delivery-attempt.service.js")
  >("../src/services/delivery-attempt.service.js");
  return {
    ...actual,
    claimDeliverySend,
  };
});

import { settleFiredReminder } from "../src/services/reminder-fire.js";
import { evaluateComposeCondition } from "../src/services/compose-condition.js";
import { toReminderSnapshotRow } from "../src/services/reminder.service.js";

beforeEach(() => {
  reminderUpdate.mockReset();
  reminderFindUnique.mockReset().mockResolvedValue({ workerItemId: null });
  claimDeliverySend.mockReset();
});

describe("quiet poll false-send P0", () => {
  it("compose gate stays skipSend without webMonitor notify facts", () => {
    const gate = evaluateComposeCondition({
      condition: { type: "web_monitor" } as never,
      facts: {},
      lastReportSha: "",
    });
    expect(gate.skipSend).toBe(true);
  });

  it("quietPoll advances cycle, omits sentAt/sendStatus, never claims DeliveryAttempt", async () => {
    const now = new Date("2026-12-04T12:00:00.000Z");
    const next = new Date("2026-12-04T15:00:00.000Z");
    await settleFiredReminder(
      {
        id: "watch-1",
        fireAt: now,
        repeat: "3:hours",
        recurrence: { freq: "interval", interval: 3, unit: "hours" },
        occurrencesFired: 10,
      },
      now,
      "sent",
      { quietPoll: true, nextFireAtOverride: next },
    );
    expect(reminderUpdate).toHaveBeenCalledWith({
      where: { id: "watch-1" },
      data: {
        fireAt: next,
        occurrencesFired: 11,
      },
    });
    const data = reminderUpdate.mock.calls[0]![0].data as Record<
      string,
      unknown
    >;
    expect(data).not.toHaveProperty("sentAt");
    expect(data).not.toHaveProperty("sendStatus");
    expect(claimDeliverySend).not.toHaveBeenCalled();
  });

  it("ESD does not expose pending watch as a sent notification after poll semantics", () => {
    const fireAt = new Date("2026-12-04T15:00:00.000Z");
    const snap = toReminderSnapshotRow(
      {
        id: "watch-1",
        itemLabel: "מעקב",
        listType: "tasks",
        fireAt,
        repeat: "3:hours",
        pingIds: ["tal"],
        ownerId: "tal",
        messageText: "brief",
        status: "active",
        sendStatus: "pending",
        sentAt: null,
        composeCondition: { type: "web_monitor" },
        composeAtFire: true,
      },
      new Map([["tal", "טל"]]),
    );
    expect(snap.sent).toBe(false);
    expect(snap.sent_at).toBeNull();
    expect(snap.notify_status).toBe("pending");
    expect(snap.notify_sent_at).toBeNull();
    expect(snap.next_check_at).toBe(snap.fire_at);
  });

  it("genuine notify settle still records sendStatus/sentAt (DeliveryAttempt path unchanged upstream)", async () => {
    const now = new Date("2026-12-04T12:00:00.000Z");
    const next = new Date("2026-12-04T15:00:00.000Z");
    await settleFiredReminder(
      {
        id: "watch-1",
        fireAt: now,
        repeat: "3:hours",
        recurrence: { freq: "interval", interval: 3, unit: "hours" },
        occurrencesFired: 10,
      },
      now,
      "sent",
      { nextFireAtOverride: next },
    );
    expect(reminderUpdate).toHaveBeenCalledWith({
      where: { id: "watch-1" },
      data: {
        fireAt: next,
        sendStatus: "sent",
        sentAt: now,
        occurrencesFired: 11,
      },
    });
  });
});
