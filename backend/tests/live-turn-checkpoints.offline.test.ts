/**
 * CP1–CP3 Live evidence helpers — offline only (no OpenAI, no eval-db).
 * Proves correlatable privacy-safe bundles + artifact side files.
 */
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  buildLiveTurnCheckpoints,
  captureLiveTurnCheckpoints,
  captureMainLiveTurnCheckpoints,
  expectLiveTurnCheckpointsCaptured,
  listAuxiliaryLlmCalls,
  liveFactBlockHeaders,
  mainConversationalLlmCallDiagnostic,
  privacySafePreview,
  selectMainConversationalLlmCall,
  sha256Hex,
  summarizeAuxiliaryLlmCalls,
  summarizeReplyMetadata,
  type RecordedLlmCall,
} from "./helpers/eval-live-provider-harness.js";

const tempDirs: string[] = [];

afterEach(() => {
  while (tempDirs.length) {
    const d = tempDirs.pop();
    if (d) rmSync(d, { recursive: true, force: true });
  }
});

function sampleRecorded(overrides: Partial<RecordedLlmCall> = {}): RecordedLlmCall {
  return {
    callIndex: 1,
    at: "2026-11-29T10:00:00.000Z",
    conversationId: "conv-cp",
    message: "תוסיפי חלב לקניות",
    liveFacts: [
      "EMPLOYEE_SAVED_DATA:",
      "- shopping: []",
      "SPEAKER_HELP_MEMORY:",
      "- shopping_list: tried",
      "SPEAKER_INITIATIVE:",
      "mode: balanced",
      "OPEN_JOBS:",
      "- none",
    ].join("\n"),
    instructions: "You are Lucy.\nFACTS_RULES here.",
    rawReply: JSON.stringify({
      response: "הוספתי חלב",
      metadata: {
        lists: [
          {
            action: "add",
            list_type: "shopping",
            items: [{ "שם פריט": "חלב" }],
          },
        ],
        tips: ["shopping_mid_qty"],
        opportunity: { capability: "share", preview: "רוצה לשתף?" },
      },
    }),
    model: "gpt-test",
    temperature: 0,
    ...overrides,
  };
}

