/**
 * Wave 1 — generic UWM reliability (extract, arm, change/cancel notify, series).
 * Hapoel-like strings are fixtures only — no sports-specific logic.
 */
import { describe, expect, it } from "vitest";
import type { LlmWebMonitorCondition } from "@workee/shared";
import {
  extractEventAtFromRetrievalText,
  inferLocaleTimeZone,
} from "../src/services/uwm-event-at.js";
import { extractRawCandidates } from "../src/services/uwm-normalize.js";
import { pollWebMonitor } from "../src/services/semantic-web-monitor.service.js";
import {
  dualFireAt,
  isWithinPreciseCatchUp,
  phasePre,
} from "../src/services/uwm-schedule.js";
import type { UwmMonitorState } from "../src/services/uwm-types.js";
const emptyPlan: UwmMonitorState["sourcePlan"] = {
  coverage: "none",
  reason: "web_only",
  useWebDiscovery: true,
  primary: [{ id: "web_search", kind: "web_search", score: 1 }],
  secondary: [],
  requiredFacets: ["eventAt", "title"],
  facetCoverage: { eventAt: "web", title: "web" },
  reliabilityExpect: "low",
  decidedAt: new Date().toISOString(),
};

function timedSpec(
  overrides: Partial<LlmWebMonitorCondition> = {},
): LlmWebMonitorCondition {
  return {
    type: "web_monitor",
    intent: "תעדכני יומיים לפני הפריט הבא",
    canonicalQuery: "next scheduled item datetime",
    objectives: [
      { id: "next", kind: "discover_new" },
      { id: "t2d", kind: "time_before_event", minutesBefore: 2880 },
    ],
    evidenceMin: "observed",
    ...overrides,
  };
}

function fixtureSearch(items: unknown[], sources: string[]) {
  return async () => ({
    text: `UWM_FIXTURE_ITEMS: ${JSON.stringify(items)}\n\n`,
    sources,
    usage: null,
    raw: null,
  });
}

/** Prose + Model stub — timed watches must not rely on fixture/regex eventAt alone. */
function proseSearch(text: string, sources: string[]) {
  return async () => ({
    text,
    sources,
    usage: null,
    raw: null,
  });
}

function modelCandidates(
  rows: Array<{
    title: string;
    localDate: string;
    localTime: string;
    timeZone: string;
    url: string;
    evidenceSnippet: string;
    temporalStatus?: "upcoming" | "past";
    selectedForIntent?: boolean;
  }>,
) {
  return async () =>
    JSON.stringify({
      candidates: rows.map((r) => ({
        ...r,
        temporalStatus: r.temporalStatus ?? "upcoming",
        selectedForIntent: r.selectedForIntent ?? false,
      })),
    });
}

describe("Wave 1 eventAt extract (generic locale)", () => {
  it("Hapoel-like Hebrew date+time + .il source → absolute UTC", () => {
    const text =
      "המשחק הבא של הפועל פתח תקווה מול מכבי תל אביב ב-28 בנובמבר 2026 בשעה 19:00 בלומפילד.";
    const sources = [
      "https://www.football.org.il/team-details/team-games/?team_id=2173",
    ];
    const hit = extractEventAtFromRetrievalText({ text, sources });
    expect(hit).not.toBeNull();
    expect(hit!.eventAtIso).toBe("2026-11-28T17:00:00.000Z");
    expect(hit!.timeZone).toBe("Asia/Jerusalem");
    expect(["place_cue", "locale_default"]).toContain(hit!.timeZoneSource);
  });

  it("Hebrew registration prose without zone uses locale_default", () => {
    const hit = extractEventAtFromRetrievalText({
      text: "ההרשמה נפתחת ב-28 בנובמבר 2026 בשעה 19:00.",
      sources: ["https://example.com/register"],
    });
    expect(hit?.eventAtIso).toBe("2026-11-28T17:00:00.000Z");
    expect(hit?.timeZoneSource).toBe("locale_default");
  });

  it("date-only remains fail-closed", () => {
    expect(
      extractEventAtFromRetrievalText({
        text: "האירוע ב-28 בנובמבר 2026 בלבד ללא שעה.",
        sources: ["https://www.example.co.il/x"],
      }),
    ).toBeNull();
  });

  it("foreign zone still wins over locale_default", () => {
    const hit = extractEventAtFromRetrievalText({
      text: "המשחק ב-21 בנובמבר 2026 בשעה 21:00 לפי שעון מדריד.",
      sources: ["https://www.realmadrid.com/x"],
    });
    expect(hit?.timeZone).toBe("Europe/Madrid");
    expect(hit?.eventAtIso).toBe("2026-11-21T20:00:00.000Z");
  });

  it("inferLocaleTimeZone blocks when Madrid cues present", () => {
    expect(
      inferLocaleTimeZone("משחק במדריד בשעה 21:00", [
        "https://www.football.org.il/x",
      ]),
    ).toBeNull();
  });

  it("extractRawCandidates attaches eventAt from Hebrew prose + .il URL", () => {
    const rows = extractRawCandidates({
      text: "השקה ב-28 בנובמבר 2026 בשעה 10:00\nhttps://www.example.co.il/launch",
      sources: ["https://www.example.co.il/launch"],
    });
    expect(rows[0]?.eventAt).toBe("2026-11-28T08:00:00.000Z");
  });
});

