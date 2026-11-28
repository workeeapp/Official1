/**
 * S2 — Model-led complementary Soft Try ownership in runtime OPPORTUNITY.
 * Pins prompt behavior only (no Prisma / OpenAI / LIVE).
 */
import { describe, expect, it } from "vitest";
import { buildDefaultEvalFixtures } from "../src/eval/eval-prompt-source.js";
import { buildLucyInstructions } from "../src/services/chat.service.js";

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

describe("S2 OPPORTUNITY complementary ownership", () => {
  it("keeps silence as default and allows choosing nothing", () => {
    expect(instructions).toContain("OPPORTUNITY (Members only)");
    expect(instructions).toMatch(/silence is the default/);
    expect(instructions).toMatch(
      /not every act needs a follow-up offer|no quota and no duty to promote/,
    );
  });

  it("owns post-mutate complementary via opportunity + SPEAKER_HELP_MEMORY", () => {
    expect(instructions).toMatch(
      /After a mutate you emit THIS turn:.*SPEAKER_HELP_MEMORY/s,
    );
    expect(instructions).toMatch(
      /metadata\.opportunity\.preview.*capability lists\|reminders\|filing\|share/s,
    );
    expect(instructions).toMatch(/otherwise opportunity null/);
  });

  it("splits response answer vs opportunity.preview (no complementary in response)", () => {
    expect(instructions).toContain("CHANNEL SPLIT");
    expect(instructions).toMatch(
      /complementary Soft Try is NEVER written in response/i,
    );
    expect(instructions).toMatch(
      /FORBIDDEN: putting «רוצה לשתף…»[\s\S]*in response or responses/,
    );
    expect(instructions).toMatch(/opportunity\.preview only/);
  });

  it("forbids re-offer of using / suppressed / RECENT_OFFERS", () => {
    expect(instructions).toContain(
      "FORBIDDEN re-offering what SPEAKER_HELP_MEMORY marks using / tip:…: suppressed / soft:{capability}: suppressed",
    );
    expect(instructions).toContain("RECENT_OFFERS");
    expect(instructions).toMatch(
      /soft:\{capability\}: suppressed = do not proactively Soft Try/,
    );
    expect(instructions).toMatch(
      /direct user request for that capability is still handled normally/,
    );
  });

  it("A3: Soft Try decline_kind once|defer|suppress in OPPORTUNITY", () => {
    expect(instructions).toMatch(/Soft Try DECLINE/);
    expect(instructions).toMatch(/decline_kind/);
    expect(instructions).toMatch(/once = ordinary/);
    expect(instructions).toMatch(/defer = «לא עכשיו»/);
    expect(instructions).toMatch(/suppress = «אל תציעי לי את זה שוב»/);
    expect(instructions).toMatch(
      /Never combine preview\|accept\|decline_kind\|lift/,
    );
  });

  it("B1: durable preference vs Soft Try suppress vs lift in OPPORTUNITY", () => {
    expect(instructions).toMatch(/CAPABILITY PREFERENCE/);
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
    expect(instructions).toMatch(
      /Changed mind \/ preference reversal[\s\S]*lift:true/,
    );
    expect(instructions).toMatch(
      /Ordinary «לא תודה» stays once — never invent a durable filing\/suppress/,
    );
  });

  it("P1.1: PERSONAL CONTEXT uses ESD filings generically (no personas)", () => {
    expect(instructions).toMatch(/PERSONAL CONTEXT \(Members/);
    expect(instructions).toMatch(
      /Positive preference filings guide[\s\S]*do NOT create Soft Try suppress/,
    );
    expect(instructions).toMatch(/do not invent/);
    expect(instructions).not.toMatch(/photographer|employed_parent|persona catalog/i);
  });

  it("H1b: tip ladder is model-selected via metadata.tips (not Soft Try / not engine fallback)", () => {
    expect(instructions).toMatch(/Tip ladder \(H1b\)/);
    expect(instructions).toMatch(/metadata\.tips/);
    expect(instructions).toMatch(/engine never invents a tip/);
    expect(instructions).not.toMatch(
      /AVAILABLE_TIPS \/ tip ladder are system fallback only/,
    );
  });

  it("keeps quiet Soft Try without mutate", () => {
    expect(instructions).toMatch(
      /Soft Try on a quiet turn with no mutate: allowed for capability lists/,
    );
  });

  it("does not invent a separate Initial vs Ongoing onboarding engine in prompt", () => {
    expect(instructions).toMatch(
      /Same contextual judgment for first discovery and ongoing use/,
    );
    expect(instructions).not.toMatch(/INITIAL_ONBOARDING_PROFILE|ONGOING_ONBOARDING_STATE/);
  });
});
