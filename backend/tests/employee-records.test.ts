import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { itemNextOccurrences } from "../src/services/list-recurrence.js";

const {
  listFindMany,
  listFindFirst,
  listCreate,
  listUpdate,
  itemFindMany,
  itemFindFirst,
  itemFindUnique,
  itemCreate,
  itemUpdate,
  itemUpdateMany,
  itemDelete,
  itemDeleteMany,
  filingFindMany,
  filingFindFirst,
  filingCreate,
  filingUpsert,
  filingUpdate,
  filingUpdateMany,
  filingDelete,
  filingDeleteMany,
  employeeFindMany,
  employeeFindUnique,
  reminderFindMany,
  reminderFindFirst,
  reminderUpdate,
  reminderDelete,
  attachmentLinkFindMany,
  listItemListLinkFindMany,
  auditCreate,
} = vi.hoisted(() => ({
  listFindMany: vi.fn(),
  listFindFirst: vi.fn(),
  listCreate: vi.fn(),
  listUpdate: vi.fn(),
  itemFindMany: vi.fn(),
  itemFindFirst: vi.fn(),
  itemFindUnique: vi.fn(),
  itemCreate: vi.fn(),
  itemUpdate: vi.fn(),
  itemUpdateMany: vi.fn(),
  itemDelete: vi.fn(),
  itemDeleteMany: vi.fn(),
  filingFindMany: vi.fn(),
  filingFindFirst: vi.fn(),
  filingCreate: vi.fn(),
  filingUpsert: vi.fn(),
  filingUpdate: vi.fn(),
  filingUpdateMany: vi.fn(),
  filingDelete: vi.fn(),
  filingDeleteMany: vi.fn(),
  employeeFindMany: vi.fn(),
  employeeFindUnique: vi.fn(),
  reminderFindMany: vi.fn(),
  reminderFindFirst: vi.fn(),
  reminderUpdate: vi.fn(),
  reminderDelete: vi.fn(),
  attachmentLinkFindMany: vi.fn(),
  listItemListLinkFindMany: vi.fn(),
  auditCreate: vi.fn(),
}));

vi.mock("../src/database/prisma.js", () => ({
  prisma: {
    employeeList: {
      findMany: listFindMany,
      findFirst: listFindFirst,
      create: listCreate,
      update: listUpdate,
    },
    employeeListItem: {
      findMany: itemFindMany,
      findFirst: itemFindFirst,
      findUnique: itemFindUnique,
      create: itemCreate,
      update: itemUpdate,
      updateMany: itemUpdateMany,
      delete: itemDelete,
      deleteMany: itemDeleteMany,
    },
    employeeFiling: {
      findMany: filingFindMany,
      findFirst: filingFindFirst,
      create: filingCreate,
      upsert: filingUpsert,
      update: filingUpdate,
      updateMany: filingUpdateMany,
      delete: filingDelete,
      deleteMany: filingDeleteMany,
    },
    employee: {
      findMany: employeeFindMany,
      findUnique: employeeFindUnique,
    },
    reminder: {
      findMany: reminderFindMany,
      findFirst: reminderFindFirst,
      update: reminderUpdate,
      delete: reminderDelete,
    },
    attachmentLink: {
      findMany: attachmentLinkFindMany,
    },
    listItemListLink: {
      findMany: listItemListLinkFindMany,
    },
    auditEvent: {
      create: auditCreate,
    },
  },
}));

vi.mock("../src/services/audit.service.js", () => ({
  recordAuditEvent: vi.fn(),
}));

import {
  applyEmployeeMetadata,
  applyEmployeeRecords,
  chooseSavedListType,
  deleteEmployeeRecord,
  deriveCustomListName,
  EMPTY_REPLY_RETRY,
  LIST_FIND_MISS,
  formatShareOutcomeReply,
  summarizeShareApply,
  formatAppliedMutationFallback,
  clusterSnapshotShoppingTasksItems,
  formatEmployeeContext,
  formatTeamSchedules,
  getEmployeeOwnedRecords,
  getEmployeeRecordSnapshot,
  getTeamSchedules,
  workerItemTiedToSpeaker,
  updateEmployeeRecord,
  itemIdentity,
  isPhantomCustomListItem,
  ensureShoppingQuantity,
  mergeListItemData,
  normalizeListItemData,
  readItemUrgency,
  removeVisibleCustomItems,
  urgencySnapshotField,
  type ListItemMutation,
} from "../src/services/employee-records.service.js";

const talId = "4cded1a2-c4c1-4edc-9d87-fe5ac740c1f4";

const employeeId = "415ff13e-38d0-4dee-98b5-71e5dd11a38d";

