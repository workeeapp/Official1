import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const {
  tipFindMany,
  tipFindUnique,
  tipFindFirst,
  tipCreate,
  tipUpdate,
  tipDelete,
  tipDeleteMany,
  tipProgressFindMany,
  tipProgressFindUnique,
  tipProgressCreate,
  tipProgressUpdate,
  employeeFindMany,
  employeeFindFirst,
  sendWhatsAppText,
  composeCatalogTip,
  resolveSpeakerCapabilityFamiliarity,
} = vi.hoisted(() => ({
  tipFindMany: vi.fn(),
  tipFindUnique: vi.fn(),
  tipFindFirst: vi.fn(),
  tipCreate: vi.fn(),
  tipUpdate: vi.fn(),
  tipDelete: vi.fn(),
  tipDeleteMany: vi.fn(),
  tipProgressFindMany: vi.fn(),
  tipProgressFindUnique: vi.fn(),
  tipProgressCreate: vi.fn(),
  tipProgressUpdate: vi.fn(),
  employeeFindMany: vi.fn(),
  employeeFindFirst: vi.fn(),
  sendWhatsAppText: vi.fn(),
  composeCatalogTip: vi.fn(),
  resolveSpeakerCapabilityFamiliarity: vi.fn(async () => new Map()),
}));

vi.mock("../src/database/prisma.js", () => ({
  prisma: {
    tip: {
      findMany: tipFindMany,
      findUnique: tipFindUnique,
      findFirst: tipFindFirst,
      create: tipCreate,
      update: tipUpdate,
      delete: tipDelete,
      deleteMany: tipDeleteMany,
    },
    tipProgress: {
      findMany: tipProgressFindMany,
      findUnique: tipProgressFindUnique,
      create: tipProgressCreate,
      update: tipProgressUpdate,
    },
    employee: {
      findMany: employeeFindMany,
      findFirst: employeeFindFirst,
    },
  },
}));

vi.mock("../src/services/whatsapp-send.js", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("../src/services/whatsapp-send.js")>();
  return { ...actual, sendWhatsAppText };
});

vi.mock("../src/services/tip-compose.js", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("../src/services/tip-compose.js")>();
  return {
    ...actual,
    composeCatalogTip,
  };
});

vi.mock("../src/services/capability-evidence.js", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("../src/services/capability-evidence.js")>();
  return {
    ...actual,
    resolveSpeakerCapabilityFamiliarity,
  };
});

import {
  buildTipTurnGates,
  collectAppliedTipOps,
  createTipForUser,
  ensureDefaultTips,
  formatAvailableTipsContext,
  hasEligibleTipCandidateForTurn,
  isNonRecurringReminderAdd,
  resolveAndRecordTipsForTurn,
  sendTipForUser,
  tipAudienceMatchesForTest,
  tipCooldownOk,
} from "../src/services/tips.service.js";
import { decidePieArbitration } from "../src/services/pie-arbitration.js";
import { renderStaticTipText } from "../src/services/tip-compose.js";
import {
  GENERAL_TIP_MIN_INTERVAL_MINUTES,
  SYSTEM_TIP_SEEDS,
} from "../src/services/tip-catalog.js";
import { ValidationError } from "../src/utils/errors.js";

const USER = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const SPEAKER = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const LUCY = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const GUEST_LUCY = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";

function tipRow(
  overrides: Partial<{
    id: string;
    key: string;
    audience: string;
    digitalEmployeeId: string | null;
    triggerKind: string;
    triggerArea: string | null;
    triggerOp: string | null;
    tier: string;
    topic: string | null;
    listType: string | null;
    unlockAfterKey: string | null;
    systemSeed: boolean;
    outputMode: string;
    minIntervalMinutes: number;
    maxShows: number;
    order: number;
    text: string;
    enabled: boolean;
  }> = {},
) {
  return {
    id: overrides.id ?? "tip-1",
    userId: USER,
    key: overrides.key ?? "reminders_basic_store",
    audience: overrides.audience ?? "member",
    digitalEmployeeId: overrides.digitalEmployeeId ?? LUCY,
    triggerKind: overrides.triggerKind ?? "action",
    triggerArea: overrides.triggerArea ?? "reminders",
    triggerOp: overrides.triggerOp ?? "add",
    tier: overrides.tier ?? "basic",
    topic: overrides.topic ?? "reminders",
    listType: overrides.listType ?? "reminders",
    unlockAfterKey: overrides.unlockAfterKey ?? null,
    systemSeed: overrides.systemSeed ?? true,
    outputMode: overrides.outputMode ?? "static",
    minIntervalMinutes: overrides.minIntervalMinutes ?? 0,
    maxShows: overrides.maxShows ?? 1,
    order: overrides.order ?? 0,
    text: overrides.text ?? "tip text",
    enabled: overrides.enabled ?? true,
    createdAt: new Date("2026-01-01"),
    updatedAt: new Date("2026-01-01"),
  };
}

const speaker = {
  id: SPEAKER,
  name: "עמית",
  surname: "כ",
  nickname: null,
  email: null,
  phone: null,
  kind: "human" as const,
};