describe("Live turn checkpoints (CP1–CP3) — offline", () => {
  it("privacySafePreview redacts keys and long digit runs", () => {
    expect(privacySafePreview("sk-abcdefghijklmnopqrstuvwxyz")).toContain(
      "[redacted-key]",
    );
    expect(privacySafePreview("call 972501234567 please")).toContain(
      "[redacted-digits]",
    );
  });

  it("liveFactBlockHeaders lists injected fact sections only", () => {
    expect(liveFactBlockHeaders(sampleRecorded().liveFacts)).toEqual([
      "EMPLOYEE_SAVED_DATA",
      "SPEAKER_HELP_MEMORY",
      "SPEAKER_INITIATIVE",
      "OPEN_JOBS",
    ]);
  });

  it("summarizeReplyMetadata extracts ACTION surface without full prose", () => {
    const s = summarizeReplyMetadata(sampleRecorded().rawReply);
    expect(s.opportunityCapability).toBe("share");
    expect(s.opportunityHasPreview).toBe(true);
    expect(s.tipKeys).toEqual(["shopping_mid_qty"]);
    expect(s.listActions).toContain("add:shopping");
  });

  it("buildLiveTurnCheckpoints correlates CP1–CP3 with hashes (no artifacts yet)", () => {
    const recorded = sampleRecorded();
    const finalReply = JSON.stringify({
      response: "הוספתי חלב לקניות",
      metadata: {
        lists: [
          {
            action: "add",
            list_type: "shopping",
            items: [{ "שם פריט": "חלב" }],
          },
        ],
        tips: [],
        opportunity: null,
      },
    });
    const bundle = buildLiveTurnCheckpoints({
      suiteId: "unit-cp",
      caseId: "explicit-add-milk",
      recorded,
      finalReply,
      applied: { shoppingAfter: ["חלב"] },
      correlationId: "corr-fixed-0001",
    });

    expect(bundle.correlationId).toBe("corr-fixed-0001");
    expect(bundle.callIndex).toBe(1);
    expect(bundle.cp1.status).toBe("captured");
    expect(bundle.cp1.liveFactsSha256).toBe(sha256Hex(recorded.liveFacts));
    expect(bundle.cp1.helpMemory).toEqual(["- shopping_list: tried"]);
    expect(bundle.cp1.artifacts.liveFacts).toBeNull();
    expect(bundle.cp2.status).toBe("captured");
    expect(bundle.cp2.rawReplySha256).toBe(sha256Hex(recorded.rawReply));
    expect(bundle.cp2.metaSummary.tipKeys).toEqual(["shopping_mid_qty"]);
    expect(bundle.cp3.status).toBe("captured");
    expect(bundle.cp3.spokenPreview).toContain("הוספתי חלב");
    expect(bundle.cp3.metaSummary.listActions).toContain("add:shopping");
    expect(bundle.cp3.applied).toEqual({ shoppingAfter: ["חלב"] });
    // CP2 tip present, CP3 tip cleared — proves pre- vs post-engine distinction.
    expect(bundle.cp2.metaSummary.tipKeys).toContain("shopping_mid_qty");
    expect(bundle.cp3.metaSummary.tipKeys).toEqual([]);
  });

  it("marks CP1/CP2 missing when recorder empty; CP3 still from final reply", () => {
    const bundle = buildLiveTurnCheckpoints({
      suiteId: "unit-cp",
      caseId: "no-recorder",
      recorded: null,
      finalReply: JSON.stringify({ response: "שלום", metadata: {} }),
    });
    expect(bundle.cp1.status).toBe("missing");
    expect(bundle.cp2.status).toBe("missing");
    expect(bundle.cp3.status).toBe("captured");
  });

  it("captureLiveTurnCheckpoints writes correlatable side files", () => {
    const dir = mkdtempSync(join(tmpdir(), "lucy-cp-"));
    tempDirs.push(dir);
    const recorded = sampleRecorded();
    const finalReply = JSON.stringify({
      response: "ok",
      metadata: { lists: [] },
    });
    const bundle = captureLiveTurnCheckpoints({
      suiteId: "unit-cp",
      caseId: "persist-files",
      recorded,
      finalReply,
      artifactsDir: dir,
      filePrefix: ".tmp-unit-cp",
      correlationId: "abcd1234-ffff-ffff-ffff-ffffffffffff",
    });

    const stem = ".tmp-unit-cp-persist-files-abcd1234";
    expect(bundle.cp1.artifacts.liveFacts).toMatch(/cp1-livefacts\.txt$/);
    expect(bundle.cp2.artifacts.rawReply).toMatch(/cp2-raw-reply\.txt$/);
    expect(bundle.cp3.artifacts.finalReply).toMatch(/cp3-final-reply\.txt$/);
    expect(readFileSync(join(dir, `${stem}-cp1-livefacts.txt`), "utf8")).toBe(
      recorded.liveFacts,
    );
    expect(readFileSync(join(dir, `${stem}-cp1-instructions.txt`), "utf8")).toBe(
      recorded.instructions,
    );
    expect(readFileSync(join(dir, `${stem}-cp2-raw-reply.txt`), "utf8")).toBe(
      recorded.rawReply,
    );
    expect(readFileSync(join(dir, `${stem}-cp3-final-reply.txt`), "utf8")).toBe(
      finalReply,
    );
    // Same correlation id ties all three checkpoints.
    expect(bundle.correlationId.startsWith("abcd1234")).toBe(true);
    expect(bundle.cp1.liveFactsSha256).toBe(sha256Hex(recorded.liveFacts));
    expect(bundle.cp2.rawReplySha256).toBe(sha256Hex(recorded.rawReply));
    expect(bundle.cp3.finalReplySha256).toBe(sha256Hex(finalReply));
  });
});

