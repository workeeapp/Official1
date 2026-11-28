/**
 * Overdue/Stale A+B + Reminder↔Task guards against approved workee_test.
 *
 * Harness reuse:
 * - `createHarnessAccount` / `destroyHarnessAccount` (run-multi-turn)
 * - `assertApprovedEvalDatabaseUrl` + eval-db vitest config (`setup-eval-env`)
 * - Stub LLM + WhatsApp/reminder-fire spies (progress-arbitration pattern)
 *
 * Isolation: fresh user per account; cleanup deletes reminders/lists/employees/user.
 * Real Prisma `$transaction` rollback: RESCHEDULE mid-shift forced throw after first
 * item's real tx writes; assert DB unchanged.
 *
 * Run: npm run test:eval-db -- tests/overdue-stale-reschedule.eval-db.test.ts
 *
 * No Live WhatsApp, no production DB, no migrations.
 */
import { randomUUID } from "node:crypto";
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import type { LlmJobAction, LlmListAction, PublicEmployee } from "@workee/shared";
import { prisma } from "../src/database/prisma.js";
import {
  createHarnessAccount,
  destroyHarnessAccount,
  type HarnessAccount,
} from "../src/eval/run-multi-turn.js";
import { assertApprovedEvalDatabaseUrl } from "../src/eval/studio-db-guard.js";
import { sendChatMessage } from "../src/services/chat.service.js";
import { JOB_META_KEY, type JobMeta } from "../src/services/job-meta.js";
import { setLlmClientForTests } from "../src/services/llm-client.js";
import {
  classifyOverdueStaleResolution,
  enforceOverdueStaleViewDumpIds,
  resolveOverdueStaleLifecycle,
} from "../src/services/overdue-stale-lifecycle.js";
import type { OpenJobRow } from "../src/services/jobs.service.js";
import {
  applyReminders,
  shiftLinkedClocksForTaskMove,
  syncLinkedWorkerTaskClock,
} from "../src/services/reminder.service.js";
import * as reminderService from "../src/services/reminder.service.js";
import * as reminderFire from "../src/services/reminder-fire.js";
import * as whatsappSend from "../src/services/whatsapp-send.js";
import { jerusalemYmd } from "../src/utils/relative-date.js";

const harnesses: HarnessAccount[] = [];

beforeAll(() => {
  assertApprovedEvalDatabaseUrl(process.env.DATABASE_URL);
  expect(process.env.WORKEE_EVAL_ENV_LOCKED).toBe("1");
  expect(process.env.WORKEE_DISABLE_WHATSAPP_OUTBOUND).toBe("1");
});

beforeEach(() => {
  vi.spyOn(whatsappSend, "sendWhatsAppText").mockResolvedValue("sent" as never);
  vi.spyOn(whatsappSend, "sendWhatsAppButtons").mockResolvedValue("sent" as never);
  vi.spyOn(reminderFire, "fireDueReminders").mockResolvedValue(0 as never);
  vi.spyOn(reminderFire, "scheduleSoon").mockImplementation(() => undefined);
});

afterAll(async () => {
  setLlmClientForTests(null);
  vi.restoreAllMocks();
  while (harnesses.length > 0) {
    const account = harnesses.pop();
    if (account) {
      await destroyHarnessAccount(account).catch(() => undefined);
    }
  }
});

async function openMember(partners: string[] = []) {
  const account = await createHarnessAccount("טל", {
    digitalWorker: true,
    partners,
  });
  harnesses.push(account);
  await prisma.user.update({
    where: { id: account.userId },
    data: { consentPending: false },
  });
  return {
    account,
    lucyId: account.digitalEmployeeId!,
    speakerId: account.employeeId,
  };
}

async function ensureTasksList(employeeId: string) {
  const existing = await prisma.employeeList.findFirst({
    where: {
      employeeId,
      listType: "tasks",
      name: "",
      deletedAt: null,
    },
  });
  if (existing) return existing.id;
  const created = await prisma.employeeList.create({
    data: {
      employeeId,
      listType: "tasks",
      name: "",
      scope: "personal",
      visibleTo: [employeeId],
    },
  });
  return created.id;
}

