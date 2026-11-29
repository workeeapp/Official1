/**
 * Test-only Soft Try settlement observability (Live suite helper).
 * Namespace spies + in-arm DB reads. Does not change production behavior.
 */
import { vi, type MockInstance } from "vitest";
import { prisma } from "../../src/database/prisma.js";
import * as opportunityService from "../../src/services/opportunity.service.js";
import {
  appliedSupportsComplementaryCapability,
  OPPORTUNITY_COOLDOWN_MS,
  type OpportunityAside,
  type PersistedOpportunityRow,
} from "../../src/services/opportunity.service.js";
import * as pieArbitration from "../../src/services/pie-arbitration.js";
import type { PieArbitrationDecision } from "../../src/services/pie-arbitration.js";
import * as pieInteractionState from "../../src/services/pie-interaction-state.js";
import {
  SOFT_TRY_OPPORTUNITY_KEY_PREFIX,
  softTryOpportunityKey,
} from "../../src/services/pie-interaction-state.js";

export type SoftTryHideBranch =
  | "pie_denied_slot"
  | "other_slot_occupant"
  | "cooldown"
  | "interaction_lifecycle"
  | "applied_support_failure"
  | "opportunity_offer_audit_write_failure"
  | "not_hidden"
  | "unknown_insufficient_evidence";

export type SlotTakenInputs = {
  tipShown: boolean;
  highRiskOffer: boolean;
  confirm: boolean;
  softShown: boolean;
  raiseShown: boolean;
  consentShown: boolean;
  fiShown: boolean;
  reminderShown: boolean;
  allowModelOpportunity: boolean;
};

export type SoftTrySettlementSpies = {
  evaluate: MockInstance;
  pie: MockInstance;
  slot: MockInstance;
  settle: MockInstance;
  present: MockInstance;
  recordOffered: MockInstance;
};

export type SoftTryProductionBackend = {
  valid: boolean;
  reason: string;
  mutateRequested: boolean | null;
  member: boolean | null;
  usingCapabilityIds: string[];
  suppressKeys: string[];
  appliedCapabilities: string[];
};

export type SoftTryScoringBackendPick = {
  /** Production SoT when spy observed a valid evaluate result; else unavailable. */
  scoringSource: "production" | "unavailable";
  valid: boolean | null;
  reason: string | null;
  diagnosticReconstructed: { valid: boolean; reason: string };
  note: string;
};

/**
 * Soft Try Backend scoring SoT: production spy only when observed on the turn
 * with a captured evaluate result. Never treat reconstructed as production truth.
 */
export function pickSoftTryScoringBackend(input: {
  spiesObservedTurn: boolean;
  evaluateCallCount: number;
  productionBackend: SoftTryProductionBackend | null | undefined;
  reconstructed: { valid: boolean; reason: string };
}): SoftTryScoringBackendPick {
  const diagnosticReconstructed = {
    valid: input.reconstructed.valid,
    reason: input.reconstructed.reason,
  };
  const prod = input.productionBackend;
  const productionUsable =
    input.spiesObservedTurn === true &&
    input.evaluateCallCount > 0 &&
    prod != null &&
    typeof prod.valid === "boolean" &&
    typeof prod.reason === "string" &&
    prod.reason.trim().length > 0;
  if (productionUsable && prod) {
    return {
      scoringSource: "production",
      valid: prod.valid,
      reason: prod.reason,
      diagnosticReconstructed,
      note: `scoring SoT=production spy (reason=${prod.reason}); reconstructed diagnostic=${diagnosticReconstructed.reason} valid=${String(diagnosticReconstructed.valid)}`,
    };
  }
  return {
    scoringSource: "unavailable",
    valid: null,
    reason: null,
    diagnosticReconstructed,
    note: `production Backend spy unavailable or incomplete (spiesObservedTurn=${String(input.spiesObservedTurn)}, evaluateCalls=${input.evaluateCallCount}, productionBackend=${prod ? "present" : "null"}); reconstructed diagnostic-only reason=${diagnosticReconstructed.reason} valid=${String(diagnosticReconstructed.valid)} — not production SoT`,
  };
}

