/**
 * P1.2 — Expose InitiativePreference effective mode to model turn context.
 *
 * Production: loadInitiativePreference → formatInitiativePreferenceContext →
 * composeTurnContext (SPEAKER_INITIATIVE). PIE still owns Quiet/cadence.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  buildLucyInstructions,
  composeTurnContext,
  type TurnContextParts,
} from "../src/services/chat.service.js";
import { buildDefaultEvalFixtures } from "../src/eval/eval-prompt-source.js";
import type { EmployeeRecordSnapshot } from "../src/services/employee-records.service.js";
import {
  formatInitiativePreferenceContext,
  loadInitiativePreference,
  setInitiativePreference,
  type InitiativePreferenceMode,
} from "../src/services/pie-interaction-state.js";
import { evaluateValidModelComplementaryOffer } from "../src/services/opportunity.service.js";
import { decidePieArbitration } from "../src/services/pie-arbitration.js";

const prefFindUnique = vi.hoisted(() => vi.fn());
const prefUpsert = vi.hoisted(() => vi.fn());

vi.mock("../src/database/prisma.js", () => ({
  prisma: {
    initiativePreference: {
      findUnique: prefFindUnique,
      upsert: prefUpsert,
    },
    interactionOpportunity: {
      findMany: vi.fn(async () => []),
      updateMany: vi.fn(),
    },
  },
}));

const { employees, worker } = buildDefaultEvalFixtures("טל", {
  includeMichal: false,
});
const instructions = buildLucyInstructions({
  digital: worker,
  employees,
  speaker: "טל",
  speakerIsOwner: true,
  guestSpeaker: false,
  pendingInvite: null,
  consultFrom: "",
});

const emptySnap: EmployeeRecordSnapshot = {
  lists: [],
  filing: [],
  reminders: [],
};

function parts(over: Partial<TurnContextParts> = {}): TurnContextParts {
  return {
    guestSpeaker: false,
    consultFrom: false,
    viewerId: "viewer-1",
    addressGender: "male",
    speakerSnapshot: emptySnap,
    workerSnapshot: emptySnap,
    speakerContacts: [],
    contactBookShare: null,
    teamSchedules: [],
    recentOutbound: [],
    openJobs: [],
    activeMissionsBlock: "",
    lastNumberedDump: [],
    pendingAttachments: [],
    pendingLocation: null,
    lastLiveLocation: null,
    pendingInvite: null,
    tipsContext: "",
    ...over,
  };
}

const scope = {
  userId: "11111111-1111-4111-8111-111111111111",
  employeeId: "22222222-2222-4222-8222-222222222222",
  digitalEmployeeId: "33333333-3333-4333-8333-333333333333",
};

describe("P1.2 formatInitiativePreferenceContext", () => {
  it.each(["quiet", "balanced", "proactive"] as const)(
    "emits effective mode %s",
    (mode: InitiativePreferenceMode) => {
      const block = formatInitiativePreferenceContext({ mode });
      expect(block).toBe(`SPEAKER_INITIATIVE:\nmode: ${mode}`);
    },
  );

  it("missing / invalid preference falls back to balanced (existing default)", () => {
    expect(formatInitiativePreferenceContext(null)).toBe(
      "SPEAKER_INITIATIVE:\nmode: balanced",
    );
    expect(formatInitiativePreferenceContext(undefined)).toBe(
      "SPEAKER_INITIATIVE:\nmode: balanced",
    );
    expect(
      formatInitiativePreferenceContext({
        mode: "loud" as InitiativePreferenceMode,
      }),
    ).toBe("SPEAKER_INITIATIVE:\nmode: balanced");
  });
});

describe("P1.2 composeTurnContext injects SPEAKER_INITIATIVE", () => {
  it("places initiative after SPEAKER_ADDRESS and before EMPLOYEE_SAVED_DATA", () => {
    const text = composeTurnContext(
      parts({
        speakerInitiative: formatInitiativePreferenceContext({ mode: "quiet" }),
        speakerSnapshot: {
          lists: [
            {
              list_type: "shopping",
              owner: "טל",
              scope: "personal",
              items: [{ item_id: "1", "שם פריט": "חלב" }],
            },
          ],
          filing: [],
        },
      }),
    );
    const addressAt = text.indexOf("gender: male");
    const initAt = text.indexOf("SPEAKER_INITIATIVE:");
    const esdAt = text.indexOf("EMPLOYEE_SAVED_DATA:");
    expect(addressAt).toBeGreaterThanOrEqual(0);
    expect(initAt).toBeGreaterThan(addressAt);
    expect(esdAt).toBeGreaterThan(initAt);
    expect(text).toContain("mode: quiet");
  });

  it.each(["quiet", "balanced", "proactive"] as const)(
    "correct effective mode %s reaches model context",
    (mode) => {
      const text = composeTurnContext(
        parts({
          speakerInitiative: formatInitiativePreferenceContext({ mode }),
        }),
      );
      expect(text).toContain("SPEAKER_INITIATIVE:");
      expect(text).toContain(`mode: ${mode}`);
      // Must not invent other modes in the same block.
      for (const other of ["quiet", "balanced", "proactive"] as const) {
        if (other === mode) continue;
        expect(text).not.toMatch(
          new RegExp(`SPEAKER_INITIATIVE:[\\s\\S]*mode: ${other}`),
        );
      }
    },
  );

  it("omits SPEAKER_INITIATIVE when not provided (guest/consult path)", () => {
    const text = composeTurnContext(parts({ speakerInitiative: "" }));
    expect(text).not.toContain("SPEAKER_INITIATIVE:");
  });
});

describe("P1.2 prompt: initiative as contextual evidence", () => {
  it("teaches model to use SPEAKER_INITIATIVE without duplicating PIE", () => {
    expect(instructions).toMatch(/SPEAKER_INITIATIVE/);
    expect(instructions).toMatch(/quiet\|balanced\|proactive/);
    expect(instructions).toMatch(
      /proactive is not a duty to Soft Try every turn/,
    );
    expect(instructions).toMatch(
      /quiet is not a reason to ignore a direct request/,
    );
    expect(instructions).toMatch(/do not invent a different mode/);
    expect(instructions).toMatch(
      /Timing\/cadence\/slots stay with the engine \(PIE\)/,
    );
  });
});

describe("P1.2 loadInitiativePreference + PIE unchanged", () => {
  beforeEach(() => {
    prefFindUnique.mockReset();
    prefUpsert.mockReset();
  });
  afterEach(() => vi.clearAllMocks());

  it("missing DB row → balanced default (safe)", async () => {
    prefFindUnique.mockResolvedValue(null);
    const pref = await loadInitiativePreference(scope);
    expect(pref).toEqual({ mode: "balanced", source: "default" });
    expect(formatInitiativePreferenceContext(pref)).toContain("mode: balanced");
  });

  it("persisted modes round-trip into context formatter", async () => {
    for (const mode of ["quiet", "balanced", "proactive"] as const) {
      prefFindUnique.mockResolvedValue({
        mode,
        source: "explicit_utterance",
      });
      const pref = await loadInitiativePreference(scope);
      expect(pref.mode).toBe(mode);
      expect(formatInitiativePreferenceContext(pref)).toBe(
        `SPEAKER_INITIATIVE:\nmode: ${mode}`,
      );
    }
  });

  it("PIE Quiet still comes from preferenceMode (enforcement unchanged)", () => {
    const quiet = decidePieArbitration({
      conversationId: "c1",
      inboundTurnCount: 1,
      inboundUserText: "היי",
      bubbles: [{ text: "שלום" }],
      reminderOfferEligible: false,
      tipCandidateAvailable: true,
      modelOpportunityAvailable: true,
      preferenceMode: "quiet",
    });
    expect(quiet.allowModelOpportunity).toBe(false);
    expect(quiet.reason).toMatch(/quiet|session_quiet|no_qualified/i);

    const balanced = decidePieArbitration({
      conversationId: "c2",
      inboundTurnCount: 1,
      inboundUserText: "היי",
      bubbles: [{ text: "שלום" }],
      reminderOfferEligible: false,
      tipCandidateAvailable: false,
      modelOpportunityAvailable: true,
      preferenceMode: "balanced",
    });
    // Balanced may allow Soft Try when no higher initiative wins.
    expect(balanced.allowModelOpportunity).toBe(true);
  });

  it("direct request Soft Try gate remains ungated by initiative mode", () => {
    // evaluateValid only gates Soft Try previews — null opportunity = direct request path.
    for (const _mode of ["quiet", "balanced", "proactive"] as const) {
      expect(
        evaluateValidModelComplementaryOffer({
          opportunity: null,
          mutateRequested: true,
          applied: [],
          member: true,
          suppressKeys: new Set(),
        }).reason,
      ).toBe("no_preview_offer");
    }
  });

  it("setInitiativePreference still upserts (persistence path unchanged)", async () => {
    prefUpsert.mockResolvedValue({});
    const result = await setInitiativePreference({
      scope,
      mode: "proactive",
      source: "explicit_utterance",
    });
    expect(result).toEqual({ mode: "proactive", source: "explicit_utterance" });
    expect(prefUpsert).toHaveBeenCalled();
  });
});
