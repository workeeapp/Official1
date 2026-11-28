/**
 * Prompt alignment P4 (offline): outcome over form. The prompt says what Lucy
 * must achieve, not a fixed sentence or a fixed-size answer. The server-side
 * failure reply for a too-fast repeat (SUB_HOURLY_REFUSAL) is unchanged —
 * it is the apply-failure override, covered by chat.test.ts.
 *
 * Discovery recipe SoT = capability registry (assembled via buildLucyInstructions),
 * not duplicated LLM.config §6 bullets (Track A Slice B).
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { buildDefaultEvalFixtures } from "../src/eval/eval-prompt-source.js";
import { buildLucyInstructions } from "../src/services/chat.service.js";
import { formatMemberCapabilityPromptRule } from "../src/services/capabilities.registry.js";

const config = (
  JSON.parse(
    readFileSync(resolve(process.cwd(), "..", "LLM.config.json"), "utf8"),
  ) as { systemMessage: string[] }
).systemMessage.join("\n");
const chat = readFileSync(
  resolve(process.cwd(), "src/services/chat.service.ts"),
  "utf8",
);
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

describe("P4: outcome over form", () => {
  it("capabilities: discovery-first via registry SoT, not an automatic full catalog", () => {
    expect(config).not.toContain(
      "When asked what you can do: full catalog in Hebrew",
    );
    // §6 points at the registry; does not restate the full recipe.
    expect(config).toContain("session CAPABILITIES ASK block");
    expect(config).not.toContain(
      "• Default reply shape (VALUE DISCOVERY): short Hebrew, 2–3 concrete everyday examples",
    );
    const rule = formatMemberCapabilityPromptRule();
    expect(instructions).toContain(rule);
    expect(count(instructions, rule)).toBe(1);
    expect(instructions).toContain("DEFAULT = VALUE DISCOVERY");
    expect(instructions).toMatch(/2–3|2-3/);
    expect(instructions).toContain("Empty actions.");
    expect(instructions).toContain("FORBIDDEN on these asks: FULL catalog");
    expect(instructions).toContain("Only on that explicit full-list ask");
    expect(instructions).toContain(
      "if they already have filings/lists in EMPLOYEE_SAVED_DATA",
    );
  });

  it("too-fast repeat: no actions + the 5-minute minimum, no prescribed sentence", () => {
    expect(chat).not.toContain(
      "answer «אי אפשר לקבוע חזרה כל פחות מ־5 דקות",
    );
    expect(chat).toContain(
      "→ no actions; answer that a repeat can be at most every 5 minutes (never in seconds) and offer every 5 minutes",
    );
  });

  it("calendar repeat without a time: ask for the time, reminders empty", () => {
    expect(chat).not.toContain("ask באיזו שעה? with reminders empty");
    expect(chat).toContain(
      "missing → ask for the time, with reminders empty.",
    );
  });
});
