/**
 * Model-driven UWM event candidates — Backend validation + selection.
 * Hapoel multi-row is a regression fixture only (not sports-specific logic).
 *
 *   npm test -- tests/uwm-event-candidate-extract.offline.test.ts
 */
import { describe, expect, it } from "vitest";
import {
  extractValidatedEventCandidates,
  isEvidenceGroundedInCorpus,
  parseModelEventCandidateProposals,
  selectIntentMatchingCandidate,
  validateModelEventCandidate,
} from "../src/services/uwm-event-candidate-extract.js";
import {
  extractEventAtFromRetrievalText,
} from "../src/services/uwm-event-at.js";
import {
  formatUwmEventWallForBody,
  pollWebMonitor,
} from "../src/services/semantic-web-monitor.service.js";
import { dualFireAt } from "../src/services/uwm-schedule.js";
import { extractRawCandidates } from "../src/services/uwm-normalize.js";

const MULTI_FIXTURE_PROSE = `
לוח משחקים
28/11/2026 20:00 הפועל פ״ת — מכבי חיפה 1:0
01/12/2026 19:45 הפועל פ״ת — בני יהודה
05/12/2026 21:00 הפועל פ״ת — הפועל ב״ש
`.trim();

const MULTI_CONCERT_PROSE = `
הופעות קרובות
10/11/2026 21:00 אולם תל אביב — הופעה שבוטלה / הסתיימה
15/12/2026 20:30 היכל התרבות — מופע ג׳אז
22/12/2026 19:00 בארבי — מופע רוק
`.trim();

describe("parseModelEventCandidateProposals", () => {
  it("parses candidates array", () => {
    const rows = parseModelEventCandidateProposals(
      JSON.stringify({
        candidates: [
          {
            title: "A",
            localDate: "2026-12-01",
            localTime: "19:45",
            timeZone: "Asia/Jerusalem",
            temporalStatus: "upcoming",
            selectedForIntent: true,
          },
        ],
      }),
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]!.localTime).toBe("19:45");
  });
});

