import { beforeEach, describe, expect, it, vi } from "vitest";
import { formatJerusalemDateTime } from "@workee/shared";

const { reminderFindFirst, reminderUpdate, itemFindUnique, itemUpdate } = vi.hoisted(
  () => ({
    reminderFindFirst: vi.fn(),
    reminderUpdate: vi.fn(),
    itemFindUnique: vi.fn(),
    itemUpdate: vi.fn(),
  }),
);

vi.mock("../src/database/prisma.js", () => ({
  prisma: {
    reminder: { findFirst: reminderFindFirst, update: reminderUpdate },
    employeeListItem: { findUnique: itemFindUnique, update: itemUpdate },
  },
}));
vi.mock("../src/services/audit.service.js", () => ({ recordAuditEvent: vi.fn() }));
vi.mock("../src/services/reminder-fire.js", () => ({ scheduleSoon: vi.fn() }));

import {
  applyReminderOccurrenceChange,
  reminderRuleSnapshot,
} from "../src/services/reminder.service.js";

// Mon 2026-10-12 01:00 Jerusalem.
const NOW = new Date("2026-10-11T22:00:00.000Z");
const fmt = (value: Date | null) => (value ? formatJerusalemDateTime(value) : null);

const clock = {
  id: "rem-1",
  userId: "u1",
  ownerId: "amit-1",
  itemKey: "לאסוף את הילדים",
  itemLabel: "לאסוף את הילדים",
  listType: "tasks",
  // Next fire: Fri 2026-10-16 12:00.
  fireAt: new Date("2026-10-16T09:00:00Z"),
  repeat: "weekdays:5",
  recurrence: { freq: "weekly", interval: 1, weekdays: [5], time: "12:00" },
  occurrencesFired: 0,
  pingIds: ["amit-1"],
  status: "active",
  workerItemId: null as string | null,
};

function change(date: string, extra: { cancel?: boolean; time?: string }) {
  return applyReminderOccurrenceChange({
    userId: "u1",
    actorEmployeeId: "amit-1",
    reminderId: "rem-1",
    change: { date, ...extra },
    now: NOW,
  });
}

describe("applyReminderOccurrenceChange", () => {
  beforeEach(() => {
    reminderFindFirst.mockReset().mockResolvedValue({ ...clock, workerItemId: null });
    reminderUpdate.mockReset().mockImplementation(async ({ data }) => ({ ...clock, ...data }));
    itemFindUnique.mockReset();
    itemUpdate.mockReset().mockResolvedValue({});
  });

  it("cancelling the next fire moves fireAt to the following Friday", async () => {
    const out = await change("2026-10-16", { cancel: true });
    expect(fmt(out?.fireAt ?? null)).toBe("2026-10-23 12:00");
    const data = reminderUpdate.mock.calls[0][0].data;
    expect(data.recurrence.exceptions).toEqual([{ date: "2026-10-16", cancel: true }]);
  });

  it("a later day keeps the next fire and stores the exception", async () => {
    const out = await change("2026-10-23", { time: "11:00" });
    expect(fmt(out?.fireAt ?? null)).toBe("2026-10-16 12:00");
    const data = reminderUpdate.mock.calls[0][0].data;
    expect(data.recurrence.exceptions).toEqual([{ date: "2026-10-23", time: "11:00" }]);
    const facts = reminderRuleSnapshot({ ...clock, recurrence: data.recurrence });
    expect(facts.next_occurrences?.slice(0, 3)).toEqual([
      "2026-10-16 12:00",
      "2026-10-23 11:00",
      "2026-10-30 12:00",
    ]);
  });

  it("moving the next fire earlier that day fires at the new time", async () => {
    const out = await change("2026-10-16", { time: "11:00" });
    expect(fmt(out?.fireAt ?? null)).toBe("2026-10-16 11:00");
  });

  it("refuses a day the clock does not land on or a one-off clock", async () => {
    expect(await change("2026-10-22", { cancel: true })).toBeNull();
    reminderFindFirst.mockResolvedValue({ ...clock, repeat: "once", recurrence: null });
    expect(await change("2026-10-16", { cancel: true })).toBeNull();
    expect(reminderUpdate).not.toHaveBeenCalled();
  });

  it("Reminder→Task: occurrence change without workerItemId does not mutate speaker task", async () => {
    // Old bug: sync fell back to findUnique({ reminderId }) and rewrote speaker state.
    itemFindUnique.mockImplementation(
      async (args: { where: Record<string, unknown> }) => {
        if (args.where.reminderId === "rem-1") {
          return {
            id: "speaker-task-1",
            itemKey: "לאסוף את הילדים",
            deletedAt: null,
            data: {
              "שם משימה": "לאסוף את הילדים",
              "תאריך לביצוע": "2026-10-16",
              "שעה לביצוע": "12:00",
            },
          };
        }
        return null;
      },
    );
    const out = await change("2026-10-16", { time: "11:00" });
    expect(fmt(out?.fireAt ?? null)).toBe("2026-10-16 11:00");
    expect(itemUpdate).not.toHaveBeenCalled();
    expect(itemFindUnique).not.toHaveBeenCalledWith(
      expect.objectContaining({ where: { reminderId: "rem-1" } }),
    );
  });

  it("occurrence change with workerItemId still syncs Lucy worker להזכיר", async () => {
    reminderFindFirst.mockResolvedValue({ ...clock, workerItemId: "lucy-worker-1" });
    reminderUpdate.mockImplementation(async ({ data }) => ({
      ...clock,
      workerItemId: "lucy-worker-1",
      ...data,
    }));
    itemFindUnique.mockResolvedValue({
      id: "lucy-worker-1",
      itemKey: "להזכיר לאסוף את הילדים ב־12:00",
      deletedAt: null,
      data: { "שם משימה": "להזכיר לאסוף את הילדים ב־12:00" },
      list: { employee: { kind: "digital" } },
    });
    const out = await change("2026-10-16", { time: "11:00" });
    expect(fmt(out?.fireAt ?? null)).toBe("2026-10-16 11:00");
    expect(itemUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "lucy-worker-1" },
        data: expect.objectContaining({
          data: expect.objectContaining({
            "שעה לביצוע": "12:00",
          }),
        }),
      }),
    );
  });
});
