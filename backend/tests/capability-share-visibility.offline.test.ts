/**
 * Owner-only ≠ peer sharing — offline fixtures for list_share / directory_share
 * plus loader-path assign (addedById=asker) regression.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  reminderFindMany,
  listItemFindMany,
  filingFindMany,
  attachmentFindMany,
  contactFindMany,
  bookFindMany,
  tipFindMany,
  tipProgressFindMany,
} = vi.hoisted(() => ({
  reminderFindMany: vi.fn(async () => []),
  listItemFindMany: vi.fn(async () => []),
  filingFindMany: vi.fn(async () => []),
  attachmentFindMany: vi.fn(async () => []),
  contactFindMany: vi.fn(async () => []),
  bookFindMany: vi.fn(async () => []),
  tipFindMany: vi.fn(async () => []),
  tipProgressFindMany: vi.fn(async () => []),
}));

vi.mock("../src/database/prisma.js", () => ({
  prisma: {
    reminder: { findMany: reminderFindMany },
    employeeListItem: { findMany: listItemFindMany },
    employeeFiling: { findMany: filingFindMany },
    attachmentLink: { findMany: attachmentFindMany },
    contact: { findMany: contactFindMany },
    contactBook: { findMany: bookFindMany },
    tip: { findMany: tipFindMany },
    tipProgress: { findMany: tipProgressFindMany },
  },
}));

import { getCapability } from "../src/services/capability-catalog.js";
import {
  capabilityListItemEvidenceWhere,
  evaluateCapabilityFamiliarity,
  evidenceEventsFromLoadedListItems,
  evidenceFromContactBookRows,
  evidenceFromContactRows,
  evidenceFromFilingRows,
  evidenceFromListItemRows,
  loadCapabilityEvidenceEvents,
  normalizeVisibleToIds,
  sharedFromScopeVisible,
} from "../src/services/capability-evidence.js";
import { evaluateValidModelComplementaryOffer } from "../src/services/opportunity.service.js";

const OWNER = "owner-1";
const PEER = "peer-2";
const ASSIGNEE = "assignee-3";
const ASKER = "asker-4";
const now = new Date("2026-11-29T12:00:00.000Z");

const listShare = () => getCapability("list_share")!;
const directoryShare = () => getCapability("directory_share")!;
const filingStore = () => getCapability("filing_store")!;
const shoppingList = () => getCapability("shopping_list")!;
const directoryContacts = () => getCapability("directory_contacts")!;

function softTryShare(usingIds: string[]) {
  return evaluateValidModelComplementaryOffer({
    opportunity: {
      capability: "share",
      preview: "רוצה שאשתף את זה עם מישהו?",
    },
    mutateRequested: true,
    applied: [
      { capability: "lists", id: "item-1", title: "יוגורט", created: true },
    ],
    usingCapabilityIds: new Set(usingIds),
    member: true,
  });
}

function usingIdsFromEvents(
  events: Parameters<typeof evaluateCapabilityFamiliarity>[1],
): string[] {
  const fam = evaluateCapabilityFamiliarity(
    listShare(),
    events,
    new Set(),
    now,
  );
  return fam.using ? ["list_share"] : [];
}

describe("sharedFromScopeVisible — owner-only ≠ peer", () => {
  it("normalizes and dedupes visibleTo; duplicate owner never counts as peer", () => {
    expect(normalizeVisibleToIds([OWNER, " ", OWNER, PEER, ""])).toEqual([
      OWNER,
      PEER,
    ]);
    expect(sharedFromScopeVisible("personal", [OWNER, OWNER], OWNER)).toBe(
      false,
    );
    expect(sharedFromScopeVisible("personal", [OWNER], OWNER)).toBe(false);
    expect(sharedFromScopeVisible("personal", [], OWNER)).toBe(false);
    expect(sharedFromScopeVisible("personal", [OWNER, PEER], OWNER)).toBe(
      true,
    );
    expect(sharedFromScopeVisible("shared", [OWNER], OWNER)).toBe(true);
    expect(sharedFromScopeVisible("personal", [OWNER], null)).toBe(false);
    expect(sharedFromScopeVisible("personal", [OWNER, PEER], null)).toBe(true);
  });
});

describe("list_share fixtures", () => {
  it("P personal owner-only: not list_share; Soft Try share ok; filing_store+shopping tried", () => {
    const events = [
      ...evidenceFromFilingRows([
        {
          id: "f-p",
          createdAt: now,
          scope: "personal",
          visibleTo: [OWNER],
          ownerId: OWNER,
        },
      ]),
      ...evidenceFromListItemRows([
        {
          id: "i-p",
          createdAt: now,
          listType: "shopping",
          data: { שם: "יוגורט" },
          scope: "personal",
          visibleTo: [OWNER],
          ownerId: OWNER,
        },
      ]),
    ];
    const share = evaluateCapabilityFamiliarity(
      listShare(),
      events,
      new Set(),
      now,
    );
    expect(share.matchCount).toBe(0);
    expect(share.using).toBe(false);
    expect(
      evaluateCapabilityFamiliarity(filingStore(), events, new Set(), now)
        .tried,
    ).toBe(true);
    expect(
      evaluateCapabilityFamiliarity(shoppingList(), events, new Set(), now)
        .tried,
    ).toBe(true);
    expect(softTryShare(usingIdsFromEvents(events)).reason).toBe("ok");
  });

  it("C co-share: two peer-shared rows → list_share using + Soft Try capability_using", () => {
    const events = [
      ...evidenceFromFilingRows([
        {
          id: "f-c",
          createdAt: now,
          scope: "personal",
          visibleTo: [OWNER, PEER],
          ownerId: OWNER,
        },
      ]),
      ...evidenceFromListItemRows([
        {
          id: "i-c",
          createdAt: now,
          listType: "shopping",
          data: { שם: "יוגורט" },
          scope: "personal",
          visibleTo: [OWNER, PEER],
          ownerId: OWNER,
        },
      ]),
    ];
    const share = evaluateCapabilityFamiliarity(
      listShare(),
      events,
      new Set(),
      now,
    );
    expect(share.matchCount).toBe(2);
    expect(share.using).toBe(true);
    expect(softTryShare(["list_share"]).reason).toBe("capability_using");
  });

  it("A assign-shaped (assignee owner + asker in visibleTo, no speaker-owned co-share row)", () => {
    const events = evidenceFromListItemRows([
      {
        id: "i-a1",
        createdAt: now,
        listType: "shopping",
        data: { שם: "חלב" },
        scope: "shared",
        visibleTo: [ASKER, ASSIGNEE],
        ownerId: ASSIGNEE,
      },
      {
        id: "i-a2",
        createdAt: now,
        listType: "shopping",
        data: { שם: "לחם" },
        scope: "personal",
        visibleTo: [ASKER, ASSIGNEE],
        ownerId: ASSIGNEE,
      },
    ]);
    expect(events.some((e) => e.kind === "list.shared")).toBe(true);
    const share = evaluateCapabilityFamiliarity(
      listShare(),
      events,
      new Set(),
      now,
    );
    expect(share.matchCount).toBe(2);
    expect(share.using).toBe(true);
  });

  it("W whole-list shell: owner-only item + listScope=shared still emits list.shared", () => {
    const events = evidenceFromListItemRows([
      {
        id: "i-w",
        createdAt: now,
        listType: "shopping",
        data: { שם: "קפה" },
        scope: "personal",
        visibleTo: [OWNER],
        ownerId: OWNER,
        listScope: "shared",
        listVisibleTo: [OWNER, PEER],
      },
    ]);
    expect(events.filter((e) => e.kind === "list.shared")).toHaveLength(1);
    expect(
      evaluateCapabilityFamiliarity(listShare(), events, new Set(), now).tried,
    ).toBe(true);
  });

  it("W′ whole-list scope=shared with owner-only listVisibleTo still shared via scope", () => {
    expect(
      sharedFromScopeVisible("shared", [OWNER], OWNER),
    ).toBe(true);
    const events = evidenceFromListItemRows([
      {
        id: "i-w2",
        createdAt: now,
        listType: "custom",
        data: { שם: "x" },
        scope: "personal",
        visibleTo: [OWNER],
        ownerId: OWNER,
        listScope: "shared",
        listVisibleTo: [OWNER],
      },
    ]);
    expect(events.some((e) => e.kind === "list.shared")).toBe(true);
  });
});

describe("directory_share / directory_contacts fixtures", () => {
  it("D-P owner-only contact: not directory_share; directory_contacts still tried", () => {
    const events = evidenceFromContactRows([
      {
        id: "c-p",
        createdAt: now,
        scope: "personal",
        visibleTo: [OWNER],
        ownerId: OWNER,
      },
    ]);
    expect(
      evaluateCapabilityFamiliarity(directoryShare(), events, new Set(), now)
        .matchCount,
    ).toBe(0);
    expect(
      evaluateCapabilityFamiliarity(
        directoryContacts(),
        events,
        new Set(),
        now,
      ).tried,
    ).toBe(true);
  });

  it("D-A contact assign-shaped: assignee owner + asker peer counts as directory_share tried", () => {
    const events = evidenceFromContactRows([
      {
        id: "c-a",
        createdAt: now,
        scope: "shared",
        visibleTo: [ASKER, ASSIGNEE],
        ownerId: ASSIGNEE,
      },
    ]);
    expect(
      evaluateCapabilityFamiliarity(directoryShare(), events, new Set(), now)
        .tried,
    ).toBe(true);
  });

  it("D-B contact book owner-only vs peer", () => {
    expect(
      evidenceFromContactBookRows([
        {
          id: "b1",
          updatedAt: now,
          scope: "personal",
          visibleTo: [OWNER],
          ownerId: OWNER,
        },
      ]),
    ).toHaveLength(0);
    expect(
      evidenceFromContactBookRows([
        {
          id: "b2",
          updatedAt: now,
          scope: "personal",
          visibleTo: [OWNER, PEER],
          ownerId: OWNER,
        },
      ]),
    ).toHaveLength(1);
  });
});

describe("loader path — assign addedById=asker", () => {
  beforeEach(() => {
    reminderFindMany.mockReset().mockResolvedValue([]);
    listItemFindMany.mockReset().mockResolvedValue([]);
    filingFindMany.mockReset().mockResolvedValue([]);
    attachmentFindMany.mockReset().mockResolvedValue([]);
    contactFindMany.mockReset().mockResolvedValue([]);
    bookFindMany.mockReset().mockResolvedValue([]);
    tipFindMany.mockReset().mockResolvedValue([]);
    tipProgressFindMany.mockReset().mockResolvedValue([]);
  });

  it("capabilityListItemEvidenceWhere includes addedById OR own lists", () => {
    const where = capabilityListItemEvidenceWhere(ASKER);
    expect(where.deletedAt).toBeNull();
    expect(where.OR).toEqual([
      { list: { employeeId: ASKER, deletedAt: null } },
      { addedById: ASKER },
    ]);
  });

  it("evidenceEventsFromLoadedListItems maps list.employeeId as ownerId (assign home)", () => {
    const events = evidenceEventsFromLoadedListItems([
      {
        id: "assign-row",
        createdAt: now,
        data: { שם: "חלב-הטלה" },
        scope: "personal",
        visibleTo: [ASKER, ASSIGNEE],
        addedById: ASKER,
        list: {
          listType: "shopping",
          scope: "personal",
          visibleTo: [ASSIGNEE],
          employeeId: ASSIGNEE,
        },
      },
    ]);
    expect(events.some((e) => e.kind === "list.shared")).toBe(true);
    expect(
      evaluateCapabilityFamiliarity(listShare(), events, new Set(), now).tried,
    ).toBe(true);
  });

  it("loadCapabilityEvidenceEvents loads addedById=asker assign rows and keeps list_share after fix", async () => {
    listItemFindMany.mockImplementation(async (args: { where?: unknown }) => {
      const where = args.where as ReturnType<
        typeof capabilityListItemEvidenceWhere
      >;
      expect(where).toEqual(capabilityListItemEvidenceWhere(ASKER));
      return [
        {
          id: "assign-loaded-1",
          createdAt: now,
          data: { שם: "יוגורט-הטלה" },
          scope: "shared",
          visibleTo: [ASKER, ASSIGNEE],
          addedById: ASKER,
          list: {
            listType: "shopping",
            scope: "personal",
            visibleTo: [ASSIGNEE],
            employeeId: ASSIGNEE,
          },
        },
        {
          id: "assign-loaded-2",
          createdAt: now,
          data: { שם: "לחם-הטלה" },
          // Personal + peer asker — not scope=shared-only reliance
          scope: "personal",
          visibleTo: [ASKER, ASSIGNEE, ASSIGNEE],
          addedById: ASKER,
          list: {
            listType: "shopping",
            scope: "personal",
            visibleTo: [ASSIGNEE],
            employeeId: ASSIGNEE,
          },
        },
      ];
    });

    const events = await loadCapabilityEvidenceEvents({
      userId: "user-1",
      employeeId: ASKER,
    });
    expect(listItemFindMany).toHaveBeenCalled();
    const shared = events.filter((e) => e.kind === "list.shared");
    expect(shared.length).toBe(2);
    const fam = evaluateCapabilityFamiliarity(
      listShare(),
      events,
      new Set(),
      now,
    );
    expect(fam.matchCount).toBe(2);
    expect(fam.using).toBe(true);

    // Owner-only row on asker's own book must not inflate share.
    listItemFindMany.mockResolvedValue([
      {
        id: "own-personal",
        createdAt: now,
        data: { שם: "פרטי" },
        scope: "personal",
        visibleTo: [ASKER, ASKER],
        addedById: ASKER,
        list: {
          listType: "shopping",
          scope: "personal",
          visibleTo: [ASKER],
          employeeId: ASKER,
        },
      },
    ]);
    const personalOnly = await loadCapabilityEvidenceEvents({
      userId: "user-1",
      employeeId: ASKER,
    });
    expect(personalOnly.some((e) => e.kind === "list.shared")).toBe(false);
  });
});
