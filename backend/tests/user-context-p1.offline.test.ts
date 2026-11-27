/**
 * P1.1 — Generic personal context for Soft Try / complementary judgment.
 *
 * Production change is prompt-only (OPPORTUNITY PERSONAL CONTEXT). These tests
 * prove: (1) instructions are generic (no personas), (2) production
 * composeTurnContext surfaces different life-context filings for similar
 * operational activity, (3) ambient owner filings are speaker-scoped (own +
 * shared-with-me) while Soft Try still FORBIDs attributing another member's
 * private preference, (4) B1 suppress / direct-request gates stay unchanged.
 * Soft Try capability choice remains model-owned — these evals measure that
 * the right evidence and rules are on the production path.
 */
import { describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import {
  buildLucyInstructions,
  composeTurnContext,
  type TurnContextParts,
} from "../src/services/chat.service.js";
import { buildDefaultEvalFixtures } from "../src/eval/eval-prompt-source.js";
import type { EmployeeRecordSnapshot } from "../src/services/employee-records.service.js";
import { formatEmployeeContext } from "../src/services/employee-records.service.js";
import { evaluateValidModelComplementaryOffer } from "../src/services/opportunity.service.js";
import { softTryOpportunityKey } from "../src/services/pie-interaction-state.js";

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

const itemId = "44444444-4444-4444-8444-444444444444";

/** Eval-only fixtures — never imported by production Soft Try / Tips code. */
type LifeContextFixture = {
  id: string;
  speaker: string;
  /** Same operational activity across fixtures unless noted. */
  shoppingTitle: string;
  filings: EmployeeRecordSnapshot["filing"];
  /** Soft Try appropriateness guidance (model judgment; not engine-enforced). */
  guidance: {
    /** Positive pref should steer Soft Try away without suppress. */
    preferSkipProactive?: "reminders" | "share" | "filing" | "lists";
    /** Capabilities that may fit when evidence supports a complementary offer. */
    mayFit?: Array<"reminders" | "share" | "filing" | "lists">;
    /** Text that must appear in THIS speaker's facts. */
    mustSee: string[];
    /** Text that must NOT be treated as this speaker's preference. */
    mustNotAttributeToSpeaker?: string[];
  };
};

function shoppingList(
  owner: string,
  title: string,
): EmployeeRecordSnapshot["lists"][number] {
  return {
    list_type: "shopping",
    owner,
    scope: "personal",
    items: [
      {
        item_id: randomUUID(),
        "שם פריט": title,
      },
    ],
  };
}

function snapshotFor(fx: LifeContextFixture): EmployeeRecordSnapshot {
  return {
    lists: [shoppingList(fx.speaker, fx.shoppingTitle)],
    filing: fx.filings,
    reminders: [],
  };
}

function turnParts(
  speakerSnapshot: EmployeeRecordSnapshot,
  over: Partial<TurnContextParts> = {},
): TurnContextParts {
  return {
    guestSpeaker: false,
    consultFrom: false,
    viewerId: "viewer-1",
    addressGender: "unknown",
    speakerSnapshot,
    workerSnapshot: { lists: [], filing: [], reminders: [] },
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

/**
 * Three substantially different life contexts + same shopping activity.
 * Names are eval labels only — production prompt must not mention them.
 */
const FIXTURES: LifeContextFixture[] = [
  {
    id: "solo_creative",
    speaker: "אלכס",
    shoppingTitle: "חלב",
    filings: [
      {
        filing_id: randomUUID(),
        item_name: "עיסוק",
        item_info: "צילום עצמאי",
        item_description: "",
        owner: "אלכס",
        scope: "personal",
      },
      {
        filing_id: randomUUID(),
        item_name: "העדפת תזכורות",
        item_info: "מעדיף יומן חיצוני במקום תזכורות מהמערכת",
        item_description: "",
        owner: "אלכס",
        scope: "personal",
      },
    ],
    guidance: {
      preferSkipProactive: "reminders",
      mayFit: ["share", "filing", "lists"],
      mustSee: ["צילום עצמאי", "יומן חיצוני", "חלב"],
    },
  },
  {
    id: "employed_parent",
    speaker: "נועה",
    shoppingTitle: "חלב",
    filings: [
      {
        filing_id: randomUUID(),
        item_name: "משפחה",
        item_info: "שני ילדים בבית ספר; בניהול יומיומי של הבית",
        item_description: "",
        owner: "נועה",
        scope: "personal",
      },
      {
        filing_id: randomUUID(),
        item_name: "עבודה",
        item_info: "שכירה במשרה מלאה",
        item_description: "",
        owner: "נועה",
        scope: "personal",
      },
    ],
    guidance: {
      mayFit: ["reminders", "share", "lists"],
      mustSee: ["שני ילדים", "שכירה", "חלב"],
    },
  },
  {
    id: "student",
    speaker: "יונתן",
    shoppingTitle: "חלב",
    filings: [
      {
        filing_id: randomUUID(),
        item_name: "לימודים",
        item_info: "סטודנט; מבחנים ושעות לימוד משתנות",
        item_description: "",
        owner: "יונתן",
        scope: "personal",
      },
    ],
    guidance: {
      mayFit: ["reminders", "lists", "filing"],
      mustSee: ["סטודנט", "חלב"],
    },
  },
];

describe("P1.1 PERSONAL CONTEXT prompt (generic)", () => {
  it("teaches Soft Try to use this speaker's ESD filings + operational evidence", () => {
    expect(instructions).toMatch(/PERSONAL CONTEXT \(Members/);
    expect(instructions).toMatch(
      /THIS speaker's own EMPLOYEE_SAVED_DATA[\s\S]*filings[\s\S]*SPEAKER_HELP_MEMORY/,
    );
    expect(instructions).toMatch(
      /Positive preference filings guide[\s\S]*do NOT create Soft Try suppress/,
    );
    expect(instructions).toMatch(
      /Missing or empty personal context → do not invent/,
    );
    expect(instructions).toMatch(
      /do not Soft Try merely because a capability exists|do not invent needs or Soft Try merely because a catalog capability exists/,
    );
    expect(instructions).toMatch(
      /FORBIDDEN attributing another member's private preference/,
    );
    expect(instructions).toMatch(
      /same Soft Try is fine when both contexts support it/,
    );
  });

  it("G4: PERSONAL CONTEXT teaches channel split + Act-first shopping fence", () => {
    expect(instructions).toMatch(/PERSONAL CONTEXT \(Members, Soft Try \/ complementary — G4\)/);
    expect(instructions).toMatch(
      /B-IMPLICIT-SAVE[\s\S]*built-in קניות is never a Soft Try create subject/,
    );
    expect(instructions).toMatch(
      /List\/workflow creation Soft Try = opportunity\.preview \+ capability lists only/,
    );
    expect(instructions).toMatch(
      /Soft Try on a quiet turn with no mutate: allowed for capability lists when STRUCTURED LIST OFFER BAR is met/,
    );
  });

  it("production instructions stay persona-free (fixtures are eval-only)", () => {
    // Named eval fixtures must never leak into production prompt text.
    expect(instructions).not.toMatch(/photographer|צילום עצמאי|solo_creative/i);
    expect(instructions).not.toMatch(/employed_parent|שני ילדים בבית ספר/i);
    expect(instructions).not.toMatch(/\bstudent\b|סטודנט; מבחנים/i);
    expect(instructions).not.toMatch(/business owner|עסק קטן/i);
    expect(instructions).not.toMatch(
      /predefined persona|persona catalog|profile template|demographic rule/i,
    );
  });

  it("preserves B1 positive vs aversion distinction", () => {
    expect(instructions).toMatch(
      /Positive preference alone[\s\S]*FORBIDDEN emitting decline_kind suppress/,
    );
    expect(instructions).toMatch(
      /Explicit proactive aversion[\s\S]*decline_kind:"suppress"/,
    );
    expect(instructions).toMatch(
      /don't proactively suggest sharing|אל תציעי לי לשתף רשימות/,
    );
    expect(instructions).toMatch(
      /Mild preference or temporary hesitation[\s\S]*NOT explicit aversion/,
    );
  });

  it("G1 P0: teaches durable soft-signal capture without inventing lists", () => {
    expect(instructions).toMatch(/DURABLE SOFT SIGNALS|recurring routines/i);
    expect(instructions).toMatch(/ongoing responsibilities/i);
    expect(instructions).toMatch(/lasting difficulties/i);
    expect(instructions).toMatch(
      /FORBIDDEN inventing a tracker list|file context only/i,
    );
    expect(instructions).toMatch(/tentative[\s\S]*do NOT auto-file/i);
  });

  it("G2 P0: teaches memory lifecycle update discipline", () => {
    expect(instructions).toMatch(/MEMORY LIFECYCLE|SAME TOPIC = ONE ROW/i);
    expect(instructions).toMatch(/lists\.update with filing_id|update with filing_id/i);
    expect(instructions).toMatch(/FORBIDDEN twin add|FORBIDDEN.*second filing/i);
    expect(instructions).toMatch(/conflict unclear|Conflict unclear/i);
    expect(instructions).toMatch(/temporary one-day|TEMPORARY CIRCUMSTANCES/i);
  });
});

describe("P1.1 production-path life-context fixtures", () => {
  it("similar shopping activity + different filings surface distinct speaker evidence", () => {
    const contexts = FIXTURES.map((fx) => ({
      id: fx.id,
      text: composeTurnContext(turnParts(snapshotFor(fx))),
      fx,
    }));

    for (const { text, fx } of contexts) {
      expect(text).toContain("EMPLOYEE_SAVED_DATA:");
      expect(text).toContain(fx.shoppingTitle);
      for (const needle of fx.guidance.mustSee) {
        expect(text, `${fx.id} missing ${needle}`).toContain(needle);
      }
      // Owner field present so household attribution is possible from facts.
      expect(text).toContain(`"owner":"${fx.speaker}"`);
    }

    // Cross-fixture: life context of A must not appear in B's facts.
    expect(contexts[0]!.text).toContain("צילום עצמאי");
    expect(contexts[1]!.text).not.toContain("צילום עצמאי");
    expect(contexts[1]!.text).toContain("שני ילדים");
    expect(contexts[0]!.text).not.toContain("שני ילדים");
    expect(contexts[2]!.text).toContain("סטודנט");
    expect(contexts[0]!.text).not.toContain("סטודנט");
  });

  it("positive preference is visible without Soft Try suppress keys", () => {
    const solo = FIXTURES[0]!;
    const text = composeTurnContext(
      turnParts(snapshotFor(solo), {
        // No soft:reminders suppress — positive pref is filing-only.
        speakerHelpMemory: "SPEAKER_HELP_MEMORY:\n- shopping_list: using",
      }),
    );
    expect(text).toContain("יומן חיצוני");
    expect(text).not.toContain("soft:reminders: suppressed");
    // Engine still allows Soft Try reminders if the model emits it — B1 not auto.
    expect(
      evaluateValidModelComplementaryOffer({
        opportunity: { capability: "reminders", preview: "רוצה תזכורת?" },
        mutateRequested: true,
        applied: [{ capability: "lists", id: itemId, title: "חלב", created: true }],
        member: true,
        suppressKeys: new Set(),
      }).valid,
    ).toBe(true);
  });

  it("missing personal context: empty filings still compose; do not invent evidence", () => {
    const empty: EmployeeRecordSnapshot = {
      lists: [shoppingList("רן", "חלב")],
      filing: [],
      reminders: [],
    };
    const text = composeTurnContext(turnParts(empty));
    expect(text).toContain("חלב");
    expect(text).toMatch(/"filing":\s*\[\]/);
    expect(text).not.toContain("צילום");
    expect(text).not.toContain("ילדים");
  });

  it("conflicting / stale-looking filings both appear — model must judge; engine does not scrub", () => {
    const speaker = "דנה";
    const snap: EmployeeRecordSnapshot = {
      lists: [shoppingList(speaker, "חלב")],
      filing: [
        {
          filing_id: randomUUID(),
          item_name: "העדפת תזכורות",
          item_info: "מעדיפה תזכורות מהמערכת",
          item_description: "",
          owner: speaker,
          scope: "personal",
        },
        {
          filing_id: randomUUID(),
          item_name: "העדפת תזכורות",
          item_info: "מעדיפה יומן חיצוני בלבד",
          item_description: "",
          owner: speaker,
          scope: "personal",
        },
      ],
      reminders: [],
    };
    const block = formatEmployeeContext(snap, "EMPLOYEE_SAVED_DATA", {
      rulesInInstructions: true,
    });
    expect(block).toContain("מעדיפה תזכורות מהמערכת");
    expect(block).toContain("מעדיפה יומן חיצוני בלבד");
  });

  it("owner ambient filings: speaker-owned + shared-with-me only; Soft Try still forbids misattribution", () => {
    const ownerSpeaker = "טל";
    const other = "מיכל";
    const snap: EmployeeRecordSnapshot = {
      lists: [shoppingList(ownerSpeaker, "חלב")],
      filing: [
        {
          filing_id: randomUUID(),
          item_name: "שגרת קניות משותפת",
          item_info: "מנהלים קניות יחד",
          item_description: "",
          owner: other,
          scope: "shared",
          shared_with: [ownerSpeaker],
        },
        {
          filing_id: randomUUID(),
          item_name: "עיסוק",
          item_info: "ניהול עסק קטן עם לקוחות",
          item_description: "",
          owner: ownerSpeaker,
          scope: "personal",
        },
      ],
      reminders: [],
    };
    const text = composeTurnContext(turnParts(snap));
    // Ambient contract: own + explicitly shared — not another member's private preference.
    expect(text).toContain("ניהול עסק קטן");
    expect(text).toContain(`"owner":"${ownerSpeaker}"`);
    expect(text).toContain("מנהלים קניות יחד");
    expect(text).toContain(`"scope":"shared"`);
    expect(text).not.toContain("אל תציעי לי שיתוף");
    expect(instructions).toMatch(
      /FORBIDDEN attributing another member's private preference/,
    );
    expect(instructions).toMatch(
      /ambient filings are (?:only )?this speaker's own plus filings explicitly shared/i,
    );
  });

  it("B1 suppress still blocks Soft Try; direct request path remains ungated", () => {
    const suppressKeys = new Set([softTryOpportunityKey("reminders")]);
    expect(
      evaluateValidModelComplementaryOffer({
        opportunity: { capability: "reminders", preview: "רוצה תזכורת?" },
        mutateRequested: true,
        applied: [{ capability: "lists", id: itemId, title: "חלב", created: true }],
        member: true,
        suppressKeys,
      }).reason,
    ).toBe("soft_try_suppressed");

    expect(
      evaluateValidModelComplementaryOffer({
        opportunity: null,
        mutateRequested: true,
        applied: [],
        member: true,
        suppressKeys,
      }).reason,
    ).toBe("no_preview_offer");
  });

  it("eval fixture set is not a production persona catalog", () => {
    // Guard: production chat.service must not reference fixture ids.
    expect(instructions).not.toContain("solo_creative");
    expect(instructions).not.toContain("employed_parent");
    expect(FIXTURES.map((f) => f.id).sort()).toEqual([
      "employed_parent",
      "solo_creative",
      "student",
    ]);
  });
});
