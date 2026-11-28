/**
 * Soft Try SoT — CHANNEL SPLIT / G4 complementary recipe has one authoritative
 * copy (SOFT_TRY_OPPORTUNITY_RULE). LLM.config Stage D / STRUCTURED LIST HOW /
 * soft-signal lines point at that session OPPORTUNITY block (Track A Soft Try SoT).
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { buildDefaultEvalFixtures } from "../src/eval/eval-prompt-source.js";
import {
  buildLucyInstructions,
  SOFT_TRY_OPPORTUNITY_RULE,
} from "../src/services/chat.service.js";

const config = (
  JSON.parse(
    readFileSync(resolve(process.cwd(), "..", "LLM.config.json"), "utf8"),
  ) as { systemMessage: string[] }
).systemMessage.join("\n");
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
const count = (text: string, needle: string) => text.split(needle).length - 1;

describe("Soft Try SoT: one authoritative OPPORTUNITY recipe", () => {
  it("assembles the Soft Try OPPORTUNITY block exactly once", () => {
    expect(SOFT_TRY_OPPORTUNITY_RULE.length).toBeGreaterThan(2000);
    expect(SOFT_TRY_OPPORTUNITY_RULE).toContain("CHANNEL SPLIT (critical)");
    expect(SOFT_TRY_OPPORTUNITY_RULE).toContain(
      "PERSONAL CONTEXT (Members, Soft Try / complementary — G4)",
    );
    expect(count(instructions, SOFT_TRY_OPPORTUNITY_RULE)).toBe(1);
    expect(count(instructions, "OPPORTUNITY (Members only)")).toBe(1);
    expect(count(instructions, "CHANNEL SPLIT (critical)")).toBe(1);
    expect(
      count(
        instructions,
        "PERSONAL CONTEXT (Members, Soft Try / complementary — G4)",
      ),
    ).toBe(1);
  });

  it("preserves Soft Try behavioral contract in the SoT block", () => {
    expect(instructions).toContain("silence is the default");
    expect(instructions).toMatch(
      /complementary Soft Try is NEVER written in response/i,
    );
    expect(instructions).toContain("Soft Try DECLINE");
    expect(instructions).toContain("CAPABILITY PREFERENCE");
    expect(instructions).toContain("decline_kind");
    expect(instructions).toMatch(/B-IMPLICIT-SAVE/);
  });

  it("LLM.config points at session OPPORTUNITY instead of restating the Soft Try recipe", () => {
    expect(config).toContain("session OPPORTUNITY Soft Try");
    expect(config).not.toContain(
      "• HOW (G4 Soft Try channel): ONE short Hebrew Soft Try — set metadata.opportunity.preview",
    );
    expect(config).not.toContain(
      "Keep that preview OUT of response/responses. Optional illustration only inside the preview",
    );
    // STRUCTURED LIST OFFER domain specifics remain (not Soft Try channel SoT).
    expect(config).toContain("STRUCTURED LIST OFFER specifics only");
    expect(config).toContain("«למשל:»");
    expect(config).toContain("ON APPROVAL");
    // File must not restate the critical CHANNEL SPLIT heading (SoT only).
    expect(config).not.toContain("CHANNEL SPLIT (critical)");
  });
});
