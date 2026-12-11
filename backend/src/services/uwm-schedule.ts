/**
 * UWM Phase 4 — precise arming + dual schedule helpers.
 * Reuses fireAtFromExternalEvent; does not add a new scheduler.
 * eventAt / eventAtIso must be absolute UTC (see isAbsoluteUtcTimestamp).
 */
import { fireAtFromExternalEvent } from "./fact-followup.service.js";
import { isAbsoluteUtcTimestamp } from "./uwm-event-at.js";
import type {
  UwmMonitorItemState,
  UwmMonitorState,
  UwmNextPrecise,
} from "./uwm-types.js";

/** Catch-up window after eventAt; later → mark missed (no late notify). */
export const UWM_PRECISE_GRACE_MS = 30 * 60_000;

/** Material eventAt shift that re-arms an unmet pre-phase. */
export const UWM_REARM_SLACK_MS = 15 * 60_000;

/** Claim/skew tolerance when deciding if this fire is the precise arm. */
export const UWM_PRECISE_CLAIM_SKEW_MS = 90_000;

/** Delay before re-arming a past-due precise arm. */
export const UWM_PRECISE_CATCH_UP_ASAP_MS = 2_000;

/**
 * Retry delay after a precise-due poll that did not settle its arm (the item
 * was not re-matched, its fingerprint equals lastReportSha, retrieval failed…).
 * Without it a past-due arm re-armed every ~2 s forever, each poll a paid
 * web search (2026-12 Hapoel watch: ~18K polls/day).
 */
export const UWM_PRECISE_RETRY_BACKOFF_MS = 30 * 60_000;

export function phasePre(objectiveId: string, minutesBefore: number): string {
  return `${objectiveId}:pre:${minutesBefore}`;
}

export function phaseMissed(objectiveId: string, minutesBefore: number): string {
  return `${objectiveId}:missed:${minutesBefore}`;
}

export function computePreciseFireAt(
  eventAtIso: string,
  minutesBefore: number,
): Date | null {
  if (!isAbsoluteUtcTimestamp(eventAtIso)) return null;
  return fireAtFromExternalEvent(eventAtIso, -Math.abs(minutesBefore));
}

export function isWithinPreciseCatchUp(input: {
  now: Date;
  preciseFireAt: Date;
  eventAtIso: string;
  graceMs?: number;
}): boolean {
  if (!isAbsoluteUtcTimestamp(input.eventAtIso)) return false;
  const eventMs = Date.parse(input.eventAtIso);
  if (!Number.isFinite(eventMs)) return false;
  const grace = input.graceMs ?? UWM_PRECISE_GRACE_MS;
  const nowMs = input.now.getTime();
  return (
    nowMs >= input.preciseFireAt.getTime() - UWM_PRECISE_CLAIM_SKEW_MS &&
    nowMs < eventMs + grace
  );
}

export function isPastPreciseGrace(input: {
  now: Date;
  eventAtIso: string;
  graceMs?: number;
}): boolean {
  if (!isAbsoluteUtcTimestamp(input.eventAtIso)) return false;
  const eventMs = Date.parse(input.eventAtIso);
  if (!Number.isFinite(eventMs)) return false;
  const grace = input.graceMs ?? UWM_PRECISE_GRACE_MS;
  return input.now.getTime() >= eventMs + grace;
}

/**
 * Earliest unmet time_before_event arm across active items.
 */
export function computeNextPrecise(input: {
  items: Record<string, UwmMonitorItemState>;
  objectives: Array<{ id: string; kind: string; minutesBefore?: number }>;
  now: Date;
}): UwmNextPrecise | null {
  let best: UwmNextPrecise | null = null;
  let bestMs = Number.POSITIVE_INFINITY;

  for (const obj of input.objectives) {
    if (obj.kind !== "time_before_event") continue;
    const mins = obj.minutesBefore ?? 60;
    const phase = phasePre(obj.id, mins);
    const missed = phaseMissed(obj.id, mins);

    for (const [itemId, st] of Object.entries(input.items)) {
      if (st.status === "cancelled" || st.status === "expired") continue;
      // Reject date-only / timezone-less local — only absolute UTC eventAt arms.
      if (!isAbsoluteUtcTimestamp(st.eventAt)) continue;
      if (st.notified[phase] || st.notified[missed]) continue;
      if (
        st.evidenceGrade === "unverified" ||
        st.evidenceGrade === "disputed"
      ) {
        continue;
      }
      const fireAt = computePreciseFireAt(st.eventAt!, mins);
      if (!fireAt) continue;
      // Already past grace → leave for missed marker elsewhere
      if (isPastPreciseGrace({ now: input.now, eventAtIso: st.eventAt! })) {
        continue;
      }
      const ms = fireAt.getTime();
      if (ms < bestMs) {
        bestMs = ms;
        best = {
          itemId,
          objectiveId: obj.id,
          minutesBefore: mins,
          fireAtIso: fireAt.toISOString(),
          eventAtIso: new Date(Date.parse(st.eventAt!)).toISOString(),
        };
      }
    }
  }
  return best;
}

