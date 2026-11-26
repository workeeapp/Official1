/**
 * Lucy-owned WATCH vs Self-nudge ownership (eval-db / production path).
 *
 *   npm run test:eval-db -- tests/lucy-watch-ownership.eval-db.test.ts
 */
import { randomUUID } from "node:crypto";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { emptyLlmMetadata } from "@workee/shared";
import { prisma } from "../src/database/prisma.js";
import { setLlmClientForTests } from "../src/services/llm-client.js";
import { sendChatMessage } from "../src/services/chat.service.js";
import { evaluateComposeCondition } from "../src/services/compose-condition.js";
import {
  ensureLucyWatchWorkerLinks,
  softDeleteProvenSameTurnWatchOrphans,
} from "../src/services/reminder.service.js";
import * as whatsappSend from "../src/services/whatsapp-send.js";
import * as reminderFire from "../src/services/reminder-fire.js";
import {
  assertEvalDbAndGtfsUntouched,
  cleanupHarnessAccount,
  createHarnessAccount,
  ensureLucy,
  type HarnessAccount,
} from "./helpers/eval-live-provider-harness.js";

const RUN = randomUUID().slice(0, 8);
const WATCH_LABEL = `להתריע אם SOLT-eval-${RUN} יורד מתחת ל־18`;
const WORKER_LABEL = `לעקוב אם SOLT-eval-${RUN} יורד מתחת ל־18`;
const SELF_NUDGE_LABEL = `לבדוק SOLT-eval-${RUN} מחר`;

function stubLlmQueue(payloads: unknown[]) {
  let i = 0;
  return {
    async createConversation() {
      return `conv-${randomUUID()}`;
    },
    async createResponse() {
      const payload = payloads[Math.min(i, payloads.length - 1)]!;
      i += 1;
      return { reply: JSON.stringify(payload), raw: {} };
    },
  };
}

function watchReply(input: {
  spoken: string;
  lists?: unknown[];
  reminders?: unknown[];
}) {
  return {
    responses: [{ text: input.spoken }],
    metadata: {
      ...emptyLlmMetadata(),
      lists: input.lists ?? [],
      reminders: input.reminders ?? [],
    },
  };
}

