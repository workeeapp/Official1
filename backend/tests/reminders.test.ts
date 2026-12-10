import { describe, expect, it } from "vitest";
import type { PublicEmployee } from "@workee/shared";
import {
  formatActiveRemindersReply,
  formatTodosReply,
  applyTimeToTaskLabel,
  canReuseExistingReminderClock,
  defaultWatchOnceForCondition,
  resolveWatchOnceForMarketCondition,
  findMatchingActiveReminder,
  formatJerusalemDateTime,
  formatReminderApplyNotice,
  formatPingLabel,
  pairWorkerItemsToReminders,
  reminderLabelsMatch,
  resolveReminderFireAt,
  resolveReminderAboutIds,
  asReminderSkipReason,
  resolveReminderPingDestinations,
  toReminderSnapshotRow,
  unknownDestNames,
} from "../src/services/reminder.service.js";
import type { LlmReminderAction } from "@workee/shared";

const milkRemove: LlmReminderAction = {
  action: "remove",
  item: "חלב",
  listType: "shopping",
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
  reminderId: "rem-milk",
};

const tal: PublicEmployee = {
  id: "tal-1",
  name: "טל",
  surname: "",
  nickname: "טל",
  email: null,
  phone: "972501111111",
  kind: "human",
  protected: false,
};

describe("resolveReminderFireAt", () => {
  it("uses an in-seconds delay instead of a clock hour", () => {
    const now = new Date("2026-09-24T10:00:00.000Z");
    const fireAt = resolveReminderFireAt("tomorrow", "", now, 10);
    expect(fireAt?.getTime()).toBe(now.getTime() + 10_000);
  });

  it("uses the interval as the first ping when there is no clock", () => {
    const now = new Date("2026-09-24T10:00:00.000Z");
    const fireAt = resolveReminderFireAt("", "", now, null, {
      count: 1,
      unit: "hours",
    });
    expect(fireAt?.toISOString()).toBe("2026-09-24T11:00:00.000Z");
  });

  it("uses weekdays numbers plus 13:30, not a weekday word in date", () => {
    const fireAt = resolveReminderFireAt(
      "",
      "13:30",
      new Date("2026-09-24T18:00:00.000Z"),
      null,
      { count: 1, unit: "weekdays", weekdays: [1] },
    );
    expect(fireAt?.toISOString()).toBe("2026-09-28T10:30:00.000Z");
  });

  it("does not treat date שני as Monday", () => {
    const fireAt = resolveReminderFireAt(
      "שני",
      "13:30",
      new Date("2026-09-24T18:00:00.000Z"),
      null,
    );
    expect(fireAt?.toISOString()).toBe("2026-09-25T10:30:00.000Z");
  });

  it("returns null when neither a delay nor a clock is present", () => {
    expect(resolveReminderFireAt("tomorrow", "", new Date(), null)).toBeNull();
  });

  it("fires on an ISO date when the clock is present", () => {
    const fireAt = resolveReminderFireAt(
      "2026-09-25",
      "20:00",
      new Date("2026-09-24T10:00:00.000Z"),
      null,
    );
    expect(fireAt?.toISOString()).toBe("2026-09-25T17:00:00.000Z");
  });

  it("does not treat date tomorrow as the next calendar day", () => {
    const fireAt = resolveReminderFireAt(
      "tomorrow",
      "20:00",
      new Date("2026-09-24T10:00:00.000Z"),
      null,
    );
    expect(fireAt?.toISOString()).toBe("2026-09-24T17:00:00.000Z");
  });

  it("rolls a clock that already passed today to tomorrow", () => {
    const fireAt = resolveReminderFireAt(
      "",
      "08:05",
      new Date("2026-09-24T17:25:00.000Z"),
      null,
    );
    expect(fireAt?.toISOString()).toBe("2026-09-25T05:05:00.000Z");
  });

  it("keeps a clock that is still later today", () => {
    const fireAt = resolveReminderFireAt(
      "",
      "08:05",
      new Date("2026-09-24T04:00:00.000Z"),
      null,
    );
    expect(fireAt?.toISOString()).toBe("2026-09-24T05:05:00.000Z");
  });

  it("shows Israel local time instead of UTC for saved reminders", () => {
    expect(formatJerusalemDateTime(new Date("2026-09-23T22:22:00.000Z"))).toBe(
      "2026-09-24 01:22",
    );
    expect(formatJerusalemDateTime(new Date("2026-12-01T06:00:00.000Z"))).toBe(
      "2026-12-01 08:00",
    );
  });

  it("places a winter 08:00 clock at UTC+2", () => {
    const fireAt = resolveReminderFireAt(
      "",
      "08:00",
      new Date("2026-11-30T20:00:00.000Z"),
      null,
    );
    expect(fireAt?.toISOString()).toBe("2026-12-01T06:00:00.000Z");
  });

  it("schedules a first weekday clock past the October change at 08:00 local", () => {
    const fireAt = resolveReminderFireAt(
      "",
      "08:00",
      new Date("2026-10-24T10:00:00.000Z"),
      null,
      { count: 1, unit: "weekdays", weekdays: [0, 2, 4] },
    );
    expect(fireAt?.toISOString()).toBe("2026-10-25T06:00:00.000Z");
  });

  it("rolls a passed clock to tomorrow at the same local time over the change", () => {
    const fireAt = resolveReminderFireAt(
      "",
      "08:00",
      new Date("2026-10-24T10:00:00.000Z"),
      null,
    );
    expect(fireAt?.toISOString()).toBe("2026-10-25T06:00:00.000Z");
  });
});