/**
 * Hard system floor between recurring polls of one web_monitor watch, whatever
 * caused the next poll (discovery cadence, precise re-arm, retry back-off,
 * error, session nudge). Wins over any shorter computed schedule.
 */
export const UWM_MIN_POLL_INTERVAL_MS = 60 * 60_000;

/**
 * Clamp the next poll to ≥ `pollAt` + {@link UWM_MIN_POLL_INTERVAL_MS}.
 * Exceptions, only when `allowCatchUpOnce` (the poll that just ran was NOT
 * precise-due):
 * - the single +2 s catch-up dualFireAt emits for a past-due arm;
 * - a future precise alert (`preciseFireAt`) due before the floor: poll at
 *   exactly that time, so "X minutes before" is not delivered late or missed.
 * The poll either exception schedules is itself precise-due, so the poll
 * after it is always floored — two polls at most inside one floor window.
 */
export function enforceUwmMinPollInterval(
  next: Date | null,
  pollAt: Date,
  options: { allowCatchUpOnce: boolean; preciseFireAt?: Date | null },
): Date | null {
  if (!next) return next;
  const floorMs = pollAt.getTime() + UWM_MIN_POLL_INTERVAL_MS;
  if (next.getTime() >= floorMs) return next;
  if (options.allowCatchUpOnce) {
    if (next.getTime() - pollAt.getTime() <= UWM_PRECISE_CATCH_UP_ASAP_MS) {
      return next;
    }
    const preciseMs = options.preciseFireAt?.getTime() ?? Number.NaN;
    if (preciseMs > pollAt.getTime() && preciseMs < floorMs) {
      return new Date(preciseMs);
    }
  }
  return new Date(floorMs);
}

/**
 * min(discoveryNext, preciseFire) — whichever sooner; null if neither.
 * `preciseJustAttempted`: the poll that just ran was itself the precise-due
 * poll. If its arm is still past due, it could not be settled → back off
 * (UWM_PRECISE_RETRY_BACKOFF_MS) instead of re-arming ASAP.
 */
export function dualFireAt(
  discoveryNext: Date | null,
  precise: UwmNextPrecise | null,
  now: Date,
  options?: { preciseJustAttempted?: boolean },
): Date | null {
  const candidates: Date[] = [];
  if (discoveryNext && discoveryNext.getTime() > now.getTime() - 5_000) {
    candidates.push(discoveryNext);
  }
  if (precise) {
    const p = new Date(precise.fireAtIso);
    if (Number.isFinite(p.getTime())) {
      if (p.getTime() <= now.getTime()) {
        // Past due (catch-up): arm ASAP once so claim can pick it up; after a
        // precise attempt that left it unsettled, back off.
        candidates.push(
          new Date(
            now.getTime() +
              (options?.preciseJustAttempted
                ? UWM_PRECISE_RETRY_BACKOFF_MS
                : UWM_PRECISE_CATCH_UP_ASAP_MS),
          ),
        );
      } else {
        candidates.push(p);
      }
    }
  }
  if (candidates.length === 0) return null;
  return new Date(Math.min(...candidates.map((d) => d.getTime())));
}

export function isPreciseArmDue(input: {
  state: UwmMonitorState;
  now: Date;
}): boolean {
  const p = input.state.nextPrecise;
  if (!p) return false;
  const fireAt = new Date(p.fireAtIso);
  if (!Number.isFinite(fireAt.getTime())) return false;
  if (isPastPreciseGrace({ now: input.now, eventAtIso: p.eventAtIso })) {
    return true; // still "precise path" so we can mark missed
  }
  return isWithinPreciseCatchUp({
    now: input.now,
    preciseFireAt: fireAt,
    eventAtIso: p.eventAtIso,
  });
}
