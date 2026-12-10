import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  reminderUpdate,
  reminderUpdateMany,
  reminderDelete,
  reminderFindUnique,
  itemUpdateMany,
  itemUpdate,
  itemFindMany,
} = vi.hoisted(() => ({
  reminderUpdate: vi.fn(),
  reminderUpdateMany: vi.fn(),
  reminderDelete: vi.fn(),
  reminderFindUnique: vi.fn(),
  itemUpdateMany: vi.fn(),
  itemUpdate: vi.fn(),
  itemFindMany: vi.fn(),
}));

vi.mock("../src/database/prisma.js", () => ({
  prisma: {
    reminder: {
      update: reminderUpdate,
      updateMany: reminderUpdateMany,
      delete: reminderDelete,
      findUnique: reminderFindUnique,
    },
    employeeListItem: {
      updateMany: itemUpdateMany,
      update: itemUpdate,
      findMany: itemFindMany,
    },
  },
}));

vi.mock("../src/config/env.js", () => ({
  getEnv: () => ({ NODE_ENV: "test" }),
}));

vi.mock("../src/services/audit.service.js", () => ({
  recordAuditEvent: vi.fn(),
}));

const { continueJobAfterNudge, activateScheduledJob } = vi.hoisted(() => ({
  continueJobAfterNudge: vi.fn(),
  activateScheduledJob: vi.fn(),
}));

vi.mock("../src/services/jobs.service.js", () => ({
  continueJobAfterNudge,
  activateScheduledJob,
}));

import {
  claimDueReminder,
  ONE_SHOT_DELIVERY_RETRY_MS,
  resolveComposeFireOutbound,
  settleFiredReminder,
} from "../src/services/reminder-fire.js";

describe("claimDueReminder", () => {
  beforeEach(() => {
    reminderUpdateMany.mockReset();
  });

  it("claims a due active row by parking fireAt", async () => {
    reminderUpdateMany.mockResolvedValue({ count: 1 });
    const now = new Date("2026-10-01T22:00:00.000Z");
    await expect(claimDueReminder("clock-1", now)).resolves.toBe(true);
    expect(reminderUpdateMany).toHaveBeenCalledWith({
      where: {
        id: "clock-1",
        status: "active",
        fireAt: { lte: now },
      },
      data: {
        fireAt: new Date(now.getTime() + 120_000),
      },
    });
  });

  it("returns false when another worker already claimed the row", async () => {
    reminderUpdateMany.mockResolvedValue({ count: 0 });
    await expect(
      claimDueReminder("clock-1", new Date("2026-10-01T22:00:00.000Z")),
    ).resolves.toBe(false);
  });
});