describe("asReminderSkipReason", () => {
  it("preserves known ReminderSkipReason values", () => {
    expect(asReminderSkipReason("no_phone")).toBe("no_phone");
    expect(asReminderSkipReason("db")).toBe("db");
    expect(asReminderSkipReason("no_time")).toBe("no_time");
  });

  it("maps unknown nested package reasons to db", () => {
    expect(asReminderSkipReason("nested_package_failed")).toBe("db");
    expect(asReminderSkipReason(undefined)).toBe("db");
  });
});

describe("resolveReminderPingDestinations", () => {
  it("keeps a phone number when it is not an employee", () => {
    expect(
      resolveReminderPingDestinations(
        { ping: ["050-222-2222"] },
        [tal],
        tal.id,
      ),
    ).toEqual(["0502222222"]);
  });

  it("empty ping with fallbackId null returns [] (no invent)", () => {
    expect(
      resolveReminderPingDestinations({ ping: [] }, [tal], null),
    ).toEqual([]);
  });

  it("empty ping with actor fallback still resolves to self", () => {
    expect(
      resolveReminderPingDestinations({ ping: [] }, [tal], tal.id),
    ).toEqual([tal.id]);
  });

  it("does not fall back to the speaker when only a non-employee name is given", () => {
    expect(
      resolveReminderPingDestinations({ ping: ["מיכל"] }, [tal], tal.id),
    ).toEqual([]);
  });

  it("unresolved name with null fallback still returns []", () => {
    expect(
      resolveReminderPingDestinations({ ping: ["מיכל"] }, [tal], null),
    ).toEqual([]);
  });

  it("does not harvest digits from item or mixed ping tokens", () => {
    expect(
      resolveReminderPingDestinations(
        { ping: [], item: "היי 050-222-2222" },
        [tal],
        tal.id,
      ),
    ).toEqual([tal.id]);
    expect(
      resolveReminderPingDestinations(
        { ping: ["מיכל 050-222-2222"] },
        [tal],
        tal.id,
      ),
    ).toEqual([]);
    expect(
      resolveReminderPingDestinations(
        {
          ping: ["טל"],
          item: "לשלוח הודעה 'היום אנחנו נפגשים' למספר 0523691495",
        },
        [tal],
        tal.id,
      ),
    ).toEqual([tal.id]);
  });

  it("uses reminder targets as ping when ping is empty", () => {
    expect(
      resolveReminderPingDestinations(
        { ping: [], targets: ["טל"] },
        [tal],
        "other",
      ),
    ).toEqual([tal.id]);
  });

  it("maps a stored employee phone to that employee", () => {
    expect(
      resolveReminderPingDestinations(
        { ping: ["050-111-1111"] },
        [tal],
        "other",
      ),
    ).toEqual(["0501111111"]);
  });
});