describe("validateModelEventCandidate + select", () => {
  const now = new Date("2026-11-30T12:00:00.000Z");
  const corpus = MULTI_FIXTURE_PROSE;

  it("accepts Jerusalem wall → UTC and marks upcoming", () => {
    const result = validateModelEventCandidate({
      proposal: {
        title: "Next fixture",
        localDate: "2026-12-01",
        localTime: "19:45",
        timeZone: "Asia/Jerusalem",
        url: "https://www.football.org.il/team",
        evidenceSnippet: "01/12/2026 19:45",
        temporalStatus: "upcoming",
        selectedForIntent: true,
        confidence: 0.9,
      },
      now,
      defaultTimeZone: "Asia/Jerusalem",
      corpus,
    });
    expect(result.validation).toBe("accepted");
    if (result.validation !== "accepted") return;
    expect(result.eventAtIso).toBe("2026-12-01T17:45:00.000Z");
    expect(result.localWall).toBe("2026-12-01T19:45");
    expect(result.temporalStatus).toBe("upcoming");
  });

  it("rejects missing time (fail-closed)", () => {
    const result = validateModelEventCandidate({
      proposal: {
        title: "Deadline",
        localDate: "2026-12-15",
        localTime: null,
        timeZone: "Asia/Jerusalem",
        evidenceSnippet: "deadline 2026-12-15",
      },
      now,
      corpus: "deadline 2026-12-15 listed without a start time",
    });
    expect(result.validation).toBe("rejected");
    if (result.validation === "rejected") {
      expect(result.reason).toBe("missing_or_invalid_time");
    }
  });

  it("rejects conflicting absolute without offset", () => {
    const result = validateModelEventCandidate({
      proposal: {
        title: "X",
        absoluteEventAt: "2026-12-01T19:45:00",
        evidenceSnippet: "01/12/2026 19:45",
      },
      now,
      corpus,
    });
    expect(result.validation).toBe("rejected");
  });

  it("selects unique upcoming intent pick; ignores past; no arbitrary earliest", () => {
    const past = validateModelEventCandidate({
      proposal: {
        title: "Past",
        localDate: "2026-11-28",
        localTime: "20:00",
        timeZone: "Asia/Jerusalem",
        evidenceSnippet: "28/11/2026 20:00",
        selectedForIntent: true,
        temporalStatus: "past",
      },
      now,
      corpus,
    });
    const next = validateModelEventCandidate({
      proposal: {
        title: "Next",
        localDate: "2026-12-01",
        localTime: "19:45",
        timeZone: "Asia/Jerusalem",
        evidenceSnippet: "01/12/2026 19:45",
        selectedForIntent: true,
        temporalStatus: "upcoming",
      },
      now,
      corpus,
    });
    const later = validateModelEventCandidate({
      proposal: {
        title: "Later",
        localDate: "2026-12-05",
        localTime: "21:00",
        timeZone: "Asia/Jerusalem",
        evidenceSnippet: "05/12/2026 21:00",
        selectedForIntent: false,
      },
      now,
      corpus,
    });
    expect(past.validation).toBe("accepted");
    expect(next.validation).toBe("accepted");
    expect(later.validation).toBe("accepted");
    const accepted = [past, next, later].filter(
      (r): r is Extract<typeof r, { validation: "accepted" }> =>
        r.validation === "accepted",
    );
    const picked = selectIntentMatchingCandidate(accepted);
    expect(picked?.candidate.title).toBe("Next");
    expect(picked?.eventAtIso).toBe("2026-12-01T17:45:00.000Z");
    // Two upcoming without a unique selectedForIntent → fail-closed.
    const laterOnly = accepted.filter((a) => a.candidate.title === "Later");
    const alsoUpcoming = validateModelEventCandidate({
      proposal: {
        title: "Also upcoming",
        localDate: "2026-12-08",
        localTime: "18:00",
        timeZone: "Asia/Jerusalem",
        evidenceSnippet: "08/12/2026 18:00",
        selectedForIntent: false,
      },
      now,
      corpus: `${corpus}\n08/12/2026 18:00`,
    });
    expect(alsoUpcoming.validation).toBe("accepted");
    if (alsoUpcoming.validation === "accepted") {
      expect(
        selectIntentMatchingCandidate([...laterOnly, alsoUpcoming]),
      ).toBeNull();
    }
  });

  it("prefers model selected upcoming over earlier unselected", () => {
    const selectCorpus =
      "Earlier other event 02/12/2026 18:00 and Intent match 10/12/2026 20:00";
    const a = validateModelEventCandidate({
      proposal: {
        title: "Earlier other event",
        localDate: "2026-12-02",
        localTime: "18:00",
        timeZone: "Asia/Jerusalem",
        evidenceSnippet: "02/12/2026 18:00",
        selectedForIntent: false,
      },
      now,
      corpus: selectCorpus,
    });
    const b = validateModelEventCandidate({
      proposal: {
        title: "Intent match",
        localDate: "2026-12-10",
        localTime: "20:00",
        timeZone: "Asia/Jerusalem",
        evidenceSnippet: "10/12/2026 20:00",
        selectedForIntent: true,
      },
      now,
      corpus: selectCorpus,
    });
    const accepted = [a, b].filter(
      (r): r is Extract<typeof r, { validation: "accepted" }> =>
        r.validation === "accepted",
    );
    expect(selectIntentMatchingCandidate(accepted)?.candidate.title).toBe(
      "Intent match",
    );
  });
});

describe("non-regression: deterministic single-event extract still works", () => {
  it("Madrid Hebrew/English prose unchanged", () => {
    const hit = extractEventAtFromRetrievalText({
      text: "Real Madrid vs Celta will be played on November 21, 2026 at 9:00 pm in Madrid.",
      sources: ["https://www.realmadrid.com/news/match"],
    });
    expect(hit?.eventAtIso).toBe("2026-11-21T20:00:00.000Z");
  });

  it("multi-row prose without model → still null (fail-closed, no invent)", () => {
    const hit = extractEventAtFromRetrievalText({
      text: MULTI_FIXTURE_PROSE,
      sources: ["https://www.football.org.il/team-games"],
      defaultTimeZone: "Asia/Jerusalem",
    });
    // Numeric DD/MM rows are not the regex path's job; model extract covers them.
    expect(hit).toBeNull();
  });
});

