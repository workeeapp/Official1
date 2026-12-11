/**
 * Regression: a past-due precise arm that a precise-due poll could not settle
 * must NOT re-arm every ~2 s (2026-12 Hapoel watch: ~18K paid web searches/day).
 * Domain-agnostic: pure scheduling helper, no sport-specific inputs.
 */
import { describe, expect, it } from "vitest";
import {
  UWM_PRECISE_CATCH_UP_ASAP_MS,
  UWM_PRECISE_RETRY_BACKOFF_MS,
  dualFireAt,
  isPreciseArmDue,
} from "../src/services/uwm-schedule.js";
import type { UwmMonitorState, UwmNextPrecise } from "../src/services/uwm-types.js";

const now = new Date("2026-12-10T10:00:00.000Z");
const HOUR = 60 * 60_000;

/**
 * "2 days before" arm whose fire time passed 1 h ago; event still ahead.
 * Kept inside every catch-up window (incl. a 6 h cap) so the arm stays a
 * scheduling candidate and the re-arm cadence itself is what is tested.
 */
const pastDue: UwmNextPrecise = {
  itemId: "item-1",
  objectiveId: "p1",
  minutesBefore: 2 * 24 * 60,
  fireAtIso: "2026-12-10T09:00:00.000Z",
  eventAtIso: "2026-12-12T09:00:00.000Z",
};

describe("dualFireAt past-due precise re-arm", () => {
  it("first catch-up (no precise attempt yet) still arms ASAP", () => {
    const at = dualFireAt(new Date(now.getTime() + 3 * HOUR), pastDue, now);
    expect(at!.getTime()).toBe(now.getTime() + UWM_PRECISE_CATCH_UP_ASAP_MS);
  });

  it("explicit preciseJustAttempted=false behaves as before (ASAP)", () => {
    const at = dualFireAt(new Date(now.getTime() + 3 * HOUR), pastDue, now, {
      preciseJustAttempted: false,
    });
    expect(at!.getTime()).toBe(now.getTime() + UWM_PRECISE_CATCH_UP_ASAP_MS);
  });

  it("after a precise attempt left it past due → backs off, not +2 s", () => {
    const at = dualFireAt(new Date(now.getTime() + 3 * HOUR), pastDue, now, {
      preciseJustAttempted: true,
    });
    expect(at!.getTime()).toBe(now.getTime() + UWM_PRECISE_RETRY_BACKOFF_MS);
  });

  it("discovery sooner than the back-off still wins", () => {
    const soon = new Date(now.getTime() + 10 * 60_000);
    const at = dualFireAt(soon, pastDue, now, { preciseJustAttempted: true });
    expect(at!.toISOString()).toBe(soon.toISOString());
  });

  it("no discovery cadence (null) → back-off, never null / never ASAP", () => {
    const at = dualFireAt(null, pastDue, now, { preciseJustAttempted: true });
    expect(at!.getTime()).toBe(now.getTime() + UWM_PRECISE_RETRY_BACKOFF_MS);
  });

  it("future precise arm is unchanged by the flag", () => {
    const future: UwmNextPrecise = {
      ...pastDue,
      fireAtIso: new Date(now.getTime() + HOUR).toISOString(),
    };
    for (const preciseJustAttempted of [false, true]) {
      const at = dualFireAt(new Date(now.getTime() + 3 * HOUR), future, now, {
        preciseJustAttempted,
      });
      expect(at!.toISOString()).toBe(future.fireAtIso);
    }
  });

  it("simulated day of an unsettled arm: bounded polls (was ~40K)", () => {
    // Reproduces the incident loop: every poll is precise-due (the stored arm
    // is past due) and every poll leaves the arm unsettled.
    const state: UwmMonitorState = { version: 1, items: {}, nextPrecise: pastDue };
    let t = now.getTime();
    const end = t + 24 * HOUR;
    let polls = 0;
    while (t < end) {
      polls += 1;
      // Same wiring as reminder-fire: preciseDue from the stored (prior) state.
      const preciseDue = isPreciseArmDue({ state, now: new Date(t) });
      const discoveryNext = new Date(t + 3 * HOUR);
      const next = dualFireAt(discoveryNext, pastDue, new Date(t), {
        preciseJustAttempted: preciseDue,
      });
      t = next!.getTime();
    }
    // 30-min back-off → ≤ 48/day (+1 for the first poll). Old code: ~43K.
    expect(polls).toBeLessThanOrEqual(24 * 2 + 1);
    expect(polls).toBeGreaterThan(1);
  });

  it("isPreciseArmDue is true for the incident shape (so the caller flags it)", () => {
    const state: UwmMonitorState = { version: 1, items: {}, nextPrecise: pastDue };
    expect(isPreciseArmDue({ state, now })).toBe(true);
  });
});
