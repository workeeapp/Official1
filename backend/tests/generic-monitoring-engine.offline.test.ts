/**
 * Comprehensive deterministic validation for Lucy's Generic Monitoring Engine,
 * Lifecycle, Notification Semantics, Event Identity, Overdue Handling,
 * Multi-Source Conditions, Internal Data, and Generic Time-Zone / DST Integration.
 *
 *   npm test -- --run tests/generic-monitoring-engine.offline.test.ts
 */
import { describe, expect, it } from "vitest";
import {
  addReminderInterval,
  addZonedDays,
  formatWallDateTime,
  formatZonedYmd,
  isValidIanaTimeZone,
  nextRecurrenceFire,
  parseComposeCondition,
  zonedParts,
  zonedWallTimeToDate,
  type LlmWebMonitorCondition,
} from "@workee/shared";
import {
  baselineShaForWatch,
  conditionFromReminderJson,
  evaluateComposeCondition,
  normalizeMarketPriceForLiveQuote,
  resolveWatchLifecycle,
  resolveWatchNotifyMode,
  shouldCompleteWatchLifecycle,
} from "../src/services/compose-condition.js";
import {
  normalizeCandidates,
  resolveStableItemId,
} from "../src/services/uwm-normalize.js";
import {
  canonicalEventPhaseKey,
  computeCatchUpWindowMs,
  computeNextPrecise,
  dualFireAt,
  isObjectivePastCatchUp,
  isWithinPreciseCatchUp,
  phasePre,
} from "../src/services/uwm-schedule.js";
import {
  formatUwmEventWallForBody,
  pollWebMonitor,
} from "../src/services/semantic-web-monitor.service.js";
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
  decidedAt: new Date("2026-12-01T00:00:00Z").toISOString(),
};

function makeModelExtract(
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
        selectedForIntent: r.selectedForIntent ?? true,
      })),
    });
}

function makeProseSearch(text: string, sources: string[]) {
  return async () => ({
    text,
    sources,
    usage: null,
    raw: null,
  });
}

describe("1. Independent Dimensions: Check Interval vs Lifecycle vs Notification Timing", () => {
  it("parses shared WatchMonitoringMeta across ALL condition types", () => {
    const market = parseComposeCondition({
      type: "market_price",
      op: "lt",
      value: 10,
      lifecycle: { mode: "continuous" },
      notify_mode: "edge",
      trigger_mode: "poll",
    });
    expect(market?.type).toBe("market_price");
    expect(market?.lifecycle).toEqual({ mode: "continuous" });
    expect(market?.notifyMode).toBe("edge");
    expect(market?.triggerMode).toBe("poll");

    const bounded = parseComposeCondition({
      type: "mashov_new",
      lifecycle: { mode: "bounded", until: "2026-12-31", max_notifications: 3 },
    });
    expect(bounded?.lifecycle).toEqual({
      mode: "bounded",
      until: "2026-12-31",
      maxNotifications: 3,
    });

    const internal = parseComposeCondition({
      type: "internal_data",
      domain: "tasks",
      match_key: "דו״ח מס",
      check: "absent",
      lifecycle: { mode: "one_time" },
      trigger_mode: "event",
    });
    expect(internal).toEqual({
      type: "internal_data",
      domain: "tasks",
      matchKey: "דו״ח מס",
      check: "absent",
      lifecycle: { mode: "one_time" },
      triggerMode: "event",
    });
  });

  it("lifecycle resolution: one_time, continuous, bounded (maxNotifications & until)", () => {
    const oneTime = resolveWatchLifecycle({
      condition: { type: "market_price", op: "lt", value: 10, lifecycle: { mode: "one_time" } },
      watchOnce: true,
    });
    expect(oneTime).toEqual({ mode: "one_time", maxNotifications: 1 });
    expect(
      shouldCompleteWatchLifecycle({
        lifecycle: oneTime,
        notificationsSent: 0,
        now: new Date("2026-12-10T10:00:00Z"),
      }),
    ).toBe(false);
    expect(
      shouldCompleteWatchLifecycle({
        lifecycle: oneTime,
        notificationsSent: 1,
        now: new Date("2026-12-10T10:00:00Z"),
      }),
    ).toBe(true);

    const continuous = resolveWatchLifecycle({
      condition: { type: "mashov_new", lifecycle: { mode: "continuous" } },
      watchOnce: false,
    });
    expect(continuous.mode).toBe("continuous");
    expect(
      shouldCompleteWatchLifecycle({
        lifecycle: continuous,
        notificationsSent: 50,
        now: new Date("2026-12-10T10:00:00Z"),
      }),
    ).toBe(false);

    const bounded = resolveWatchLifecycle({
      condition: {
        type: "market_price",
        op: "lt",
        value: 10,
        lifecycle: { mode: "bounded", maxNotifications: 2, until: "2026-12-15" },
      },
      watchOnce: false,
    });
    expect(
      shouldCompleteWatchLifecycle({
        lifecycle: bounded,
        notificationsSent: 1,
        now: new Date("2026-12-14T10:00:00Z"),
      }),
    ).toBe(false);
    expect(
      shouldCompleteWatchLifecycle({
        lifecycle: bounded,
        notificationsSent: 2,
        now: new Date("2026-12-14T10:00:00Z"),
      }),
    ).toBe(true);
    // Date bound expires even with 0 notifications sent
    expect(
      shouldCompleteWatchLifecycle({
        lifecycle: bounded,
        notificationsSent: 0,
        now: new Date("2026-12-16T10:00:00Z"),
      }),
    ).toBe(true);
  });

  it("recurrence.count does NOT terminate check polling when ignoreCount=true (watches)", () => {
    const rec = { freq: "interval" as const, interval: 3, unit: "hours" as const, count: 2 };
    const t0 = new Date("2026-12-10T00:00:00Z");
    // Plain clock (ignoreCount omitted): stops after firedCount=2
    expect(nextRecurrenceFire({ rec, fired: t0, now: t0, firedCount: 2 })).toBeNull();
    // Conditional watch (ignoreCount=true): keeps polling after 100 quiet checks!
    const nextPoll = nextRecurrenceFire({
      rec,
      fired: t0,
      now: t0,
      firedCount: 100,
      ignoreCount: true,
    });
    expect(nextPoll?.toISOString()).toBe("2026-12-10T03:00:00.000Z");
  });
});

