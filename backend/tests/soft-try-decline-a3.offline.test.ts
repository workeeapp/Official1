/**
 * A3 — Soft Try structured decline (once / defer / suppress).
 * Production helpers: parseOpportunity → applySoftTryDeclineDecision →
 * InteractionOpportunity APIs (+ Audit cooldown still via settle).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { randomUUID } from "node:crypto";
import { parseLlmMetadata } from "@workee/shared";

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
  applySoftTryDeclineDecision,
  evaluateValidModelComplementaryOffer,
  settleMemberOpportunity,
  OPPORTUNITY_COOLDOWN_MS,
} from "../src/services/opportunity.service.js";
import {
  applyExplicitScopedSuppress,
  findScopedSuppressTarget,
  loadSuppressKeys,
  PIE_EXPLICIT_SUPPRESS_ENTITY_REF,
  PIE_IGNORED_COOLDOWN_MS,
  softTryOpportunityKey,
  tipOpportunityKey,
} from "../src/services/pie-interaction-state.js";

const userId = "11111111-1111-4111-8111-111111111111";
const speakerId = "22222222-2222-4222-8222-222222222222";
const otherSpeaker = "55555555-5555-4555-8555-555555555555";
const digitalId = "33333333-3333-4333-8333-333333333333";
const conversationId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const itemId = "44444444-4444-4444-8444-444444444444";

const scope = {
  userId,
  employeeId: speakerId,
  digitalEmployeeId: digitalId,
};

function matchIo(row: IoRow, where: Record<string, unknown>): boolean {
  if (where.id && row.id !== where.id) return false;
  if (where.employeeId && row.employeeId !== where.employeeId) return false;
  if (where.digitalEmployeeId && row.digitalEmployeeId !== where.digitalEmployeeId) {
    return false;
  }
  if (where.opportunityKey && typeof where.opportunityKey === "string") {
    if (row.opportunityKey !== where.opportunityKey) return false;
  }
  if (where.conversationId && row.conversationId !== where.conversationId) {
    return false;
  }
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
  return true;
}

function resetStores(): void {
  auditRows.length = 0;
  ioRows.length = 0;
  auditFindFirst.mockImplementation(
    async (args: { where?: Record<string, unknown> }) => {
      const where = args.where ?? {};
      return (
        auditRows.find((row) => {
          if (where.action && row.action !== where.action) return false;
          if (where.summary && row.summary !== where.summary) return false;
          if (where.entityId && row.entityId !== where.entityId) return false;
          if (
            where.actorEmployeeId &&
            row.actorEmployeeId !== where.actorEmployeeId
          ) {
            return false;
          }
          if (where.userId && row.userId !== where.userId) return false;
          return true;
        }) ?? null
      );
    },
  );
  auditCreate.mockImplementation(async ({ data }: { data: AuditRow }) => {
    const row = { ...data, createdAt: data.createdAt ?? new Date() };
    auditRows.push(row);
    return row;
  });
  ioFindFirst.mockImplementation(
    async (args: {
      where?: Record<string, unknown>;
      orderBy?: Record<string, string>;
    }) => {
      let matched = ioRows.filter((row) => matchIo(row, args.where ?? {}));
      if (args.orderBy?.offeredAt === "desc" || args.orderBy?.updatedAt === "desc") {
        matched = [...matched].sort(
          (a, b) => b.offeredAt.getTime() - a.offeredAt.getTime(),
        );
      }
      return matched[0] ?? null;
    },
  );
  ioFindMany.mockImplementation(async (args: { where?: Record<string, unknown> }) =>
    ioRows.filter((row) => matchIo(row, args.where ?? {})),
  );
  ioCreate.mockImplementation(async ({ data }: { data: Omit<IoRow, "updatedAt"> }) => {
    const row: IoRow = { ...data, updatedAt: new Date() };
    ioRows.push(row);
    return row;
  });
  ioUpdate.mockImplementation(
    async ({ where, data }: { where: { id: string }; data: Partial<IoRow> }) => {
      const row = ioRows.find((r) => r.id === where.id);
      if (!row) throw new Error("missing io");
      Object.assign(row, data, { updatedAt: new Date() });
      return row;
    },
  );
  ioUpdateMany.mockResolvedValue({ count: 0 });
}

async function seedSoftTryOffer(capability: "share" | "reminders" = "share") {
  const settled = await settleMemberOpportunity({
    userId,
    speakerId,
    digitalEmployeeId: digitalId,
    member: true,
    slotTaken: false,
    applied: [{ capability: "lists", id: itemId, title: "חלב", created: true }],
    requireAppliedSupport: true,
    opportunity: {
      capability,
      preview: capability === "share" ? "רוצה לשתף?" : "רוצה תזכורת?",
      subject: "חלב",
    },
    pieOffer: { scope, conversationId, turnRef: 1 },
  });
  expect(settled.showPreview).toBeTruthy();
  const soft = ioRows.find(
    (r) => r.opportunityKey === softTryOpportunityKey(capability),
  );
  expect(soft?.status).toBe("offered");
  return { settled, soft: soft! };
}

describe("A3 Soft Try structured decline", () => {
  beforeEach(() => resetStores());
  afterEach(() => vi.clearAllMocks());

  it("parseOpportunity: decline_kind mutually exclusive; invalid fails closed", () => {
    expect(
      parseLlmMetadata({
        opportunity: {
          capability: "share",
          decline_kind: "once",
          preview: "x",
        },
      }).opportunity,
    ).toBeUndefined();
    expect(
      parseLlmMetadata({
        opportunity: { capability: "share", decline_kind: "forever" },
      }).opportunity,
    ).toBeUndefined();
    expect(
      parseLlmMetadata({
        opportunity: { capability: "share", decline_kind: "defer" },
      }).opportunity,
    ).toEqual({ capability: "share", decline_kind: "defer" });
  });

  it("once expires Soft Try without 30d declined suppress", async () => {
    const { soft } = await seedSoftTryOffer("share");
    const result = await applySoftTryDeclineDecision({
      scope,
      conversationId,
      opportunity: { capability: "share", decline_kind: "once" },
    });
    expect(result).toMatchObject({
      applied: true,
      reason: "expired",
    });
    expect(soft.status).toBe("expired");
    expect(soft.suppressIndefinite).toBe(false);
    expect(soft.suppressUntil).toBeNull();

    const keys = await loadSuppressKeys({ scope });
    expect(keys.has(softTryOpportunityKey("share"))).toBe(false);

    expect(
      evaluateValidModelComplementaryOffer({
        opportunity: { capability: "share", preview: "שוב?" },
        mutateRequested: true,
        applied: [{ capability: "lists", id: itemId, title: "חלב", created: true }],
        member: true,
        suppressKeys: keys,
      }).valid,
    ).toBe(true);
  });

  it("Audit 24h cooldown still blocks re-offer after once", async () => {
    await seedSoftTryOffer("share");
    await applySoftTryDeclineDecision({
      scope,
      conversationId,
      opportunity: { capability: "share", decline_kind: "once" },
    });
    // Soft Try IO expired; Audit offer still open → settle cooldown.
    const again = await settleMemberOpportunity({
      userId,
      speakerId,
      digitalEmployeeId: digitalId,
      member: true,
      slotTaken: false,
      applied: [{ capability: "lists", id: itemId, title: "לחם", created: true }],
      requireAppliedSupport: true,
      opportunity: {
        capability: "share",
        preview: "שוב לשתף?",
        subject: "לחם",
      },
      pieOffer: { scope, conversationId, turnRef: 2 },
    });
    expect(again.showPreview).toBeNull();
    expect(
      auditRows.some(
        (r) =>
          r.action === "opportunity_suppress" &&
          (r.detail as { reason?: string })?.reason === "cooldown",
      ),
    ).toBe(true);
    void OPPORTUNITY_COOLDOWN_MS;
  });

  it("defer creates ignored with existing 7-day cooldown", async () => {
    const before = Date.now();
    const { soft } = await seedSoftTryOffer("share");
    const result = await applySoftTryDeclineDecision({
      scope,
      conversationId,
      opportunity: { capability: "share", decline_kind: "defer" },
    });
    expect(result.reason).toBe("ignored_7d");
    expect(soft.status).toBe("ignored");
    expect(soft.suppressIndefinite).toBe(false);
    expect(soft.suppressUntil?.getTime()).toBeGreaterThanOrEqual(
      before + PIE_IGNORED_COOLDOWN_MS - 1000,
    );
    const keys = await loadSuppressKeys({ scope });
    expect(keys.has(softTryOpportunityKey("share"))).toBe(true);
  });

  it("contextual irrelevance uses defer (7d ignore)", async () => {
    // Model maps «לא רלוונטי» → decline_kind defer (approved).
    await seedSoftTryOffer("share");
    const result = await applySoftTryDeclineDecision({
      scope,
      conversationId,
      opportunity: { capability: "share", decline_kind: "defer" },
    });
    expect(result.applied).toBe(true);
    expect(result.reason).toBe("ignored_7d");
  });

  it("suppress is indefinite and capability-scoped", async () => {
    await seedSoftTryOffer("share");
    await seedSoftTryOffer("reminders");
    const result = await applySoftTryDeclineDecision({
      scope,
      conversationId,
      opportunity: { capability: "share", decline_kind: "suppress" },
    });
    expect(result.reason).toBe("suppress_indefinite");
    const share = ioRows.find(
      (r) => r.opportunityKey === softTryOpportunityKey("share"),
    );
    expect(share?.status).toBe("declined");
    expect(share?.suppressIndefinite).toBe(true);
    expect(share?.entityRef).toBe(PIE_EXPLICIT_SUPPRESS_ENTITY_REF);

    const reminders = ioRows.find(
      (r) => r.opportunityKey === softTryOpportunityKey("reminders"),
    );
    expect(reminders?.status).toBe("offered");

    const keys = await loadSuppressKeys({ scope });
    expect(keys.has(softTryOpportunityKey("share"))).toBe(true);
    // Open Soft Try reminders is also in suppressKeys (status=offered) — that is
    // expected. Capability isolation: share suppress alone must not invalidate
    // a reminders Soft Try.
    expect(
      evaluateValidModelComplementaryOffer({
        opportunity: { capability: "reminders", preview: "תזכורת?" },
        mutateRequested: true,
        applied: [{ capability: "lists", id: itemId, title: "חלב", created: true }],
        member: true,
        suppressKeys: new Set([softTryOpportunityKey("share")]),
      }).valid,
    ).toBe(true);
  });

  it("direct request gate is Soft Try preview only", () => {
    expect(
      evaluateValidModelComplementaryOffer({
        opportunity: null,
        mutateRequested: true,
        applied: [],
        member: true,
        suppressKeys: new Set([softTryOpportunityKey("reminders")]),
      }).reason,
    ).toBe("no_preview_offer");
  });

  it("no matching offer → no mutation", async () => {
    const before = ioRows.length;
    const result = await applySoftTryDeclineDecision({
      scope,
      conversationId,
      opportunity: { capability: "share", decline_kind: "once" },
    });
    expect(result.applied).toBe(false);
    expect(result.reason).toBe("no_matching_offer");
    expect(ioRows).toHaveLength(before);
  });

  it("wrong speaker / decline id cannot target Soft Try", async () => {
    const { soft } = await seedSoftTryOffer("share");
    const wrongSpeaker = await applySoftTryDeclineDecision({
      scope: { ...scope, employeeId: otherSpeaker },
      conversationId,
      opportunity: { capability: "share", decline_kind: "once" },
    });
    expect(wrongSpeaker.applied).toBe(false);
    expect(soft.status).toBe("offered");

    const wrongId = await applySoftTryDeclineDecision({
      scope,
      conversationId,
      opportunity: {
        capability: "share",
        decline_kind: "once",
        decline: randomUUID(),
      },
    });
    expect(wrongId.reason).toBe("decline_id_mismatch");
    expect(soft.status).toBe("offered");
  });

  it("duplicate once is idempotent", async () => {
    await seedSoftTryOffer("share");
    const first = await applySoftTryDeclineDecision({
      scope,
      conversationId,
      opportunity: { capability: "share", decline_kind: "once" },
    });
    const second = await applySoftTryDeclineDecision({
      scope,
      conversationId,
      opportunity: { capability: "share", decline_kind: "once" },
    });
    expect(first.applied).toBe(true);
    expect(second.applied).toBe(false);
    expect(second.reason).toBe("no_matching_offer");
    expect(
      ioRows.filter((r) => r.opportunityKey === softTryOpportunityKey("share")),
    ).toHaveLength(1);
  });

  it("Tip suppress does not suppress unrelated Soft Try capability", () => {
    expect(
      evaluateValidModelComplementaryOffer({
        opportunity: { capability: "reminders", preview: "תזכורת?" },
        mutateRequested: true,
        applied: [{ capability: "lists", id: itemId, title: "חלב", created: true }],
        member: true,
        suppressKeys: new Set([tipOpportunityKey("shopping_adv_share")]),
      }).valid,
    ).toBe(true);
  });

  it("Hebrew scoped suppress still targets latest Soft Try offer", async () => {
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
    await seedSoftTryOffer("share");
    const target = await findScopedSuppressTarget({ scope, conversationId });
    expect(target?.opportunityKey).toBe(softTryOpportunityKey("share"));
    const suppressed = await applyExplicitScopedSuppress({
      scope,
      conversationId,
    });
    expect(suppressed?.opportunityKey).toBe(softTryOpportunityKey("share"));
  });
});