describe("employee records", () => {
  beforeEach(() => {
    listFindMany.mockReset().mockResolvedValue([]);
    listFindFirst.mockReset();
    listCreate.mockReset();
    listUpdate.mockReset();
    itemFindMany.mockReset().mockResolvedValue([]);
    itemFindFirst.mockReset();
    itemFindUnique.mockReset();
    itemCreate.mockReset();
    itemUpdate.mockReset();
    itemUpdateMany.mockReset().mockResolvedValue({ count: 0 });
    itemDelete.mockReset();
    itemDeleteMany.mockReset();
    filingFindMany.mockReset().mockResolvedValue([]);
    filingFindFirst.mockReset().mockResolvedValue(null);
    filingCreate.mockReset();
    filingUpsert.mockReset();
    filingUpdate.mockReset();
    filingUpdateMany.mockReset().mockResolvedValue({ count: 0 });
    filingDelete.mockReset();
    filingDeleteMany.mockReset();
    employeeFindMany.mockReset().mockResolvedValue([]);
    employeeFindUnique.mockReset().mockResolvedValue({
      userId: "user-1",
      kind: "human",
      name: "טל",
      nickname: null,
      isOwner: false,
    });
    reminderFindMany.mockReset().mockResolvedValue([]);
    reminderFindFirst.mockReset().mockResolvedValue(null);
    reminderUpdate.mockReset();
    reminderDelete.mockReset();
    attachmentLinkFindMany.mockReset().mockResolvedValue([]);
    listItemListLinkFindMany.mockReset().mockResolvedValue([]);
    auditCreate.mockReset();
  });

  it("builds an identity key from Hebrew shopping and task fields", () => {
    expect(itemIdentity("shopping", { "שם פריט": "חלב", כמות: 1 })).toBe("חלב");
    expect(itemIdentity("tasks", { "שם משימה": "לקנות מתנה" })).toBe("לקנות מתנה");
    expect(itemIdentity("custom", { "שם החנות": "אדידס" })).toBe("אדידס");
    expect(itemIdentity("custom", { brand: "פומה" })).toBe("פומה");
    expect(
      itemIdentity("contacts", { "שם פרטי": "דנה", "שם משפחה": "לוי" }),
    ).toBe("דנה|לוי");
  });

  it("defaults missing shopping כמות to 1 and leaves other lists alone", () => {
    expect(
      ensureShoppingQuantity("shopping", { "שם פריט": "אורז" }),
    ).toEqual({ "שם פריט": "אורז", כמות: 1 });
    expect(
      ensureShoppingQuantity("shopping", { "שם פריט": "אורז", כמות: 2 }),
    ).toEqual({ "שם פריט": "אורז", כמות: 2 });
    expect(
      ensureShoppingQuantity("shopping", {
        "שם פריט": "עגבניות",
        כמות: 1,
        "יחידת מידה": 'ק"ג',
      }),
    ).toEqual({
      "שם פריט": "עגבניות",
      כמות: 1,
      "יחידת מידה": 'ק"ג',
    });
    expect(
      ensureShoppingQuantity("tasks", { "שם משימה": "לקנות מתנה" }),
    ).toEqual({ "שם משימה": "לקנות מתנה" });
  });

  it("collapses update-draft keys onto the real column", () => {
    expect(
      mergeListItemData(
        { שם: "להוריד את הגרסה" },
        { שם: "להוריד את הגרסה", "שם חדש": "לא להוריד את הגרסה" },
      ),
    ).toEqual({ שם: "לא להוריד את הגרסה" });
    expect(
      normalizeListItemData({
        שם: "ישן",
        "שם חדש": "חדש",
        הערה: "נשאר",
      }),
    ).toEqual({ שם: "חדש", הערה: "נשאר" });
    expect(
      mergeListItemData({ "שם משימה": "ישן" }, { "שם משימה חדש": "חדש" }),
    ).toEqual({ "שם משימה": "חדש" });
    expect(
      normalizeListItemData({
        "שם משימה": "לשתות מים",
        urgency: "urgent",
        דחיפות: "very_urgent",
      }),
    ).toEqual({ "שם משימה": "לשתות מים" });
    expect(readItemUrgency({ urgency: "urgent" })).toBe("urgent");
    expect(readItemUrgency({ דחיפות: "very_urgent" })).toBe("very_urgent");
    expect(readItemUrgency({ "שם משימה": "לשתות מים" })).toBeUndefined();
    expect(urgencySnapshotField("normal")).toEqual({});
    expect(urgencySnapshotField("urgent")).toEqual({ urgency: "urgent" });
  });

  it("on lists update, stores only the new name (not שם + שם חדש)", async () => {
    const list = {
      id: "bugs-list",
      employeeId: talId,
      listType: "custom",
      name: "באגים",
      scope: "shared",
      visibleTo: [talId, employeeId],
    };
    const stored = {
      id: "bug-1",
      itemKey: "להוריד את הגרסה",
      data: { שם: "להוריד את הגרסה" },
      scope: "shared",
      addedById: talId,
      visibleTo: [talId, employeeId],
      deletedAt: null,
    };
    listFindFirst.mockResolvedValue(list);
    itemFindMany.mockResolvedValue([stored]);
    itemFindFirst.mockResolvedValue(stored);
    itemUpdate.mockResolvedValue({ id: "bug-1" });

    await applyEmployeeMetadata(
      talId,
      {
        lists: [
          {
            action: "update",
            listType: "custom",
            listName: "באגים",
            items: [
              {
                item_id: "bug-1",
                שם: "להוריד את הגרסה",
                "שם חדש": "לא להוריד את הגרסה",
              },
            ],
            targets: [],
          },
        ],
        filing: [],
      },
      undefined,
      talId,
    );

    expect(itemUpdate).toHaveBeenCalledWith({
      where: { id: "bug-1" },
      data: expect.objectContaining({
        itemKey: "לא להוריד את הגרסה",
        data: { שם: "לא להוריד את הגרסה" },
      }),
    });
  });

  it("snapshot hides leftover שם חדש draft keys", async () => {
    listFindMany.mockResolvedValue([
      {
        id: "bugs-list",
        employeeId: talId,
        listType: "custom",
        name: "באגים",
        scope: "shared",
        visibleTo: [talId, employeeId],
        employee: { id: talId, name: "טל", nickname: null },
        items: [
          {
            id: "bug-1",
            itemKey: "להוריד את הגרסה",
            data: {
              שם: "להוריד את הגרסה",
              "שם חדש": "לא להוריד את הגרסה",
            },
            scope: "shared",
            addedById: talId,
            visibleTo: [talId, employeeId],
          },
        ],
      },
    ]);
    employeeFindMany.mockResolvedValue([
      { id: talId, name: "טל", nickname: null },
      { id: employeeId, name: "עמית", nickname: null },
    ]);
    filingFindMany.mockResolvedValue([]);
    reminderFindMany.mockResolvedValue([]);

    const snapshot = await getEmployeeRecordSnapshot(talId);
    expect(snapshot.lists[0]?.items[0]).toEqual(
      expect.objectContaining({
        שם: "לא להוריד את הגרסה",
        scope: "shared",
        owner: "טל",
      }),
    );
    expect(snapshot.lists[0]?.items[0]).not.toHaveProperty("שם חדש");
  });

  it("guest snapshot excludes personal shopping and keeps shared partner lists", async () => {
    const guestId = "449eb6c9-14b8-44e4-b6d5-988bab53b396";
    employeeFindUnique.mockResolvedValue({
      userId: "user-1",
      kind: "human",
      name: "אורח",
      nickname: "מיכל",
      isOwner: false,
    });
    listFindMany
      .mockResolvedValueOnce([
        {
          id: "guest-shop",
          employeeId: guestId,
          listType: "shopping",
          name: "",
          scope: "personal",
          visibleTo: [],
          employee: { id: guestId, name: "אורח", nickname: "מיכל" },
          items: [
            {
              id: "guest-eggs",
              data: { "שם פריט": "ביצים" },
              scope: "personal",
              itemKey: "ביצים",
            },
          ],
        },
      ])
      .mockResolvedValueOnce([
        {
          id: "maya-lessons",
          employeeId: talId,
          listType: "custom",
          name: "שיעורי הנהיגה של מאיה",
          scope: "shared",
          visibleTo: [talId, guestId],
          employee: { id: talId, name: "טל", nickname: "טל" },
          items: [
            {
              id: "maya-lesson-1",
              data: { שם: "שיעור 1" },
              scope: "shared",
              itemKey: "שיעור 1",
            },
          ],
        },
      ]);
    itemFindMany.mockResolvedValue([]);
    employeeFindMany.mockResolvedValue([
      { id: guestId, name: "אורח", nickname: "מיכל" },
      { id: talId, name: "טל", nickname: "טל" },
    ]);
    filingFindMany.mockResolvedValue([]);
    reminderFindMany.mockResolvedValue([
      {
        id: "rem-1",
        ownerId: guestId,
        status: "active",
        item: "לקנות ביצים",
        itemKey: "לקנות ביצים",
        itemLabel: "לקנות ביצים",
        pingIds: [guestId],
      },
    ]);

    const snapshot = await getEmployeeRecordSnapshot(guestId);
    expect(snapshot.lists).toEqual([
      expect.objectContaining({
        list_type: "custom",
        list_name: "שיעורי הנהיגה של מאיה",
        scope: "shared",
        owner: "טל",
      }),
    ]);
    expect(snapshot.lists.some((row) => row.list_type === "shopping")).toBe(
      false,
    );
    expect(snapshot.reminders).toEqual([]);
  });

  it("ignores list_name when identifying a custom row", () => {
    expect(
      itemIdentity("custom", {
        list_name: "בעיות",
        תיאור: "לבדוק שוב את הפונקציונליות",
      }),
    ).toBe("לבדוק שוב את הפונקציונליות");
    expect(
      itemIdentity("custom", {
        list_name: "בעיות",
        תיאור: "לתמוך ברשימה ריקה",
      }),
    ).toBe("לתמוך ברשימה ריקה");
  });

  it("fills a spoken fallback when remove applied but model left response empty", () => {
    expect(
      formatAppliedMutationFallback([
        {
          action: "remove",
          itemId: "1",
          employeeId: talId,
          listType: "custom",
          itemKey: "לבדוק",
          itemLabel: "לבדוק שוב את הפונקציונליות",
          listName: "בעיות",
        },
      ]),
    ).toBe('הסרתי את «לבדוק שוב את הפונקציונליות» מרשימת «בעיות».');
  });

  it("formats cascaded worker-task remove as משימות fallback", () => {
    expect(
      formatAppliedMutationFallback(
        [
          {
            action: "remove",
            itemId: "worker-task-1",
            employeeId: "lucy-1",
            listType: "tasks",
            itemKey: "להזכיר לטל לקנות חלב",
            itemLabel: "להזכיר לטל לקנות חלב",
          },
        ],
        [],
      ),
    ).toBe('הסרתי את «להזכיר לטל לקנות חלב» מרשימת «משימות».');
  });

  it("removes a custom row found on another list name for the same owner", async () => {
    const bugs = {
      id: "bugs-list",
      employeeId: talId,
      listType: "custom",
      name: "באגים",
      scope: "shared",
      visibleTo: [talId, employeeId],
      titleField: "",
    };
    const stored = {
      id: "bug-sys",
      listId: bugs.id,
      itemKey: "מערכת לא עובדת",
      data: { תיאור: "מערכת לא עובדת" },
      scope: "shared",
      addedById: talId,
      visibleTo: [talId, employeeId],
      deletedAt: null,
      list: bugs,
    };
    // resolveListActionAgainstSaved + remove both look up by item_id only.
    itemFindFirst
      .mockResolvedValueOnce(stored)
      .mockResolvedValueOnce(stored);
    listFindFirst.mockResolvedValue(bugs);
    itemFindMany.mockResolvedValue([]);
    itemUpdate.mockResolvedValue({ id: stored.id });

    const result = await applyEmployeeRecords(
      talId,
      {
        lists: [
          {
            action: "remove",
            listType: "custom",
            listName: "באגים",
            items: [{ item_id: stored.id, תיאור: "מערכת לא עובדת" }],
            targets: [],
          },
        ],
        filing: [],
      },
      {
        scope: "shared",
        addedById: employeeId,
        visibleTo: [talId, employeeId],
      },
      employeeId,
    );

    expect(itemUpdate).toHaveBeenCalledWith({
      where: { id: stored.id },
      data: { deletedAt: expect.any(Date), reminderId: null },
    });
    expect(result.mutations.some((row) => row.action === "remove")).toBe(true);
  });

  describe("partner remove of a shared shopping row on someone else's list", () => {
    const shareeId = "6cded1a2-c4c1-4edc-9d87-fe5ac740c1f6";
    const shopping = {
      id: "amit-shop",
      employeeId,
      listType: "shopping",
      name: "",
      scope: "personal",
      visibleTo: [],
      titleField: "",
    };
    const coffee = (visibleTo: string[]) => ({
      id: "99ea236b-9203-4a4f-be3f-69882dacf8ac",
      listId: shopping.id,
      itemKey: "קפה",
      data: { "שם פריט": "קפה" },
      scope: visibleTo.length > 1 ? "shared" : "personal",
      addedById: employeeId,
      visibleTo,
      deletedAt: null,
      reminderId: null,
      list: shopping,
    });
    const removeAs = (actorId: string) =>
      applyEmployeeRecords(
        employeeId,
        {
          lists: [
            {
              action: "remove",
              listType: "shopping",
              listName: "",
              items: [{ item_id: "99ea236b-9203-4a4f-be3f-69882dacf8ac" }],
              targets: [],
            },
          ],
          filing: [],
        },
        { scope: "personal", addedById: actorId, visibleTo: [employeeId] },
        actorId,
      );

    beforeEach(() => {
      listFindFirst.mockResolvedValue(shopping);
      itemFindMany.mockResolvedValue([]);
      itemUpdate.mockResolvedValue({ id: "99ea236b-9203-4a4f-be3f-69882dacf8ac" });
      reminderFindMany.mockResolvedValue([]);
      employeeFindUnique.mockImplementation(({ where }: { where: { id: string } }) =>
        Promise.resolve({ userId: "user-1", kind: "human", isOwner: false, id: where.id }),
      );
    });

    it("lets a partner in visible_to remove it", async () => {
      itemFindFirst.mockResolvedValue(coffee([employeeId, talId]));
      const result = await removeAs(talId);
      expect(itemUpdate).toHaveBeenCalledWith({
        where: { id: "99ea236b-9203-4a4f-be3f-69882dacf8ac" },
        data: { deletedAt: expect.any(Date), reminderId: null },
      });
      expect(result.mutations.some((row) => row.action === "remove")).toBe(true);
    });

    it("lets a partner in visible_to content-update a co-shared tasks row", async () => {
      const taskId = "99ea236b-9203-4a4f-be3f-69882dacf8ac";
      const tasksList = {
        id: "amit-tasks",
        employeeId,
        listType: "tasks",
        name: "",
        scope: "personal",
        visibleTo: [],
        titleField: "",
      };
      const sharedTask = {
        id: taskId,
        listId: tasksList.id,
        itemKey: "לקנות עוגה",
        data: { "שם משימה": "לקנות עוגה", "תאריך לביצוע": "2026-10-30" },
        scope: "shared",
        addedById: employeeId,
        visibleTo: [employeeId, talId],
        deletedAt: null,
        reminderId: null,
        list: { ...tasksList, employeeId },
      };
      listFindFirst.mockResolvedValue(tasksList);
      itemFindFirst.mockResolvedValue(sharedTask);
      itemUpdate.mockResolvedValue({ id: taskId });
      const result = await applyEmployeeRecords(
        employeeId,
        {
          lists: [
            {
              action: "update",
              listType: "tasks",
              listName: "",
              items: [
                {
                  item_id: taskId,
                  "שם משימה": "לקנות עוגה גדולה",
                  "תאריך לביצוע": "2026-10-31",
                },
              ],
              targets: [],
            },
          ],
          filing: [],
        },
        { scope: "personal", addedById: talId, visibleTo: [employeeId] },
        talId,
      );
      expect(itemUpdate).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: taskId },
          data: expect.objectContaining({
            data: expect.objectContaining({
              "שם משימה": "לקנות עוגה גדולה",
              "תאריך לביצוע": "2026-10-31",
            }),
            scope: "shared",
            visibleTo: expect.arrayContaining([employeeId, talId]),
          }),
        }),
      );
      expect(result.mutations).toEqual([
        expect.objectContaining({
          action: "update",
          itemId: taskId,
          employeeId,
          listType: "tasks",
        }),
      ]);
      expect(result.shareMisses).toEqual([]);
    });

    it("defense-routes a mis-targeted partner update onto the owner book", async () => {
      const taskId = "99ea236b-9203-4a4f-be3f-69882dacf8ac";
      const ownerTasks = {
        id: "amit-tasks",
        employeeId,
        listType: "tasks",
        name: "",
        titleField: "",
      };
      const shareeTasks = {
        id: "tal-tasks",
        employeeId: talId,
        listType: "tasks",
        name: "",
        titleField: "",
      };
      const sharedTask = {
        id: taskId,
        listId: ownerTasks.id,
        itemKey: "לקנות עוגה",
        data: { "שם משימה": "לקנות עוגה" },
        scope: "shared",
        addedById: employeeId,
        visibleTo: [employeeId, talId],
        deletedAt: null,
        reminderId: null,
        list: { ...ownerTasks, employeeId },
      };
      listFindFirst.mockResolvedValue(shareeTasks);
      // resolveListActionAgainstSaved + update each: scoped miss then defense hit.
      itemFindFirst
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce(sharedTask)
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce(sharedTask);
      itemUpdate.mockResolvedValue({ id: taskId });
      const result = await applyEmployeeRecords(
        talId,
        {
          lists: [
            {
              action: "update",
              listType: "tasks",
              listName: "",
              items: [{ item_id: taskId, "שם משימה": "לקנות עוגה מעודכנת" }],
              targets: [],
            },
          ],
          filing: [],
        },
        { scope: "personal", addedById: talId, visibleTo: [talId] },
        talId,
      );
      expect(itemUpdate).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: taskId },
          data: expect.objectContaining({
            data: expect.objectContaining({
              "שם משימה": "לקנות עוגה מעודכנת",
            }),
            visibleTo: expect.arrayContaining([employeeId, talId]),
          }),
        }),
      );
      expect(result.mutations).toEqual([
        expect.objectContaining({
          action: "update",
          itemId: taskId,
          employeeId,
        }),
      ]);
      expect(result.shareMisses).toEqual([]);
    });

    it("content-update miss of a missing id records a missing miss", async () => {
      itemFindFirst.mockResolvedValue(null);
      const missingId = "99ea236b-9203-4a4f-be3f-69882dacf8ac";
      const result = await applyEmployeeRecords(
        employeeId,
        {
          lists: [
            {
              action: "update",
              listType: "tasks",
              listName: "",
              items: [{ item_id: missingId, "שם משימה": "לא קיים" }],
              targets: [],
            },
          ],
          filing: [],
        },
        { scope: "personal", addedById: employeeId, visibleTo: [employeeId] },
        employeeId,
      );
      expect(itemUpdate).not.toHaveBeenCalled();
      expect(result.mutations).toEqual([]);
      expect(result.shareMisses).toEqual([
        { itemId: missingId, reason: "missing" },
      ]);
    });

    it("blocks a guest from updating a co-shared row", async () => {
      const guestId = "7cded1a2-c4c1-4edc-9d87-fe5ac740c1f7";
      itemFindFirst.mockResolvedValue(coffee([employeeId, talId]));
      employeeFindUnique.mockImplementation(
        ({ where }: { where: { id: string } }) =>
          Promise.resolve({
            userId: "user-1",
            kind: "human",
            isOwner: false,
            id: where.id,
          }),
      );
      const result = await applyEmployeeRecords(
        employeeId,
        {
          lists: [
            {
              action: "update",
              listType: "shopping",
              listName: "",
              items: [
                {
                  item_id: "99ea236b-9203-4a4f-be3f-69882dacf8ac",
                  "שם פריט": "קפה שחור",
                },
              ],
              targets: [],
            },
          ],
          filing: [],
        },
        { scope: "personal", addedById: guestId, visibleTo: [employeeId] },
        guestId,
      );
      expect(itemUpdate).not.toHaveBeenCalled();
      expect(result.mutations).toEqual([]);
      expect(result.shareMisses).toEqual([
        {
          itemId: "99ea236b-9203-4a4f-be3f-69882dacf8ac",
          reason: "forbidden",
        },
      ]);
    });

    it("sharing an existing row notifies only the new partner, as a share", async () => {
      itemFindFirst.mockResolvedValue(coffee([employeeId, talId]));
      const result = await applyEmployeeRecords(
        employeeId,
        {
          lists: [
            {
              action: "update",
              listType: "shopping",
              listName: "",
              items: [{ item_id: "99ea236b-9203-4a4f-be3f-69882dacf8ac" }],
              targets: [],
            },
          ],
          filing: [],
        },
        { scope: "shared", addedById: employeeId, visibleTo: [employeeId, shareeId] },
        employeeId,
      );
      expect(itemUpdate).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            scope: "shared",
            visibleTo: expect.arrayContaining([employeeId, talId, shareeId]),
          }),
        }),
      );
      expect(result.events).toEqual([
        expect.objectContaining({
          notifyEmployeeIds: [shareeId],
          shared: true,
          listOwnerId: employeeId,
          addedById: employeeId,
        }),
      ]);
      expect(result.mutations[0]?.shareOutcome).toEqual({
        newlySharedCount: 1,
        alreadySharedCount: 0,
      });
    });

    it("already-shared share update is a noop write and records alreadyShared", async () => {
      itemFindFirst.mockResolvedValue(coffee([employeeId, talId]));
      itemUpdate.mockClear();
      const result = await applyEmployeeRecords(
        employeeId,
        {
          lists: [
            {
              action: "update",
              listType: "shopping",
              listName: "",
              items: [{ item_id: "99ea236b-9203-4a4f-be3f-69882dacf8ac" }],
              targets: [],
            },
          ],
          filing: [],
        },
        {
          scope: "shared",
          addedById: employeeId,
          visibleTo: [employeeId, talId],
        },
        employeeId,
      );
      expect(itemUpdate).not.toHaveBeenCalled();
      expect(result.events).toEqual([]);
      expect(result.shareMisses).toEqual([]);
      expect(result.mutations).toEqual([
        expect.objectContaining({
          action: "update",
          itemId: "99ea236b-9203-4a4f-be3f-69882dacf8ac",
          shareOutcome: { newlySharedCount: 0, alreadySharedCount: 1 },
        }),
      ]);
    });

    it("share update of a missing id records a missing miss", async () => {
      itemFindFirst.mockResolvedValue(null);
      const missingId = "99ea236b-9203-4a4f-be3f-69882dacf8ac";
      const result = await applyEmployeeRecords(
        employeeId,
        {
          lists: [
            {
              action: "update",
              listType: "shopping",
              listName: "",
              items: [{ item_id: missingId }],
              targets: [],
            },
          ],
          filing: [],
        },
        {
          scope: "shared",
          addedById: employeeId,
          visibleTo: [employeeId, shareeId],
        },
        employeeId,
      );
      expect(itemUpdate).not.toHaveBeenCalled();
      expect(result.mutations).toEqual([]);
      expect(result.shareMisses).toEqual([
        { itemId: missingId, reason: "missing" },
      ]);
    });

    it("share update refused for outsider records a forbidden miss", async () => {
      itemFindFirst.mockResolvedValue(coffee([employeeId, talId]));
      const result = await applyEmployeeRecords(
        employeeId,
        {
          lists: [
            {
              action: "update",
              listType: "shopping",
              listName: "",
              items: [{ item_id: "99ea236b-9203-4a4f-be3f-69882dacf8ac" }],
              targets: [],
            },
          ],
          filing: [],
        },
        {
          scope: "shared",
          addedById: shareeId,
          visibleTo: [employeeId, shareeId],
        },
        shareeId,
      );
      expect(itemUpdate).not.toHaveBeenCalled();
      expect(result.mutations).toEqual([]);
      expect(result.shareMisses).toEqual([
        {
          itemId: "99ea236b-9203-4a4f-be3f-69882dacf8ac",
          reason: "forbidden",
        },
      ]);
    });

    it("unsharing drops the partner from visible_to and tells only them", async () => {
      itemFindFirst.mockResolvedValue(coffee([employeeId, talId]));
      const result = await applyEmployeeRecords(
        employeeId,
        {
          lists: [
            {
              action: "update",
              listType: "shopping",
              listName: "",
              items: [{ item_id: "99ea236b-9203-4a4f-be3f-69882dacf8ac" }],
              targets: [],
            },
          ],
          filing: [],
        },
        {
          scope: "personal",
          addedById: employeeId,
          visibleTo: [employeeId],
          removeIds: [talId],
        },
        employeeId,
      );
      expect(itemUpdate).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            scope: "personal",
            addedById: employeeId,
            visibleTo: [employeeId],
          }),
        }),
      );
      expect(result.events).toEqual([
        expect.objectContaining({
          notifyEmployeeIds: [talId],
          unshared: true,
          listOwnerId: employeeId,
        }),
      ]);
    });

    it("refuses someone the row is not shared with", async () => {
      itemFindFirst.mockResolvedValue(coffee([employeeId, talId]));
      const result = await removeAs(shareeId);
      expect(itemUpdate).not.toHaveBeenCalled();
      expect(result.mutations).toEqual([]);
    });
  });

  describe("F19 shared-list shell household delete", () => {
    const peerItemId = "99ea236b-9203-4a4f-be3f-69882dacf8ac";
    const peerItemId2 = "a9ea236b-9203-4a4f-be3f-69882dacf8ac";
    const sharedShopping = {
      id: "household-shop",
      employeeId,
      listType: "shopping",
      name: "",
      scope: "shared",
      visibleTo: [employeeId, talId],
      titleField: "",
    };
    const peerOnlyVisible = (id: string, title: string) => ({
      id,
      listId: sharedShopping.id,
      itemKey: title,
      data: { "שם פריט": title },
      scope: "personal",
      addedById: employeeId,
      visibleTo: [employeeId],
      deletedAt: null,
      reminderId: null,
      list: sharedShopping,
    });

    beforeEach(() => {
      listFindFirst.mockResolvedValue(sharedShopping);
      itemFindMany.mockResolvedValue([]);
      itemUpdate.mockImplementation(({ where }: { where: { id: string } }) =>
        Promise.resolve({ id: where.id }),
      );
      reminderFindMany.mockResolvedValue([]);
      employeeFindUnique.mockImplementation(
        ({ where }: { where: { id: string } }) =>
          Promise.resolve({
            userId: "user-1",
            kind: "human",
            isOwner: false,
            isGuest: false,
            name: where.id === talId ? "טל" : "עמית",
            nickname: null,
            id: where.id,
          }),
      );
    });

    it("lets a household partner delete a peer item with owner-only item visibleTo", async () => {
      itemFindFirst.mockResolvedValue(peerOnlyVisible(peerItemId, "חלב"));
      const result = await applyEmployeeRecords(
        employeeId,
        {
          lists: [
            {
              action: "remove",
              listType: "shopping",
              listName: "",
              items: [{ item_id: peerItemId }],
              targets: [],
            },
          ],
          filing: [],
        },
        { scope: "personal", addedById: talId, visibleTo: [talId] },
        talId,
      );
      expect(itemUpdate).toHaveBeenCalledWith({
        where: { id: peerItemId },
        data: { deletedAt: expect.any(Date), reminderId: null },
      });
      expect(result.shareMisses).toEqual([]);
      expect(result.mutations).toEqual([
        expect.objectContaining({ action: "remove", itemId: peerItemId }),
      ]);
      expect(listUpdate).not.toHaveBeenCalled();
    });

    it("lets a household partner clear all items without deleting the shell", async () => {
      const byId: Record<string, ReturnType<typeof peerOnlyVisible>> = {
        [peerItemId]: peerOnlyVisible(peerItemId, "חלב"),
        [peerItemId2]: peerOnlyVisible(peerItemId2, "לחם"),
      };
      itemFindFirst.mockImplementation(
        ({ where }: { where: { id?: string } }) => {
          const id = where?.id;
          return Promise.resolve(id && byId[id] ? byId[id] : null);
        },
      );
      const result = await applyEmployeeRecords(
        employeeId,
        {
          lists: [
            {
              action: "remove",
              listType: "shopping",
              listName: "",
              items: [{ item_id: peerItemId }, { item_id: peerItemId2 }],
              targets: [],
            },
          ],
          filing: [],
        },
        { scope: "personal", addedById: talId, visibleTo: [talId] },
        talId,
      );
      expect(itemUpdate).toHaveBeenCalledTimes(2);
      expect(result.mutations).toHaveLength(2);
      expect(result.shareMisses).toEqual([]);
      expect(listUpdate).not.toHaveBeenCalled();
    });

    it("blocks a guest even when listed on shared shell visibleTo", async () => {
      const guestId = "7cded1a2-c4c1-4edc-9d87-fe5ac740c1f7";
      const guestShell = {
        ...sharedShopping,
        visibleTo: [employeeId, guestId],
      };
      itemFindFirst.mockResolvedValue({
        ...peerOnlyVisible(peerItemId, "חלב"),
        list: guestShell,
      });
      employeeFindUnique.mockImplementation(
        ({ where }: { where: { id: string } }) =>
          Promise.resolve({
            userId: "user-1",
            kind: "human",
            isOwner: false,
            isGuest: where.id === guestId,
            name: where.id === guestId ? "אורח" : "עמית",
            nickname: where.id === guestId ? "אורח" : null,
            id: where.id,
          }),
      );
      const result = await applyEmployeeRecords(
        employeeId,
        {
          lists: [
            {
              action: "remove",
              listType: "shopping",
              listName: "",
              items: [{ item_id: peerItemId }],
              targets: [],
            },
          ],
          filing: [],
        },
        { scope: "personal", addedById: guestId, visibleTo: [guestId] },
        guestId,
      );
      expect(itemUpdate).not.toHaveBeenCalled();
      expect(result.mutations).toEqual([]);
      expect(result.shareMisses).toEqual([
        expect.objectContaining({ itemId: peerItemId, reason: "forbidden" }),
      ]);
    });

    it("fallback remove lets shared-shell partner delete owner-only item visibleTo", async () => {
      const custom = {
        id: "shared-custom",
        employeeId,
        listType: "custom",
        name: "קניות בית",
        scope: "shared",
        visibleTo: [employeeId, talId],
        titleField: "שם",
        deletedAt: null,
      };
      const aviId = peerItemId;
      listFindMany.mockResolvedValue([
        {
          ...custom,
          items: [
            {
              id: aviId,
              itemKey: "חלב",
              data: { שם: "חלב" },
              scope: "personal",
              addedById: employeeId,
              visibleTo: [employeeId],
              deletedAt: null,
              reminderId: null,
            },
          ],
          employee: { id: employeeId, userId: "user-1" },
        },
      ]);
      const result = await removeVisibleCustomItems({
        userId: "user-1",
        actorId: talId,
        lists: [
          {
            action: "remove",
            listType: "custom",
            listName: custom.name,
            items: [{ item_id: aviId }],
            targets: [],
          },
        ],
      });
      expect(itemUpdate).toHaveBeenCalledWith({
        where: { id: aviId },
        data: { deletedAt: expect.any(Date), reminderId: null },
      });
      expect(result.mutations).toEqual([
        expect.objectContaining({ action: "remove", itemId: aviId, employeeId }),
      ]);
    });

    it("fallback remove blocks a guest on a shared custom shell", async () => {
      const guestId = "7cded1a2-c4c1-4edc-9d87-fe5ac740c1f7";
      const custom = {
        id: "shared-custom",
        employeeId,
        listType: "custom",
        name: "קניות בית",
        scope: "shared",
        visibleTo: [employeeId, guestId],
        titleField: "שם",
        deletedAt: null,
      };
      const aviId = peerItemId;
      listFindMany.mockResolvedValue([
        {
          ...custom,
          items: [
            {
              id: aviId,
              itemKey: "חלב",
              data: { שם: "חלב" },
              scope: "personal",
              addedById: employeeId,
              visibleTo: [employeeId],
              deletedAt: null,
              reminderId: null,
            },
          ],
          employee: { id: employeeId, userId: "user-1" },
        },
      ]);
      employeeFindUnique.mockResolvedValue({
        userId: "user-1",
        kind: "human",
        isOwner: false,
        isGuest: true,
        name: "אורח",
        nickname: "אורח",
        id: guestId,
      });
      const result = await removeVisibleCustomItems({
        userId: "user-1",
        actorId: guestId,
        lists: [
          {
            action: "remove",
            listType: "custom",
            listName: custom.name,
            items: [{ item_id: aviId }],
            targets: [],
          },
        ],
      });
      expect(itemUpdate).not.toHaveBeenCalled();
      expect(result.mutations).toEqual([]);
    });
  });

  describe("whole shopping list share via item fan-out (merge visible_to)", () => {
    const michalId = "a11ce000-0000-4000-8000-000000000011";
    const milkId = "11111111-1111-4111-8111-111111111101";
    const breadId = "11111111-1111-4111-8111-111111111102";
    const eggsId = "11111111-1111-4111-8111-111111111103";
    const yogurtId = "11111111-1111-4111-8111-111111111104";
    const shopping = {
      id: "tal-shop",
      employeeId,
      listType: "shopping",
      name: "",
      scope: "personal",
      visibleTo: [],
      titleField: "",
    };
    const row = (
      id: string,
      title: string,
      visibleTo: string[],
    ) => ({
      id,
      listId: shopping.id,
      itemKey: title,
      data: { "שם פריט": title },
      scope: visibleTo.length > 1 ? "shared" : "personal",
      addedById: employeeId,
      visibleTo,
      deletedAt: null,
      reminderId: null,
      list: shopping,
    });

    beforeEach(() => {
      listFindFirst.mockResolvedValue(shopping);
      itemFindMany.mockResolvedValue([]);
      itemUpdate.mockImplementation(({ where }: { where: { id: string } }) =>
        Promise.resolve({ id: where.id }),
      );
      itemCreate.mockImplementation(({ data }: { data: Record<string, unknown> }) =>
        Promise.resolve({
          id: "new-item-id",
          listId: shopping.id,
          itemKey: data.itemKey,
          ...data,
        }),
      );
      reminderFindMany.mockResolvedValue([]);
      employeeFindUnique.mockImplementation(({ where }: { where: { id: string } }) =>
        Promise.resolve({
          userId: "user-1",
          kind: "human",
          isOwner: false,
          id: where.id,
        }),
      );
    });

    it("fan-out update: personal + already-shared-with-other + already-with-new-person", async () => {
      // milk personal; bread shared with Tal; eggs already shared with Michal (new person).
      const byId = new Map([
        [milkId, row(milkId, "חלב", [employeeId])],
        [breadId, row(breadId, "לחם", [employeeId, talId])],
        [eggsId, row(eggsId, "ביצים", [employeeId, michalId])],
      ]);
      itemFindFirst.mockImplementation(({ where }: { where: { id?: string } }) =>
        Promise.resolve(byId.get(where.id ?? "") ?? null),
      );

      const result = await applyEmployeeRecords(
        employeeId,
        {
          lists: [
            {
              action: "update",
              listType: "shopping",
              listName: "",
              items: [
                { item_id: milkId },
                { item_id: breadId },
                { item_id: eggsId },
              ],
              targets: [],
            },
          ],
          filing: [],
        },
        {
          scope: "shared",
          addedById: employeeId,
          visibleTo: [employeeId, michalId],
          itemOnly: true,
        },
        employeeId,
      );

      expect(itemUpdate).toHaveBeenCalledTimes(2);
      const updates = itemUpdate.mock.calls.map(
        (call: [{ where: { id: string }; data: { visibleTo: string[] } }]) =>
          call[0],
      );
      const milkUpdate = updates.find((c) => c.where.id === milkId);
      const breadUpdate = updates.find((c) => c.where.id === breadId);
      const eggsUpdate = updates.find((c) => c.where.id === eggsId);
      expect(milkUpdate?.data.visibleTo.sort()).toEqual(
        [employeeId, michalId].sort(),
      );
      expect(breadUpdate?.data.visibleTo.sort()).toEqual(
        [employeeId, talId, michalId].sort(),
      );
      expect(eggsUpdate).toBeUndefined();

      const byItem = Object.fromEntries(
        result.mutations.map((m) => [m.itemId, m.shareOutcome]),
      );
      expect(byItem[milkId]).toEqual({
        newlySharedCount: 1,
        alreadySharedCount: 0,
      });
      expect(byItem[breadId]).toEqual({
        newlySharedCount: 1,
        alreadySharedCount: 0,
      });
      expect(byItem[eggsId]).toEqual({
        newlySharedCount: 0,
        alreadySharedCount: 1,
      });
      // Yogurt was never listed — engine does not auto-scan the shopping shell.
      expect(byItem[yogurtId]).toBeUndefined();
      expect(result.shareMisses).toEqual([]);
    });

    it("does not revoke existing partners when incoming targets name only the new person", async () => {
      itemFindFirst.mockResolvedValue(
        row(breadId, "לחם", [employeeId, talId]),
      );
      await applyEmployeeRecords(
        employeeId,
        {
          lists: [
            {
              action: "update",
              listType: "shopping",
              listName: "",
              items: [{ item_id: breadId }],
              targets: [],
            },
          ],
          filing: [],
        },
        {
          scope: "shared",
          addedById: employeeId,
          // Planner often emits only owner + new partner — merge must keep Tal.
          visibleTo: [employeeId, michalId],
          itemOnly: true,
        },
        employeeId,
      );
      expect(itemUpdate).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: breadId },
          data: expect.objectContaining({
            scope: "shared",
            visibleTo: expect.arrayContaining([employeeId, talId, michalId]),
          }),
        }),
      );
      const saved = itemUpdate.mock.calls[0][0].data.visibleTo as string[];
      expect(saved).toHaveLength(3);
    });

    it("new shopping add with empty targets stays personal (no inherit from sibling shares)", async () => {
      itemFindFirst.mockResolvedValue(null);
      const result = await applyEmployeeRecords(
        employeeId,
        {
          lists: [
            {
              action: "add",
              listType: "shopping",
              listName: "",
              items: [{ "שם פריט": "יוגורט" }],
              targets: [],
            },
          ],
          filing: [],
        },
        { scope: "personal", addedById: employeeId, visibleTo: [employeeId] },
        employeeId,
      );
      expect(itemCreate).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            scope: "personal",
            visibleTo: [employeeId],
          }),
        }),
      );
      expect(result.mutations[0]?.action).toBe("add");
      expect(result.mutations[0]?.collabApply).toBeUndefined();
    });

    it("unshare fan-out: every listed item drops Michal; Tal co-shares preserved", async () => {
      const byId = new Map([
        [milkId, row(milkId, "חלב", [employeeId, michalId])],
        [breadId, row(breadId, "לחם", [employeeId, michalId, talId])],
        [eggsId, row(eggsId, "ביצים", [employeeId, michalId])],
        [yogurtId, row(yogurtId, "יוגורט", [employeeId, talId])],
      ]);
      itemFindFirst.mockImplementation(({ where }: { where: { id?: string } }) =>
        Promise.resolve(byId.get(where.id ?? "") ?? null),
      );

      const result = await applyEmployeeRecords(
        employeeId,
        {
          lists: [
            {
              action: "update",
              listType: "shopping",
              listName: "",
              items: [
                { item_id: milkId },
                { item_id: breadId },
                { item_id: eggsId },
              ],
              targets: [],
            },
          ],
          filing: [],
        },
        {
          scope: "personal",
          addedById: employeeId,
          visibleTo: [employeeId],
          removeIds: [michalId],
          itemOnly: true,
        },
        employeeId,
      );

      expect(itemUpdate).toHaveBeenCalledTimes(3);
      const updates = itemUpdate.mock.calls.map(
        (call: [{ where: { id: string }; data: { visibleTo: string[] } }]) =>
          call[0],
      );
      expect(
        updates.find((c) => c.where.id === milkId)?.data.visibleTo.sort(),
      ).toEqual([employeeId].sort());
      expect(
        updates.find((c) => c.where.id === breadId)?.data.visibleTo.sort(),
      ).toEqual([employeeId, talId].sort());
      expect(
        updates.find((c) => c.where.id === eggsId)?.data.visibleTo.sort(),
      ).toEqual([employeeId].sort());
      expect(updates.find((c) => c.where.id === yogurtId)).toBeUndefined();
      expect(result.events.filter((e) => e.unshared)).toHaveLength(3);
      expect(result.shareMisses).toEqual([]);
    });

    it("unshare fan-out mixed: only Michal-shared rows are updated when listed", async () => {
      const byId = new Map([
        [milkId, row(milkId, "חלב", [employeeId, michalId])],
        [breadId, row(breadId, "לחם", [employeeId])],
        [eggsId, row(eggsId, "ביצים", [employeeId, talId])],
      ]);
      itemFindFirst.mockImplementation(({ where }: { where: { id?: string } }) =>
        Promise.resolve(byId.get(where.id ?? "") ?? null),
      );

      await applyEmployeeRecords(
        employeeId,
        {
          lists: [
            {
              action: "update",
              listType: "shopping",
              listName: "",
              items: [{ item_id: milkId }],
              targets: [],
            },
          ],
          filing: [],
        },
        {
          scope: "personal",
          addedById: employeeId,
          visibleTo: [employeeId],
          removeIds: [michalId],
          itemOnly: true,
        },
        employeeId,
      );

      expect(itemUpdate).toHaveBeenCalledTimes(1);
      expect(itemUpdate.mock.calls[0][0]).toEqual(
        expect.objectContaining({
          where: { id: milkId },
          data: expect.objectContaining({
            visibleTo: [employeeId],
          }),
        }),
      );
    });

    it("unshare fan-out covers many live rows when all item_ids are in the ACTION", async () => {
      // More rows than a typical dump preview — engine still applies every listed id.
      const ids = Array.from({ length: 12 }, (_, i) =>
        `11111111-1111-4111-8111-1111111111${String(i).padStart(2, "0")}`,
      );
      const byId = new Map(
        ids.map((id, i) => [
          id,
          row(id, `פריט${i + 1}`, [employeeId, michalId]),
        ]),
      );
      itemFindFirst.mockImplementation(({ where }: { where: { id?: string } }) =>
        Promise.resolve(byId.get(where.id ?? "") ?? null),
      );

      const result = await applyEmployeeRecords(
        employeeId,
        {
          lists: [
            {
              action: "update",
              listType: "shopping",
              listName: "",
              items: ids.map((item_id) => ({ item_id })),
              targets: [],
            },
          ],
          filing: [],
        },
        {
          scope: "personal",
          addedById: employeeId,
          visibleTo: [employeeId],
          removeIds: [michalId],
          itemOnly: true,
        },
        employeeId,
      );

      expect(itemUpdate).toHaveBeenCalledTimes(12);
      for (const id of ids) {
        const update = itemUpdate.mock.calls
          .map((call: [{ where: { id: string }; data: { visibleTo: string[] } }]) => call[0])
          .find((c) => c.where.id === id);
        expect(update?.data.visibleTo).toEqual([employeeId]);
      }
      expect(result.events.filter((e) => e.unshared)).toHaveLength(12);
    });

    it("new shopping add with speaker+partner targets is co-shared explicitly", async () => {
      itemFindFirst.mockResolvedValue(null);
      const result = await applyEmployeeRecords(
        employeeId,
        {
          lists: [
            {
              action: "add",
              listType: "shopping",
              listName: "",
              items: [{ "שם פריט": "יוגורט" }],
              targets: [],
            },
          ],
          filing: [],
        },
        {
          scope: "shared",
          addedById: employeeId,
          visibleTo: [employeeId, michalId],
        },
        employeeId,
      );
      expect(itemCreate).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            scope: "shared",
            visibleTo: expect.arrayContaining([employeeId, michalId]),
          }),
        }),
      );
      expect(result.mutations[0]?.collabApply).toEqual({
        mode: "co_share",
        partnerIds: [michalId],
      });
    });
  });

  describe("item-only share on a personal custom list", () => {
    const aviId = "77201840-1bfb-45a3-9a26-d6d524e13953";
    const custom = {
      id: "amit-custom",
      employeeId,
      listType: "custom",
      name: "קישקושים פרטיים",
      scope: "personal",
      visibleTo: [],
      titleField: "",
    };
    const avi = {
      id: aviId,
      listId: custom.id,
      itemKey: "אבי",
      data: { שם: "אבי", תיאור: "מהמר" },
      scope: "personal",
      addedById: employeeId,
      visibleTo: [employeeId],
      deletedAt: null,
      reminderId: null,
      list: custom,
    };
    const shareAvi = (itemOnly: boolean) =>
      applyEmployeeRecords(
        employeeId,
        {
          lists: [
            {
              action: "update",
              listType: "custom",
              listName: custom.name,
              items: [{ item_id: aviId }],
              targets: [],
            },
          ],
          filing: [],
        },
        {
          scope: "shared",
          addedById: employeeId,
          visibleTo: [employeeId, talId],
          ...(itemOnly ? { itemOnly } : {}),
        },
        employeeId,
      );

    beforeEach(() => {
      listFindFirst.mockResolvedValue(custom);
      itemFindFirst.mockResolvedValue(avi);
      itemUpdate.mockResolvedValue({ id: aviId });
      employeeFindUnique.mockImplementation(({ where }: { where: { id: string } }) =>
        Promise.resolve({ userId: "user-1", kind: "human", isOwner: false, id: where.id }),
      );
    });

    it("shares the row without sharing the list", async () => {
      const result = await shareAvi(true);
      expect(itemUpdate).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: aviId },
          data: expect.objectContaining({
            scope: "shared",
            visibleTo: [employeeId, talId],
          }),
        }),
      );
      expect(listUpdate).not.toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ scope: "shared" }),
        }),
      );
      expect(result.events).toEqual([
        expect.objectContaining({ notifyEmployeeIds: [talId], shared: true }),
      ]);
    });

    it("fallback remove lets an item partner delete it from a personal list", async () => {
      listFindMany.mockResolvedValue([
        {
          ...custom,
          items: [{ ...avi, visibleTo: [employeeId, talId] }],
          employee: { id: employeeId, userId: "user-1" },
        },
      ]);
      const result = await removeVisibleCustomItems({
        userId: "user-1",
        actorId: talId,
        lists: [
          {
            action: "remove",
            listType: "custom",
            listName: custom.name,
            items: [{ item_id: aviId }],
            targets: [],
          },
        ],
      });
      expect(itemUpdate).toHaveBeenCalledWith({
        where: { id: aviId },
        data: { deletedAt: expect.any(Date), reminderId: null },
      });
      expect(result.mutations).toEqual([
        expect.objectContaining({ action: "remove", itemId: aviId, employeeId }),
      ]);
      expect(result.events[0]?.notifyEmployeeIds).toEqual([employeeId]);
    });

    it("fallback remove refuses someone the item is not shared with", async () => {
      listFindMany.mockResolvedValue([
        {
          ...custom,
          items: [avi],
          employee: { id: employeeId, userId: "user-1" },
        },
      ]);
      const result = await removeVisibleCustomItems({
        userId: "user-1",
        actorId: talId,
        lists: [
          {
            action: "remove",
            listType: "custom",
            listName: custom.name,
            items: [{ item_id: aviId }],
            targets: [],
          },
        ],
      });
      expect(itemUpdate).not.toHaveBeenCalled();
      expect(result.mutations).toEqual([]);
    });

    it("still shares the named list for a list-level share", async () => {
      await shareAvi(false);
      expect(listUpdate).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: custom.id },
          data: expect.objectContaining({ scope: "shared" }),
        }),
      );
    });
  });

  it("persists שעה לביצוע on a timed worker להזכיר task at create", async () => {
    const list = {
      id: "lucy-tasks",
      employeeId,
      listType: "tasks",
      name: "",
      titleField: "",
      scope: "personal",
      visibleTo: [],
    };
    listFindFirst.mockResolvedValue(list);
    itemCreate.mockResolvedValue({ id: "lehazkir-maya" });

    const result = await applyEmployeeRecords(
      employeeId,
      {
        lists: [
          {
            action: "add",
            listType: "tasks",
            listName: "",
            items: [
              {
                "שם משימה": "להזכיר לטל לאסוף את מאיה",
                "תאריך לביצוע": "היום",
                "שעה לביצוע": "14:20",
              },
            ],
            targets: [],
          },
        ],
        filing: [],
      },
      {
        scope: "personal",
        addedById: employeeId,
        visibleTo: [employeeId],
      },
      employeeId,
    );

    expect(itemCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({
        listId: list.id,
        data: expect.objectContaining({
          "שם משימה": "להזכיר לטל לאסוף את מאיה",
          "שעה לביצוע": "14:20",
          "תאריך לביצוע": expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
        }),
      }),
    });
    expect(result.mutations.some((row) => row.action === "add")).toBe(true);
  });

  it("adds a custom row even when an existing item shares overlapping field values", async () => {
    const list = {
      id: "maya-lessons",
      employeeId: talId,
      listType: "custom",
      name: "שיעורי הנהיגה של מאיה",
      titleField: "מספר שיעור",
      scope: "shared",
      visibleTo: [talId, employeeId],
    };
    listFindFirst.mockResolvedValue(list);
    itemCreate.mockResolvedValue({ id: "lesson-2-new" });

    const result = await applyEmployeeRecords(
      talId,
      {
        lists: [
          {
            action: "add",
            listType: "custom",
            listName: "שיעורי הנהיגה של מאיה",
            items: [
              { "מספר שיעור": 2, תאריך: "2026-10-01", שולם: "כן" },
            ],
            targets: [],
          },
        ],
        filing: [],
      },
      {
        scope: "shared",
        addedById: employeeId,
        visibleTo: [talId, employeeId],
      },
      employeeId,
    );

    expect(itemUpdate).not.toHaveBeenCalled();
    expect(itemCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({
        listId: list.id,
        itemKey: "2",
        data: {
          "מספר שיעור": 2,
          תאריך: "2026-10-01",
          שולם: "כן",
        },
      }),
    });
    expect(result.mutations).toEqual([
      expect.objectContaining({
        action: "add",
        itemKey: "2",
        listName: "שיעורי הנהיגה של מאיה",
      }),
    ]);
  });

  it("uses titleField for custom item identity", () => {
    expect(
      itemIdentity(
        "custom",
        { שולם: "כן", תאריך: "2026-10-01", "מספר שיעור": 2 },
        "מספר שיעור",
      ),
    ).toBe("2");
  });

  it("prefers the saved list type when the model guesses wrong", () => {
    expect(chooseSavedListType("shopping", ["tasks"])).toBe("tasks");
    expect(chooseSavedListType("shopping", ["shopping", "tasks"])).toBe(
      "shopping",
    );
    expect(chooseSavedListType("tasks", ["shopping", "tasks"])).toBe("tasks");
    expect(chooseSavedListType("custom", [])).toBeNull();
  });

  it("derives a custom list title from item list_name when the list row name is empty", () => {
    expect(
      deriveCustomListName([
        {
          list_name: "שיעורי הנהיגה של מאיה",
          תאריך: "2026-09-29",
          "מספר שיעור": 1,
        },
      ]),
    ).toBe("שיעורי הנהיגה של מאיה");
    expect(
      deriveCustomListName([{ listName: "Maya driving lessons", paid: "no" }]),
    ).toBe("Maya driving lessons");
    expect(
      deriveCustomListName([{ "שם הרשימה": "משימות לעבודה", שם: "פריט" }]),
    ).toBe("משימות לעבודה");
    expect(deriveCustomListName([{ תאריך: "2026-09-29" }])).toBe("");
    expect(deriveCustomListName([])).toBe("");
  });

  it("refuses creating a custom list when listName stays empty after derivation", async () => {
    listFindFirst.mockResolvedValue(null);

    const result = await applyEmployeeRecords(employeeId, {
      lists: [
        {
          action: "add",
          listType: "custom",
          listName: "",
          items: [{ שם: "עוגה" }, { שם: "שתיה" }],
          targets: [],
        },
      ],
      filing: [],
    });

    expect(listCreate).not.toHaveBeenCalled();
    expect(itemCreate).not.toHaveBeenCalled();
    expect(result.mutations).toEqual([]);
  });

  it("creates a named custom list with collision-safe list_name", async () => {
    const listName = "כיבוד · ערב יום הולדת";
    listFindFirst.mockResolvedValue(null);
    listCreate.mockResolvedValue({
      id: "kibud-list",
      employeeId,
      listType: "custom",
      name: listName,
      scope: "personal",
      visibleTo: [],
    });
    itemCreate
      .mockResolvedValueOnce({ id: "item-cake" })
      .mockResolvedValueOnce({ id: "item-drink" });
    itemFindMany.mockResolvedValue([]);

    const result = await applyEmployeeRecords(employeeId, {
      lists: [
        {
          action: "add",
          listType: "custom",
          listName,
          items: [{ שם: "עוגה" }, { שם: "שתיה" }],
          targets: [],
        },
      ],
      filing: [],
    });

    expect(listCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({
        employeeId,
        listType: "custom",
        name: listName,
      }),
    });
    expect(itemCreate).toHaveBeenCalledTimes(2);
    expect(result.mutations).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          action: "add",
          listName,
          itemKey: "עוגה",
        }),
        expect.objectContaining({
          action: "add",
          listName,
          itemKey: "שתיה",
        }),
      ]),
    );
  });

  it("still creates shopping and tasks shells with empty list_name", async () => {
    const shop = {
      id: "shop-1",
      employeeId,
      listType: "shopping",
      name: "",
      scope: "personal",
      visibleTo: [],
    };
    const tasks = {
      id: "tasks-1",
      employeeId,
      listType: "tasks",
      name: "",
      scope: "personal",
      visibleTo: [],
    };
    listFindFirst
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(null);
    listCreate
      .mockResolvedValueOnce(shop)
      .mockResolvedValueOnce(tasks);
    itemCreate
      .mockResolvedValueOnce({ id: "milk-1" })
      .mockResolvedValueOnce({ id: "task-1" });
    itemFindMany.mockResolvedValue([]);

    const result = await applyEmployeeRecords(employeeId, {
      lists: [
        {
          action: "add",
          listType: "shopping",
          listName: "",
          items: [{ "שם פריט": "חלב" }],
          targets: [],
        },
        {
          action: "add",
          listType: "tasks",
          listName: "",
          items: [{ "שם משימה": "להתקשר" }],
          targets: [],
        },
      ],
      filing: [],
    });

    expect(listCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({ listType: "shopping", name: "" }),
    });
    expect(listCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({ listType: "tasks", name: "" }),
    });
    expect(itemCreate).toHaveBeenCalledTimes(2);
    expect(result.mutations).toHaveLength(2);
  });

  it("treats list-title placeholders as phantom custom items", () => {
    const title = "המטרות של הפועל פתח תקווה עד 2030";
    expect(isPhantomCustomListItem(title, { שנה: title })).toBe(true);
    expect(isPhantomCustomListItem(title, { list_name: title })).toBe(true);
    expect(isPhantomCustomListItem(title, { שנה: "", "הישג נדרש": "" })).toBe(
      true,
    );
    expect(
      isPhantomCustomListItem(title, { שנה: "2027", "הישג נדרש": "אליפות" }),
    ).toBe(false);
  });

  it("removes a task even when the model labeled it shopping", async () => {
    const tasksList = {
      id: "tasks-1",
      employeeId,
      listType: "tasks",
      name: "",
      titleField: "",
    };
    const stored = {
      id: "task-1",
      listId: tasksList.id,
      itemKey: "להכין חביתה לילדים",
      data: { "שם משימה": "להכין חביתה לילדים" },
      list: tasksList,
    };
    listFindFirst.mockResolvedValue(tasksList);
    // resolve + remove both load by item_id (list_type comes from the row).
    itemFindFirst.mockResolvedValueOnce(stored).mockResolvedValueOnce(stored);
    itemFindMany.mockResolvedValue([]);
    itemUpdate.mockResolvedValue({ id: "task-1" });

    const result = await applyEmployeeRecords(employeeId, {
      lists: [
        {
          action: "remove",
          listType: "shopping",
          listName: "",
          items: [
            { item_id: "task-1", "שם פריט": "להכין חביתה לילדים" },
          ],
          targets: [],
        },
      ],
      filing: [],
    });

    expect(result.mutations).toEqual([
      expect.objectContaining({
        action: "remove",
        listType: "tasks",
        itemKey: "להכין חביתה לילדים",
      }),
    ]);
    expect(itemUpdate).toHaveBeenCalledWith({
      where: { id: "task-1" },
      data: { deletedAt: expect.any(Date), reminderId: null },
    });
    expect(listCreate).not.toHaveBeenCalled();
  });

  it("formats saved employee data for a new LLM conversation", () => {
    const context = formatEmployeeContext({
      lists: [
        {
          list_type: "shopping",
          owner: "עמית",
          scope: "personal",
          items: [
            {
              item_id: "item-milk",
              "שם פריט": "חלב",
              scope: "personal",
              owner: "עמית",
            },
          ],
        },
        {
          list_type: "tasks",
          owner: "עמית",
          scope: "personal",
          items: [
            {
              item_id: "item-gift",
              "שם משימה": "לקנות מתנה",
              scope: "personal",
              owner: "עמית",
            },
          ],
        },
      ],
      filing: [
        {
          filing_id: "filing-car",
          item_name: "מספר רכב",
          item_info: "3434343",
          item_description: "רכב שלי",
          owner: "עמית",
          scope: "personal",
        },
      ],
    });

    expect(context).toContain("EMPLOYEE_SAVED_DATA");
    expect(context).toContain("חלב");
    expect(context).toContain("לקנות מתנה");
    expect(context).toContain("מספר רכב");
    expect(context).toContain("רכב שלי");
    expect(context).toContain("item_description");
    expect(context).toContain("product תיאור");
    expect(context).toContain("durable personal facts");
    expect(context).toContain("filing");
    expect(context).toContain("LIVE FACTS THIS TURN");
    expect(context).toContain("MUTATE BY ID");
    expect(context).toContain("DELETE WHEN CLEAR");
    expect(context).toContain("BY LINE NUMBER");
    expect(context).toContain("LAST_NUMBERED_DUMP");
    expect(context).toContain("CLOCK TITLE COLLISIONS");
    expect(context).not.toContain("DELETE CONFIRM (rows): empty remove + ask «האם מאשר?»");
    expect(context).toContain("item_id");
    expect(context).toContain("filing_id");
    expect(context).toContain("personal → co-share → assign");
    expect(context).toContain("FORBIDDEN answering AFTER ASSIGN");
  });

  it("active_reminders expose schedule fields + clock_title_collisions for duplicate titles", () => {
    const context = formatEmployeeContext({
      lists: [],
      filing: [],
      reminders: [
        {
          reminder_id: "r-hour",
          item: "לשתות מים",
          list_type: "tasks",
          fire_at: "2026-11-03 11:00",
          repeat: "1:hours",
          recurrence_text: "כל שעה",
          ping: [],
          ping_ids: [],
          owner: "טל",
          text: "לשתות מים",
          last_composed_text: "",
          sent_text: "לשתות מים",
          compose_at_fire: false,
          compose_source: "",
          compose_lookback_hours: 0,
          status: "active",
          send_status: "pending",
          sent: false,
          sent_at: null,
        },
        {
          reminder_id: "r-2h",
          item: "לשתות מים",
          list_type: "tasks",
          fire_at: "2026-11-03 12:00",
          repeat: "2:hours",
          recurrence_text: "כל שעתיים",
          ping: [],
          ping_ids: [],
          owner: "טל",
          text: "לשתות מים",
          last_composed_text: "",
          sent_text: "לשתות מים",
          compose_at_fire: false,
          compose_source: "",
          compose_lookback_hours: 0,
          status: "active",
          send_status: "pending",
          sent: false,
          sent_at: null,
        },
      ],
    });
    expect(context).toContain("r-hour");
    expect(context).toContain("r-2h");
    expect(context).toContain("fire_at");
    expect(context).toContain("recurrence_text");
    expect(context).toContain("clock_title_collisions");
    expect(context).toContain('"count":2');
  });

  it("orders shopping/tasks in context personal then co-share then assign", () => {
    const list = {
      list_type: "shopping" as const,
      owner: "טל",
      scope: "personal" as const,
      items: [
        {
          item_id: "shared-flour",
          "שם פריט": "קמח מלא",
          shared_with: ["מיכל", "טל"],
        },
        {
          item_id: "assign-soap",
          "שם פריט": "סבון",
          assigned_by: "מיכל",
        },
        {
          item_id: "personal-socks",
          "שם פריט": "גרביים",
        },
        {
          item_id: "shared-rice",
          "שם פריט": "אורז",
          shared_with: ["מיכל", "טל"],
        },
      ],
    };
    expect(
      clusterSnapshotShoppingTasksItems(list, list.items).map(
        (item) => item.item_id,
      ),
    ).toEqual([
      "personal-socks",
      "shared-flour",
      "shared-rice",
      "assign-soap",
    ]);

    const context = formatEmployeeContext({
      lists: [list],
      filing: [],
    });
    const jsonStart = context.indexOf('{"lists"');
    expect(jsonStart).toBeGreaterThan(-1);
    const parsed = JSON.parse(context.slice(jsonStart)) as {
      lists: Array<{ items: Array<{ item_id: string }> }>;
    };
    expect(parsed.lists[0]?.items.map((item) => item.item_id)).toEqual([
      "personal-socks",
      "shared-flour",
      "shared-rice",
      "assign-soap",
    ]);
  });

  it("keeps optional task address and phone in saved data", () => {
    const context = formatEmployeeContext({
      lists: [
        {
          list_type: "tasks",
          owner: "עמית",
          scope: "personal",
          items: [
            {
              item_id: "item-plumber",
              "שם משימה": "להתקשר לאינסטלטור",
              "כתובת": "הרצל 5, תל אביב",
              "טלפון": "050-1234567",
              scope: "personal",
              owner: "עמית",
            },
          ],
        },
      ],
      filing: [],
    });

    expect(context).toContain("להתקשר לאינסטלטור");
    expect(context).toContain("הרצל 5, תל אביב");
    expect(context).toContain("050-1234567");
  });

  it("formats dated team schedules for meeting conflict checks", () => {
    const schedules = formatTeamSchedules([
      {
        owner: "טל",
        item_name: "פגישה עם לקוח",
        date: "יום ראשון",
        time: "10:00",
        all_day: false,
      },
    ]);

    expect(schedules).toContain("TEAM_SCHEDULES");
    expect(schedules).toContain("same ownership rules");
    expect(schedules).toContain("טל");
    expect(schedules).toContain("10:00");
  });

  it("carries time ranges and multi-day spans into team schedules", async () => {
    listFindMany.mockResolvedValueOnce([
      {
        listType: "tasks",
        employee: { name: "טל", nickname: null },
        items: [
          {
            itemKey: "פגישה (עמית, טל)",
            data: {
              "שם משימה": "פגישה (עמית, טל)",
              "תאריך לביצוע": "2026-10-20",
              "שעה לביצוע": "10:00",
              "שעת סיום": "12:00",
              "יום שלם": false,
            },
            deletedAt: null,
          },
          {
            itemKey: "בחו\"ל",
            data: {
              "שם משימה": "בחו\"ל",
              "תאריך לביצוע": "2026-10-20",
              "תאריך סיום": "2026-10-22",
              "יום שלם": true,
            },
            deletedAt: null,
          },
        ],
      },
    ]);

    expect(await getTeamSchedules(employeeId)).toEqual([
      {
        owner: "טל",
        item_name: "פגישה (עמית, טל)",
        date: "2026-10-20",
        time: "10:00",
        end_time: "12:00",
        all_day: false,
      },
      {
        owner: "טל",
        item_name: "בחו\"ל",
        date: "2026-10-20",
        time: null,
        end_date: "2026-10-22",
        all_day: true,
      },
    ]);
    expect(formatTeamSchedules([])).toContain("TEAM_SCHEDULES");
  });

  it("scopes team schedules with the same ownership gate as saved data", async () => {
    listFindMany.mockResolvedValueOnce([
      {
        listType: "tasks",
        employee: { name: "טל", nickname: null },
        items: [
          {
            itemKey: "פגישה שלי",
            data: { "שם משימה": "פגישה שלי", "תאריך לביצוע": "יום שלישי" },
            deletedAt: null,
          },
        ],
      },
    ]);

    const nonOwner = await getTeamSchedules(employeeId);
    expect(listFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { listType: "tasks", deletedAt: null, employeeId },
      }),
    );
    expect(nonOwner).toEqual([
      {
        owner: "טל",
        item_name: "פגישה שלי",
        date: "יום שלישי",
        time: null,
        all_day: false,
      },
    ]);

    employeeFindUnique.mockResolvedValueOnce({
      userId: "user-1",
      kind: "human",
      name: "טל",
      nickname: null,
      isOwner: true,
    });
    listFindMany.mockResolvedValueOnce([]);
    await getTeamSchedules(employeeId);
    expect(listFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          listType: "tasks",
          deletedAt: null,
          employee: { userId: "user-1", kind: "human" },
        },
      }),
    );
  });

  it("ties worker items to a speaker via addedBy, visibleTo, or reminder owner/ping", () => {
    const reminders = new Map([
      [
        "rem-maya",
        { ownerId: "maya-id", pingIds: ["maya-id"] },
      ],
      [
        "rem-tal",
        { ownerId: employeeId, pingIds: ["michal-id"] },
      ],
    ]);
    expect(
      workerItemTiedToSpeaker(
        {
          addedById: "maya-id",
          visibleTo: ["maya-id", "lucy-id"],
          reminderId: "rem-maya",
        },
        employeeId,
        reminders,
      ),
    ).toBe(false);
    expect(
      workerItemTiedToSpeaker(
        {
          addedById: employeeId,
          visibleTo: [employeeId, "lucy-id"],
          reminderId: "rem-tal",
        },
        employeeId,
        reminders,
      ),
    ).toBe(true);
    expect(
      workerItemTiedToSpeaker(
        {
          addedById: "lucy-id",
          visibleTo: ["lucy-id"],
          reminderId: "rem-tal",
        },
        employeeId,
        reminders,
      ),
    ).toBe(true);
  });

  it("involves an open job's asker and subject in the worker task", () => {
    const job = {
      __job: {
        kind: "job",
        askerId: "eran-id",
        askerName: "ערן",
        subjectId: employeeId,
        subjectName: "עמית",
        ask: "מה שלומך?",
        state: "open",
        createdAt: "2026-10-09T10:00:00.000Z",
      },
    };
    const row = { addedById: "lucy-id", visibleTo: ["lucy-id"], data: job };
    expect(workerItemTiedToSpeaker(row, employeeId, new Map())).toBe(true);
    expect(workerItemTiedToSpeaker(row, "eran-id", new Map())).toBe(true);
    expect(workerItemTiedToSpeaker(row, "maya-id", new Map())).toBe(false);
  });

  it("tells each viewer how a worker task involves them", async () => {
    const workerId = "lucy-id";
    const talId = "tal-id";
    employeeFindUnique
      .mockResolvedValueOnce({
        userId: "user-1",
        kind: "digital",
        name: "לוסי",
        nickname: "לוסי",
        isOwner: false,
      })
      .mockResolvedValueOnce({
        userId: "user-1",
        kind: "human",
        name: "טל",
        nickname: "טל",
        isOwner: false,
      });
    listFindMany.mockResolvedValueOnce([
      {
        id: "lucy-tasks",
        listType: "tasks",
        name: "",
        scope: "personal",
        visibleTo: [],
        employee: { id: workerId, name: "לוסי", nickname: "לוסי" },
        items: [
          {
            id: "item-tal",
            itemKey: "להזכיר לטל לבדוק את התזכורת",
            data: { "שם משימה": "להזכיר לטל לבדוק את התזכורת" },
            scope: "personal",
            addedById: employeeId,
            visibleTo: [employeeId, workerId],
            reminderId: "rem-tal",
            deletedAt: null,
          },
        ],
      },
    ]);
    reminderFindMany.mockImplementation(
      async (args?: { where?: { id?: { in?: string[] } } }) =>
        args?.where?.id?.in
          ? [{ id: "rem-tal", ownerId: employeeId, pingIds: [talId] }]
          : [],
    );
    employeeFindMany.mockResolvedValueOnce([
      { id: employeeId, name: "עמית", nickname: null, surname: "" },
      { id: talId, name: "טל", nickname: null, surname: "" },
      { id: workerId, name: "לוסי", nickname: null, surname: "" },
    ]);

    const snap = await getEmployeeRecordSnapshot(workerId, {
      scopeItemsToViewerId: talId,
    });
    expect(snap.lists[0]?.items[0]).toMatchObject({
      asked_by: "עמית",
      for: ["טל"],
      viewer_is: "subject",
    });
  });

  it("scopes WORKER_SAVED_DATA items to the current human viewer", async () => {
    const workerId = "lucy-id";
    const mayaId = "maya-id";
    employeeFindUnique
      .mockResolvedValueOnce({
        userId: "user-1",
        kind: "digital",
        name: "לוסי",
        nickname: "לוסי",
        isOwner: false,
      })
      .mockResolvedValueOnce({
        userId: "user-1",
        kind: "human",
        name: "טל",
        nickname: "טל",
        isOwner: false,
      });
    listFindMany.mockResolvedValueOnce([
      {
        id: "lucy-tasks",
        listType: "tasks",
        name: "",
        scope: "personal",
        visibleTo: [],
        employee: { id: workerId, name: "לוסי", nickname: "לוסי" },
        items: [
          {
            id: "item-maya",
            itemKey: "להזכיר למאיוש",
            data: { "שם משימה": "להזכיר למאיוש לקבוע שיעור" },
            scope: "shared",
            addedById: mayaId,
            visibleTo: [mayaId, workerId],
            reminderId: "rem-maya",
            deletedAt: null,
          },
          {
            id: "item-tal",
            itemKey: "לשלוח הודעה למיכל",
            data: { "שם משימה": "לשלוח הודעה למיכל" },
            scope: "personal",
            addedById: employeeId,
            visibleTo: [employeeId],
            reminderId: "rem-tal",
            deletedAt: null,
          },
        ],
      },
    ]);
    reminderFindMany.mockResolvedValueOnce([
      { id: "rem-maya", ownerId: mayaId, pingIds: [mayaId] },
      { id: "rem-tal", ownerId: employeeId, pingIds: ["michal-id"] },
    ]);

    const snap = await getEmployeeRecordSnapshot(workerId, {
      scopeItemsToViewerId: employeeId,
    });
    const labels = snap.lists.flatMap((list) =>
      list.items.map((item) => String(item["שם משימה"] ?? "")),
    );
    expect(labels).toEqual(["לשלוח הודעה למיכל"]);
    expect(labels.join(" ")).not.toContain("מאיוש");
  });

  it("applies add, update, and remove actions for lists, tasks, and filings", async () => {
    const list = { id: "list-1", employeeId, listType: "shopping", name: "" };
    listFindFirst.mockResolvedValueOnce(null).mockResolvedValue(list);
    listCreate.mockResolvedValue(list);
    itemFindUnique
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({
        id: "item-1",
        listId: list.id,
        itemKey: "חלב",
        data: { "שם פריט": "חלב", כמות: 1 },
      });
    itemFindFirst
      .mockResolvedValueOnce({
        // update: resolveListActionAgainstSaved by item_id
        id: "item-1",
        listId: list.id,
        itemKey: "חלב",
        data: { "שם פריט": "חלב", כמות: 1 },
        list: { ...list, titleField: "" },
      })
      .mockResolvedValueOnce({
        // update: apply by item_id
        id: "item-1",
        listId: list.id,
        itemKey: "חלב",
        data: { "שם פריט": "חלב", כמות: 1 },
        list: { ...list, titleField: "" },
      });
    itemCreate.mockResolvedValue({ id: "item-1" });
    itemUpdate.mockResolvedValue({ id: "item-1" });
    itemUpdateMany.mockResolvedValue({ count: 1 });
    itemFindMany.mockResolvedValue([]);
    filingFindFirst.mockResolvedValueOnce({
      // remove_filing by filing_id only (add never looks up by itemName)
      id: "filing-old",
      employeeId,
      itemName: "רישיון ישן",
      itemInfo: "",
      itemDescription: "",
    });
    filingCreate.mockResolvedValue({ id: "filing-1" });
    filingUpdate.mockResolvedValue({ id: "filing-old" });
    filingFindMany.mockResolvedValue([{ id: "filing-old" }]);
    filingUpdateMany.mockResolvedValue({ count: 1 });

    await applyEmployeeMetadata(employeeId, {
      lists: [
        {
          action: "add",
          listType: "shopping",
          listName: "",
          items: [{ "שם פריט": "חלב", כמות: 1 }],
          targets: [],
        },
        {
          action: "update",
          listType: "shopping",
          listName: "",
          items: [{ item_id: "item-1", "שם פריט": "חלב", כמות: 2 }],
          targets: [],
        },
        {
          action: "remove",
          listType: "shopping",
          listName: "",
          items: [{ "שם פריט": "לחם" }],
          targets: [],
        },
      ],
      filing: [
        {
          action: "add_filing",
          itemName: "מספר רכב",
          itemInfo: "3434343",
          itemDescription: "מספר רכב",
          targets: [],
          filingId: "",
        },
        {
          action: "remove_filing",
          itemName: "רישיון ישן",
          itemInfo: "",
          itemDescription: "",
          targets: [],
          filingId: "filing-old",
        },
      ],
    });

    expect(itemCreate).toHaveBeenCalledWith({
      data: {
        listId: "list-1",
        itemKey: "חלב",
        data: { "שם פריט": "חלב", כמות: 1 },
        scope: "personal",
        addedById: employeeId,
        visibleTo: [employeeId],
        urgency: "normal",
      },
    });
    expect(itemUpdate).toHaveBeenCalledWith({
      where: { id: "item-1" },
      data: {
        data: { "שם פריט": "חלב", כמות: 2 },
        scope: "personal",
        addedById: employeeId,
        visibleTo: [employeeId],
      },
    });
    // Remove without item_id must not soft-delete by guessed key.
    expect(itemUpdateMany).not.toHaveBeenCalledWith({
      where: { listId: "list-1", itemKey: "לחם", deletedAt: null },
      data: { deletedAt: expect.any(Date), reminderId: null },
    });
    expect(filingCreate).toHaveBeenCalledWith({
      data: {
        employeeId,
        itemName: "מספר רכב",
        itemInfo: "3434343",
        itemDescription: "מספר רכב",
        addedById: employeeId,
      },
    });
    expect(filingUpdate).toHaveBeenCalledWith({
      where: { id: "filing-old" },
      data: { deletedAt: expect.any(Date) },
    });
  });

  it("allows add_filing with empty item_description", async () => {
    filingCreate.mockResolvedValue({ id: "filing-empty-desc" });
    await applyEmployeeMetadata(employeeId, {
      lists: [],
      filing: [
        {
          action: "add_filing",
          itemName: "שרון וטרינרית",
          itemInfo: "",
          itemDescription: "",
          targets: [],
          filingId: "",
        },
      ],
    });
    expect(filingCreate).toHaveBeenCalledWith({
      data: {
        employeeId,
        itemName: "שרון וטרינרית",
        itemInfo: "",
        itemDescription: "",
        addedById: employeeId,
      },
    });
  });

  describe("acting on a digital worker task", () => {
    const lucyId = "lucy-id";
    const eranId = "eran-id";
    const removeLucyTask = (actorId: string) =>
      applyEmployeeRecords(
        lucyId,
        {
          lists: [
            {
              action: "remove",
              listType: "tasks",
              listName: "",
              items: [{ item_id: "lucy-task" }],
              targets: [],
            },
          ],
          filing: [],
        },
        { scope: "personal", addedById: actorId, visibleTo: [actorId, lucyId] },
        actorId,
      );

    beforeEach(() => {
      listFindFirst.mockResolvedValue({
        id: "lucy-tasks",
        employeeId: lucyId,
        listType: "tasks",
        name: "",
      });
      itemFindFirst.mockResolvedValue({
        id: "lucy-task",
        listId: "lucy-tasks",
        itemKey: "להזכיר לטל לבדוק את התזכורת",
        data: { "שם משימה": "להזכיר לטל לבדוק את התזכורת" },
        scope: "personal",
        addedById: employeeId,
        visibleTo: [employeeId, lucyId],
        reminderId: "rem-1",
        list: { id: "lucy-tasks", listType: "tasks", name: "", titleField: "" },
      });
      itemUpdate.mockResolvedValue({ id: "lucy-task" });
      const people: Record<string, { kind: string; isOwner: boolean; userId: string }> = {
        [lucyId]: { kind: "digital", isOwner: false, userId: "user-1" },
        [talId]: { kind: "human", isOwner: false, userId: "user-1" },
        [eranId]: { kind: "human", isOwner: false, userId: "user-1" },
      };
      employeeFindUnique.mockImplementation(
        async (args: { where: { id: string } }) => people[args.where.id] ?? null,
      );
      reminderFindMany.mockImplementation(
        async (args?: { where?: { id?: { in?: string[] } } }) =>
          args?.where?.id?.in
            ? [{ id: "rem-1", ownerId: employeeId, pingIds: [talId] }]
            : [],
      );
    });

    it("lets the person the clock pings remove it and records who it involved", async () => {
      const result = await removeLucyTask(talId);
      expect(itemUpdate).toHaveBeenCalledWith({
        where: { id: "lucy-task" },
        data: { deletedAt: expect.any(Date), reminderId: null },
      });
      const removed = result.mutations.find((row) => row.itemId === "lucy-task");
      expect(removed?.workerTaskInvolvedIds).toEqual(
        expect.arrayContaining([employeeId, talId]),
      );
    });

    it("refuses someone the task does not involve", async () => {
      const result = await removeLucyTask(eranId);
      expect(itemUpdate).not.toHaveBeenCalled();
      expect(result.mutations).toEqual([]);
    });
  });

  it("updates the only task when the new name does not match the stored key", async () => {
    const list = { id: "lucy-tasks", employeeId, listType: "tasks", name: "" };
    listFindFirst.mockResolvedValue(list);
    itemFindFirst.mockResolvedValue({
      id: "task-1",
      listId: list.id,
      itemKey: "להזכיר לעמית לבדוק מייל",
      data: { "שם משימה": "להזכיר לעמית לבדוק מייל" },
      scope: "personal",
      addedById: employeeId,
      visibleTo: [employeeId],
    });
    itemFindMany.mockResolvedValue([]);
    itemUpdate.mockResolvedValue({ id: "task-1" });

    await applyEmployeeMetadata(employeeId, {
      lists: [
        {
          action: "update",
          listType: "tasks",
          listName: "",
          items: [{ item_id: "task-1", "שם משימה": "להזכיר לטל לבדוק מייל" }],
          targets: [],
        },
      ],
      filing: [],
    });

    expect(itemCreate).not.toHaveBeenCalled();
    expect(itemUpdate).toHaveBeenCalledWith({
      where: { id: "task-1" },
      data: expect.objectContaining({
        itemKey: "להזכיר לטל לבדוק מייל",
        data: expect.objectContaining({
          "שם משימה": "להזכיר לטל לבדוק מייל",
        }),
      }),
    });
  });

  describe("standing task occurrence_change", () => {
    const list = { id: "amit-tasks", employeeId, listType: "tasks", name: "" };
    const kids = {
      id: "kids-1",
      listId: list.id,
      itemKey: "לאסוף את הילדים",
      data: {
        "שם משימה": "לאסוף את הילדים",
        חוזר: "כל יום שישי ב־12:00",
        __recurrence: { freq: "weekly", interval: 1, weekdays: [5], time: "12:00", start: "2026-10-10" },
      },
      scope: "personal",
      addedById: employeeId,
      visibleTo: [employeeId],
    };
    const updateKids = (occurrence_change: Record<string, unknown>) =>
      applyEmployeeMetadata(employeeId, {
        lists: [
          {
            action: "update",
            listType: "tasks",
            listName: "",
            items: [{ item_id: "kids-1", occurrence_change }],
            targets: [],
          },
        ],
        filing: [],
      });
    const storedRule = () =>
      (itemUpdate.mock.calls[0][0].data.data as Record<string, Record<string, unknown>>).__recurrence;

    beforeEach(() => {
      vi.useFakeTimers({ toFake: ["Date"] });
      vi.setSystemTime(new Date("2026-10-11T22:00:00.000Z"));
      listFindFirst.mockResolvedValue(list);
      itemFindFirst.mockResolvedValue(kids);
      itemFindMany.mockResolvedValue([]);
      itemUpdate.mockResolvedValue({ id: "kids-1" });
    });
    afterEach(() => {
      vi.useRealTimers();
    });

    it("cancels only 23.10 and keeps the rule", async () => {
      await updateKids({ date: "2026-10-23", cancel: true });
      expect(storedRule()).toMatchObject({
        weekdays: [5],
        time: "12:00",
        start: "2026-10-10",
        exceptions: [{ date: "2026-10-23", cancel: true }],
      });
      expect(itemNextOccurrences(itemUpdate.mock.calls[0][0].data.data)?.slice(0, 2)).toEqual([
        "2026-10-16 12:00",
        "2026-10-30 12:00",
      ]);
    });

    it("moves only 23.10 to 11:00", async () => {
      await updateKids({ date: "2026-10-23", time: "11:00" });
      expect(storedRule().exceptions).toEqual([{ date: "2026-10-23", time: "11:00" }]);
      expect(itemNextOccurrences(itemUpdate.mock.calls[0][0].data.data)?.slice(0, 3)).toEqual([
        "2026-10-16 12:00",
        "2026-10-23 11:00",
        "2026-10-30 12:00",
      ]);
    });

    it("writes nothing for a day the rule does not land on", async () => {
      await updateKids({ date: "2026-10-22", cancel: true });
      expect(itemUpdate).not.toHaveBeenCalled();
    });

    it("writes nothing on a task without a rule", async () => {
      itemFindFirst.mockResolvedValue({
        ...kids,
        data: { "שם משימה": "לאסוף את הילדים" },
      });
      await updateKids({ date: "2026-10-23", cancel: true });
      expect(itemUpdate).not.toHaveBeenCalled();
    });
  });

  it("notifies watchers and clears assignment tasks when the owner buys a shared item", async () => {
    const list = { id: "tal-shop", employeeId: talId, listType: "shopping", name: "" };
    listFindFirst.mockResolvedValue(list);
    itemFindFirst.mockResolvedValue({
      id: "tuna-1",
      listId: list.id,
      itemKey: "קופסת טונה",
      scope: "shared",
      addedById: employeeId,
      visibleTo: [employeeId, talId],
      data: { "שם פריט": "קופסת טונה", כמות: 1 },
    });
    itemUpdate.mockResolvedValue({ id: "tuna-1" });
    itemUpdateMany.mockResolvedValue({ count: 1 });

    const events = await applyEmployeeMetadata(
      talId,
      {
        lists: [
          {
            action: "remove",
            listType: "shopping",
            listName: "",
            items: [{ item_id: "tuna-1", "שם פריט": "קופסת טונה" }],
            targets: [],
          },
        ],
        filing: [],
      },
      undefined,
      talId,
    );

    expect(events).toEqual([
      {
        notifyEmployeeIds: [employeeId],
        metadata: {
          lists: [
            expect.objectContaining({
              action: "remove",
              listType: "shopping",
              items: [{ item_id: "tuna-1", "שם פריט": "קופסת טונה" }],
            }),
          ],
          filing: [],
        },
        listOwnerId: talId,
        addedById: employeeId,
      },
    ]);
    expect(itemUpdate).toHaveBeenCalledWith({
      where: { id: "tuna-1" },
      data: { deletedAt: expect.any(Date), reminderId: null },
    });
    // No contains-key cascade of assignment tasks.
    expect(itemUpdateMany).not.toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          itemKey: { contains: "קופסת טונה" },
        }),
      }),
    );
  });

  it("removing one standing twin keeps the sibling with the same itemKey", async () => {
    const list = {
      id: "tal-tasks",
      employeeId: talId,
      listType: "tasks",
      name: "",
      titleField: null,
    };
    listFindFirst.mockResolvedValue(list);
    const morning = {
      id: "skazi-am",
      listId: list.id,
      itemKey: "להוריד את סקאזי",
      scope: "personal",
      addedById: talId,
      visibleTo: [],
      reminderId: null,
      linkedReminderId: "r-am",
      data: {
        "שם משימה": "להוריד את סקאזי",
        חוזר: "כל יום ב־09:00",
      },
      list,
    };
    itemFindFirst.mockResolvedValue(morning);
    itemFindUnique.mockResolvedValue(morning);
    reminderFindFirst.mockResolvedValue({
      id: "r-am",
      workerItemId: null,
      itemLabel: "להוריד את סקאזי",
      status: "active",
    });
    const eveningTwin = {
      id: "skazi-pm",
      itemKey: "להוריד את סקאזי",
      reminderId: null,
      linkedReminderId: "r-pm",
      data: {
        "שם משימה": "להוריד את סקאזי",
        חוזר: "כל יום ב־21:00",
      },
      list: { employeeId: talId, listType: "tasks" },
    };
    const assignNote = {
      id: "assign-note",
      itemKey: "להזכיר להוריד את סקאזי",
      reminderId: null,
      data: { "שם משימה": "להזכיר להוריד את סקאזי" },
      list: { employeeId: employeeId, listType: "tasks" },
    };
    // Peer evening standing row — same key, must not be cascade-deleted.
    itemFindMany.mockImplementation(
      async (args?: {
        where?: {
          itemKey?: { contains?: string };
          OR?: Array<{ reminderId?: string; id?: string }>;
          linkedReminderId?: string;
        };
      }) => {
        // removeReminderAndLinkedWorkerTask: only rows with reminderId = r-am
        if (args?.where?.OR) {
          return [];
        }
        // clear soft links by linkedReminderId
        if (args?.where?.linkedReminderId) {
          return [];
        }
        // deleteRelatedAssignmentTasks: contains key
        if (args?.where?.itemKey?.contains) {
          return [eveningTwin, assignNote];
        }
        return [];
      },
    );
    itemUpdate.mockResolvedValue({ id: "skazi-am" });
    itemUpdateMany.mockResolvedValue({ count: 1 });
    reminderUpdate.mockResolvedValue({});
    const twinClocks = [
      {
        id: "r-am",
        itemKey: "להוריד את סקאזי",
        itemLabel: "להוריד את סקאזי",
        workerItemId: null,
        status: "active",
      },
      {
        id: "r-pm",
        itemKey: "להוריד את סקאזי",
        itemLabel: "להוריד את סקאזי",
        workerItemId: null,
        status: "active",
      },
    ];
    // Honour the where clause like the DB would: a lookup by workerItemId
    // (cancelReminderLinkedToWorkerItem) must not return unrelated clocks.
    reminderFindMany.mockImplementation(
      async (args?: { where?: { workerItemId?: string; id?: { in?: string[] } } }) =>
        twinClocks.filter(
          (row) =>
            (args?.where?.workerItemId === undefined ||
              row.workerItemId === args.where.workerItemId) &&
            (!args?.where?.id?.in || args.where.id.in.includes(row.id)),
        ),
    );

    await applyEmployeeMetadata(
      talId,
      {
        lists: [
          {
            action: "remove",
            listType: "tasks",
            listName: "",
            items: [{ item_id: "skazi-am", "שם משימה": "להוריד את סקאזי" }],
            targets: [],
          },
        ],
        filing: [],
      },
      undefined,
      talId,
    );

    expect(itemUpdate).toHaveBeenCalledWith({
      where: { id: "skazi-am" },
      data: { deletedAt: expect.any(Date), reminderId: null },
    });
    // No text/contains cascade: assignment twin and evening twin stay.
    const anyContainsCascade = itemUpdateMany.mock.calls.some(
      (call) =>
        Array.isArray(call[0]?.where?.id?.in) &&
        (call[0].where.id.in.includes("assign-note") ||
          call[0].where.id.in.includes("skazi-pm")),
    );
    expect(anyContainsCascade).toBe(false);
    // Linked morning clock cancelled via FK; evening twin clock must stay.
    expect(reminderUpdate).toHaveBeenCalledWith({
      where: { id: "r-am" },
      data: { status: "cancelled", workerItemId: null },
    });
    expect(reminderUpdate).not.toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: "r-pm" } }),
    );
  });

  it("returns a snapshot of saved lists and filings", async () => {
    listFindMany.mockResolvedValue([
      {
        listType: "tasks",
        name: "",
        scope: "personal",
        visibleTo: [],
        employee: { id: employeeId, name: "עמית", nickname: "עמית" },
        items: [
          {
            id: "task-gift",
            data: { "שם משימה": "לקנות מתנה" },
            scope: "personal",
          },
        ],
      },
    ]);
    filingFindMany.mockResolvedValue([
      {
        id: "filing-car",
        itemName: "מספר רכב",
        itemInfo: "3434343",
        itemDescription: "רכב שלי",
        employee: { name: "עמית", nickname: "עמית" },
      },
    ]);

    await expect(getEmployeeRecordSnapshot(employeeId)).resolves.toEqual({
      lists: [
        {
          list_type: "tasks",
          emoji: "✅",
          owner: "עמית",
          scope: "personal",
          items: [
            {
              item_id: "task-gift",
              "שם משימה": "לקנות מתנה",
              scope: "personal",
              owner: "עמית",
            },
          ],
        },
      ],
      filing: [
        {
          filing_id: "filing-car",
          item_name: "מספר רכב",
          item_info: "3434343",
          item_description: "רכב שלי",
          owner: "עמית",
          scope: "personal",
        },
      ],
      reminders: [],
    });
  });

  it("adds the FK-linked active reminder to a list item and nothing to unlinked items", async () => {
    listFindMany.mockResolvedValue([
      {
        listType: "tasks",
        name: "",
        scope: "personal",
        visibleTo: [],
        employee: { id: employeeId, name: "עמית", nickname: "עמית" },
        items: [
          {
            id: "task-milk",
            data: { "שם משימה": "לקנות חלב" },
            scope: "personal",
            reminderId: "rem-milk",
          },
          {
            id: "task-stale",
            data: { "שם משימה": "להתקשר לבנק" },
            scope: "personal",
            reminderId: "rem-gone",
          },
          {
            id: "task-gift",
            data: { "שם משימה": "לקנות מתנה" },
            scope: "personal",
            reminderId: null,
          },
          {
            id: "task-speaker",
            data: { "שם משימה": "לבדוק שטויות" },
            scope: "personal",
            reminderId: null,
            linkedReminderId: "rem-milk",
          },
        ],
      },
    ]);
    reminderFindMany.mockResolvedValue([
      {
        id: "rem-milk",
        itemLabel: "לקנות חלב",
        listType: "tasks",
        fireAt: new Date("2026-10-07T06:00:00.000Z"),
        repeat: "none",
        pingIds: [employeeId],
        ownerId: employeeId,
        messageText: "לקנות חלב",
        status: "active",
      },
      {
        id: "rem-gift-lookalike",
        itemLabel: "לקנות מתנה",
        listType: "tasks",
        fireAt: new Date("2026-10-08T06:00:00.000Z"),
        repeat: "none",
        pingIds: [employeeId],
        ownerId: employeeId,
        messageText: "לקנות מתנה",
        status: "active",
      },
    ]);

    const snap = await getEmployeeRecordSnapshot(employeeId);
    const items = snap.lists[0]?.items ?? [];
    expect(items.find((item) => item.item_id === "task-milk")).toMatchObject({
      reminder: {
        reminder_id: "rem-milk",
        fire_at: "2026-10-07 09:00",
        repeat: "none",
      },
    });
    expect(items.find((item) => item.item_id === "task-stale")).not.toHaveProperty(
      "reminder",
    );
    expect(items.find((item) => item.item_id === "task-gift")).not.toHaveProperty(
      "reminder",
    );
    expect(items.find((item) => item.item_id === "task-speaker")).toMatchObject({
      reminder: { reminder_id: "rem-milk", fire_at: "2026-10-07 09:00" },
    });
  });

  it("resolves reminder via reverse workerItemId when item FKs are empty", async () => {
    listFindMany.mockResolvedValue([
      {
        listType: "tasks",
        name: "",
        scope: "personal",
        visibleTo: [],
        employee: { id: employeeId, name: "עמית", nickname: "עמית" },
        items: [
          {
            id: "task-reverse",
            data: { "שם משימה": "לבדוק את הבאג" },
            scope: "personal",
            reminderId: null,
            linkedReminderId: null,
          },
        ],
      },
    ]);
    reminderFindMany.mockResolvedValue([
      {
        id: "rem-reverse",
        itemLabel: "לבדוק את הבאג",
        listType: "tasks",
        fireAt: new Date("2026-10-15T17:30:00.000Z"),
        repeat: "none",
        pingIds: [employeeId],
        ownerId: employeeId,
        messageText: "",
        status: "active",
        workerItemId: "task-reverse",
      },
    ]);

    const snap = await getEmployeeRecordSnapshot(employeeId);
    expect(snap.lists[0]?.items[0]).toMatchObject({
      item_id: "task-reverse",
      reminder: {
        reminder_id: "rem-reverse",
        fire_at: "2026-10-15 20:30",
        repeat: "none",
      },
    });
  });

  it("includes empty shared custom lists with shared_with partners", async () => {
    listFindMany.mockResolvedValue([
      {
        id: "bugs",
        listType: "custom",
        name: "בעיות",
        scope: "shared",
        visibleTo: [employeeId, talId],
        employee: { id: employeeId, name: "עמית", nickname: "עמית" },
        items: [],
      },
    ]);
    employeeFindMany.mockResolvedValue([
      { id: employeeId, name: "עמית", nickname: "עמית" },
      { id: talId, name: "טל", nickname: "טל" },
    ]);
    filingFindMany.mockResolvedValue([]);

    await expect(getEmployeeRecordSnapshot(employeeId)).resolves.toEqual({
      lists: [
        {
          list_id: "bugs",
          list_type: "custom",
          list_name: "בעיות",
          // Snapshot always includes effective emoji (canonical custom default).
          emoji: "📋",
          owner: "עמית",
          scope: "shared",
          shared_with: ["עמית", "טל"],
          items: [],
        },
      ],
      filing: [],
      reminders: [],
    });
  });

  it("omits the viewing speaker from filing shared_with", async () => {
    filingFindMany
      .mockResolvedValueOnce([
        {
          id: "f-own",
          itemName: "באגים",
          itemInfo: "",
          itemDescription: "באגים",
          scope: "shared",
          visibleTo: [employeeId, talId],
          employeeId,
          employee: { name: "עמית", nickname: "עמית" },
        },
      ])
      .mockResolvedValueOnce([
        {
          id: "f-partner",
          itemName: "ת.ז",
          itemInfo: "",
          itemDescription: "ת.ז",
          scope: "shared",
          visibleTo: [talId, employeeId],
          employeeId: talId,
          employee: { name: "טל", nickname: "טל" },
        },
      ]);
    employeeFindMany.mockResolvedValue([
      { id: employeeId, name: "עמית", nickname: "עמית" },
      { id: talId, name: "טל", nickname: "טל" },
    ]);
    employeeFindUnique.mockResolvedValue({
      userId: "user-1",
      isOwner: false,
      kind: "human",
      name: "עמית",
      nickname: "עמית",
    });

    const snap = await getEmployeeRecordSnapshot(employeeId);
    expect(snap.filing).toEqual([
      expect.objectContaining({
        filing_id: "f-own",
        scope: "shared",
        shared_with: ["טל"],
      }),
      expect.objectContaining({
        filing_id: "f-partner",
        scope: "shared",
        owner: "טל",
        shared_with: ["טל"],
      }),
    ]);
    expect(snap.filing.every((row) => !(row.shared_with ?? []).includes("עמית"))).toBe(
      true,
    );
  });

  it("shopping/tasks items shared with the viewer appear in the viewer's own list", async () => {
    const eranId = "eran-id";
    const eranTasks = {
      id: "eran-tasks",
      listType: "tasks",
      name: "",
      scope: "personal",
      visibleTo: [],
      employee: { id: eranId, name: "ערן", nickname: null },
    };
    itemFindMany.mockResolvedValue([
      {
        id: "t1",
        data: { "שם משימה": "לבדוק שטויות" },
        scope: "shared",
        visibleTo: [employeeId, eranId],
        list: eranTasks,
      },
      {
        id: "t2",
        data: { "שם משימה": "לשתות הרבה מים" },
        scope: "shared",
        visibleTo: [employeeId, eranId, talId],
        list: eranTasks,
      },
    ]);
    employeeFindMany.mockResolvedValue([
      { id: employeeId, name: "עמית", nickname: null },
      { id: eranId, name: "ערן", nickname: null },
      { id: talId, name: "טל", nickname: null },
    ]);
    filingFindMany.mockResolvedValue([]);

    employeeFindUnique.mockResolvedValue({
      userId: "user-1",
      isOwner: false,
      kind: "human",
      name: "עמית",
      nickname: null,
    });

    const snap = await getEmployeeRecordSnapshot(employeeId);
    expect(snap.lists).toHaveLength(1);
    expect(snap.lists[0]).toMatchObject({ list_type: "tasks", owner: "עמית", scope: "personal" });
    expect(snap.lists[0]).not.toHaveProperty("shared_with");
    expect(snap.lists[0]?.items.map((item) => [item.owner, item.shared_with])).toEqual([
      ["ערן", ["ערן", "עמית"]],
      ["ערן", ["ערן", "עמית", "טל"]],
    ]);
  });

  it("keeps work the viewer assigned to someone else out of the viewer's own list", async () => {
    itemFindMany.mockResolvedValue([
      {
        id: "a1",
        data: { "שם פריט": "חלב" },
        scope: "shared",
        addedById: employeeId,
        visibleTo: [employeeId, talId],
        list: {
          id: "tal-shop",
          listType: "shopping",
          name: "",
          scope: "personal",
          visibleTo: [],
          employee: { id: talId, name: "טל", nickname: null },
        },
      },
    ]);
    employeeFindMany.mockResolvedValue([
      { id: employeeId, name: "עמית", nickname: null },
      { id: talId, name: "טל", nickname: null },
    ]);
    employeeFindUnique.mockResolvedValue({
      userId: "user-1",
      isOwner: false,
      kind: "human",
      name: "עמית",
      nickname: null,
    });
    filingFindMany.mockResolvedValue([]);

    const snap = await getEmployeeRecordSnapshot(employeeId);
    expect(snap.lists).toHaveLength(1);
    expect(snap.lists[0]).toMatchObject({ list_type: "shopping", owner: "טל", scope: "shared_items" });
    expect(snap.lists[0]?.items[0]).toMatchObject({
      "שם פריט": "חלב",
      assigned_by: "עמית",
    });
  });

  it("exposes assigned_by on the assignee's own list when someone else assigned the row", async () => {
    listFindMany.mockResolvedValueOnce([
      {
        id: "amit-shop",
        listType: "shopping",
        name: "",
        scope: "personal",
        visibleTo: [],
        employee: { id: employeeId, name: "עמית", nickname: null },
        items: [
          {
            id: "milk-1",
            itemKey: "חלב",
            data: { "שם פריט": "חלב" },
            scope: "shared",
            addedById: talId,
            visibleTo: [employeeId, talId],
          },
        ],
      },
    ]);
    itemFindMany.mockResolvedValue([]);
    employeeFindMany.mockResolvedValue([
      { id: employeeId, name: "עמית", nickname: null },
      { id: talId, name: "טל", nickname: null },
    ]);
    employeeFindUnique.mockResolvedValue({
      userId: "user-1",
      isOwner: false,
      kind: "human",
      name: "עמית",
      nickname: null,
    });
    filingFindMany.mockResolvedValue([]);

    const snap = await getEmployeeRecordSnapshot(employeeId);
    expect(snap.lists[0]).toMatchObject({
      list_type: "shopping",
      owner: "עמית",
      scope: "personal",
    });
    expect(snap.lists[0]?.items[0]).toMatchObject({
      "שם פריט": "חלב",
      assigned_by: "טל",
    });
    expect(snap.lists[0]?.items[0]).not.toHaveProperty("shared_with");
  });

  it("keeps shared_with on an assigned row when a third partner is also on visible_to", async () => {
    const eranId = "eran-id";
    listFindMany.mockResolvedValueOnce([
      {
        id: "amit-shop",
        listType: "shopping",
        name: "",
        scope: "personal",
        visibleTo: [],
        employee: { id: employeeId, name: "עמית", nickname: null },
        items: [
          {
            id: "milk-2",
            itemKey: "חלב",
            data: { "שם פריט": "חלב" },
            scope: "shared",
            addedById: talId,
            visibleTo: [employeeId, talId, eranId],
          },
        ],
      },
    ]);
    itemFindMany.mockResolvedValue([]);
    employeeFindMany.mockResolvedValue([
      { id: employeeId, name: "עמית", nickname: null },
      { id: talId, name: "טל", nickname: null },
      { id: eranId, name: "ערן", nickname: null },
    ]);
    employeeFindUnique.mockResolvedValue({
      userId: "user-1",
      isOwner: false,
      kind: "human",
      name: "עמית",
      nickname: null,
    });
    filingFindMany.mockResolvedValue([]);

    const snap = await getEmployeeRecordSnapshot(employeeId);
    expect(snap.lists[0]?.items[0]).toMatchObject({
      "שם פריט": "חלב",
      assigned_by: "טל",
      shared_with: ["עמית", "טל", "ערן"],
    });
  });

  it("merges a shared shopping item into the viewer's existing shopping list", async () => {
    const eranId = "eran-id";
    listFindMany.mockResolvedValueOnce([
      {
        id: "amit-shop",
        listType: "shopping",
        name: "",
        scope: "personal",
        visibleTo: [],
        employee: { id: employeeId, name: "עמית", nickname: null },
        items: [{ id: "s1", itemKey: "יין", data: { "שם פריט": "יין" }, scope: "personal", visibleTo: [employeeId] }],
      },
    ]);
    itemFindMany.mockResolvedValue([
      {
        id: "s2",
        data: { "שם פריט": "קפה" },
        scope: "shared",
        visibleTo: [eranId, employeeId],
        list: {
          id: "eran-shop",
          listType: "shopping",
          name: "",
          scope: "personal",
          visibleTo: [],
          employee: { id: eranId, name: "ערן", nickname: null },
        },
      },
    ]);
    employeeFindMany.mockResolvedValue([
      { id: employeeId, name: "עמית", nickname: null },
      { id: eranId, name: "ערן", nickname: null },
    ]);
    employeeFindUnique.mockResolvedValue({
      userId: "user-1",
      isOwner: false,
      kind: "human",
      name: "עמית",
      nickname: null,
    });
    filingFindMany.mockResolvedValue([]);

    const snap = await getEmployeeRecordSnapshot(employeeId);
    expect(snap.lists).toHaveLength(1);
    expect(snap.lists[0]).toMatchObject({ list_type: "shopping", owner: "עמית", scope: "personal" });
    expect(snap.lists[0]?.items.map((item) => item["שם פריט"])).toEqual(["יין", "קפה"]);
    expect(snap.lists[0]?.items[1]).toMatchObject({ item_id: "s2", owner: "ערן", shared_with: ["ערן", "עמית"] });
  });

  it("items shared out of someone's personal custom list stay shared_items", async () => {
    const eranId = "eran-id";
    itemFindMany.mockResolvedValue([
      {
        id: "c1",
        data: { שם: "מרצדס" },
        scope: "shared",
        visibleTo: [eranId, employeeId],
        list: {
          id: "eran-cars",
          listType: "custom",
          name: "רכבים",
          scope: "personal",
          visibleTo: [],
          employee: { id: eranId, name: "ערן", nickname: null },
        },
      },
    ]);
    employeeFindMany.mockResolvedValue([
      { id: employeeId, name: "עמית", nickname: null },
      { id: eranId, name: "ערן", nickname: null },
    ]);
    filingFindMany.mockResolvedValue([]);

    const snap = await getEmployeeRecordSnapshot(employeeId);
    expect(snap.lists).toHaveLength(1);
    expect(snap.lists[0]).toMatchObject({
      list_type: "custom",
      list_name: "רכבים",
      owner: "ערן",
      scope: "shared_items",
    });
  });

  it("an item of a shared list the viewer is on is not duplicated as an unnamed custom entry", async () => {
    const eranId = "eran-id";
    const cars = {
      id: "cars",
      listType: "custom",
      name: "רכבים",
      scope: "shared",
      visibleTo: [eranId, employeeId],
      employee: { id: eranId, name: "ערן", nickname: null },
    };
    const mercedes = {
      id: "car-1",
      itemKey: "מרצדס",
      data: { שם: "מרצדס" },
      scope: "shared",
      visibleTo: [eranId, employeeId],
    };
    listFindMany
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ ...cars, items: [mercedes] }]);
    itemFindMany.mockResolvedValue([{ ...mercedes, list: cars }]);
    employeeFindMany.mockResolvedValue([
      { id: employeeId, name: "עמית", nickname: null },
      { id: eranId, name: "ערן", nickname: null },
    ]);
    filingFindMany.mockResolvedValue([]);

    const snap = await getEmployeeRecordSnapshot(employeeId);
    expect(snap.lists).toHaveLength(1);
    expect(snap.lists[0]).toMatchObject({
      list_type: "custom",
      list_name: "רכבים",
      scope: "shared",
      shared_with: ["ערן", "עמית"],
    });
  });

  it("exposes list_id, visible columns, and title_field; hides removed columns", async () => {
    listFindMany.mockResolvedValue([
      {
        id: "bugs",
        listType: "custom",
        name: "באגים",
        titleField: "שם הבאג",
        columns: ["שם הבאג", "עדיפות"],
        hiddenColumns: ["עיר"],
        scope: "personal",
        visibleTo: [],
        employee: { id: employeeId, name: "עמית", nickname: null },
        items: [
          {
            id: "bug-1",
            itemKey: "כפתור",
            data: { "שם הבאג": "כפתור", עיר: "חיפה", מצב: "פתוח" },
            scope: "personal",
          },
        ],
      },
    ]);
    employeeFindMany.mockResolvedValue([{ id: employeeId, name: "עמית", nickname: null }]);

    const snapshot = await getEmployeeRecordSnapshot(employeeId);

    expect(listFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ deletedAt: null }),
      }),
    );
    expect(snapshot.lists[0]).toMatchObject({
      list_id: "bugs",
      columns: ["שם הבאג", "עדיפות", "מצב"],
      title_field: "שם הבאג",
    });
    expect(snapshot.lists[0]?.items[0]).toMatchObject({ "שם הבאג": "כפתור", מצב: "פתוח" });
    expect(snapshot.lists[0]?.items[0]).not.toHaveProperty("עיר");
  });

  it("stores list-item urgency on add and injects only non-normal into the snapshot", async () => {
    const list = {
      id: "tasks-1",
      employeeId,
      listType: "tasks",
      name: "",
      titleField: "",
      scope: "personal",
      visibleTo: [employeeId],
    };
    employeeFindUnique.mockResolvedValue({
      id: employeeId,
      userId: "user-1",
      name: "עמית",
      nickname: null,
      kind: "human",
      isOwner: false,
    });
    listFindFirst.mockResolvedValue(list);
    listFindMany.mockResolvedValue([
      {
        ...list,
        employee: { id: employeeId, name: "עמית", nickname: null },
        items: [
          {
            id: "water-1",
            itemKey: "לשתות מים",
            data: { "שם משימה": "לשתות מים", "תאריך לביצוע": "2026-10-09" },
            urgency: "urgent",
            scope: "personal",
          },
          {
            id: "milk-1",
            itemKey: "לקנות חלב",
            data: { "שם משימה": "לקנות חלב" },
            urgency: "normal",
            scope: "personal",
          },
        ],
      },
    ]);
    itemCreate.mockResolvedValue({ id: "water-new" });
    itemFindMany.mockResolvedValue([]);
    employeeFindMany.mockResolvedValue([
      { id: employeeId, name: "עמית", nickname: null },
    ]);

    await applyEmployeeMetadata(employeeId, {
      lists: [
        {
          action: "add",
          listType: "tasks",
          listName: "",
          items: [
            {
              "שם משימה": "לשתות מים",
              "תאריך לביצוע": "2026-10-09",
              urgency: "urgent",
            },
          ],
          targets: [],
        },
      ],
      filing: [],
    });

    expect(itemCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({
        itemKey: "לשתות מים",
        data: {
          "שם משימה": "לשתות מים",
          "תאריך לביצוע": "2026-10-09",
        },
        urgency: "urgent",
      }),
    });

    const snapshot = await getEmployeeRecordSnapshot(employeeId);
    expect(snapshot.lists[0]?.items[0]).toMatchObject({
      "שם משימה": "לשתות מים",
      urgency: "urgent",
    });
    expect(snapshot.lists[0]?.items[1]).toMatchObject({
      "שם משימה": "לקנות חלב",
    });
    expect(snapshot.lists[0]?.items[1]).not.toHaveProperty("urgency");

    const context = formatEmployeeContext(snapshot);
    expect(context).toContain('"urgency":"urgent"');
    expect(context).toContain("wrap that whole numbered line");
    expect(context).toContain("‼️");
    expect(context).not.toContain("«דחוף»");
  });

  it("derives list_name from שם הרשימה when the list row name is empty", async () => {
    listFindMany.mockResolvedValue([
      {
        id: "list-work",
        employeeId,
        listType: "custom",
        name: "",
        scope: "shared",
        visibleTo: [employeeId, talId],
        employee: { id: employeeId, name: "עמית", nickname: "עמית" },
        items: [
          {
            id: "work-1",
            itemKey: "לטפל באורח",
            data: { "שם הרשימה": "משימות לעבודה", שם: "לטפל באורח" },
            scope: "shared",
          },
        ],
      },
    ]);
    employeeFindMany.mockResolvedValue([
      { id: employeeId, name: "עמית", nickname: "עמית" },
      { id: talId, name: "טל", nickname: "טל" },
    ]);
    filingFindMany.mockResolvedValue([]);

    const snap = await getEmployeeRecordSnapshot(employeeId);
    expect(snap.lists[0]).toMatchObject({
      list_type: "custom",
      list_name: "משימות לעבודה",
      scope: "shared",
      shared_with: ["עמית", "טל"],
    });
  });

  it("returns owned records with creator and created time", async () => {
    const createdAt = new Date("2026-09-13T07:00:00.000Z");
    listFindMany.mockResolvedValue([
      {
        id: "list-shopping",
        listType: "shopping",
        name: "",
        employee: { name: "טל", nickname: "טל" },
        items: [
          {
            id: "item-milk",
            itemKey: "חלב",
            data: { "שם פריט": "חלב", כמות: 1 },
            addedById: talId,
            createdAt,
            urgency: "normal",
          },
          {
            id: "item-tuna",
            itemKey: "טונה",
            data: { "שם פריט": "טונה", כמות: 2 },
            addedById: employeeId,
            createdAt,
            urgency: "urgent",
          },
        ],
      },
      {
        id: "list-tasks",
        listType: "tasks",
        name: "",
        employee: { name: "טל", nickname: "טל" },
        items: [
          {
            id: "item-book",
            itemKey: "לקרוא ספר",
            data: { "שם משימה": "לקרוא ספר" },
            addedById: talId,
            createdAt,
            urgency: "normal",
          },
        ],
      },
    ]);
    filingFindMany.mockResolvedValue([
      {
        id: "filing-1",
        itemName: "מספר רכב",
        itemInfo: "3434343",
        itemDescription: "",
        addedById: employeeId,
        createdAt,
        employee: { name: "טל", nickname: "טל" },
      },
    ]);
    employeeFindMany.mockResolvedValue([
      { id: employeeId, name: "עמית", nickname: "עמית" },
      { id: talId, name: "טל", nickname: "טל" },
    ]);
    listItemListLinkFindMany.mockResolvedValue([
      {
        listItemId: "item-book",
        list: { id: "list-shopping", listType: "shopping", name: "" },
      },
    ]);
    attachmentLinkFindMany.mockResolvedValue([
      {
        listItemId: "item-tuna",
        filingId: null,
        reminderId: null,
        listId: null,
        attachment: {
          id: "att-1",
          kind: "image",
          fileName: "tuna.jpg",
          deletedAt: null,
        },
      },
    ]);

    await expect(getEmployeeOwnedRecords(talId)).resolves.toEqual({
      employeeId: talId,
      groups: [
        {
          type: "shopping",
          title: "Shopping",
          listId: "list-shopping",
          items: [
            {
              id: "item-milk",
              kind: "list",
              title: "חלב",
              details: [{ label: "כמות", value: "1" }],
              fields: [
                { label: "שם פריט", value: "חלב" },
                { label: "כמות", value: "1" },
              ],
              createdBy: "טל",
              createdAt: createdAt.toISOString(),
            },
            {
              id: "item-tuna",
              kind: "list",
              title: "טונה",
              details: [{ label: "כמות", value: "2" }],
              fields: [
                { label: "שם פריט", value: "טונה" },
                { label: "כמות", value: "2" },
              ],
              createdBy: "עמית",
              createdAt: createdAt.toISOString(),
              urgency: "urgent",
              attachments: [
                { id: "att-1", kind: "image", file_name: "tuna.jpg" },
              ],
            },
          ],
        },
        {
          type: "tasks",
          title: "Tasks",
          listId: "list-tasks",
          items: [
            {
              id: "item-book",
              kind: "list",
              title: "לקרוא ספר",
              details: [],
              fields: [{ label: "שם משימה", value: "לקרוא ספר" }],
              createdBy: "טל",
              createdAt: createdAt.toISOString(),
              linkedLists: [
                {
                  listId: "list-shopping",
                  listType: "shopping",
                  listName: "קניות",
                },
              ],
            },
          ],
        },
        {
          type: "filing",
          title: "Filings",
          items: [
            {
              id: "filing-1",
              kind: "filing",
              title: "מספר רכב",
              details: [{ label: "Details", value: "3434343" }],
              fields: [
                { label: "Name", value: "מספר רכב" },
                { label: "Description", value: "" },
                { label: "Details", value: "3434343" },
              ],
              createdBy: "עמית",
              createdAt: createdAt.toISOString(),
            },
          ],
        },
      ],
    });
  });

  it("returns owned records when a reminder pings a phone (non-UUID)", async () => {
    const createdAt = new Date("2026-09-13T07:00:00.000Z");
    listFindMany.mockResolvedValue([]);
    filingFindMany.mockResolvedValue([]);
    reminderFindMany.mockResolvedValue([
      {
        id: "rem-phone-ping",
        ownerId: talId,
        actorId: talId,
        itemLabel: "להתקשר",
        itemKey: "להתקשר",
        fireAt: createdAt,
        createdAt,
        status: "active",
        repeat: "once",
        messageText: "",
        pingIds: ["972523691495"],
        aboutIds: [],
      },
    ]);
    employeeFindMany.mockResolvedValue([
      { id: talId, name: "טל", nickname: "טל" },
    ]);

    await expect(getEmployeeOwnedRecords(talId)).resolves.toMatchObject({
      employeeId: talId,
      groups: [
        {
          type: "reminders",
          title: "Reminders",
          items: [
            expect.objectContaining({
              id: "rem-phone-ping",
              title: "להתקשר",
              details: expect.arrayContaining([
                { label: "To", value: "972523691495" },
              ]),
            }),
          ],
        },
      ],
    });
    expect(employeeFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: { in: [talId] } },
      }),
    );
  });

  it("keeps a «X צריך לקנות Y» task in the snapshot and never deletes it while reading", async () => {
    listFindMany.mockResolvedValue([
      {
        listType: "tasks",
        name: "",
        scope: "shared",
        visibleTo: [],
        employee: { id: employeeId, name: "לוסי", nickname: "לוסי" },
        items: [
          {
            id: "lucy-apples",
            data: { "שם משימה": "להזכיר לעמית שערן צריך לקנות תפוחים" },
            scope: "shared",
            itemKey: "להזכיר לעמית שערן צריך לקנות תפוחים",
            reminderId: null,
          },
        ],
      },
    ]);
    itemFindMany.mockResolvedValue([]);
    filingFindMany.mockResolvedValue([]);

    const snap = await getEmployeeRecordSnapshot(employeeId);
    expect(snap.lists[0]?.items).toEqual([
      expect.objectContaining({
        item_id: "lucy-apples",
        "שם משימה": "להזכיר לעמית שערן צריך לקנות תפוחים",
      }),
    ]);
    expect(itemUpdateMany).not.toHaveBeenCalled();
  });

  it("emits watcher events when a shared item is added", async () => {
    const list = { id: "tal-shop", employeeId: talId, listType: "shopping", name: "" };
    listFindFirst.mockResolvedValue(list);
    itemFindUnique.mockResolvedValue(null);
    itemFindMany.mockResolvedValue([]);
    itemCreate.mockResolvedValue({ id: "tuna-1" });

    const events = await applyEmployeeMetadata(
      talId,
      {
        lists: [
          {
            action: "add",
            listType: "shopping",
            listName: "",
            items: [{ "שם פריט": "קופסת טונה" }],
            targets: [],
          },
        ],
        filing: [],
      },
      {
        scope: "shared",
        addedById: employeeId,
        visibleTo: [employeeId, talId],
      },
      employeeId,
    );

    expect(events).toEqual([
      {
        notifyEmployeeIds: [talId],
        metadata: {
          lists: [
            expect.objectContaining({
              action: "add",
              items: [{ "שם פריט": "קופסת טונה" }],
            }),
          ],
          filing: [],
        },
        listOwnerId: talId,
        addedById: employeeId,
      },
    ]);
  });

  it("removes a shared custom row even when the model repeats list_name on the item", async () => {
    const list = {
      id: "bugs-list",
      employeeId: talId,
      listType: "custom",
      name: "בעיות",
      scope: "shared",
      visibleTo: [talId, employeeId],
    };
    const stored = {
      id: "bug-1",
      listId: list.id,
      itemKey: "לבדוק שוב את הפונקציונליות",
      data: { תיאור: "לבדוק שוב את הפונקציונליות" },
      scope: "shared",
      addedById: talId,
      visibleTo: [talId, employeeId],
      deletedAt: null,
    };
    listFindFirst.mockResolvedValue(list);
    listFindMany.mockResolvedValue([
      {
        id: "other-custom",
        employeeId: talId,
        listType: "custom",
        name: "חנויות",
        items: [
          {
            id: "store-1",
            itemKey: "אדידס",
            data: { "שם החנות": "אדידס" },
            deletedAt: null,
          },
        ],
      },
      {
        ...list,
        items: [stored],
      },
    ]);
    itemFindFirst.mockResolvedValue(stored);
    itemFindMany.mockResolvedValue([stored]);
    itemUpdate.mockResolvedValue({ id: stored.id });

    const result = await applyEmployeeRecords(
      talId,
      {
        lists: [
          {
            action: "remove",
            listType: "custom",
            listName: "בעיות",
            items: [
              {
                item_id: stored.id,
                list_name: "בעיות",
                תיאור: "לבדוק שוב את הפונקציונליות",
              },
            ],
            targets: [],
          },
        ],
        filing: [],
      },
      {
        scope: "shared",
        addedById: employeeId,
        visibleTo: [talId, employeeId],
      },
      employeeId,
    );

    expect(listFindFirst).toHaveBeenCalledWith({
      where: {
        employeeId: talId,
        listType: "custom",
        name: "בעיות",
        deletedAt: null,
      },
    });
    expect(itemUpdate).toHaveBeenCalledWith({
      where: { id: stored.id },
      data: { deletedAt: expect.any(Date), reminderId: null },
    });
    expect(result.mutations.some((row) => row.action === "remove")).toBe(true);
  });

  it("updates a shared custom row matched by תיאור, not list_name", async () => {
    const list = {
      id: "bugs-list",
      employeeId: talId,
      listType: "custom",
      name: "בעיות",
      scope: "shared",
      visibleTo: [talId, employeeId],
    };
    const stored = {
      id: "bug-2",
      listId: list.id,
      itemKey: "לתמוך ברשימה ריקה",
      data: { תיאור: "לתמוך ברשימה ריקה" },
      scope: "shared",
      addedById: talId,
      visibleTo: [talId, employeeId],
    };
    listFindFirst.mockResolvedValue(list);
    itemFindFirst.mockResolvedValue(stored);
    itemFindMany.mockResolvedValue([stored]);
    itemUpdate.mockResolvedValue({ id: stored.id });

    const result = await applyEmployeeRecords(
      talId,
      {
        lists: [
          {
            action: "update",
            listType: "custom",
            listName: "בעיות",
            items: [
              {
                item_id: stored.id,
                list_name: "בעיות",
                תיאור: "לתמוך ברשימה ריקה",
                סטטוס: "בטיפול",
              },
            ],
            targets: [],
          },
        ],
        filing: [],
      },
      {
        scope: "shared",
        addedById: employeeId,
        visibleTo: [talId, employeeId],
      },
      employeeId,
    );

    expect(itemUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: stored.id },
        data: expect.objectContaining({
          data: expect.objectContaining({
            תיאור: "לתמוך ברשימה ריקה",
            סטטוס: "בטיפול",
          }),
        }),
      }),
    );
    expect(result.mutations.some((row) => row.action === "update")).toBe(true);
  });

  it("matches a shorter bought name to the saved shared item", async () => {
    const list = { id: "tal-shop", employeeId: talId, listType: "shopping", name: "" };
    listFindFirst.mockResolvedValue(list);
    itemFindFirst.mockResolvedValue({
      id: "tuna-1",
      listId: list.id,
      itemKey: "קופסת טונה",
      scope: "shared",
      addedById: employeeId,
      visibleTo: [employeeId, talId],
      data: { "שם פריט": "קופסת טונה" },
    });
    itemUpdate.mockResolvedValue({ id: "tuna-1" });
    itemUpdateMany.mockResolvedValue({ count: 1 });

    const events = await applyEmployeeMetadata(
      talId,
      {
        lists: [
          {
            action: "remove",
            listType: "shopping",
            listName: "",
            items: [{ item_id: "tuna-1", "שם פריט": "טונה" }],
            targets: [],
          },
        ],
        filing: [],
      },
      undefined,
      talId,
    );

    expect(events[0]?.notifyEmployeeIds).toEqual([employeeId]);
    expect(events[0]?.purchased).toBeUndefined();
    expect(itemUpdate).toHaveBeenCalledWith({
      where: { id: "tuna-1" },
      data: { deletedAt: expect.any(Date), reminderId: null },
    });
  });

  it("does not invent assignment watchers by itemKey contains when item is personal", async () => {
    const list = { id: "tal-shop", employeeId: talId, listType: "shopping", name: "" };
    listFindFirst.mockResolvedValue(list);
    itemFindFirst.mockResolvedValue({
      id: "tuna-1",
      listId: list.id,
      itemKey: "טונה",
      scope: "personal",
      addedById: talId,
      visibleTo: [talId],
      data: { "שם פריט": "טונה" },
    });
    itemFindMany.mockResolvedValue([{ list: { employeeId } }]);
    itemUpdate.mockResolvedValue({ id: "tuna-1" });
    itemUpdateMany.mockResolvedValue({ count: 1 });

    const events = await applyEmployeeMetadata(
      talId,
      {
        lists: [
          {
            action: "remove",
            listType: "shopping",
            listName: "",
            items: [{ item_id: "tuna-1", "שם פריט": "טונה" }],
            targets: [],
          },
        ],
        filing: [],
      },
      undefined,
      talId,
    );

    // Personal row has no visible_to partners — no notify via text lookup.
    expect(events).toEqual([]);
  });

  it("notifies watchers when a shared item is updated from employee records", async () => {
    itemFindFirst.mockResolvedValue({
      id: "item-tuna",
      itemKey: "טונה",
      data: { "שם פריט": "טונה", כמות: 1 },
      scope: "shared",
      addedById: employeeId,
      visibleTo: [employeeId, talId],
      list: { id: "tal-shop", employeeId: talId, listType: "shopping", name: "" },
    });
    itemUpdate.mockResolvedValue({ id: "item-tuna" });

    const events = await updateEmployeeRecord(
      talId,
      "item-tuna",
      [
        { label: "שם פריט", value: "טונה" },
        { label: "כמות", value: "3" },
      ],
      employeeId,
    );

    expect(itemUpdate).toHaveBeenCalledWith({
      where: { id: "item-tuna" },
      data: {
        itemKey: "טונה",
        data: { "שם פריט": "טונה", כמות: 3 },
      },
    });
    expect(events[0]?.notifyEmployeeIds).toEqual([talId]);
    expect(events[0]?.metadata.lists[0]?.action).toBe("update");
  });

  it("notifies watchers when a shared item is deleted from employee records", async () => {
    itemFindFirst.mockResolvedValue({
      id: "item-tuna",
      itemKey: "טונה",
      data: { "שם פריט": "טונה" },
      scope: "shared",
      addedById: employeeId,
      visibleTo: [employeeId, talId],
      list: { employeeId: talId, listType: "shopping", name: "" },
    });
    itemUpdate.mockResolvedValue({ id: "item-tuna" });
    itemUpdateMany.mockResolvedValue({ count: 1 });

    const events = await deleteEmployeeRecord(talId, "item-tuna", employeeId);

    expect(itemUpdate).toHaveBeenCalledWith({
      where: { id: "item-tuna" },
      data: { deletedAt: expect.any(Date), reminderId: null },
    });
    expect(events[0]?.notifyEmployeeIds).toEqual([talId]);
    expect(events[0]?.metadata.lists[0]?.action).toBe("remove");
    expect(events[0]?.purchased).toBeUndefined();
  });

  it("F14: refuses REST update of another human's personal item without ACL", async () => {
    const strangerId = "stranger-human";
    itemFindFirst.mockResolvedValue({
      id: "item-private",
      itemKey: "חלב",
      data: { "שם פריט": "חלב" },
      scope: "personal",
      addedById: talId,
      visibleTo: [talId],
      list: { id: "tal-shop", employeeId: talId, listType: "shopping", name: "" },
    });
    employeeFindUnique.mockResolvedValue({
      kind: "human",
      isOwner: false,
    });
    await expect(
      updateEmployeeRecord(
        talId,
        "item-private",
        [{ label: "שם פריט", value: "חלב גנוב" }],
        strangerId,
      ),
    ).rejects.toMatchObject({ statusCode: 403, code: "FORBIDDEN" });
    expect(itemUpdate).not.toHaveBeenCalled();
  });

  it("F14: owner/self can still update own personal item", async () => {
    itemFindFirst.mockResolvedValue({
      id: "item-own",
      itemKey: "לחם",
      data: { "שם פריט": "לחם" },
      scope: "personal",
      addedById: talId,
      visibleTo: [talId],
      list: { id: "tal-shop", employeeId: talId, listType: "shopping", name: "" },
    });
    itemUpdate.mockResolvedValue({ id: "item-own" });
    const events = await updateEmployeeRecord(
      talId,
      "item-own",
      [{ label: "שם פריט", value: "לחם" }],
      talId,
    );
    expect(itemUpdate).toHaveBeenCalled();
    expect(events).toEqual([]);
  });
});