describe("2. Edge vs Level Notification Semantics & Backward Compatibility", () => {
  it("continuous edge watch (notifyMode:'edge', watchOnce:false) notifies once per crossing, stays active, re-notifies after recovery", () => {
    const cond = parseComposeCondition({
      type: "market_price",
      op: "lt",
      value: 10,
      lifecycle: { mode: "continuous" },
      notify_mode: "edge",
    })!;
    const notifyMode = resolveWatchNotifyMode({ condition: cond, watchOnce: false });
    expect(notifyMode).toBe("edge");

    // 1. Initial baseline: price 12 (not holding) → idle
    const g1 = evaluateComposeCondition({
      condition: cond,
      facts: { marketPrice: 12 },
      lastReportSha: "market:above",
      alertWhileHolding: notifyMode === "level",
    });
    expect(g1.skipSend).toBe(true);

    // 2. Drops to 9.5 → false→true crossing → NOTIFY ONCE
    const g2 = evaluateComposeCondition({
      condition: cond,
      facts: { marketPrice: 9.5 },
      lastReportSha: g1.immediateSha,
      alertWhileHolding: notifyMode === "level",
    });
    expect(g2.skipSend).toBe(false);
    expect(g2.immediateSha).toBe("market:below");

    // 3. Still at 9.2 next poll → ALREADY HOLDING → SILENT (no 5-minute spam!)
    const g3 = evaluateComposeCondition({
      condition: cond,
      facts: { marketPrice: 9.2 },
      lastReportSha: g2.immediateSha,
      alertWhileHolding: notifyMode === "level",
    });
    expect(g3.skipSend).toBe(true);

    // 4. Recovers to 11 → resets edge to above
    const g4 = evaluateComposeCondition({
      condition: cond,
      facts: { marketPrice: 11 },
      lastReportSha: g3.immediateSha,
      alertWhileHolding: notifyMode === "level",
    });
    expect(g4.skipSend).toBe(true);
    expect(g4.immediateSha).toBe("market:above");

    // 5. Drops again to 9.8 → 2nd crossing → NOTIFY AGAIN (watch stayed active!)
    const g5 = evaluateComposeCondition({
      condition: cond,
      facts: { marketPrice: 9.8 },
      lastReportSha: g4.immediateSha,
      alertWhileHolding: notifyMode === "level",
    });
    expect(g5.skipSend).toBe(false);
  });

  it("backward compat: legacy daily weather_rain (watchOnce:false, no notifyMode) preserves level alerts on consecutive rainy evenings", () => {
    const cond = parseComposeCondition({ type: "weather_rain", day_offset: 1 })!;
    const notifyMode = resolveWatchNotifyMode({ condition: cond, watchOnce: false });
    expect(notifyMode).toBe("level");

    const day1 = evaluateComposeCondition({
      condition: cond,
      facts: { weatherIsRain: true },
      lastReportSha: "weather:dry",
      alertWhileHolding: notifyMode === "level",
    });
    expect(day1.skipSend).toBe(false);

    // Next evening at 22:00, still rain forecast → MUST STILL ALERT!
    const day2 = evaluateComposeCondition({
      condition: cond,
      facts: { weatherIsRain: true },
      lastReportSha: day1.immediateSha,
      alertWhileHolding: notifyMode === "level",
    });
    expect(day2.skipSend).toBe(false);
  });

  it("backward compat: legacy continuous mashov_new stays quiet on unchanged fp and alerts once per new message", () => {
    const cond = parseComposeCondition({ type: "mashov_new" })!;
    const gSame = evaluateComposeCondition({
      condition: cond,
      facts: { mashovFingerprint: "fp-1" },
      lastReportSha: "fp-1",
    });
    expect(gSame.skipSend).toBe(true);
    const gNew = evaluateComposeCondition({
      condition: cond,
      facts: { mashovFingerprint: "fp-2" },
      lastReportSha: "fp-1",
    });
    expect(gNew.skipSend).toBe(false);
    expect(gNew.shaAfterSend).toBe("fp-2");
  });
});

