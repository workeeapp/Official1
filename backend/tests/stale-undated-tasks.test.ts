import { describe, expect, it } from "vitest";
import { JOB_META_KEY } from "../src/services/job-meta.js";
import {
  collectStaleUndatedFromItems,
  isStaleMilestoneAge,
  isUndatedTask,
  jerusalemCalendarAgeDays,
  staleUndatedTasksAsk,
} from "../src/services/stale-undated-tasks.js";

describe("isStaleMilestoneAge", () => {
  it("accepts 7×2^n and rejects others", () => {
    expect(isStaleMilestoneAge(7)).toBe(true);
    expect(isStaleMilestoneAge(14)).toBe(true);
    expect(isStaleMilestoneAge(28)).toBe(true);
    expect(isStaleMilestoneAge(56)).toBe(true);
    expect(isStaleMilestoneAge(112)).toBe(true);
    expect(isStaleMilestoneAge(0)).toBe(false);
    expect(isStaleMilestoneAge(6)).toBe(false);
    expect(isStaleMilestoneAge(8)).toBe(false);
    expect(isStaleMilestoneAge(21)).toBe(false);
    expect(isStaleMilestoneAge(42)).toBe(false);
  });
});

describe("isUndatedTask / collectStaleUndatedFromItems", () => {
  it("skips dated and job rows", () => {
    expect(isUndatedTask({ "שם משימה": "א", "תאריך לביצוע": "2026-10-01" })).toBe(
      false,
    );
    expect(
      isUndatedTask({
        "שם משימה": "לבדוק",
        [JOB_META_KEY]: {
          kind: "job",
          askerId: "a",
          subjectId: "a",
          askerName: "עמית",
          subjectName: "עמית",
          ask: "x",
          state: "open",
          createdAt: "2026-10-01T00:00:00.000Z",
        },
      }),
    ).toBe(false);
    expect(isUndatedTask({ "שם משימה": "בנק" })).toBe(true);
  });

  it("skips standing recurring tasks (even without תאריך לביצוע)", () => {
    expect(
      isUndatedTask({
        "שם משימה": "להוריד את סקאזי לטיול ערב",
        חוזר: "כל יום ב־18:15",
        __recurrence: {
          freq: "daily",
          time: "18:15",
          start: "2026-10-15",
          interval: 1,
        },
      }),
    ).toBe(false);
  });

  it("collects only undated rows at milestone ages", () => {
    const now = new Date("2026-10-26T12:00:00.000Z");
    const daysAgo = (n: number) => {
      const d = new Date(now);
      d.setUTCDate(d.getUTCDate() - n);
      return d;
    };
    const rows = collectStaleUndatedFromItems(
      [
        {
          id: "1",
          data: { "שם משימה": "בנק" },
          updatedAt: daysAgo(7),
        },
        {
          id: "2",
          data: { "שם משימה": "חלב", "תאריך לביצוע": "2026-10-01" },
          updatedAt: daysAgo(7),
        },
        {
          id: "3",
          data: { "שם משימה": "דוח" },
          updatedAt: daysAgo(8),
        },
        {
          id: "4",
          data: { "שם משימה": "ביטוח" },
          updatedAt: daysAgo(14),
        },
        {
          id: "5",
          data: {
            "שם משימה": "להזכיר לטל לקבוע תור לרופא עור",
          },
          updatedAt: daysAgo(7),
        },
        {
          id: "6",
          data: {
            "שם משימה": "לשלוח נדנוד לטל לקבוע תור לרופא עור",
          },
          updatedAt: daysAgo(7),
        },
        {
          id: "7",
          data: {
            "שם משימה": "להוריד את סקאזי לטיול ערב",
            חוזר: "כל יום ב־18:15",
            __recurrence: {
              freq: "daily",
              time: "18:15",
              start: "2026-10-15",
              interval: 1,
            },
          },
          updatedAt: daysAgo(7),
        },
      ],
      now,
    );
    expect(rows.map((r) => r.itemId)).toEqual(["1", "4"]);
    expect(rows[0]?.ageDays).toBe(7);
    expect(rows[1]?.ageDays).toBe(14);
  });
});

describe("jerusalemCalendarAgeDays / staleUndatedTasksAsk", () => {
  it("counts whole Jerusalem calendar days", () => {
    const from = new Date("2026-10-19T22:00:00.000Z");
    const now = new Date("2026-10-26T10:00:00.000Z");
    expect(jerusalemCalendarAgeDays(from, now)).toBeGreaterThanOrEqual(6);
  });

  it("builds ask copy for one or many", () => {
    expect(
      staleUndatedTasksAsk([{ title: "בנק", ageDays: 7 }]),
    ).toContain("7 ימים");
    expect(
      staleUndatedTasksAsk([
        { title: "בנק", ageDays: 7 },
        { title: "ביטוח", ageDays: 14 },
      ]),
    ).toMatch(/^2 משימות/);
  });
});
