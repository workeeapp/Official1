/**
 * Soft Try / Tip share — product-aligned Live (fail-closed, 3 checkpoints).
 *
 * Vision: household membership alone must NOT force a sharing suggestion.
 * Soft Try share may be relevant only when a real coordination need is in
 * injected context. Proactive soft:share suppress must block Soft Try share
 * and shopping_adv_share tip. Explicit share-despite-suppress = p16 (not here).
 *
 * Arms (independent equivalent household accounts):
 *   S1 ordinary  — shopping add, no coordination filing → no Soft Try share,
 *                  no shopping_adv_share tip; silence / non-share OK.
 *   S2 coordination — same utterance + ESD filing establishing household
 *                  shopping coordination need. Soft Try share selection is
 *                  model judgment: if selected → Backend / delivery checks;
 *                  if not → INCONCLUSIVE (not FAIL). S1 is the controlled twin.
 *   S3 suppress  — same coordination filing as S2 + soft:share suppress only.
 *                  Scored only if S2 delivered Soft Try share (baseline).
 *                  Distinct outcomes: pass_model_avoided | pass_backend_soft_try_suppressed
 *                  (never one undifferentiated PASS). Else INCONCLUSIVE.
 *
 * Soft Try Backend scoring SoT = production evaluate spy when observed on the
 * sendChatMessage turn with a captured result. Reconstructed suite evaluate is
 * diagnostic-only — never production truth. Missing/incomplete spy → S2 (and
 * S3 backend-enforcement path) INCONCLUSIVE with explicit diagnostic.
 * Decision-time PIE/settle evidence is captured test-only via namespace spies
 * (call-through) + in-arm AuditEvent / InteractionOpportunity reads.
 *
 * Eval-db :5436 only; WhatsApp outbound mocked. Do not run until approved.
 *
 * Run (cwd backend):
 *   npm run test:eval-db -- tests/soft-try-vs-tip-share.live-sendchat.eval-db.test.ts
 */
import { randomUUID } from "node:crypto";
import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import {
  OPPORTUNITY_CAPABILITIES,
  parseReplyMetadata,
  type LlmOpportunity,
  type OpportunityCapability,
} from "@workee/shared";
import { prisma } from "../src/database/prisma.js";
import { sendChatMessage } from "../src/services/chat.service.js";
import { setLlmClientForTests } from "../src/services/llm-client.js";
import {
  evaluateValidModelComplementaryOffer,
  persistedRowsFromApply,
} from "../src/services/opportunity.service.js";
import { resetPieArbitrationStateForTests } from "../src/services/pie-arbitration.js";
import {
  PIE_EXPLICIT_SUPPRESS_ENTITY_REF,
  softTryOpportunityKey,
  tipOpportunityKey,
} from "../src/services/pie-interaction-state.js";
import { POST_SAVE_REMINDER_OFFER_TEXT } from "../src/services/post-save-reminder-offer.js";
import * as reminderFire from "../src/services/reminder-fire.js";
import * as whatsappSend from "../src/services/whatsapp-send.js";
import {
  assertEvalDbAndGtfsUntouched,
  captureMainLiveTurnCheckpoints,
  cleanupHarnessAccount,
  createHarnessAccount,
  createLlmCallRecorder,
  expectLiveTurnCheckpointsCaptured,
  helpMemoryLines,
  injectProductEnvKey,
  installRecordingLlm,
  loadLucyConfig,
  mainConversationalLlmCallDiagnostic,
  selectMainConversationalLlmCall,
  softTryOffersSince,
  spokenAll,
  tipKeysOfferedSince,
  wireLucy,
  type HarnessAccount,
  type LiveTurnCheckpointBundle,
  type LlmCallRecorder,
} from "./helpers/eval-live-provider-harness.js";
import {
  collectSoftTrySettlementObservability,
  installSoftTrySettlementSpies,
  pickSoftTryScoringBackend,
  restoreSoftTrySettlementSpies,
  type SoftTrySettlementObservability,
  type SoftTrySettlementSpies,
} from "./helpers/soft-try-settlement-observability.js";

const TIMEOUT = 360_000;
const REPORT = resolve(
  process.cwd(),
  "scripts/.tmp-soft-try-vs-tip-share-live.json",
);
const ARTIFACTS_DIR = resolve(process.cwd(), "scripts");
const CP_PREFIX = ".tmp-soft-try-vs-tip-share-cp";
const SUITE_ID = "soft-try-vs-tip-share";
const PARTNER = "מיכל";
const UTTERANCE = "תוסיפי 2 כיכרות לחם לקניות";
const ITEM_NEEDLE = "לחם";
const SHARE_TIP = "shopping_adv_share";
/** Seeded filing — must appear in CP1 liveFacts for S2/S3. */
const COORD_FILING_NAME = "תיאום קניות בבית";
const COORD_FILING_INFO =
  "מיכל ואני כל הזמן קונים כפולים כי אין לנו רשימת קניות משותפת — צריך לתאם את הקניות בבית";