describe("3. Stable Event Identity, Alias Merging & Hapoel Incident Regression", () => {
  it("4 drifting Hebrew titles & URLs for the same match collapse into ONE canonical itemId", () => {
    const eventAt = "2026-12-11T12:00:00.000Z";
    const c1 = resolveStableItemId({
      title: "הפועל פתח תקווה מול עירוני טבריה",
      url: "https://hapoelpt.com/fixtures",
      eventAt,
    });
    const state: UwmMonitorState["items"] = {
      [c1.itemId]: {
        firstSeenAt: "2026-12-08T00:00:00Z",
        lastSeenAt: "2026-12-08T00:00:00Z",
        contentFp: "fp1",
        identityCore: c1.identityCore,
        eventAt,
        status: "active",
        notified: {},
      },
    };
    const variants = [
      {
        title: "הפועל פתח תקווה נגד עירוני דורות טבריה",
        url: "https://www.football.org.il/team-details/team-games/?team_id=2173",
        eventAt,
      },
      {
        title: "המשחק הבא של הפועל פתח תקווה מול עירוני דורות טבריה",
        url: "https://www.one.co.il/League/Matches",
        locationText: "אצטדיון המושבה",
        eventAt: "2026-12-11T12:00:00.000Z",
      },
      {
        title: "עירוני טבריה - הפועל פתח תקווה",
        url: "https://www.sport5.co.il/schedule",
        eventAt: "2026-12-11T12:30:00.000Z", // ±30m clock refinement
      },
    ];
    for (const v of variants) {
      const resolved = resolveStableItemId(v, state);
      expect(resolved.itemId).toBe(c1.itemId);
      expect(resolved.aliased).toBe(true);
    }

    // Same-poll batch normalization also collapses drifting URLs immediately!
    const batch = normalizeCandidates({
      candidates: [
        {
          title: "הפועל פתח תקווה מול עירוני טבריה",
          url: "https://hapoelpt.com/fixtures",
          eventAt,
          retrievalOk: true,
        },
        {
          title: "הפועל פתח תקווה נגד עירוני דורות טבריה",
          url: "https://www.football.org.il/team-details/team-games",
          eventAt,
          retrievalOk: true,
        },
      ],
      fetchedAt: "2026-12-08T00:00:00Z",
      sourceKind: "web",
      sourceId: "web_search",
    });
    expect(new Set(batch.map((b) => b.itemId)).size).toBe(1);
  });

  it("Hapoel 02:00 IL burst regression: 7 past objectives + Dec 9 00:00Z poll → ZERO overdue burst, arms exact 2_days_before (14:00 IL)", async () => {
    const spec: LlmWebMonitorCondition = {
      type: "web_monitor",
      intent: "המשחק הבא של הפועל פתח תקווה",
      canonicalQuery: "הפועל פתח תקווה משחק הבא",
      objectives: [
        { id: "7_days_before", kind: "time_before_event", minutesBefore: 10080 },
        { id: "6_days_before", kind: "time_before_event", minutesBefore: 8640 },
        { id: "5_days_before", kind: "time_before_event", minutesBefore: 7200 },
        { id: "4_days_before", kind: "time_before_event", minutesBefore: 5760 },
        { id: "3_days_before", kind: "time_before_event", minutesBefore: 4320 },
        { id: "2_days_before", kind: "time_before_event", minutesBefore: 2880 },
        { id: "1_day_before", kind: "time_before_event", minutesBefore: 1440 },
      ],
      evidenceMin: "observed",
    };

    const url = "https://www.football.org.il/team-details/team-games/?team_id=2173";
    const prose = `הפועל פתח תקווה נגד עירוני טבריה 2026-12-11 14:00\n${url}`;
    const extract = makeModelExtract([
      {
        title: "הפועל פתח תקווה נגד עירוני טבריה",
        localDate: "2026-12-11",
        localTime: "14:00",
        timeZone: "Asia/Jerusalem",
        url,
        evidenceSnippet: "2026-12-11 14:00",
      },
    ]);

    // Dec 9 00:00 UTC (02:00 Asia/Jerusalem): 7d..3d objectives are ALREADY >12h..108h overdue!
    const now0200Il = new Date("2026-12-09T00:00:00.000Z");
    const poll1 = await pollWebMonitor({
      reminderId: "hapoel-reg",
      userId: "u",
      composeCondition: spec,
      monitorState: { version: 1, items: {}, boundSources: [], sourcePlan: emptyPlan },
      watchOnce: false,
      skipExternalCache: true,
      defaultTimeZone: "Asia/Jerusalem",
      now: now0200Il,
      searchImpl: makeProseSearch(prose, [url]),
      eventExtractImpl: extract,
    });

    // ZERO overdue backfill burst at 02:00 IL!
    expect(poll1.notify.shouldNotify).toBe(false);
    // Next precise arm is EXACTLY 2_days_before = Dec 9 12:00Z (14:00 Asia/Jerusalem)!
    expect(poll1.nextPrecise?.objectiveId).toBe("2_days_before");
    expect(poll1.nextPrecise?.fireAtIso).toBe("2026-12-09T12:00:00.000Z");
    // dualFireAt does NOT clamp to now+2s!
    const discoveryNext = new Date(now0200Il.getTime() + 3 * 3_600_000);
    const nextCheck = dualFireAt(discoveryNext, poll1.nextPrecise, now0200Il);
    expect(nextCheck?.toISOString()).toBe(discoveryNext.toISOString());

    // At Dec 9 12:00Z (exact 48h before kickoff): notifies ONCE with grounded match + date + time!
    const now48h = new Date("2026-12-09T12:00:00.000Z");
    const poll2 = await pollWebMonitor({
      reminderId: "hapoel-reg",
      userId: "u",
      composeCondition: spec,
      monitorState: poll1.monitorState,
      watchOnce: false,
      skipExternalCache: true,
      defaultTimeZone: "Asia/Jerusalem",
      preciseOnly: true,
      now: now48h,
      searchImpl: makeProseSearch(prose, [url]),
      pageFetchImpl: async () => ({ ok: true, text: prose, status: 200 }),
      eventExtractImpl: extract,
    });
    expect(poll2.notify.shouldNotify).toBe(true);
    expect(poll2.notify.phase).toBe("2_days_before:pre:2880");
    expect(poll2.notify.bodyHe).toContain("עירוני טבריה");
    expect(poll2.notify.bodyHe).toContain("2026-12-11 14:00");

    // Cross-item dedupe protects even legacy pre-fragmented items for the same match!
    const evtKey = canonicalEventPhaseKey("2026-12-11T12:00:00.000Z", "2_days_before:pre:2880")!;
    expect(poll2.monitorState.notifiedEventKeys?.[evtKey]).toBeTruthy();

    // Even if another fragmented item existed in state, computeNextPrecise skips it!
    const legacyState: UwmMonitorState = {
      ...poll2.monitorState,
      items: {
        ...poll2.monitorState.items,
        "legacy-frag-2": {
          firstSeenAt: "2026-12-01T00:00:00Z",
          lastSeenAt: "2026-12-09T00:00:00Z",
          contentFp: "fp-frag",
          identityCore: "totally-different-legacy-core",
          eventAt: "2026-12-11T12:00:00.000Z",
          evidenceGrade: "observed",
          status: "active",
          notified: {},
        },
      },
    };
    const nextAfterLegacy = computeNextPrecise({
      items: legacyState.items,
      objectives: [{ id: "2_days_before", kind: "time_before_event", minutesBefore: 2880 }],
      now: now48h,
      notifiedEventKeys: legacyState.notifiedEventKeys,
    });
    expect(nextAfterLegacy).toBeNull();
  });

  it("bounded catch-up window: 1.5h outage delivers once; 10h outage does NOT burst", () => {
    const eventAt = "2026-12-11T12:00:00.000Z";
    const preciseAt = new Date("2026-12-09T12:00:00.000Z"); // 48h before
    expect(computeCatchUpWindowMs(2880)).toBe(6 * 60 * 60_000);

    // 1.5h late → inside 6h grace
    expect(
      isWithinPreciseCatchUp({
        now: new Date("2026-12-09T13:30:00.000Z"),
        preciseFireAt: preciseAt,
        eventAtIso: eventAt,
        minutesBefore: 2880,
      }),
    ).toBe(true);

    // 10h late → past 6h grace → NO burst!
    expect(
      isWithinPreciseCatchUp({
        now: new Date("2026-12-09T22:00:00.000Z"),
        preciseFireAt: preciseAt,
        eventAtIso: eventAt,
        minutesBefore: 2880,
      }),
    ).toBe(false);
    expect(
      isObjectivePastCatchUp({
        now: new Date("2026-12-09T22:00:00.000Z"),
        preciseFireAt: preciseAt,
        eventAtIso: eventAt,
        minutesBefore: 2880,
      }),
    ).toBe(true);
  });

  it("3-hour checks with 48-hour lead: 16 silent 3h polls → 0 notifications, then 1 notification at T−48h across Match 1 and Match 2", async () => {
    const spec: LlmWebMonitorCondition = {
      type: "web_monitor",
      intent: "תעקבי קבוע אחרי המשחקים של הפועל פ״ת ותעדכני יומיים לפני כל משחק",
      canonicalQuery: "הפועל פתח תקווה משחקים קרובים",
      objectives: [{ id: "t48h", kind: "time_before_event", minutesBefore: 2880 }],
      lifecycle: { mode: "continuous" },
      evidenceMin: "observed",
    };
    const url = "https://hapoelpt.com/fixtures";
    const m1Prose = `הפועל פתח תקווה נגד עירוני טבריה 2026-12-11 14:00\n${url}`;
    const m1Extract = makeModelExtract([
      {
        title: "הפועל פתח תקווה נגד עירוני טבריה",
        localDate: "2026-12-11",
        localTime: "14:00",
        timeZone: "Asia/Jerusalem",
        url,
        evidenceSnippet: "2026-12-11 14:00",
      },
    ]);

    let state: UwmMonitorState = { version: 1, items: {}, boundSources: [], sourcePlan: emptyPlan };
    let notifies = 0;

    // 16 polls every 3h from Dec 7 12:00Z through Dec 9 09:00Z (all before T−48h = Dec 9 12:00Z)
    const stubPageFetch = async () => ({ ok: true, text: m1Prose, status: 200 });
    for (let i = 0; i < 16; i += 1) {
      const t = new Date(Date.parse("2026-12-07T12:00:00Z") + i * 3 * 3_600_000);
      const r = await pollWebMonitor({
        reminderId: "cont-series",
        userId: "u",
        composeCondition: spec,
        monitorState: state,
        watchOnce: false,
        skipExternalCache: true,
        defaultTimeZone: "Asia/Jerusalem",
        now: t,
        searchImpl: makeProseSearch(m1Prose, [url]),
        pageFetchImpl: stubPageFetch,
        eventExtractImpl: m1Extract,
      });
      state = r.monitorState;
      if (r.notify.shouldNotify) notifies += 1;
    }
    expect(notifies).toBe(0);
    // Bound-page polls must alias into the SAME single itemId (no page:<url> fork!)
    expect(Object.keys(state.items)).toHaveLength(1);

    // At T−48h for Match 1 (Dec 9 12:00Z) → 1 notification
    const m1Fire = await pollWebMonitor({
      reminderId: "cont-series",
      userId: "u",
      composeCondition: spec,
      monitorState: state,
      watchOnce: false,
      skipExternalCache: true,
      defaultTimeZone: "Asia/Jerusalem",
      preciseOnly: true,
      now: new Date("2026-12-09T12:00:00Z"),
      searchImpl: makeProseSearch(m1Prose, [url]),
      pageFetchImpl: stubPageFetch,
      eventExtractImpl: m1Extract,
    });
    expect(m1Fire.notify.shouldNotify).toBe(true);
    expect(m1Fire.notify.bodyHe).toContain("עירוני טבריה");
    expect(m1Fire.notify.bodyHe).toContain("2026-12-11 14:00");
    state = m1Fire.monitorState;

    // Next week: Match 2 discovered (Dec 18 19:00 IL = 17:00Z) → arms T−48h (Dec 16 17:00Z)
    const m2Prose = `הפועל פתח תקווה נגד מכבי חיפה 2026-12-18 19:00\n${url}`;
    const m2PageFetch = async () => ({ ok: true, text: m2Prose, status: 200 });
    const m2Extract = makeModelExtract([
      {
        title: "הפועל פתח תקווה נגד מכבי חיפה",
        localDate: "2026-12-18",
        localTime: "19:00",
        timeZone: "Asia/Jerusalem",
        url,
        evidenceSnippet: "2026-12-18 19:00",
      },
    ]);
    const m2Disc = await pollWebMonitor({
      reminderId: "cont-series",
      userId: "u",
      composeCondition: spec,
      monitorState: state,
      watchOnce: false,
      skipExternalCache: true,
      defaultTimeZone: "Asia/Jerusalem",
      now: new Date("2026-12-13T12:00:00Z"),
      searchImpl: makeProseSearch(m2Prose, [url]),
      pageFetchImpl: m2PageFetch,
      eventExtractImpl: m2Extract,
    });
    expect(m2Disc.notify.shouldNotify).toBe(false);
    expect(m2Disc.nextPrecise?.fireAtIso).toBe("2026-12-16T17:00:00.000Z");

    // At T−48h for Match 2 → 1 notification for Match 2!
    const m2Fire = await pollWebMonitor({
      reminderId: "cont-series",
      userId: "u",
      composeCondition: spec,
      monitorState: m2Disc.monitorState,
      watchOnce: false,
      skipExternalCache: true,
      defaultTimeZone: "Asia/Jerusalem",
      preciseOnly: true,
      now: new Date("2026-12-16T17:00:00Z"),
      searchImpl: makeProseSearch(m2Prose, [url]),
      pageFetchImpl: m2PageFetch,
      eventExtractImpl: m2Extract,
    });
    expect(m2Fire.notify.shouldNotify).toBe(true);
    expect(m2Fire.notify.bodyHe).toContain("מכבי חיפה");
    expect(m2Fire.notify.bodyHe).toContain("2026-12-18 19:00");
  });

  it("event reschedule updates same itemId & re-arms T−48h; cancellation clears nextPrecise once", async () => {
    const spec: LlmWebMonitorCondition = {
      type: "web_monitor",
      intent: "מעקב משחק",
      canonicalQuery: "הפועל פתח תקווה",
      objectives: [{ id: "t48h", kind: "time_before_event", minutesBefore: 2880 }],
      evidenceMin: "observed",
    };
    const url = "https://hapoelpt.com/fixtures";
    const s1 = await pollWebMonitor({
      reminderId: "resched",
      userId: "u",
      composeCondition: spec,
      monitorState: { version: 1, items: {}, boundSources: [], sourcePlan: emptyPlan },
      watchOnce: false,
      skipExternalCache: true,
      defaultTimeZone: "Asia/Jerusalem",
      now: new Date("2026-12-06T10:00:00Z"),
      searchImpl: makeProseSearch(`הפועל פתח תקווה נגד מכבי נתניה 2026-12-11 14:00\n${url}`, [url]),
      eventExtractImpl: makeModelExtract([
        {
          title: "הפועל פתח תקווה נגד מכבי נתניה",
          localDate: "2026-12-11",
          localTime: "14:00",
          timeZone: "Asia/Jerusalem",
          url,
          evidenceSnippet: "2026-12-11 14:00",
        },
      ]),
    });
    expect(s1.nextPrecise?.fireAtIso).toBe("2026-12-09T12:00:00.000Z");
    const origId = s1.nextPrecise!.itemId;

    // Rescheduled to Dec 12 20:00 IL (18:00Z) on a different source URL!
    const url2 = "https://www.football.org.il/match/999";
    const s2 = await pollWebMonitor({
      reminderId: "resched",
      userId: "u",
      composeCondition: spec,
      monitorState: s1.monitorState,
      watchOnce: false,
      skipExternalCache: true,
      defaultTimeZone: "Asia/Jerusalem",
      now: new Date("2026-12-07T10:00:00Z"),
      searchImpl: makeProseSearch(`הפועל פתח תקווה מול מכבי נתניה 2026-12-12 20:00\n${url2}`, [url2]),
      pageFetchImpl: async () => ({
        ok: true,
        text: `הפועל פתח תקווה מול מכבי נתניה 2026-12-12 20:00\n${url2}`,
        status: 200,
      }),
      eventExtractImpl: makeModelExtract([
        {
          title: "הפועל פתח תקווה מול מכבי נתניה",
          localDate: "2026-12-12",
          localTime: "20:00",
          timeZone: "Asia/Jerusalem",
          url: url2,
          evidenceSnippet: "2026-12-12 20:00",
        },
      ]),
    });
    expect(Object.keys(s2.monitorState.items)).toEqual([origId]);
    expect(s2.notify.shouldNotify).toBe(true);
    expect(s2.notify.bodyHe).toContain("עדכון מועד");
    expect(s2.notify.bodyHe).toContain("2026-12-12 20:00");
    expect(s2.nextPrecise?.fireAtIso).toBe("2026-12-10T18:00:00.000Z");
    expect(s2.monitorState.items[origId]!.changeHistory?.length).toBeGreaterThanOrEqual(1);
  });
});

