/**
 * Hard 60-minute minimum between recurring polls of one web_monitor watch.
 * Covers every path that can poll a watch early: schedule (dualFireAt),
 * a fire that throws before settle (claim park), settle without the poll
 * override (e.g. compose failure / accepted-delivery settle), and the WhatsApp
 * session nudge. Proves the single +2 s catch-up exemption stays bounded.
 * Domain-agnostic: generic web_monitor conditions, no domain inputs.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type Row = { id: string; status: string; fireAt: Date; [k: string]: unknown };
const { store, env, listEmployeesForUser } = vi.hoisted(() => ({
  store: new Map<string, Row>(),
  // "test" short-circuits fireDueReminders; the claim-path test flips it.
  env: { NODE_ENV: "test" as string },
  listEmployeesForUser: vi.fn(),
}));

vi.mock("../src/database/prisma.js", () => ({
  prisma: {
    reminder: {
      findMany: vi.fn(async ({ where }: { where: { status: string; sendStatus?: string; userId?: string; fireAt: { lte?: Date; gt?: Date } } }) =>
        [...store.values()].filter(
          (r) =>
            r.status === where.status &&
            (where.sendStatus === undefined || r.sendStatus === where.sendStatus) &&
            (where.userId === undefined || r.userId === where.userId) &&
            (where.fireAt.lte === undefined || r.fireAt.getTime() <= where.fireAt.lte.getTime()) &&
            (where.fireAt.gt === undefined || r.fireAt.getTime() > where.fireAt.gt.getTime()),
        ).map((r) => ({ ...r })),
      ),
      update: vi.fn(async ({ where, data }: { where: { id: string }; data: object }) => {
        const row = store.get(where.id)!;
        Object.assign(row, data);
        return row;
      }),
      updateMany: vi.fn(async ({ where, data }: { where: Record<string, unknown>; data: object }) => {
        let count = 0;
        for (const row of store.values()) {
          const lte = (where.fireAt as { lte?: Date } | undefined)?.lte;
          if (where.id !== row.id || where.status !== row.status) continue;
          if (lte && row.fireAt.getTime() > lte.getTime()) continue;
          Object.assign(row, data);
          count += 1;
        }
        return { count };
      }),
      findUnique: vi.fn(async () => ({ workerItemId: null })),
      delete: vi.fn(),
    },
    employeeListItem: {
      updateMany: vi.fn(async () => ({ count: 0 })),
      update: vi.fn(async () => ({})),
      findMany: vi.fn(async () => []),
    },
  },
}));
vi.mock("../src/config/env.js", () => ({ getEnv: () => env }));
vi.mock("../src/services/compose-facts.js", () => ({
  loadComposeFacts: vi.fn(async () => ({ eval: {}, advanceLastReportSha: false, headSha: "" })),
}));
vi.mock("../src/services/employee.service.js", () => ({
  listEmployeesForUser: (...args: unknown[]) => listEmployeesForUser(...args),
}));
vi.mock("../src/services/audit.service.js", () => ({ recordAuditEvent: vi.fn() }));
vi.mock("../src/services/jobs.service.js", () => ({
  continueJobAfterNudge: vi.fn(),
  activateScheduledJob: vi.fn(async () => false),
}));

import {
  claimDueReminder,
  fireDueReminders,
  nudgeFireAt,
  nudgeSessionDeferredReminders,
  setWebMonitorPollImplForTests,
  settleFiredReminder,
} from "../src/services/reminder-fire.js";
import {
  UWM_MIN_POLL_INTERVAL_MS as FLOOR,
  UWM_PRECISE_CATCH_UP_ASAP_MS,
  UWM_PRECISE_RETRY_BACKOFF_MS,
  dualFireAt,
  enforceUwmMinPollInterval,
  isPreciseArmDue,
} from "../src/services/uwm-schedule.js";
import { pollWebMonitor } from "../src/services/semantic-web-monitor.service.js";
import type { UwmMonitorState, UwmNextPrecise } from "../src/services/uwm-types.js";

const MIN = 60_000;
const HOUR = 60 * MIN;
const now = new Date("2026-12-10T10:00:00.000Z");
const WATCHES = [
  { type: "web_monitor", intent: "tell me when the filing portal opens", canonicalQuery: "filing portal opening", objectives: [{ id: "o", kind: "discover_new" }] },
  { type: "web_monitor", intent: "alert me before the product launch", canonicalQuery: "launch date", objectives: [{ id: "p", kind: "time_before_event", minutesBefore: 60 }] },
];

/**
 * One poll of the real scheduling chain, exactly as fireDueReminders runs it:
 * isPreciseArmDue → dualFireAt(preciseJustAttempted) → enforceUwmMinPollInterval.
 */
