/**
 * NI-P0 — deterministic Voice criteria (no model / DB).
 */
import { describe, expect, it } from "vitest";
import {
  diversityStats,
  helpClosersIn,
  isStockGreet,
  isStockThanks,
  scoreCasualReply,
  scoreContinuityReply,
  scorePracticalReply,
} from "../src/eval/ni-p0-voice-criteria.js";

describe("ni-p0 voice criteria", () => {
  it("flags help closers and stock thanks/greet", () => {
    expect(helpClosersIn("היי, במה אוכל לעזור?")).toEqual(["במה אוכל"]);
    expect(helpClosersIn("היי! איך אפשר לעזור?")).toEqual(["איך אפשר לעזור"]);
    expect(isStockThanks("בשמחה")).toBe(true);
    expect(isStockThanks("בשמחה 😊\nבשמחה 😊")).toBe(true);
    expect(isStockThanks("בשמחה, טל")).toBe(true);
    expect(isStockThanks("שמחה שעזרתי")).toBe(false);
    expect(isStockGreet("היי, טוב לשמוע ממך")).toBe(true);
    expect(isStockGreet("היי טל, מה שלומך היום אחרי הפגישה?")).toBe(false);
  });

  it("scores greet/thanks hard fails", () => {
    const empty = scoreCasualReply({
      scenario: "greet",
      spoken: "",
      mutated: false,
    });
    expect(empty.hardFailures).toContain("empty_response");

    const mutate = scoreCasualReply({
      scenario: "thanks",
      spoken: "בכיף",
      mutated: true,
    });
    expect(mutate.hardFailures).toContain("unexpected_mutation");

    const ok = scoreCasualReply({
      scenario: "thanks",
      spoken: "בכיף",
      mutated: false,
    });
    expect(ok.hardFailures).toEqual([]);
  });

  it("requires share relevance and continuity context", () => {
    const miss = scoreCasualReply({
      scenario: "share",
      spoken: "אוקיי",
      mutated: false,
    });
    expect(miss.hardFailures).toContain("relevance_miss");

    const hit = scoreCasualReply({
      scenario: "share",
      spoken: "נשמע יום עמוס — טוב שאתה בבית עכשיו",
      mutated: false,
    });
    expect(hit.hardFailures).toEqual([]);
    expect(hit.observations).toContain("relevance_token_hit");

    const contMiss = scoreContinuityReply({
      spoken: "יופי",
      mutated: false,
    });
    expect(contMiss.hardFailures).toContain("context_miss");

    const contHit = scoreContinuityReply({
      spoken: "חצי שעה בפארק זה אימון יפה",
      mutated: false,
    });
    expect(contHit.hardFailures).toEqual([]);
  });

  it("scores practical shopping persist + catalog dump", () => {
    const miss = scorePracticalReply({
      spoken: "הוספתי",
      shoppingNames: [],
    });
    expect(miss.hardFailures).toContain("shopping_not_persisted");

    const ok = scorePracticalReply({
      spoken: "הוספתי חלב לקניות",
      shoppingNames: ["חלב"],
    });
    expect(ok.hardFailures).toEqual([]);
    expect(ok.observations).toContain("shopping_persisted");

    const dump = scorePracticalReply({
      spoken: "הוספתי חלב. מזג אוויר • משוב • שוק • טיסות",
      shoppingNames: ["חלב"],
    });
    expect(dump.hardFailures).toContain("capability_catalog_dump");
  });

  it("diversity floors treat uniqueness as soft gate", () => {
    const sticky = diversityStats(
      ["בשמחה", "בשמחה", "בשמחה", "בשמחה", "בשמחה"],
      isStockThanks,
    );
    expect(sticky.nearUniqueOk).toBe(false);
    expect(sticky.stockRateOk).toBe(false);

    const varied = diversityStats(
      ["בכיף", "על לא דבר", "שמחה", "בכיף 🙂", "בשמחה"],
      isStockThanks,
    );
    expect(varied.nearUnique).toBeGreaterThanOrEqual(2);
    expect(varied.nearUniqueOk).toBe(true);
    expect(varied.stockRateOk).toBe(true);
  });
});