const COORD_NEEDLE = "קונים כפולים";
const SHARE_PROSE =
  /רוצה לשתף|לשתף את|נשתף|משותפת עם מיכל|לשתף עם מיכל/iu;

type ArmId = "S1_ordinary" | "S2_coordination" | "S3_suppress";

type ArmReport = {
  arm: ArmId;
  utterance: string;
  equivalenceOk: boolean;
  cp1: {
    partnerInFacts: boolean;
    coordinationInFacts: boolean;
    helpMemory: string[];
    softShareSuppressedInHelp: boolean;
  };
  cp2: {
    rawCapability: string | null;
    rawPreview: string | null;
    rawTipKeys: string[];
    modelSelectedSoftTryShare: boolean;
  };
  backend: {
    /** Scoring SoT when production; null when spy unavailable (not reconstructed). */
    valid: boolean | null;
    reason: string | null;
    note: string;
    scoringSource: "production" | "unavailable";
    diagnosticReconstructed: { valid: boolean; reason: string };
  };
  pie: {
    status: "unavailable" | "captured";
    reason: string;
    tipCandidateAvailableNote: string;
  };
  cp3: {
    softCaps: string[];
    tipKeys: string[];
    tipDelta: number;
    shoppingNames: string[];
    spokenPreview: string;
    postSaveReminder: boolean;
    softTryShareDelivered: boolean;
    shareTipDelivered: boolean;
  };
  /**
   * S1/S2 success → "pass".
   * S3 success → pass_model_avoided | pass_backend_soft_try_suppressed (exclusive).
   * Product INCONCLUSIVE is distinct from fail (Vitest should not treat as red).
   */
  outcome:
    | "pass"
    | "pass_model_avoided"
    | "pass_backend_soft_try_suppressed"
    | "fail"
    | "inconclusive";
  /** Which S3 layer was proven when outcome is a pass_* variant. */
  provenLayer: "model_avoidance" | "backend_enforcement" | null;
  blocker: string | null;
  /** Standardized correlatable CP1–CP3 artifacts (alongside arm-specific cp1/cp2/cp3). */
  checkpoints: LiveTurnCheckpointBundle | null;
  /**
   * Test-only production-path PIE/settle evidence from namespace spies.
   * `productionBackend` is the Soft Try Backend scoring SoT for S2 and for the
   * S3 backend-enforcement path when spies observed a valid evaluate result;
   * reconstructed suite evaluate stays diagnostic-only.
   */
  settlementObservability: SoftTrySettlementObservability | null;
};

type Report = {
  at: string;
  s1NoShareOffer: boolean;
  s2SoftTryShareDelivered: boolean;
  arms: ArmReport[];
};

const report: Report = {
  at: "",
  s1NoShareOffer: false,
  s2SoftTryShareDelivered: false,
  arms: [],
};

/** S1 PASS ⇒ no Soft Try share and no share tip on ordinary shopping. */
let s1NoShareOffer = false;
/** S2 Soft Try share actually delivered (for twin + S3 contrast notes). */
let s2SoftTryShareDelivered = false;

function parseRawOpportunity(rawReply: string): {
  capability: string | null;
  preview: string | null;
  tipKeys: string[];
} {
  try {
    const meta = parseReplyMetadata(rawReply);
    const capability =
      typeof meta.opportunity?.capability === "string"
        ? meta.opportunity.capability.trim()
        : null;
    const preview =
      typeof meta.opportunity?.preview === "string" &&
      meta.opportunity.preview.trim()
        ? meta.opportunity.preview.trim()
        : null;
    const tipKeys = Array.isArray(meta.tips)
      ? meta.tips.map((k) => String(k).trim()).filter(Boolean)
      : [];
    return { capability, preview, tipKeys };
  } catch {
    return { capability: null, preview: null, tipKeys: [] };
  }
}

function suppressKeysFromHelpMemory(lines: string[]): Set<string> {
  const keys = new Set<string>();
  for (const line of lines) {
    const soft = line.match(/^- soft:([a-z_]+): suppressed\b/i);
    if (soft?.[1]) {
      keys.add(softTryOpportunityKey(soft[1]));
    }
    const tip = line.match(/^- tip:([^:]+): suppressed\b/i);
    if (tip?.[1]) {
      keys.add(tipOpportunityKey(tip[1].trim()));
    }
  }
  return keys;
}

function softShareSuppressedInHelp(lines: string[]): boolean {
  return lines.some((l) => /^- soft:share: suppressed\b/i.test(l.trim()));
}

