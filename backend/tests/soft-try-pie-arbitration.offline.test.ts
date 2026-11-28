/**
 * Soft Try × PIE Gap 1 — Soft Try display must obey PIE arbitration.
 *
 * Production path under test (same helpers as sendChatMessage):
 *   evaluateValidModelComplementaryOffer
 *   → decidePieArbitration
 *   → softTryDisplaySlotTaken
 *   → settleMemberOpportunity
 *   → presentOpportunityReply
 *
 * Soft Try is an opportunity source; PIE alone authorizes display.
 * Tips must not appear as a substitute when PIE blocked discovery itself.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type AuditRow = {
  action: string;
  entityId: string | null;
  actorEmployeeId: string | null;
  userId: string;
  summary: string;
  detail: unknown;
  createdAt: Date;
};

const rows: AuditRow[] = [];

const { findFirst, create } = vi.hoisted(() => ({
  findFirst: vi.fn(),
  create: vi.fn(),
}));

vi.mock("../src/database/prisma.js", () => ({
  prisma: {
    auditEvent: { findFirst, create },
  },
}));

import {
  decidePieArbitration,
  notePieInitiativeEmitted,
  resetPieArbitrationStateForTests,
} from "../src/services/pie-arbitration.js";
import { tipOpportunityKey } from "../src/services/pie-interaction-state.js";
import {
  evaluateValidModelComplementaryOffer,
  presentOpportunityReply,
  settleMemberOpportunity,
  softTryDisplaySlotTaken,
  type PersistedOpportunityRow,
} from "../src/services/opportunity.service.js";

const CONV = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const userId = "11111111-1111-4111-8111-111111111111";
const speakerId = "22222222-2222-4222-8222-222222222222";
const digitalId = "33333333-3333-4333-8333-333333333333";
const itemId = "44444444-4444-4444-8444-444444444444";

const PREVIEW = "רוצה גם לשתף את הרשימה?";

/** Post-mutate shopping add — supports complementary share Soft Try. */
const appliedShare: PersistedOpportunityRow[] = [
  {
    capability: "lists",
    id: itemId,
    title: "חלב",
    created: true,
  },
];

function resetAudit(): void {
  rows.length = 0;
  findFirst.mockImplementation(
    async (args: {
      where?: {
        action?: string;
        summary?: string;
        entityId?: string;
        createdAt?: { gte?: Date };
        actorEmployeeId?: string;
        userId?: string;
      };
      orderBy?: { createdAt?: "desc" | "asc" };
    }) => {
      const where = args.where ?? {};
      const matched = rows.filter((row) => {
        if (where.action && row.action !== where.action) return false;
        if (where.summary && row.summary !== where.summary) return false;
        if (where.entityId && row.entityId !== where.entityId) return false;
        if (where.actorEmployeeId && row.actorEmployeeId !== where.actorEmployeeId) {
          return false;
        }
        if (where.userId && row.userId !== where.userId) return false;
        if (where.createdAt?.gte && row.createdAt < where.createdAt.gte) {
          return false;
        }
        return true;
      });
      const order = args.orderBy?.createdAt === "asc" ? 1 : -1;
      matched.sort((a, b) => order * (a.createdAt.getTime() - b.createdAt.getTime()));
      return matched[0] ?? null;
    },
  );
  create.mockImplementation(
    async (args: {
      data: {
        action: string;
        entityId: string | null;
        actorEmployeeId: string | null;
        userId: string;
        summary: string;
        detail: unknown;
      };
    }) => {
      const row: AuditRow = {
        ...args.data,
        createdAt: new Date(),
      };
      rows.push(row);
      return row;
    },
  );
}

