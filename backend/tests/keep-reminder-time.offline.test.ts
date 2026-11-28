/**
 * Keep-Clock Exception — offline unit coverage.
 * Apply-path persistence: keep-reminder-time.eval-db.test.ts
 * Overdue resolve skip: overdue-stale-lifecycle.offline.test.ts
 * Default shift: task-move-clock-shift.test.ts
 */
import { describe, expect, it } from "vitest";
import type { LlmListAction } from "@workee/shared";
import {
  normalizeListItemData,
  readKeepReminderTime,
} from "../src/services/employee-records.service.js";
import { classifyOverdueStaleResolution } from "../src/services/overdue-stale-lifecycle.js";
import type { OpenJobRow } from "../src/services/jobs.service.js";

const SPEAKER = "11111111-1111-4111-8111-111111111111";
const TASK = "22222222-2222-4222-8222-222222222222";
const JOB_ID = "33333333-3333-4333-8333-333333333333";
const TODAY = "2026-11-28";

describe("readKeepReminderTime", () => {
  it("is true only for boolean true; absent/false/string ignored", () => {
    expect(readKeepReminderTime({ keep_reminder_time: true })).toBe(true);
    expect(readKeepReminderTime({ keepReminderTime: true })).toBe(true);
    expect(readKeepReminderTime({})).toBe(false);
    expect(readKeepReminderTime({ keep_reminder_time: false })).toBe(false);
    expect(readKeepReminderTime({ keep_reminder_time: "true" })).toBe(false);
    expect(readKeepReminderTime({ keep_reminder_time: 1 })).toBe(false);
  });
});

describe("normalizeListItemData strips keep_reminder_time", () => {
  it("does not persist the control flag into item.data", () => {
    expect(
      normalizeListItemData({
        "שם משימה": "תור",
        "תאריך לביצוע": "2026-12-01",
        keep_reminder_time: true,
        item_id: TASK,
      }),
    ).toEqual({
      "שם משימה": "תור",
      "תאריך לביצוע": "2026-12-01",
    });
  });
});

describe("overdue classify Keep-Clock field", () => {
  function overdueJob(): OpenJobRow {
    return {
      id: JOB_ID,
      label: "משימות שעבר זמנן",
      urgency: "normal",
      meta: {
        kind: "job",
        state: "open",
        askerId: SPEAKER,
        subjectId: SPEAKER,
        ask: "overdue",
        overdueItemIds: [TASK],
        overdueTitles: ["תור"],
      } as never,
    };
  }

  it("records keepReminderTimeById from structured lists.update", () => {
    const withKeep = classifyOverdueStaleResolution({
      jobs: [overdueJob()],
      jobActions: [
        { action: "answer", jobId: JOB_ID, answerText: "", reportText: "" },
      ],
      listActions: [
        {
          action: "update",
          listType: "tasks",
          listName: "",
          targets: [],
          items: [
            {
              item_id: TASK,
              "תאריך לביצוע": TODAY,
              keep_reminder_time: true,
            },
          ],
        },
      ] as LlmListAction[],
      todayYmd: TODAY,
    });
    expect(withKeep.intent).toBe("RESCHEDULE");
    expect(withKeep.keepReminderTimeById[TASK]).toBe(true);

    const without = classifyOverdueStaleResolution({
      jobs: [overdueJob()],
      jobActions: [
        { action: "answer", jobId: JOB_ID, answerText: "", reportText: "" },
      ],
      listActions: [
        {
          action: "update",
          listType: "tasks",
          listName: "",
          targets: [],
          items: [{ item_id: TASK, "תאריך לביצוע": TODAY }],
        },
      ] as LlmListAction[],
      todayYmd: TODAY,
    });
    expect(without.intent).toBe("RESCHEDULE");
    expect(without.keepReminderTimeById[TASK]).toBeUndefined();
  });
});
