/**
 * A+B overdue/stale lifecycle + reminder invariants (offline).
 * T1–T12 classifier/contract + atomic RESCHEDULE + speaker-safe cancel.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { LlmJobAction, LlmListAction } from "@workee/shared";
import { JOB_META_KEY } from "../src/services/job-meta.js";
import type { OpenJobRow } from "../src/services/jobs.service.js";

const {
  itemFindUnique,
  itemFindMany,
  itemUpdate,
  itemUpdateMany,
  reminderFindFirst,
  reminderFindMany,
  reminderUpdate,
  linkFindMany,
  linkDeleteMany,
  tx,
  prismaTransaction,
  recordAuditEventMock,
} = vi.hoisted(() => {
  const itemFindUnique = vi.fn();
  const itemFindMany = vi.fn();
  const itemUpdate = vi.fn();
  const itemUpdateMany = vi.fn();
  const reminderFindFirst = vi.fn();
  const reminderFindMany = vi.fn();
  const reminderUpdate = vi.fn();
  const linkFindMany = vi.fn();
  const linkDeleteMany = vi.fn();
  const recordAuditEventMock = vi.fn();
  const tx = {
    employeeListItem: {
      findUnique: itemFindUnique,
      findMany: itemFindMany,
      update: itemUpdate,
      updateMany: itemUpdateMany,
    },
    reminder: {
      findFirst: reminderFindFirst,
      findMany: reminderFindMany,
      update: reminderUpdate,
    },
    employeeListItemReminderLink: {
      findMany: linkFindMany,
      deleteMany: linkDeleteMany,
    },
  };
  const prismaTransaction = vi.fn(async (fn: (client: typeof tx) => Promise<unknown>) =>
    fn(tx),
  );
  return {
    itemFindUnique,
    itemFindMany,
    itemUpdate,
    itemUpdateMany,
    reminderFindFirst,
    reminderFindMany,
    reminderUpdate,
    linkFindMany,
    linkDeleteMany,
    tx,
    prismaTransaction,
    recordAuditEventMock,
  };
});

vi.mock("../src/database/prisma.js", () => ({
  prisma: {
    $transaction: prismaTransaction,
    employeeListItem: {
      findUnique: itemFindUnique,
      findMany: itemFindMany,
      update: itemUpdate,
      updateMany: itemUpdateMany,
    },
    reminder: {
      findFirst: reminderFindFirst,
      findMany: reminderFindMany,
      update: reminderUpdate,
    },
    employeeListItemReminderLink: {
      findMany: linkFindMany,
      deleteMany: linkDeleteMany,
    },
  },
}));

vi.mock("../src/services/audit.service.js", () => ({
  recordAuditEvent: (...args: unknown[]) => recordAuditEventMock(...args),
}));

import {
  classifyOverdueStaleResolution,
  decideOverdueStaleOfferedMarks,
  enforceOverdueStaleViewDumpIds,
  gateOverdueStaleFalseSuccessSpoken,
  OVERDUE_STALE_HOLD_OPEN_LINE,
  resolveOverdueStaleLifecycle,
  stripDeferredOverdueListActions,
} from "../src/services/overdue-stale-lifecycle.js";
import {
  removeReminderAndLinkedWorkerTask,
  shiftLinkedClocksForTaskMove,
} from "../src/services/reminder.service.js";

const TODAY = "2026-11-28";
const SPEAKER = "speaker-1";
const JOB_ID = "job-overdue-1";
const ITEM_A = "task-a";
const ITEM_B = "task-b";

function overdueJob(overrides?: {
  id?: string;
  label?: string;
  meta?: Partial<OpenJobRow["meta"]>;
}): OpenJobRow {
  return {
    id: overrides?.id ?? JOB_ID,
    label: overrides?.label ?? "משימות שעבר המועד",
    meta: {
      kind: "job",
      askerId: SPEAKER,
      subjectId: SPEAKER,
      askerName: "טל",
      subjectName: "טל",
      ask: "משימות שעבר המועד",
      state: "open",
      createdAt: "2026-11-28T08:00:00.000Z",
      overdueItemIds: [ITEM_A, ITEM_B],
      overdueTitles: ["לקנות חלב", "לשלם חשבון"],
      ...overrides?.meta,
    },
  };
}

function staleJob(): OpenJobRow {
  return {
    id: "job-stale-1",
    label: "משימות בלי תאריך",
    meta: {
      kind: "job",
      askerId: SPEAKER,
      subjectId: SPEAKER,
      askerName: "טל",
      subjectName: "טל",
      ask: "משימות בלי תאריך",
      state: "open",
      createdAt: "2026-11-28T08:00:00.000Z",
      staleUndatedItemIds: [ITEM_A, ITEM_B],
      staleUndatedTitles: ["לקנות חלב", "לשלם חשבון"],
      staleUndatedAges: [7, 14],
    },
  };
}

function answer(jobId = JOB_ID): LlmJobAction {
  return {
    action: "answer",
    jobId,
    answerText: "סגירה",
    reportText: "",
    time: "",
    in: null,
  };
}

function removeLists(ids: string[]): LlmListAction[] {
  return [
    {
      action: "remove",
      listType: "tasks",
      listName: "",
      targets: [],
      items: ids.map((id) => ({ item_id: id, "שם משימה": id })),
    },
  ];
}

function updateLists(
  dates: Record<string, string>,
  keepIds: ReadonlySet<string> = new Set(),
): LlmListAction[] {
  return [
    {
      action: "update",
      listType: "tasks",
      listName: "",
      targets: [],
      items: Object.entries(dates).map(([id, date]) => ({
        item_id: id,
        "תאריך לביצוע": date,
        ...(keepIds.has(id) ? { keep_reminder_time: true } : {}),
      })),
    },
  ];
}

function authzLive(id: string) {
  return {
    id,
    deletedAt: null,
    data: { "שם משימה": id, "תאריך לביצוע": "2026-11-20" },
    reminderId: null as string | null,
    linkedReminderId: null as string | null,
    list: { employeeId: SPEAKER, employee: { kind: "human" } },
  };
}

function futureFire(daysAhead = 2): Date {
  return new Date(Date.now() + daysAhead * 86_400_000);
}

function oneShotClock(id: string, fireAt: Date) {
  return {
    id,
    status: "active" as const,
    fireAt,
    itemLabel: `לקנות חלב 2026-11-20`,
    itemKey: `לקנות חלב 2026-11-20`,
    messageText: `לקנות חלב 2026-11-20`,
    workerItemId: null as string | null,
    recurrence: null,
    scheduleAnchor: null,
    repeat: "once",
  };
}

describe("classifyOverdueStaleResolution (T1–T9, T12)", () => {
  it("T1 CLOSE when answer + full remove set", () => {
    const c = classifyOverdueStaleResolution({
      jobs: [overdueJob()],
      jobActions: [answer()],
      listActions: removeLists([ITEM_A, ITEM_B]),
      todayYmd: TODAY,
    });
    expect(c.intent).toBe("CLOSE");
    expect(c.job?.id).toBe(JOB_ID);
  });

  it("T2 RESCHEDULE when answer + full date updates ≥ today", () => {
    const c = classifyOverdueStaleResolution({
      jobs: [overdueJob()],
      jobActions: [answer()],
      listActions: updateLists({ [ITEM_A]: "היום", [ITEM_B]: TODAY }),
      todayYmd: TODAY,
    });
    expect(c.intent).toBe("RESCHEDULE");
    expect(c.datesById[ITEM_A]).toBe(TODAY);
  });

  it("T3 VIEW when show_dump_ids subset and no answer", () => {
    const c = classifyOverdueStaleResolution({
      jobs: [overdueJob()],
      jobActions: [],
      listActions: [],
      showDumpIds: [ITEM_A],
      todayYmd: TODAY,
    });
    expect(c.intent).toBe("VIEW");
    expect(c.viewRefused).toBe(false);
  });

  it("T3b VIEW refused when dump ids outside ref set", () => {
    const c = classifyOverdueStaleResolution({
      jobs: [overdueJob()],
      jobActions: [],
      listActions: [],
      showDumpIds: ["foreign-id"],
      todayYmd: TODAY,
    });
    expect(c.viewRefused).toBe(true);
    expect(enforceOverdueStaleViewDumpIds(["foreign-id"], c)).toEqual([]);
  });

  it("T4 LEAVE_OPEN on answer-only", () => {
    const c = classifyOverdueStaleResolution({
      jobs: [overdueJob()],
      jobActions: [answer()],
      listActions: [],
      todayYmd: TODAY,
    });
    expect(c.intent).toBe("LEAVE_OPEN");
  });

  it("T5 LEAVE_OPEN on partial remove set", () => {
    const c = classifyOverdueStaleResolution({
      jobs: [overdueJob()],
      jobActions: [answer()],
      listActions: removeLists([ITEM_A]),
      todayYmd: TODAY,
    });
    expect(c.intent).toBe("LEAVE_OPEN");
  });

  it("T6 LEAVE_OPEN on mixed remove+update same ids", () => {
    const c = classifyOverdueStaleResolution({
      jobs: [overdueJob()],
      jobActions: [answer()],
      listActions: [
        ...removeLists([ITEM_A, ITEM_B]),
        ...updateLists({ [ITEM_A]: TODAY, [ITEM_B]: TODAY }),
      ],
      todayYmd: TODAY,
    });
    expect(c.intent).toBe("LEAVE_OPEN");
  });

  it("T9 midnight Jerusalem היום normalizes to todayYmd", () => {
    const c = classifyOverdueStaleResolution({
      jobs: [overdueJob()],
      jobActions: [answer()],
      listActions: updateLists({ [ITEM_A]: "היום", [ITEM_B]: "היום" }),
      todayYmd: "2026-11-29",
    });
    expect(c.intent).toBe("RESCHEDULE");
    expect(c.datesById[ITEM_A]).toBe("2026-11-29");
  });

  it("T12 stale CLOSE/RESCHEDULE uses stale_item_ids", () => {
    const close = classifyOverdueStaleResolution({
      jobs: [staleJob()],
      jobActions: [answer("job-stale-1")],
      listActions: removeLists([ITEM_A, ITEM_B]),
      todayYmd: TODAY,
    });
    expect(close.intent).toBe("CLOSE");
    const reschedule = classifyOverdueStaleResolution({
      jobs: [staleJob()],
      jobActions: [answer("job-stale-1")],
      listActions: updateLists({ [ITEM_A]: TODAY, [ITEM_B]: TODAY }),
      todayYmd: TODAY,
    });
    expect(reschedule.intent).toBe("RESCHEDULE");
  });
});

describe("strip / false-success / Option C marks", () => {
  it("strips CLOSE companions and LEAVE_OPEN answered companions", () => {
    const close = classifyOverdueStaleResolution({
      jobs: [overdueJob()],
      jobActions: [answer()],
      listActions: removeLists([ITEM_A, ITEM_B]),
      todayYmd: TODAY,
    });
    expect(
      stripDeferredOverdueListActions(removeLists([ITEM_A, ITEM_B]), close),
    ).toEqual([]);
  });

  it("T4 gates false סגרתי on LEAVE_OPEN", () => {
    const leave = classifyOverdueStaleResolution({
      jobs: [overdueJob()],
      jobActions: [answer()],
      listActions: [],
      todayYmd: TODAY,
    });
    expect(
      gateOverdueStaleFalseSuccessSpoken({
        spoken: "סגרתי את המשימות.",
        classification: leave,
        lifecycleOk: null,
      }),
    ).toBe(OVERDUE_STALE_HOLD_OPEN_LINE);
  });

  it("T10/T11 Option C offered marks", () => {
    expect(
      decideOverdueStaleOfferedMarks({
        raiseShownFinal: false,
        raisableOverdue: true,
        raisableStale: false,
      }),
    ).toEqual({ markOverdue: false, markStale: false });
    expect(
      decideOverdueStaleOfferedMarks({
        raiseShownFinal: true,
        raisableOverdue: true,
        raisableStale: false,
      }),
    ).toEqual({ markOverdue: true, markStale: false });
  });
});

describe("resolveOverdueStaleLifecycle CLOSE (regression)", () => {
  beforeEach(() => {
    itemFindUnique.mockReset();
    itemFindMany.mockReset();
    itemUpdate.mockReset().mockResolvedValue({});
    itemUpdateMany.mockReset().mockResolvedValue({ count: 1 });
    reminderFindFirst.mockReset();
    reminderFindMany.mockReset().mockResolvedValue([]);
    reminderUpdate.mockReset().mockResolvedValue({});
    linkFindMany.mockReset().mockResolvedValue([]);
    linkDeleteMany.mockReset().mockResolvedValue({ count: 0 });
    recordAuditEventMock.mockReset();
    prismaTransaction.mockClear();
    prismaTransaction.mockImplementation(async (fn: (client: typeof tx) => Promise<unknown>) =>
      fn(tx),
    );
  });

  it("T1 CLOSE soft-deletes tasks + job and cancels linked clocks", async () => {
    itemFindUnique.mockImplementation(async ({ where }: { where: { id: string } }) => {
      if (where.id === JOB_ID) {
        return { id: JOB_ID, deletedAt: null, data: {}, reminderId: null };
      }
      return authzLive(where.id);
    });
    reminderFindFirst.mockResolvedValue({
      id: "clock-1",
      status: "active",
      workerItemId: "lucy-worker-1",
    });
    linkFindMany.mockResolvedValue([{ reminderId: "clock-1" }]);

    const classification = classifyOverdueStaleResolution({
      jobs: [overdueJob()],
      jobActions: [answer()],
      listActions: removeLists([ITEM_A, ITEM_B]),
      todayYmd: TODAY,
    });
    const result = await resolveOverdueStaleLifecycle({
      userId: "u1",
      speakerId: SPEAKER,
      actorIsOwner: false,
      classification,
    });
    expect(result.ok).toBe(true);
    expect(reminderUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "clock-1" },
        data: expect.objectContaining({ status: "cancelled" }),
      }),
    );
  });

  it("T7 authz cross-speaker refuses without tx mutate", async () => {
    itemFindUnique.mockResolvedValue({
      id: ITEM_A,
      deletedAt: null,
      data: {},
      list: { employeeId: "other-owner", employee: { kind: "human" } },
    });
    const classification = classifyOverdueStaleResolution({
      jobs: [
        overdueJob({
          meta: {
            ...overdueJob().meta,
            overdueItemIds: [ITEM_A],
            overdueTitles: ["x"],
          },
        }),
      ],
      jobActions: [answer()],
      listActions: removeLists([ITEM_A]),
      todayYmd: TODAY,
    });
    classification.refIds = [ITEM_A];
    const result = await resolveOverdueStaleLifecycle({
      userId: "u1",
      speakerId: SPEAKER,
      actorIsOwner: false,
      classification,
    });
    expect(result.ok).toBe(false);
    expect(result.reason).toBe("forbidden");
    expect(prismaTransaction).not.toHaveBeenCalled();
  });

  it("T8 idempotent CLOSE when tasks already deleted", async () => {
    itemFindUnique.mockImplementation(async ({ where }: { where: { id: string } }) => {
      if (where.id === JOB_ID) {
        return { id: JOB_ID, deletedAt: null, data: {}, reminderId: null };
      }
      return {
        ...authzLive(where.id),
        deletedAt: new Date("2026-11-27T00:00:00.000Z"),
      };
    });
    const classification = classifyOverdueStaleResolution({
      jobs: [overdueJob()],
      jobActions: [answer()],
      listActions: removeLists([ITEM_A, ITEM_B]),
      todayYmd: TODAY,
    });
    expect(
      (
        await resolveOverdueStaleLifecycle({
          userId: "u1",
          speakerId: SPEAKER,
          actorIsOwner: false,
          classification,
        })
      ).ok,
    ).toBe(true);
  });

  it("tx failure → ok false", async () => {
    itemFindUnique.mockImplementation(async ({ where }: { where: { id: string } }) =>
      authzLive(where.id),
    );
    prismaTransaction.mockRejectedValueOnce(new Error("boom"));
    const classification = classifyOverdueStaleResolution({
      jobs: [overdueJob()],
      jobActions: [answer()],
      listActions: removeLists([ITEM_A, ITEM_B]),
      todayYmd: TODAY,
    });
    const result = await resolveOverdueStaleLifecycle({
      userId: "u1",
      speakerId: SPEAKER,
      actorIsOwner: false,
      classification,
    });
    expect(result).toEqual({ ok: false, reason: "tx_failed" });
  });
});

describe("atomic RESCHEDULE (task + clocks + job in one tx)", () => {
  const fireAt = futureFire(3);

  beforeEach(() => {
    itemFindUnique.mockReset();
    itemFindMany.mockReset();
    itemUpdate.mockReset().mockResolvedValue({});
    itemUpdateMany.mockReset().mockResolvedValue({ count: 1 });
    reminderFindFirst.mockReset().mockResolvedValue(null);
    reminderFindMany.mockReset();
    reminderUpdate.mockReset().mockResolvedValue({});
    linkFindMany.mockReset();
    linkDeleteMany.mockReset().mockResolvedValue({ count: 0 });
    recordAuditEventMock.mockReset();
    prismaTransaction.mockClear();
    prismaTransaction.mockImplementation(async (fn: (client: typeof tx) => Promise<unknown>) =>
      fn(tx),
    );
  });

  function rescheduleOneItem() {
    return classifyOverdueStaleResolution({
      jobs: [
        overdueJob({
          meta: {
            ...overdueJob().meta,
            overdueItemIds: [ITEM_A],
            overdueTitles: ["לקנות חלב"],
          },
        }),
      ],
      jobActions: [answer()],
      listActions: updateLists({ [ITEM_A]: TODAY }),
      todayYmd: TODAY,
    });
  }

  it("shifts join + linkedReminderId + reminderId clocks atomically and audits after commit", async () => {
    itemFindUnique.mockImplementation(
      async (args: { where: Record<string, unknown>; select?: unknown }) => {
        const id = String(args.where.id ?? "");
        if (id === JOB_ID) {
          return { id: JOB_ID, deletedAt: null, data: {}, reminderId: null };
        }
        if (args.select) {
          return {
            linkedReminderId: "rem-linked",
            reminderId: "rem-fk",
          };
        }
        if (args.where.reminderId) {
          return null; // no worker by reverse FK
        }
        return {
          ...authzLive(ITEM_A),
          reminderId: "rem-fk",
          linkedReminderId: "rem-linked",
        };
      },
    );
    linkFindMany.mockResolvedValue([{ reminderId: "rem-join" }]);
    reminderFindMany.mockResolvedValue([
      oneShotClock("rem-fk", fireAt),
      oneShotClock("rem-linked", fireAt),
      oneShotClock("rem-join", fireAt),
    ]);

    const classification = rescheduleOneItem();
    expect(classification.intent).toBe("RESCHEDULE");
    const result = await resolveOverdueStaleLifecycle({
      userId: "u1",
      speakerId: SPEAKER,
      actorIsOwner: false,
      classification,
      now: new Date("2026-11-28T10:00:00.000Z"),
    });
    expect(result.ok).toBe(true);

    const clockIds = reminderUpdate.mock.calls.map(
      (c: unknown[]) => (c[0] as { where: { id: string } }).where.id,
    );
    expect(clockIds.sort()).toEqual(["rem-fk", "rem-join", "rem-linked"].sort());

    // Job soft-deleted inside same tx.
    expect(itemUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: JOB_ID },
        data: expect.objectContaining({ deletedAt: expect.any(Date) }),
      }),
    );

    // Speaker task date updated — never soft-deleted on RESCHEDULE.
    const speakerSoftDeletes = itemUpdate.mock.calls.filter(
      (c: unknown[]) =>
        (c[0] as { where?: { id?: string }; data?: { deletedAt?: unknown } })
          ?.where?.id === ITEM_A &&
        (c[0] as { data?: { deletedAt?: unknown } }).data?.deletedAt,
    );
    expect(speakerSoftDeletes).toHaveLength(0);

    expect(recordAuditEventMock).toHaveBeenCalled();
    const auditedIds = recordAuditEventMock.mock.calls.map(
      (c: unknown[]) => (c[0] as { entityId: string }).entityId,
    );
    expect(auditedIds.sort()).toEqual(["rem-fk", "rem-join", "rem-linked"].sort());
  });

  it("forced shift failure rolls back task dates, Lucy job, clocks; no audit", async () => {
    const taskDates = new Map<string, string>([[ITEM_A, "2026-11-20"]]);
    const clockFire = new Map<string, Date>([
      ["rem-a", fireAt],
      ["rem-b", fireAt],
    ]);
    let jobDeletedAt: Date | null = null;
    let clockWrites = 0;

    itemFindUnique.mockImplementation(
      async (args: { where: Record<string, unknown>; select?: unknown }) => {
        const id = String(args.where.id ?? "");
        if (id === JOB_ID) {
          return {
            id: JOB_ID,
            deletedAt: jobDeletedAt,
            data: {},
            reminderId: null,
          };
        }
        if (args.select) {
          return { linkedReminderId: "rem-b", reminderId: "rem-a" };
        }
        if (args.where.reminderId) {
          return null;
        }
        const live = authzLive(ITEM_A);
        live.data["תאריך לביצוע"] = taskDates.get(ITEM_A) ?? "2026-11-20";
        live.reminderId = "rem-a";
        live.linkedReminderId = "rem-b";
        return live;
      },
    );
    itemUpdate.mockImplementation(
      async (args: {
        where: { id: string };
        data: { data?: Record<string, unknown>; deletedAt?: Date | null };
      }) => {
        if (args.where.id === JOB_ID && args.data.deletedAt) {
          jobDeletedAt = args.data.deletedAt;
        }
        if (args.where.id === ITEM_A && args.data.data) {
          const ymd = args.data.data["תאריך לביצוע"];
          if (typeof ymd === "string") {
            taskDates.set(ITEM_A, ymd);
          }
        }
        return {};
      },
    );
    linkFindMany.mockResolvedValue([]);
    reminderFindMany.mockResolvedValue([
      oneShotClock("rem-a", clockFire.get("rem-a")!),
      oneShotClock("rem-b", clockFire.get("rem-b")!),
    ]);
    reminderUpdate.mockImplementation(
      async (args: { where: { id: string }; data: { fireAt?: Date } }) => {
        clockWrites += 1;
        if (clockWrites === 2) {
          throw new Error("clock write failed mid-shift");
        }
        if (args.data.fireAt) {
          clockFire.set(args.where.id, args.data.fireAt);
        }
        return {};
      },
    );

    // Simulate Prisma: on callback throw, restore snapshot.
    prismaTransaction.mockImplementation(
      async (fn: (client: typeof tx) => Promise<unknown>) => {
        const snap = {
          taskDates: new Map(taskDates),
          clockFire: new Map(clockFire),
          jobDeletedAt,
        };
        try {
          return await fn(tx);
        } catch (err) {
          taskDates.clear();
          for (const [k, v] of snap.taskDates) taskDates.set(k, v);
          clockFire.clear();
          for (const [k, v] of snap.clockFire) clockFire.set(k, v);
          jobDeletedAt = snap.jobDeletedAt;
          throw err;
        }
      },
    );

    const classification = rescheduleOneItem();
    const result = await resolveOverdueStaleLifecycle({
      userId: "u1",
      speakerId: SPEAKER,
      actorIsOwner: false,
      classification,
      now: new Date("2026-11-28T10:00:00.000Z"),
    });
    expect(result.ok).toBe(false);
    expect(result.reason).toBe("tx_failed");
    expect(taskDates.get(ITEM_A)).toBe("2026-11-20");
    expect(jobDeletedAt).toBeNull();
    expect(clockFire.get("rem-a")?.getTime()).toBe(fireAt.getTime());
    expect(clockFire.get("rem-b")?.getTime()).toBe(fireAt.getTime());
    expect(recordAuditEventMock).not.toHaveBeenCalled();
  });

  it("Keep-Clock: RESCHEDULE with keep_reminder_time skips clock shift", async () => {
    itemFindUnique.mockImplementation(
      async (args: { where: Record<string, unknown>; select?: unknown }) => {
        const id = String(args.where.id ?? "");
        if (id === JOB_ID) {
          return { id: JOB_ID, deletedAt: null, data: {}, reminderId: null };
        }
        if (args.select) {
          return { linkedReminderId: "rem-linked", reminderId: "rem-fk" };
        }
        return {
          ...authzLive(ITEM_A),
          reminderId: "rem-fk",
          linkedReminderId: "rem-linked",
        };
      },
    );
    linkFindMany.mockResolvedValue([{ reminderId: "rem-join" }]);
    reminderFindMany.mockResolvedValue([
      oneShotClock("rem-fk", fireAt),
      oneShotClock("rem-linked", fireAt),
      oneShotClock("rem-join", fireAt),
    ]);

    const classification = classifyOverdueStaleResolution({
      jobs: [
        overdueJob({
          meta: {
            ...overdueJob().meta,
            overdueItemIds: [ITEM_A],
            overdueTitles: ["לקנות חלב"],
          },
        }),
      ],
      jobActions: [answer()],
      listActions: updateLists({ [ITEM_A]: TODAY }, new Set([ITEM_A])),
      todayYmd: TODAY,
    });
    expect(classification.intent).toBe("RESCHEDULE");
    expect(classification.keepReminderTimeById[ITEM_A]).toBe(true);

    const result = await resolveOverdueStaleLifecycle({
      userId: "u1",
      speakerId: SPEAKER,
      actorIsOwner: false,
      classification,
      now: new Date("2026-11-28T10:00:00.000Z"),
    });
    expect(result.ok).toBe(true);
    expect(reminderUpdate).not.toHaveBeenCalled();
    expect(itemUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: ITEM_A },
        data: expect.objectContaining({
          data: expect.objectContaining({ "תאריך לביצוע": TODAY }),
        }),
      }),
    );
  });

  it("shiftLinkedClocksForTaskMove with db uses the transaction client", async () => {
    itemFindUnique.mockImplementation(
      async (args: { where: Record<string, unknown>; select?: unknown }) => {
        if (args.select) {
          return { linkedReminderId: "rem-linked", reminderId: "rem-fk" };
        }
        // No worker-task rows for these clocks — sync is a no-op.
        return null;
      },
    );
    linkFindMany.mockResolvedValue([{ reminderId: "rem-join" }]);
    reminderFindMany.mockResolvedValue([
      oneShotClock("rem-fk", fireAt),
      oneShotClock("rem-linked", fireAt),
      oneShotClock("rem-join", fireAt),
    ]);

    const shifted = await shiftLinkedClocksForTaskMove({
      listItemId: ITEM_A,
      before: { "תאריך לביצוע": "2026-11-20" },
      after: { "תאריך לביצוע": TODAY },
      userId: "u1",
      actorEmployeeId: SPEAKER,
      now: new Date("2026-11-28T10:00:00.000Z"),
      db: tx as never,
    });
    expect(shifted.map((s) => s.reminderId).sort()).toEqual(
      ["rem-fk", "rem-join", "rem-linked"].sort(),
    );
    // db set → audit deferred
    expect(recordAuditEventMock).not.toHaveBeenCalled();
  });
});

describe("reminder invariants (speaker-safe cancel)", () => {
  beforeEach(() => {
    itemFindUnique.mockReset();
    itemFindMany.mockReset();
    itemUpdateMany.mockReset().mockResolvedValue({ count: 1 });
    reminderFindFirst.mockReset();
    reminderFindMany.mockReset();
    reminderUpdate.mockReset().mockResolvedValue({});
    linkFindMany.mockReset().mockResolvedValue([]);
    linkDeleteMany.mockReset().mockResolvedValue({ count: 0 });
  });

  it("reminders.remove never soft-deletes speaker task via reminderId", async () => {
    itemFindMany.mockResolvedValue([
      {
        id: "speaker-task-1",
        itemKey: "לקנות חלב",
        data: { "שם משימה": "לקנות חלב" },
        reminderId: "rem-1",
        list: { employeeId: SPEAKER, listType: "tasks" },
      },
      {
        id: "lucy-worker-1",
        itemKey: "להזכיר",
        data: { "שם משימה": "להזכיר לקנות חלב" },
        reminderId: "rem-1",
        list: { employeeId: "lucy-1", listType: "tasks" },
      },
    ]);
    reminderUpdate.mockResolvedValue({ id: "rem-1", status: "cancelled" });

    const removed = await removeReminderAndLinkedWorkerTask({
      id: "rem-1",
      workerItemId: "lucy-worker-1",
      userId: "u1",
      actorEmployeeId: SPEAKER,
      label: "לקנות חלב",
    });

    expect(removed.map((r) => r.id)).toEqual(["lucy-worker-1"]);
    const softDeleteBatches = itemUpdateMany.mock.calls.filter(
      (call: unknown[]) =>
        Boolean((call[0] as { data?: { deletedAt?: unknown } })?.data?.deletedAt),
    );
    for (const call of softDeleteBatches) {
      const ids = (call[0] as { where: { id: { in: string[] } } }).where.id.in;
      expect(ids).not.toContain("speaker-task-1");
    }
  });
});
