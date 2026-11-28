/**
 * P1.6 — Unify tip picker with Soft Try soft:{capability} suppress.
 *
 * Tips-P0a: shopping_adv_share is Share under list_share; soft:share blocks it.
 * shopping_basic_add is shopping_list how-to — not Soft Try share.
 * soft:reminders blocks reminder tips; unrelated shopping tips stay eligible.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { capabilityIdsForTipKey } from "../src/services/capability-catalog.js";
import {
  softTryOpportunityCapsForTipKey,
  tipBlockedBySoftTrySuppress,
  evaluateValidModelComplementaryOffer,
} from "../src/services/opportunity.service.js";
import {
  softTryOpportunityKey,
  tipOpportunityKey,
} from "../src/services/pie-interaction-state.js";

const { tipFindMany, tipProgressFindMany, resolveSpeakerCapabilityFamiliarity } =
  vi.hoisted(() => ({
    tipFindMany: vi.fn(),
    tipProgressFindMany: vi.fn(),
    resolveSpeakerCapabilityFamiliarity: vi.fn(async () => new Map()),
  }));

vi.mock("../src/database/prisma.js", () => ({
  prisma: {
    tip: {
      findMany: tipFindMany,
      findFirst: vi.fn(async () => null),
      findUnique: vi.fn(async () => null),
      create: vi.fn(),
      update: vi.fn(),
      deleteMany: vi.fn(async () => ({ count: 0 })),
    },
    tipProgress: {
      findMany: tipProgressFindMany,
      findUnique: vi.fn(async () => null),
      create: vi.fn(),
      update: vi.fn(),
    },
    employee: { findMany: vi.fn(async () => []) },
  },
}));

vi.mock("../src/services/capability-evidence.js", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("../src/services/capability-evidence.js")>();
  return {
    ...actual,
    resolveSpeakerCapabilityFamiliarity,
  };
});

import { hasEligibleTipCandidateForTurn } from "../src/services/tips.service.js";

const USER = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const SPEAKER = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const LUCY = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";

function tipRow(overrides: {
  id: string;
  key: string;
  text: string;
  topic?: string;
  listType?: string;
  triggerArea?: string;
  triggerOp?: string;
  order?: number;
}) {
  return {
    id: overrides.id,
    userId: USER,
    key: overrides.key,
    audience: "member",
    digitalEmployeeId: null,
    triggerKind: "action",
    triggerArea: overrides.triggerArea ?? "lists",
    triggerOp: overrides.triggerOp ?? "add",
    tier: "basic",
    topic: overrides.topic ?? "shopping",
    listType: overrides.listType ?? "shopping",
    unlockAfterTipId: null,
    maxShows: 1,
    order: overrides.order ?? 100,
    enabled: true,
    text: overrides.text,
    outputMode: "static",
    createdAt: new Date("2026-01-01T00:00:00Z"),
    updatedAt: new Date("2026-01-01T00:00:00Z"),
  };
}

const speaker = {
  id: SPEAKER,
  userId: USER,
  firstName: "טל",
  lastName: "",
  type: "human",
  phone: null,
  isOwner: true,
  addressGender: "male" as const,
};

const shoppingAddOp = {
  area: "lists" as const,
  op: "add" as const,
  listType: "shopping",
  topic: "shopping" as const,
};

describe("P1.6 catalog + soft↔tip suppress helpers", () => {
  it("Tips-P0a: shopping_adv_share → Soft Try share; basic_add → shopping_list only", () => {
    expect(capabilityIdsForTipKey("shopping_basic_add")).toEqual([
      "shopping_list",
    ]);
    expect(softTryOpportunityCapsForTipKey("shopping_basic_add")).toEqual([]);
    expect(capabilityIdsForTipKey("shopping_adv_share")).toEqual(["list_share"]);
    expect(softTryOpportunityCapsForTipKey("shopping_adv_share")).toEqual([
      "share",
    ]);
    expect(capabilityIdsForTipKey("shopping_basic_show")).toEqual([
      "shopping_list",
    ]);
    // Soft Try lists domain is custom_list only — shopping_list tips have no soft cap.
    expect(softTryOpportunityCapsForTipKey("shopping_basic_show")).toEqual([]);
    expect(softTryOpportunityCapsForTipKey("reminders_adv_repeat")).toEqual([
      "reminders",
    ]);
  });

  it("soft:share blocks Share tips; soft:reminders blocks reminder tips only", () => {
    const shareSuppress = new Set([softTryOpportunityKey("share")]);
    expect(
      tipBlockedBySoftTrySuppress("shopping_basic_add", shareSuppress),
    ).toBe(false);
    expect(
      tipBlockedBySoftTrySuppress("shopping_adv_share", shareSuppress),
    ).toBe(true);
    expect(
      tipBlockedBySoftTrySuppress("shopping_basic_show", shareSuppress),
    ).toBe(false);
    expect(
      tipBlockedBySoftTrySuppress("reminders_adv_repeat", shareSuppress),
    ).toBe(false);

    const reminderSuppress = new Set([softTryOpportunityKey("reminders")]);
    expect(
      tipBlockedBySoftTrySuppress("reminders_adv_repeat", reminderSuppress),
    ).toBe(true);
    expect(
      tipBlockedBySoftTrySuppress("shopping_basic_add", reminderSuppress),
    ).toBe(false);
  });

  it("tip:shopping_adv_share suppress blocks Soft Try share (reverse gate)", () => {
    const verdict = evaluateValidModelComplementaryOffer({
      opportunity: {
        capability: "share",
        preview: "רוצה לשתף את החלב עם מיכל?",
      },
      mutateRequested: true,
      applied: [
        { capability: "lists", id: "item-1", title: "חלב", created: true },
      ],
      suppressKeys: new Set([tipOpportunityKey("shopping_adv_share")]),
      member: true,
    });
    expect(verdict).toEqual({ valid: false, reason: "tip_suppressed" });
  });

  it("tip:shopping_basic_add suppress does not block Soft Try share", () => {
    const verdict = evaluateValidModelComplementaryOffer({
      opportunity: {
        capability: "share",
        preview: "רוצה לשתף את החלב עם מיכל?",
      },
      mutateRequested: true,
      applied: [
        { capability: "lists", id: "item-1", title: "חלב", created: true },
      ],
      suppressKeys: new Set([tipOpportunityKey("shopping_basic_add")]),
      member: true,
    });
    expect(verdict.valid).toBe(true);
  });
});

describe("P1.6 tip picker honors soft:{capability}", () => {
  beforeEach(() => {
    tipFindMany.mockReset();
    tipProgressFindMany.mockReset();
    tipProgressFindMany.mockResolvedValue([]);
    resolveSpeakerCapabilityFamiliarity.mockReset();
    resolveSpeakerCapabilityFamiliarity.mockResolvedValue(new Map());
  });

  const basePick = {
    userId: USER,
    speaker,
    digitalEmployeeId: LUCY,
    requireNextStep: true as const,
    prospectOnboarding: { enabled: false, inboundTurnCount: 1 },
    appliedOps: [shoppingAddOp],
    // H1b: tip peek requires model-selected keys (no complementary auto-pick).
    modelTipKeys: ["shopping_adv_share"] as string[],
    tipExtraFacts: { item_label: "חלב" },
    contextualGates: { hasHouseholdPeer: true },
  };

  it("first shopping add + peer + soft:share → no Share tip", async () => {
    tipFindMany.mockResolvedValue([
      tipRow({
        id: "share-adv",
        key: "shopping_adv_share",
        text: "רוצה לשתף את «{item_label}» או את רשימת הקניות עם מישהו מהבית?",
        order: 104,
      }),
    ]);
    expect(
      await hasEligibleTipCandidateForTurn({
        ...basePick,
        suppressKeys: new Set([softTryOpportunityKey("share")]),
      }),
    ).toBe(false);
  });

  it("soft:share leaves unrelated shopping tip eligible", async () => {
    tipFindMany.mockResolvedValue([
      tipRow({
        id: "qty",
        key: "shopping_mid_qty",
        text: "רוצה לציין גם כמות ל«{item_label}»?",
        order: 103,
      }),
    ]);
    expect(
      await hasEligibleTipCandidateForTurn({
        ...basePick,
        modelTipKeys: ["shopping_mid_qty"],
        suppressKeys: new Set([softTryOpportunityKey("share")]),
      }),
    ).toBe(true);
  });

  it("first shopping add without soft suppress → Share tip still eligible", async () => {
    tipFindMany.mockResolvedValue([
      tipRow({
        id: "share-adv",
        key: "shopping_adv_share",
        text: "רוצה לשתף את «{item_label}» או את רשימת הקניות עם מישהו מהבית?",
      }),
    ]);
    expect(await hasEligibleTipCandidateForTurn(basePick)).toBe(true);
  });

  it("H1b silence: empty modelTipKeys → Share tip not eligible even without suppress", async () => {
    tipFindMany.mockResolvedValue([
      tipRow({
        id: "share-adv",
        key: "shopping_adv_share",
        text: "רוצה לשתף את «{item_label}» או את רשימת הקניות עם מישהו מהבית?",
      }),
    ]);
    expect(
      await hasEligibleTipCandidateForTurn({
        ...basePick,
        modelTipKeys: [],
      }),
    ).toBe(false);
  });

  it("soft:reminders blocks reminder tip; Share tip stays eligible", async () => {
    tipFindMany.mockResolvedValue([
      tipRow({
        id: "share-adv",
        key: "shopping_adv_share",
        text: "רוצה לשתף את «{item_label}» או את רשימת הקניות עם מישהו מהבית?",
        order: 100,
      }),
      {
        ...tipRow({
          id: "rem-adv",
          key: "reminders_adv_repeat",
          text: "רוצה שהתזכורת «{item_label}» תהיה קבועה?",
          topic: "reminders",
          listType: "",
          triggerArea: "reminders",
          triggerOp: "add",
          order: 500,
        }),
      },
    ]);
    expect(
      await hasEligibleTipCandidateForTurn({
        ...basePick,
        modelTipKeys: ["shopping_adv_share", "reminders_adv_repeat"],
        suppressKeys: new Set([softTryOpportunityKey("reminders")]),
      }),
    ).toBe(true);
  });

  it("tip:shopping_adv_share suppress still blocks that tip", async () => {
    tipFindMany.mockResolvedValue([
      tipRow({
        id: "share-adv",
        key: "shopping_adv_share",
        text: "רוצה לשתף את «{item_label}» או את רשימת הקניות עם מישהו מהבית?",
      }),
    ]);
    expect(
      await hasEligibleTipCandidateForTurn({
        ...basePick,
        suppressKeys: new Set([tipOpportunityKey("shopping_adv_share")]),
      }),
    ).toBe(false);
  });
});
