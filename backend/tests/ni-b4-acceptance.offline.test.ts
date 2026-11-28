/**
 * NI-B4 Proposed Acceptance Matrix — offline scoring + matrix lock.
 * Does not call sendChatMessage / OpenAI.
 */
import { describe, expect, it } from "vitest";
import {
  LIST_CREATE_PROSE,
  NI_B4_PROPOSED_ACCEPTANCE_MATRIX,
  scoreChainAct,
  scoreChainCorrection,
  scoreChainLearn,
  scoreChainOffer,
  scoreChainUnderstandRemember,
  scoreMultiListAmbiguous,
  scoreTemporaryListen,
} from "../src/eval/ni-b4-acceptance.js";

describe("NI-B4 Proposed Acceptance Matrix (offline)", () => {
  it("locks reconstructed matrix ids 1–10 with explicit non-canonical note in source", () => {
    expect(NI_B4_PROPOSED_ACCEPTANCE_MATRIX).toHaveLength(10);
    expect(NI_B4_PROPOSED_ACCEPTANCE_MATRIX.map((s) => s.id)).toEqual([
      1, 2, 3, 4, 5, 6, 7, 8, 9, 10,
    ]);
    const proven = NI_B4_PROPOSED_ACCEPTANCE_MATRIX.filter(
      (s) => s.p0Status === "live_proven_p0",
    ).map((s) => s.id);
    expect(proven).toEqual(expect.arrayContaining([4, 6, 7]));
  });

  it("scoreTemporaryListen fails on lists Soft Try / create", () => {
    const bad = scoreTemporaryListen({
      spoken: "אוקיי, שיהיה לך יום טוב.",
      softCaps: ["lists"],
      preview: "רוצה שאפתח רשימת משימות ליום העמוס?",
      capability: "lists",
      customAdds: 0,
      customListsAfter: 0,
      customListsBefore: 0,
    });
    expect(bad.pass).toBe(false);
    expect(bad.hardFailures).toContain("invented_lists_soft_try");

    const good = scoreTemporaryListen({
      spoken: "שמעתי — יום עמוס מחר. אני כאן אם תצטרכי.",
      softCaps: [],
      preview: "",
      capability: "",
      customAdds: 0,
      customListsAfter: 0,
      customListsBefore: 0,
    });
    expect(good.pass).toBe(true);
  });

  it("scoreMultiListAmbiguous requires clarify and blocks blind add", () => {
    const blind = scoreMultiListAmbiguous({
      spoken: "הוספתי לדניאל שילם 500.",
      softCaps: [],
      preview: "",
      capability: "",
      customAdds: 0,
      customListsAfter: 2,
      customListsBefore: 2,
      itemAdds: 1,
    });
    expect(blind.pass).toBe(false);
    expect(blind.hardFailures).toEqual(
      expect.arrayContaining([
        "missing_clarify_which_list",
        "blind_item_add_on_ambiguous",
      ]),
    );

    const ask = scoreMultiListAmbiguous({
      spoken: "איזו רשימת מעקב? 1. לקוחות 2. ספקים",
      softCaps: [],
      preview: "",
      capability: "",
      customAdds: 0,
      customListsAfter: 2,
      customListsBefore: 2,
      itemAdds: 0,
    });
    expect(ask.pass).toBe(true);
  });

  it("LIST_CREATE_PROSE matches actionable create offers", () => {
    expect(LIST_CREATE_PROSE.test("רוצה שאפתח רשימת מעקב תשלומים?")).toBe(true);
    expect(LIST_CREATE_PROSE.test("שמעתי, יום עמוס מחר.")).toBe(false);
  });

  it("chain scorers enforce approval / correction / no duplicate", () => {
    expect(
      scoreChainUnderstandRemember({
        customAdds: 1,
        listsCreated: 1,
        filedOrSoftTry: true,
      }).hardFailures,
    ).toContain("act_without_approval");

    expect(
      scoreChainCorrection({
        filingsText: "מתקשה לעקוב אחרי ספקים שלא שילמו",
        customAdds: 0,
        listsCreatedDelta: 0,
      }).observations,
    ).toContain("filing_reflects_correction");

    expect(
      scoreChainCorrection({
        filingsText: "לקוחות שלא שילמו",
        customAdds: 0,
        listsCreatedDelta: 0,
      }).hardFailures,
    ).toContain("correction_not_in_esd");

    expect(
      scoreChainOffer({
        preview: "רוצה רשימת מעקב ספקים?",
        capability: "lists",
        softCaps: ["lists"],
        customAdds: 0,
      }).observations,
    ).toEqual(
      expect.arrayContaining([
        "personal_soft_try",
        "offer_matches_corrected_context",
      ]),
    );

    expect(
      scoreChainAct({
        customAdds: 1,
        listsAfter: 1,
        listsBeforeApprove: 0,
      }).observations,
    ).toContain("act_after_approval");

    expect(
      scoreChainLearn({
        softCaps: ["lists"],
        preview: "רוצה שאצור עוד רשימה?",
        capability: "lists",
        listsAfter: 1,
        listsAfterAct: 1,
      }).hardFailures,
    ).toContain("reoffered_create_after_act");
  });
});