describe("settleFiredReminder", () => {
  beforeEach(() => {
    reminderUpdate.mockReset();
    reminderDelete.mockReset();
    reminderFindUnique.mockReset().mockResolvedValue({ workerItemId: "task-1" });
    itemUpdateMany.mockReset().mockResolvedValue({ count: 1 });
    itemUpdate.mockReset().mockResolvedValue({});
    itemFindMany.mockReset().mockResolvedValue([]);
    activateScheduledJob.mockReset().mockResolvedValue(false);
    continueJobAfterNudge.mockReset();
  });

  it("forceDone soft-deletes the worker task even when only linked via reminderId", async () => {
    reminderFindUnique.mockResolvedValue({ workerItemId: null });
    itemFindMany.mockResolvedValue([{ id: "orphan-task" }]);
    const now = new Date("2026-09-28T00:03:00.000Z");
    await settleFiredReminder(
      {
        id: "clock-1",
        fireAt: new Date("2026-09-28T00:00:00.000Z"),
        repeat: "5:minutes",
        recurrence: { freq: "interval", interval: 5, unit: "minutes" },
      },
      now,
      "sent",
      { forceDone: true },
    );
    expect(itemUpdate).toHaveBeenCalledWith({
      where: { id: "orphan-task" },
      data: { deletedAt: expect.any(Date), reminderId: null },
    });
    expect(reminderUpdate).toHaveBeenCalledWith({
      where: { id: "clock-1" },
      data: expect.objectContaining({ status: "done", workerItemId: null }),
    });
  });

  it("keeps a failed one-shot active and schedules a retry without detaching the task", async () => {
    const now = new Date("2026-09-28T00:03:00.000Z");
    await settleFiredReminder(
      {
        id: "clock-1",
        fireAt: new Date("2026-09-28T00:00:00.000Z"),
        repeat: "once",
        occurrencesFired: 0,
      },
      now,
      "failed",
      { retryWhenFailed: true },
    );
    expect(reminderUpdate).toHaveBeenCalledWith({
      where: { id: "clock-1" },
      data: {
        status: "active",
        sendStatus: "failed",
        sentAt: null,
        fireAt: new Date(now.getTime() + ONE_SHOT_DELIVERY_RETRY_MS),
        occurrencesFired: 1,
      },
    });
    expect(itemUpdate).not.toHaveBeenCalled();
    expect(itemUpdateMany).not.toHaveBeenCalled();
  });

  it("backs off a failed one-shot after the short retries are used", async () => {
    const now = new Date("2026-09-28T00:03:00.000Z");
    await settleFiredReminder(
      {
        id: "clock-1",
        fireAt: new Date("2026-09-28T00:00:00.000Z"),
        repeat: "once",
        occurrencesFired: 6,
      },
      now,
      "failed",
      { retryWhenFailed: true },
    );
    expect(reminderUpdate).toHaveBeenCalledWith({
      where: { id: "clock-1" },
      data: expect.objectContaining({
        status: "active",
        sendStatus: "failed",
        occurrencesFired: 7,
        fireAt: new Date(now.getTime() + 6 * 60 * 60 * 1000),
      }),
    });
    expect(itemUpdate).not.toHaveBeenCalled();
  });

  it("still closes a one-shot when a compose failure does not ask for a retry", async () => {
    const now = new Date("2026-09-28T00:03:00.000Z");
    await settleFiredReminder(
      {
        id: "clock-1",
        fireAt: new Date("2026-09-28T00:00:00.000Z"),
        repeat: "once",
      },
      now,
      "failed",
    );
    expect(reminderUpdate).toHaveBeenCalledWith({
      where: { id: "clock-1" },
      data: expect.objectContaining({
        status: "done",
        sendStatus: "failed",
        sentAt: null,
        workerItemId: null,
      }),
    });
  });

  it("marks a one-shot clock done with sent_at and detaches the worker task", async () => {
    const now = new Date("2026-09-28T00:03:00.000Z");
    await settleFiredReminder(
      {
        id: "clock-1",
        fireAt: new Date("2026-09-28T00:00:00.000Z"),
        repeat: "once",
      },
      now,
      "sent",
    );

    expect(reminderDelete).not.toHaveBeenCalled();
    expect(reminderUpdate).toHaveBeenCalledWith({
      where: { id: "clock-1" },
      data: {
        status: "done",
        sendStatus: "sent",
        sentAt: now,
        workerItemId: null,
      },
    });
    expect(itemUpdateMany).toHaveBeenCalledWith({
      where: { reminderId: "clock-1" },
      data: { reminderId: null },
    });
    expect(itemUpdateMany).toHaveBeenCalledWith({
      where: { linkedReminderId: "clock-1", deletedAt: null },
      data: { linkedReminderId: null },
    });
    expect(itemUpdate).toHaveBeenCalledWith({
      where: { id: "task-1" },
      data: { deletedAt: expect.any(Date), reminderId: null },
    });
  });

  it("advances a recurring clock by its rule and counts the fire", async () => {
    // Thu 2026-10-08 19:00 Jerusalem.
    const fired = new Date("2026-10-08T16:00:00.000Z");
    await settleFiredReminder(
      {
        id: "clock-1",
        fireAt: fired,
        repeat: "weekdays:2,4",
        recurrence: { freq: "weekly", interval: 1, weekdays: [2, 4], time: "19:00" },
        occurrencesFired: 0,
      },
      new Date(fired.getTime() + 60_000),
      "sent",
    );
    expect(reminderUpdate).toHaveBeenCalledWith({
      where: { id: "clock-1" },
      data: {
        fireAt: new Date("2026-10-13T16:00:00.000Z"),
        sendStatus: "sent",
        sentAt: expect.any(Date),
        occurrencesFired: 1,
      },
    });
  });

  it("finishes a recurring clock when count is reached", async () => {
    const fired = new Date("2026-10-28T06:00:00.000Z");
    await settleFiredReminder(
      {
        id: "clock-1",
        fireAt: fired,
        repeat: "10:days",
        recurrence: { freq: "daily", interval: 10, time: "09:00", count: 3 },
        occurrencesFired: 2,
      },
      new Date(fired.getTime() + 60_000),
      "sent",
    );
    expect(reminderUpdate).toHaveBeenCalledWith({
      where: { id: "clock-1" },
      data: expect.objectContaining({ status: "done", occurrencesFired: 3 }),
    });
  });

  it("hands a fired job nudge to the job so it is freed and its follow-ups continue", async () => {
    continueJobAfterNudge.mockReset();
    const nudge = {
      kind: "nudge",
      askerId: "amit",
      askerName: "עמית",
      subjectId: "eran",
      subjectName: "ערן",
      ask: "מה שלומך?",
      state: "open",
      createdAt: "2026-09-28T00:00:00.000Z",
      jobItemId: "job-1",
      auto: true,
    };
    itemUpdate.mockResolvedValue({ id: "task-1", data: { __job: nudge } });
    const now = new Date("2026-09-28T00:03:00.000Z");
    await settleFiredReminder(
      {
        id: "clock-1",
        fireAt: new Date("2026-09-28T00:00:00.000Z"),
        repeat: "once",
        userId: "u1",
      },
      now,
      "sent",
    );
    expect(continueJobAfterNudge).toHaveBeenCalledWith({
      userId: "u1",
      nudgeItemId: "task-1",
      nudge: expect.objectContaining({ kind: "nudge", jobItemId: "job-1", auto: true }),
      now,
    });
  });

  it("does not touch jobs when a plain worker task fires", async () => {
    continueJobAfterNudge.mockReset();
    await settleFiredReminder(
      {
        id: "clock-1",
        fireAt: new Date("2026-09-28T00:00:00.000Z"),
        repeat: "once",
        userId: "u1",
      },
      new Date("2026-09-28T00:03:00.000Z"),
      "sent",
    );
    expect(continueJobAfterNudge).not.toHaveBeenCalled();
  });

  it("keeps a repeating clock", async () => {
    reminderUpdate.mockResolvedValue({});
    await settleFiredReminder(
      {
        id: "clock-2",
        fireAt: new Date("2026-09-28T00:00:00.000Z"),
        repeat: "1:days",
      },
      new Date("2026-09-28T00:00:00.000Z"),
      "sent",
    );

    expect(reminderDelete).not.toHaveBeenCalled();
    expect(reminderUpdate).toHaveBeenCalled();
    expect(itemUpdate).not.toHaveBeenCalled();
  });

  it("activates a deferred job and keeps the worker task on one-shot fire", async () => {
    activateScheduledJob.mockResolvedValue(true);
    const now = new Date("2026-09-28T00:03:00.000Z");
    await settleFiredReminder(
      {
        id: "clock-1",
        fireAt: new Date("2026-09-28T00:00:00.000Z"),
        repeat: "once",
        userId: "u1",
      },
      now,
      "sent",
    );
    expect(activateScheduledJob).toHaveBeenCalledWith({
      userId: "u1",
      workerItemId: "task-1",
      now,
    });
    expect(itemUpdate).not.toHaveBeenCalled();
    expect(reminderUpdate).toHaveBeenCalledWith({
      where: { id: "clock-1" },
      data: {
        status: "done",
        sendStatus: "sent",
        sentAt: now,
        workerItemId: null,
      },
    });
  });

  it("activates a deferred job when a recurring schedule clock advances", async () => {
    activateScheduledJob.mockResolvedValue(true);
    const fired = new Date("2026-10-08T16:00:00.000Z");
    await settleFiredReminder(
      {
        id: "clock-1",
        fireAt: fired,
        repeat: "weekdays:1",
        recurrence: { freq: "weekly", interval: 1, weekdays: [1], time: "14:00" },
        occurrencesFired: 0,
        userId: "u1",
      },
      new Date(fired.getTime() + 60_000),
      "sent",
    );
    expect(activateScheduledJob).toHaveBeenCalledWith({
      userId: "u1",
      workerItemId: "task-1",
      now: expect.any(Date),
    });
    expect(itemUpdate).not.toHaveBeenCalled();
  });

  it("quietPoll advances the next check without stamping sendStatus/sentAt", async () => {
    const fired = new Date("2026-12-04T11:54:00.000Z");
    const now = new Date("2026-12-04T11:54:30.000Z");
    const next = new Date("2026-12-04T14:54:00.000Z");
    await settleFiredReminder(
      {
        id: "uwm-clock",
        fireAt: fired,
        repeat: "3:hours",
        recurrence: { freq: "interval", interval: 3, unit: "hours" },
        occurrencesFired: 67,
      },
      now,
      "sent",
      { quietPoll: true, nextFireAtOverride: next },
    );
    expect(reminderUpdate).toHaveBeenCalledWith({
      where: { id: "uwm-clock" },
      data: {
        fireAt: next,
        occurrencesFired: 68,
      },
    });
    const data = reminderUpdate.mock.calls[0]![0].data as Record<string, unknown>;
    expect(data).not.toHaveProperty("sendStatus");
    expect(data).not.toHaveProperty("sentAt");
  });

  it("quietPoll with no next fire keeps active and still omits send stamps", async () => {
    const now = new Date("2026-12-04T12:00:00.000Z");
    await settleFiredReminder(
      {
        id: "uwm-clock",
        fireAt: now,
        repeat: "once",
        occurrencesFired: 0,
      },
      now,
      "sent",
      { quietPoll: true, nextFireAtOverride: null },
    );
    expect(reminderUpdate).toHaveBeenCalledWith({
      where: { id: "uwm-clock" },
      data: {
        status: "active",
      },
    });
    const data = reminderUpdate.mock.calls[0]![0].data as Record<string, unknown>;
    expect(data).not.toHaveProperty("sendStatus");
    expect(data).not.toHaveProperty("sentAt");
  });

  it("genuine notify settle still stamps sendStatus/sentAt on recurrence advance", async () => {
    const fired = new Date("2026-12-04T11:54:00.000Z");
    const now = new Date("2026-12-04T11:54:30.000Z");
    const next = new Date("2026-12-04T14:54:00.000Z");
    await settleFiredReminder(
      {
        id: "uwm-clock",
        fireAt: fired,
        repeat: "3:hours",
        recurrence: { freq: "interval", interval: 3, unit: "hours" },
        occurrencesFired: 1,
      },
      now,
      "sent",
      { nextFireAtOverride: next },
    );
    expect(reminderUpdate).toHaveBeenCalledWith({
      where: { id: "uwm-clock" },
      data: {
        fireAt: next,
        sendStatus: "sent",
        sentAt: now,
        occurrencesFired: 2,
      },
    });
  });
});

