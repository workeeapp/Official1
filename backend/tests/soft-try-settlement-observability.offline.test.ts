/**
 * Offline: Soft Try settlement hide-branch classification + spy call-through.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import * as opportunityService from "../src/services/opportunity.service.js";
import {
  classifySoftTryHideBranch,
  installSoftTrySettlementSpies,
  pickSoftTryScoringBackend,
  restoreSoftTrySettlementSpies,
  type SlotTakenInputs,
} from "./helpers/soft-try-settlement-observability.js";

const PREVIEW = "אפשר לשתף את הקניות עם מיכל.";

const slotGrant: SlotTakenInputs = {
  tipShown: false,
  highRiskOffer: false,
  confirm: false,
  softShown: false,
  raiseShown: false,
  consentShown: false,
  fiShown: false,
  reminderShown: false,
  allowModelOpportunity: true,
};

const hideAside = {
  showPreview: null,
  hidePreview: PREVIEW,
  offerId: null,
};

describe("Soft Try settlement observability — offline", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("classifies PIE denied / slot", () => {
    expect(
      classifySoftTryHideBranch({
        settleResult: hideAside,
        slotTaken: true,
        slotInputs: { ...slotGrant, allowModelOpportunity: false },
        requireAppliedSupport: true,
        applied: [{ capability: "lists", id: "1", title: "לחם", created: true }],
        capability: "share",
        suppressReasons: ["slot"],
        softTryRecordCreated: null,
        sameTurnShareOfferCount: 0,
      }),
    ).toBe("pie_denied_slot");
  });

  it("classifies other slot occupant when PIE granted", () => {
    expect(
      classifySoftTryHideBranch({
        settleResult: hideAside,
        slotTaken: true,
        slotInputs: { ...slotGrant, tipShown: true },
        requireAppliedSupport: true,
        applied: [{ capability: "lists", id: "1", title: "לחם", created: true }],
        capability: "share",
        suppressReasons: ["slot"],
        softTryRecordCreated: null,
        sameTurnShareOfferCount: 0,
      }),
    ).toBe("other_slot_occupant");
  });

  it("classifies cooldown, lifecycle, applied-support, and audit-write failure", () => {
    const lists = [
      { capability: "lists" as const, id: "1", title: "לחם", created: true },
    ];
    expect(
      classifySoftTryHideBranch({
        settleResult: hideAside,
        slotTaken: false,
        slotInputs: slotGrant,
        requireAppliedSupport: true,
        applied: lists,
        capability: "share",
        suppressReasons: ["cooldown"],
        softTryRecordCreated: null,
        sameTurnShareOfferCount: 0,
      }),
    ).toBe("cooldown");
    expect(
      classifySoftTryHideBranch({
        settleResult: hideAside,
        slotTaken: false,
        slotInputs: slotGrant,
        requireAppliedSupport: true,
        applied: lists,
        capability: "share",
        suppressReasons: ["interaction_lifecycle"],
        softTryRecordCreated: false,
        sameTurnShareOfferCount: 0,
      }),
    ).toBe("interaction_lifecycle");
    expect(
      classifySoftTryHideBranch({
        settleResult: hideAside,
        slotTaken: false,
        slotInputs: slotGrant,
        requireAppliedSupport: true,
        applied: [],
        capability: "share",
        suppressReasons: [],
        softTryRecordCreated: null,
        sameTurnShareOfferCount: 0,
      }),
    ).toBe("applied_support_failure");
    expect(
      classifySoftTryHideBranch({
        settleResult: hideAside,
        slotTaken: false,
        slotInputs: slotGrant,
        requireAppliedSupport: true,
        applied: lists,
        capability: "share",
        suppressReasons: [],
        softTryRecordCreated: true,
        sameTurnShareOfferCount: 0,
      }),
    ).toBe("opportunity_offer_audit_write_failure");
  });

  it("does not infer a branch from incomplete evidence", () => {
    expect(
      classifySoftTryHideBranch({
        settleResult: hideAside,
        slotTaken: null,
        slotInputs: null,
        requireAppliedSupport: null,
        applied: null,
        capability: "share",
        suppressReasons: [],
        softTryRecordCreated: null,
        sameTurnShareOfferCount: 0,
      }),
    ).toBe("unknown_insufficient_evidence");
    expect(
      classifySoftTryHideBranch({
        settleResult: {
          showPreview: PREVIEW,
          hidePreview: null,
          offerId: "offer-1",
        },
        slotTaken: false,
        slotInputs: slotGrant,
        requireAppliedSupport: true,
        applied: [{ capability: "lists", id: "1", title: "לחם", created: true }],
        capability: "share",
        suppressReasons: [],
        softTryRecordCreated: true,
        sameTurnShareOfferCount: 1,
      }),
    ).toBe("not_hidden");
  });

  it("pickSoftTryScoringBackend: production SoT only when spy observed + valid result", () => {
    const reconstructed = { valid: true, reason: "ok" };
    const prod = pickSoftTryScoringBackend({
      spiesObservedTurn: true,
      evaluateCallCount: 1,
      productionBackend: {
        valid: false,
        reason: "capability_using",
        mutateRequested: true,
        member: true,
        usingCapabilityIds: ["list_share"],
        suppressKeys: [],
        appliedCapabilities: ["lists"],
      },
      reconstructed,
    });
    expect(prod.scoringSource).toBe("production");
    expect(prod.valid).toBe(false);
    expect(prod.reason).toBe("capability_using");
    expect(prod.diagnosticReconstructed).toEqual(reconstructed);

    const missing = pickSoftTryScoringBackend({
      spiesObservedTurn: false,
      evaluateCallCount: 0,
      productionBackend: null,
      reconstructed,
    });
    expect(missing.scoringSource).toBe("unavailable");
    expect(missing.valid).toBeNull();
    expect(missing.reason).toBeNull();
    expect(missing.note).toMatch(/not production SoT/);
    expect(missing.diagnosticReconstructed).toEqual(reconstructed);

    const incomplete = pickSoftTryScoringBackend({
      spiesObservedTurn: true,
      evaluateCallCount: 1,
      productionBackend: {
        valid: true,
        reason: "",
        mutateRequested: true,
        member: true,
        usingCapabilityIds: [],
        suppressKeys: [],
        appliedCapabilities: [],
      },
      reconstructed,
    });
    expect(incomplete.scoringSource).toBe("unavailable");
  });

  it("namespace spies call through production functions", () => {
    const spies = installSoftTrySettlementSpies();
    try {
      expect(vi.isMockFunction(opportunityService.evaluateValidModelComplementaryOffer)).toBe(
        true,
      );
      const verdict = opportunityService.evaluateValidModelComplementaryOffer({
        opportunity: { capability: "share", preview: PREVIEW },
        mutateRequested: true,
        applied: [{ capability: "lists", id: "1", title: "לחם", created: true }],
        member: true,
      });
      expect(verdict).toEqual({ valid: true, reason: "ok" });
      expect(spies.evaluate).toHaveBeenCalledTimes(1);
      expect(opportunityService.softTryDisplaySlotTaken({
        ...slotGrant,
        allowModelOpportunity: false,
      })).toBe(true);
      const rewritten = opportunityService.presentOpportunityReply(
        JSON.stringify({
          responses: [{ text: `הוספתי לחם. ${PREVIEW}` }],
          metadata: { opportunity: { capability: "share", preview: PREVIEW } },
        }),
        { hide: PREVIEW, show: null },
      );
      expect(rewritten).not.toMatch(/הוספתי לחם\. .*אפשר לשתף/);
      expect(spies.present).toHaveBeenCalledTimes(1);
    } finally {
      restoreSoftTrySettlementSpies(spies);
    }
    expect(vi.isMockFunction(opportunityService.evaluateValidModelComplementaryOffer)).toBe(
      false,
    );
  });
});
