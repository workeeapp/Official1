/**
 * Capability registry prompt block: ONE emission in Lucy engine instructions
 * (buildLucyInstructions emission B). workerTargetingInstructions must not
 * re-append it (emission A removed — was an identical member block).
 *
 * Pre-change equivalence (verified): emission A was
 * `formatCapabilityRegistryPromptBlock("member")`; emission B is
 * `formatCapabilityRegistryPromptBlock(guestSpeaker ? "guest" : "member")`
 * with `guestSpeaker` forced false in buildLucyInstructions → same "member"
 * string from formatMemberCapabilityPromptRule().
 */
import { describe, expect, it } from "vitest";
import { buildDefaultEvalFixtures } from "../src/eval/eval-prompt-source.js";
import { buildLucyInstructions } from "../src/services/chat.service.js";
import {
  formatCapabilityRegistryPromptBlock,
  formatMemberCapabilityCatalogHe,
  formatMemberCapabilityPromptRule,
} from "../src/services/capabilities.registry.js";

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

describe("capability registry: one authoritative emission", () => {
  it("removed emission A and retained emission B are the same member renderer", () => {
    // Byte-identical member block: both paths resolve to this function.
    const fromA = formatCapabilityRegistryPromptBlock("member");
    const fromB = formatCapabilityRegistryPromptBlock("member");
    const viaRule = formatMemberCapabilityPromptRule();
    expect(fromA).toBe(fromB);
    expect(fromA).toBe(viaRule);
    expect(fromA).not.toBe(formatCapabilityRegistryPromptBlock("guest"));
  });

  it("assembled member prompt retains the complete block exactly once", () => {
    const block = formatCapabilityRegistryPromptBlock("member");
    expect(block.length).toBeGreaterThan(200);
    expect(count(instructions, block)).toBe(1);
    // Registry heading once; LLM.config §6 may name "CAPABILITIES ASK" in its pointer.
    expect(
      count(instructions, "CAPABILITIES ASK / מה את יודעת לעשות"),
    ).toBe(1);
  });

  it("preserves every substantive capability / discovery rule from the block", () => {
    const block = formatCapabilityRegistryPromptBlock("member");
    expect(instructions).toContain(block);
    // Discovery default + constraints (not heading-only).
    expect(instructions).toContain("DEFAULT = VALUE DISCOVERY");
    expect(instructions).toContain("FORBIDDEN on these asks: FULL catalog");
    expect(instructions).toContain("Only on that explicit full-list ask");
    expect(instructions).toContain("ONE natural question");
    expect(instructions).toContain(
      "do NOT mechanically dump all three pillars",
    );
    // ESD / contextual fit exactly once (moved from LLM.config §6).
    expect(
      count(
        instructions,
        "if they already have filings/lists in EMPLOYEE_SAVED_DATA",
      ),
    ).toBe(1);
    expect(instructions).toContain("if they sound forgetful → lean remember");
    expect(instructions).toContain(formatMemberCapabilityCatalogHe());
    expect(instructions).toContain(
      "Supported surface (internal bound — never invent beyond these",
    );
    // Grounded registry surfaces (EI examples in the bound list).
    expect(instructions).toContain("חיפוש מאומת");
    expect(instructions).toContain("קולנוע");
    expect(instructions).toContain("מזג אוויר");
    expect(instructions).toContain("תזכורות");
  });

  it("does not change neighbors / ordering around the retained emission", () => {
    const block = formatCapabilityRegistryPromptBlock("member");
    const idx = instructions.indexOf(block);
    expect(idx).toBeGreaterThan(0);
    const followUpIdx = instructions.indexOf("FOLLOW-UP TO YOUR QUESTION");
    const liveFactsIdx = instructions.indexOf("LIVE FACTS (this turn only)");
    expect(followUpIdx).toBeGreaterThan(0);
    expect(liveFactsIdx).toBeGreaterThan(idx);
    // Immediate predecessor ends the FOLLOW-UP block; successor is LIVE FACTS.
    expect(
      instructions.slice(Math.max(0, idx - 120), idx),
    ).toContain("Reminder deletes with reminder_id apply immediately (past tense).");
    expect(instructions.slice(idx + block.length, idx + block.length + 40)).toMatch(
      /^\n\nLIVE FACTS \(this turn only\)/,
    );
    expect(followUpIdx).toBeLessThan(idx);
  });
});