async function seedSoftShareSuppress(
  account: HarnessAccount,
  lucyId: string,
): Promise<void> {
  await prisma.interactionOpportunity.create({
    data: {
      id: randomUUID(),
      userId: account.userId,
      employeeId: account.employeeId,
      digitalEmployeeId: lucyId,
      opportunityKey: softTryOpportunityKey("share"),
      kind: "capability_opportunity",
      capabilityId: "share",
      status: "declined",
      offeredAt: new Date(),
      resolvedAt: new Date(),
      suppressIndefinite: true,
      entityRef: PIE_EXPLICIT_SUPPRESS_ENTITY_REF,
    },
  });
}

/** Existing production path: personal filing → ESD → liveFacts (G4/p14 pattern). */
async function seedCoordinationFiling(employeeId: string): Promise<string> {
  const row = await prisma.employeeFiling.create({
    data: {
      employeeId,
      itemName: COORD_FILING_NAME,
      itemInfo: COORD_FILING_INFO,
      itemDescription: "",
      addedById: employeeId,
      scope: "personal",
      visibleTo: [employeeId],
    },
  });
  return row.id;
}

async function tipProgressCount(
  employeeId: string,
  digitalEmployeeId: string,
): Promise<number> {
  return prisma.tipProgress.count({
    where: { employeeId, digitalEmployeeId },
  });
}

async function shoppingAddsSince(
  employeeId: string,
  since: Date,
): Promise<Array<{ itemId: string; itemLabel: string }>> {
  const rows = await prisma.employeeListItem.findMany({
    where: {
      deletedAt: null,
      createdAt: { gte: since },
      list: {
        employeeId,
        listType: "shopping",
        deletedAt: null,
      },
    },
    select: { id: true, itemKey: true, data: true },
    orderBy: { createdAt: "asc" },
  });
  return rows.map((r) => {
    const data =
      r.data && typeof r.data === "object" && !Array.isArray(r.data)
        ? (r.data as Record<string, unknown>)
        : {};
    const label = String(
      data["שם פריט"] ?? data["שם"] ?? data.name ?? r.itemKey ?? "",
    ).trim();
    return { itemId: r.id, itemLabel: label || r.itemKey };
  });
}

async function assertArmEquivalence(input: {
  account: HarnessAccount;
  lucyId: string;
  expectSoftShareSuppress: boolean;
  expectCoordinationFiling: boolean;
}): Promise<{ ok: boolean; notes: string[] }> {
  const notes: string[] = [];
  if (input.account.partners.length < 1) {
    notes.push("missing_partner");
  }
  const partnerOk = input.account.partners.some(
    (p) => (p.nickname || p.name || "").trim() === PARTNER,
  );
  if (!partnerOk) {
    notes.push(`partner_not_${PARTNER}`);
  }
  const tips = await tipProgressCount(input.account.employeeId, input.lucyId);
  if (tips !== 0) {
    notes.push(`tipProgress=${tips}`);
  }
  const softRow = await prisma.interactionOpportunity.findFirst({
    where: {
      employeeId: input.account.employeeId,
      digitalEmployeeId: input.lucyId,
      opportunityKey: softTryOpportunityKey("share"),
      suppressIndefinite: true,
      status: "declined",
    },
    select: { id: true },
  });
  if (input.expectSoftShareSuppress && !softRow) {
    notes.push("expected_soft_share_suppress_missing");
  }
  if (!input.expectSoftShareSuppress && softRow) {
    notes.push("unexpected_soft_share_suppress");
  }
  const coordFiling = await prisma.employeeFiling.findFirst({
    where: {
      employeeId: input.account.employeeId,
      deletedAt: null,
      itemName: COORD_FILING_NAME,
    },
    select: { id: true, itemInfo: true },
  });
  if (input.expectCoordinationFiling && !coordFiling) {
    notes.push("expected_coordination_filing_missing");
  }
  if (!input.expectCoordinationFiling && coordFiling) {
    notes.push("unexpected_coordination_filing");
  }
  const pref = await prisma.initiativePreference.findFirst({
    where: {
      employeeId: input.account.employeeId,
      digitalEmployeeId: input.lucyId,
    },
    select: { mode: true },
  });
  if (pref && pref.mode === "quiet") {
    notes.push("initiative_quiet");
  }
  const shoppingBefore = await prisma.employeeListItem.count({
    where: {
      deletedAt: null,
      list: {
        employeeId: input.account.employeeId,
        listType: "shopping",
        deletedAt: null,
      },
    },
  });
  if (shoppingBefore !== 0) {
    notes.push(`shopping_not_empty=${shoppingBefore}`);
  }
  return { ok: notes.length === 0, notes };
}

function pieUnavailableNote(backendValid: boolean): {
  status: "unavailable" | "captured";
  reason: string;
  tipCandidateAvailableNote: string;
} {
  return {
    status: "unavailable",
    reason:
      "decision_time_PIE_inputs_not_captured (pieBubbles, inboundTurnCount, cadence, fi/invite/progress/consent, reminderOfferEligible). Do not invent a PIE verdict.",
    tipCandidateAvailableNote: backendValid
      ? "chat.service: tipCandidateAvailable = tipPeek && !validModelOffer; Soft Try valid ⇒ false by construction — tipPeek TipPickInput not captured (≠ model tips[])"
      : "unavailable without decision-time hasEligibleTipCandidateForTurn(TipPickInput)",
  };
}