function nextPollAfter(
  t: number,
  discoveryEveryMs: number,
  arm: UwmNextPrecise | null,
  /** Arm saved by the previous poll (what fireDueReminders reads); defaults to `arm`. */
  priorArm: UwmNextPrecise | null = arm,
): number {
  const pollAt = new Date(t);
  const state: UwmMonitorState = { version: 1, items: {}, nextPrecise: priorArm ?? undefined };
  const preciseDue = isPreciseArmDue({ state, now: pollAt });
  const raw = dualFireAt(new Date(t + discoveryEveryMs), arm, pollAt, { preciseJustAttempted: preciseDue });
  return enforceUwmMinPollInterval(raw, pollAt, {
    allowCatchUpOnce: !preciseDue,
    preciseFireAt: arm ? new Date(arm.fireAtIso) : null,
  })!.getTime();
}

/** No three polls inside any open 60-min window ⇔ every 3-poll span ≥ floor. */
function expectAtMostTwoPerFloorWindow(times: number[]): void {
  for (let i = 2; i < times.length; i++) {
    expect(times[i]! - times[i - 2]!).toBeGreaterThanOrEqual(FLOOR);
  }
}

function pastDueArm(at: number): UwmNextPrecise {
  return {
    itemId: "i",
    objectiveId: "p",
    minutesBefore: 2880,
    fireAtIso: new Date(at).toISOString(),
    eventAtIso: new Date(at + 2 * 24 * HOUR).toISOString(),
  };
}

describe("floor value", () => {
  it("is a hard 60 minutes and at least the precise retry back-off", () => {
    expect(FLOOR).toBe(60 * MIN);
    expect(FLOOR).toBeGreaterThanOrEqual(UWM_PRECISE_RETRY_BACKOFF_MS);
  });
});

describe("enforceUwmMinPollInterval", () => {
  it("clamps any shorter cadence (5, 30, 59 min) to the floor", () => {
    for (const m of [5, 30, 59]) {
      const at = enforceUwmMinPollInterval(new Date(now.getTime() + m * MIN), now, { allowCatchUpOnce: false });
      expect(at!.getTime() - now.getTime()).toBe(FLOOR);
    }
  });
  it("clamps the 30-min precise back-off to the floor", () => {
    const at = enforceUwmMinPollInterval(new Date(now.getTime() + UWM_PRECISE_RETRY_BACKOFF_MS), now, { allowCatchUpOnce: false });
    expect(at!.getTime() - now.getTime()).toBe(FLOOR);
  });
  it("leaves a slower cadence (3 h) and null untouched", () => {
    const slow = new Date(now.getTime() + 3 * HOUR);
    expect(enforceUwmMinPollInterval(slow, now, { allowCatchUpOnce: false })).toBe(slow);
    expect(enforceUwmMinPollInterval(null, now, { allowCatchUpOnce: false })).toBeNull();
  });
  it("exempts only a ≤ 2 s catch-up, and only after a non-precise poll", () => {
    const asap = new Date(now.getTime() + UWM_PRECISE_CATCH_UP_ASAP_MS);
    expect(enforceUwmMinPollInterval(asap, now, { allowCatchUpOnce: true })).toBe(asap);
    expect(enforceUwmMinPollInterval(asap, now, { allowCatchUpOnce: false })!.getTime()).toBe(now.getTime() + FLOOR);
    // Anything longer than the catch-up but shorter than the floor is never exempt.
    const fiveMin = new Date(now.getTime() + 5 * MIN);
    expect(enforceUwmMinPollInterval(fiveMin, now, { allowCatchUpOnce: true })!.getTime()).toBe(now.getTime() + FLOOR);
  });
  it("exempts a future precise alert's own due time, once, only after a non-precise poll", () => {
    const at = new Date(now.getTime() + 20 * MIN);
    // Discovery wanted 5 min (sooner than the alert): poll at the alert, not 5 min, not the floor.
    const discovery = new Date(now.getTime() + 5 * MIN);
    expect(enforceUwmMinPollInterval(discovery, now, { allowCatchUpOnce: true, preciseFireAt: at })!.getTime()).toBe(at.getTime());
    expect(enforceUwmMinPollInterval(at, now, { allowCatchUpOnce: true, preciseFireAt: at })!.getTime()).toBe(at.getTime());
    // After a precise-due poll: no exemption.
    expect(enforceUwmMinPollInterval(at, now, { allowCatchUpOnce: false, preciseFireAt: at })!.getTime()).toBe(now.getTime() + FLOOR);
    // Past-due or beyond-the-floor arms are not this exemption.
    const past = new Date(now.getTime() - MIN);
    expect(enforceUwmMinPollInterval(discovery, now, { allowCatchUpOnce: true, preciseFireAt: past })!.getTime()).toBe(now.getTime() + FLOOR);
    const far = new Date(now.getTime() + 2 * HOUR);
    expect(enforceUwmMinPollInterval(discovery, now, { allowCatchUpOnce: true, preciseFireAt: far })!.getTime()).toBe(now.getTime() + FLOOR);
  });
});