describe(`Lucy WATCH ownership ${RUN}`, () => {
  let account: HarnessAccount | null = null;
  let whatsappTextSpy: ReturnType<typeof vi.spyOn> | null = null;
  let fireDueSpy: ReturnType<typeof vi.spyOn> | null = null;
  let scheduleSoonSpy: ReturnType<typeof vi.spyOn> | null = null;

  beforeAll(async () => {
    await assertEvalDbAndGtfsUntouched();
  }, 30_000);

  beforeEach(async () => {
    await assertEvalDbAndGtfsUntouched();
  });

  afterEach(async () => {
    setLlmClientForTests(null);
    whatsappTextSpy?.mockRestore();
    fireDueSpy?.mockRestore();
    scheduleSoonSpy?.mockRestore();
    whatsappTextSpy = null;
    fireDueSpy = null;
    scheduleSoonSpy = null;
    if (account) {
      await cleanupHarnessAccount(account);
      account = null;
    }
  });

  function silenceOutbound() {
    whatsappTextSpy = vi
      .spyOn(whatsappSend, "sendWhatsAppText")
      .mockResolvedValue("wamid-test");
    fireDueSpy = vi
      .spyOn(reminderFire, "fireDueReminders")
      .mockResolvedValue(0);
    scheduleSoonSpy = vi
      .spyOn(reminderFire, "scheduleSoon")
      .mockImplementation(() => undefined);
  }

  it(
    "WATCH with empty targets: Lucy worker + linked clock; no speaker tracking",
    async () => {
      account = await createHarnessAccount("טל");
      const lucyId = await ensureLucy(account);
      silenceOutbound();

      setLlmClientForTests(
        stubLlmQueue([
          watchReply({
            spoken: "שמרתי מעקב על SOLT.",
            lists: [
              {
                action: "add",
                list_type: "tasks",
                list_name: "",
                targets: [],
                items: [{ "שם משימה": WORKER_LABEL }],
              },
            ],
            reminders: [
              {
                action: "add",
                item: WATCH_LABEL,
                text: "SOLT ירד",
                compose: true,
                compose_source: "market",
                compose_place: "SOLT",
                compose_condition: {
                  type: "market_price",
                  op: "lte",
                  value: 18,
                },
                watch_once: true,
                recurrence: { freq: "interval", interval: 5, unit: "minutes" },
                ping: ["טל"],
              },
            ],
          }),
        ]),
      );

      await sendChatMessage({
        userId: account.userId,
        employeeId: account.employeeId,
        digitalEmployeeId: lucyId,
        message: "תעקבי אחרי SOLT ותעדכני אותי כשיגיע ל־18",
      });

      const clocks = await prisma.reminder.findMany({
        where: {
          userId: account.userId,
          itemLabel: WATCH_LABEL,
          status: "active",
        },
      });
      expect(clocks).toHaveLength(1);
      const clock = clocks[0]!;
      expect(clock.workerItemId).toBeTruthy();
      expect(clock.watchOnce).toBe(true);

      const worker = await prisma.employeeListItem.findUnique({
        where: { id: clock.workerItemId! },
        include: { list: true },
      });
      expect(worker?.deletedAt).toBeNull();
      expect(worker?.list.employeeId).toBe(lucyId);
      expect(worker?.reminderId).toBe(clock.id);

      const speakerTracking = await prisma.employeeListItem.findMany({
        where: {
          deletedAt: null,
          itemKey: { contains: `SOLT-eval-${RUN}` },
          list: {
            employeeId: account.employeeId,
            listType: "tasks",
            deletedAt: null,
          },
        },
      });
      expect(speakerTracking).toHaveLength(0);
    },
    30_000,
  );

  it(
    "WATCH reminder-only (no lists): engine creates Lucy worker + link",
    async () => {
      account = await createHarnessAccount("טל");
      const lucyId = await ensureLucy(account);
      silenceOutbound();
      const label = `מעקב SOLT-only-${RUN}`;

      setLlmClientForTests(
        stubLlmQueue([
          watchReply({
            spoken: "מעקב פעיל.",
            reminders: [
              {
                action: "add",
                item: label,
                text: "SOLT",
                compose: true,
                compose_source: "market",
                compose_place: "SOLT",
                compose_condition: {
                  type: "market_price",
                  op: "eq",
                  value: 12,
                },
                watch_once: true,
                recurrence: { freq: "interval", interval: 5, unit: "minutes" },
                ping: ["טל"],
              },
            ],
          }),
        ]),
      );

      await sendChatMessage({
        userId: account.userId,
        employeeId: account.employeeId,
        digitalEmployeeId: lucyId,
        message: "תתריעי כש־SOLT מגיע ל־12",
      });

      const clock = await prisma.reminder.findFirst({
        where: { userId: account.userId, itemLabel: label, status: "active" },
      });
      expect(clock?.workerItemId).toBeTruthy();
      const worker = await prisma.employeeListItem.findUnique({
        where: { id: clock!.workerItemId! },
        include: { list: true },
      });
      expect(worker?.list.employeeId).toBe(lucyId);
      expect(worker?.reminderId).toBe(clock!.id);
    },
    30_000,
  );

  it(
    "Self-nudge: exactly one speaker task + one linked reminder; no Lucy worker / no להזכיר duplicate",
    async () => {
      account = await createHarnessAccount("טל");
      const lucyId = await ensureLucy(account);
      silenceOutbound();

      setLlmClientForTests(
        stubLlmQueue([
          watchReply({
            spoken: "אזכיר לך מחר.",
            lists: [
              {
                action: "add",
                list_type: "tasks",
                list_name: "",
                targets: [],
                items: [
                  {
                    "שם משימה": SELF_NUDGE_LABEL,
                    "תאריך לביצוע": "2099-12-01",
                    remind: {
                      date: "2099-12-01",
                      time: "09:00",
                      ping: ["טל"],
                      text: SELF_NUDGE_LABEL,
                    },
                  },
                ],
              },
            ],
          }),
        ]),
      );

      await sendChatMessage({
        userId: account.userId,
        employeeId: account.employeeId,
        digitalEmployeeId: lucyId,
        message: "תזכירי לי לבדוק את SOLT מחר ב־9",
      });

      const clocks = await prisma.reminder.findMany({
        where: {
          userId: account.userId,
          status: "active",
          itemLabel: SELF_NUDGE_LABEL,
        },
      });
      expect(clocks).toHaveLength(1);
      expect(clocks[0]?.workerItemId).toBeNull();
      expect(clocks[0]?.composeCondition).toBeNull();

      const speakerLive = await prisma.employeeListItem.findMany({
        where: {
          deletedAt: null,
          list: {
            employeeId: account.employeeId,
            listType: "tasks",
            deletedAt: null,
          },
        },
        include: {
          list: true,
          reminderLinks: true,
        },
      });
      expect(speakerLive).toHaveLength(1);
      expect(speakerLive[0]?.list.employeeId).toBe(account.employeeId);
      const linked =
        speakerLive[0]?.reminderId === clocks[0]!.id ||
        speakerLive[0]?.linkedReminderId === clocks[0]!.id ||
        speakerLive[0]?.reminderLinks.some(
          (link) => link.reminderId === clocks[0]!.id,
        );
      expect(linked).toBe(true);

      const lucyTasks = await prisma.employeeListItem.findMany({
        where: {
          deletedAt: null,
          list: { employeeId: lucyId, listType: "tasks", deletedAt: null },
        },
      });
      expect(lucyTasks).toHaveLength(0);
    },
    30_000,
  );

  it("Quiet Skip unchanged for market_not_holding", () => {
    const gate = evaluateComposeCondition({
      condition: { type: "market_price", op: "lte", value: 18 },
      facts: { marketPrice: 40 },
      lastReportSha: "market:above",
      alertWhileHolding: false,
    });
    expect(gate.skipSend).toBe(true);
    expect(gate.skipReason).toBe("market_not_holding");
  });

  it(
    "watch_once=true: forceDone settle closes clock and soft-deletes Lucy worker",
    async () => {
      account = await createHarnessAccount("טל");
      const lucyId = await ensureLucy(account);
      silenceOutbound();

      const label = `SOLT-once-close-${RUN}`;
      setLlmClientForTests(
        stubLlmQueue([
          watchReply({
            spoken: "שמרתי.",
            lists: [
              {
                action: "add",
                list_type: "tasks",
                list_name: "",
                targets: ["לוסי"],
                items: [{ "שם משימה": label }],
              },
            ],
            reminders: [
              {
                action: "add",
                item: label,
                text: "ירד",
                compose: true,
                compose_source: "market",
                compose_place: "SOLT",
                compose_condition: {
                  type: "market_price",
                  op: "lte",
                  value: 18,
                },
                watch_once: true,
                recurrence: { freq: "interval", interval: 5, unit: "minutes" },
                ping: ["טל"],
              },
            ],
          }),
        ]),
      );

      await sendChatMessage({
        userId: account.userId,
        employeeId: account.employeeId,
        digitalEmployeeId: lucyId,
        message: "תעדכני כש־SOLT מתחת ל־18",
      });

      const clock = await prisma.reminder.findFirst({
        where: { userId: account.userId, itemLabel: label },
      });
      expect(clock?.workerItemId).toBeTruthy();
      const workerId = clock!.workerItemId!;

      await reminderFire.settleFiredReminder(
        {
          id: clock!.id,
          fireAt: clock!.fireAt,
          repeat: clock!.repeat,
          recurrence: clock!.recurrence,
          occurrencesFired: clock!.occurrencesFired,
          userId: clock!.userId,
          actorId: clock!.actorId,
          itemLabel: clock!.itemLabel,
        },
        new Date(),
        "sent",
        { forceDone: true },
      );

      const after = await prisma.reminder.findUnique({
        where: { id: clock!.id },
      });
      expect(after?.status).toBe("done");
      expect(after?.workerItemId).toBeNull();

      const worker = await prisma.employeeListItem.findUnique({
        where: { id: workerId },
      });
      expect(worker?.deletedAt).not.toBeNull();

      const speakerLeft = await prisma.employeeListItem.count({
        where: {
          deletedAt: null,
          itemKey: label,
          list: { employeeId: account.employeeId, listType: "tasks" },
        },
      });
      expect(speakerLeft).toBe(0);
    },
    30_000,
  );

  it(
    "watch_once=false mashov-style: worker stays linked after create",
    async () => {
      account = await createHarnessAccount("טל");
      const lucyId = await ensureLucy(account);
      silenceOutbound();
      const label = `משוב-eval-${RUN}`;

      setLlmClientForTests(
        stubLlmQueue([
          watchReply({
            spoken: "עוקבת אחרי משוב.",
            lists: [
              {
                action: "add",
                list_type: "tasks",
                list_name: "",
                targets: [],
                items: [{ "שם משימה": label }],
              },
            ],
            reminders: [
              {
                action: "add",
                item: label,
                text: "עדכון משוב",
                compose: true,
                compose_source: "mashov",
                compose_place: "יואב",
                compose_condition: { type: "mashov_new" },
                compose_aspects: ["grades", "behavior"],
                watch_once: false,
                recurrence: { freq: "interval", interval: 60, unit: "minutes" },
                ping: ["טל"],
              },
            ],
          }),
        ]),
      );

      await sendChatMessage({
        userId: account.userId,
        employeeId: account.employeeId,
        digitalEmployeeId: lucyId,
        message: "תעדכני אותי על עדכוני משוב של יואב",
      });

      const clock = await prisma.reminder.findFirst({
        where: { userId: account.userId, itemLabel: label, status: "active" },
      });
      expect(clock?.watchOnce).toBe(false);
      expect(clock?.workerItemId).toBeTruthy();
      const worker = await prisma.employeeListItem.findUnique({
        where: { id: clock!.workerItemId! },
        include: { list: true },
      });
      expect(worker?.deletedAt).toBeNull();
      expect(worker?.list.employeeId).toBe(lucyId);

      const speakerDup = await prisma.employeeListItem.count({
        where: {
          deletedAt: null,
          itemKey: label,
          list: { employeeId: account.employeeId, listType: "tasks" },
        },
      });
      expect(speakerDup).toBe(0);
    },
    30_000,
  );

  it(
    "WATCH + unrelated speaker chore: milk stays with speaker; watch worker on Lucy",
    async () => {
      account = await createHarnessAccount("טל");
      const lucyId = await ensureLucy(account);
      silenceOutbound();
      const watchLabel = `WATCH-milk-${RUN}`;
      const milkLabel = `לקנות חלב-${RUN}`;

      setLlmClientForTests(
        stubLlmQueue([
          watchReply({
            spoken: "שמרתי מעקב וגם הוספתי חלב.",
            lists: [
              {
                action: "add",
                list_type: "tasks",
                list_name: "",
                targets: [],
                items: [{ "שם משימה": watchLabel }],
              },
              {
                action: "add",
                list_type: "tasks",
                list_name: "",
                targets: [],
                items: [{ "שם משימה": milkLabel }],
              },
            ],
            reminders: [
              {
                action: "add",
                item: watchLabel,
                text: "SOLT",
                compose: true,
                compose_source: "market",
                compose_place: "SOLT",
                compose_condition: {
                  type: "market_price",
                  op: "lte",
                  value: 18,
                },
                watch_once: true,
                recurrence: { freq: "interval", interval: 5, unit: "minutes" },
                ping: ["טל"],
              },
            ],
          }),
        ]),
      );

      await sendChatMessage({
        userId: account.userId,
        employeeId: account.employeeId,
        digitalEmployeeId: lucyId,
        message: "תעקבי אחרי SOLT ל־18 ותוסיפי לקניות חלב למשימות",
      });

      const milk = await prisma.employeeListItem.findMany({
        where: {
          deletedAt: null,
          itemKey: { contains: milkLabel },
          list: {
            employeeId: account.employeeId,
            listType: "tasks",
            deletedAt: null,
          },
        },
      });
      expect(milk.length).toBeGreaterThanOrEqual(1);

      const milkOnLucy = await prisma.employeeListItem.count({
        where: {
          deletedAt: null,
          itemKey: { contains: milkLabel },
          list: { employeeId: lucyId, listType: "tasks", deletedAt: null },
        },
      });
      expect(milkOnLucy).toBe(0);

      const clock = await prisma.reminder.findFirst({
        where: {
          userId: account.userId,
          itemLabel: watchLabel,
          status: "active",
        },
      });
      expect(clock?.workerItemId).toBeTruthy();
      const worker = await prisma.employeeListItem.findUnique({
        where: { id: clock!.workerItemId! },
        include: { list: true },
      });
      expect(worker?.list.employeeId).toBe(lucyId);
    },
    30_000,
  );

  it(
    "WATCH alone (production shape list_type reminders + targets לוסי): one Lucy worker, zero speaker tracking",
    async () => {
      account = await createHarnessAccount("טל");
      const lucyId = await ensureLucy(account);
      silenceOutbound();
      const label = `לעקוב אם SOLT-prod-${RUN} יורד מתחת ל־0.01`;
      const clockLabel = `לעדכן את טל אם SOLT-prod-${RUN} יורד מתחת ל־0.01`;

      setLlmClientForTests(
        stubLlmQueue([
          {
            responses: [{ text: "התחלתי לעקוב." }],
            metadata: {
              ...emptyLlmMetadata(),
              lists: [
                {
                  action: "add",
                  list_type: "tasks",
                  list_name: "",
                  targets: ["לוסי"],
                  items: [{ "שם משימה": label }],
                },
                {
                  action: "add",
                  list_type: "reminders",
                  list_name: "",
                  items: [
                    {
                      item: clockLabel,
                      ping: ["טל"],
                      compose: true,
                      compose_source: "market",
                      compose_place: "SOLT",
                      text: clockLabel,
                      compose_condition: {
                        type: "market_price",
                        op: "lt",
                        value: 0.01,
                      },
                      watch_once: true,
                      recurrence: {
                        freq: "interval",
                        interval: 5,
                        unit: "minutes",
                      },
                    },
                  ],
                },
              ],
            },
          },
        ]),
      );

      await sendChatMessage({
        userId: account.userId,
        employeeId: account.employeeId,
        digitalEmployeeId: lucyId,
        message: `תעקבי אחרי SOLT — תעדכני אותי אם יורד מתחת ל־0.01 (${RUN})`,
      });

      const clocks = await prisma.reminder.findMany({
        where: {
          userId: account.userId,
          status: "active",
          OR: [
            { itemLabel: clockLabel },
            { itemLabel: label },
            { itemKey: { contains: `SOLT-prod-${RUN}` } },
          ],
        },
      });
      expect(clocks).toHaveLength(1);
      expect(clocks[0]?.workerItemId).toBeTruthy();

      const worker = await prisma.employeeListItem.findUnique({
        where: { id: clocks[0]!.workerItemId! },
        include: { list: true },
      });
      expect(worker?.deletedAt).toBeNull();
      expect(worker?.list.employeeId).toBe(lucyId);
      expect(worker?.reminderId).toBe(clocks[0]!.id);

      const lucyLive = await prisma.employeeListItem.findMany({
        where: {
          deletedAt: null,
          list: { employeeId: lucyId, listType: "tasks", deletedAt: null },
        },
      });
      expect(lucyLive).toHaveLength(1);

      const speakerTracking = await prisma.employeeListItem.findMany({
        where: {
          deletedAt: null,
          list: {
            employeeId: account.employeeId,
            listType: "tasks",
            deletedAt: null,
          },
          OR: [
            { itemKey: { contains: `SOLT-prod-${RUN}` } },
            { itemKey: { contains: "לעקוב" } },
            { itemKey: { contains: "לעדכן" } },
          ],
        },
      });
      expect(speakerTracking).toHaveLength(0);
    },
    30_000,
  );

  it(
    "WATCH + shopping milk same turn: both persist on correct owners",
    async () => {
      account = await createHarnessAccount("טל");
      const lucyId = await ensureLucy(account);
      silenceOutbound();
      const watchLabel = `מעקב SOLT-milk-${RUN}`;
      const milkMarker = `חלב-milk-${RUN}`;

      setLlmClientForTests(
        stubLlmQueue([
          {
            responses: [{ text: "שמרתי מעקב והוספתי חלב." }],
            metadata: {
              ...emptyLlmMetadata(),
              lists: [
                {
                  action: "add",
                  list_type: "tasks",
                  list_name: "",
                  targets: ["לוסי"],
                  items: [{ "שם משימה": watchLabel }],
                },
                {
                  action: "add",
                  list_type: "shopping",
                  list_name: "",
                  items: [{ "שם פריט": milkMarker, כמות: 1 }],
                },
                {
                  action: "add",
                  list_type: "reminders",
                  list_name: "",
                  items: [
                    {
                      item: watchLabel,
                      ping: ["טל"],
                      compose: true,
                      compose_source: "market",
                      compose_place: "SOLT",
                      compose_condition: {
                        type: "market_price",
                        op: "lt",
                        value: 0.01,
                      },
                      watch_once: true,
                      recurrence: {
                        freq: "interval",
                        interval: 5,
                        unit: "minutes",
                      },
                    },
                  ],
                },
              ],
            },
          },
        ]),
      );

      await sendChatMessage({
        userId: account.userId,
        employeeId: account.employeeId,
        digitalEmployeeId: lucyId,
        message: `תעקבי אחרי SOLT וגם תוסיפי לי לקנות ${milkMarker}`,
      });

      const milk = await prisma.employeeListItem.findMany({
        where: {
          deletedAt: null,
          itemKey: { contains: milkMarker },
          list: {
            employeeId: account.employeeId,
            listType: "shopping",
            deletedAt: null,
          },
        },
      });
      expect(milk).toHaveLength(1);

      const milkOnLucy = await prisma.employeeListItem.count({
        where: {
          deletedAt: null,
          itemKey: { contains: milkMarker },
          list: { employeeId: lucyId, deletedAt: null },
        },
      });
      expect(milkOnLucy).toBe(0);

      const clock = await prisma.reminder.findFirst({
        where: {
          userId: account.userId,
          itemLabel: watchLabel,
          status: "active",
        },
      });
      expect(clock?.workerItemId).toBeTruthy();
      const worker = await prisma.employeeListItem.findUnique({
        where: { id: clock!.workerItemId! },
        include: { list: true },
      });
      expect(worker?.list.employeeId).toBe(lucyId);
    },
    30_000,
  );

  it(
    "ensure link-or-create: already linked → no duplicate; unlinked sole → link",
    async () => {
      account = await createHarnessAccount("טל");
      const lucyId = await ensureLucy(account);
      silenceOutbound();
      const label = `link-or-create-${RUN}`;

      const list =
        (await prisma.employeeList.findFirst({
          where: {
            employeeId: lucyId,
            listType: "tasks",
            name: "",
            deletedAt: null,
          },
        })) ??
        (await prisma.employeeList.create({
          data: { employeeId: lucyId, listType: "tasks", name: "" },
        }));

      // Pre-create unlinked Lucy worker with exact key.
      const existing = await prisma.employeeListItem.create({
        data: {
          listId: list.id,
          itemKey: label,
          data: { "שם משימה": label },
          scope: "personal",
          visibleTo: [],
        },
      });

      const clock = await prisma.reminder.create({
        data: {
          userId: account.userId,
          ownerId: account.employeeId,
          actorId: lucyId,
          itemKey: label,
          itemLabel: label,
          listType: "tasks",
          fireAt: new Date(Date.now() + 5 * 60_000),
          repeat: "5:minutes",
          recurrence: { freq: "interval", interval: 5, unit: "minutes" },
          pingIds: [account.employeeId],
          messageText: label,
          status: "active",
          composeAtFire: true,
          composeSource: "market",
          composePlace: "SOLT",
          composeCondition: { type: "market_price", op: "lte", value: 18 },
          watchOnce: true,
        },
      });

      const linked = await ensureLucyWatchWorkerLinks({
        userId: account.userId,
        digitalEmployeeId: lucyId,
        speakerId: account.employeeId,
        savedReminderIds: [clock.id],
      });
      expect(linked).toHaveLength(1);
      expect(linked[0]?.id).toBe(existing.id);

      const afterLink = await prisma.reminder.findUnique({
        where: { id: clock.id },
      });
      expect(afterLink?.workerItemId).toBe(existing.id);
      const workerRow = await prisma.employeeListItem.findUnique({
        where: { id: existing.id },
      });
      expect(workerRow?.reminderId).toBe(clock.id);

      const lucyCountBefore = await prisma.employeeListItem.count({
        where: {
          deletedAt: null,
          list: { employeeId: lucyId, listType: "tasks", deletedAt: null },
        },
      });

      const again = await ensureLucyWatchWorkerLinks({
        userId: account.userId,
        digitalEmployeeId: lucyId,
        speakerId: account.employeeId,
        savedReminderIds: [clock.id],
      });
      expect(again).toHaveLength(0);

      const lucyCountAfter = await prisma.employeeListItem.count({
        where: {
          deletedAt: null,
          list: { employeeId: lucyId, listType: "tasks", deletedAt: null },
        },
      });
      expect(lucyCountAfter).toBe(lucyCountBefore);
    },
    30_000,
  );

  it(
    "same-turn orphan cleanup: never deletes without unambiguous WATCH-duplicate proof (incl. sole legitimate speaker chore)",
    async () => {
      account = await createHarnessAccount("טל");
      const lucyId = await ensureLucy(account);
      silenceOutbound();
      const marker = `orphan-proof-${RUN}`;

      const speakerList =
        (await prisma.employeeList.findFirst({
          where: {
            employeeId: account.employeeId,
            listType: "tasks",
            name: "",
            deletedAt: null,
          },
        })) ??
        (await prisma.employeeList.create({
          data: {
            employeeId: account.employeeId,
            listType: "tasks",
            name: "",
          },
        }));
      const lucyList =
        (await prisma.employeeList.findFirst({
          where: {
            employeeId: lucyId,
            listType: "tasks",
            name: "",
            deletedAt: null,
          },
        })) ??
        (await prisma.employeeList.create({
          data: { employeeId: lucyId, listType: "tasks", name: "" },
        }));

      const speakerChore = await prisma.employeeListItem.create({
        data: {
          listId: speakerList.id,
          itemKey: `להתקשר לדני ${marker}`,
          data: { "שם משימה": `להתקשר לדני ${marker}` },
          scope: "personal",
          visibleTo: [],
        },
      });
      const lucyWorker = await prisma.employeeListItem.create({
        data: {
          listId: lucyList.id,
          itemKey: `לעדכן ${marker}`,
          data: { "שם משימה": `לעדכן ${marker}` },
          scope: "personal",
          visibleTo: [],
        },
      });
      const clock = await prisma.reminder.create({
        data: {
          userId: account.userId,
          ownerId: account.employeeId,
          actorId: lucyId,
          itemKey: `לעדכן ${marker}`,
          itemLabel: `לעדכן ${marker}`,
          listType: "tasks",
          fireAt: new Date(Date.now() + 5 * 60_000),
          repeat: "5:minutes",
          recurrence: { freq: "interval", interval: 5, unit: "minutes" },
          pingIds: [account.employeeId],
          messageText: marker,
          status: "active",
          composeAtFire: true,
          composeSource: "market",
          composePlace: "SOLT",
          composeCondition: {
            type: "market_price",
            op: "lt",
            value: 0.01,
          },
          watchOnce: true,
          workerItemId: lucyWorker.id,
        },
      });
      await prisma.employeeListItem.update({
        where: { id: lucyWorker.id },
        data: { reminderId: clock.id },
      });

      // Sole speaker task + linked Lucy watch is NOT proof the speaker row is a
      // WATCH orphan — must not delete a legitimate same-turn chore.
      const deleted = await softDeleteProvenSameTurnWatchOrphans({
        userId: account.userId,
        speakerId: account.employeeId,
        nestedItemIds: [],
        savedReminderIds: [clock.id],
        listMutations: [
          {
            action: "add",
            itemId: speakerChore.id,
            employeeId: account.employeeId,
            listType: "tasks",
          },
        ],
      });
      expect(deleted).toEqual([]);
      expect(
        (
          await prisma.employeeListItem.findUnique({
            where: { id: speakerChore.id },
          })
        )?.deletedAt,
      ).toBeNull();
      expect(
        (
          await prisma.employeeListItem.findUnique({
            where: { id: lucyWorker.id },
          })
        )?.deletedAt,
      ).toBeNull();
    },
    30_000,
  );
});
