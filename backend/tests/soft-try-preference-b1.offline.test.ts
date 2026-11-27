/**
 * B1 — Durable capability preference continuity via Soft Try InteractionOpportunity.
 *
 * Positive preference → filing only (prompt; no auto-suppress).
 * Explicit aversion → filing + indefinite Soft Try suppress (even with no prior offer).
 * Changed mind → filing update/remove + lift by exact soft: key (ledger-only OK).
 * Direct requests remain ungated by Soft Try suppress.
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
  applySoftTryLiftDecision,
  evaluateValidModelComplementaryOffer,
  formatSpeakerHelpMemory,
  settleMemberOpportunity,
} from "../src/services/opportunity.service.js";
import {
  applyExplicitSuppressForOpportunityKey,
  liftExplicitSuppressForOpportunityKey,
  loadSuppressKeys,
  PIE_EXPLICIT_SUPPRESS_ENTITY_REF,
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

describe("B1 durable Soft Try preference continuity", () => {
  beforeEach(() => resetStores());
  afterEach(() => vi.clearAllMocks());

  it("parseOpportunity: lift mutually exclusive; invalid fails closed", () => {
    expect(
      parseLlmMetadata({
        opportunity: { capability: "reminders", lift: true },
      }).opportunity,
    ).toEqual({ capability: "reminders", lift: true });

    expect(
      parseLlmMetadata({
        opportunity: {
          capability: "reminders",
          lift: true,
          decline_kind: "suppress",
        },
      }).opportunity,
    ).toBeUndefined();

    expect(
      parseLlmMetadata({
        opportunity: {
          capability: "reminders",
          lift: true,
          preview: "רוצה?",
        },
      }).opportunity,
    ).toBeUndefined();

    expect(
      parseLlmMetadata({
        opportunity: { capability: "reminders", lift: "yes" },
      }).opportunity,
    ).toBeUndefined();

    expect(
      parseLlmMetadata({
        opportunity: { lift: true },
      }).opportunity,
    ).toBeUndefined();
  });

  it("explicit aversion before any Soft Try offer creates indefinite ledger", async () => {
    expect(ioRows).toHaveLength(0);
    const result = await applySoftTryDeclineDecision({
      scope,
      conversationId,
      opportunity: { capability: "reminders", decline_kind: "suppress" },
    });
    expect(result.applied).toBe(true);
    expect(result.reason).toBe("suppress_indefinite");
    expect(result.opportunityKey).toBe(softTryOpportunityKey("reminders"));

    const row = ioRows.find(
      (r) => r.opportunityKey === softTryOpportunityKey("reminders"),
    );
    expect(row?.status).toBe("declined");
    expect(row?.suppressIndefinite).toBe(true);
    expect(row?.entityRef).toBe(PIE_EXPLICIT_SUPPRESS_ENTITY_REF);
    expect(row?.employeeId).toBe(speakerId);
    expect(row?.digitalEmployeeId).toBe(digitalId);
  });

  it("HELP_MEMORY exposes active Soft Try suppression from cold ledger", async () => {
    await applySoftTryDeclineDecision({
      scope,
      conversationId,
      opportunity: { capability: "reminders", decline_kind: "suppress" },
    });
    const keys = await loadSuppressKeys({ scope });
    expect(keys.has(softTryOpportunityKey("reminders"))).toBe(true);

    const memory = formatSpeakerHelpMemory({
      familiarity: [],
      suppressKeys: keys,
    });
    expect(memory).toContain("soft:reminders: suppressed");
    expect(memory).not.toContain("soft:share: suppressed");
  });

  it("Soft Try for suppressed capability is blocked; unrelated Soft Try + Tips not", async () => {
    await applySoftTryDeclineDecision({
      scope,
      conversationId,
      opportunity: { capability: "reminders", decline_kind: "suppress" },
    });
    const keys = await loadSuppressKeys({ scope });

    expect(
      evaluateValidModelComplementaryOffer({
        opportunity: { capability: "reminders", preview: "רוצה תזכורת?" },
        mutateRequested: true,
        applied: [{ capability: "lists", id: itemId, title: "חלב", created: true }],
        member: true,
        suppressKeys: keys,
      }).reason,
    ).toBe("soft_try_suppressed");

    expect(
      evaluateValidModelComplementaryOffer({
        opportunity: { capability: "share", preview: "רוצה לשתף?" },
        mutateRequested: true,
        applied: [{ capability: "lists", id: itemId, title: "חלב", created: true }],
        member: true,
        suppressKeys: keys,
      }).valid,
    ).toBe(true);

    // Tip keys are separate; Soft Try suppress must not invent tip suppress.
    expect(keys.has(tipOpportunityKey("shopping_adv_share"))).toBe(false);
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

  it("same suppress works after a prior Soft Try offer", async () => {
    await seedSoftTryOffer("reminders");
    const result = await applySoftTryDeclineDecision({
      scope,
      conversationId,
      opportunity: { capability: "reminders", decline_kind: "suppress" },
    });
    expect(result.reason).toBe("suppress_indefinite");
    const row = ioRows.find(
      (r) => r.opportunityKey === softTryOpportunityKey("reminders"),
    );
    expect(row?.status).toBe("declined");
    expect(row?.suppressIndefinite).toBe(true);
  });

  it("reversal lifts ledger-only Soft Try suppress by exact key", async () => {
    await applySoftTryDeclineDecision({
      scope,
      conversationId,
      opportunity: { capability: "reminders", decline_kind: "suppress" },
    });
    const before = await loadSuppressKeys({ scope });
    expect(before.has(softTryOpportunityKey("reminders"))).toBe(true);

    const lifted = await applySoftTryLiftDecision({
      scope,
      opportunity: { capability: "reminders", lift: true },
    });
    expect(lifted.applied).toBe(true);
    expect(lifted.reason).toBe("lifted");

    const after = await loadSuppressKeys({ scope });
    expect(after.has(softTryOpportunityKey("reminders"))).toBe(false);

    const row = ioRows.find(
      (r) => r.opportunityKey === softTryOpportunityKey("reminders"),
    );
    expect(row?.suppressIndefinite).toBe(false);

    // Soft Try may be offered again (evaluateValid no longer soft_try_suppressed).
    expect(
      evaluateValidModelComplementaryOffer({
        opportunity: { capability: "reminders", preview: "רוצה תזכורת?" },
        mutateRequested: true,
        applied: [{ capability: "lists", id: itemId, title: "חלב", created: true }],
        member: true,
        suppressKeys: after,
      }).valid,
    ).toBe(true);
  });

  it("lift is idempotent no-op when no active Soft Try suppress", async () => {
    const result = await applySoftTryLiftDecision({
      scope,
      opportunity: { capability: "reminders", lift: true },
    });
    expect(result.applied).toBe(false);
    expect(result.reason).toBe("no_active_suppress");
    expect(ioRows).toHaveLength(0);
  });

  it("direct reminder request is not Soft Try-gated by suppress", () => {
    // No Soft Try preview → evaluateValid is not a mutate gate for reminders.add.
    expect(
      evaluateValidModelComplementaryOffer({
        opportunity: null,
        mutateRequested: true,
        applied: [],
        member: true,
        suppressKeys: new Set([softTryOpportunityKey("reminders")]),
      }).reason,
    ).toBe("no_preview_offer");

    // lift/accept/decline are also not Soft Try previews.
    expect(
      evaluateValidModelComplementaryOffer({
        opportunity: { capability: "reminders", lift: true },
        mutateRequested: true,
        applied: [],
        member: true,
        suppressKeys: new Set([softTryOpportunityKey("reminders")]),
      }).reason,
    ).toBe("no_preview_offer");
  });

  it("second household member remains unaffected", async () => {
    await applySoftTryDeclineDecision({
      scope,
      conversationId,
      opportunity: { capability: "reminders", decline_kind: "suppress" },
    });

    const otherScope = {
      userId,
      employeeId: otherSpeaker,
      digitalEmployeeId: digitalId,
    };
    const otherKeys = await loadSuppressKeys({ scope: otherScope });
    expect(otherKeys.has(softTryOpportunityKey("reminders"))).toBe(false);

    const otherLift = await applySoftTryLiftDecision({
      scope: otherScope,
      opportunity: { capability: "reminders", lift: true },
    });
    expect(otherLift.applied).toBe(false);

    const speakerKeys = await loadSuppressKeys({ scope });
    expect(speakerKeys.has(softTryOpportunityKey("reminders"))).toBe(true);
  });

  it("positive preference alone does not create Soft Try suppress (no decline_kind)", async () => {
    // Filing-only preference has no Soft Try ACTION — backend must not invent suppress.
    expect(ioRows).toHaveLength(0);
    const noAction = await applySoftTryDeclineDecision({
      scope,
      conversationId,
      opportunity: { capability: "reminders", preview: "prefer calendar" },
    });
    expect(noAction.applied).toBe(false);
    expect(noAction.reason).toBe("no_decline");
    expect(ioRows).toHaveLength(0);
  });

  it("A3 once/defer still require an open Soft Try offer", async () => {
    const once = await applySoftTryDeclineDecision({
      scope,
      conversationId,
      opportunity: { capability: "share", decline_kind: "once" },
    });
    expect(once.applied).toBe(false);
    expect(once.reason).toBe("no_matching_offer");

    const defer = await applySoftTryDeclineDecision({
      scope,
      conversationId,
      opportunity: { capability: "share", decline_kind: "defer" },
    });
    expect(defer.applied).toBe(false);
    expect(defer.reason).toBe("no_matching_offer");
    expect(ioRows).toHaveLength(0);
  });

  it("tip / non-soft keys cannot cold-create via applyExplicitSuppressForOpportunityKey", async () => {
    const tipKey = tipOpportunityKey("shopping_adv_share");
    const result = await applyExplicitSuppressForOpportunityKey({
      scope,
      opportunityKey: tipKey,
      conversationId,
      kind: "capability_opportunity",
    });
    expect(result).toBeNull();
    expect(ioRows).toHaveLength(0);
  });

  it("liftExplicitSuppressForOpportunityKey targets exact Soft Try key only", async () => {
    await applySoftTryDeclineDecision({
      scope,
      conversationId,
      opportunity: { capability: "reminders", decline_kind: "suppress" },
    });
    await applySoftTryDeclineDecision({
      scope,
      conversationId,
      opportunity: { capability: "share", decline_kind: "suppress" },
    });

    const lifted = await liftExplicitSuppressForOpportunityKey({
      scope,
      opportunityKey: softTryOpportunityKey("reminders"),
    });
    expect(lifted?.opportunityKey).toBe(softTryOpportunityKey("reminders"));

    const keys = await loadSuppressKeys({ scope });
    expect(keys.has(softTryOpportunityKey("reminders"))).toBe(false);
    expect(keys.has(softTryOpportunityKey("share"))).toBe(true);
  });
});