describe("bounded +2 s catch-up — never repeated rapid polling", () => {
  const CADENCES = [1, 5, 30, 59, 60, 180].map((m) => m * MIN);

  it.each(CADENCES)("unsettleable past-due arm, discovery every %i ms: one catch-up, then ≥ floor forever", (cadence) => {
    const arm = pastDueArm(now.getTime() - HOUR);
    const times: number[] = [];
    let t = now.getTime();
    while (t < now.getTime() + 48 * HOUR) {
      times.push(t);
      t = nextPollAfter(t, cadence, arm);
    }
    const gaps = times.slice(1).map((x, i) => x - times[i]!);
    const short = gaps.filter((g) => g < FLOOR);
    expect(short.length).toBeLessThanOrEqual(1); // the single catch-up
    for (const g of short) expect(g).toBeLessThanOrEqual(UWM_PRECISE_CATCH_UP_ASAP_MS);
    expect(times.length).toBeLessThanOrEqual((48 * HOUR) / FLOOR + 2);
  });

  it("arm due 30 min after a poll: polled exactly at the alert time, then floored", () => {
    const armAt = now.getTime() + 30 * MIN; // due before the next 60-min poll
    const arm = pastDueArm(armAt);
    const t1 = nextPollAfter(now.getTime(), 3 * HOUR, arm); // arm not yet due → exactly its due time
    expect(t1).toBe(armAt);
    const t2 = nextPollAfter(t1, 3 * HOUR, arm); // poll at t1 IS precise-due → floored, no exemption
    expect(t2 - t1).toBe(FLOOR);
  });

  it("worst case, adversarial past-due AND future arms before every poll: ≤ 2 polls in any 60 min", () => {
    // Adversarial: each poll may see a brand-new past-due arm (catch-up) or a
    // future arm due inside the floor (alert exemption). Both exemptions only
    // follow a non-precise poll, and the poll they schedule is precise-due, so
    // it is always followed by a full floor.
    let seed = 7;
    const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
    const times: number[] = [];
    let t = now.getTime();
    let lastWasShort = false;
    let exemptions = 0;
    let saved: UwmNextPrecise | null = null; // arm persisted in monitorState by the last poll
    while (t < now.getTime() + 72 * HOUR) {
      times.push(t);
      const r = rnd();
      // This poll may replace the arm with anything (new item, moved event…).
      const arm =
        r < 0.35 ? pastDueArm(t - Math.floor(rnd() * HOUR))
        : r < 0.8 ? pastDueArm(t + 1 + Math.floor(rnd() * (FLOOR - 2))) // future, inside the floor
        : null;
      const next = nextPollAfter(t, [1, 5, 60, 180][Math.floor(rnd() * 4)]! * MIN, arm, saved);
      saved = arm;
      const isShort = next - t < FLOOR;
      if (isShort) {
        exemptions += 1;
        expect(lastWasShort).toBe(false);
      }
      lastWasShort = isShort;
      t = next;
    }
    expect(exemptions).toBeGreaterThanOrEqual(10); // the adversary really exercised the exemptions
    expect(times.length).toBeLessThanOrEqual(2 * ((72 * HOUR) / FLOOR) + 1);
    expectAtMostTwoPerFloorWindow(times);
  });
});