describe("extractValidatedEventCandidates (stub model)", () => {
  it("Hapoel multi-row fixture → selected upcoming + evidence chain", async () => {
    const now = new Date("2026-11-30T10:00:00.000Z");
    const result = await extractValidatedEventCandidates({
      text: MULTI_FIXTURE_PROSE,
      sources: ["https://www.football.org.il/team-games/?team_id=2173"],
      intent: "תזכירי לי יומיים לפני המשחק הבא",
      canonicalQuery: "מתי המשחק הבא של הפועל פתח תקווה",
      now,
      defaultTimeZone: "Asia/Jerusalem",
      extractImpl: async () =>
        JSON.stringify({
          candidates: [
            {
              title: "הפועל פ״ת — מכבי חיפה",
              localDate: "2026-11-28",
              localTime: "20:00",
              timeZone: "Asia/Jerusalem",
              url: "https://www.football.org.il/team-games/?team_id=2173",
              evidenceSnippet: "28/11/2026 20:00 … 1:0",
              temporalStatus: "past",
              selectedForIntent: false,
              confidence: 0.8,
            },
            {
              title: "הפועל פ״ת — בני יהודה",
              localDate: "2026-12-01",
              localTime: "19:45",
              timeZone: "Asia/Jerusalem",
              url: "https://www.football.org.il/team-games/?team_id=2173",
              evidenceSnippet: "01/12/2026 19:45",
              temporalStatus: "upcoming",
              selectedForIntent: true,
              confidence: 0.92,
            },
            {
              title: "הפועל פ״ת — הפועל ב״ש",
              localDate: "2026-12-05",
              localTime: "21:00",
              timeZone: "Asia/Jerusalem",
              evidenceSnippet: "05/12/2026 21:00",
              temporalStatus: "upcoming",
              selectedForIntent: false,
            },
          ],
        }),
    });
    expect(result.accepted).toHaveLength(3);
    expect(result.rejected).toHaveLength(0);
    expect(result.selected?.eventAtIso).toBe("2026-12-01T17:45:00.000Z");
    expect(result.selected?.localWall).toBe("2026-12-01T19:45");
    expect(result.selected?.evidenceSnippet).toMatch(/01\/12\/2026/);
    expect(result.selected?.candidate.attributes?.eventAtExtractedFrom).toBe(
      "model_structured",
    );
  });

  it("non-sports concert listing → next upcoming only", async () => {
    const now = new Date("2026-11-30T10:00:00.000Z");
    const result = await extractValidatedEventCandidates({
      text: MULTI_CONCERT_PROSE,
      sources: ["https://www.example.co.il/shows"],
      intent: "תזכירי לי יומיים לפני המופע הבא",
      canonicalQuery: "מתי המופע הבא בהיכל התרבות",
      now,
      defaultTimeZone: "Asia/Jerusalem",
      extractImpl: async () =>
        JSON.stringify({
          candidates: [
            {
              title: "הופעה שהסתיימה",
              localDate: "2026-11-10",
              localTime: "21:00",
              timeZone: "Asia/Jerusalem",
              evidenceSnippet: "10/11/2026 21:00",
              temporalStatus: "past",
              selectedForIntent: false,
            },
            {
              title: "מופע ג׳אז",
              localDate: "2026-12-15",
              localTime: "20:30",
              timeZone: "Asia/Jerusalem",
              url: "https://www.example.co.il/shows",
              evidenceSnippet: "15/12/2026 20:30 היכל התרבות",
              temporalStatus: "upcoming",
              selectedForIntent: true,
              confidence: 0.88,
            },
            {
              title: "מופע רוק",
              localDate: "2026-12-22",
              localTime: "19:00",
              timeZone: "Asia/Jerusalem",
              evidenceSnippet: "22/12/2026 19:00",
              temporalStatus: "upcoming",
              selectedForIntent: false,
            },
          ],
        }),
    });
    expect(result.selected?.candidate.title).toBe("מופע ג׳אז");
    expect(result.selected?.eventAtIso).toBe("2026-12-15T18:30:00.000Z");
  });
});

