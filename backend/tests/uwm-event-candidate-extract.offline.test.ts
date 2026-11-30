/**
 * Model-driven UWM event candidates — Backend validation + selection.
 * Hapoel multi-row is a regression fixture only (not sports-specific logic).
 *
 *   npm test -- tests/uwm-event-candidate-extract.offline.test.ts
 */
import { describe, expect, it } from "vitest";
import {
  extractValidatedEventCandidates,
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
      },
      now,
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
      },
      now,
    });
    expect(result.validation).toBe("rejected");
  });

  it("selects earliest upcoming; ignores past", () => {
    const past = validateModelEventCandidate({
      proposal: {
        title: "Past",
        localDate: "2026-11-28",
        localTime: "20:00",
        timeZone: "Asia/Jerusalem",
        selectedForIntent: true,
        temporalStatus: "past",
      },
      now,
    });
    const next = validateModelEventCandidate({
      proposal: {
        title: "Next",
        localDate: "2026-12-01",
        localTime: "19:45",
        timeZone: "Asia/Jerusalem",
        selectedForIntent: false,
        temporalStatus: "upcoming",
      },
      now,
    });
    const later = validateModelEventCandidate({
      proposal: {
        title: "Later",
        localDate: "2026-12-05",
        localTime: "21:00",
        timeZone: "Asia/Jerusalem",
        selectedForIntent: false,
      },
      now,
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
  });

  it("prefers model selected upcoming over earlier unselected", () => {
    const a = validateModelEventCandidate({
      proposal: {
        title: "Earlier other event",
        localDate: "2026-12-02",
        localTime: "18:00",
        timeZone: "Asia/Jerusalem",
        selectedForIntent: false,
      },
      now,
    });
    const b = validateModelEventCandidate({
      proposal: {
        title: "Intent match",
        localDate: "2026-12-10",
        localTime: "20:00",
        timeZone: "Asia/Jerusalem",
        selectedForIntent: true,
      },
      now,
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
            {
              title: "past row",
              localDate: "2026-11-28",
              localTime: "20:00",
              timeZone: "Asia/Jerusalem",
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
        text: "UWM_FIXTURE_ITEMS: " +
          JSON.stringify([
            {
              title: "מופע ג׳אז",
              url,
              sourceUrls: [url],
              eventAt,
              retrievalOk: true,
              attributes: {
                eventAtLocal: "2026-12-01T19:45",
                eventAtTimeZone: "Asia/Jerusalem",
              },
            },
          ]),
        sources: [url],
        usage: null,
        raw: null,
      }),
      eventExtractImpl: async () => '{"candidates":[]}',
    });
    expect(seeded.nextPrecise?.fireAtIso).toBe("2026-11-29T17:45:00.000Z");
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
        text: "UWM_FIXTURE_ITEMS: " +
          JSON.stringify([
            {
              title: "מופע ג׳אז",
              url,
              sourceUrls: [url],
              eventAt,
              retrievalOk: true,
              attributes: {
                eventAtLocal: "2026-12-01T19:45",
                eventAtTimeZone: "Asia/Jerusalem",
              },
            },
          ]),
        sources: [url],
        usage: null,
        raw: null,
      }),
      eventExtractImpl: async () => '{"candidates":[]}',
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
        text: "UWM_FIXTURE_ITEMS: " +
          JSON.stringify([
            {
              title: "Conference",
              url,
              sourceUrls: [url],
              eventAt: null,
              retrievalOk: true,
            },
          ]),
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
        text: "UWM_FIXTURE_ITEMS: " +
          JSON.stringify([
            {
              title: "Conference",
              url,
              sourceUrls: [url],
              eventAt,
              retrievalOk: true,
              attributes: {
                eventAtLocal: "2026-12-10T15:00",
                eventAtTimeZone: "UTC",
              },
            },
          ]),
        sources: [url],
        usage: null,
        raw: null,
      }),
      eventExtractImpl: async () => '{"candidates":[]}',
    });
    expect(armed.notify.shouldNotify).toBe(false);
    expect(armed.nextPrecise?.minutesBefore).toBe(2880);
    expect(armed.nextPrecise?.eventAtIso).toBe(eventAt);
    const discoveryNext = new Date(now.getTime() + 3 * 3600_000);
    const dual = dualFireAt(discoveryNext, armed.nextPrecise!, now);
    expect(dual?.toISOString()).toBe(discoveryNext.toISOString());
  });
});
