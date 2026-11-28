import { beforeEach, describe, expect, it, vi } from "vitest";
import type { LlmReminderAction, PublicEmployee } from "@workee/shared";

const {
  reminderFindMany,
  reminderUpdate,
  reminderCreate,
  itemFindUnique,
  itemUpdate,
} = vi.hoisted(() => ({
  reminderFindMany: vi.fn(),
  reminderUpdate: vi.fn(),
  reminderCreate: vi.fn(),
  itemFindUnique: vi.fn(),
  itemUpdate: vi.fn(),
}));

vi.mock("../src/database/prisma.js", () => ({
  prisma: {
    reminder: { findMany: reminderFindMany, update: reminderUpdate, create: reminderCreate },
    employeeListItem: { findUnique: itemFindUnique, update: itemUpdate },
  },
}));
vi.mock("../src/services/audit.service.js", () => ({ recordAuditEvent: vi.fn() }));
vi.mock("../src/services/reminder-fire.js", () => ({ scheduleSoon: vi.fn() }));

import { Prisma } from "@prisma/client";
import { applyReminders } from "../src/services/reminder.service.js";

const amit: PublicEmployee = {
  id: "amit-1",
  name: "עמית",
  surname: "",
  nickname: "עמית",
  email: null,
  phone: "972500000000",
  kind: "human",
  protected: false,
} as PublicEmployee;

const base: LlmReminderAction = {
  action: "update",
  item: "לשלם ארנונה",
  listType: "tasks",
  date: "",
  time: "",
  repeat: "once",
  ping: [],
  about: [],
  targets: [],
  text: "",
  inSeconds: null,
  everyCount: null,
  everyUnit: null,
  weekdays: null,
  confirmed: false,
  compose: false,
  composeSource: "",
  composeLookbackHours: 0,
          composePlace: "",
  reminderId: "rem-1",
};

const existing = {
  id: "rem-1",
  userId: "u1",
  ownerId: amit.id,
  itemKey: "לשלם ארנונה",
  itemLabel: "לשלם ארנונה",
  listType: "tasks",
  fireAt: new Date("2030-11-01T07:00:00Z"),
  repeat: "1:months",
  recurrence: { freq: "monthly", interval: 1, month_day: 1, time: "09:00" },
  occurrencesFired: 2,
  pingIds: [amit.id],
  messageText: "",
  composeAtFire: false,
  composeSource: "",
  composeLookbackHours: 0,
          composePlace: "",
  status: "active",
  workerItemId: null,
};

async function run(reminder: LlmReminderAction) {
  return applyReminders({
    userId: "u1",
    actor: amit,
    employees: [amit],
    reminders: [reminder],
  });
}

