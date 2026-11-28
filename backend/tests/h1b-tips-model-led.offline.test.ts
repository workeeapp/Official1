/**
 * H1b — Model-led tip selection, strict no complementary / web_lookup auto-pick.
 * Offline / unit evidence only (mocked prisma).
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  tipFindMany,
  tipProgressFindMany,
  tipProgressFindUnique,
  tipProgressCreate,
  tipDeleteMany,
  employeeFindMany,
  resolveSpeakerCapabilityFamiliarity,
  composeCatalogTip,
} = vi.hoisted(() => ({
  tipFindMany: vi.fn(),
  tipProgressFindMany: vi.fn(),
  tipProgressFindUnique: vi.fn(),
  tipProgressCreate: vi.fn(),
  tipDeleteMany: vi.fn(),
  employeeFindMany: vi.fn(),
  resolveSpeakerCapabilityFamiliarity: vi.fn(async () => new Map()),
  composeCatalogTip: vi.fn(),
}));

vi.mock("../src/database/prisma.js", () => ({
  prisma: {
    tip: {
      findMany: tipFindMany,
      findUnique: vi.fn(),
      findFirst: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
      deleteMany: tipDeleteMany,
    },
    tipProgress: {
      findMany: tipProgressFindMany,
      findUnique: tipProgressFindUnique,
      create: tipProgressCreate,
      update: vi.fn(),
    },
    employee: { findMany: employeeFindMany, findFirst: vi.fn() },
  },
}));

vi.mock("../src/services/capability-evidence.js", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("../src/services/capability-evidence.js")>();
  return { ...actual, resolveSpeakerCapabilityFamiliarity };
});

vi.mock("../src/services/tip-compose.js", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("../src/services/tip-compose.js")>();
  return { ...actual, composeCatalogTip };
});

import {
  formatAvailableTipsContext,
  hasEligibleTipCandidateForTurn,
  resolveAndRecordTipsForTurn,
} from "../src/services/tips.service.js";
import { decidePieArbitration } from "../src/services/pie-arbitration.js";
import {
  softTryOpportunityKey,
  tipOpportunityKey,
} from "../src/services/pie-interaction-state.js";

const USER = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const SPEAKER = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const LUCY = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";

function tipRow(
  overrides: Partial<{
    id: string;
    key: string;
    triggerKind: string;
    triggerArea: string | null;
    triggerOp: string | null;
    topic: string | null;
    listType: string | null;
    order: number;
    text: string;
    outputMode: string;
  }> = {},
) {
  return {
    id: overrides.id ?? "tip-1",
    userId: USER,
    key: overrides.key ?? "shopping_adv_share",
    audience: "member",
    digitalEmployeeId: LUCY,
    triggerKind: overrides.triggerKind ?? "action",
    triggerArea: overrides.triggerArea ?? "lists",
    triggerOp: overrides.triggerOp ?? "add",
    tier: "basic",
    topic: overrides.topic ?? "shopping",
    listType: overrides.listType ?? "shopping",
    unlockAfterKey: null,
    systemSeed: true,
    outputMode: overrides.outputMode ?? "static",
    minIntervalMinutes: 0,
    maxShows: 1,
    order: overrides.order ?? 100,
    text:
      overrides.text ??
      "רוצה לשתף את «{item_label}» או את רשימת הקניות עם מישהו מהבית?",
    enabled: true,
    createdAt: new Date("2026-01-01"),
    updatedAt: new Date("2026-01-01"),
  };
}

const speaker = {
  id: SPEAKER,
  name: "עמית",
  nickname: null,
  kind: "human" as const,
  isOwner: true,
  phone: null,
  addressGender: null,
  profileAttachmentId: null,
};

const shoppingOp = {
  area: "lists" as const,
  op: "add" as const,
  listType: "shopping",
  topic: "shopping" as const,
};

const basePick = {
  userId: USER,
  speaker,
  digitalEmployeeId: LUCY,
  requireNextStep: true as const,
  prospectOnboarding: { enabled: false, inboundTurnCount: 1 },
  appliedOps: [shoppingOp],
  tipExtraFacts: { item_label: "חלב" },
  contextualGates: { hasHouseholdPeer: true },
  recordProgress: false as const,
};

describe("H1b model-led tips (no complementary fallback)", () => {
  beforeEach(() => {
    tipFindMany.mockReset();
    tipProgressFindMany.mockReset();
    tipProgressFindMany.mockResolvedValue([]);
    tipProgressFindUnique.mockResolvedValue(null);
    tipProgressCreate.mockResolvedValue({});
    tipDeleteMany.mockResolvedValue({ count: 0 });
    employeeFindMany.mockResolvedValue([]);
    resolveSpeakerCapabilityFamiliarity.mockReset();
    resolveSpeakerCapabilityFamiliarity.mockResolvedValue(new Map());
    composeCatalogTip.mockReset();
  });

  it("model silence → no tip even when complementary would have matched", async () => {
    tipFindMany.mockResolvedValue([
      tipRow({ id: "share", key: "shopping_adv_share" }),
    ]);
    expect(
      await hasEligibleTipCandidateForTurn({
        ...basePick,
        modelTipKeys: [],
      }),
    ).toBe(false);
    const turn = await resolveAndRecordTipsForTurn({
      ...basePick,
      modelTipKeys: [],
    });
    expect(turn.tipKeys).toEqual([]);
    expect(turn.texts).toEqual([]);
  });

  it("valid model tip key + apply match → tip emits", async () => {
    tipFindMany.mockResolvedValue([
      tipRow({ id: "share", key: "shopping_adv_share" }),
    ]);
    const turn = await resolveAndRecordTipsForTurn({
      ...basePick,
      modelTipKeys: ["shopping_adv_share"],
    });
    expect(turn.tipKeys).toEqual(["shopping_adv_share"]);
    expect(turn.texts[0]).toContain("חלב");
  });

  it("invalid / unknown tip key → no tip (no substitute)", async () => {
    tipFindMany.mockResolvedValue([
      tipRow({ id: "share", key: "shopping_adv_share" }),
    ]);
    const turn = await resolveAndRecordTipsForTurn({
      ...basePick,
      modelTipKeys: ["not_a_real_tip_key"],
    });
    expect(turn.tipKeys).toEqual([]);
  });

  it("model key that does not match applied ops → no tip", async () => {
    tipFindMany.mockResolvedValue([
      tipRow({
        id: "when",
        key: "tasks_mid_when",
        topic: "tasks",
        listType: "tasks",
        text: "רוצה שנוסיף גם מתי למשימה «{item_label}»?",
      }),
    ]);
    const turn = await resolveAndRecordTipsForTurn({
      ...basePick,
      // shopping apply, but model asked for tasks tip
      modelTipKeys: ["tasks_mid_when"],
      tipExtraFacts: { item_label: "חלב" },
    });
    expect(turn.tipKeys).toEqual([]);
  });

  it("suppressed tip key → no tip even when model emits it", async () => {
    tipFindMany.mockResolvedValue([
      tipRow({ id: "share", key: "shopping_adv_share" }),
    ]);
    expect(
      await hasEligibleTipCandidateForTurn({
        ...basePick,
        modelTipKeys: ["shopping_adv_share"],
        suppressKeys: new Set([tipOpportunityKey("shopping_adv_share")]),
      }),
    ).toBe(false);
    expect(
      await hasEligibleTipCandidateForTurn({
        ...basePick,
        modelTipKeys: ["shopping_adv_share"],
        suppressKeys: new Set([softTryOpportunityKey("share")]),
      }),
    ).toBe(false);
  });

  it("unavailable (maxShows exhausted) model key → no substitute tip", async () => {
    tipFindMany.mockResolvedValue([
      tipRow({ id: "share", key: "shopping_adv_share", maxShows: 1 }),
      tipRow({
        id: "howto",
        key: "shopping_basic_add",
        order: 90,
        text: "לידיעתך: אפשר גם לבקש «תוסיפי חלב לקניות» — ואשמור מיד בלי תפריטים.",
      }),
    ]);
    tipProgressFindMany.mockResolvedValue([
      {
        tipId: "share",
        employeeId: SPEAKER,
        digitalEmployeeId: LUCY,
        showCount: 1,
        lastShownAt: new Date(),
      },
    ]);
    const turn = await resolveAndRecordTipsForTurn({
      ...basePick,
      // Model asks for exhausted share tip; howto is still eligible — must not substitute.
      modelTipKeys: ["shopping_adv_share"],
    });
    expect(turn.tipKeys).toEqual([]);
    expect(turn.texts).toEqual([]);
  });

  it("web_lookup_followup does not auto-pick without model key", async () => {
    const webText =
      "After a verified web/places/Shabbat lookup about «{search_topic}», write one short Hebrew tip: for Shabbat/city topics offer a recurring Friday reminder before candle lighting; otherwise offer saving a reminder or sharing. Ground only in FACTS. Skip/empty if search_topic missing.";
    tipFindMany.mockResolvedValue([
      tipRow({
        id: "web",
        key: "web_lookup_followup",
        triggerKind: "general",
        triggerArea: null,
        triggerOp: null,
        topic: null,
        listType: null,
        outputMode: "dynamic",
        text: webText,
        order: 45,
      }),
    ]);
    composeCatalogTip.mockResolvedValue("רוצה תזכורת על הנושא?");
    const silent = await resolveAndRecordTipsForTurn({
      userId: USER,
      speaker,
      digitalEmployeeId: LUCY,
      appliedOps: [],
      modelTipKeys: [],
      tipExtraFacts: { search_topic: "מזג אוויר בתל אביב" },
      requireNextStep: true,
      prospectOnboarding: { enabled: false, inboundTurnCount: 1 },
      recordProgress: false,
    });
    expect(silent.tipKeys).toEqual([]);

    const withKey = await resolveAndRecordTipsForTurn({
      userId: USER,
      speaker,
      digitalEmployeeId: LUCY,
      appliedOps: [],
      modelTipKeys: ["web_lookup_followup"],
      tipExtraFacts: { search_topic: "מזג אוויר בתל אביב" },
      requireNextStep: true,
      prospectOnboarding: { enabled: false, inboundTurnCount: 1 },
      recordProgress: false,
    });
    expect(withKey.tipKeys).toEqual(["web_lookup_followup"]);
  });

  it("AVAILABLE_TIPS lists eligible action tips for the model", async () => {
    tipFindMany.mockResolvedValue([
      tipRow({ id: "share", key: "shopping_adv_share" }),
      tipRow({
        id: "howto",
        key: "shopping_basic_add",
        order: 90,
        text: "לידיעתך: אפשר גם לבקש «תוסיפי חלב לקניות» — ואשמור מיד בלי תפריטים.",
      }),
    ]);
    const ctx = await formatAvailableTipsContext({
      userId: USER,
      speaker,
      digitalEmployeeId: LUCY,
      requireNextStep: true,
    });
    expect(ctx).toContain("key=shopping_adv_share");
    expect(ctx).toContain("sole tip selector");
    expect(ctx).toContain("never invents a tip");
  });

  it("Soft Try XOR tip: valid Soft Try → tip peek false via chat coupling pattern", () => {
    // Mirrors chat.service: tipCandidateAvailable = tipPeek && !validModelOffer
    const tipPeekEligible = true;
    const validModelOffer = true;
    const tipCandidateAvailable = tipPeekEligible && !validModelOffer;
    const decision = decidePieArbitration({
      conversationId: "c1",
      inboundTurnCount: 1,
      inboundUserText: "תוסיפי חלב",
      bubbles: [{ text: "הוספתי חלב" }],
      reminderOfferEligible: false,
      consentOwnsTurn: false,
      tipCandidateAvailable,
      modelOpportunityAvailable: true,
    });
    expect(decision.allowTipResolve).toBe(false);
    expect(decision.allowModelOpportunity).toBe(true);
  });

  it("PIE allows tip resolve when model-selected tip peek is true and Soft Try invalid", () => {
    const decision = decidePieArbitration({
      conversationId: "c1",
      inboundTurnCount: 1,
      inboundUserText: "תוסיפי חלב",
      bubbles: [{ text: "הוספתי חלב" }],
      reminderOfferEligible: false,
      consentOwnsTurn: false,
      tipCandidateAvailable: true,
      modelOpportunityAvailable: false,
    });
    expect(decision.allowTipResolve).toBe(true);
    expect(decision.allowModelOpportunity).toBe(false);
  });

  it("among multiple model keys, prefer complementary ranking (still model-led)", async () => {
    tipFindMany.mockResolvedValue([
      tipRow({
        id: "howto",
        key: "shopping_basic_add",
        order: 100,
        text: "לידיעתך: אפשר גם לבקש «תוסיפי חלב לקניות» — ואשמור מיד בלי תפריטים.",
      }),
      tipRow({ id: "share", key: "shopping_adv_share", order: 104 }),
    ]);
    const turn = await resolveAndRecordTipsForTurn({
      ...basePick,
      modelTipKeys: ["shopping_basic_add", "shopping_adv_share"],
    });
    expect(turn.tipKeys).toEqual(["shopping_adv_share"]);
  });
});