describe("pollWebMonitor model enrich + P1 notify semantics", () => {
  const emptyPlan = {
    useWebDiscovery: true,
    boundSources: [] as Array<{ url: string; sourceId: string }>,
    reason: "test",
  };

  function timedOnlySpec() {
    return {
      type: "web_monitor" as const,
      intent: "תזכירי לי יומיים לפני",
      canonicalQuery: "מתי האירוע הבא",
      objectives: [
        { id: "t2d", kind: "time_before_event" as const, minutesBefore: 2880 },
      ],
      evidenceMin: "observed" as const,
    };
  }

  it("multi-event search prose + model extract arms exact 2880", async () => {
    // Before T−2880 so we arm nextPrecise (not catch-up notify).
    const now = new Date("2026-11-20T12:00:00.000Z");
    const url = "https://www.football.org.il/team-games/?team_id=2173";
    const r = await pollWebMonitor({
      reminderId: "hapoel-multi",
      userId: "u",
      composeCondition: timedOnlySpec(),
      monitorState: {
        version: 1,
        items: {},
        boundSources: [],
        sourcePlan: emptyPlan,
      },
      watchOnce: false,
      skipExternalCache: true,
      defaultTimeZone: "Asia/Jerusalem",
      suppressNotify: true,
      now,
      searchImpl: async () => ({
        text: `${MULTI_FIXTURE_PROSE}\n${url}`,
        sources: [url],
        usage: null,
        raw: null,
      }),
      eventExtractImpl: async () =>
        JSON.stringify({
          candidates: [
            {
              title: "הפועל פ״ת — בני יהודה",
              localDate: "2026-12-01",
              localTime: "19:45",
              timeZone: "Asia/Jerusalem",
              url,
              evidenceSnippet: "01/12/2026 19:45",
              temporalStatus: "upcoming",
              selectedForIntent: true,
            },
            // Truly past vs now=2026-11-20 — Backend clock wins over model label.
            {
              title: "past row",
              localDate: "2026-11-10",
              localTime: "21:00",
              timeZone: "Asia/Jerusalem",
              evidenceSnippet: "10/11/2026 21:00",
              temporalStatus: "past",
              selectedForIntent: false,
            },
          ],
        }),
    });
    expect(r.notify.shouldNotify).toBe(false);
    expect(r.nextPrecise?.eventAtIso).toBe("2026-12-01T17:45:00.000Z");
    expect(r.nextPrecise?.minutesBefore).toBe(2880);
    expect(r.nextPrecise?.fireAtIso).toBe("2026-11-29T17:45:00.000Z");
    const item = Object.values(r.monitorState.items)[0];
    expect(item?.eventAt).toBe("2026-12-01T17:45:00.000Z");
    expect(formatUwmEventWallForBody({
      eventAt: item?.eventAt,
      attributes: item?.attributes ?? {},
    })).toBe("2026-12-01 19:45");
  });

  it("eventAt null → no precise arm; no relative body", async () => {
    const now = new Date("2026-11-30T12:00:00.000Z");
    const r = await pollWebMonitor({
      reminderId: "null-event",
      userId: "u",
      composeCondition: timedOnlySpec(),
      monitorState: {
        version: 1,
        items: {},
        boundSources: [],
        sourcePlan: emptyPlan,
      },
      watchOnce: false,
      skipExternalCache: true,
      defaultTimeZone: "Asia/Jerusalem",
      now,
      searchImpl: async () => ({
        text: "עדיין אין מועד סופי לאירוע\nhttps://www.example.co.il/tba",
        sources: ["https://www.example.co.il/tba"],
        usage: null,
        raw: null,
      }),
      eventExtractImpl: async () =>
        JSON.stringify({
          candidates: [
            {
              title: "אירוע ללא שעה",
              localDate: "2026-12-20",
              localTime: null,
              timeZone: "Asia/Jerusalem",
              ambiguity: "date known, time unknown",
              selectedForIntent: true,
            },
          ],
        }),
    });
    expect(r.nextPrecise).toBeNull();
    expect(r.notify.shouldNotify).toBe(false);
    expect(JSON.stringify(r.notify)).not.toMatch(/בעוד/);
  });

  it("precise catch-up body includes absolute local wall", async () => {
    const eventAt = "2026-12-01T17:45:00.000Z";
    const url = "https://www.example.co.il/concert";
    const prose = `מופע ג׳אז 01/12/2026 19:45\n${url}`;
    const modelPick = async () =>
      JSON.stringify({
        candidates: [
          {
            title: "מופע ג׳אז",
            localDate: "2026-12-01",
            localTime: "19:45",
            timeZone: "Asia/Jerusalem",
            url,
            evidenceSnippet: "01/12/2026 19:45",
            temporalStatus: "upcoming",
            selectedForIntent: true,
          },
        ],
      });
    const seeded = await pollWebMonitor({
      reminderId: "body-wall",
      userId: "u",
      composeCondition: timedOnlySpec(),
      monitorState: {
        version: 1,
        items: {},
        boundSources: [],
        sourcePlan: emptyPlan,
      },
      watchOnce: false,
      skipExternalCache: true,
      defaultTimeZone: "Asia/Jerusalem",
      suppressNotify: true,
      now: new Date("2026-11-20T12:00:00.000Z"),
      searchImpl: async () => ({
        text: prose,
        sources: [url],
        usage: null,
        raw: null,
      }),
      eventExtractImpl: modelPick,
    });
    expect(seeded.nextPrecise?.fireAtIso).toBe("2026-11-29T17:45:00.000Z");
    expect(seeded.nextPrecise?.eventAtIso).toBe(eventAt);
    const catchUp = await pollWebMonitor({
      reminderId: "body-wall",
      userId: "u",
      composeCondition: timedOnlySpec(),
      monitorState: seeded.monitorState,
      watchOnce: false,
      skipExternalCache: true,
      defaultTimeZone: "Asia/Jerusalem",
      preciseOnly: true,
      now: new Date("2026-11-29T18:00:00.000Z"),
      searchImpl: async () => ({
        text: prose,
        sources: [url],
        usage: null,
        raw: null,
      }),
      eventExtractImpl: modelPick,
    });
    expect(catchUp.notify.shouldNotify).toBe(true);
    expect(catchUp.notify.bodyHe).toMatch(/2026-12-01 19:45/);
    expect(catchUp.notify.bodyHe).not.toMatch(/בעוד/);
  });

  it("pure time_before first-arm stays quiet (no discover fan-out)", async () => {
    const now = new Date("2026-11-20T12:00:00.000Z");
    const url = "https://www.example.co.il/conf";
    const eventAt = "2026-12-10T15:00:00.000Z";
    // Seed without eventAt
    const seeded = await pollWebMonitor({
      reminderId: "quiet-arm",
      userId: "u",
      composeCondition: timedOnlySpec(),
      monitorState: {
        version: 1,
        items: {},
        boundSources: [],
        sourcePlan: emptyPlan,
      },
      watchOnce: false,
      skipExternalCache: true,
      defaultTimeZone: "UTC",
      now,
      searchImpl: async () => ({
        text: `Conference listing pending\n${url}`,
        sources: [url],
        usage: null,
        raw: null,
      }),
      eventExtractImpl: async () => '{"candidates":[]}',
    });
    const itemId = Object.keys(seeded.monitorState.items)[0];
    expect(itemId).toBeTruthy();
    // Second poll learns eventAt — must not user-notify on first arm
    const armed = await pollWebMonitor({
      reminderId: "quiet-arm",
      userId: "u",
      composeCondition: timedOnlySpec(),
      monitorState: seeded.monitorState,
      watchOnce: false,
      skipExternalCache: true,
      defaultTimeZone: "UTC",
      now,
      searchImpl: async () => ({
        text: `Conference starts 2026-12-10 15:00 UTC\n${url}`,
        sources: [url],
        usage: null,
        raw: null,
      }),
      eventExtractImpl: async () =>
        JSON.stringify({
          candidates: [
            {
              title: "Conference",
              localDate: "2026-12-10",
              localTime: "15:00",
              timeZone: "UTC",
              url,
              evidenceSnippet: "2026-12-10 15:00",
              temporalStatus: "upcoming",
              selectedForIntent: true,
            },
          ],
        }),
    });
    expect(armed.notify.shouldNotify).toBe(false);
    expect(armed.nextPrecise?.minutesBefore).toBe(2880);
    expect(armed.nextPrecise?.eventAtIso).toBe(eventAt);
    const discoveryNext = new Date(now.getTime() + 3 * 3600_000);
    const dual = dualFireAt(discoveryNext, armed.nextPrecise!, now);
    expect(dual?.toISOString()).toBe(discoveryNext.toISOString());
  });
});