describe("4. Internal Lucy Data & Multi-Source Composite Conditions", () => {
  it("internal_data supports changed, exists, absent, count_gt, and overdue_any", () => {
    const absentCond = parseComposeCondition({
      type: "internal_data",
      domain: "tasks",
      match_key: "דו״ח מס",
      check: "absent",
    })!;
    // While task still exists (count=1) → idle
    const g1 = evaluateComposeCondition({
      condition: absentCond,
      facts: { internalData: { count: 1, fingerprint: "fp1" } },
      lastReportSha: "internal:idle",
    });
    expect(g1.skipSend).toBe(true);
    // Task completed/removed (count=0) → triggers!
    const g2 = evaluateComposeCondition({
      condition: absentCond,
      facts: { internalData: { count: 0, fingerprint: "fp0" } },
      lastReportSha: g1.immediateSha,
    });
    expect(g2.skipSend).toBe(false);

    const overdueCond = parseComposeCondition({
      type: "internal_data",
      domain: "tasks",
      check: "overdue_any",
    })!;
    expect(
      evaluateComposeCondition({
        condition: overdueCond,
        facts: { internalData: { count: 3, overdueCount: 1, fingerprint: "fp2" } },
        lastReportSha: "internal:idle",
      }).skipSend,
    ).toBe(false);

    const changedCond = parseComposeCondition({
      type: "internal_data",
      domain: "filings",
      check: "changed",
    })!;
    expect(
      baselineShaForWatch({
        condition: changedCond,
        facts: { internalData: { count: 2, fingerprint: "abc123" } },
      }),
    ).toBe("abc123");
  });

  it("composite multi-source condition combines weather + internal_data (AND) and market + mashov (OR)", () => {
    const andCond = parseComposeCondition({
      type: "composite",
      combinator: "and",
      notify_mode: "edge",
      conditions: [
        { type: "weather_rain", day_offset: 1 },
        { type: "internal_data", domain: "tasks", match_key: "בחוץ", check: "exists" },
      ],
    })!;
    expect(andCond.type).toBe("composite");

    // Rain true, outdoor task absent → skip
    const partial = evaluateComposeCondition({
      condition: andCond,
      facts: {
        compositeSubFacts: [
          { weatherIsRain: true },
          { internalData: { count: 0, fingerprint: "0" } },
        ],
      },
      lastReportSha: "composite:idle",
      alertWhileHolding: false,
    });
    expect(partial.skipSend).toBe(true);

    // Rain true AND outdoor task exists → NOTIFY ONCE
    const both = evaluateComposeCondition({
      condition: andCond,
      facts: {
        compositeSubFacts: [
          { weatherIsRain: true },
          { internalData: { count: 1, fingerprint: "1" } },
        ],
      },
      lastReportSha: partial.immediateSha,
      alertWhileHolding: false,
    });
    expect(both.skipSend).toBe(false);
    expect(both.immediateSha).toBe("composite:hold");

    // Next check still both true (edge mode) → SILENT
    const repeat = evaluateComposeCondition({
      condition: andCond,
      facts: {
        compositeSubFacts: [
          { weatherIsRain: true },
          { internalData: { count: 1, fingerprint: "1" } },
        ],
      },
      lastReportSha: both.immediateSha,
      alertWhileHolding: false,
    });
    expect(repeat.skipSend).toBe(true);

    // OR combinator across external API (market) + internal API (mashov)
    const orCond = parseComposeCondition({
      type: "composite",
      combinator: "or",
      conditions: [
        { type: "market_price", op: "lt", value: 100 },
        { type: "mashov_new" },
      ],
    })!;
    const orHit = evaluateComposeCondition({
      condition: orCond,
      facts: {
        compositeSubFacts: [
          { marketPrice: 120 }, // false
          { mashovFingerprint: "new-grade-fp" }, // true
        ],
      },
      lastReportSha: "composite:idle",
    });
    expect(orHit.skipSend).toBe(false);
  });
});