async function runSoftTryProductionPath(input: {
  inboundUserText?: string;
  inboundTurnCount?: number;
  preferenceMode?: "quiet" | "balanced" | "proactive" | null;
  suppressKeys?: ReadonlySet<string> | null;
  reminderOfferEligible?: boolean;
  tipCandidateAvailable?: boolean;
  consentOwnsTurn?: boolean;
  raiseInBubbles?: boolean;
  inviteDirectPresent?: { opportunityKey: string } | null;
  fiCandidate?: { kind: "fi_first_try"; opportunityKey: string } | null;
  /** Soft Try opportunity from the model (may be invalid). */
  opportunity: {
    capability?: "share" | "reminders" | "lists" | "filing";
    preview?: string;
    accept?: string;
  } | null;
  mutateRequested?: boolean;
  applied?: PersistedOpportunityRow[];
  usingCapabilityIds?: ReadonlySet<string> | null;
  member?: boolean;
  /** Other slot claims already visible in the final reply. */
  tipShown?: boolean;
  highRiskOffer?: boolean;
  confirm?: boolean;
  softShown?: boolean;
  raiseShown?: boolean;
  consentShown?: boolean;
  fiShown?: boolean;
  reminderShown?: boolean;
  spokenReply?: string;
}): Promise<{
  validModelOffer: boolean;
  pie: ReturnType<typeof decidePieArbitration>;
  slotTaken: boolean;
  settle: Awaited<ReturnType<typeof settleMemberOpportunity>>;
  finalReply: string;
  offerAuditCount: number;
  acceptAuditCount: number;
}> {
  const opportunity = input.opportunity;
  const mutateRequested = input.mutateRequested ?? true;
  const applied = input.applied ?? appliedShare;
  const member = input.member ?? true;

  const verdict = evaluateValidModelComplementaryOffer({
    opportunity,
    mutateRequested,
    applied,
    suppressKeys: input.suppressKeys,
    usingCapabilityIds: input.usingCapabilityIds,
    member,
  });

  // Production: tipCandidateAvailable = tipPeek && !validModelOffer.
  // Tests pass tipCandidateAvailable explicitly when they need Tips-available;
  // default mirrors chat when Soft Try is valid (Tips not offered to PIE).
  const tipCandidateAvailable =
    input.tipCandidateAvailable ?? !verdict.valid;

  const bubbles = input.raiseInBubbles
    ? [
        {
          text: "יש משימה שעבר זמנה",
          buttons: [
            { label: "סגירה", command: "סגירה" },
            { label: "עדכן מועד להיום", command: "עדכן מועד להיום" },
          ],
        },
      ]
    : [{ text: "הוספתי חלב." }];

  const pie = decidePieArbitration({
    conversationId: CONV,
    inboundTurnCount: input.inboundTurnCount ?? 1,
    inboundUserText: input.inboundUserText ?? "תוסיפי חלב",
    bubbles,
    reminderOfferEligible: input.reminderOfferEligible ?? false,
    tipCandidateAvailable,
    modelOpportunityAvailable: verdict.valid,
    consentOwnsTurn: input.consentOwnsTurn ?? false,
    inviteDirectPresent: input.inviteDirectPresent ?? null,
    fiCandidate: input.fiCandidate ?? null,
    preferenceMode: input.preferenceMode ?? null,
    suppressKeys: input.suppressKeys ?? null,
  });

  const slotTaken = softTryDisplaySlotTaken({
    tipShown: input.tipShown ?? false,
    highRiskOffer: input.highRiskOffer ?? false,
    confirm: input.confirm ?? false,
    softShown: input.softShown ?? false,
    raiseShown: input.raiseShown ?? false,
    consentShown: input.consentShown ?? false,
    fiShown: input.fiShown ?? false,
    reminderShown: input.reminderShown ?? false,
    allowModelOpportunity: pie.allowModelOpportunity,
  });

  const complementaryPreviewPending = Boolean(
    mutateRequested && opportunity?.preview?.trim() && !opportunity.accept,
  );

  const settle = await settleMemberOpportunity({
    userId,
    speakerId,
    digitalEmployeeId: digitalId,
    member,
    slotTaken,
    opportunity,
    applied,
    requireAppliedSupport: complementaryPreviewPending,
  });

  const spoken = input.spokenReply ?? `הוספתי חלב.\n\n${PREVIEW}`;
  let finalReply = presentOpportunityReply(spoken, {
    hide: settle.hidePreview,
    show: null,
  });
  if (settle.showPreview) {
    finalReply = presentOpportunityReply(finalReply, {
      hide: null,
      show: settle.showPreview,
    });
  }

  return {
    validModelOffer: verdict.valid,
    pie,
    slotTaken,
    settle,
    finalReply,
    offerAuditCount: rows.filter((r) => r.action === "opportunity_offer").length,
    acceptAuditCount: rows.filter((r) => r.action === "opportunity_accept").length,
  };
}