describe("resolveComposeFireOutbound", () => {
  it("uses the composed text and marks it for last_composed_text", () => {
    expect(
      resolveComposeFireOutbound({
        brief: "בדיחה על עדות",
        itemLabel: "לקבל בדיחה",
        composed: "למה האשכנזי…",
      }),
    ).toEqual({
      outcome: "send",
      body: "למה האשכנזי…",
      lastComposedToSave: "למה האשכנזי…",
    });
  });

  it("creative clocks fall back to the brief when compose returns null", () => {
    expect(
      resolveComposeFireOutbound({
        brief: "בדיחה חדשה על עדות",
        itemLabel: "לקבל בדיחה",
        composed: null,
        kind: "creative",
      }),
    ).toEqual({
      outcome: "send",
      body: "בדיחה חדשה על עדות",
      lastComposedToSave: null,
    });
  });

  it("fact clocks send truthful fixedBody when LLM compose returns null", () => {
    expect(
      resolveComposeFireOutbound({
        brief: "סכם מזג אוויר",
        itemLabel: "מזג אוויר בוקר",
        composed: null,
        kind: "weather",
        fixedBody: "לא הצלחתי לקבל תחזית עכשיו.",
      }),
    ).toEqual({
      outcome: "send",
      body: "לא הצלחתי לקבל תחזית עכשיו.",
      lastComposedToSave: null,
    });
  });

  it("fact clocks fail closed when LLM compose is empty and there is no fixedBody", () => {
    expect(
      resolveComposeFireOutbound({
        brief: "סכם קומיטים מאז אתמול",
        itemLabel: "דוח מוצר",
        composed: "",
        kind: "git_log",
      }),
    ).toEqual({
      outcome: "fail",
      body: "",
      lastComposedToSave: null,
    });
    expect(
      resolveComposeFireOutbound({
        brief: "מה יש במטלות",
        itemLabel: "סטטוס",
        composed: null,
        kind: "saved_data",
      }).outcome,
    ).toBe("fail");
  });
});