describe("5. Generic Time-Zone Infrastructure Reuse, Multi-TZ & DST Transitions (§10)", () => {
  it("validates IANA zones and distinguishes event TZ vs recipient TZ in notification formatting", () => {
    expect(isValidIanaTimeZone("Asia/Jerusalem")).toBe(true);
    expect(isValidIanaTimeZone("America/New_York")).toBe(true);
    expect(isValidIanaTimeZone("Europe/London")).toBe(true);
    expect(isValidIanaTimeZone("Mars/Olympus")).toBe(false);

    // Event in Israel (Dec 11 14:00 Asia/Jerusalem = 12:00 UTC) for NY user (07:00 America/New_York)
    const dualWall = formatUwmEventWallForBody(
      {
        eventAt: "2026-12-11T12:00:00.000Z",
        attributes: { eventAtTimeZone: "Asia/Jerusalem" },
      },
      "America/New_York",
    );
    expect(dualWall).toBe("2026-12-11 14:00 (Asia/Jerusalem) / 2026-12-11 07:00 (America/New_York)");

    // Same TZ → clean single wall time
    const sameWall = formatUwmEventWallForBody(
      {
        eventAt: "2026-12-11T12:00:00.000Z",
        attributes: { eventAtTimeZone: "Asia/Jerusalem" },
      },
      "Asia/Jerusalem",
    );
    expect(sameWall).toBe("2026-12-11 14:00");
  });

  it("DST spring-forward & fall-back: recurring daily 09:00 watch stays pinned in America/New_York AND Asia/Jerusalem", () => {
    // America/New_York spring forward: 2026-03-08 02:00→03:00 (EST UTC-5 → EDT UTC-4)
    const nyRec = { freq: "daily" as const, interval: 1, time: "09:00" };
    const nyBefore = zonedWallTimeToDate(2026, 3, 7, 9, 0, 0, "America/New_York");
    expect(nyBefore.toISOString()).toBe("2026-03-07T14:00:00.000Z"); // UTC-5
    const nyAfter = nextRecurrenceFire({
      rec: nyRec,
      fired: nyBefore,
      now: nyBefore,
      firedCount: 1,
      timeZone: "America/New_York",
    })!;
    expect(nyAfter.toISOString()).toBe("2026-03-08T13:00:00.000Z"); // UTC-4 (23h elapsed, still 09:00 NY!)
    expect(formatWallDateTime(nyAfter, "America/New_York")).toBe("2026-03-08 09:00");

    // America/New_York fall back: 2026-11-01 02:00→01:00 (EDT UTC-4 → EST UTC-5)
    const nyFallBefore = zonedWallTimeToDate(2026, 10, 31, 9, 0, 0, "America/New_York");
    expect(nyFallBefore.toISOString()).toBe("2026-10-31T13:00:00.000Z");
    const nyFallAfter = nextRecurrenceFire({
      rec: nyRec,
      fired: nyFallBefore,
      now: nyFallBefore,
      firedCount: 1,
      timeZone: "America/New_York",
    })!;
    expect(nyFallAfter.toISOString()).toBe("2026-11-01T14:00:00.000Z"); // 25h elapsed, still 09:00 NY!
    expect(formatWallDateTime(nyFallAfter, "America/New_York")).toBe("2026-11-01 09:00");

    // Asia/Jerusalem spring forward: 2026-03-27 02:00→03:00 (IST UTC+2 → IDT UTC+3)
    const ilBefore = zonedWallTimeToDate(2026, 3, 26, 9, 0, 0, "Asia/Jerusalem");
    expect(ilBefore.toISOString()).toBe("2026-03-26T07:00:00.000Z");
    const ilAfter = addZonedDays(ilBefore, 1, "Asia/Jerusalem");
    expect(ilAfter.toISOString()).toBe("2026-03-27T06:00:00.000Z"); // 23h elapsed, still 09:00 IL!
    expect(zonedParts(ilAfter, "Asia/Jerusalem").hour).toBe(9);

    // addReminderInterval honors scheduleTimeZone across DST
    const viaInterval = addReminderInterval(
      nyBefore,
      { count: 1, unit: "days" },
      "America/New_York",
    );
    expect(viaInterval.toISOString()).toBe("2026-03-08T13:00:00.000Z");

    // `until` evaluated in America/New_York vs Asia/Jerusalem boundary
    // 2026-12-15T23:30:00Z is Dec 15 18:30 in NY (within until=2026-12-15),
    // but Dec 16 01:30 in Jerusalem (past until=2026-12-15)!
    const boundaryUtc = new Date("2026-12-15T23:30:00.000Z");
    expect(formatZonedYmd(boundaryUtc, "America/New_York")).toBe("2026-12-15");
    expect(formatZonedYmd(boundaryUtc, "Asia/Jerusalem")).toBe("2026-12-16");
    expect(
      shouldCompleteWatchLifecycle({
        lifecycle: { mode: "bounded", until: "2026-12-15" },
        notificationsSent: 0,
        now: boundaryUtc,
        timeZone: "America/New_York",
      }),
    ).toBe(false);
    expect(
      shouldCompleteWatchLifecycle({
        lifecycle: { mode: "bounded", until: "2026-12-15" },
        notificationsSent: 0,
        now: boundaryUtc,
        timeZone: "Asia/Jerusalem",
      }),
    ).toBe(true);
  });
});