describe("selectMainConversationalLlmCall — offline", () => {
  const UTTERANCE = "מה מזג האוויר בתל אביב עכשיו?";

  function lucyCall(
    overrides: Partial<RecordedLlmCall> = {},
  ): RecordedLlmCall {
    return sampleRecorded({
      callIndex: 1,
      conversationId: "conv-lucy-main",
      message: `טל: ${UTTERANCE}`,
      liveFacts: "SESSION_CLOCK:\nnow: x\nEMPLOYEE_SAVED_DATA:\n- ok",
      instructions: "You are Lucy.\n" + "x".repeat(200),
      rawReply: JSON.stringify({
        response: "",
        metadata: { weather: { place: "תל אביב", aspects: ["summary"] } },
      }),
      temperature: 0,
      ...overrides,
    });
  }

  function weatherTipCall(
    overrides: Partial<RecordedLlmCall> = {},
  ): RecordedLlmCall {
    return {
      callIndex: 2,
      at: "2026-11-29T10:00:01.000Z",
      conversationId: "conv-tip-fresh",
      message:
        "FACTS (weather already fetched — tip from these only):\nמעונן\nWrite the tip now.",
      liveFacts: "",
      instructions:
        "You write one short personal weather tip for WhatsApp.\nOutput ONLY the tip sentence(s).",
      rawReply: "הרוח עשויה להיות מורגשת היום, אז כדאי לך לאחוז בכובע.",
      model: "gpt-test",
      temperature: 0.85,
      ...overrides,
    };
  }

  it("Lucy call followed by weather-tip call → selects Lucy (not tip)", () => {
    const lucy = lucyCall({ callIndex: 1 });
    const tip = weatherTipCall({ callIndex: 2 });
    const main = selectMainConversationalLlmCall([lucy, tip], {
      utterance: UTTERANCE,
    });
    expect(main?.callIndex).toBe(1);
    expect(main?.rawReply).toContain('"weather"');
    expect(main?.rawReply).not.toContain("הרוח עשויה");
    const aux = listAuxiliaryLlmCalls([lucy, tip], main);
    expect(aux).toHaveLength(1);
    expect(aux[0]?.callIndex).toBe(2);
    const summary = summarizeAuxiliaryLlmCalls(aux);
    expect(summary[0]?.liveFactsChars).toBe(0);
    expect(summary[0]?.instructionsPreview).toContain("weather tip");
  });

  it("tip-only call → null (fail closed; never at(-1))", () => {
    const tip = weatherTipCall({ callIndex: 1 });
    expect(
      selectMainConversationalLlmCall([tip], { utterance: UTTERANCE }),
    ).toBeNull();
    expect(
      selectMainConversationalLlmCall([tip], {}),
    ).toBeNull();
    const diag = mainConversationalLlmCallDiagnostic([tip], {
      utterance: UTTERANCE,
    });
    expect(diag).toContain("no_main_conversational_llm_call");
    expect(diag).toContain("withLiveFacts=0");
  });

  it("original-utterance matching filters wrong Lucy turns", () => {
    const other = lucyCall({
      callIndex: 1,
      message: "טל: מה הבירה של יפן?",
      rawReply: JSON.stringify({
        response: "",
        metadata: { web_lookup: { query: "בירת יפן" } },
      }),
    });
    const weather = lucyCall({
      callIndex: 2,
      message: `טל: ${UTTERANCE}`,
    });
    const tip = weatherTipCall({ callIndex: 3 });
    const main = selectMainConversationalLlmCall([other, weather, tip], {
      utterance: UTTERANCE,
    });
    expect(main?.callIndex).toBe(2);
    expect(main?.message).toContain(UTTERANCE);
  });

  it("multiple matching Lucy calls → latest matching call", () => {
    const first = lucyCall({
      callIndex: 1,
      rawReply: JSON.stringify({ response: "first", metadata: {} }),
    });
    const second = lucyCall({
      callIndex: 3,
      rawReply: JSON.stringify({
        response: "second",
        metadata: { weather: { place: "תל אביב" } },
      }),
    });
    const tip = weatherTipCall({ callIndex: 4 });
    const main = selectMainConversationalLlmCall([first, second, tip], {
      utterance: UTTERANCE,
    });
    expect(main?.callIndex).toBe(3);
    expect(main?.rawReply).toContain("second");
  });

  it("single-call web_lookup → that Lucy call", () => {
    const web = lucyCall({
      callIndex: 1,
      message: "טל: מה הבירה של יפן?",
      rawReply: JSON.stringify({
        response: "",
        metadata: { web_lookup: { query: "בירת יפן" } },
      }),
    });
    const main = selectMainConversationalLlmCall([web], {
      utterance: "מה הבירה של יפן?",
    });
    expect(main?.callIndex).toBe(1);
    expect(listAuxiliaryLlmCalls([web], main)).toEqual([]);
  });

  it("empty-liveFacts fail-closed even when utterance matches message", () => {
    const emptyFacts = lucyCall({
      callIndex: 1,
      liveFacts: "   ",
      message: `טל: ${UTTERANCE}`,
    });
    expect(
      selectMainConversationalLlmCall([emptyFacts], { utterance: UTTERANCE }),
    ).toBeNull();
    expect(
      mainConversationalLlmCallDiagnostic([emptyFacts], {
        utterance: UTTERANCE,
      }),
    ).toContain("withLiveFacts=0");
  });
});