describe("formatPingLabel", () => {
  it("shows the employee name, not masked phone digits", () => {
    expect(formatPingLabel(tal.id, [tal])).toBe("טל");
    expect(formatPingLabel("0502222222", [tal])).toBe("…2222");
  });
});

describe("defaultWatchOnceForCondition", () => {
  it("defaults one-shot when condition + interval/once (omit watch_once)", () => {
    expect(
      defaultWatchOnceForCondition({
        hasComposeCondition: true,
        recurrenceFreq: "interval",
      }),
    ).toBe(true);
    expect(
      defaultWatchOnceForCondition({
        hasComposeCondition: true,
        recurrenceFreq: null,
      }),
    ).toBe(true);
  });

  it("defaults recurring when condition + calendar daily/weekly/…", () => {
    expect(
      defaultWatchOnceForCondition({
        hasComposeCondition: true,
        recurrenceFreq: "daily",
      }),
    ).toBe(false);
    expect(
      defaultWatchOnceForCondition({
        hasComposeCondition: true,
        recurrenceFreq: "weekly",
      }),
    ).toBe(false);
  });

  it("is false when there is no compose_condition", () => {
    expect(
      defaultWatchOnceForCondition({
        hasComposeCondition: false,
        recurrenceFreq: "daily",
      }),
    ).toBe(false);
  });
});

describe("resolveWatchOnceForMarketCondition", () => {
  it("forces watch_once true for target-arrival eq even when model proposed false", () => {
    expect(
      resolveWatchOnceForMarketCondition({
        condition: { type: "market_price", op: "eq" },
        proposedWatchOnce: false,
      }),
    ).toBe(true);
  });

  it("forces watch_once true for eq even when calendar default would be level", () => {
    const proposed = defaultWatchOnceForCondition({
      hasComposeCondition: true,
      recurrenceFreq: "daily",
    });
    expect(proposed).toBe(false);
    expect(
      resolveWatchOnceForMarketCondition({
        condition: { type: "market_price", op: "eq" },
        proposedWatchOnce: proposed,
      }),
    ).toBe(true);
  });

  it("preserves level for explicit while-above (gte + proposed false)", () => {
    expect(
      resolveWatchOnceForMarketCondition({
        condition: { type: "market_price", op: "gte" },
        proposedWatchOnce: false,
      }),
    ).toBe(false);
  });

  it("preserves edge for explicit drops-below when proposed true", () => {
    expect(
      resolveWatchOnceForMarketCondition({
        condition: { type: "market_price", op: "lte" },
        proposedWatchOnce: true,
      }),
    ).toBe(true);
  });

  it("leaves non-market conditions unchanged", () => {
    expect(
      resolveWatchOnceForMarketCondition({
        condition: { type: "weather_rain" },
        proposedWatchOnce: false,
      }),
    ).toBe(false);
  });
});

describe("applyTimeToTaskLabel", () => {
  it("replaces an existing clock in the worker task name", () => {
    expect(
      applyTimeToTaskLabel(
        "להזכיר לך לרדת עם הכלב סקאזי לטיול מחר ב־09:00",
        "10:00",
      ),
    ).toBe("להזכיר לך לרדת עם הכלב סקאזי לטיול מחר ב־10:00");
  });

  it("appends a clock when the task name has none", () => {
    expect(applyTimeToTaskLabel("להזכיר לעמית לאכול פיצה", "08:00")).toBe(
      "להזכיר לעמית לאכול פיצה ב־08:00",
    );
  });
});