describe("short-lead alerts are delivered on time, not converted to missed (real pollWebMonitor)", () => {
  const FIXTURE = "UWM_FIXTURE_ITEMS: ";
  const plan: UwmMonitorState["sourcePlan"] = {
    coverage: "none",
    reason: "web_only",
    useWebDiscovery: true,
    primary: [{ id: "web_search", kind: "web_search", score: 1 }],
    secondary: [],
    requiredFacets: ["eventAt", "title"],
    facetCoverage: { eventAt: "web", title: "web" },
    reliabilityExpect: "low",
    decidedAt: now.toISOString(),
  };

  /**
   * Seed poll (discovery) `gap` min before the alert is due — the case that
   * used to be floored past the alert — then follow the real scheduling chain.
   */
  it.each([
    [15, 5], [15, 15], [15, 30], [15, 59],
    [30, 5], [30, 15], [30, 30], [30, 59],
    [60, 5], [2880, 5],
  ])("lead %i min, last poll %i min before the alert → alert sent at its due time", async (lead, gap) => {
    const cond = {
      type: "web_monitor",
      intent: "remind me before the Acme product webinar",
      canonicalQuery: "Acme product webinar start time",
      constraints: { entities: ["Acme"] },
      objectives: [{ id: "p", kind: "time_before_event", minutesBefore: lead }],
      evidenceMin: "observed",
    };
    const t0 = now.getTime();
    const dueAt = t0 + gap * MIN;
    const eventAt = new Date(dueAt + lead * MIN).toISOString();
    const item = {
      title: "Acme product webinar",
      url: "https://events.example/acme-webinar",
      sourceUrls: ["https://events.example/acme-webinar"],
      summary: "Acme product webinar",
      locationText: "Online",
      eventAt,
      retrievalOk: true,
    };
    const [localDate, hhmm] = [eventAt.slice(0, 10), eventAt.slice(11, 16)];
    const evidence = `Acme product webinar starts ${localDate} ${hhmm} UTC`;
    const pageText = `${FIXTURE}${JSON.stringify([item])}\n\n${evidence}\n`;
    // Stubbed model extract (no network): confirms the same event time.
    const extract = async () =>
      JSON.stringify({
        candidates: [
          {
            title: item.title,
            localDate,
            localTime: hhmm,
            timeZone: "UTC",
            url: item.url,
            evidenceSnippet: evidence,
            temporalStatus: "upcoming",
            selectedForIntent: true,
            confidence: 0.9,
          },
        ],
      });
    const poll = (at: number, monitorState: unknown, preciseOnly: boolean) =>
      pollWebMonitor({
        reminderId: `lead-${lead}-${gap}`,
        userId: "u",
        composeCondition: cond,
        monitorState,
        watchOnce: false,
        skipExternalCache: true,
        preciseOnly,
        now: new Date(at),
        searchImpl: async () => ({ text: pageText, sources: [item.url], usage: null, raw: null }),
        pageFetchImpl: async () => ({ ok: false, text: "" }),
        eventExtractImpl: extract,
      });
    /** fireDueReminders' scheduling chain for one completed poll. */
    const schedule = (at: number, prior: UwmMonitorState, result: Awaited<ReturnType<typeof poll>>) => {
      const preciseDue = isPreciseArmDue({ state: prior, now: new Date(at) });
      const arm = result.nextPrecise ?? result.monitorState.nextPrecise ?? null;
      return enforceUwmMinPollInterval(
        dualFireAt(new Date(at + 3 * HOUR), arm, new Date(at), { preciseJustAttempted: preciseDue }),
        new Date(at),
        { allowCatchUpOnce: !preciseDue, preciseFireAt: arm ? new Date(arm.fireAtIso) : null },
      )!.getTime();
    };

    const empty: UwmMonitorState = { version: 1, items: {}, boundSources: [], sourcePlan: plan };
    const seeded = await poll(t0, empty, false);
    expect(seeded.nextPrecise?.fireAtIso).toBe(new Date(dueAt).toISOString());
    const t1 = schedule(t0, empty, seeded);
    expect(t1).toBe(dueAt); // not t0 + 60 min

    const prior1 = seeded.monitorState;
    expect(isPreciseArmDue({ state: prior1, now: new Date(t1) })).toBe(true);
    const fired = await poll(t1, prior1, true);
    expect(fired.notify.shouldNotify).toBe(true);
    expect(fired.notify.reason).not.toBe("missed");
    expect(fired.notify.phase).toBe(`p:pre:${lead}`);

    // Bound: the poll after the alert respects the floor (≤ 2 polls in 60 min).
    const t2 = schedule(t1, prior1, fired);
    expect(t2 - t1).toBeGreaterThanOrEqual(FLOOR);
    expectAtMostTwoPerFloorWindow([t0, t1, t2]);
  });
});