async function seedSpeakerTask(input: {
  listId: string;
  speakerId: string;
  title: string;
  dueYmd: string;
  reminderId?: string | null;
  linkedReminderId?: string | null;
}) {
  return prisma.employeeListItem.create({
    data: {
      listId: input.listId,
      itemKey: input.title,
      data: {
        "שם משימה": input.title,
        "תאריך לביצוע": input.dueYmd,
      },
      scope: "personal",
      visibleTo: [input.speakerId],
      addedById: input.speakerId,
      reminderId: input.reminderId ?? null,
      linkedReminderId: input.linkedReminderId ?? null,
    },
  });
}

async function seedLucyWorker(input: {
  lucyListId: string;
  lucyId: string;
  title: string;
  dueYmd: string;
  reminderId?: string | null;
}) {
  return prisma.employeeListItem.create({
    data: {
      listId: input.lucyListId,
      itemKey: input.title,
      data: {
        "שם משימה": input.title,
        "תאריך לביצוע": input.dueYmd,
        "שעה לביצוע": "09:00",
      },
      scope: "personal",
      visibleTo: [],
      reminderId: input.reminderId ?? null,
    },
  });
}

async function seedClock(input: {
  userId: string;
  ownerId: string;
  actorId: string;
  label: string;
  fireAt: Date;
  workerItemId?: string | null;
}) {
  return prisma.reminder.create({
    data: {
      userId: input.userId,
      ownerId: input.ownerId,
      actorId: input.actorId,
      itemKey: input.label,
      itemLabel: input.label,
      listType: "tasks",
      fireAt: input.fireAt,
      repeat: "once",
      pingIds: [input.ownerId],
      status: "active",
      workerItemId: input.workerItemId ?? null,
    },
  });
}

async function seedOverdueJob(input: {
  lucyId: string;
  speakerId: string;
  speakerName: string;
  itemIds: string[];
  titles: string[];
}) {
  const listId = await ensureTasksList(input.lucyId);
  const label = "משימות שעבר המועד";
  const meta: JobMeta = {
    kind: "job",
    askerId: input.speakerId,
    askerName: input.speakerName,
    subjectId: input.speakerId,
    subjectName: input.speakerName,
    ask: label,
    state: "open",
    createdAt: new Date().toISOString(),
    overdueItemIds: input.itemIds,
    overdueTitles: input.titles,
  };
  return prisma.employeeListItem.create({
    data: {
      listId,
      itemKey: label,
      data: {
        "שם משימה": label,
        [JOB_META_KEY]: meta,
      },
      scope: "shared",
      addedById: input.speakerId,
      visibleTo: [input.speakerId],
    },
  });
}

function asOpenJob(row: {
  id: string;
  data: unknown;
}): OpenJobRow {
  const data =
    row.data && typeof row.data === "object" && !Array.isArray(row.data)
      ? (row.data as Record<string, unknown>)
      : {};
  const meta = data[JOB_META_KEY] as JobMeta;
  return {
    id: row.id,
    label: String(data["שם משימה"] ?? ""),
    meta,
  };
}