describe("tips service", () => {
  beforeEach(() => {
    tipFindMany.mockReset();
    tipFindUnique.mockReset();
    tipFindFirst.mockReset();
    tipCreate.mockReset();
    tipUpdate.mockReset();
    tipDelete.mockReset();
    tipDeleteMany.mockReset();
    tipProgressFindMany.mockReset();
    tipProgressFindUnique.mockReset();
    tipProgressCreate.mockReset();
    tipProgressUpdate.mockReset();
    employeeFindMany.mockReset();
    employeeFindFirst.mockReset();
    composeCatalogTip.mockReset();
    resolveSpeakerCapabilityFamiliarity.mockReset();
    resolveSpeakerCapabilityFamiliarity.mockResolvedValue(new Map());
    employeeFindMany.mockResolvedValue([]);
    tipFindUnique.mockResolvedValue(null);
    tipDeleteMany.mockResolvedValue({ count: 0 });
  });

  it("filters audience guest vs member", () => {
    expect(tipAudienceMatchesForTest("guest", true)).toBe(true);
    expect(tipAudienceMatchesForTest("guest", false)).toBe(false);
    // Member tips stay available on protected Lucy, including for a guest speaker.
    expect(tipAudienceMatchesForTest("member", true)).toBe(true);
    expect(tipAudienceMatchesForTest("member", false)).toBe(true);
    expect(tipAudienceMatchesForTest("any", true)).toBe(true);
  });

  it("offers member tips on protected Lucy and withholds guest_terms", async () => {
    employeeFindMany.mockResolvedValue([
      { id: LUCY, name: "לוסי", nickname: "לוסי", isProtected: true },
      {
        id: GUEST_LUCY,
        name: "לוסי-אורח",
        nickname: "לוסי-אורח",
        isProtected: false,
      },
    ]);
    tipFindMany.mockImplementation(
      async (args: { where?: { key?: { in?: string[] } } }) => {
        const keyIn = args?.where?.key?.in;
        if (Array.isArray(keyIn)) {
          return keyIn.map((key) => ({
            id: `seed-${key}`,
            key,
            systemSeed: true,
          }));
        }
        return [
          tipRow({
            id: "weather-tip",
            key: "general_weather",
            audience: "member",
            digitalEmployeeId: LUCY,
            triggerKind: "general",
            triggerArea: null,
            triggerOp: null,
            topic: null,
            listType: null,
            text: "לפני שיוצאים אפשר לבדוק אם צפוי גשם.",
            maxShows: 2,
            order: 800,
          }),
          tipRow({
            id: "guest-terms-tip",
            key: "guest_terms",
            audience: "guest",
            digitalEmployeeId: GUEST_LUCY,
            triggerKind: "model",
            triggerArea: null,
            triggerOp: null,
            topic: "guest",
            listType: null,
            text: "לידיעתך (תמצית): כאורח אפשר בעיקר לצפות במה ששותף איתך.",
            order: 50,
          }),
        ];
      },
    );
    tipProgressFindMany.mockResolvedValue([]);
    tipUpdate.mockResolvedValue({});
    tipDeleteMany.mockResolvedValue({ count: 0 });
    const available = await formatAvailableTipsContext({
      userId: USER,
      speaker: { ...speaker, isGuest: true },
      digitalEmployeeId: LUCY,
    });
    expect(available).toContain("key=general_weather");
    expect(available).not.toContain("key=guest_terms");
    expect(available).not.toContain("אפשר בעיקר לצפות");
  });

  it("collectAppliedTipOps maps listType to topics", () => {
    const ops = collectAppliedTipOps({
      listMutations: [
        { action: "add", listType: "shopping" },
        { action: "add", listType: "tasks" },
        { action: "add", listType: "tasks", isMeeting: true },
      ],
      filingMutations: [{ action: "add_filing" }],
      reminderSavedCount: 1,
      reminderUpdateCount: 0,
      reminderRemovedCount: 0,
      reminderRequestedAdd: true,
      directorySavedCount: 0,
      directoryRemovedCount: 1,
      directoryRequestedUpdate: false,
    });
    expect(ops).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          topic: "shopping",
          listType: "shopping",
          op: "add",
        }),
        expect.objectContaining({ topic: "tasks", op: "add" }),
        expect.objectContaining({ topic: "meetings", op: "add", listType: "tasks" }),
        expect.objectContaining({ topic: "filing", op: "add" }),
        expect.objectContaining({ topic: "reminders", op: "add" }),
        expect.objectContaining({ topic: "directory", op: "remove" }),
      ]),
    );
    expect(
      ops.filter((row) => row.topic === "meetings"),
    ).toHaveLength(1);
  });

  it("ordinary tasks do not generate meeting tip ops", () => {
    const ops = collectAppliedTipOps({
      listMutations: [{ action: "add", listType: "tasks" }],
      filingMutations: [],
      reminderSavedCount: 0,
      reminderUpdateCount: 0,
      reminderRemovedCount: 0,
      reminderRequestedAdd: false,
      directorySavedCount: 0,
      directoryRemovedCount: 0,
      directoryRequestedUpdate: false,
    });
    expect(ops).toEqual([
      expect.objectContaining({ topic: "tasks", op: "add" }),
    ]);
    expect(ops.some((row) => row.topic === "meetings")).toBe(false);
  });

  it("a clock cascade is not a task-delete tip", () => {
    const ops = collectAppliedTipOps({
      listMutations: [
        { action: "remove", listType: "tasks", fromReminderCascade: true },
      ],
      filingMutations: [],
      reminderSavedCount: 0,
      reminderUpdateCount: 0,
      reminderRemovedCount: 1,
      reminderRequestedAdd: false,
      directorySavedCount: 0,
      directoryRemovedCount: 0,
      directoryRequestedUpdate: false,
    });
    expect(ops).toEqual([
      expect.objectContaining({ topic: "reminders", op: "remove" }),
    ]);
  });

  it("a speaker task delete still tips beside a clock cascade", () => {
    const ops = collectAppliedTipOps({
      listMutations: [
        { action: "remove", listType: "tasks" },
        { action: "remove", listType: "tasks", fromReminderCascade: true },
      ],
      filingMutations: [],
      reminderSavedCount: 0,
      reminderUpdateCount: 0,
      reminderRemovedCount: 1,
      reminderRequestedAdd: false,
      directorySavedCount: 0,
      directoryRemovedCount: 0,
      directoryRequestedUpdate: false,
    });
    expect(ops).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ topic: "tasks", op: "remove" }),
        expect.objectContaining({ topic: "reminders", op: "remove" }),
      ]),
    );
  });

  it("upserts ladder catalog without rotating ids", async () => {
    employeeFindMany.mockResolvedValue([
      {
        id: LUCY,
        name: "לוסי",
        nickname: "לוסי",
        isProtected: true,
      },
      {
        id: GUEST_LUCY,
        name: "לוסי-אורח",
        nickname: "לוסי-אורח",
        isProtected: false,
      },
    ]);
    tipFindMany.mockResolvedValue([
      {
        id: "keep-id",
        key: "shopping_basic_add",
        systemSeed: true,
      },
    ]);
    tipCreate.mockResolvedValue({});
    tipUpdate.mockResolvedValue({});
    tipDeleteMany.mockResolvedValue({ count: 0 });
    await ensureDefaultTips(USER);
    expect(tipDeleteMany).toHaveBeenCalled();
    expect(tipUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "keep-id" },
        data: expect.objectContaining({
          text: expect.any(String),
          systemSeed: true,
          minIntervalMinutes: 0,
        }),
      }),
    );
    const createdKeys = tipCreate.mock.calls.map(
      (call: unknown[]) => (call[0] as { data: { key: string } }).data.key,
    );
    expect(createdKeys).toContain("guest_terms");
    expect(createdKeys).toContain("reminders_adv_repeat");
    expect(createdKeys).not.toContain("shopping_basic_add");
    expect(createdKeys.length).toBe(SYSTEM_TIP_SEEDS.length - 1);
    const generalCreate = tipCreate.mock.calls.find(
      (call: unknown[]) =>
        (call[0] as { data: { key: string } }).data.key === "general_weather",
    );
    expect(generalCreate?.[0]).toEqual(
      expect.objectContaining({
        data: expect.objectContaining({
          key: "general_weather",
          minIntervalMinutes: GENERAL_TIP_MIN_INTERVAL_MINUTES,
        }),
      }),
    );
  });

  it("leaves user-edited tips alone when key matches a seed", async () => {
    employeeFindMany.mockResolvedValue([
      {
        id: LUCY,
        name: "לוסי",
        nickname: "לוסי",
        isProtected: true,
      },
    ]);
    tipFindMany.mockResolvedValue([
      {
        id: "customized",
        key: "shopping_basic_add",
        systemSeed: false,
      },
    ]);
    tipCreate.mockResolvedValue({});
    tipUpdate.mockResolvedValue({});
    tipDeleteMany.mockResolvedValue({ count: 0 });
    await ensureDefaultTips(USER);
    expect(tipUpdate).not.toHaveBeenCalled();
    const createdKeys = tipCreate.mock.calls.map(
      (call: unknown[]) => (call[0] as { data: { key: string } }).data.key,
    );
    expect(createdKeys).not.toContain("shopping_basic_add");
  });

  it("createTipForUser rejects unknown digital", async () => {
    employeeFindFirst.mockResolvedValue(null);
    await expect(
      createTipForUser(USER, {
        key: "custom_tip",
        audience: "member",
        digitalEmployeeId: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee",
        triggerKind: "general",
        triggerArea: null,
        triggerOp: null,
        maxShows: 1,
        order: 0,
        text: "hello",
        enabled: true,
      }),
    ).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
  });

  it("fires lowest-order basic tip then unlocks mid after any basic shown", async () => {
    const basic1 = tipRow({
      id: "b1",
      key: "reminders_basic_store",
      tier: "basic",
      topic: "reminders",
      order: 500,
      text: "basic one",
    });
    const basic2 = tipRow({
      id: "b2",
      key: "reminders_basic_ask",
      tier: "basic",
      topic: "reminders",
      order: 501,
      text: "basic two",
    });
    const mid = tipRow({
      id: "m1",
      key: "reminders_mid_relative",
      tier: "intermediate",
      topic: "reminders",
      order: 502,
      text: "mid tip",
    });
    tipFindMany.mockResolvedValue([basic1, basic2, mid]);
    tipProgressFindMany.mockResolvedValue([]);
    tipProgressFindUnique.mockResolvedValue(null);
    tipProgressCreate.mockResolvedValue({});
    tipDeleteMany.mockResolvedValue({ count: 0 });
    employeeFindMany.mockResolvedValue([]);

    const first = await resolveAndRecordTipsForTurn({
      userId: USER,
      speaker,
      digitalEmployeeId: LUCY,
      appliedOps: [
        {
          area: "reminders",
          op: "add",
          listType: "reminders",
          topic: "reminders",
        },
      ],
      modelTipKeys: [
        "reminders_basic_store",
        "reminders_basic_ask",
        "reminders_mid_relative",
      ],
    });
    expect(first.texts).toEqual(["basic one"]);

    tipProgressFindMany.mockResolvedValue([
      {
        tipId: basic1.id,
        employeeId: SPEAKER,
        digitalEmployeeId: LUCY,
        showCount: 1,
      },
    ]);
    tipProgressCreate.mockClear();
    const second = await resolveAndRecordTipsForTurn({
      userId: USER,
      speaker,
      digitalEmployeeId: LUCY,
      appliedOps: [
        {
          area: "reminders",
          op: "add",
          listType: "reminders",
          topic: "reminders",
        },
      ],
      modelTipKeys: [
        "reminders_basic_store",
        "reminders_basic_ask",
        "reminders_mid_relative",
      ],
    });
    // Still prefer remaining basic (order 501) before mid
    expect(second.texts).toEqual(["basic two"]);

    tipProgressFindMany.mockResolvedValue([
      {
        tipId: basic1.id,
        employeeId: SPEAKER,
        digitalEmployeeId: LUCY,
        showCount: 1,
      },
      {
        tipId: basic2.id,
        employeeId: SPEAKER,
        digitalEmployeeId: LUCY,
        showCount: 1,
      },
    ]);
    const third = await resolveAndRecordTipsForTurn({
      userId: USER,
      speaker,
      digitalEmployeeId: LUCY,
      appliedOps: [
        {
          area: "reminders",
          op: "add",
          listType: "reminders",
          topic: "reminders",
        },
      ],
      modelTipKeys: [
        "reminders_basic_store",
        "reminders_basic_ask",
        "reminders_mid_relative",
      ],
    });
    expect(third.texts).toEqual(["mid tip"]);
  });

  it("substitutes static placeholders from turn FACTS", async () => {
    const tip = tipRow({
      id: "shop-del",
      key: "shopping_delete_howto",
      topic: "shopping",
      listType: "shopping",
      triggerArea: "lists",
      text: "תמחקי את {item_label}",
      outputMode: "static",
    });
    tipFindMany.mockResolvedValue([tip]);
    tipProgressFindMany.mockResolvedValue([]);
    tipProgressFindUnique.mockResolvedValue(null);
    tipProgressCreate.mockResolvedValue({});
    employeeFindMany.mockResolvedValue([]);

    const turn = await resolveAndRecordTipsForTurn({
      userId: USER,
      speaker,
      digitalEmployeeId: LUCY,
      appliedOps: [
        { area: "lists", op: "add", listType: "shopping", topic: "shopping" },
      ],
      modelTipKeys: ["shopping_delete_howto"],
      turnFactItems: [
        { listType: "shopping", op: "add", itemLabel: "חלב", itemKey: "חלב" },
      ],
    });
    expect(turn.texts).toEqual(["תמחקי את חלב"]);
    expect(composeCatalogTip).not.toHaveBeenCalled();
    expect(tipProgressCreate).toHaveBeenCalled();
  });

  it("skips static tip when placeholder FACTS missing", async () => {
    const tip = tipRow({
      id: "shop-del",
      key: "shopping_delete_howto",
      topic: "shopping",
      listType: "shopping",
      triggerArea: "lists",
      text: "תמחקי את {item_label}",
      outputMode: "static",
    });
    tipFindMany.mockResolvedValue([tip]);
    tipProgressFindMany.mockResolvedValue([]);
    tipProgressFindUnique.mockResolvedValue(null);
    tipProgressCreate.mockResolvedValue({});
    employeeFindMany.mockResolvedValue([]);

    const turn = await resolveAndRecordTipsForTurn({
      userId: USER,
      speaker,
      digitalEmployeeId: LUCY,
      appliedOps: [
        { area: "lists", op: "add", listType: "shopping", topic: "shopping" },
      ],
      modelTipKeys: [],
      turnFactItems: [],
    });
    expect(turn.texts).toEqual([]);
    expect(tipProgressCreate).not.toHaveBeenCalled();
  });

  it("composes dynamic tip and bumps progress; skips on compose fail", async () => {
    const tip = tipRow({
      id: "dyn-1",
      key: "shopping_dyn",
      topic: "shopping",
      listType: "shopping",
      triggerArea: "lists",
      text: "כתוב טיפ עם שם הפריט מ-FACTS",
      outputMode: "dynamic",
    });
    tipFindMany.mockResolvedValue([tip]);
    tipProgressFindMany.mockResolvedValue([]);
    tipProgressFindUnique.mockResolvedValue(null);
    tipProgressCreate.mockResolvedValue({});
    employeeFindMany.mockResolvedValue([]);
    composeCatalogTip.mockResolvedValue("לידיעתך תמחקי את החלב");

    const billing = {
      conversationId: "conv-1",
      employeeId: SPEAKER,
      digitalEmployeeId: LUCY,
    };
    const ok = await resolveAndRecordTipsForTurn({
      userId: USER,
      speaker,
      digitalEmployeeId: LUCY,
      appliedOps: [
        { area: "lists", op: "add", listType: "shopping", topic: "shopping" },
      ],
      modelTipKeys: ["shopping_dyn"],
      turnFactItems: [
        { listType: "shopping", op: "add", itemLabel: "חלב", itemKey: "חלב" },
      ],
      billing,
    });
    expect(ok.texts).toEqual(["לידיעתך תמחקי את החלב"]);
    expect(composeCatalogTip).toHaveBeenCalledWith(
      expect.objectContaining({
        billing,
        facts: expect.objectContaining({ item_label: "חלב" }),
      }),
    );
    expect(tipProgressCreate).toHaveBeenCalled();

    tipProgressCreate.mockClear();
    composeCatalogTip.mockResolvedValue(null);
    const fail = await resolveAndRecordTipsForTurn({
      userId: USER,
      speaker,
      digitalEmployeeId: LUCY,
      appliedOps: [
        { area: "lists", op: "add", listType: "shopping", topic: "shopping" },
      ],
      modelTipKeys: ["shopping_dyn"],
      turnFactItems: [
        { listType: "shopping", op: "add", itemLabel: "חלב", itemKey: "חלב" },
      ],
      billing,
    });
    expect(fail.texts).toEqual([]);
    expect(tipProgressCreate).not.toHaveBeenCalled();
  });

  it("respects minIntervalMinutes cooldown", async () => {
    const tip = tipRow({
      id: "cool-1",
      key: "shopping_cool",
      topic: "shopping",
      listType: "shopping",
      triggerArea: "lists",
      text: "tip",
      maxShows: 5,
      minIntervalMinutes: 60,
    });
    tipFindMany.mockResolvedValue([tip]);
    tipProgressFindMany.mockResolvedValue([
      {
        tipId: tip.id,
        employeeId: SPEAKER,
        digitalEmployeeId: LUCY,
        showCount: 1,
        lastShownAt: new Date(),
      },
    ]);
    tipProgressCreate.mockResolvedValue({});
    employeeFindMany.mockResolvedValue([]);

    const blocked = await resolveAndRecordTipsForTurn({
      userId: USER,
      speaker,
      digitalEmployeeId: LUCY,
      appliedOps: [
        { area: "lists", op: "add", listType: "shopping", topic: "shopping" },
      ],
      modelTipKeys: ["shopping_cool"],
    });
    expect(blocked.texts).toEqual([]);

    tipProgressFindMany.mockResolvedValue([
      {
        tipId: tip.id,
        employeeId: SPEAKER,
        digitalEmployeeId: LUCY,
        showCount: 1,
        lastShownAt: new Date(Date.now() - 2 * 60 * 60_000),
      },
    ]);
    tipProgressFindUnique.mockResolvedValue({
      id: "prog-1",
      tipId: tip.id,
      showCount: 1,
    });
    tipProgressUpdate.mockResolvedValue({});
    const allowed = await resolveAndRecordTipsForTurn({
      userId: USER,
      speaker,
      digitalEmployeeId: LUCY,
      appliedOps: [
        { area: "lists", op: "add", listType: "shopping", topic: "shopping" },
      ],
      modelTipKeys: ["shopping_cool"],
    });
    expect(allowed.texts).toEqual(["tip"]);
  });

  it("does not auto-select a general tip when modelTipKeys is empty", async () => {
    const general = tipRow({
      id: "g-weather",
      key: "general_weather",
      triggerKind: "general",
      triggerArea: null,
      triggerOp: null,
      topic: null,
      listType: null,
      order: 800,
      maxShows: 2,
      systemSeed: true,
      minIntervalMinutes: 360,
      text: "לפני שיוצאים ☔ אפשר לבדוק אצלי אם צפוי גשם היום או מחר.",
    });
    tipFindMany.mockResolvedValue([general]);
    tipProgressFindMany.mockResolvedValue([]);
    tipProgressFindUnique.mockResolvedValue(null);
    tipProgressCreate.mockResolvedValue({});
    employeeFindMany.mockResolvedValue([]);

    const turn = await resolveAndRecordTipsForTurn({
      userId: USER,
      speaker,
      digitalEmployeeId: LUCY,
      appliedOps: [],
      modelTipKeys: [],
    });
    expect(turn.texts).toEqual([]);
    expect(tipProgressCreate).not.toHaveBeenCalled();
  });

  it("emits a general tip only when the model selects an eligible key", async () => {
    const general = tipRow({
      id: "g-weather",
      key: "general_weather",
      triggerKind: "general",
      triggerArea: null,
      triggerOp: null,
      topic: null,
      listType: null,
      order: 800,
      maxShows: 2,
      systemSeed: true,
      minIntervalMinutes: 360,
      text: "weather tip",
    });
    tipFindMany.mockResolvedValue([general]);
    tipProgressFindMany.mockResolvedValue([]);
    tipProgressFindUnique.mockResolvedValue(null);
    tipProgressCreate.mockResolvedValue({});
    employeeFindMany.mockResolvedValue([]);

    const turn = await resolveAndRecordTipsForTurn({
      userId: USER,
      speaker,
      digitalEmployeeId: LUCY,
      appliedOps: [],
      modelTipKeys: ["general_weather"],
    });
    expect(turn.texts).toEqual(["weather tip"]);
    expect(tipProgressCreate).toHaveBeenCalled();
  });

  it("skips seeded general when another seeded general was shown within 6h", async () => {
    const weather = tipRow({
      id: "g-weather",
      key: "general_weather",
      triggerKind: "general",
      triggerArea: null,
      triggerOp: null,
      topic: null,
      listType: null,
      order: 800,
      maxShows: 2,
      systemSeed: true,
      minIntervalMinutes: 360,
      text: "weather tip",
    });
    const places = tipRow({
      id: "g-places",
      key: "general_places",
      triggerKind: "general",
      triggerArea: null,
      triggerOp: null,
      topic: null,
      listType: null,
      order: 802,
      maxShows: 2,
      systemSeed: true,
      minIntervalMinutes: 360,
      text: "places tip",
    });
    tipFindMany.mockResolvedValue([weather, places]);
    tipProgressFindMany.mockResolvedValue([
      {
        tipId: places.id,
        employeeId: SPEAKER,
        digitalEmployeeId: LUCY,
        showCount: 1,
        lastShownAt: new Date(Date.now() - 30 * 60_000),
      },
    ]);
    tipProgressCreate.mockResolvedValue({});
    employeeFindMany.mockResolvedValue([]);

    const turn = await resolveAndRecordTipsForTurn({
      userId: USER,
      speaker,
      digitalEmployeeId: LUCY,
      appliedOps: [],
      modelTipKeys: ["general_weather"],
    });
    expect(turn.texts).toEqual([]);
    expect(tipProgressCreate).not.toHaveBeenCalled();
  });

  it("cross-general cooldown ignores user-customized general tips", async () => {
    const custom = tipRow({
      id: "g-custom",
      key: "my_custom_general",
      triggerKind: "general",
      triggerArea: null,
      triggerOp: null,
      topic: null,
      listType: null,
      order: 50,
      maxShows: 5,
      systemSeed: false,
      minIntervalMinutes: 0,
      text: "custom tip",
    });
    const weather = tipRow({
      id: "g-weather",
      key: "general_weather",
      triggerKind: "general",
      triggerArea: null,
      triggerOp: null,
      topic: null,
      listType: null,
      order: 800,
      maxShows: 2,
      systemSeed: true,
      minIntervalMinutes: 360,
      text: "weather tip",
    });
    tipFindMany.mockResolvedValue([custom, weather]);
    tipProgressFindMany.mockResolvedValue([
      {
        tipId: custom.id,
        employeeId: SPEAKER,
        digitalEmployeeId: LUCY,
        showCount: 1,
        lastShownAt: new Date(),
      },
    ]);
    tipProgressFindUnique.mockResolvedValue(null);
    tipProgressCreate.mockResolvedValue({});
    employeeFindMany.mockResolvedValue([]);

    const turn = await resolveAndRecordTipsForTurn({
      userId: USER,
      speaker,
      digitalEmployeeId: LUCY,
      appliedOps: [],
      modelTipKeys: ["general_weather"],
    });
    expect(turn.texts).toEqual(["weather tip"]);
  });

  it("prefers a matching action tip over a requested general tip", async () => {
    const action = tipRow({
      id: "a1",
      key: "shopping_basic_add",
      topic: "shopping",
      listType: "shopping",
      triggerArea: "lists",
      triggerOp: "add",
      order: 100,
      text: "action tip",
    });
    const general = tipRow({
      id: "g1",
      key: "general_weather",
      triggerKind: "general",
      triggerArea: null,
      triggerOp: null,
      topic: null,
      listType: null,
      order: 1,
      systemSeed: true,
      minIntervalMinutes: 360,
      text: "general tip",
    });
    tipFindMany.mockResolvedValue([general, action]);
    tipProgressFindMany.mockResolvedValue([]);
    tipProgressFindUnique.mockResolvedValue(null);
    tipProgressCreate.mockResolvedValue({});
    employeeFindMany.mockResolvedValue([]);

    const turn = await resolveAndRecordTipsForTurn({
      userId: USER,
      speaker,
      digitalEmployeeId: LUCY,
      appliedOps: [
        { area: "lists", op: "add", listType: "shopping", topic: "shopping" },
      ],
      modelTipKeys: ["general_weather", "shopping_basic_add"],
    });
    expect(turn.texts).toEqual(["action tip"]);
    expect(turn.texts).not.toContain("general tip");
  });

  it("emits at most one tip per turn even if several match", async () => {
    const shopping = tipRow({
      id: "s1",
      key: "shopping_basic_add",
      topic: "shopping",
      listType: "shopping",
      triggerArea: "lists",
      order: 100,
      text: "shop tip",
    });
    const tasks = tipRow({
      id: "t1",
      key: "tasks_basic_add",
      topic: "tasks",
      listType: "tasks",
      triggerArea: "lists",
      order: 200,
      text: "task tip",
    });
    tipFindMany.mockResolvedValue([shopping, tasks]);
    tipProgressFindMany.mockResolvedValue([]);
    tipProgressFindUnique.mockResolvedValue(null);
    tipProgressCreate.mockResolvedValue({});
    employeeFindMany.mockResolvedValue([]);

    const turn = await resolveAndRecordTipsForTurn({
      userId: USER,
      speaker,
      digitalEmployeeId: LUCY,
      appliedOps: [
        { area: "lists", op: "add", listType: "shopping", topic: "shopping" },
        { area: "lists", op: "add", listType: "tasks", topic: "tasks" },
      ],
      modelTipKeys: ["shopping_basic_add", "tasks_basic_add"],
    });
    expect(turn.texts).toHaveLength(1);
    expect(turn.texts[0]).toBe("shop tip");
  });

  it("AVAILABLE_TIPS lists eligible generals as optional and omits cross-cooled ones", async () => {
    const weather = tipRow({
      id: "g-weather",
      key: "general_weather",
      triggerKind: "general",
      triggerArea: null,
      triggerOp: null,
      topic: null,
      listType: null,
      order: 800,
      maxShows: 2,
      systemSeed: true,
      minIntervalMinutes: GENERAL_TIP_MIN_INTERVAL_MINUTES,
      text: "weather tip",
    });
    const places = tipRow({
      id: "g-places",
      key: "general_places",
      triggerKind: "general",
      triggerArea: null,
      triggerOp: null,
      topic: null,
      listType: null,
      order: 802,
      maxShows: 2,
      systemSeed: true,
      minIntervalMinutes: GENERAL_TIP_MIN_INTERVAL_MINUTES,
      text: "places tip",
    });
    tipFindMany.mockResolvedValue([weather, places]);
    tipProgressFindMany.mockResolvedValue([]);
    employeeFindMany.mockResolvedValue([]);

    const open = await formatAvailableTipsContext({
      userId: USER,
      speaker,
      digitalEmployeeId: LUCY,
    });
    expect(open).toContain("optional");
    expect(open).toContain("key=general_weather");
    expect(open).toContain("key=general_places");
    expect(open).toMatch(/Omit metadata\.tips|omit metadata\.tips/i);

    tipProgressFindMany.mockResolvedValue([
      {
        tipId: places.id,
        employeeId: SPEAKER,
        digitalEmployeeId: LUCY,
        showCount: 1,
        lastShownAt: new Date(Date.now() - 10 * 60_000),
      },
    ]);
    const cooled = await formatAvailableTipsContext({
      userId: USER,
      speaker,
      digitalEmployeeId: LUCY,
    });
    expect(cooled).toBe("");
  });

  it("AVAILABLE_TIPS general keys match resolveAndRecordTipsForTurn eligibility", async () => {
    const parseAvailableKeys = (block: string): string[] =>
      [...block.matchAll(/\bkey=([^\s]+)/g)].map((m) => m[1]!);

    const prereq = tipRow({
      id: "prereq-shop",
      key: "shopping_basic_add",
      topic: "shopping",
      listType: "shopping",
      triggerKind: "action",
      triggerArea: "lists",
      triggerOp: "add",
      order: 100,
      text: "shop ladder",
    });
    const eligibleSeeded = tipRow({
      id: "g-weather",
      key: "general_weather",
      triggerKind: "general",
      triggerArea: null,
      triggerOp: null,
      topic: null,
      listType: null,
      order: 800,
      maxShows: 2,
      systemSeed: true,
      minIntervalMinutes: GENERAL_TIP_MIN_INTERVAL_MINUTES,
      text: "weather tip",
    });
    const exhaustedSeeded = tipRow({
      id: "g-market",
      key: "general_market",
      triggerKind: "general",
      triggerArea: null,
      triggerOp: null,
      topic: null,
      listType: null,
      order: 801,
      maxShows: 1,
      systemSeed: true,
      minIntervalMinutes: GENERAL_TIP_MIN_INTERVAL_MINUTES,
      text: "market tip",
    });
    const lockedSeeded = tipRow({
      id: "g-locked",
      key: "general_routes",
      triggerKind: "general",
      triggerArea: null,
      triggerOp: null,
      topic: null,
      listType: null,
      order: 803,
      maxShows: 2,
      systemSeed: true,
      unlockAfterKey: "shopping_basic_add",
      minIntervalMinutes: GENERAL_TIP_MIN_INTERVAL_MINUTES,
      text: "routes tip locked",
    });
    const customGeneral = tipRow({
      id: "g-custom",
      key: "my_custom_discovery",
      triggerKind: "general",
      triggerArea: null,
      triggerOp: null,
      topic: null,
      listType: null,
      order: 50,
      maxShows: 3,
      systemSeed: false,
      minIntervalMinutes: 0,
      text: "custom discovery tip",
    });
    const allTips = [
      prereq,
      eligibleSeeded,
      exhaustedSeeded,
      lockedSeeded,
      customGeneral,
    ];
    const progressRows = [
      {
        tipId: exhaustedSeeded.id,
        employeeId: SPEAKER,
        digitalEmployeeId: LUCY,
        showCount: 1,
        lastShownAt: new Date("2026-01-01T00:00:00Z"),
      },
    ];

    tipFindMany.mockImplementation(async (args: { where?: Record<string, unknown> }) => {
      const where = args?.where ?? {};
      const keyIn = (where.key as { in?: string[] } | undefined)?.in;
      if (Array.isArray(keyIn)) {
        return allTips
          .filter((tip) => keyIn.includes(tip.key))
          .map((tip) => ({
            id: tip.id,
            key: tip.key,
            systemSeed: tip.systemSeed,
          }));
      }
      const kindIn = (where.triggerKind as { in?: string[] } | undefined)?.in;
      if (Array.isArray(kindIn)) {
        return allTips.filter((tip) => kindIn.includes(tip.triggerKind));
      }
      return allTips;
    });
    tipProgressFindMany.mockResolvedValue(progressRows);
    tipProgressFindUnique.mockResolvedValue(null);
    tipProgressCreate.mockResolvedValue({});
    tipCreate.mockResolvedValue({});
    tipUpdate.mockResolvedValue({});
    tipDeleteMany.mockResolvedValue({ count: 0 });
    employeeFindMany.mockResolvedValue([
      { id: LUCY, name: "לוסי", nickname: "לוסי", isProtected: true },
    ]);

    const available = await formatAvailableTipsContext({
      userId: USER,
      speaker,
      digitalEmployeeId: LUCY,
    });
    const shownKeys = parseAvailableKeys(available);
    expect(shownKeys).toEqual(
      expect.arrayContaining(["general_weather", "my_custom_discovery"]),
    );
    expect(shownKeys).not.toContain("general_market");
    expect(shownKeys).not.toContain("general_routes");
    expect(shownKeys).toContain("shopping_basic_add"); /* H1b */

    const generalShown = shownKeys.filter((key) =>
      allTips.some((tip) => tip.key === key && tip.triggerKind === "general"),
    );
    expect(generalShown.length).toBeGreaterThan(0);

    for (const key of generalShown) {
      tipProgressFindMany.mockResolvedValue(progressRows);
      tipProgressFindUnique.mockResolvedValue(null);
      tipProgressCreate.mockClear();
      tipProgressUpdate.mockClear();

      const turn = await resolveAndRecordTipsForTurn({
        userId: USER,
        speaker,
        digitalEmployeeId: LUCY,
        appliedOps: [],
        modelTipKeys: [key],
      });
      const tip = allTips.find((row) => row.key === key)!;
      expect(turn.texts).toEqual([tip.text]);
      expect(tipProgressCreate).toHaveBeenCalled();
    }

    // Blocked keys stay blocked at record time (same progress fixture).
    for (const blocked of ["general_market", "general_routes"] as const) {
      tipProgressFindMany.mockResolvedValue(progressRows);
      tipProgressCreate.mockClear();
      const turn = await resolveAndRecordTipsForTurn({
        userId: USER,
        speaker,
        digitalEmployeeId: LUCY,
        appliedOps: [],
        modelTipKeys: [blocked],
      });
      expect(turn.texts).toEqual([]);
      expect(tipProgressCreate).not.toHaveBeenCalled();
    }

    // Action still wins over an otherwise-eligible general key.
    tipProgressFindMany.mockResolvedValue(progressRows);
    tipProgressFindUnique.mockResolvedValue(null);
    tipProgressCreate.mockClear();
    const actionWins = await resolveAndRecordTipsForTurn({
      userId: USER,
      speaker,
      digitalEmployeeId: LUCY,
      appliedOps: [
        { area: "lists", op: "add", listType: "shopping", topic: "shopping" },
      ],
      modelTipKeys: ["general_weather", "shopping_basic_add"],
    });
    expect(actionWins.texts).toEqual(["shop ladder"]);

    // Cross-general cooldown (seeded only) clears AVAILABLE_TIPS seeded keys;
    // custom general remains listable and selectable.
    tipProgressFindMany.mockResolvedValue([
      ...progressRows,
      {
        tipId: eligibleSeeded.id,
        employeeId: SPEAKER,
        digitalEmployeeId: LUCY,
        showCount: 1,
        lastShownAt: new Date(Date.now() - 5 * 60_000),
      },
    ]);
    const afterSeededShow = await formatAvailableTipsContext({
      userId: USER,
      speaker,
      digitalEmployeeId: LUCY,
    });
    const afterKeys = parseAvailableKeys(afterSeededShow);
    expect(afterKeys).not.toContain("general_weather");
    expect(afterKeys).toContain("my_custom_discovery");

    tipProgressCreate.mockClear();
    const customStillOk = await resolveAndRecordTipsForTurn({
      userId: USER,
      speaker,
      digitalEmployeeId: LUCY,
      appliedOps: [],
      modelTipKeys: ["my_custom_discovery"],
    });
    expect(customStillOk.texts).toEqual(["custom discovery tip"]);
  });
});