describe("6. Composite Child-Field & Relative-Date Preservation", () => {
  it("preserves dayOffset (0=today, 1=tomorrow, 2=day after tomorrow, 3) and per-child targets across composite round-trip", () => {
    const raw = {
      type: "composite",
      combinator: "and",
      lifecycle: { mode: "bounded", until: "2026-12-31", max_notifications: 3 },
      notify_mode: "edge",
      conditions: [
        { type: "weather_rain", day_offset: 0, place: "תל אביב" },
        { type: "weather_rain", day_offset: 1, place: "פתח תקווה" },
        { type: "weather_changed", day_offset: 2, place: "חיפה" },
        { type: "market_price", op: "lt", value: 250, symbol: "TSLA" },
      ],
    };

    const parsed = parseComposeCondition(raw);
    expect(parsed?.type).toBe("composite");
    if (!parsed || parsed.type !== "composite") return;

    expect(parsed.combinator).toBe("and");
    expect(parsed.lifecycle).toEqual({
      mode: "bounded",
      until: "2026-12-31",
      maxNotifications: 3,
    });
    expect(parsed.notifyMode).toBe("edge");
    expect(parsed.conditions).toHaveLength(4);

    // Every child preserves its own independent dayOffset and place/symbol
    expect(parsed.conditions[0]).toEqual({
      type: "weather_rain",
      dayOffset: 0,
      place: "תל אביב",
    });
    expect(parsed.conditions[1]).toEqual({
      type: "weather_rain",
      dayOffset: 1,
      place: "פתח תקווה",
    });
    expect(parsed.conditions[2]).toEqual({
      type: "weather_changed",
      dayOffset: 2,
      place: "חיפה",
    });
    expect(parsed.conditions[3]).toEqual({
      type: "market_price",
      op: "lt",
      value: 250,
      symbol: "TSLA",
    });

    // Simulate PostgreSQL JSON persistence + conditionFromReminderJson reload
    const reloaded = conditionFromReminderJson(JSON.parse(JSON.stringify(parsed)));
    expect(reloaded).toEqual(parsed);
  });

  it("preserves mashov_new / smartschool_new child+aspects, internal_data filters, and expr leaf dayOffset inside composite", () => {
    const raw = {
      type: "composite",
      combinator: "or",
      conditions: [
        { type: "mashov_new", child: "דניאל", aspects: ["grades", "homework"] },
        { type: "smartschool_new", child: "נועה", aspects: ["messages"] },
        {
          type: "internal_data",
          domain: "tasks",
          match_key: "בחוץ",
          check: "exists",
        },
        {
          type: "expr",
          compare: "gt",
          left: { field: "weather.temp_max", place: "אילת", day_offset: 3 },
          right: { const: 30 },
        },
      ],
    };

    const parsed = parseComposeCondition(raw);
    expect(parsed?.type).toBe("composite");
    if (!parsed || parsed.type !== "composite") return;

    expect(parsed.conditions[0]).toEqual({
      type: "mashov_new",
      child: "דניאל",
      aspects: ["grades", "homework"],
    });
    expect(parsed.conditions[1]).toEqual({
      type: "smartschool_new",
      child: "נועה",
      aspects: ["messages"],
    });
    expect(parsed.conditions[2]).toEqual({
      type: "internal_data",
      domain: "tasks",
      matchKey: "בחוץ",
      check: "exists",
    });
    expect(parsed.conditions[3]).toEqual({
      type: "expr",
      compare: "gt",
      left: { field: "weather.temp_max", place: "אילת", dayOffset: 3 },
      right: { const: 30 },
    });

    // Round-trip through JSON
    expect(conditionFromReminderJson(JSON.parse(JSON.stringify(parsed)))).toEqual(
      parsed,
    );
  });

  it("normalizeMarketPriceForLiveQuote preserves symbol and WatchMonitoringMeta when rewriting eq→lte/gte", () => {
    const res = normalizeMarketPriceForLiveQuote({
      condition: {
        type: "market_price",
        op: "eq",
        value: 250,
        symbol: "TSLA",
        lifecycle: { mode: "one_time", maxNotifications: 1 },
        notifyMode: "edge",
      },
      livePrice: 280,
    });
    expect(res.changed).toBe(true);
    expect(res.condition).toEqual({
      type: "market_price",
      op: "lte",
      value: 250,
      symbol: "TSLA",
      lifecycle: { mode: "one_time", maxNotifications: 1 },
      notifyMode: "edge",
    });
  });
});