describe("pairWorkerItemsToReminders", () => {
  it("links one new clock to one worker task even when labels differ", () => {
    expect(
      pairWorkerItemsToReminders(
        [{ id: "r1", itemKey: "לקנות חלב", itemLabel: "לקנות חלב" }],
        [{ id: "w1", itemKey: "להזכיר לעמית לקנות חלב ב-08:00" }],
      ),
    ).toEqual([{ reminderId: "r1", workerItemId: "w1" }]);
  });

  it("pairs several clocks only on exact itemKey (no fuzzy label)", () => {
    expect(
      pairWorkerItemsToReminders(
        [
          { id: "r1", itemKey: "להזכיר חלב", itemLabel: "להזכיר חלב" },
          { id: "r2", itemKey: "להזכיר מייל", itemLabel: "להזכיר מייל" },
        ],
        [
          { id: "w1", itemKey: "להזכיר מייל" },
          { id: "w2", itemKey: "להזכיר חלב" },
        ],
      ),
    ).toEqual([
      { reminderId: "r1", workerItemId: "w2" },
      { reminderId: "r2", workerItemId: "w1" },
    ]);
    expect(
      pairWorkerItemsToReminders(
        [
          { id: "r1", itemKey: "חלב", itemLabel: "חלב" },
          { id: "r2", itemKey: "מייל", itemLabel: "מייל" },
        ],
        [
          { id: "w1", itemKey: "להזכיר מייל" },
          { id: "w2", itemKey: "להזכיר חלב" },
        ],
      ),
    ).toEqual([]);
  });
});

describe("unknown dest", () => {
  it("treats מיכל as an unknown name and asks for the number", () => {
    expect(unknownDestNames({ ping: ["מיכל"] }, [tal])).toEqual(["מיכל"]);
    expect(
      formatReminderApplyNotice({
        removed: [],
        missed: [],
        skipped: [{ item: "היי", reason: "no_phone", dest: "מיכל" }],
      }),
    ).toBe("אין לי מספר ל«מיכל». מה המספר?");
  });
});

describe("resolveReminderAboutIds", () => {
  it("resolves Known employee names and ignores unknowns", () => {
    const amit: PublicEmployee = {
      id: "amit-1",
      name: "עמית",
      surname: "",
      nickname: "עמית",
      email: null,
      phone: null,
      kind: "human",
      protected: false,
    };
    expect(
      resolveReminderAboutIds({ about: ["עמית", "זר"] }, [tal, amit]),
    ).toEqual(["amit-1"]);
    expect(resolveReminderAboutIds({ about: [] }, [tal, amit])).toEqual([]);
  });
});

describe("toReminderSnapshotRow", () => {
  it("does not treat a finished clock as sent when WhatsApp failed", () => {
    expect(
      toReminderSnapshotRow({ id: "rem-1", itemLabel: "חלב",
          listType: "shopping",
          fireAt: new Date("2026-09-24T17:08:00.000Z"),
          repeat: "once",
          pingIds: [],
          aboutIds: ["amit-1"],
          ownerId: tal.id,
          messageText: "",
          status: "done",
          sendStatus: "failed",
          sentAt: null,
        },
        new Map([
          [tal.id, "טל"],
          ["amit-1", "עמית"],
        ]),
      ),
    ).toMatchObject({
      status: "done",
      send_status: "failed",
      sent: false,
      sent_at: null,
      last_composed_text: "",
      sent_text: "",
      about: ["עמית"],
      about_ids: ["amit-1"],
    });
  });

  it("conditional watch ESD exposes next_check_at and does not invent notify from pending", () => {
    const fireAt = new Date("2026-12-04T14:54:00.000Z");
    const snap = toReminderSnapshotRow(
      {
        id: "uwm-1",
        itemLabel: "מעקב הפועל",
        listType: "tasks",
        fireAt,
        repeat: "3:hours",
        pingIds: [tal.id],
        ownerId: tal.id,
        messageText: "brief",
        status: "active",
        sendStatus: "pending",
        sentAt: null,
        composeCondition: { type: "web_monitor", intent: "test" },
        composeAtFire: true,
      },
      new Map([[tal.id, "טל"]]),
    );
    expect(snap.sent).toBe(false);
    expect(snap.sent_at).toBeNull();
    expect(snap.notify_status).toBe("pending");
    expect(snap.notify_sent_at).toBeNull();
    expect(snap.next_check_at).toBeTruthy();
    expect(snap.next_check_at).toBe(snap.fire_at);
  });

  it("conditional watch ESD notify_* mirrors last real notify only", () => {
    const fireAt = new Date("2026-12-04T14:54:00.000Z");
    const sentAt = new Date("2026-11-30T05:55:00.000Z");
    const snap = toReminderSnapshotRow(
      {
        id: "uwm-1",
        itemLabel: "מעקב הפועל",
        listType: "tasks",
        fireAt,
        repeat: "3:hours",
        pingIds: [tal.id],
        ownerId: tal.id,
        messageText: "brief",
        status: "active",
        sendStatus: "sent",
        sentAt,
        composeCondition: { type: "web_monitor" },
        composeAtFire: true,
      },
      new Map([[tal.id, "טל"]]),
    );
    expect(snap.sent).toBe(true);
    expect(snap.notify_status).toBe("sent");
    expect(snap.notify_sent_at).toBe(snap.sent_at);
    expect(snap.next_check_at).toBe(snap.fire_at);
    expect(snap.sent_at).not.toBe(snap.next_check_at);
  });
});