describe("sendTipForUser", () => {
  const tipId = "tip-send-1";
  const previousPhone = process.env.TIPS_PREVIEW_PHONE;

  beforeEach(() => {
    tipFindFirst.mockReset();
    sendWhatsAppText.mockReset();
    sendWhatsAppText.mockResolvedValue("sent");
  });

  afterEach(() => {
    if (previousPhone === undefined) {
      delete process.env.TIPS_PREVIEW_PHONE;
    } else {
      process.env.TIPS_PREVIEW_PHONE = previousPhone;
    }
  });

  it("rejects when TIPS_PREVIEW_PHONE is missing", async () => {
    delete process.env.TIPS_PREVIEW_PHONE;
    tipFindFirst.mockResolvedValue({ id: tipId, text: "Hello tip" });
    await expect(sendTipForUser(USER, tipId)).rejects.toBeInstanceOf(
      ValidationError,
    );
    expect(sendWhatsAppText).not.toHaveBeenCalled();
  });

  it("sends tip text to the normalized preview phone", async () => {
    process.env.TIPS_PREVIEW_PHONE = "0544365812";
    tipFindFirst.mockResolvedValue({
      id: tipId,
      text: "  Preview tip  ",
      outputMode: "static",
    });
    await sendTipForUser(USER, tipId);
    expect(sendWhatsAppText).toHaveBeenCalledWith(
      "972544365812",
      "Preview tip",
    );
  });

  it("preview substitutes static placeholders with sample FACTS", async () => {
    process.env.TIPS_PREVIEW_PHONE = "0544365812";
    tipFindFirst.mockResolvedValue({
      id: tipId,
      text: "תמחקי את {item_label}",
      outputMode: "static",
    });
    await sendTipForUser(USER, tipId);
    expect(sendWhatsAppText).toHaveBeenCalledWith(
      "972544365812",
      "תמחקי את חלב",
    );
  });

  it("PIE-1: requireNextStep blocks prospect ads and allows question tips", async () => {
    tipFindMany.mockResolvedValue([
      tipRow({
        id: "ad",
        key: "prospect_onboard_shopping",
        triggerKind: "general",
        triggerArea: null,
        triggerOp: null,
        topic: null,
        listType: null,
        text: "דרך אגב, אפשר לכתוב תוסיפי חלב לקניות",
        order: 41,
      }),
      tipRow({
        id: "ask",
        key: "custom_offer_share",
        triggerKind: "general",
        triggerArea: null,
        triggerOp: null,
        topic: null,
        listType: null,
        text: "רוצה שאשתף את הרשימה עם עמית?",
        order: 50,
        minIntervalMinutes: 0,
      }),
    ]);
    tipProgressFindMany.mockResolvedValue([]);
    tipProgressFindUnique.mockResolvedValue(null);
    tipProgressCreate.mockResolvedValue({});

    const available = await formatAvailableTipsContext({
      userId: USER,
      speaker,
      digitalEmployeeId: LUCY,
      requireNextStep: true,
    });
    expect(available).not.toContain("prospect_onboard_shopping");
    expect(available).toContain("custom_offer_share");

    const blocked = await resolveAndRecordTipsForTurn({
      userId: USER,
      speaker,
      digitalEmployeeId: LUCY,
      appliedOps: [],
      modelTipKeys: ["prospect_onboard_shopping"],
      requireNextStep: true,
      prospectOnboarding: { enabled: true, inboundTurnCount: 1 },
    });
    expect(blocked.texts).toEqual([]);

    const allowed = await resolveAndRecordTipsForTurn({
      userId: USER,
      speaker,
      digitalEmployeeId: LUCY,
      appliedOps: [],
      modelTipKeys: ["custom_offer_share"],
      requireNextStep: true,
    });
    expect(allowed.texts[0]).toContain("רוצה שאשתף");
  });

  it("P1: suppresses soft-try tip when capability already tried", async () => {
    resolveSpeakerCapabilityFamiliarity.mockResolvedValue(
      new Map([
        [
          "shopping_list",
          {
            capabilityId: "shopping_list",
            shown: false,
            tried: true,
            using: false,
            matchCount: 1,
            matchesInWindow: 1,
          },
        ],
      ]),
    );
    tipFindMany.mockResolvedValue([
      tipRow({
        id: "p1-shop",
        key: "prospect_onboard_shopping",
        triggerKind: "general",
        triggerArea: null,
        triggerOp: null,
        topic: null,
        listType: null,
        text: "תוסיפי חלב לקניות",
        order: 41,
      }),
      tipRow({
        id: "p1-weather",
        key: "general_weather",
        triggerKind: "general",
        triggerArea: null,
        triggerOp: null,
        topic: null,
        listType: null,
        text: "מזג אוויר ☀️",
        order: 800,
        minIntervalMinutes: GENERAL_TIP_MIN_INTERVAL_MINUTES,
      }),
    ]);
    tipProgressFindMany.mockResolvedValue([]);
    tipProgressFindUnique.mockResolvedValue(null);
    tipProgressCreate.mockResolvedValue({});

    const available = await formatAvailableTipsContext({
      userId: USER,
      speaker,
      digitalEmployeeId: LUCY,
    });
    expect(available).not.toContain("prospect_onboard_shopping");
    expect(available).toContain("general_weather");

    const turn = await resolveAndRecordTipsForTurn({
      userId: USER,
      speaker,
      digitalEmployeeId: LUCY,
      appliedOps: [],
      modelTipKeys: ["prospect_onboard_shopping"],
      prospectOnboarding: { enabled: true, inboundTurnCount: 1 },
    });
    expect(turn.texts).toEqual([]);
  });
});