function answerAction(jobId: string): LlmJobAction {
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

function updateLists(dates: Record<string, string>): LlmListAction[] {
  return [
    {
      action: "update",
      listType: "tasks",
      listName: "",
      targets: [],
      items: Object.entries(dates).map(([id, date]) => ({
        item_id: id,
        "תאריך לביצוע": date,
      })),
    },
  ];
}

function futureFire(daysAhead: number): Date {
  return new Date(Date.now() + daysAhead * 86_400_000);
}

describe("eval-db Overdue/Stale A+B + Reminder↔Task", () => {
  it(
    "atomic RESCHEDULE shifts join + linkedReminderId + reminderId clocks",
    async () => {
      const { account, lucyId, speakerId } = await openMember();
      const speakerListId = await ensureTasksList(speakerId);
      const lucyListId = await ensureTasksList(lucyId);
      const today = jerusalemYmd();
      const oldYmd = "2026-11-20";

      const clockFk = await seedClock({
        userId: account.userId,
        ownerId: speakerId,
        actorId: speakerId,
        label: `לקנות חלב ${oldYmd}`,
        fireAt: futureFire(5),
      });
      const clockLinked = await seedClock({
        userId: account.userId,
        ownerId: speakerId,
        actorId: speakerId,
        label: `ערב לפני ${oldYmd}`,
        fireAt: futureFire(4),
      });
      const clockJoin = await seedClock({
        userId: account.userId,
        ownerId: speakerId,
        actorId: speakerId,
        label: `בוקר ${oldYmd}`,
        fireAt: futureFire(6),
      });
      // reminder_id is unique per item — speaker owns reminderId FK;
      // Lucy worker is linked only via Reminders.workerItemId.
      const worker = await seedLucyWorker({
        lucyListId,
        lucyId,
        title: `להזכיר לקנות חלב ${oldYmd}`,
        dueYmd: oldYmd,
        reminderId: null,
      });
      await prisma.reminder.update({
        where: { id: clockFk.id },
        data: { workerItemId: worker.id },
      });

      const task = await seedSpeakerTask({
        listId: speakerListId,
        speakerId,
        title: "לקנות חלב",
        dueYmd: oldYmd,
        reminderId: clockFk.id,
        linkedReminderId: clockLinked.id,
      });
      await prisma.employeeListItemReminderLink.create({
        data: { listItemId: task.id, reminderId: clockJoin.id },
      });

      const job = await seedOverdueJob({
        lucyId,
        speakerId,
        speakerName: "טל",
        itemIds: [task.id],
        titles: ["לקנות חלב"],
      });

      const beforeFk = (await prisma.reminder.findUniqueOrThrow({ where: { id: clockFk.id } })).fireAt;
      const beforeLinked = (await prisma.reminder.findUniqueOrThrow({ where: { id: clockLinked.id } })).fireAt;
      const beforeJoin = (await prisma.reminder.findUniqueOrThrow({ where: { id: clockJoin.id } })).fireAt;

      const classification = classifyOverdueStaleResolution({
        jobs: [asOpenJob(job)],
        jobActions: [answerAction(job.id)],
        listActions: updateLists({ [task.id]: today }),
        todayYmd: today,
      });
      expect(classification.intent).toBe("RESCHEDULE");

      const result = await resolveOverdueStaleLifecycle({
        userId: account.userId,
        speakerId,
        actorIsOwner: true,
        classification,
      });
      expect(result.ok).toBe(true);

      const taskAfter = await prisma.employeeListItem.findUniqueOrThrow({
        where: { id: task.id },
      });
      expect(taskAfter.deletedAt).toBeNull();
      const taskData = taskAfter.data as Record<string, unknown>;
      expect(taskData["תאריך לביצוע"]).toBe(today);

      const jobAfter = await prisma.employeeListItem.findUniqueOrThrow({
        where: { id: job.id },
      });
      expect(jobAfter.deletedAt).not.toBeNull();

      const afterFk = (await prisma.reminder.findUniqueOrThrow({ where: { id: clockFk.id } })).fireAt;
      const afterLinked = (await prisma.reminder.findUniqueOrThrow({ where: { id: clockLinked.id } })).fireAt;
      const afterJoin = (await prisma.reminder.findUniqueOrThrow({ where: { id: clockJoin.id } })).fireAt;
      expect(afterFk.getTime()).toBeGreaterThan(beforeFk.getTime());
      expect(afterLinked.getTime()).toBeGreaterThan(beforeLinked.getTime());
      expect(afterJoin.getTime()).toBeGreaterThan(beforeJoin.getTime());

      const workerAfter = await prisma.employeeListItem.findUniqueOrThrow({
        where: { id: worker.id },
      });
      const workerData = workerAfter.data as Record<string, unknown>;
      expect(workerData["תאריך לביצוע"]).toBe(today);
    },
    60_000,
  );

  it(
    "forced mid-shift failure rolls back tasks, Lucy job, and all clocks (real $transaction)",
    async () => {
      const { account, lucyId, speakerId } = await openMember();
      const speakerListId = await ensureTasksList(speakerId);
      const today = jerusalemYmd();
      const oldYmd = "2026-11-18";

      const taskA = await seedSpeakerTask({
        listId: speakerListId,
        speakerId,
        title: "משימה א",
        dueYmd: oldYmd,
      });
      const taskB = await seedSpeakerTask({
        listId: speakerListId,
        speakerId,
        title: "משימה ב",
        dueYmd: oldYmd,
      });
      const clockA = await seedClock({
        userId: account.userId,
        ownerId: speakerId,
        actorId: speakerId,
        label: `א ${oldYmd}`,
        fireAt: futureFire(5),
      });
      const clockB = await seedClock({
        userId: account.userId,
        ownerId: speakerId,
        actorId: speakerId,
        label: `ב ${oldYmd}`,
        fireAt: futureFire(5),
      });
      await prisma.employeeListItem.update({
        where: { id: taskA.id },
        data: { reminderId: clockA.id },
      });
      await prisma.employeeListItem.update({
        where: { id: taskB.id },
        data: { reminderId: clockB.id },
      });
      const job = await seedOverdueJob({
        lucyId,
        speakerId,
        speakerName: "טל",
        itemIds: [taskA.id, taskB.id],
        titles: ["משימה א", "משימה ב"],
      });

      const snap = {
        taskADue: oldYmd,
        taskBDue: oldYmd,
        fireA: (await prisma.reminder.findUniqueOrThrow({ where: { id: clockA.id } })).fireAt.getTime(),
        fireB: (await prisma.reminder.findUniqueOrThrow({ where: { id: clockB.id } })).fireAt.getTime(),
        jobDeleted: null as Date | null,
      };

      const original = reminderService.shiftLinkedClocksForTaskMove;
      let calls = 0;
      const spy = vi
        .spyOn(reminderService, "shiftLinkedClocksForTaskMove")
        .mockImplementation(async (input) => {
          calls += 1;
          if (calls >= 2) {
            throw new Error("forced mid-shift failure");
          }
          return original(input);
        });

      const classification = classifyOverdueStaleResolution({
        jobs: [asOpenJob(job)],
        jobActions: [answerAction(job.id)],
        listActions: updateLists({
          [taskA.id]: today,
          [taskB.id]: today,
        }),
        todayYmd: today,
      });
      expect(classification.intent).toBe("RESCHEDULE");

      const result = await resolveOverdueStaleLifecycle({
        userId: account.userId,
        speakerId,
        actorIsOwner: true,
        classification,
      });
      spy.mockRestore();

      expect(result.ok).toBe(false);
      expect(result.reason).toBe("tx_failed");
      expect(calls).toBeGreaterThanOrEqual(2);

      const taskAAfter = await prisma.employeeListItem.findUniqueOrThrow({
        where: { id: taskA.id },
      });
      const taskBAfter = await prisma.employeeListItem.findUniqueOrThrow({
        where: { id: taskB.id },
      });
      expect((taskAAfter.data as Record<string, unknown>)["תאריך לביצוע"]).toBe(
        snap.taskADue,
      );
      expect((taskBAfter.data as Record<string, unknown>)["תאריך לביצוע"]).toBe(
        snap.taskBDue,
      );
      expect(taskAAfter.deletedAt).toBeNull();
      expect(taskBAfter.deletedAt).toBeNull();

      const jobAfter = await prisma.employeeListItem.findUniqueOrThrow({
        where: { id: job.id },
      });
      expect(jobAfter.deletedAt).toBeNull();

      const fireAAfter = (await prisma.reminder.findUniqueOrThrow({ where: { id: clockA.id } })).fireAt.getTime();
      const fireBAfter = (await prisma.reminder.findUniqueOrThrow({ where: { id: clockB.id } })).fireAt.getTime();
      expect(fireAAfter).toBe(snap.fireA);
      expect(fireBAfter).toBe(snap.fireB);
    },
    60_000,
  );

  it(
    "CLOSE soft-deletes speaker tasks + job; authz refuses foreign task with no mutate",
    async () => {
      const { account, lucyId, speakerId } = await openMember();
      const other = await openMember();
      const speakerListId = await ensureTasksList(speakerId);
      const otherListId = await ensureTasksList(other.speakerId);

      const own = await seedSpeakerTask({
        listId: speakerListId,
        speakerId,
        title: "שלי",
        dueYmd: "2026-11-10",
      });
      const foreign = await seedSpeakerTask({
        listId: otherListId,
        speakerId: other.speakerId,
        title: "זרה",
        dueYmd: "2026-11-10",
      });
      const clock = await seedClock({
        userId: account.userId,
        ownerId: speakerId,
        actorId: speakerId,
        label: "שלי clock",
        fireAt: futureFire(3),
      });
      await prisma.employeeListItem.update({
        where: { id: own.id },
        data: { reminderId: clock.id },
      });

      const closeJob = await seedOverdueJob({
        lucyId,
        speakerId,
        speakerName: "טל",
        itemIds: [own.id],
        titles: ["שלי"],
      });
      const closeClass = classifyOverdueStaleResolution({
        jobs: [asOpenJob(closeJob)],
        jobActions: [answerAction(closeJob.id)],
        listActions: removeLists([own.id]),
        todayYmd: jerusalemYmd(),
      });
      expect(closeClass.intent).toBe("CLOSE");
      expect(
        (
          await resolveOverdueStaleLifecycle({
            userId: account.userId,
            speakerId,
            actorIsOwner: true,
            classification: closeClass,
          })
        ).ok,
      ).toBe(true);
      expect(
        (await prisma.employeeListItem.findUniqueOrThrow({ where: { id: own.id } }))
          .deletedAt,
      ).not.toBeNull();
      expect(
        (await prisma.reminder.findUniqueOrThrow({ where: { id: clock.id } })).status,
      ).toBe("cancelled");

      const forbiddenJob = await seedOverdueJob({
        lucyId,
        speakerId,
        speakerName: "טל",
        itemIds: [foreign.id],
        titles: ["זרה"],
      });
      const forbiddenClass = classifyOverdueStaleResolution({
        jobs: [asOpenJob(forbiddenJob)],
        jobActions: [answerAction(forbiddenJob.id)],
        listActions: removeLists([foreign.id]),
        todayYmd: jerusalemYmd(),
      });
      const forbidden = await resolveOverdueStaleLifecycle({
        userId: account.userId,
        speakerId,
        actorIsOwner: false,
        classification: forbiddenClass,
      });
      expect(forbidden).toEqual({ ok: false, reason: "forbidden" });
      expect(
        (await prisma.employeeListItem.findUniqueOrThrow({ where: { id: foreign.id } }))
          .deletedAt,
      ).toBeNull();
    },
    60_000,
  );

  it("VIEW refuses foreign dump ids without mutating tasks", async () => {
    const { lucyId, speakerId } = await openMember();
    const speakerListId = await ensureTasksList(speakerId);
    const task = await seedSpeakerTask({
      listId: speakerListId,
      speakerId,
      title: "צפייה",
      dueYmd: "2026-11-10",
    });
    const job = await seedOverdueJob({
      lucyId,
      speakerId,
      speakerName: "טל",
      itemIds: [task.id],
      titles: ["צפייה"],
    });
    const classification = classifyOverdueStaleResolution({
      jobs: [asOpenJob(job)],
      jobActions: [],
      listActions: [],
      showDumpIds: ["not-in-ref"],
      todayYmd: jerusalemYmd(),
    });
    expect(classification.viewRefused).toBe(true);
    expect(enforceOverdueStaleViewDumpIds(["not-in-ref"], classification)).toEqual(
      [],
    );
    expect(
      (await prisma.employeeListItem.findUniqueOrThrow({ where: { id: task.id } }))
        .deletedAt,
    ).toBeNull();
  });

  it(
    "Option C: raise buttons stamp overdueOffered; non-raise does not",
    async () => {
      // Fresh accounts so each first turn still has needsContext=true.
      const quiet = await openMember();
      const quietList = await ensureTasksList(quiet.speakerId);
      const quietTask = await seedSpeakerTask({
        listId: quietList,
        speakerId: quiet.speakerId,
        title: "חלב",
        dueYmd: "2026-11-01",
      });
      const quietJob = await seedOverdueJob({
        lucyId: quiet.lucyId,
        speakerId: quiet.speakerId,
        speakerName: "טל",
        itemIds: [quietTask.id],
        titles: ["חלב"],
      });
      setLlmClientForTests({
        async createConversation() {
          return `conv-${randomUUID()}`;
        },
        async createResponse() {
          return {
            reply: JSON.stringify({
              responses: [{ text: "שלום.", buttons: [] }],
              metadata: {},
            }),
            raw: {},
          };
        },
      });
      await sendChatMessage({
        userId: quiet.account.userId,
        employeeId: quiet.speakerId,
        digitalEmployeeId: quiet.lucyId,
        message: "היי",
      });
      const afterQuiet = await prisma.employeeListItem.findUniqueOrThrow({
        where: { id: quietJob.id },
      });
      const quietMeta = (afterQuiet.data as Record<string, unknown>)[
        JOB_META_KEY
      ] as JobMeta;
      expect(quietMeta.overdueOffered).not.toBe(true);

      const raise = await openMember();
      const raiseList = await ensureTasksList(raise.speakerId);
      const raiseTask = await seedSpeakerTask({
        listId: raiseList,
        speakerId: raise.speakerId,
        title: "חלב",
        dueYmd: "2026-11-01",
      });
      const raiseJob = await seedOverdueJob({
        lucyId: raise.lucyId,
        speakerId: raise.speakerId,
        speakerName: "טל",
        itemIds: [raiseTask.id],
        titles: ["חלב"],
      });
      setLlmClientForTests({
        async createConversation() {
          return `conv-${randomUUID()}`;
        },
        async createResponse() {
          return {
            reply: JSON.stringify({
              responses: [
                {
                  text: "יש משימות שעבר המועד.",
                  buttons: [
                    { label: "סגירה", command: "סגירה" },
                    { label: "עדכן מועד להיום", command: "עדכן מועד להיום" },
                  ],
                },
              ],
              metadata: {},
            }),
            raw: {},
          };
        },
      });
      await sendChatMessage({
        userId: raise.account.userId,
        employeeId: raise.speakerId,
        digitalEmployeeId: raise.lucyId,
        message: "היי",
      });
      const afterRaise = await prisma.employeeListItem.findUniqueOrThrow({
        where: { id: raiseJob.id },
      });
      const raiseMeta = (afterRaise.data as Record<string, unknown>)[
        JOB_META_KEY
      ] as JobMeta;
      expect(raiseMeta.overdueOffered).toBe(true);
    },
    60_000,
  );

  it(
    "Reminder→Task: applyReminders update without workerItemId leaves speaker task untouched",
    async () => {
      const { account, speakerId } = await openMember();
      const speakerListId = await ensureTasksList(speakerId);
      const oldYmd = "2026-11-15";
      const clock = await seedClock({
        userId: account.userId,
        ownerId: speakerId,
        actorId: speakerId,
        label: "תזכורת בלי worker",
        fireAt: futureFire(8),
      });
      const task = await seedSpeakerTask({
        listId: speakerListId,
        speakerId,
        title: "משימת דובר",
        dueYmd: oldYmd,
        reminderId: clock.id,
      });
      await prisma.employeeListItem.update({
        where: { id: task.id },
        data: {
          data: {
            "שם משימה": "משימת דובר",
            "תאריך לביצוע": oldYmd,
            "שעה לביצוע": "09:00",
          },
        },
      });

      const actor = account.actor as PublicEmployee;
      const result = await applyReminders({
        userId: account.userId,
        actor,
        employees: [actor],
        reminders: [
          {
            action: "update",
            item: "תזכורת בלי worker",
            listType: "tasks",
            date: "",
            time: "18:00",
            repeat: "once",
            ping: [],
            about: [],
            targets: [],
            text: "טקסט חדש",
            inSeconds: null,
            everyCount: null,
            everyUnit: null,
            weekdays: null,
            confirmed: false,
            compose: false,
            composeSource: "",
            composeLookbackHours: 0,
            composePlace: "",
            reminderId: clock.id,
          },
        ],
      });
      expect(result.saved.length).toBeGreaterThan(0);

      const taskAfter = await prisma.employeeListItem.findUniqueOrThrow({
        where: { id: task.id },
      });
      const data = taskAfter.data as Record<string, unknown>;
      expect(data["תאריך לביצוע"]).toBe(oldYmd);
      expect(data["שם משימה"]).toBe("משימת דובר");
      expect(data["שעה לביצוע"]).toBe("09:00");
      expect(data.__recurrence).toBeUndefined();
      expect(data["חוזר"]).toBeUndefined();
    },
    60_000,
  );

  it(
    "Task→Reminder shift still moves clocks; digital-kind guards block human workerItemId",
    async () => {
      const { account, lucyId, speakerId } = await openMember();
      const speakerListId = await ensureTasksList(speakerId);
      const lucyListId = await ensureTasksList(lucyId);
      const oldYmd = "2026-11-05";
      const newYmd = "2026-11-12";

      const worker = await seedLucyWorker({
        lucyListId,
        lucyId,
        title: `להזכיר תור ${oldYmd}`,
        dueYmd: oldYmd,
      });
      const clock = await seedClock({
        userId: account.userId,
        ownerId: speakerId,
        actorId: speakerId,
        label: `תור ${oldYmd}`,
        fireAt: new Date("2026-11-04T19:00:00.000Z"),
        workerItemId: worker.id,
      });
      const task = await seedSpeakerTask({
        listId: speakerListId,
        speakerId,
        title: "תור",
        dueYmd: oldYmd,
        reminderId: clock.id,
      });

      const beforeFire = (await prisma.reminder.findUniqueOrThrow({ where: { id: clock.id } })).fireAt;
      const shifted = await shiftLinkedClocksForTaskMove({
        listItemId: task.id,
        before: { "תאריך לביצוע": oldYmd },
        after: { "תאריך לביצוע": newYmd },
        userId: account.userId,
        actorEmployeeId: speakerId,
        now: new Date("2026-11-01T08:00:00.000Z"),
      });
      expect(shifted.map((s) => s.reminderId)).toEqual([clock.id]);
      const afterFire = (await prisma.reminder.findUniqueOrThrow({ where: { id: clock.id } })).fireAt;
      expect(afterFire.getTime()).toBeGreaterThan(beforeFire.getTime());
      const workerAfter = await prisma.employeeListItem.findUniqueOrThrow({
        where: { id: worker.id },
      });
      expect((workerAfter.data as Record<string, unknown>)["תאריך לביצוע"]).toBe(
        newYmd,
      );

      // Digital-kind guard: human id passed as workerItemId must no-op.
      const humanSnapshot = await prisma.employeeListItem.findUniqueOrThrow({
        where: { id: task.id },
      });
      await syncLinkedWorkerTaskClock({
        reminderId: clock.id,
        workerItemId: task.id,
        fireAt: futureFire(10),
        rule: { freq: "interval", interval: 1, unit: "days" },
      });
      const humanAfter = await prisma.employeeListItem.findUniqueOrThrow({
        where: { id: task.id },
      });
      expect(humanAfter.data).toEqual(humanSnapshot.data);
      expect(humanAfter.itemKey).toBe(humanSnapshot.itemKey);
    },
    60_000,
  );
});