describe("formatActiveRemindersReply", () => {
  it("lists only active rows from the database snapshot", () => {
    expect(
      formatActiveRemindersReply([
        {
          reminder_id: "rem-x",item: "חלב",
          list_type: "shopping",
          fire_at: "2026-09-24 22:00",
          repeat: "once",
          ping: [],
          ping_ids: [],
          owner: "טל",
          text: "",
          compose_at_fire: false,
          compose_source: "",
          compose_lookback_hours: 0,
          status: "active",
          send_status: "pending",
          sent: false,
          sent_at: null,
          last_composed_text: "",
          sent_text: "",
        },
        {
          reminder_id: "rem-x",item: "ישן",
          list_type: "tasks",
          fire_at: "2026-09-23 10:00",
          repeat: "once",
          ping: [],
          ping_ids: [],
          owner: "טל",
          text: "",
          compose_at_fire: false,
          compose_source: "",
          compose_lookback_hours: 0,
          status: "cancelled",
          send_status: "pending",
          sent: false,
          sent_at: null,
          last_composed_text: "",
          sent_text: "",
        },
      ]),
    ).toBe("התזכורות הפעילות שלך:\n- חלב (2026-09-24 22:00)");
  });
});

describe("formatTodosReply", () => {
  const supermarket = {
    reminder_id: "rem-x",item: "ללכת לסופר",
    list_type: "tasks",
    fire_at: "2026-09-25 21:30",
    repeat: "once",
    ping: ["טל"],
    ping_ids: [tal.id],
    owner: "טל",
    text: "",
    compose_at_fire: false,
    compose_source: "",
    compose_lookback_hours: 0,
    status: "active" as const,
    send_status: "pending" as const,
    sent: false,
    sent_at: null,
    last_composed_text: "",
    sent_text: "",
  };
  const michalSend = {
    ...supermarket,
    item: "לשלוח הודעה למיכל",
    fire_at: "2026-09-24 22:15",
    ping: ["0523691495"],
    ping_ids: ["0523691495"],
  };

  it("lists shopping, tasks, and self-reminders, not a send to someone else", () => {
    expect(
      formatTodosReply({
        shopping: ["חלב"],
        tasks: [],
        reminders: [supermarket, michalSend],
        speakerId: tal.id,
        speakerPhone: tal.phone,
      }),
    ).toBe(
      "מה שאתה צריך לעשות:\n- חלב\n- ללכת לסופר (2026-09-25 21:30)",
    );
  });

  it("speaks as Lucy about her own task", () => {
    expect(
      formatTodosReply({
        shopping: [],
        tasks: ["לבדוק מייל"],
        reminders: [],
        speakerId: "lucy-1",
        voice: "self-female",
      }),
    ).toBe("אני צריכה לבדוק מייל");
  });
});