describe("UWM event-extraction ownership (Model primary)", () => {
  const emptyPlan = {
    useWebDiscovery: true,
    boundSources: [] as Array<{ url: string; sourceId: string }>,
    reason: "test",
  };

  function timedOnlySpec() {
    return {
      type: "web_monitor" as const,
      intent: "תזכירי לי יומיים לפני המשחק הבא",
      canonicalQuery: "מתי המשחק הבא",
      objectives: [
        { id: "t2d", kind: "time_before_event" as const, minutesBefore: 2880 },
      ],
      evidenceMin: "observed" as const,
    };
  }

  function discoverOnlySpec() {
    return {
      type: "web_monitor" as const,
      intent: "עדכן אותי על פריט חדש",
      canonicalQuery: "פריט חדש",
      objectives: [{ id: "next", kind: "discover_new" as const }],
      evidenceMin: "observed" as const,
    };
  }

  /**
   * R1 corpus: numeric table first (regex cannot parse DD/MM), then a
   * misleading Hebrew “next match” lead at the end so regex stamps exactly
   * one eventAt. Table-before-lead avoids the Hebrew clock window swallowing
   * later row times (which would fail-closed the regex to null).
   */
  const R1_MISLEAD_LEAD_AFTER_TABLE = [
    "לוח משחקים מעודכן",
    "01/12/2026 19:45 הפועל פ״ת — בני יהודה",
    "05/12/2026 21:00 הפועל פ״ת — הפועל ב״ש",
    "",
    "סיכום מטעה מהעמוד הראשי: המשחק הבא של הפועל פתח תקווה מול מכבי חיפה ב-28 בנובמבר 2026 בשעה 20:00.",
  ].join("\n");

  it("R1: regex lead hit guaranteed; Model still runs and wins over hint", async () => {
    const url = "https://www.football.org.il/team-games/?team_id=2173";
    const text = `${R1_MISLEAD_LEAD_AFTER_TABLE}\n${url}`;
    const regexHit = extractEventAtFromRetrievalText({
      text,
      sources: [url],
      defaultTimeZone: "Asia/Jerusalem",
    });
    // Explicit precondition: this unit is invalid if regex does not hit.
    expect(regexHit).not.toBeNull();
    expect(regexHit!.eventAtIso).toBe("2026-11-28T18:00:00.000Z");
    expect(
      extractRawCandidates({
        text,
        sources: [url],
        defaultTimeZone: "Asia/Jerusalem",
      }).some((c) => Boolean(c.eventAt)),
    ).toBe(true);

    let modelCalls = 0;
    let sawRegexHint: string | null | undefined;
    const r = await pollWebMonitor({
      reminderId: "own-lead-vs-table",
      userId: "u",
      composeCondition: timedOnlySpec(),
      monitorState: {
        version: 1,
        items: {},
        boundSources: [],
        sourcePlan: emptyPlan,
      },
      watchOnce: false,
      skipExternalCache: true,
      defaultTimeZone: "Asia/Jerusalem",
      suppressNotify: true,
      now: new Date("2026-11-20T12:00:00.000Z"),
      searchImpl: async () => ({
        text,
        sources: [url],
        usage: null,
        raw: null,
      }),
      eventExtractImpl: async (input) => {
        modelCalls += 1;
        sawRegexHint = input.regexHintEventAt;
        return JSON.stringify({
          candidates: [
            {
              title: "הפועל פ״ת — בני יהודה",
              localDate: "2026-12-01",
              localTime: "19:45",
              timeZone: "Asia/Jerusalem",
              url,
              evidenceSnippet: "01/12/2026 19:45",
              temporalStatus: "upcoming",
              selectedForIntent: true,
            },
          ],
        });
      },
    });
    expect(modelCalls).toBeGreaterThan(0);
    expect(sawRegexHint).toBe(regexHit!.eventAtIso);
    expect(r.nextPrecise?.eventAtIso).toBe("2026-12-01T17:45:00.000Z");
    expect(r.nextPrecise?.eventAtIso).not.toBe(regexHit!.eventAtIso);
    const item = Object.values(r.monitorState.items)[0];
    expect(item?.attributes?.eventAtExtractedFrom).toBe("model_structured");
  });

  it("R1 conflict: regex hit + Model ambiguity → strip regex, no arm", async () => {
    const url = "https://www.football.org.il/team-games/?team_id=2173";
    const text = `${R1_MISLEAD_LEAD_AFTER_TABLE}\n${url}`;
    const regexHit = extractEventAtFromRetrievalText({
      text,
      sources: [url],
      defaultTimeZone: "Asia/Jerusalem",
    });
    expect(regexHit).not.toBeNull();

    const r = await pollWebMonitor({
      reminderId: "own-reject-regex",
      userId: "u",
      composeCondition: timedOnlySpec(),
      monitorState: {
        version: 1,
        items: {},
        boundSources: [],
        sourcePlan: emptyPlan,
      },
      watchOnce: false,
      skipExternalCache: true,
      defaultTimeZone: "Asia/Jerusalem",
      suppressNotify: true,
      now: new Date("2026-11-20T12:00:00.000Z"),
      searchImpl: async () => ({
        text,
        sources: [url],
        usage: null,
        raw: null,
      }),
      // Model refuses to trust the misleading lead / cannot pick confidently.
      eventExtractImpl: async () =>
        JSON.stringify({
          candidates: [
            {
              title: "ambiguous fixture page",
              localDate: "2026-11-28",
              localTime: "20:00",
              timeZone: "Asia/Jerusalem",
              evidenceSnippet: "28 בנובמבר 2026 בשעה 20:00",
              ambiguity: "lead summary conflicts with later dated rows",
              selectedForIntent: true,
            },
          ],
        }),
    });
    expect(r.nextPrecise).toBeNull();
    for (const st of Object.values(r.monitorState.items)) {
      expect(st.eventAt).toBeNull();
    }
  });

  it("numeric DD/MM multi-row → Model propose + Backend normalize", async () => {
    const url = "https://www.football.org.il/team-games/?team_id=2173";
    const r = await pollWebMonitor({
      reminderId: "own-ddmm",
      userId: "u",
      composeCondition: timedOnlySpec(),
      monitorState: {
        version: 1,
        items: {},
        boundSources: [],
        sourcePlan: emptyPlan,
      },
      watchOnce: false,
      skipExternalCache: true,
      defaultTimeZone: "Asia/Jerusalem",
      suppressNotify: true,
      now: new Date("2026-11-20T12:00:00.000Z"),
      searchImpl: async () => ({
        text: `${MULTI_FIXTURE_PROSE}\n${url}`,
        sources: [url],
        usage: null,
        raw: null,
      }),
      eventExtractImpl: async () =>
        JSON.stringify({
          candidates: [
            {
              title: "הפועל פ״ת — בני יהודה",
              localDate: "2026-12-01",
              localTime: "19:45",
              timeZone: "Asia/Jerusalem",
              url,
              evidenceSnippet: "01/12/2026 19:45",
              temporalStatus: "upcoming",
              selectedForIntent: true,
            },
          ],
        }),
    });
    expect(r.nextPrecise?.eventAtIso).toBe("2026-12-01T17:45:00.000Z");
    expect(r.nextPrecise?.minutesBefore).toBe(2880);
  });

  it("ungrounded evidence → reject", () => {
    const result = validateModelEventCandidate({
      proposal: {
        title: "Invented",
        localDate: "2026-12-01",
        localTime: "19:45",
        timeZone: "Asia/Jerusalem",
        evidenceSnippet: "kickoff under the purple moon at stadium Z",
        selectedForIntent: true,
      },
      now: new Date("2026-11-20T12:00:00.000Z"),
      corpus: MULTI_FIXTURE_PROSE,
    });
    expect(result.validation).toBe("rejected");
    if (result.validation === "rejected") {
      expect(result.reason).toBe("ungrounded_evidence");
    }
    expect(isEvidenceGroundedInCorpus("01/12/2026 19:45", MULTI_FIXTURE_PROSE)).toBe(
      true,
    );
  });

  it("ambiguous dated candidate → reject", () => {
    const result = validateModelEventCandidate({
      proposal: {
        title: "Maybe next",
        localDate: "2026-12-01",
        localTime: "19:45",
        timeZone: "Asia/Jerusalem",
        evidenceSnippet: "01/12/2026 19:45",
        ambiguity: "two equally plausible next fixtures",
        selectedForIntent: true,
      },
      now: new Date("2026-11-20T12:00:00.000Z"),
      corpus: MULTI_FIXTURE_PROSE,
    });
    expect(result.validation).toBe("rejected");
    if (result.validation === "rejected") {
      expect(result.reason).toBe("ambiguous");
    }
  });

  it("Model cannot identify → no precise arming", async () => {
    const url = "https://www.example.co.il/tba";
    const r = await pollWebMonitor({
      reminderId: "own-uncertain",
      userId: "u",
      composeCondition: timedOnlySpec(),
      monitorState: {
        version: 1,
        items: {},
        boundSources: [],
        sourcePlan: emptyPlan,
      },
      watchOnce: false,
      skipExternalCache: true,
      defaultTimeZone: "Asia/Jerusalem",
      suppressNotify: true,
      now: new Date("2026-11-20T12:00:00.000Z"),
      searchImpl: async () => ({
        text: `מועד יפורסם בהמשך\n${url}`,
        sources: [url],
        usage: null,
        raw: null,
      }),
      eventExtractImpl: async () => '{"candidates":[]}',
    });
    expect(r.nextPrecise).toBeNull();
  });

  it("valid single-event Model pick still arms", async () => {
    const url = "https://www.example.co.il/one";
    const text =
      "ההרשמה נפתחת ב-28 בנובמבר 2026 בשעה 19:00.\n" + url;
    const r = await pollWebMonitor({
      reminderId: "own-single",
      userId: "u",
      composeCondition: timedOnlySpec(),
      monitorState: {
        version: 1,
        items: {},
        boundSources: [],
        sourcePlan: emptyPlan,
      },
      watchOnce: false,
      skipExternalCache: true,
      defaultTimeZone: "Asia/Jerusalem",
      suppressNotify: true,
      now: new Date("2026-11-01T12:00:00.000Z"),
      searchImpl: async () => ({
        text,
        sources: [url],
        usage: null,
        raw: null,
      }),
      eventExtractImpl: async () =>
        JSON.stringify({
          candidates: [
            {
              title: "הרשמה",
              localDate: "2026-11-28",
              localTime: "19:00",
              timeZone: "Asia/Jerusalem",
              url,
              evidenceSnippet: "28 בנובמבר 2026 בשעה 19:00",
              temporalStatus: "upcoming",
              selectedForIntent: true,
            },
          ],
        }),
    });
    expect(r.nextPrecise?.eventAtIso).toBe("2026-11-28T17:00:00.000Z");
  });

  it("discover_new without trusted-clock does not call Model extract", async () => {
    let modelCalls = 0;
    const url = "https://www.example.co.il/item";
    await pollWebMonitor({
      reminderId: "own-discover-only",
      userId: "u",
      composeCondition: discoverOnlySpec(),
      monitorState: {
        version: 1,
        items: {},
        boundSources: [],
        sourcePlan: emptyPlan,
      },
      watchOnce: false,
      skipExternalCache: true,
      defaultTimeZone: "Asia/Jerusalem",
      suppressNotify: true,
      now: new Date("2026-11-20T12:00:00.000Z"),
      searchImpl: async () => ({
        text: `פריט חדש במעקב\n${url}`,
        sources: [url],
        usage: null,
        raw: null,
      }),
      eventExtractImpl: async () => {
        modelCalls += 1;
        return '{"candidates":[]}';
      },
    });
    expect(modelCalls).toBe(0);
  });
});