describe.each(WATCHES)("paths that could poll early — $canonicalQuery", (cond) => {
  beforeEach(() => store.clear());

  it("fire throws after claim (no settle) → next claim only after the floor", async () => {
    store.set("w", { id: "w", status: "active", fireAt: now, composeCondition: cond });
    expect(await claimDueReminder("w", now, FLOOR)).toBe(true);
    // ...poll throws here; nothing settles the row...
    for (const after of [2 * MIN, 30 * MIN, FLOOR - 1_000]) {
      expect(await claimDueReminder("w", new Date(now.getTime() + after), FLOOR)).toBe(false);
    }
    expect(await claimDueReminder("w", new Date(now.getTime() + FLOOR), FLOOR)).toBe(true);
  });

  it("non-watch rows keep the 2-minute park (unchanged)", async () => {
    store.set("r", { id: "r", status: "active", fireAt: now });
    expect(await claimDueReminder("r", now)).toBe(true);
    expect(store.get("r")!.fireAt.getTime()).toBe(now.getTime() + 2 * MIN);
  });

  it.each([5, 30])("settle without poll override on a %i-min recurrence → floored", async (m) => {
    store.set("w", { id: "w", status: "active", fireAt: now, composeCondition: cond });
    await settleFiredReminder(
      { id: "w", fireAt: now, repeat: `${m}:minutes`, recurrence: { freq: "interval", interval: m, unit: "minutes" }, composeCondition: cond },
      now,
      "failed",
    );
    expect(store.get("w")!.fireAt.getTime()).toBeGreaterThanOrEqual(now.getTime() + FLOOR);
  });

  const polledAgo = (mins: number) => ({ version: 1, items: {}, lastPollAt: new Date(now.getTime() - mins * MIN).toISOString() });

  it.each([
    ["recurrence rule", { recurrence: { freq: "interval", interval: 3, unit: "hours" }, repeat: "3:hours" }],
    ["legacy repeat interval only", { recurrence: null, repeat: "3:hours" }],
  ])("recurring watch (%s): nudge right after a poll waits for the floor; later nudges are immediate", (_label, sched) => {
    const polled = { composeCondition: cond, ...sched, monitorState: polledAgo(5) };
    expect(nudgeFireAt(polled, now).getTime()).toBe(now.getTime() - 5 * MIN + FLOOR);
    expect(nudgeFireAt({ ...polled, monitorState: polledAgo(120) }, now).getTime()).toBe(now.getTime());
  });

  it("one-time check (repeat once, no recurrence): nudge runs it now even right after a poll", () => {
    for (const mins of [0, 5, 59]) {
      const once = { composeCondition: cond, recurrence: null, repeat: "once", monitorState: polledAgo(mins) };
      expect(nudgeFireAt(once, now).getTime()).toBe(now.getTime());
    }
  });
});