describe("captureMainLiveTurnCheckpoints — offline", () => {
  const UTTERANCE = "תוסיפי חלב לקניות";

  it("selects Lucy over weather-tip aux; correlates CP1–CP3; records aux separately", () => {
    const dir = mkdtempSync(join(tmpdir(), "lucy-cp-main-"));
    tempDirs.push(dir);
    const lucy = sampleRecorded({
      callIndex: 1,
      message: `טל: ${UTTERANCE}`,
      liveFacts: "EMPLOYEE_SAVED_DATA:\n- shopping: []\n",
      rawReply: JSON.stringify({
        response: "הוספתי",
        metadata: { lists: [{ action: "add", list_type: "shopping" }] },
      }),
    });
    const tip: RecordedLlmCall = {
      callIndex: 2,
      at: "2026-11-29T10:00:01.000Z",
      conversationId: "conv-tip",
      message: "FACTS (weather already fetched)\nWrite the tip now.",
      liveFacts: "",
      instructions: "You write one short personal weather tip",
      rawReply: "הרוח עשויה להיות מורגשת",
      model: "gpt-test",
      temperature: 0.85,
    };
    const finalReply = JSON.stringify({
      response: "הוספתי חלב",
      metadata: { lists: [{ action: "add", list_type: "shopping" }] },
    });
    const cp = captureMainLiveTurnCheckpoints({
      suiteId: "unit-cp-main",
      caseId: "lucy-not-tip",
      calls: [lucy, tip],
      utterance: UTTERANCE,
      finalReply,
      applied: { shoppingAfter: ["חלב"] },
      artifactsDir: dir,
      filePrefix: ".tmp-unit-cp-main",
      correlationId: "corr-main-0001-ffff-ffff-ffffffffffff",
    });

    expect(cp.main?.callIndex).toBe(1);
    expect(cp.selectionDiagnostic).toBeNull();
    expect(cp.auxiliaryCalls).toHaveLength(1);
    expect(cp.auxiliaryCalls[0]?.liveFactsChars).toBe(0);
    expectLiveTurnCheckpointsCaptured(cp.checkpoints, "lucy-not-tip");
    expect(cp.checkpoints!.correlationId).toBe(
      "corr-main-0001-ffff-ffff-ffffffffffff",
    );
    expect(cp.checkpoints!.callIndex).toBe(1);
    expect(cp.checkpoints!.cp1.status).toBe("captured");
    expect(cp.checkpoints!.cp2.status).toBe("captured");
    expect(cp.checkpoints!.cp3.status).toBe("captured");
    expect(cp.checkpoints!.cp3.applied).toMatchObject({
      shoppingAfter: ["חלב"],
      mainCallIndex: 1,
      auxiliaryCallCount: 1,
      cp1Scope: "partial_this_turn_liveFacts_instructions_utterance",
    });
    expect(cp.checkpoints!.cp2.rawReplySha256).toBe(sha256Hex(lucy.rawReply));
    expect(cp.checkpoints!.cp2.rawReplySha256).not.toBe(
      sha256Hex(tip.rawReply),
    );
  });

  it("tip-only → fail-closed (null checkpoints; no at(-1) fallback)", () => {
    const dir = mkdtempSync(join(tmpdir(), "lucy-cp-main-fail-"));
    tempDirs.push(dir);
    const tip: RecordedLlmCall = {
      callIndex: 1,
      at: "2026-11-29T10:00:01.000Z",
      conversationId: "conv-tip",
      message: "Write the tip now.",
      liveFacts: "",
      instructions: "tip composer",
      rawReply: "טיפ מזג אוויר",
      model: "gpt-test",
      temperature: 0.85,
    };
    const cp = captureMainLiveTurnCheckpoints({
      suiteId: "unit-cp-main",
      caseId: "tip-only",
      calls: [tip],
      utterance: UTTERANCE,
      finalReply: JSON.stringify({ response: "x", metadata: {} }),
      artifactsDir: dir,
      filePrefix: ".tmp-unit-cp-main-fail",
    });
    expect(cp.main).toBeNull();
    expect(cp.checkpoints).toBeNull();
    expect(cp.selectionDiagnostic).toContain("no_main_conversational_llm_call");
    expect(cp.auxiliaryCalls).toHaveLength(1);
    expect(() =>
      expectLiveTurnCheckpointsCaptured(cp.checkpoints, "tip-only"),
    ).toThrow();
  });
});
