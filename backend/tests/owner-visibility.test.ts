import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  employeeFindUnique,
  employeeFindMany,
  listFindMany,
  itemFindMany,
  filingFindMany,
  reminderFindMany,
} = vi.hoisted(() => ({
  employeeFindUnique: vi.fn(),
  employeeFindMany: vi.fn(),
  listFindMany: vi.fn(),
  itemFindMany: vi.fn(),
  filingFindMany: vi.fn(),
  reminderFindMany: vi.fn(),
}));

vi.mock("../src/database/prisma.js", () => ({
  prisma: {
    employee: {
      findUnique: employeeFindUnique,
      findMany: employeeFindMany,
    },
    employeeList: { findMany: listFindMany },
    employeeListItem: { findMany: itemFindMany },
    employeeFiling: { findMany: filingFindMany },
    reminder: { findMany: reminderFindMany },
  },
}));

import { getEmployeeRecordSnapshot } from "../src/services/employee-records.service.js";

const talId = "tal-id";
const amitId = "amit-id";
const userId = "user-id";

describe("account owner visibility", () => {
  beforeEach(() => {
    employeeFindUnique.mockReset();
    employeeFindMany.mockReset();
    listFindMany.mockReset();
    itemFindMany.mockReset();
    filingFindMany.mockReset();
    reminderFindMany.mockReset();
  });

  it("limits a non-owner snapshot to their own clocks", async () => {
    employeeFindUnique.mockResolvedValue({
      userId,
      isOwner: false,
      kind: "human",
    });
    listFindMany.mockResolvedValue([]);
    itemFindMany.mockResolvedValue([]);
    filingFindMany.mockResolvedValue([]);
    reminderFindMany.mockResolvedValue([
      {
        itemLabel: "לשתות מים",
        itemKey: "לשתות מים",
        listType: "tasks",
        fireAt: new Date("2026-09-28T10:00:00.000Z"),
        status: "active",
        sendStatus: "pending",
        sentAt: null,
        repeat: "once",
        pingIds: [talId],
        messageText: "",
        ownerId: talId,
        actorId: amitId,
      },
      {
        itemLabel: "לפהק",
        itemKey: "לפהק",
        listType: "tasks",
        fireAt: new Date("2026-09-28T11:00:00.000Z"),
        status: "active",
        sendStatus: "pending",
        sentAt: null,
        repeat: "once",
        pingIds: [amitId],
        messageText: "",
        ownerId: amitId,
        actorId: amitId,
      },
    ]);
    employeeFindMany.mockResolvedValue([
      { id: talId, name: "טל", nickname: "טל", surname: "" },
      { id: amitId, name: "עמית", nickname: "עמית", surname: "" },
    ]);

    const snapshot = await getEmployeeRecordSnapshot(talId);
    expect(snapshot.reminders?.map((row) => row.item)).toEqual(["לשתות מים"]);
    expect(listFindMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { employeeId: talId, deletedAt: null } }),
    );
  });

  it("gives the account owner every human list and every clock", async () => {
    employeeFindUnique.mockResolvedValue({
      userId,
      isOwner: true,
      kind: "human",
      name: "טל",
      nickname: "טל",
    });
    const ownerLists = [
      {
        listType: "tasks",
        name: "",
        employee: { id: amitId, name: "עמית", nickname: "עמית" },
        items: [
          {
            id: "1",
            itemKey: "חלב",
            data: { "שם משימה": "לקנות חלב" },
            scope: "personal",
            addedById: amitId,
            visibleTo: [amitId],
            createdAt: new Date(),
          },
        ],
      },
    ];
    // ownLists (seeAll) + partnerLists (outside-account shared shells).
    listFindMany
      .mockResolvedValueOnce(ownerLists)
      .mockResolvedValueOnce([]);
    itemFindMany.mockResolvedValue([]);
    filingFindMany.mockResolvedValue([]);
    reminderFindMany.mockResolvedValue([
      {
        itemLabel: "לפהק",
        itemKey: "לפהק",
        listType: "tasks",
        fireAt: new Date("2026-09-28T11:00:00.000Z"),
        status: "active",
        sendStatus: "pending",
        sentAt: null,
        repeat: "once",
        pingIds: [amitId],
        messageText: "",
        ownerId: amitId,
        actorId: amitId,
      },
    ]);
    employeeFindMany.mockResolvedValue([
      { id: talId, name: "טל", nickname: "טל", surname: "", kind: "human" },
      { id: amitId, name: "עמית", nickname: "עמית", surname: "", kind: "human" },
    ]);

    const snapshot = await getEmployeeRecordSnapshot(talId);
    expect(snapshot.reminders?.map((row) => row.item)).toEqual(["לפהק"]);
    expect(snapshot.lists[0]?.owner).toBe("עמית");
    expect(listFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { employee: { userId, kind: "human" }, deletedAt: null },
      }),
    );
  });

  it("scopes ambient filings to the speaker even when the speaker is an owner", async () => {
    employeeFindUnique.mockResolvedValue({
      userId,
      isOwner: true,
      kind: "human",
      name: "טל",
      nickname: "טל",
    });
    listFindMany.mockResolvedValue([]);
    itemFindMany.mockResolvedValue([]);
    employeeFindMany.mockResolvedValue([
      { id: talId, name: "טל", nickname: "טל", surname: "", kind: "human" },
      { id: amitId, name: "עמית", nickname: "עמית", surname: "", kind: "human" },
    ]);
    reminderFindMany.mockResolvedValue([]);

    const ownFiling = {
      id: "filing-own",
      itemName: "עיסוק",
      itemInfo: "ניהול",
      itemDescription: "",
      employeeId: talId,
      scope: "personal",
      visibleTo: [talId],
      addedById: talId,
      employee: { name: "טל", nickname: "טל" },
    };
    const sharedWithOwner = {
      id: "filing-shared",
      itemName: "שגרת בית",
      itemInfo: "משותף",
      itemDescription: "",
      employeeId: amitId,
      scope: "shared",
      visibleTo: [amitId, talId],
      addedById: amitId,
      employee: { name: "עמית", nickname: "עמית" },
    };
    const privateOther = {
      id: "filing-private",
      itemName: "העדפה",
      itemInfo: "אל תציעי לי שיתוף",
      itemDescription: "",
      employeeId: amitId,
      scope: "personal",
      visibleTo: [amitId],
      addedById: amitId,
      employee: { name: "עמית", nickname: "עמית" },
    };

    filingFindMany.mockImplementation(async (args: { where?: Record<string, unknown> }) => {
      const where = args.where ?? {};
      if (where.employeeId === talId) {
        return [ownFiling];
      }
      if (where.scope === "shared") {
        // Partner query returns shared rows; privateOther must not be included.
        return [sharedWithOwner];
      }
      // Must never fall back to account-wide filingWhere for ambient filings.
      throw new Error(`unexpected filing findMany where: ${JSON.stringify(where)}`);
    });

    const snapshot = await getEmployeeRecordSnapshot(talId);
    const names = snapshot.filing.map((row) => row.item_name);
    expect(names).toEqual(expect.arrayContaining(["עיסוק", "שגרת בית"]));
    expect(names).not.toContain("העדפה");
    expect(snapshot.filing.some((row) => row.item_info.includes("אל תציעי"))).toBe(
      false,
    );

    const ownCall = filingFindMany.mock.calls.find(
      (call) => call[0]?.where?.employeeId === talId,
    );
    expect(ownCall?.[0]?.where).toEqual({ employeeId: talId, deletedAt: null });
    expect(
      filingFindMany.mock.calls.some(
        (call) =>
          call[0]?.where?.employee &&
          typeof call[0].where.employee === "object" &&
          (call[0].where.employee as { userId?: string }).userId === userId,
      ),
    ).toBe(false);
  });
});
