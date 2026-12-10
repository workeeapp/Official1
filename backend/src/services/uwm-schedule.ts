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

/** Max catch-up window after preciseFireAt for multi-hour/multi-day lead times (6h). */
export const UWM_MAX_CATCHUP_AFTER_FIRE_MS = 6 * 60 * 60_000;

/** Material eventAt shift that re-arms an unmet pre-phase. */
export const UWM_REARM_SLACK_MS = 15 * 60_000;

/** Claim/skew tolerance when deciding if this fire is the precise arm. */
export const UWM_PRECISE_CLAIM_SKEW_MS = 90_000;

export function phasePre(objectiveId: string, minutesBefore: number): string {
  return `${objectiveId}:pre:${minutesBefore}`;
}

export function phaseMissed(objectiveId: string, minutesBefore: number): string {
  return `${objectiveId}:missed:${minutesBefore}`;
}

/**
 * Canonical cross-item event+phase key rounded to 2h UTC bucket so pre-existing
 * or cross-source fragmented items for the same event cannot double-notify.
 */
export function canonicalEventPhaseKey(
  eventAtIso: string,
  phase: string,
): string | null {
  if (!isAbsoluteUtcTimestamp(eventAtIso)) return null;
  const ms = Date.parse(eventAtIso);
  if (!Number.isFinite(ms)) return null;
  const bucket2h = Math.round(ms / (2 * 60 * 60_000));
  return `evt:${bucket2h}:${phase}`;
}

/**
 * Bounded overdue catch-up window after `preciseFireAt`:
 * - Explicit `catchUpGraceMinutes` when set (clamped ≥ 0).
 * - For short lead times (≤ 180m): allow catch-up up to `max(leadTime, 30m)` (never past eventAt+grace).
 * - For long lead times (> 180m, e.g. 48h or 7d): cap at 6h after `preciseFireAt`
 *   so missed polling windows or newly-discovered items never fire stale backfill storms.
 */
export function computeCatchUpWindowMs(
  minutesBefore: number,
  catchUpGraceMinutes?: number | null,
): number {
  if (
    typeof catchUpGraceMinutes === "number" &&
    Number.isFinite(catchUpGraceMinutes) &&
    catchUpGraceMinutes >= 0
  ) {
    return Math.round(catchUpGraceMinutes * 60_000);
  }
  const mins = Math.max(1, Math.abs(Math.round(minutesBefore)));
  if (mins <= 180) {
    return Math.max(mins * 60_000, UWM_PRECISE_GRACE_MS);
  }
  return UWM_MAX_CATCHUP_AFTER_FIRE_MS;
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
  minutesBefore?: number;
  catchUpGraceMinutes?: number | null;
}): boolean {
  if (!isAbsoluteUtcTimestamp(input.eventAtIso)) return false;
  const eventMs = Date.parse(input.eventAtIso);
  if (!Number.isFinite(eventMs)) return false;
  const grace = input.graceMs ?? UWM_PRECISE_GRACE_MS;
  const nowMs = input.now.getTime();
  const preciseMs = input.preciseFireAt.getTime();
  if (nowMs < preciseMs - UWM_PRECISE_CLAIM_SKEW_MS) {
    return false;
  }
  const inferredMins =
    input.minutesBefore ??
    Math.max(1, Math.round((eventMs - preciseMs) / 60_000));
  const catchUpWindowMs = computeCatchUpWindowMs(
    inferredMins,
    input.catchUpGraceMinutes,
  );
  const hardCeiling = Math.min(preciseMs + catchUpWindowMs, eventMs + grace);
  return nowMs < hardCeiling;
}

/** True when `now` has already passed the bounded catch-up ceiling for this objective. */
export function isObjectivePastCatchUp(input: {
  now: Date;
  preciseFireAt: Date;
  eventAtIso: string;
  graceMs?: number;
  minutesBefore?: number;
  catchUpGraceMinutes?: number | null;
}): boolean {
  if (!isAbsoluteUtcTimestamp(input.eventAtIso)) return false;
  const eventMs = Date.parse(input.eventAtIso);
  if (!Number.isFinite(eventMs)) return false;
  const grace = input.graceMs ?? UWM_PRECISE_GRACE_MS;
  const preciseMs = input.preciseFireAt.getTime();
  const inferredMins =
    input.minutesBefore ??
    Math.max(1, Math.round((eventMs - preciseMs) / 60_000));
  const catchUpWindowMs = computeCatchUpWindowMs(
    inferredMins,
    input.catchUpGraceMinutes,
  );
  const hardCeiling = Math.min(preciseMs + catchUpWindowMs, eventMs + grace);
  return input.now.getTime() >= hardCeiling;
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
 * Skips objectives already past their bounded catch-up ceiling or already
 * notified via cross-item canonical event keys (prevents overdue backfill storms).
 */
export function computeNextPrecise(input: {
  items: Record<string, UwmMonitorItemState>;
  objectives: Array<{ id: string; kind: string; minutesBefore?: number }>;
  now: Date;
  catchUpGraceMinutes?: number | null;
  notifiedEventKeys?: Record<string, string>;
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
      const evtKey = canonicalEventPhaseKey(st.eventAt!, phase);
      if (evtKey && input.notifiedEventKeys?.[evtKey]) continue;
      if (
        st.evidenceGrade === "unverified" ||
        st.evidenceGrade === "disputed"
      ) {
        continue;
      }
      const fireAt = computePreciseFireAt(st.eventAt!, mins);
      if (!fireAt) continue;
      // Already past grace or past bounded catch-up ceiling → never arm an overdue burst
      if (
        isPastPreciseGrace({ now: input.now, eventAtIso: st.eventAt! }) ||
        isObjectivePastCatchUp({
          now: input.now,
          preciseFireAt: fireAt,
          eventAtIso: st.eventAt!,
          minutesBefore: mins,
          catchUpGraceMinutes: input.catchUpGraceMinutes,
        })
      ) {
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

/** min(discoveryNext, preciseFire) — whichever sooner; null if neither. */
export function dualFireAt(
  discoveryNext: Date | null,
  precise: UwmNextPrecise | null,
  now: Date,
  catchUpGraceMinutes?: number | null,
): Date | null {
  const candidates: Date[] = [];
  if (discoveryNext && discoveryNext.getTime() > now.getTime() - 5_000) {
    candidates.push(discoveryNext);
  }
  if (precise) {
    const p = new Date(precise.fireAtIso);
    if (Number.isFinite(p.getTime())) {
      const overdue = isObjectivePastCatchUp({
        now,
        preciseFireAt: p,
        eventAtIso: precise.eventAtIso,
        minutesBefore: precise.minutesBefore,
        catchUpGraceMinutes,
      });
      if (!overdue) {
        // If precise is due inside bounded catch-up, arm ASAP (+2s) once
        if (p.getTime() <= now.getTime()) {
          candidates.push(new Date(now.getTime() + 2_000));
        } else {
          candidates.push(p);
        }
      }
    }
  }
  if (candidates.length === 0) return null;
  return new Date(Math.min(...candidates.map((d) => d.getTime())));
}

export function isPreciseArmDue(input: {
  state: UwmMonitorState;
  now: Date;
  catchUpGraceMinutes?: number | null;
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
    minutesBefore: p.minutesBefore,
    catchUpGraceMinutes: input.catchUpGraceMinutes,
  });
}