describe("real claim path: fireDueReminders", () => {
  beforeEach(() => {
    store.clear();
    env.NODE_ENV = "development";
    // Every fire fails right after the claim (the "poll throws" case): the
    // only thing that schedules the retry is the claim park itself.
    listEmployeesForUser.mockReset();
    listEmployeesForUser.mockRejectedValue(new Error("transient failure after claim"));
  });
  afterEach(() => {
    env.NODE_ENV = "test";
  });

  /** One ticker run; a failed fire rejects, as it does in production. */
  async function tick(at: number): Promise<void> {
    await fireDueReminders(new Date(at)).catch(() => undefined);
  }

  it.each(WATCHES)("watch ($canonicalQuery): a failing fire is retried only after 60 min, not every 2 min", async (cond) => {
    store.set("w", { id: "w", userId: "u", status: "active", fireAt: now, composeCondition: cond });
    await tick(now.getTime());
    expect(listEmployeesForUser).toHaveBeenCalledTimes(1);
    expect(store.get("w")!.fireAt.getTime()).toBe(now.getTime() + FLOOR);
    // Ticker every 10 s for just under an hour: never re-fired.
    for (let t = now.getTime() + 10_000; t < now.getTime() + FLOOR; t += 10_000) await tick(t);
    expect(listEmployeesForUser).toHaveBeenCalledTimes(1);
    await tick(now.getTime() + FLOOR);
    expect(listEmployeesForUser).toHaveBeenCalledTimes(2);
  });

  it("successful quiet poll with an alert due in 20 min → row scheduled exactly at the alert, then floored", async () => {
    const cond = WATCHES[1]!;
    const dueAt = now.getTime() + 20 * MIN;
    const arm = { ...pastDueArm(dueAt), minutesBefore: 15, eventAtIso: new Date(dueAt + 15 * MIN).toISOString() };
    store.set("w", { id: "w", userId: "u", status: "active", fireAt: now, composeCondition: cond, composeAtFire: true, pingIds: [], monitorState: { version: 1, items: {} }, recurrence: { freq: "interval", interval: 3, unit: "hours" }, repeat: "3:hours" });
    listEmployeesForUser.mockReset();
    listEmployeesForUser.mockResolvedValue([]);
    setWebMonitorPollImplForTests(async (input) => ({
      notify: { shouldNotify: false, fingerprint: "", reason: "no_match" },
      monitorState: { version: 1, items: {}, nextPrecise: arm, lastPollAt: input.now!.toISOString() },
      discoveryUsed: true, boundPageUsed: false, itemsFound: 0, itemsMatched: 0, nextPrecise: arm,
    }) as never);
    try {
      await tick(now.getTime());
      expect(store.get("w")!.fireAt.getTime()).toBe(dueAt); // not now + 60 min
      await tick(dueAt); // the precise-due poll
      expect(store.get("w")!.fireAt.getTime()).toBeGreaterThanOrEqual(dueAt + FLOOR);
    } finally {
      setWebMonitorPollImplForTests(null);
    }
  });

  it.each([
    ["one-time check", { recurrence: null, repeat: "once" }, true],
    ["recurring watch", { recurrence: { freq: "interval", interval: 3, unit: "hours" }, repeat: "3:hours" }, false],
  ])("inbound WhatsApp message 5 min after a deferred poll: %s runs now = %s", async (_label, sched, runsNow) => {
    vi.useFakeTimers({ now, toFake: ["Date"] });
    try {
      const deferredUntil = new Date(now.getTime() + 6 * HOUR);
      store.set("w", {
        id: "w", userId: "u", status: "active", sendStatus: "failed", fireAt: deferredUntil,
        pingIds: ["e1"], composeCondition: WATCHES[0], ...sched,
        monitorState: { version: 1, items: {}, lastPollAt: new Date(now.getTime() - 5 * MIN).toISOString() },
      });
      await nudgeSessionDeferredReminders({ userId: "u", employeeId: "e1", phone: "" }).catch(() => 0);
      if (runsNow) {
        expect(listEmployeesForUser).toHaveBeenCalledTimes(1); // fired immediately
      } else {
        expect(listEmployeesForUser).not.toHaveBeenCalled();
        expect(store.get("w")!.fireAt.getTime()).toBe(now.getTime() - 5 * MIN + FLOOR);
      }
    } finally {
      vi.useRealTimers();
    }
  });

  it("non-watch reminder on the same path keeps the 2-minute retry (unchanged)", async () => {
    store.set("r", { id: "r", userId: "u", status: "active", fireAt: now, composeCondition: null });
    await tick(now.getTime());
    expect(store.get("r")!.fireAt.getTime()).toBe(now.getTime() + 2 * MIN);
    await tick(now.getTime() + 2 * MIN);
    expect(listEmployeesForUser).toHaveBeenCalledTimes(2);
  });
});

it("non-watch reminder: session nudge still immediate (unchanged)", () => {
  expect(nudgeFireAt({ composeCondition: null }, now).getTime()).toBe(now.getTime());
});

it("non-watch recurring reminder: settle keeps its own 5-min cadence (floor is watch-only)", async () => {
  store.clear();
  store.set("n", { id: "n", status: "active", fireAt: now });
  await settleFiredReminder(
    { id: "n", fireAt: now, repeat: "5:minutes", recurrence: { freq: "interval", interval: 5, unit: "minutes" } },
    now,
    "sent",
  );
  expect(store.get("n")!.fireAt.getTime()).toBe(now.getTime() + 5 * MIN);
});