describe("canReuseExistingReminderClock", () => {
  const base = {
    action: "update" as const,
    text: "טל מוסר: שלום",
    time: "",
    inSeconds: null,
    everyCount: null,
    everyUnit: null,
    weekdays: null,
  };

  it("reuses the clock on update even without a new time", () => {
    expect(canReuseExistingReminderClock(base, true)).toBe(true);
  });

  it("reuses the clock for a text-only add-shaped edit of an existing send", () => {
    expect(
      canReuseExistingReminderClock({ ...base, action: "add" }, true),
    ).toBe(true);
  });

  it("does not reuse when there is no existing clock", () => {
    expect(canReuseExistingReminderClock(base, false)).toBe(false);
  });

  it("does not treat a new timed add as text-only reuse", () => {
    expect(
      canReuseExistingReminderClock(
        { ...base, action: "add", time: "12:00", text: "היי" },
        true,
      ),
    ).toBe(false);
  });
});

describe("findMatchingActiveReminder", () => {
  const rows = [
    {
      itemKey: "לשלוח הודעה לעמית",
      itemLabel: "לשלוח הודעה לעמית",
      ownerId: "owner-amit",
    },
    {
      itemKey: "לקבל בדיחה בנושא עדות",
      itemLabel: "לקבל בדיחה בנושא עדות",
      ownerId: "owner-tal",
    },
  ];

  it("matches exact itemKey only", () => {
    const hit = findMatchingActiveReminder(rows, "לשלוח הודעה לעמית");
    expect(hit?.ownerId).toBe("owner-amit");
    expect(findMatchingActiveReminder(rows, "עמית")).toBeUndefined();
  });

  it("returns undefined when nothing matches", () => {
    expect(findMatchingActiveReminder(rows, "להכין חביתה")).toBeUndefined();
  });
});

describe("formatReminderApplyNotice", () => {
  it("does not ack successful saves — model response is enough", () => {
    expect(
      formatReminderApplyNotice({
        removed: [],
        missed: [],
        saved: [{ item: "חלב", fireAt: "2026-09-25 20:00" }],
        skipped: [],
      }),
    ).toBe("");
    expect(
      formatReminderApplyNotice({
        removed: [],
        missed: [],
        saved: [
          {
            item: "לשלוח הודעה לטל",
            fireAt: "2026-10-13 08:00",
            ping: "טל",
          },
        ],
        skipped: [],
      }),
    ).toBe("");
    expect(
      formatReminderApplyNotice({
        removed: [],
        missed: [],
        saved: [
          {
            item: "לשלוח ברכת בוקר לעמית",
            fireAt: "2026-09-30 09:00",
            ping: "עמית",
            composeAtFire: true,
          },
        ],
        skipped: [],
      }),
    ).toBe("");
  });

  it("does not ack successful removes — still reports skips and misses", () => {
    expect(
      formatReminderApplyNotice({
        removed: [],
        missed: [],
        saved: [],
        skipped: [{ item: "חלב", reason: "no_time" }],
      }),
    ).toContain("מתי לשלוח");
    expect(
      formatReminderApplyNotice({
        removed: ["חלב"],
        missed: [],
        skipped: [],
      }),
    ).toBe("");
    expect(
      formatReminderApplyNotice({
        removed: [],
        missed: ["חלב"],
        skipped: [],
      }),
    ).toContain("לא נמצאה תזכורת פעילה בשם: חלב");
    expect(
      formatReminderApplyNotice({
        removed: [],
        missed: ["44689d29-42f8-4137-8859-7cf8b1352171"],
        skipped: [],
      }),
    ).toBe("לא נמצאה תזכורת פעילה.");
    expect(
      formatReminderApplyNotice({
        removed: [],
        missed: [
          "44689d29-42f8-4137-8859-7cf8b1352171",
          "להוריד את סקאזי",
        ],
        skipped: [],
      }),
    ).toBe("לא נמצאה תזכורת פעילה בשם: להוריד את סקאזי.");
  });
});

describe("reminderLabelsMatch", () => {
  it("matches a short name to the stored label", () => {
    expect(reminderLabelsMatch("לקנות חלב", "חלב")).toBe(true);
    expect(reminderLabelsMatch("חלב", "תזכורת חלב")).toBe(true);
    expect(reminderLabelsMatch("חלב", "מתנה")).toBe(false);
  });
});
