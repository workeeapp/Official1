/**
 * Soft Try × InteractionOpportunity — Gap A1.
 *
 * Soft Try complementary offers join the existing InteractionOpportunity
 * lifecycle (offer → ignore/decline/suppress) without a new storage rail.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { randomUUID } from "node:crypto";

type AuditRow = {
  action: string;
  entityId: string | null;
  actorEmployeeId: string | null;
  userId: string;
  summary: string;
  detail: unknown;
  createdAt: Date;
};

type IoRow = {
  id: string;
  userId: string;
  employeeId: string;
  digitalEmployeeId: string;
  opportunityKey: string;
  kind: string;
  capabilityId: string | null;
  status: string;
  offeredAt: Date;
  resolvedAt: Date | null;
  conversationId: string | null;
  turnRef: number | null;
  suppressUntil: Date | null;
  suppressIndefinite: boolean;
  entityRef: string | null;
  updatedAt: Date;
};

const auditRows: AuditRow[] = [];
const ioRows: IoRow[] = [];

const { auditFindFirst, auditCreate, ioFindFirst, ioFindMany, ioCreate, ioUpdate, ioUpdateMany } =
  vi.hoisted(() => ({
    auditFindFirst: vi.fn(),
    auditCreate: vi.fn(),
    ioFindFirst: vi.fn(),
    ioFindMany: vi.fn(),
    ioCreate: vi.fn(),
    ioUpdate: vi.fn(),
    ioUpdateMany: vi.fn(),
  }));

vi.mock("../src/database/prisma.js", () => ({
  prisma: {
    auditEvent: { findFirst: auditFindFirst, create: auditCreate },
    interactionOpportunity: {
      findFirst: ioFindFirst,
      findMany: ioFindMany,
      create: ioCreate,
      update: ioUpdate,
      updateMany: ioUpdateMany,
    },
    initiativePreference: {
      findUnique: vi.fn(async () => null),
      upsert: vi.fn(),
    },
  },
}));

import {
  evaluateValidModelComplementaryOffer,
  settleMemberOpportunity,
  type PersistedOpportunityRow,
} from "../src/services/opportunity.service.js";
import {
  applyExplicitScopedSuppress,
  findScopedSuppressTarget,
  loadSuppressKeys,
  PIE_DECLINED_CAPABILITY_MS,
  resolveOpportunityDeclined,
  softTryOpportunityKey,
  tipOpportunityKey,
} from "../src/services/pie-interaction-state.js";

const userId = "11111111-1111-4111-8111-111111111111";
const speakerId = "22222222-2222-4222-8222-222222222222";
const digitalId = "33333333-3333-4333-8333-333333333333";
const conversationId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const itemId = "44444444-4444-4444-8444-444444444444";

const scope = {
  userId,
  employeeId: speakerId,
  digitalEmployeeId: digitalId,
};

const appliedShare: PersistedOpportunityRow[] = [
  { capability: "lists", id: itemId, title: "חלב", created: true },
];

const PREVIEW = "רוצה גם לשתף את הרשימה?";

function resetStores(): void {
  auditRows.length = 0;
  ioRows.length = 0;

  auditFindFirst.mockImplementation(
    async (args: {
      where?: Record<string, unknown>;
      orderBy?: { createdAt?: "desc" | "asc" };
    }) => {
      const where = args.where ?? {};
      const matched = auditRows.filter((row) => {
        if (where.action && row.action !== where.action) return false;
        if (where.summary && row.summary !== where.summary) return false;
        if (where.entityId && row.entityId !== where.entityId) return false;
        if (where.actorEmployeeId && row.actorEmployeeId !== where.actorEmployeeId) {
          return false;
        }
        if (where.userId && row.userId !== where.userId) return false;
        const gte = (where.createdAt as { gte?: Date } | undefined)?.gte;
        if (gte && row.createdAt < gte) return false;
        return true;
      });
      const order = args.orderBy?.createdAt === "asc" ? 1 : -1;
      matched.sort(
        (a, b) => order * (a.createdAt.getTime() - b.createdAt.getTime()),
      );
      return matched[0] ?? null;
    },
  );
  auditCreate.mockImplementation(async ({ data }: { data: AuditRow }) => {
    const row = { ...data, createdAt: data.createdAt ?? new Date() };
    auditRows.push(row);
    return row;
  });

  ioFindFirst.mockImplementation(
    async (args: { where?: Record<string, unknown>; orderBy?: Record<string, string> }) => {
      const where = args.where ?? {};
      let matched = ioRows.filter((row) => matchIo(row, where));
      if (args.orderBy?.offeredAt === "desc" || args.orderBy?.updatedAt === "desc") {
        matched = [...matched].sort(
          (a, b) => b.offeredAt.getTime() - a.offeredAt.getTime(),
        );
      }
      return matched[0] ?? null;
    },
  );
  ioFindMany.mockImplementation(
    async (args: { where?: Record<string, unknown> }) => {
      return ioRows.filter((row) => matchIo(row, args.where ?? {}));
    },
  );
  ioCreate.mockImplementation(async ({ data }: { data: Omit<IoRow, "updatedAt"> }) => {
    const row: IoRow = { ...data, updatedAt: new Date() };
    ioRows.push(row);
    return row;
  });
  ioUpdate.mockImplementation(
    async ({ where, data }: { where: { id: string }; data: Partial<IoRow> }) => {
      const row = ioRows.find((r) => r.id === where.id);
      if (!row) throw new Error("io missing");
      Object.assign(row, data, { updatedAt: new Date() });
      return row;
    },
  );
  ioUpdateMany.mockImplementation(
    async ({ where, data }: { where: { id?: { in: string[] } }; data: Partial<IoRow> }) => {
      const ids = where.id?.in ?? [];
      let count = 0;
      for (const row of ioRows) {
        if (ids.includes(row.id)) {
          Object.assign(row, data, { updatedAt: new Date() });
          count += 1;
        }
      }
      return { count };
    },
  );
}

function matchIo(row: IoRow, where: Record<string, unknown>): boolean {
  if (where.id && row.id !== where.id) return false;
  if (where.employeeId && row.employeeId !== where.employeeId) return false;
  if (where.digitalEmployeeId && row.digitalEmployeeId !== where.digitalEmployeeId) {
    return false;
  }
  if (where.opportunityKey && row.opportunityKey !== where.opportunityKey) return false;
  if (where.conversationId && row.conversationId !== where.conversationId) return false;
  if (where.status) {
    if (typeof where.status === "string" && row.status !== where.status) return false;
    if (
      typeof where.status === "object" &&
      where.status &&
      "in" in (where.status as object) &&
      !(where.status as { in: string[] }).in.includes(row.status)
    ) {
      return false;
    }
  }
  if (where.suppressIndefinite === true && !row.suppressIndefinite) return false;
  if (where.entityRef && row.entityRef !== where.entityRef) return false;
  if (where.NOT && typeof where.NOT === "object") {
    const not = where.NOT as { entityRef?: string };
    if (not.entityRef && row.entityRef === not.entityRef) return false;
  }
  if (where.kind && row.kind !== where.kind) return false;
  if (
    where.opportunityKey &&
    typeof where.opportunityKey === "object" &&
    where.opportunityKey &&
    "startsWith" in (where.opportunityKey as object)
  ) {
    const prefix = (where.opportunityKey as { startsWith: string }).startsWith;
    if (!row.opportunityKey.startsWith(prefix)) return false;
  }
  return true;
}

async function showSoftTry(capability: "share" | "reminders" = "share") {
  return settleMemberOpportunity({
    userId,
    speakerId,
    digitalEmployeeId: digitalId,
    member: true,
    slotTaken: false,
    applied: appliedShare,
    requireAppliedSupport: true,
    opportunity: {
      capability,
      preview: capability === "share" ? PREVIEW : "רוצה תזכורת?",
      subject: "חלב",
    },
    pieOffer: {
      scope,
      conversationId,
      turnRef: 1,
    },
  });
}

describe("Soft Try InteractionOpportunity A1", () => {
  beforeEach(() => {
    resetStores();
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  it("builds a Soft Try key that cannot collide with tip / reminder keys", () => {
    expect(softTryOpportunityKey("share")).toBe(
      "capability_opportunity:soft:share",
    );
    expect(softTryOpportunityKey("share")).not.toBe(
      tipOpportunityKey("shopping_adv_share"),
    );
    expect(softTryOpportunityKey("share").includes(":tip:")).toBe(false);
    expect(softTryOpportunityKey("reminders")).toBe(
      "capability_opportunity:soft:reminders",
    );
  });

  it("Soft Try display → exactly one offered InteractionOpportunity + Audit offer", async () => {
    const result = await showSoftTry("share");
    expect(result.showPreview).toBe(PREVIEW);
    expect(result.offerId).toBeTruthy();

    const softKey = softTryOpportunityKey("share");
    const io = ioRows.filter((r) => r.opportunityKey === softKey);
    expect(io).toHaveLength(1);
    expect(io[0]).toMatchObject({
      status: "offered",
      kind: "capability_opportunity",
      capabilityId: "share",
      conversationId,
      turnRef: 1,
    });

    expect(auditRows.filter((r) => r.action === "opportunity_offer")).toHaveLength(
      1,
    );
    expect(auditRows.filter((r) => r.action === "opportunity_offer")[0]?.summary).toBe(
      "share",
    );
  });

  it("does not create a second Soft Try IO when lifecycle already blocks", async () => {
    await showSoftTry("share");
    const again = await showSoftTry("share");
    // Second settle hits Audit cooldown (open unaccepted) before pieOffer —
    // still exactly one IO offered row.
    expect(again.showPreview).toBeNull();
    expect(
      ioRows.filter((r) => r.opportunityKey === softTryOpportunityKey("share")),
    ).toHaveLength(1);
    expect(
      auditRows.some(
        (r) =>
          r.action === "opportunity_suppress" &&
          (r.detail as { reason?: string })?.reason === "cooldown",
      ),
    ).toBe(true);
  });

  it("explicit scoped suppress targets Soft Try, not an unrelated tip", async () => {
    // Older unrelated tip offered earlier in another turn — Soft Try is latest.
    ioRows.push({
      id: randomUUID(),
      userId,
      employeeId: speakerId,
      digitalEmployeeId: digitalId,
      opportunityKey: tipOpportunityKey("shopping_basic_add"),
      kind: "capability_opportunity",
      capabilityId: "shopping_basic_add",
      status: "offered",
      offeredAt: new Date(Date.now() - 60_000),
      resolvedAt: null,
      conversationId,
      turnRef: 1,
      suppressUntil: null,
      suppressIndefinite: false,
      entityRef: null,
      updatedAt: new Date(),
    });
    await showSoftTry("share");

    const target = await findScopedSuppressTarget({
      scope,
      conversationId,
    });
    expect(target?.opportunityKey).toBe(softTryOpportunityKey("share"));

    const suppressed = await applyExplicitScopedSuppress({
      scope,
      conversationId,
    });
    expect(suppressed?.opportunityKey).toBe(softTryOpportunityKey("share"));

    const soft = ioRows.find(
      (r) => r.opportunityKey === softTryOpportunityKey("share"),
    );
    expect(soft?.status).toBe("declined");
    expect(soft?.suppressIndefinite).toBe(true);

    const tip = ioRows.find(
      (r) => r.opportunityKey === tipOpportunityKey("shopping_basic_add"),
    );
    expect(tip?.status).toBe("offered");
    expect(tip?.suppressIndefinite).toBe(false);
  });

  it("declined Soft Try suppresses same capability Soft Try; other capability stays eligible", async () => {
    await showSoftTry("share");
    await resolveOpportunityDeclined({
      scope,
      opportunityKey: softTryOpportunityKey("share"),
      kind: "capability_opportunity",
    });

    const keys = await loadSuppressKeys({ scope });
    expect(keys.has(softTryOpportunityKey("share"))).toBe(true);

    expect(
      evaluateValidModelComplementaryOffer({
        opportunity: {
          capability: "share",
          preview: PREVIEW,
        },
        mutateRequested: true,
        applied: appliedShare,
        member: true,
        suppressKeys: keys,
      }),
    ).toEqual({ valid: false, reason: "soft_try_suppressed" });

    expect(
      evaluateValidModelComplementaryOffer({
        opportunity: {
          capability: "reminders",
          preview: "רוצה תזכורת?",
        },
        mutateRequested: true,
        applied: appliedShare,
        member: true,
        suppressKeys: keys,
      }).valid,
    ).toBe(true);

    // Soft Try share cannot show again via settle + pieOffer.
    const blocked = await settleMemberOpportunity({
      userId,
      speakerId,
      digitalEmployeeId: digitalId,
      member: true,
      slotTaken: false,
      applied: appliedShare,
      requireAppliedSupport: true,
      opportunity: {
        capability: "share",
        preview: "שוב?",
        subject: "חלב",
      },
      pieOffer: { scope, conversationId, turnRef: 2 },
      // Bypass Audit 24h open-offer by using a fresh capability path —
      // share still has open Audit offer; clear it by accepting age trick:
      // use slotTaken false but open offer exists → cooldown. Seed empty audit.
    });
    // Open Audit offer from first show still blocks via cooldown.
    expect(blocked.showPreview).toBeNull();

    // Clear Audit offers; IO decline alone must still block Soft Try show.
    auditRows.length = 0;
    const blockedByIo = await settleMemberOpportunity({
      userId,
      speakerId,
      digitalEmployeeId: digitalId,
      member: true,
      slotTaken: false,
      applied: appliedShare,
      requireAppliedSupport: true,
      opportunity: {
        capability: "share",
        preview: "שוב אחרי ניקוי audit",
        subject: "חלב",
      },
      pieOffer: { scope, conversationId, turnRef: 3 },
    });
    expect(blockedByIo.showPreview).toBeNull();
    expect(
      auditRows.some(
        (r) =>
          r.action === "opportunity_suppress" &&
          (r.detail as { reason?: string })?.reason === "interaction_lifecycle",
      ),
    ).toBe(true);

    // Reminders Soft Try still settleable (no Soft Try IO for reminders).
    const reminders = await settleMemberOpportunity({
      userId,
      speakerId,
      digitalEmployeeId: digitalId,
      member: true,
      slotTaken: false,
      applied: appliedShare,
      requireAppliedSupport: true,
      opportunity: {
        capability: "reminders",
        preview: "רוצה תזכורת למחר?",
        subject: "חלב",
      },
      pieOffer: { scope, conversationId, turnRef: 4 },
    });
    expect(reminders.showPreview).toBe("רוצה תזכורת למחר?");
    expect(
      ioRows.filter(
        (r) => r.opportunityKey === softTryOpportunityKey("reminders"),
      ),
    ).toHaveLength(1);
  });

  it("uses capability_opportunity decline TTL for Soft Try kind", () => {
    // Soft Try is kind capability_opportunity → 30d TTL on regular decline.
    expect(PIE_DECLINED_CAPABILITY_MS).toBe(30 * 24 * 60 * 60 * 1000);
  });

  it("direct capability request is not gated by Soft Try suppress (eligibility only)", () => {
    // Documented invariant: evaluateValid gates Soft Try preview only —
    // lists/reminders ACTION apply paths do not call this gate.
    const suppressed = evaluateValidModelComplementaryOffer({
      opportunity: { capability: "reminders", preview: "x" },
      mutateRequested: true,
      applied: appliedShare,
      member: true,
      suppressKeys: new Set([softTryOpportunityKey("reminders")]),
    });
    expect(suppressed.valid).toBe(false);
    // No Soft Try preview ⇒ no gate — "direct request" path is simply not this function.
    expect(
      evaluateValidModelComplementaryOffer({
        opportunity: null,
        mutateRequested: true,
        applied: appliedShare,
        member: true,
        suppressKeys: new Set([softTryOpportunityKey("reminders")]),
      }    ).reason,
    ).toBe("no_preview_offer");
  });
});