describe("applyReminders recurrence updates", () => {
  beforeEach(() => {
    reminderFindMany.mockReset().mockResolvedValue([existing]);
    reminderUpdate.mockReset().mockImplementation(async ({ data }) => ({ ...existing, ...data }));
    reminderCreate.mockReset();
    itemFindUnique.mockReset();
    itemUpdate.mockReset().mockResolvedValue({});
  });

  it("replaces the rule when the speaker changes the repeat", async () => {
    await run({
      ...base,
      recurrence: { freq: "weekly", interval: 1, weekdays: [1], time: "09:00" },
    });
    const data = reminderUpdate.mock.calls[0][0].data;
    expect(data.recurrence).toEqual({ freq: "weekly", interval: 1, weekdays: [1], time: "09:00" });
    expect(data.repeat).toBe("weekdays:1");
    expect(data.occurrencesFired).toBe(0);
  });

  it("keeps the rule on a text-only update", async () => {
    await run({ ...base, text: "לשלם ארנונה באתר העירייה" });
    const data = reminderUpdate.mock.calls[0][0].data;
    expect(data).not.toHaveProperty("recurrence");
    expect(data.repeat).toBe("1:months");
    expect(data.fireAt).toEqual(existing.fireAt);
  });

  it("refuses a new clock that repeats faster than every 5 minutes or in seconds", async () => {
    const result = await run({
      ...base,
      action: "add",
      item: "לשלוח בוקר טוב",
      reminderId: "",
      recurrence: { freq: "interval", interval: 3, unit: "minutes" },
    });
    expect(result.skipped).toEqual([{ item: "לשלוח בוקר טוב", reason: "too_frequent" }]);
    expect(reminderCreate).not.toHaveBeenCalled();
    const legacy = await run({
      ...base,
      action: "add",
      item: "לשתות מים",
      reminderId: "",
      everyCount: 30,
      everyUnit: "seconds",
    });
    expect(legacy.skipped[0]?.reason).toBe("too_frequent");
    expect(reminderCreate).not.toHaveBeenCalled();
  });

  it("refuses changing an existing clock to under 5 minutes", async () => {
    const result = await run({
      ...base,
      recurrence: { freq: "interval", interval: 2, unit: "minutes" },
    });
    expect(result.skipped[0]?.reason).toBe("too_frequent");
    expect(reminderUpdate).not.toHaveBeenCalled();
  });

  it("freq none stops repeating and keeps the next fire", async () => {
    await run({ ...base, recurrence: null });
    const data = reminderUpdate.mock.calls[0][0].data;
    expect(data.recurrence).toBe(Prisma.DbNull);
    expect(data.repeat).toBe("once");
    expect(data.fireAt).toEqual(existing.fireAt);
  });

  it("cadence update preserving compose_condition sets hasComposeCondition on saved", async () => {
    const watchExisting = {
      ...existing,
      itemKey: "משוב יואב",
      itemLabel: "משוב יואב",
      repeat: "1:hours",
      recurrence: { freq: "interval", interval: 2, unit: "hours" },
      composeAtFire: true,
      composeSource: "mashov",
      composePlace: "יואב",
      composeCondition: { type: "mashov_new" },
      watchOnce: false,
      pingIds: [amit.id],
    };
    reminderFindMany.mockResolvedValue([watchExisting]);
    reminderUpdate.mockImplementation(async ({ data }) => ({
      ...watchExisting,
      ...data,
    }));
    const result = await run({
      ...base,
      item: "משוב יואב",
      compose: true,
      composeSource: "mashov",
      composePlace: "יואב",
      // Cadence-only ACTION: omit composeCondition; apply keeps existing.
      everyCount: 1,
      everyUnit: "hours",
      recurrence: { freq: "interval", interval: 1, unit: "hours" },
    });
    expect(result.saved).toHaveLength(1);
    expect(result.saved[0]?.hasComposeCondition).toBe(true);
  });

  it("ordinary reminder save omits hasComposeCondition", async () => {
    const result = await run({ ...base, text: "לשלם באתר" });
    expect(result.saved).toHaveLength(1);
    expect(result.saved[0]?.hasComposeCondition).toBeUndefined();
  });

  it("Reminder→Task: applyReminders update without workerItemId does not mutate speaker task", async () => {
    itemFindUnique.mockImplementation(
      async (args: { where: Record<string, unknown> }) => {
        if (args.where.reminderId === "rem-1") {
          return {
            id: "speaker-task-1",
            itemKey: "לשלם ארנונה",
            deletedAt: null,
            data: {
              "שם משימה": "לשלם ארנונה",
              "תאריך לביצוע": "2030-11-01",
              "שעה לביצוע": "09:00",
            },
          };
        }
        return null;
      },
    );
    const result = await run({
      ...base,
      recurrence: { freq: "weekly", interval: 1, weekdays: [1], time: "10:00" },
    });
    expect(result.saved).toHaveLength(1);
    expect(itemUpdate).not.toHaveBeenCalled();
    expect(itemFindUnique).not.toHaveBeenCalledWith(
      expect.objectContaining({ where: { reminderId: "rem-1" } }),
    );
  });

  it("applyReminders update with workerItemId still syncs Lucy worker להזכיר", async () => {
    const withWorker = { ...existing, workerItemId: "lucy-worker-1" };
    reminderFindMany.mockResolvedValue([withWorker]);
    reminderUpdate.mockImplementation(async ({ data }) => ({ ...withWorker, ...data }));
    itemFindUnique.mockResolvedValue({
      id: "lucy-worker-1",
      itemKey: "להזכיר לשלם ארנונה ב־09:00",
      deletedAt: null,
      data: { "שם משימה": "להזכיר לשלם ארנונה ב־09:00" },
      list: { employee: { kind: "digital" } },
    });
    const result = await run({
      ...base,
      recurrence: { freq: "weekly", interval: 1, weekdays: [1], time: "10:00" },
    });
    expect(result.saved).toHaveLength(1);
    expect(itemUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "lucy-worker-1" },
      }),
    );
  });
});