describe("Soft Try × PIE arbitration (Gap 1)", () => {
  beforeEach(() => {
    resetPieArbitrationStateForTests();
    resetAudit();
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  it("shows Soft Try when PIE allows and the offer is valid", async () => {
    const result = await runSoftTryProductionPath({
      opportunity: { capability: "share", preview: PREVIEW },
      tipCandidateAvailable: true, // would be Tips fallback — Soft Try must win
    });
    expect(result.validModelOffer).toBe(true);
    expect(result.pie.allowModelOpportunity).toBe(true);
    expect(result.pie.allowTipResolve).toBe(false);
    expect(result.slotTaken).toBe(false);
    expect(result.settle.showPreview).toBe(PREVIEW);
    expect(result.finalReply).toContain(PREVIEW);
    expect(result.offerAuditCount).toBe(1);
    expect(result.acceptAuditCount).toBe(0);
  });

  it("does not show Soft Try when reminder / slotTaken wins (balanced)", async () => {
    const result = await runSoftTryProductionPath({
      opportunity: { capability: "share", preview: PREVIEW },
      reminderOfferEligible: true,
      tipCandidateAvailable: true,
      preferenceMode: "balanced",
    });
    expect(result.validModelOffer).toBe(true);
    expect(result.pie.injectReminderOffer).toBe(true);
    expect(result.pie.allowModelOpportunity).toBe(false);
    expect(result.pie.allowTipResolve).toBe(false);
    expect(result.slotTaken).toBe(true);
    expect(result.settle.showPreview).toBeNull();
    expect(result.finalReply).not.toContain(PREVIEW);
    expect(result.offerAuditCount).toBe(0);
  });

  it("G5-P0a: proactive Soft Try wins over reminder (one initiative)", async () => {
    const result = await runSoftTryProductionPath({
      opportunity: { capability: "share", preview: PREVIEW },
      reminderOfferEligible: true,
      tipCandidateAvailable: true,
      preferenceMode: "proactive",
    });
    expect(result.validModelOffer).toBe(true);
    expect(result.pie.allowModelOpportunity).toBe(true);
    expect(result.pie.injectReminderOffer).toBe(false);
    expect(result.pie.allowTipResolve).toBe(false);
    expect(result.pie.reason).toBe(
      "model_complementary_over_reminder_proactive",
    );
    expect(result.slotTaken).toBe(false);
    expect(result.settle.showPreview).toBe(PREVIEW);
    expect(result.finalReply).toContain(PREVIEW);
    expect(result.offerAuditCount).toBe(1);
  });

  it("does not show Soft Try under Quiet preference", async () => {
    const result = await runSoftTryProductionPath({
      opportunity: { capability: "share", preview: PREVIEW },
      preferenceMode: "quiet",
      tipCandidateAvailable: true,
    });
    expect(result.validModelOffer).toBe(true);
    expect(result.pie.reason).toBe("session_quiet");
    expect(result.pie.allowModelOpportunity).toBe(false);
    expect(result.pie.allowTipResolve).toBe(false);
    expect(result.settle.showPreview).toBeNull();
    expect(result.finalReply).not.toContain(PREVIEW);
    expect(result.offerAuditCount).toBe(0);
  });

  it("does not show Soft Try when cadence is not ready", async () => {
    notePieInitiativeEmitted(CONV, 1);
    const result = await runSoftTryProductionPath({
      opportunity: { capability: "share", preview: PREVIEW },
      inboundTurnCount: 2, // next allowed at turn 1+3=4
      tipCandidateAvailable: true,
    });
    expect(result.validModelOffer).toBe(true);
    expect(result.pie.reason).toBe("cadence_1_per_3_inbound");
    expect(result.pie.allowModelOpportunity).toBe(false);
    expect(result.pie.allowTipResolve).toBe(false);
    expect(result.settle.showPreview).toBeNull();
    expect(result.finalReply).not.toContain(PREVIEW);
    expect(result.offerAuditCount).toBe(0);
  });

  it("does not show Soft Try when discovery tip suppression is active", async () => {
    const suppressKeys = new Set([tipOpportunityKey("shopping_adv_share")]);
    const result = await runSoftTryProductionPath({
      opportunity: { capability: "share", preview: PREVIEW },
      suppressKeys,
      tipCandidateAvailable: false, // same tip suppressed → no Tips peek
    });
    expect(result.validModelOffer).toBe(false);
    expect(result.pie.allowModelOpportunity).toBe(false);
    expect(result.pie.allowTipResolve).toBe(false);
    expect(result.settle.showPreview).toBeNull();
    expect(result.finalReply).not.toContain(PREVIEW);
    expect(result.offerAuditCount).toBe(0);
  });

  it("Quiet Soft Try without mutate does not surface; Tips also stay blocked", async () => {
    // Bypass that Gap 1 closes: invalid Soft Try + requireAppliedSupport=false
    // used to settle-show even when PIE denied discovery.
    const result = await runSoftTryProductionPath({
      opportunity: { capability: "reminders", preview: PREVIEW },
      mutateRequested: false,
      applied: [],
      preferenceMode: "quiet",
      tipCandidateAvailable: true,
    });
    expect(result.validModelOffer).toBe(false);
    expect(result.pie.allowModelOpportunity).toBe(false);
    expect(result.pie.allowTipResolve).toBe(false);
    expect(result.slotTaken).toBe(true);
    expect(result.settle.showPreview).toBeNull();
    expect(result.finalReply).not.toContain(PREVIEW);
    expect(result.offerAuditCount).toBe(0);
  });

  it("PIE discovery block does not let Tips substitute for Soft Try", async () => {
    // Valid Soft Try + Quiet → tipCandidateAvailable false in production
    // (chat: tipPeek && !validModelOffer). Prove Tips are not allowTipResolve.
    const result = await runSoftTryProductionPath({
      opportunity: { capability: "share", preview: PREVIEW },
      preferenceMode: "quiet",
      tipCandidateAvailable: false, // mirrors chat when Soft Try is valid
    });
    expect(result.validModelOffer).toBe(true);
    expect(result.pie.allowTipResolve).toBe(false);
    expect(result.pie.allowModelOpportunity).toBe(false);
    expect(result.settle.showPreview).toBeNull();
    expect(result.offerAuditCount).toBe(0);
  });

  it("cadence block does not open Tips as Soft Try substitute", async () => {
    notePieInitiativeEmitted(CONV, 1);
    const result = await runSoftTryProductionPath({
      opportunity: { capability: "share", preview: PREVIEW },
      inboundTurnCount: 2,
      tipCandidateAvailable: false,
    });
    expect(result.pie.allowTipResolve).toBe(false);
    expect(result.pie.allowModelOpportunity).toBe(false);
    expect(result.settle.showPreview).toBeNull();
  });

  it("Invite direct present wins; Soft Try and Tips stay off", async () => {
    const result = await runSoftTryProductionPath({
      opportunity: { capability: "share", preview: PREVIEW },
      tipCandidateAvailable: true,
      inviteDirectPresent: {
        opportunityKey: "fi_invite_act:invite-1",
      },
    });
    expect(result.pie.injectInviteDirectPresent).toBe(true);
    expect(result.pie.allowModelOpportunity).toBe(false);
    expect(result.pie.allowTipResolve).toBe(false);
    expect(result.settle.showPreview).toBeNull();
    expect(result.offerAuditCount).toBe(0);
  });

  it("OPEN_JOBS raise occupies turn; Soft Try not shown", async () => {
    const result = await runSoftTryProductionPath({
      opportunity: { capability: "share", preview: PREVIEW },
      raiseInBubbles: true,
      tipCandidateAvailable: true,
    });
    expect(result.pie.chosenKind).toBe("open_item_raise");
    expect(result.pie.allowModelOpportunity).toBe(false);
    expect(result.settle.showPreview).toBeNull();
    expect(result.offerAuditCount).toBe(0);
  });

  it("consent / high-risk owns turn; Soft Try not shown or offered", async () => {
    const result = await runSoftTryProductionPath({
      opportunity: { capability: "share", preview: PREVIEW },
      consentOwnsTurn: true,
      tipCandidateAvailable: true,
    });
    expect(result.pie.chosenKind).toBe("consent_cta");
    expect(result.settle.showPreview).toBeNull();
    expect(result.offerAuditCount).toBe(0);
  });

  it("PIE-denied Soft Try does not write opportunity_offer or opportunity_accept", async () => {
    const result = await runSoftTryProductionPath({
      opportunity: { capability: "share", preview: PREVIEW },
      preferenceMode: "quiet",
    });
    expect(result.settle.showPreview).toBeNull();
    expect(result.offerAuditCount).toBe(0);
    expect(result.acceptAuditCount).toBe(0);
    // Suppress audit is OK (slot withheld); must not look like offered/accepted.
    const suppress = rows.filter((r) => r.action === "opportunity_suppress");
    expect(suppress.length).toBeGreaterThanOrEqual(1);
    expect(rows.some((r) => r.action === "opportunity_offer")).toBe(false);
  });

  it("softTryDisplaySlotTaken always blocks when PIE deny (even if Soft Try invalid)", () => {
    // The old gate was `(validModelOffer && !allow)` — invalid Soft Try slipped through.
    expect(
      softTryDisplaySlotTaken({
        tipShown: false,
        highRiskOffer: false,
        confirm: false,
        softShown: false,
        raiseShown: false,
        consentShown: false,
        fiShown: false,
        reminderShown: false,
        allowModelOpportunity: false,
      }),
    ).toBe(true);
    expect(
      softTryDisplaySlotTaken({
        tipShown: false,
        highRiskOffer: false,
        confirm: false,
        softShown: false,
        raiseShown: false,
        consentShown: false,
        fiShown: false,
        reminderShown: false,
        allowModelOpportunity: true,
      }),
    ).toBe(false);
  });
});