export type SoftTryPieCapture = {
  inputs: {
    inboundTurnCount: number | null;
    inboundUserText: string | null;
    reminderOfferEligible: boolean | null;
    consentOwnsTurn: boolean | null;
    tipCandidateAvailable: boolean | null;
    modelOpportunityAvailable: boolean | null;
    fiCandidate: unknown;
    inviteDirectPresent: unknown;
    inviteEngagementActive: boolean | null;
    progressEngagementActive: boolean | null;
    preferenceMode: string | null;
    suppressKeys: string[];
    reminderOpportunityKey: string | null;
    bubbleTexts: string[];
  };
  decision: {
    reason: string | null;
    allowModelOpportunity: boolean | null;
    chosenKind: string | null;
    injectReminderOffer: boolean | null;
    injectFirstInteraction: boolean | null;
    injectInviteDirectPresent: boolean | null;
    allowTipResolve: boolean | null;
  };
};

export type SoftTrySettleCapture = {
  args: {
    member: boolean | null;
    slotTaken: boolean | null;
    requireAppliedSupport: boolean | null;
    capability: string | null;
    previewLen: number;
    appliedCapabilities: string[];
  };
  result: OpportunityAside | null;
};

export type SoftTrySettlementObservability = {
  spiesObservedTurn: boolean;
  bindingCheck: {
    evaluateIsMock: boolean;
    pieIsMock: boolean;
    slotIsMock: boolean;
    settleIsMock: boolean;
    presentIsMock: boolean;
    recordOfferedIsMock: boolean;
  };
  spyCallCounts: {
    evaluate: number;
    pie: number;
    slot: number;
    settle: number;
    present: number;
    recordOfferedSoftTry: number;
  };
  productionBackend: SoftTryProductionBackend | null;
  pie: SoftTryPieCapture | null;
  slotTaken: { inputs: SlotTakenInputs | null; result: boolean | null };
  settle: SoftTrySettleCapture | null;
  presentCalls: Array<{ hide: string | null; show: string | null }>;
  softTryRecordOffered: Array<{ opportunityKey: string; created: boolean | null }>;
  db: {
    suppressReasons: string[];
    suppressDetails: unknown[];
    softTryIo: unknown[];
    priorShareOffersInCooldown: number;
  };
  hideBranch: SoftTryHideBranch;
};

const SOFT_PREFIX = SOFT_TRY_OPPORTUNITY_KEY_PREFIX;

function jsonSafe(value: unknown): unknown {
  if (value instanceof Set) {
    return [...value];
  }
  if (value instanceof Date) {
    return value.toISOString();
  }
  if (Array.isArray(value)) {
    return value.map(jsonSafe);
  }
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [key, nested] of Object.entries(value as Record<string, unknown>)) {
      out[key] = jsonSafe(nested);
    }
    return out;
  }
  return value;
}

async function resolvedSpyValue(entry: { type: string; value?: unknown }): Promise<unknown> {
  if (entry.type !== "return") {
    return null;
  }
  const value = entry.value;
  if (value && typeof (value as { then?: unknown }).then === "function") {
    return await value;
  }
  return value;
}

function stringList(value: unknown): string[] {
  if (value instanceof Set) {
    return [...value].map(String);
  }
  if (Array.isArray(value)) {
    return value.map(String);
  }
  return [];
}

function appliedCaps(applied: unknown): string[] {
  if (!Array.isArray(applied)) {
    return [];
  }
  return applied.map((row) =>
    String((row as { capability?: string })?.capability ?? ""),
  );
}