describe("Wave 1 poll reliability", () => {
  it("arms nextPrecise from verified eventAt before remind window", async () => {
    const now = new Date("2026-11-20T12:00:00Z");
    const eventAt = "2026-11-28T17:00:00.000Z";
    const url = "https://www.example.co.il/next";
    const prose = `Next item scheduled 2026-11-28 17:00 UTC\n${url}`;
    const r = await pollWebMonitor({
      reminderId: "w1-arm",
      userId: "u",
      composeCondition: timedSpec(),
      monitorState: { version: 1, items: {}, boundSources: [], sourcePlan: emptyPlan },
      watchOnce: false,
      skipExternalCache: true,
      defaultTimeZone: "UTC",
      suppressNotify: true,
      now,
      searchImpl: proseSearch(prose, [url]),
      eventExtractImpl: modelCandidates([
        {
          title: "Next item",
          localDate: "2026-11-28",
          localTime: "17:00",
          timeZone: "UTC",
          url,
          evidenceSnippet: "2026-11-28 17:00",
          selectedForIntent: true,
        },
      ]),
    });
    expect(r.notify.shouldNotify).toBe(false);
    expect(r.nextPrecise?.eventAtIso).toBe(eventAt);
    expect(r.nextPrecise?.minutesBefore).toBe(2880);
    expect(r.nextPrecise?.fireAtIso).toBe("2026-11-26T17:00:00.000Z");
    // Discovery cadence sooner than T−2d → dual keeps discovery; precise stays armed.
    const discoveryNext = new Date(now.getTime() + 3 * 3600_000);
    const dual = dualFireAt(discoveryNext, r.nextPrecise!, now);
    expect(dual?.toISOString()).toBe(discoveryNext.toISOString());
    expect(r.nextPrecise!.fireAtIso > now.toISOString()).toBe(true);
  });

  it("catch-up window notifies once for time_before_event", async () => {
    const eventAt = "2026-11-28T17:00:00.000Z";
    const preciseFire = new Date("2026-11-26T17:00:00.000Z");
    const now = new Date("2026-11-26T18:00:00.000Z");
    const url = "https://www.example.co.il/a";
    const prose = `Item scheduled 2026-11-28 17:00 UTC\n${url}`;
    const extract = modelCandidates([
      {
        title: "Item",
        localDate: "2026-11-28",
        localTime: "17:00",
        timeZone: "UTC",
        url,
        evidenceSnippet: "2026-11-28 17:00",
        selectedForIntent: true,
      },
    ]);
    expect(
      isWithinPreciseCatchUp({
        now,
        preciseFireAt: preciseFire,
        eventAtIso: eventAt,
      }),
    ).toBe(true);
    const seeded = await pollWebMonitor({
      reminderId: "w1-cu",
      userId: "u",
      composeCondition: timedSpec({
        objectives: [
          { id: "t2d", kind: "time_before_event", minutesBefore: 2880 },
        ],
      }),
      monitorState: { version: 1, items: {}, boundSources: [], sourcePlan: emptyPlan },
      watchOnce: false,
      skipExternalCache: true,
      defaultTimeZone: "UTC",
      suppressNotify: true,
      now: new Date("2026-11-20T12:00:00Z"),
      searchImpl: proseSearch(prose, [url]),
      eventExtractImpl: extract,
    });
    const catchUp = await pollWebMonitor({
      reminderId: "w1-cu",
      userId: "u",
      composeCondition: timedSpec({
        objectives: [
          { id: "t2d", kind: "time_before_event", minutesBefore: 2880 },
        ],
      }),
      monitorState: seeded.monitorState,
      watchOnce: false,
      skipExternalCache: true,
      defaultTimeZone: "UTC",
      preciseOnly: true,
      now,
      searchImpl: proseSearch(prose, [url]),
      eventExtractImpl: extract,
    });
    expect(catchUp.notify.shouldNotify).toBe(true);
    expect(catchUp.notify.phase).toBe(phasePre("t2d", 2880));
  });

  it("DATA without eventAt still discovers / detects change", async () => {
    const now = new Date("2026-11-20T12:00:00Z");
    const discoverSpec = timedSpec({
      objectives: [{ id: "d1", kind: "discover_new" }],
    });
    const first = await pollWebMonitor({
      reminderId: "w1-noevt",
      userId: "u",
      composeCondition: discoverSpec,
      monitorState: { version: 1, items: {}, boundSources: [], sourcePlan: emptyPlan },
      watchOnce: false,
      skipExternalCache: true,
      defaultTimeZone: null,
      now,
      searchImpl: fixtureSearch(
        [
          {
            title: "Status page",
            url: "https://www.example.com/status",
            sourceUrls: ["https://www.example.com/status"],
            summary: "open",
            bodyFp: "open-v1",
            retrievalOk: true,
          },
        ],
        ["https://www.example.com/status"],
      ),
    });
    expect(first.notify.shouldNotify).toBe(true);
    expect(first.notify.phase).toMatch(/discovered/);
    expect(first.nextPrecise).toBeNull();

    const changeSpec = timedSpec({
      objectives: [
        { id: "c1", kind: "detect_change", changeAspects: ["content"] },
      ],
    });
    const changed = await pollWebMonitor({
      reminderId: "w1-noevt",
      userId: "u",
      composeCondition: changeSpec,
      monitorState: first.monitorState,
      lastReportSha: first.notify.fingerprint,
      watchOnce: false,
      skipExternalCache: true,
      defaultTimeZone: null,
      now: new Date("2026-11-20T13:00:00Z"),
      searchImpl: fixtureSearch(
        [
          {
            title: "Status page",
            url: "https://www.example.com/status",
            sourceUrls: ["https://www.example.com/status"],
            summary: "closed",
            bodyFp: "closed-v2",
            retrievalOk: true,
          },
        ],
        ["https://www.example.com/status"],
      ),
    });
    expect(changed.notify.shouldNotify).toBe(true);
    expect(changed.notify.phase).toMatch(/changed/);
    expect(changed.nextPrecise).toBeNull();
  });

  it("series: after first pre-notify, nextPrecise moves to next item", async () => {
    const now = new Date("2026-11-20T12:00:00Z");
    const urlA = "https://www.example.co.il/a";
    const urlB = "https://www.example.co.il/b";
    const prose =
      `Item A at 2026-11-21 18:00 UTC\n${urlA}\nItem B at 2026-11-22 18:00 UTC\n${urlB}`;
    const both = [
      {
        title: "Item A",
        localDate: "2026-11-21",
        localTime: "18:00",
        timeZone: "UTC",
        url: urlA,
        evidenceSnippet: "2026-11-21 18:00",
        selectedForIntent: true,
      },
      {
        title: "Item B",
        localDate: "2026-11-22",
        localTime: "18:00",
        timeZone: "UTC",
        url: urlB,
        evidenceSnippet: "2026-11-22 18:00",
        selectedForIntent: false,
      },
    ] as const;
    const r = await pollWebMonitor({
      reminderId: "w1-series",
      userId: "u",
      composeCondition: timedSpec({
        objectives: [
          { id: "t1", kind: "time_before_event", minutesBefore: 60 },
        ],
      }),
      monitorState: { version: 1, items: {}, boundSources: [], sourcePlan: emptyPlan },
      watchOnce: false,
      skipExternalCache: true,
      defaultTimeZone: "UTC",
      suppressNotify: true,
      now,
      searchImpl: proseSearch(prose, [urlA, urlB]),
      eventExtractImpl: modelCandidates([...both]),
    });
    expect(r.nextPrecise?.eventAtIso).toBe("2026-11-21T18:00:00.000Z");
    // After A is notified, re-select B uniquely for the next arm.
    const after = await pollWebMonitor({
      reminderId: "w1-series",
      userId: "u",
      composeCondition: timedSpec({
        objectives: [
          { id: "t1", kind: "time_before_event", minutesBefore: 60 },
        ],
      }),
      monitorState: r.monitorState,
      watchOnce: false,
      skipExternalCache: true,
      defaultTimeZone: "UTC",
      preciseOnly: true,
      now: new Date("2026-11-21T17:00:00.000Z"),
      searchImpl: proseSearch(prose, [urlA, urlB]),
      eventExtractImpl: modelCandidates([
        { ...both[0], selectedForIntent: false },
        { ...both[1], selectedForIntent: true },
      ]),
    });
    expect(after.notify.shouldNotify).toBe(true);
    expect(after.nextPrecise?.eventAtIso).toBe("2026-11-22T18:00:00.000Z");
  });
});