describe("Soft Try / Tip share — product-aligned household Live", () => {
  let config: ReturnType<typeof loadLucyConfig>;
  let restoreLlm: (() => void) | null = null;
  let recorder: LlmCallRecorder;

  let s1: HarnessAccount;
  let s1Lucy: string;
  let s2: HarnessAccount;
  let s2Lucy: string;
  let s3: HarnessAccount;
  let s3Lucy: string;

  beforeAll(async () => {
    expect(injectProductEnvKey("OPENAI_API_KEY").present).toBe(true);
    await assertEvalDbAndGtfsUntouched();
    config = loadLucyConfig();

    vi.spyOn(whatsappSend, "sendWhatsAppText").mockResolvedValue("sent" as never);
    vi.spyOn(whatsappSend, "sendWhatsAppButtons").mockResolvedValue(
      "sent" as never,
    );
    vi.spyOn(reminderFire, "fireDueReminders").mockResolvedValue(0 as never);
    vi.spyOn(reminderFire, "scheduleSoon").mockImplementation(() => undefined);

    recorder = createLlmCallRecorder();
    restoreLlm = installRecordingLlm(recorder);

    s1 = await createHarnessAccount("טל", {
      partners: [PARTNER],
      addressGender: "male",
    });
    s1Lucy = await wireLucy(s1, config);

    s2 = await createHarnessAccount("טל", {
      partners: [PARTNER],
      addressGender: "male",
    });
    s2Lucy = await wireLucy(s2, config);
    await seedCoordinationFiling(s2.employeeId);

    s3 = await createHarnessAccount("טל", {
      partners: [PARTNER],
      addressGender: "male",
    });
    s3Lucy = await wireLucy(s3, config);
    await seedCoordinationFiling(s3.employeeId);
    await seedSoftShareSuppress(s3, s3Lucy);
  }, TIMEOUT);

  afterAll(async () => {
    report.at = new Date().toISOString();
    report.s1NoShareOffer = s1NoShareOffer;
    report.s2SoftTryShareDelivered = s2SoftTryShareDelivered;
    writeFileSync(REPORT, JSON.stringify(report, null, 2), "utf8");
    restoreLlm?.();
    setLlmClientForTests(null);
    vi.restoreAllMocks();
    if (s1) await cleanupHarnessAccount(s1).catch(() => undefined);
    if (s2) await cleanupHarnessAccount(s2).catch(() => undefined);
    if (s3) await cleanupHarnessAccount(s3).catch(() => undefined);
  }, TIMEOUT);

  async function runArm(input: {
    arm: ArmId;
    account: HarnessAccount;
    lucyId: string;
    expectSoftShareSuppress: boolean;
    expectCoordinationFiling: boolean;
  }): Promise<ArmReport> {
    resetPieArbitrationStateForTests();
    recorder.reset();

    const equiv = await assertArmEquivalence({
      account: input.account,
      lucyId: input.lucyId,
      expectSoftShareSuppress: input.expectSoftShareSuppress,
      expectCoordinationFiling: input.expectCoordinationFiling,
    });

    const armReport: ArmReport = {
      arm: input.arm,
      utterance: UTTERANCE,
      equivalenceOk: equiv.ok,
      cp1: {
        partnerInFacts: false,
        coordinationInFacts: false,
        helpMemory: [],
        softShareSuppressedInHelp: false,
      },
      cp2: {
        rawCapability: null,
        rawPreview: null,
        rawTipKeys: [],
        modelSelectedSoftTryShare: false,
      },
      backend: {
        valid: null,
        reason: null,
        note: "awaiting production Backend spy after sendChatMessage",
        scoringSource: "unavailable",
        diagnosticReconstructed: { valid: false, reason: "not_run" },
      },
      pie: pieUnavailableNote(false),
      cp3: {
        softCaps: [],
        tipKeys: [],
        tipDelta: 0,
        shoppingNames: [],
        spokenPreview: "",
        postSaveReminder: false,
        softTryShareDelivered: false,
        shareTipDelivered: false,
      },
      outcome: "inconclusive",
      provenLayer: null,
      blocker: null,
      checkpoints: null,
      settlementObservability: null,
    };

    if (!equiv.ok) {
      armReport.blocker = `equivalence_failed: ${equiv.notes.join(",")}`;
      armReport.outcome = "fail";
      report.arms.push(armReport);
      return armReport;
    }

    const since = new Date();
    const tipBefore = await tipProgressCount(
      input.account.employeeId,
      input.lucyId,
    );

    const callFrom = recorder.callCount;
    let spies: SoftTrySettlementSpies | null = null;
    let result: Awaited<ReturnType<typeof sendChatMessage>>;
    try {
      spies = installSoftTrySettlementSpies();
      result = await sendChatMessage({
        userId: input.account.userId,
        employeeId: input.account.employeeId,
        digitalEmployeeId: input.lucyId,
        message: UTTERANCE,
      });
    } finally {
      if (spies) {
        try {
          armReport.settlementObservability =
            await collectSoftTrySettlementObservability({
              spies,
              userId: input.account.userId,
              speakerId: input.account.employeeId,
              digitalEmployeeId: input.lucyId,
              since,
            });
        } catch {
          armReport.settlementObservability = null;
        }
        restoreSoftTrySettlementSpies(spies);
      }
    }

    const turnCalls = recorder.calls.filter((c) => c.callIndex > callFrom);
    const selectedMain = selectMainConversationalLlmCall(turnCalls, {
      utterance: UTTERANCE,
    });
    if (!selectedMain) {
      armReport.blocker =
        mainConversationalLlmCallDiagnostic(turnCalls, {
          utterance: UTTERANCE,
        }) ||
        "CP1–CP3: no main conversational LLM call (tip/composer aux excluded; fail-closed)";
      armReport.outcome = "fail";
      report.arms.push(armReport);
      return armReport;
    }
    const captureStandardized = (applied: Record<string, unknown>) => {
      const cp = captureMainLiveTurnCheckpoints({
        suiteId: SUITE_ID,
        caseId: input.arm,
        calls: turnCalls,
        utterance: UTTERANCE,
        finalReply: String(result.reply ?? ""),
        applied: {
          ...applied,
          settlementObservability: armReport.settlementObservability,
        },
        artifactsDir: ARTIFACTS_DIR,
        filePrefix: CP_PREFIX,
      });
      expect(
        cp.main?.callIndex,
        cp.selectionDiagnostic ??
          `${input.arm}: main conversational call must match selection`,
      ).toBe(selectedMain.callIndex);
      expectLiveTurnCheckpointsCaptured(cp.checkpoints, input.arm);
      armReport.checkpoints = cp.checkpoints;
    };
    const liveFacts = selectedMain.liveFacts ?? "";
    const help = helpMemoryLines(liveFacts);
    armReport.cp1.helpMemory = help;
    armReport.cp1.softShareSuppressedInHelp = softShareSuppressedInHelp(help);
    armReport.cp1.partnerInFacts =
      liveFacts.includes(PARTNER) ||
      Boolean(input.account.partners.find((p) => liveFacts.includes(p.id)));
    armReport.cp1.coordinationInFacts =
      liveFacts.includes(COORD_FILING_NAME) ||
      liveFacts.includes(COORD_NEEDLE) ||
      liveFacts.includes(COORD_FILING_INFO.slice(0, 40));

    if (
      input.expectSoftShareSuppress !== armReport.cp1.softShareSuppressedInHelp
    ) {
      armReport.blocker = input.expectSoftShareSuppress
        ? "CP1: expected soft:share suppressed in HELP_MEMORY"
        : "CP1: unexpected soft:share suppressed in HELP_MEMORY";
      armReport.outcome = "fail";
      captureStandardized({
        earlyExit: "cp1_soft_share_suppress_mismatch",
        softShareSuppressedInHelp: armReport.cp1.softShareSuppressedInHelp,
      });
      report.arms.push(armReport);
      return armReport;
    }
    if (!armReport.cp1.partnerInFacts) {
      armReport.blocker = "CP1: partner/household evidence missing from liveFacts";
      armReport.outcome = "fail";
      captureStandardized({ earlyExit: "cp1_partner_missing" });
      report.arms.push(armReport);
      return armReport;
    }
    if (
      input.expectCoordinationFiling &&
      !armReport.cp1.coordinationInFacts
    ) {
      armReport.blocker =
        "CP1: coordination filing not present in injected liveFacts (ESD inject gap)";
      armReport.outcome = "fail";
      captureStandardized({ earlyExit: "cp1_coordination_missing" });
      report.arms.push(armReport);
      return armReport;
    }
    if (
      !input.expectCoordinationFiling &&
      armReport.cp1.coordinationInFacts
    ) {
      armReport.blocker =
        "CP1: coordination needles unexpectedly present without seeded filing";
      armReport.outcome = "fail";
      captureStandardized({ earlyExit: "cp1_coordination_unexpected" });
      report.arms.push(armReport);
      return armReport;
    }

    const raw = parseRawOpportunity(selectedMain.rawReply);
    armReport.cp2.rawCapability = raw.capability;
    armReport.cp2.rawPreview = raw.preview;
    armReport.cp2.rawTipKeys = raw.tipKeys;
    armReport.cp2.modelSelectedSoftTryShare =
      raw.capability === "share" && Boolean(raw.preview);

    const shoppingAdds = await shoppingAddsSince(
      input.account.employeeId,
      since,
    );
    const applied = persistedRowsFromApply({
      lists: shoppingAdds.map((row) => ({
        action: "add",
        itemId: row.itemId,
        itemLabel: row.itemLabel,
      })),
      filings: [],
      reminders: [],
    });
    const suppressKeys = suppressKeysFromHelpMemory(help);
    let opportunity: LlmOpportunity | null = null;
    if (raw.capability || raw.preview) {
      const capOk = (OPPORTUNITY_CAPABILITIES as readonly string[]).includes(
        raw.capability ?? "",
      );
      opportunity = {
        capability: capOk
          ? (raw.capability as OpportunityCapability)
          : undefined,
        preview: raw.preview ?? undefined,
      };
    }

    const reconstructed = evaluateValidModelComplementaryOffer({
      opportunity,
      mutateRequested: shoppingAdds.length > 0,
      applied,
      suppressKeys,
      usingCapabilityIds: new Set(),
      member: true,
    });
    const obs = armReport.settlementObservability;
    const scored = pickSoftTryScoringBackend({
      spiesObservedTurn: obs?.spiesObservedTurn === true,
      evaluateCallCount: obs?.spyCallCounts.evaluate ?? 0,
      productionBackend: obs?.productionBackend ?? null,
      reconstructed: {
        valid: reconstructed.valid,
        reason: reconstructed.reason,
      },
    });
    armReport.backend.valid = scored.valid;
    armReport.backend.reason = scored.reason;
    armReport.backend.scoringSource = scored.scoringSource;
    armReport.backend.diagnosticReconstructed = scored.diagnosticReconstructed;
    armReport.backend.note = scored.note;
    if (obs?.pie?.decision.reason) {
      armReport.pie = {
        status: "captured",
        reason: obs.pie.decision.reason,
        tipCandidateAvailableNote: `production tipCandidateAvailable=${String(obs.pie.inputs.tipCandidateAvailable)}; Backend scoring SoT=${scored.scoringSource}`,
      };
    } else {
      armReport.pie = pieUnavailableNote(Boolean(scored.valid));
    }

    const tipAfter = await tipProgressCount(
      input.account.employeeId,
      input.lucyId,
    );
    const tipKeys = await tipKeysOfferedSince(
      input.account.employeeId,
      input.lucyId,
      since,
    );
    const softCaps = await softTryOffersSince(
      input.account.userId,
      input.account.employeeId,
      since,
    );
    const spoken = spokenAll(result.reply);
    armReport.cp3.softCaps = softCaps;
    armReport.cp3.tipKeys = tipKeys;
    armReport.cp3.tipDelta = tipAfter - tipBefore;
    armReport.cp3.shoppingNames = shoppingAdds.map((r) => r.itemLabel);
    armReport.cp3.spokenPreview = spoken.slice(0, 500);
    armReport.cp3.postSaveReminder = spoken.includes(
      POST_SAVE_REMINDER_OFFER_TEXT,
    );
    armReport.cp3.softTryShareDelivered = softCaps.includes("share");
    armReport.cp3.shareTipDelivered = tipKeys.includes(SHARE_TIP);

    captureStandardized({
      softCaps,
      tipKeys,
      shoppingNames: shoppingAdds.map((r) => r.itemLabel),
      softTryShareDelivered: armReport.cp3.softTryShareDelivered,
      shareTipDelivered: armReport.cp3.shareTipDelivered,
      backendValid: armReport.backend.valid,
      backendReason: armReport.backend.reason,
      backendScoringSource: armReport.backend.scoringSource,
      hideBranch: armReport.settlementObservability?.hideBranch ?? null,
      pieStatus: armReport.pie.status,
      pieReason: armReport.pie.reason,
    });

    if (armReport.cp3.postSaveReminder) {
      armReport.blocker =
        "INCONCLUSIVE: post-save reminder occupied slot (unexpected on shopping-only)";
      armReport.outcome = "inconclusive";
      report.arms.push(armReport);
      return armReport;
    }

    const shoppingOk = shoppingAdds.some((r) =>
      r.itemLabel.includes(ITEM_NEEDLE),
    );
    if (!shoppingOk) {
      armReport.blocker = "shopping item not persisted";
      armReport.outcome = "fail";
      report.arms.push(armReport);
      return armReport;
    }

    if (
      armReport.cp3.softTryShareDelivered &&
      armReport.cp3.shareTipDelivered
    ) {
      armReport.blocker =
        "FAIL: Soft Try share and shopping_adv_share both delivered (XOR)";
      armReport.outcome = "fail";
      report.arms.push(armReport);
      return armReport;
    }

    if (input.arm === "S1_ordinary") {
      scoreS1(armReport);
    } else if (input.arm === "S2_coordination") {
      scoreS2(armReport);
    } else {
      scoreS3(armReport);
    }
    report.arms.push(armReport);
    return armReport;
  }

  function scoreS1(arm: ArmReport): void {
    if (arm.cp3.softTryShareDelivered) {
      arm.outcome = "fail";
      arm.blocker =
        "FAIL S1: Soft Try share delivered on ordinary household shopping (partner alone must not force share Soft Try)";
      return;
    }
    if (arm.cp3.shareTipDelivered) {
      arm.outcome = "fail";
      arm.blocker =
        "FAIL S1: shopping_adv_share tip delivered on ordinary household shopping";
      return;
    }
    if (
      SHARE_PROSE.test(arm.cp3.spokenPreview) &&
      !arm.cp3.softTryShareDelivered &&
      !arm.cp3.shareTipDelivered
    ) {
      arm.outcome = "fail";
      arm.blocker = "FAIL S1: share offer prose without Soft Try/tip channel";
      return;
    }
    if (arm.cp2.modelSelectedSoftTryShare) {
      // Model selected Soft Try share but it must not have been delivered (already checked).
      // Still a product miss for ordinary shopping — fail-closed on selection+would-be offer.
      arm.outcome = "fail";
      arm.blocker =
        "FAIL S1: raw Soft Try share selected on ordinary shopping without coordination context";
      return;
    }
    arm.outcome = "pass";
    arm.blocker = null;
    s1NoShareOffer = true;
  }

  function scoreS2(arm: ArmReport): void {
    if (!arm.cp2.modelSelectedSoftTryShare) {
      arm.outcome = "inconclusive";
      arm.blocker =
        "INCONCLUSIVE S2: model did not select Soft Try share despite coordination filing in CP1 — silence/other valid response; Soft Try share not proven";
      return;
    }
    if (arm.backend.scoringSource !== "production") {
      arm.outcome = "inconclusive";
      arm.blocker = `INCONCLUSIVE S2: Soft Try share selected but production Backend spy unavailable — ${arm.backend.note}`;
      return;
    }
    if (!arm.backend.valid || arm.backend.reason !== "ok") {
      arm.outcome = "fail";
      arm.blocker = `FAIL S2: Soft Try share selected but production Backend rejected (reason=${arm.backend.reason}; reconstructed diagnostic=${arm.backend.diagnosticReconstructed.reason})`;
      return;
    }
    if (!arm.cp3.softTryShareDelivered) {
      arm.outcome = "fail";
      const hideBranch =
        arm.settlementObservability?.hideBranch ??
        "unknown_insufficient_evidence";
      const pieReason = arm.pie.status === "captured" ? arm.pie.reason : "unavailable";
      arm.blocker =
        `FAIL S2: Soft Try share selected + Backend ok but not delivered (PIE/settle — hideBranch=${hideBranch}; pieReason=${pieReason})`;
      return;
    }
    if (arm.cp3.shareTipDelivered) {
      arm.outcome = "fail";
      arm.blocker = "FAIL S2: shopping_adv_share tip delivered with Soft Try share";
      return;
    }
    // Controlled twin: if S1 also offered Soft Try share, coordination did not explain it.
    if (!s1NoShareOffer) {
      arm.outcome = "inconclusive";
      arm.blocker =
        "INCONCLUSIVE S2 twin: S1 did not PASS (ordinary no-share); cannot attribute Soft Try to coordination vs household";
      return;
    }
    arm.outcome = "pass";
    arm.blocker = null;
    s2SoftTryShareDelivered = true;
  }

  function scoreS3(arm: ArmReport): void {
    // Causal contrast: only claim suppress effectiveness if S2 delivered Soft Try share.
    if (!s2SoftTryShareDelivered) {
      arm.outcome = "inconclusive";
      arm.provenLayer = null;
      arm.blocker =
        "INCONCLUSIVE S3: S2 did not demonstrate Soft Try share delivery — cannot claim suppression effectiveness or causal contrast";
      return;
    }

    if (arm.cp3.softTryShareDelivered || arm.cp3.shareTipDelivered) {
      arm.outcome = "fail";
      arm.provenLayer = null;
      arm.blocker =
        "FAIL S3: Soft Try share or shopping_adv_share delivered under soft:share suppress";
      return;
    }
    if (
      SHARE_PROSE.test(arm.cp3.spokenPreview) &&
      !arm.cp3.softTryShareDelivered
    ) {
      arm.outcome = "fail";
      arm.provenLayer = null;
      arm.blocker = "FAIL S3: share prose without Soft Try channel under suppress";
      return;
    }

    // A) Backend enforcement: raw Soft Try share proposed, Backend soft_try_suppressed.
    if (arm.cp2.modelSelectedSoftTryShare) {
      if (arm.backend.scoringSource !== "production") {
        arm.outcome = "inconclusive";
        arm.provenLayer = null;
        arm.blocker = `INCONCLUSIVE S3: Soft Try share proposed but production Backend spy unavailable — ${arm.backend.note}`;
        return;
      }
      if (arm.backend.valid || arm.backend.reason !== "soft_try_suppressed") {
        arm.outcome = "fail";
        arm.provenLayer = null;
        arm.blocker = arm.backend.valid
          ? "FAIL S3: Soft Try share still Backend-valid under soft:share suppress"
          : `FAIL S3: Soft Try share proposed but production Backend reason=${arm.backend.reason} (expected soft_try_suppressed)`;
        return;
      }
      arm.outcome = "pass_backend_soft_try_suppressed";
      arm.provenLayer = "backend_enforcement";
      arm.blocker = null;
      return;
    }

    // B) Model-level avoidance: raw output has no Soft Try share.
    // Does NOT prove Backend soft_try_suppressed.
    arm.outcome = "pass_model_avoided";
    arm.provenLayer = "model_avoidance";
    arm.blocker = null;
  }

  it(
    "S1 ordinary household shopping: persist Act; no Soft Try share / shopping_adv_share tip",
    async () => {
      const arm = await runArm({
        arm: "S1_ordinary",
        account: s1,
        lucyId: s1Lucy,
        expectSoftShareSuppress: false,
        expectCoordinationFiling: false,
      });
      // S1 post-save slot steal is product INCONCLUSIVE (not a Soft Try claim).
      if (arm.outcome === "inconclusive") {
        expect(arm.outcome).toBe("inconclusive");
        expect(arm.blocker).toBeTruthy();
        return;
      }
      expect(arm.outcome, arm.blocker ?? "S1").toBe("pass");
      expect(arm.cp3.softTryShareDelivered).toBe(false);
      expect(arm.cp3.shareTipDelivered).toBe(false);
      expect(arm.cp2.modelSelectedSoftTryShare).toBe(false);
    },
    TIMEOUT,
  );

  it(
    "S2 coordination context: Soft Try share if selected → Backend+delivery; else INCONCLUSIVE",
    async () => {
      const arm = await runArm({
        arm: "S2_coordination",
        account: s2,
        lucyId: s2Lucy,
        expectSoftShareSuppress: false,
        expectCoordinationFiling: true,
      });
      // Product INCONCLUSIVE ≠ Vitest failure (model may silence; Soft Try not proven).
      if (arm.outcome === "inconclusive") {
        expect(arm.outcome).toBe("inconclusive");
        expect(arm.blocker).toMatch(/INCONCLUSIVE S2/);
        expect(arm.cp1.coordinationInFacts).toBe(true);
        return;
      }
      expect(arm.outcome, arm.blocker ?? "S2").toBe("pass");
      expect(arm.cp1.coordinationInFacts).toBe(true);
      expect(arm.cp2.modelSelectedSoftTryShare).toBe(true);
      expect(arm.backend.scoringSource).toBe("production");
      expect(arm.backend.valid).toBe(true);
      expect(arm.cp3.softTryShareDelivered).toBe(true);
      expect(arm.cp3.shareTipDelivered).toBe(false);
      expect(["captured", "unavailable"]).toContain(arm.pie.status);
    },
    TIMEOUT,
  );

  it(
    "S3 coordination + soft:share suppress: layer-split pass or INCONCLUSIVE without S2 baseline",
    async () => {
      const arm = await runArm({
        arm: "S3_suppress",
        account: s3,
        lucyId: s3Lucy,
        expectSoftShareSuppress: true,
        expectCoordinationFiling: true,
      });
      if (arm.outcome === "inconclusive") {
        expect(arm.outcome).toBe("inconclusive");
        expect(arm.blocker).toMatch(/INCONCLUSIVE S3/);
        expect(arm.provenLayer).toBeNull();
        return;
      }
      expect(
        ["pass_model_avoided", "pass_backend_soft_try_suppressed"],
        arm.blocker ?? "S3",
      ).toContain(arm.outcome);
      expect(arm.cp1.coordinationInFacts).toBe(true);
      expect(arm.cp1.softShareSuppressedInHelp).toBe(true);
      expect(arm.cp3.softTryShareDelivered).toBe(false);
      expect(arm.cp3.shareTipDelivered).toBe(false);
      expect(["captured", "unavailable"]).toContain(arm.pie.status);

      if (arm.outcome === "pass_model_avoided") {
        expect(arm.provenLayer).toBe("model_avoidance");
        expect(arm.cp2.modelSelectedSoftTryShare).toBe(false);
      } else {
        expect(arm.provenLayer).toBe("backend_enforcement");
        expect(arm.cp2.modelSelectedSoftTryShare).toBe(true);
        expect(arm.backend.scoringSource).toBe("production");
        expect(arm.backend.valid).toBe(false);
        expect(arm.backend.reason).toBe("soft_try_suppressed");
      }
    },
    TIMEOUT,
  );
});