function slotOccupantKeys(inputs: SlotTakenInputs | null): string[] {
  if (!inputs) {
    return [];
  }
  const keys: string[] = [];
  if (inputs.tipShown) keys.push("tipShown");
  if (inputs.highRiskOffer) keys.push("highRiskOffer");
  if (inputs.confirm) keys.push("confirm");
  if (inputs.softShown) keys.push("softShown");
  if (inputs.raiseShown) keys.push("raiseShown");
  if (inputs.consentShown) keys.push("consentShown");
  if (inputs.fiShown) keys.push("fiShown");
  if (inputs.reminderShown) keys.push("reminderShown");
  return keys;
}

/** Install call-through spies on the same ESM exports chat.service imports. */
export function installSoftTrySettlementSpies(): SoftTrySettlementSpies {
  return {
    evaluate: vi.spyOn(
      opportunityService,
      "evaluateValidModelComplementaryOffer",
    ),
    pie: vi.spyOn(pieArbitration, "decidePieArbitration"),
    slot: vi.spyOn(opportunityService, "softTryDisplaySlotTaken"),
    settle: vi.spyOn(opportunityService, "settleMemberOpportunity"),
    present: vi.spyOn(opportunityService, "presentOpportunityReply"),
    recordOffered: vi.spyOn(pieInteractionState, "recordOpportunityOffered"),
  };
}

export function restoreSoftTrySettlementSpies(
  spies: SoftTrySettlementSpies | null,
): void {
  if (!spies) {
    return;
  }
  spies.evaluate.mockRestore();
  spies.pie.mockRestore();
  spies.slot.mockRestore();
  spies.settle.mockRestore();
  spies.present.mockRestore();
  spies.recordOffered.mockRestore();
}

export function classifySoftTryHideBranch(input: {
  settleResult: OpportunityAside | null;
  slotTaken: boolean | null;
  slotInputs: SlotTakenInputs | null;
  requireAppliedSupport: boolean | null;
  applied: readonly PersistedOpportunityRow[] | null;
  capability: string | null;
  suppressReasons: string[];
  softTryRecordCreated: boolean | null;
  sameTurnShareOfferCount: number;
}): SoftTryHideBranch {
  const settle = input.settleResult;
  if (!settle) {
    return "unknown_insufficient_evidence";
  }
  if (settle.showPreview) {
    return "not_hidden";
  }
  if (!settle.hidePreview) {
    return "unknown_insufficient_evidence";
  }

  if (input.slotTaken === true) {
    const allow = input.slotInputs?.allowModelOpportunity;
    if (allow === false || allow === undefined) {
      if (allow === false) {
        return "pie_denied_slot";
      }
      return "unknown_insufficient_evidence";
    }
    if (allow === true && slotOccupantKeys(input.slotInputs).length > 0) {
      return "other_slot_occupant";
    }
    return "unknown_insufficient_evidence";
  }

  if (input.slotTaken !== false) {
    return "unknown_insufficient_evidence";
  }

  if (input.suppressReasons.includes("cooldown")) {
    return "cooldown";
  }
  if (input.suppressReasons.includes("interaction_lifecycle")) {
    return "interaction_lifecycle";
  }
  if (input.softTryRecordCreated === false) {
    return "interaction_lifecycle";
  }
  if (
    input.requireAppliedSupport === true &&
    input.capability &&
    input.applied &&
    (input.capability === "lists" ||
      input.capability === "share" ||
      input.capability === "filing" ||
      input.capability === "reminders") &&
    !appliedSupportsComplementaryCapability(
      input.capability,
      input.applied,
    )
  ) {
    return "applied_support_failure";
  }
  if (
    input.softTryRecordCreated === true &&
    input.sameTurnShareOfferCount === 0 &&
    settle.offerId == null
  ) {
    return "opportunity_offer_audit_write_failure";
  }
  return "unknown_insufficient_evidence";
}

