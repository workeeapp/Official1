/**
 * H1a — compact SPEAKER_CAPABILITY_KNOWLEDGE (no tip picker / Soft Try / PIE changes).
 */
import { describe, expect, it } from "vitest";
import {
  estimateFactBlockTokens,
  formatSpeakerCapabilityKnowledge,
  formatSpeakerHelpMemory,
  softTryRelevantCapabilityIds,
  SPEAKER_CAPABILITY_KNOWLEDGE_MAX_LINES,
  USING_IDS_BY_OPPORTUNITY,
} from "../src/services/opportunity.service.js";
import { softTryOpportunityKey, tipOpportunityKey } from "../src/services/pie-interaction-state.js";
import { composeTurnContext, type TurnContextParts } from "../src/services/chat.service.js";
import type { EmployeeRecordSnapshot } from "../src/services/employee-records.service.js";

const snapshot = (name: string): EmployeeRecordSnapshot => ({
  lists: [
    {
      list_type: "custom",
      list_name: name,
      owner: "טל",
      scope: "personal",
      items: [],
    },
  ],
  filing: [],
});

function parts(over: Partial<TurnContextParts> = {}): TurnContextParts {
  return {
    guestSpeaker: false,
    consultFrom: false,
    viewerId: "viewer-1",
    addressGender: "male",
    speakerSnapshot: snapshot("רשימת-דובר"),
    workerSnapshot: snapshot("רשימת-לוסי"),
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

describe("H1a SPEAKER_CAPABILITY_KNOWLEDGE", () => {
  it("lists Soft Try–relevant caps as unfamiliar without duplicating HELP_MEMORY", () => {
    const ids = softTryRelevantCapabilityIds();
    expect(ids.length).toBeGreaterThan(0);
    expect(ids).toEqual(
      [...new Set(Object.values(USING_IDS_BY_OPPORTUNITY).flat())],
    );

    const block = formatSpeakerCapabilityKnowledge({
      familiarity: ids.map((capabilityId) => ({
        capabilityId,
        shown: false,
        tried: false,
        using: false,
      })),
    });
    expect(block.startsWith("SPEAKER_CAPABILITY_KNOWLEDGE")).toBe(true);
    expect(block).toContain("tried/using/suppress → SPEAKER_HELP_MEMORY");
    expect(block).toContain("- list_share: unfamiliar |");
    expect(block).toContain("- custom_list: unfamiliar |");
    expect(block).not.toMatch(/shopping_basic_|AVAILABLE_TIPS|tip:/);
    expect(block.split("\n").length - 1).toBeLessThanOrEqual(
      SPEAKER_CAPABILITY_KNOWLEDGE_MAX_LINES,
    );
  });

  it("preserves shown ≠ tried ≠ using (omits tried/using; keeps shown)", () => {
    const block = formatSpeakerCapabilityKnowledge({
      familiarity: [
        {
          capabilityId: "list_share",
          shown: true,
          tried: false,
          using: false,
        },
        {
          capabilityId: "custom_list",
          shown: true,
          tried: true,
          using: false,
        },
        {
          capabilityId: "filing_store",
          shown: false,
          tried: true,
          using: true,
        },
        {
          capabilityId: "reminder_one_shot",
          shown: false,
          tried: false,
          using: false,
        },
      ],
    });
    expect(block).toContain("- list_share: shown |");
    expect(block).toContain("- reminder_one_shot: unfamiliar |");
    expect(block).not.toContain("custom_list");
    expect(block).not.toContain("filing_store");
    expect(block).not.toMatch(/: tried|: using/);
  });

  it("does not displace HELP_MEMORY suppress / tried / using", () => {
    const help = formatSpeakerHelpMemory({
      familiarity: [
        { capabilityId: "list_share", tried: true, using: false },
        { capabilityId: "shopping_list", tried: true, using: true },
      ],
      suppressKeys: [
        softTryOpportunityKey("share"),
        tipOpportunityKey("shopping_adv_share"),
      ],
    });
    const ck = formatSpeakerCapabilityKnowledge({
      familiarity: [
        {
          capabilityId: "list_share",
          shown: true,
          tried: true,
          using: false,
        },
        {
          capabilityId: "reminder_recurring",
          shown: false,
          tried: false,
          using: false,
        },
      ],
    });
    expect(help).toContain("- list_share: tried");
    expect(help).toContain("- shopping_list: using");
    expect(help).toContain("- soft:share: suppressed");
    expect(help).toContain("- tip:shopping_adv_share: suppressed");
    expect(ck).not.toContain("list_share");
    expect(ck).toContain("reminder_recurring");
    expect(ck).not.toContain("suppressed");
  });

  it("empty when every Soft Try–relevant cap is tried or using", () => {
    const familiarity = softTryRelevantCapabilityIds().map((capabilityId) => ({
      capabilityId,
      shown: true,
      tried: true,
      using: true,
    }));
    expect(formatSpeakerCapabilityKnowledge({ familiarity })).toBe("");
  });

  it("token budget: full unfamiliar Soft Try set stays ≤200 estimated tokens", () => {
    const block = formatSpeakerCapabilityKnowledge({
      familiarity: softTryRelevantCapabilityIds().map((capabilityId) => ({
        capabilityId,
        shown: false,
        tried: false,
        using: false,
      })),
    });
    const tokens = estimateFactBlockTokens(block);
    expect(tokens).toBeGreaterThan(0);
    expect(tokens).toBeLessThanOrEqual(200);
    // Preferred band for this worst Soft Try–relevant set.
    expect(tokens).toBeLessThanOrEqual(150);
  });

  it("composeTurnContext places CK after HELP_MEMORY and before RECENT_OFFERS", () => {
    const text = composeTurnContext(
      parts({
        tipsContext: "AVAILABLE_TIPS:\n- x",
        speakerHelpMemory: "SPEAKER_HELP_MEMORY:\n- list_share: tried",
        speakerCapabilityKnowledge:
          "SPEAKER_CAPABILITY_KNOWLEDGE (tried/using/suppress → SPEAKER_HELP_MEMORY):\n- reminder_one_shot: unfamiliar | one-shot reminder clocks",
        recentOffers: "RECENT_OFFERS:\n- offer_id: abc capability: lists",
      }),
    );
    const helpAt = text.indexOf("SPEAKER_HELP_MEMORY:");
    const ckAt = text.indexOf("SPEAKER_CAPABILITY_KNOWLEDGE");
    const offersAt = text.indexOf("RECENT_OFFERS:");
    expect(helpAt).toBeGreaterThanOrEqual(0);
    expect(ckAt).toBeGreaterThan(helpAt);
    expect(offersAt).toBeGreaterThan(ckAt);
  });

  it("omits CK when empty string (no private cross-speaker payload)", () => {
    const text = composeTurnContext(
      parts({
        speakerHelpMemory: "SPEAKER_HELP_MEMORY:\n- list_share: tried",
        speakerCapabilityKnowledge: "",
      }),
    );
    expect(text).toContain("SPEAKER_HELP_MEMORY");
    expect(text).not.toContain("SPEAKER_CAPABILITY_KNOWLEDGE");
  });
});