describe("renderStaticTipText / tipCooldownOk", () => {
  it("replaces known tokens and skips when missing", () => {
    expect(
      renderStaticTipText("תמחקי את {item_label}", {
        item_label: "חלב",
        items: ["חלב"],
      }),
    ).toBe("תמחקי את חלב");
    expect(
      renderStaticTipText("תמחקי את {item_label}", { item_label: "" }),
    ).toBeNull();
    expect(renderStaticTipText("plain tip", {})).toBe("plain tip");
  });

  it("gates cooldown by minutes", () => {
    const now = new Date("2026-10-23T12:00:00Z");
    expect(tipCooldownOk(undefined, 30, now)).toBe(true);
    expect(tipCooldownOk(new Date("2026-10-23T11:45:00Z"), 30, now)).toBe(false);
    expect(tipCooldownOk(new Date("2026-10-23T11:20:00Z"), 30, now)).toBe(true);
  });
});

describe("Stage B contextual next-action tips", () => {
  const basePick = {
    userId: USER,
    speaker,
    digitalEmployeeId: LUCY,
    requireNextStep: true as const,
    prospectOnboarding: { enabled: false, inboundTurnCount: 1 },
  };

  beforeEach(() => {
    tipFindMany.mockReset();
    tipProgressFindMany.mockReset();
    tipProgressFindUnique.mockReset();
    tipProgressCreate.mockReset();
    tipProgressUpdate.mockReset();
    employeeFindMany.mockReset();
    composeCatalogTip.mockReset();
    resolveSpeakerCapabilityFamiliarity.mockReset();
    resolveSpeakerCapabilityFamiliarity.mockResolvedValue(new Map());
    employeeFindMany.mockResolvedValue([]);
    tipDeleteMany.mockResolvedValue({ count: 0 });
    tipProgressFindMany.mockResolvedValue([]);
    tipProgressFindUnique.mockResolvedValue(null);
    tipProgressCreate.mockResolvedValue({});
  });

  it("classifies one-shot vs recurring reminder adds", () => {
    expect(isNonRecurringReminderAdd({ action: "add" })).toBe(true);
    expect(
      isNonRecurringReminderAdd({
        action: "add",
        recurrence: { freq: "weekly" },
      }),
    ).toBe(false);
    expect(
      isNonRecurringReminderAdd({ action: "add", everyCount: 2 }),
    ).toBe(false);
    expect(
      isNonRecurringReminderAdd({
        action: "add",
        composeCondition: { type: "market_price", op: "gt", value: 1 },
      }),
    ).toBe(false);
  });

  it("peek: eligible shopping share tip vs missing household peer", async () => {
    tipFindMany.mockResolvedValue([
      tipRow({
        id: "shop",
        key: "shopping_adv_share",
        topic: "shopping",
        listType: "shopping",
        triggerArea: "lists",
        triggerOp: "add",
        tier: "basic",
        order: 104,
        text: "רוצה לשתף את «{item_label}» או את רשימת הקניות עם מישהו מהבית?",
      }),
      tipRow({
        id: "howto",
        key: "shopping_basic_add",
        topic: "shopping",
        listType: "shopping",
        triggerArea: "lists",
        triggerOp: "add",
        order: 100,
        text: "לידיעתך: אפשר גם לבקש «תוסיפי חלב לקניות» — ואשמור מיד בלי תפריטים.",
      }),
    ]);

    const ops = [
      { area: "lists" as const, op: "add" as const, listType: "shopping", topic: "shopping" as const },
    ];
    const facts = {
      turnFactItems: [
        { listType: "shopping", op: "add", itemLabel: "חלב", itemKey: "חלב" },
      ],
      tipExtraFacts: { item_label: "חלב", list_type: "shopping" },
    };

    expect(
      await hasEligibleTipCandidateForTurn({
        ...basePick,
        appliedOps: ops,
        modelTipKeys: ["shopping_adv_share", "shopping_basic_add"],
        ...facts,
        contextualGates: { hasHouseholdPeer: true },
      }),
    ).toBe(true);

    expect(
      await hasEligibleTipCandidateForTurn({
        ...basePick,
        appliedOps: ops,
        modelTipKeys: ["shopping_basic_add"],
        ...facts,
        contextualGates: { hasHouseholdPeer: false },
      }),
    ).toBe(true); // how-to when model selects it

    expect(
      await hasEligibleTipCandidateForTurn({
        ...basePick,
        appliedOps: ops,
        modelTipKeys: [],
        ...facts,
        contextualGates: { hasHouseholdPeer: true },
      }),
    ).toBe(false); // H1b silence — no complementary auto-pick

    const emitted = await resolveAndRecordTipsForTurn({
      ...basePick,
      appliedOps: ops,
      modelTipKeys: ["shopping_adv_share", "shopping_basic_add"],
      ...facts,
      contextualGates: { hasHouseholdPeer: true },
      recordProgress: false,
    });
    // Prefer complementary among model-selected keys when peer present.
    expect(emitted.tipKeys).toEqual(["shopping_adv_share"]);
    expect(emitted.texts[0]).toContain("חלב");
    expect(emitted.texts[0]).toMatch(/\?/);
  });

  it("tasks_mid_when only for undated task adds", async () => {
    tipFindMany.mockResolvedValue([
      tipRow({
        id: "when",
        key: "tasks_mid_when",
        topic: "tasks",
        listType: "tasks",
        triggerArea: "lists",
        triggerOp: "add",
        tier: "basic",
        order: 203,
        text: "רוצה שנוסיף גם מתי למשימה «{item_label}»?",
      }),
    ]);
    const ops = [
      { area: "lists" as const, op: "add" as const, listType: "tasks", topic: "tasks" as const },
    ];
    const facts = {
      tipExtraFacts: { item_label: "להתקשר לרופא", list_type: "tasks" },
    };

    expect(
      await hasEligibleTipCandidateForTurn({
        ...basePick,
        appliedOps: ops,
        modelTipKeys: ["tasks_mid_when"],
        ...facts,
        contextualGates: { undatedTaskAdded: false },
      }),
    ).toBe(false);

    const turn = await resolveAndRecordTipsForTurn({
      ...basePick,
      appliedOps: ops,
      modelTipKeys: ["tasks_mid_when"],
      ...facts,
      contextualGates: { undatedTaskAdded: true },
      recordProgress: false,
    });
    expect(turn.tipKeys).toEqual(["tasks_mid_when"]);
    expect(turn.texts[0]).toContain("להתקשר לרופא");
  });

  it("reminders_adv_repeat only for non-recurring reminder adds", async () => {
    tipFindMany.mockResolvedValue([
      tipRow({
        id: "rep",
        key: "reminders_adv_repeat",
        topic: "reminders",
        listType: "reminders",
        triggerArea: "reminders",
        triggerOp: "add",
        tier: "basic",
        order: 504,
        text: "רוצה שהתזכורת «{reminder_title}» תהיה קבועה?",
      }),
    ]);
    const ops = [
      {
        area: "reminders" as const,
        op: "add" as const,
        listType: "reminders",
        topic: "reminders" as const,
      },
    ];
    const facts = { tipExtraFacts: { reminder_title: "לשתות מים" } };

    expect(
      await hasEligibleTipCandidateForTurn({
        ...basePick,
        appliedOps: ops,
        modelTipKeys: ["reminders_adv_repeat"],
        ...facts,
        contextualGates: { nonRecurringReminderAdded: false },
      }),
    ).toBe(false);

    const turn = await resolveAndRecordTipsForTurn({
      ...basePick,
      appliedOps: ops,
      modelTipKeys: ["reminders_adv_repeat"],
      ...facts,
      contextualGates: { nonRecurringReminderAdded: true },
      recordProgress: false,
    });
    expect(turn.tipKeys).toEqual(["reminders_adv_repeat"]);
    expect(turn.texts[0]).toContain("לשתות מים");
  });

  it("directory_mid_send only when routable contact exists", async () => {
    tipFindMany.mockResolvedValue([
      tipRow({
        id: "send",
        key: "directory_mid_send",
        topic: "directory",
        listType: null,
        triggerArea: "directory",
        triggerOp: "add",
        tier: "basic",
        order: 602,
        text: "רוצה שאשלח ל«{assignee_name}» משהו?",
      }),
    ]);
    const ops = [
      {
        area: "directory" as const,
        op: "add" as const,
        listType: null,
        topic: "directory" as const,
      },
    ];

    expect(
      await hasEligibleTipCandidateForTurn({
        ...basePick,
        appliedOps: ops,
        modelTipKeys: ["directory_mid_send"],
        tipExtraFacts: { assignee_name: null },
        contextualGates: { directoryContactName: null },
      }),
    ).toBe(false);

    const turn = await resolveAndRecordTipsForTurn({
      ...basePick,
      appliedOps: ops,
      modelTipKeys: ["directory_mid_send"],
      tipExtraFacts: { assignee_name: "מיכל" },
      contextualGates: { directoryContactName: "מיכל" },
      recordProgress: false,
    });
    expect(turn.tipKeys).toEqual(["directory_mid_send"]);
    expect(turn.texts[0]).toContain("מיכל");
  });

  it("Tips-P0a: how-to with quoted usage is emitable; bare ad without quotes is not", async () => {
    tipFindMany.mockResolvedValue([
      tipRow({
        id: "howto",
        key: "shopping_mid_bought",
        topic: "shopping",
        listType: "shopping",
        triggerArea: "lists",
        triggerOp: "add",
        tier: "basic",
        order: 102,
        text: "אפשר גם לכתוב «קניתי חלב» — ואוריד את זה מהקניות בשבילך.",
      }),
    ]);
    tipProgressFindMany.mockResolvedValue([]);
    expect(
      await hasEligibleTipCandidateForTurn({
        ...basePick,
        appliedOps: [
          {
            area: "lists",
            op: "add",
            listType: "shopping",
            topic: "shopping",
          },
        ],
        modelTipKeys: ["shopping_mid_bought"],
        tipExtraFacts: { item_label: "חלב" },
        contextualGates: { hasHouseholdPeer: true },
      }),
    ).toBe(true);

    tipFindMany.mockResolvedValue([
      tipRow({
        id: "bare",
        key: "shopping_mid_qty",
        topic: "shopping",
        listType: "shopping",
        triggerArea: "lists",
        triggerOp: "add",
        tier: "basic",
        order: 103,
        text: "כדאי לנסות לציין כמות כדי שהקניות יהיו ברורות יותר.",
      }),
    ]);
    tipProgressFindMany.mockResolvedValue([]);
    expect(
      await hasEligibleTipCandidateForTurn({
        ...basePick,
        appliedOps: [
          {
            area: "lists",
            op: "add",
            listType: "shopping",
            topic: "shopping",
          },
        ],
        modelTipKeys: ["shopping_mid_qty"],
        tipExtraFacts: { item_label: "חלב" },
        contextualGates: { hasHouseholdPeer: true },
      }),
    ).toBe(false);
  });

  it("Tips-P0a: prospect onboard emits when enabled under requireNextStep", async () => {
    tipFindMany.mockResolvedValue([
      tipRow({
        id: "po",
        key: "prospect_onboard_shopping",
        triggerKind: "general",
        triggerArea: null,
        triggerOp: null,
        topic: null,
        listType: null,
        text: "דרך אגב, אפשר לכתוב «תוסיפי חלב לקניות» או «הציגי את הקניות».",
        order: 41,
        minIntervalMinutes: 0,
      }),
    ]);
    tipProgressFindMany.mockResolvedValue([]);
    const blocked = await resolveAndRecordTipsForTurn({
      ...basePick,
      appliedOps: [],
      modelTipKeys: [],
      requireNextStep: true,
      prospectOnboarding: { enabled: false, inboundTurnCount: 1 },
    });
    expect(blocked.tipKeys).toEqual([]);

    const allowed = await resolveAndRecordTipsForTurn({
      ...basePick,
      appliedOps: [],
      modelTipKeys: [],
      requireNextStep: true,
      prospectOnboarding: { enabled: true, inboundTurnCount: 1 },
    });
    expect(allowed.tipKeys).toEqual(["prospect_onboard_shopping"]);
  });

  it("buildTipTurnGates: undated task, household peer, routable contact, one-shot reminder", () => {
    expect(
      buildTipTurnGates({
        householdPeerCount: 1,
        listMutations: [
          { action: "add", listType: "tasks", calendarYmd: null },
        ],
        directorySaved: [{ name: "מיכל", phone: "0501234567" }],
        reminderActions: [{ action: "add" }],
        reminderSavedCount: 1,
      }),
    ).toEqual({
      hasHouseholdPeer: true,
      directoryContactName: "מיכל",
      undatedTaskAdded: true,
      nonRecurringReminderAdded: true,
    });

    expect(
      buildTipTurnGates({
        householdPeerCount: 0,
        listMutations: [
          { action: "add", listType: "tasks", calendarYmd: "2026-11-25" },
        ],
        directorySaved: [{ name: "בלי טלפון", phone: null }],
        reminderActions: [{ action: "add", recurrence: { freq: "daily" } }],
        reminderSavedCount: 1,
      }),
    ).toEqual({
      hasHouseholdPeer: false,
      directoryContactName: null,
      undatedTaskAdded: false,
      nonRecurringReminderAdded: false,
    });
  });

  it("peek hasEligibleTipCandidateForTurn does not write TipProgress", async () => {
    tipFindMany.mockResolvedValue([
      tipRow({
        id: "share",
        key: "shopping_adv_share",
        topic: "shopping",
        listType: "shopping",
        triggerArea: "lists",
        triggerOp: "add",
        tier: "basic",
        order: 104,
        text: "רוצה לשתף את «{item_label}» או את רשימת הקניות עם מישהו מהבית?",
      }),
    ]);
    tipProgressCreate.mockClear();
    tipProgressUpdate.mockClear();
    expect(
      await hasEligibleTipCandidateForTurn({
        ...basePick,
        appliedOps: [
          {
            area: "lists",
            op: "add",
            listType: "shopping",
            topic: "shopping",
          },
        ],
        modelTipKeys: ["shopping_adv_share"],
        tipExtraFacts: { item_label: "חלב" },
        contextualGates: { hasHouseholdPeer: true },
      }),
    ).toBe(true);
    expect(tipProgressCreate).not.toHaveBeenCalled();
    expect(tipProgressUpdate).not.toHaveBeenCalled();
    expect(composeCatalogTip).not.toHaveBeenCalled();
  });

  it("A+B: no eligible tip → hasEligible false → PIE quiet (not tip slot)", async () => {
    tipFindMany.mockResolvedValue([
      tipRow({
        id: "share",
        key: "shopping_adv_share",
        topic: "shopping",
        listType: "shopping",
        triggerArea: "lists",
        triggerOp: "add",
        tier: "basic",
        order: 104,
        text: "רוצה לשתף את «{item_label}» או את רשימת הקניות עם מישהו מהבית?",
      }),
    ]);
    const pick = {
      ...basePick,
      appliedOps: [
        {
          area: "lists" as const,
          op: "add" as const,
          listType: "shopping",
          topic: "shopping" as const,
        },
      ],
      modelTipKeys: [] as string[],
      tipExtraFacts: { item_label: "חלב" },
      contextualGates: { hasHouseholdPeer: false },
    };
    expect(await hasEligibleTipCandidateForTurn(pick)).toBe(false);
    const decision = decidePieArbitration({
      conversationId: "conv-tips-a",
      inboundTurnCount: 1,
      inboundUserText: "תוסיפי חלב",
      bubbles: [{ text: "הוספתי חלב" }],
      reminderOfferEligible: false,
      tipCandidateAvailable: false,
    });
    expect(decision.chosenKind).toBeNull();
    expect(decision.allowTipResolve).toBe(false);
    expect(decision.reason).toBe("quiet_no_qualified_candidate");
  });

  it("A+B: eligible complementary tip → hasEligible true → PIE tip slot", async () => {
    tipFindMany.mockResolvedValue([
      tipRow({
        id: "share",
        key: "shopping_adv_share",
        topic: "shopping",
        listType: "shopping",
        triggerArea: "lists",
        triggerOp: "add",
        tier: "basic",
        order: 104,
        text: "רוצה לשתף את «{item_label}» או את רשימת הקניות עם מישהו מהבית?",
      }),
    ]);
    const pick = {
      ...basePick,
      appliedOps: [
        {
          area: "lists" as const,
          op: "add" as const,
          listType: "shopping",
          topic: "shopping" as const,
        },
      ],
      modelTipKeys: ["shopping_adv_share"] as string[],
      tipExtraFacts: { item_label: "חלב" },
      contextualGates: { hasHouseholdPeer: true },
    };
    expect(await hasEligibleTipCandidateForTurn(pick)).toBe(true);
    const decision = decidePieArbitration({
      conversationId: "conv-tips-b",
      inboundTurnCount: 1,
      inboundUserText: "תוסיפי חלב",
      bubbles: [{ text: "הוספתי חלב" }],
      reminderOfferEligible: false,
      tipCandidateAvailable: true,
    });
    expect(decision.chosenKind).toBe("capability_opportunity");
    expect(decision.allowTipResolve).toBe(true);
  });

  it("B: prefers complementary gated tip over lower-order generic next-step", async () => {
    tipFindMany.mockResolvedValue([
      tipRow({
        id: "generic",
        key: "shopping_generic_qty_ask",
        topic: "shopping",
        listType: "shopping",
        triggerArea: "lists",
        triggerOp: "add",
        tier: "basic",
        order: 10,
        text: "רוצה שנוסיף גם כמות ל«{item_label}»?",
      }),
      tipRow({
        id: "share",
        key: "shopping_adv_share",
        topic: "shopping",
        listType: "shopping",
        triggerArea: "lists",
        triggerOp: "add",
        tier: "basic",
        order: 104,
        text: "רוצה לשתף את «{item_label}» או את רשימת הקניות עם מישהו מהבית?",
      }),
    ]);
    const turn = await resolveAndRecordTipsForTurn({
      ...basePick,
      appliedOps: [
        {
          area: "lists",
          op: "add",
          listType: "shopping",
          topic: "shopping",
        },
      ],
      modelTipKeys: ["shopping_adv_share", "shopping_generic_qty_ask"],
      tipExtraFacts: { item_label: "חלב" },
      contextualGates: { hasHouseholdPeer: true },
      recordProgress: false,
    });
    expect(turn.tipKeys).toEqual(["shopping_adv_share"]);
  });

  it("B: fallback to existing order when no complementary tip matches", async () => {
    tipFindMany.mockResolvedValue([
      tipRow({
        id: "generic",
        key: "shopping_generic_qty_ask",
        topic: "shopping",
        listType: "shopping",
        triggerArea: "lists",
        triggerOp: "add",
        tier: "basic",
        order: 10,
        text: "רוצה שנוסיף גם כמות ל«{item_label}»?",
      }),
    ]);
    const turn = await resolveAndRecordTipsForTurn({
      ...basePick,
      appliedOps: [
        {
          area: "lists",
          op: "add",
          listType: "shopping",
          topic: "shopping",
        },
      ],
      modelTipKeys: ["shopping_generic_qty_ask"],
      tipExtraFacts: { item_label: "חלב" },
      contextualGates: { hasHouseholdPeer: true },
      recordProgress: false,
    });
    expect(turn.tipKeys).toEqual(["shopping_generic_qty_ask"]);
  });

  it("suppressKeys blocks tip candidacy for PIE", async () => {
    tipFindMany.mockResolvedValue([
      tipRow({
        id: "share",
        key: "shopping_adv_share",
        topic: "shopping",
        listType: "shopping",
        triggerArea: "lists",
        triggerOp: "add",
        tier: "basic",
        order: 104,
        text: "רוצה לשתף את «{item_label}» או את רשימת הקניות עם מישהו מהבית?",
      }),
    ]);
    expect(
      await hasEligibleTipCandidateForTurn({
        ...basePick,
        appliedOps: [
          {
            area: "lists",
            op: "add",
            listType: "shopping",
            topic: "shopping",
          },
        ],
        modelTipKeys: [],
        tipExtraFacts: { item_label: "חלב" },
        contextualGates: { hasHouseholdPeer: true },
        suppressKeys: new Set([
          "capability_opportunity:tip:shopping_adv_share",
        ]),
      }),
    ).toBe(false);
  });

  it("familiarity using suppresses complementary action tip", async () => {
    resolveSpeakerCapabilityFamiliarity.mockResolvedValue(
      new Map([
        [
          "list_share",
          {
            capabilityId: "list_share",
            shown: true,
            tried: true,
            using: true,
            matchCount: 5,
            matchesInWindow: 5,
          },
        ],
      ]),
    );
    tipFindMany.mockResolvedValue([
      tipRow({
        id: "share",
        key: "shopping_adv_share",
        topic: "shopping",
        listType: "shopping",
        triggerArea: "lists",
        triggerOp: "add",
        tier: "basic",
        order: 104,
        text: "רוצה לשתף את «{item_label}» או את רשימת הקניות עם מישהו מהבית?",
      }),
    ]);
    expect(
      await hasEligibleTipCandidateForTurn({
        ...basePick,
        appliedOps: [
          {
            area: "lists",
            op: "add",
            listType: "shopping",
            topic: "shopping",
          },
        ],
        modelTipKeys: [],
        tipExtraFacts: { item_label: "חלב" },
        contextualGates: { hasHouseholdPeer: true },
      }),
    ).toBe(false);
  });

  it("maxShows exhaustion → no tip candidate", async () => {
    tipFindMany.mockResolvedValue([
      tipRow({
        id: "share",
        key: "shopping_adv_share",
        topic: "shopping",
        listType: "shopping",
        triggerArea: "lists",
        triggerOp: "add",
        tier: "basic",
        order: 104,
        maxShows: 1,
        text: "רוצה לשתף את «{item_label}» או את רשימת הקניות עם מישהו מהבית?",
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
    expect(
      await hasEligibleTipCandidateForTurn({
        ...basePick,
        appliedOps: [
          {
            area: "lists",
            op: "add",
            listType: "shopping",
            topic: "shopping",
          },
        ],
        modelTipKeys: [],
        tipExtraFacts: { item_label: "חלב" },
        contextualGates: { hasHouseholdPeer: true },
      }),
    ).toBe(false);
  });

  it("reminder soft offer still beats tip when both candidates exist", () => {
    const decision = decidePieArbitration({
      conversationId: "conv-tips-reminder",
      inboundTurnCount: 1,
      inboundUserText: "משימה מחר",
      bubbles: [{ text: "שמרתי" }],
      reminderOfferEligible: true,
      tipCandidateAvailable: true,
      reminderOpportunityKey: "act_followup:reminder_offer:task-1",
    });
    expect(decision.chosenKind).toBe("act_followup");
    expect(decision.injectReminderOffer).toBe(true);
    expect(decision.allowTipResolve).toBe(false);
  });
});