export async function collectSoftTrySettlementObservability(input: {
  spies: SoftTrySettlementSpies;
  userId: string;
  speakerId: string;
  digitalEmployeeId: string;
  since: Date;
}): Promise<SoftTrySettlementObservability> {
  const evaluateCount = input.spies.evaluate.mock.calls.length;
  const pieCount = input.spies.pie.mock.calls.length;
  const slotCount = input.spies.slot.mock.calls.length;
  const settleCount = input.spies.settle.mock.calls.length;
  const presentCount = input.spies.present.mock.calls.length;

  const evalArgs = input.spies.evaluate.mock.calls[0]?.[0] as
    | Record<string, unknown>
    | undefined;
  const evalResult = input.spies.evaluate.mock.results[0]
    ? ((await resolvedSpyValue(input.spies.evaluate.mock.results[0])) as {
        valid?: boolean;
        reason?: string;
      } | null)
    : null;

  const pieArgs = input.spies.pie.mock.calls[0]?.[0] as
    | Record<string, unknown>
    | undefined;
  const pieDecision = input.spies.pie.mock.results[0]
    ? ((await resolvedSpyValue(
        input.spies.pie.mock.results[0],
      )) as PieArbitrationDecision | null)
    : null;

  const slotArgs = input.spies.slot.mock.calls[0]?.[0] as
    | SlotTakenInputs
    | undefined;
  const slotResult = input.spies.slot.mock.results[0]
    ? ((await resolvedSpyValue(input.spies.slot.mock.results[0])) as
        | boolean
        | null)
    : null;

  const settleArgs = input.spies.settle.mock.calls[0]?.[0] as
    | Record<string, unknown>
    | undefined;
  const settleResult = input.spies.settle.mock.results[0]
    ? ((await resolvedSpyValue(
        input.spies.settle.mock.results[0],
      )) as OpportunityAside | null)
    : null;

  const presentCalls: Array<{ hide: string | null; show: string | null }> = [];
  for (let i = 0; i < presentCount; i += 1) {
    const opts = input.spies.present.mock.calls[i]?.[1] as
      | { hide?: string | null; show?: string | null }
      | undefined;
    presentCalls.push({
      hide: opts?.hide?.trim() ? opts.hide : null,
      show: opts?.show?.trim() ? opts.show : null,
    });
  }

  const softTryRecordOffered: Array<{
    opportunityKey: string;
    created: boolean | null;
  }> = [];
  for (let i = 0; i < input.spies.recordOffered.mock.calls.length; i += 1) {
    const args = input.spies.recordOffered.mock.calls[i]?.[0] as
      | { opportunityKey?: string }
      | undefined;
    const key = String(args?.opportunityKey ?? "");
    if (!key.startsWith(SOFT_PREFIX)) {
      continue;
    }
    const rec = input.spies.recordOffered.mock.results[i]
      ? ((await resolvedSpyValue(input.spies.recordOffered.mock.results[i]!)) as {
          created?: boolean;
        } | null)
      : null;
    softTryRecordOffered.push({
      opportunityKey: key,
      created: typeof rec?.created === "boolean" ? rec.created : null,
    });
  }

  const suppressRows = await prisma.auditEvent.findMany({
    where: {
      userId: input.userId,
      actorEmployeeId: input.speakerId,
      action: "opportunity_suppress",
      createdAt: { gte: input.since },
    },
    select: { summary: true, detail: true, createdAt: true, entityId: true },
    orderBy: { createdAt: "asc" },
  });
  const suppressReasons = suppressRows.map((row) => {
    const detail =
      row.detail && typeof row.detail === "object" && !Array.isArray(row.detail)
        ? (row.detail as { reason?: string })
        : {};
    return String(detail.reason ?? "").trim();
  });

  const offerRows = await prisma.auditEvent.findMany({
    where: {
      userId: input.userId,
      actorEmployeeId: input.speakerId,
      action: "opportunity_offer",
      createdAt: { gte: input.since },
    },
    select: { summary: true, detail: true },
  });
  const sameTurnShareOfferCount = offerRows.filter((row) => {
    const detail =
      row.detail && typeof row.detail === "object" && !Array.isArray(row.detail)
        ? (row.detail as { capability?: string })
        : {};
    return String(detail.capability ?? row.summary ?? "").trim() === "share";
  }).length;

  const cooldownSince = new Date(Date.now() - OPPORTUNITY_COOLDOWN_MS);
  const priorShareOffers = await prisma.auditEvent.count({
    where: {
      userId: input.userId,
      actorEmployeeId: input.speakerId,
      action: "opportunity_offer",
      summary: "share",
      createdAt: { gte: cooldownSince, lt: input.since },
    },
  });

  const softTryIo = await prisma.interactionOpportunity.findMany({
    where: {
      employeeId: input.speakerId,
      digitalEmployeeId: input.digitalEmployeeId,
      opportunityKey: softTryOpportunityKey("share"),
    },
    select: {
      id: true,
      status: true,
      suppressIndefinite: true,
      suppressUntil: true,
      offeredAt: true,
      resolvedAt: true,
      turnRef: true,
      capabilityId: true,
    },
  });

  const applied = Array.isArray(settleArgs?.applied)
    ? (settleArgs.applied as PersistedOpportunityRow[])
    : null;
  const capability =
    typeof (settleArgs?.opportunity as { capability?: string } | null)
      ?.capability === "string"
      ? String(
          (settleArgs?.opportunity as { capability?: string }).capability,
        )
      : null;

  const hideBranch = classifySoftTryHideBranch({
    settleResult: settleResult,
    slotTaken: typeof slotResult === "boolean" ? slotResult : null,
    slotInputs: slotArgs ?? null,
    requireAppliedSupport:
      typeof settleArgs?.requireAppliedSupport === "boolean"
        ? settleArgs.requireAppliedSupport
        : null,
    applied,
    capability,
    suppressReasons,
    softTryRecordCreated:
      softTryRecordOffered[0]?.created ??
      (softTryRecordOffered.length === 0 ? null : null),
    sameTurnShareOfferCount,
  });

  const productionBackend: SoftTryProductionBackend | null = evalResult
    ? {
        valid: Boolean(evalResult.valid),
        reason: String(evalResult.reason ?? ""),
        mutateRequested:
          typeof evalArgs?.mutateRequested === "boolean"
            ? evalArgs.mutateRequested
            : null,
        member: typeof evalArgs?.member === "boolean" ? evalArgs.member : null,
        usingCapabilityIds: stringList(evalArgs?.usingCapabilityIds),
        suppressKeys: stringList(evalArgs?.suppressKeys),
        appliedCapabilities: appliedCaps(evalArgs?.applied),
      }
    : null;

  const pie: SoftTryPieCapture | null = pieArgs
    ? {
        inputs: {
          inboundTurnCount:
            typeof pieArgs.inboundTurnCount === "number"
              ? pieArgs.inboundTurnCount
              : null,
          inboundUserText:
            typeof pieArgs.inboundUserText === "string"
              ? pieArgs.inboundUserText
              : null,
          reminderOfferEligible:
            typeof pieArgs.reminderOfferEligible === "boolean"
              ? pieArgs.reminderOfferEligible
              : null,
          consentOwnsTurn:
            typeof pieArgs.consentOwnsTurn === "boolean"
              ? pieArgs.consentOwnsTurn
              : null,
          tipCandidateAvailable:
            typeof pieArgs.tipCandidateAvailable === "boolean"
              ? pieArgs.tipCandidateAvailable
              : null,
          modelOpportunityAvailable:
            typeof pieArgs.modelOpportunityAvailable === "boolean"
              ? pieArgs.modelOpportunityAvailable
              : null,
          fiCandidate: jsonSafe(pieArgs.fiCandidate ?? null),
          inviteDirectPresent: jsonSafe(pieArgs.inviteDirectPresent ?? null),
          inviteEngagementActive:
            typeof pieArgs.inviteEngagementActive === "boolean"
              ? pieArgs.inviteEngagementActive
              : null,
          progressEngagementActive:
            typeof pieArgs.progressEngagementActive === "boolean"
              ? pieArgs.progressEngagementActive
              : null,
          preferenceMode:
            typeof pieArgs.preferenceMode === "string"
              ? pieArgs.preferenceMode
              : pieArgs.preferenceMode == null
                ? null
                : String(pieArgs.preferenceMode),
          suppressKeys: stringList(pieArgs.suppressKeys),
          reminderOpportunityKey:
            typeof pieArgs.reminderOpportunityKey === "string"
              ? pieArgs.reminderOpportunityKey
              : null,
          bubbleTexts: Array.isArray(pieArgs.bubbles)
            ? pieArgs.bubbles.map((b) =>
                String((b as { text?: string })?.text ?? "").slice(0, 200),
              )
            : [],
        },
        decision: {
          reason: pieDecision?.reason ?? null,
          allowModelOpportunity:
            typeof pieDecision?.allowModelOpportunity === "boolean"
              ? pieDecision.allowModelOpportunity
              : null,
          chosenKind: pieDecision?.chosenKind ?? null,
          injectReminderOffer:
            typeof pieDecision?.injectReminderOffer === "boolean"
              ? pieDecision.injectReminderOffer
              : null,
          injectFirstInteraction:
            typeof pieDecision?.injectFirstInteraction === "boolean"
              ? pieDecision.injectFirstInteraction
              : null,
          injectInviteDirectPresent:
            typeof pieDecision?.injectInviteDirectPresent === "boolean"
              ? pieDecision.injectInviteDirectPresent
              : null,
          allowTipResolve:
            typeof pieDecision?.allowTipResolve === "boolean"
              ? pieDecision.allowTipResolve
              : null,
        },
      }
    : null;

  return {
    spiesObservedTurn: evaluateCount + pieCount + settleCount > 0,
    bindingCheck: {
      evaluateIsMock: vi.isMockFunction(opportunityService.evaluateValidModelComplementaryOffer),
      pieIsMock: vi.isMockFunction(pieArbitration.decidePieArbitration),
      slotIsMock: vi.isMockFunction(opportunityService.softTryDisplaySlotTaken),
      settleIsMock: vi.isMockFunction(opportunityService.settleMemberOpportunity),
      presentIsMock: vi.isMockFunction(opportunityService.presentOpportunityReply),
      recordOfferedIsMock: vi.isMockFunction(
        pieInteractionState.recordOpportunityOffered,
      ),
    },
    spyCallCounts: {
      evaluate: evaluateCount,
      pie: pieCount,
      slot: slotCount,
      settle: settleCount,
      present: presentCount,
      recordOfferedSoftTry: softTryRecordOffered.length,
    },
    productionBackend,
    pie,
    slotTaken: {
      inputs: slotArgs ?? null,
      result: typeof slotResult === "boolean" ? slotResult : null,
    },
    settle: settleArgs
      ? {
          args: {
            member:
              typeof settleArgs.member === "boolean" ? settleArgs.member : null,
            slotTaken:
              typeof settleArgs.slotTaken === "boolean"
                ? settleArgs.slotTaken
                : null,
            requireAppliedSupport:
              typeof settleArgs.requireAppliedSupport === "boolean"
                ? settleArgs.requireAppliedSupport
                : null,
            capability,
            previewLen:
              String(
                (settleArgs.opportunity as { preview?: string } | null)
                  ?.preview ?? "",
              ).trim().length,
            appliedCapabilities: appliedCaps(settleArgs.applied),
          },
          result: settleResult,
        }
      : null,
    presentCalls,
    softTryRecordOffered,
    db: {
      suppressReasons,
      suppressDetails: suppressRows.map((row) => jsonSafe(row.detail)),
      softTryIo: softTryIo.map((row) => jsonSafe(row)),
      priorShareOffersInCooldown: priorShareOffers,
    },
    hideBranch,
  };
}
