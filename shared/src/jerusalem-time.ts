/**
 * Generic IANA wall-clock arithmetic + Asia/Jerusalem convenience wrappers.
 * Named time zones move across DST transitions, so fixed offsets drift twice a year;
 * every conversion goes through Intl.
 */
export const JERUSALEM_TIME_ZONE = "Asia/Jerusalem";

export interface JerusalemParts {
  year: number;
  /** 1–12 */
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
  /** 0 = Sunday … 6 = Saturday */
  weekday: number;
}

const WEEKDAY_INDEX: Record<string, number> = {
  Sun: 0,
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
};

const partsFormatters = new Map<string, Intl.DateTimeFormat>();
const validZoneCache = new Map<string, boolean>();

/** Validate an IANA time zone name using Intl (cached). */
export function isValidIanaTimeZone(zone: string | null | undefined): boolean {
  const z = String(zone ?? "").trim();
  if (!z || z.length > 64) return false;
  const cached = validZoneCache.get(z);
  if (cached !== undefined) return cached;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: z }).format(new Date(0));
    validZoneCache.set(z, true);
    return true;
  } catch {
    validZoneCache.set(z, false);
    return false;
  }
}

/** Return `timeZone` when valid IANA, else `fallback` (default Asia/Jerusalem). */
export function normalizeIanaTimeZone(
  timeZone: string | null | undefined,
  fallback = JERUSALEM_TIME_ZONE,
): string {
  const trimmed = String(timeZone ?? "").trim();
  if (trimmed && isValidIanaTimeZone(trimmed)) {
    return trimmed;
  }
  return isValidIanaTimeZone(fallback) ? fallback : JERUSALEM_TIME_ZONE;
}

function partsFormatterForZone(timeZone: string): Intl.DateTimeFormat {
  const zone = normalizeIanaTimeZone(timeZone);
  let dtf = partsFormatters.get(zone);
  if (!dtf) {
    dtf = new Intl.DateTimeFormat("en-US", {
      timeZone: zone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      weekday: "short",
      hourCycle: "h23",
    });
    partsFormatters.set(zone, dtf);
  }
  return dtf;
}

/** Civil wall-clock parts in any valid IANA time zone (defaults to Asia/Jerusalem). */
export function zonedParts(
  value: Date,
  timeZone: string | null | undefined = JERUSALEM_TIME_ZONE,
): JerusalemParts {
  const parts: Record<string, string> = {};
  for (const part of partsFormatterForZone(normalizeIanaTimeZone(timeZone)).formatToParts(value)) {
    if (part.type !== "literal") {
      parts[part.type] = part.value;
    }
  }
  return {
    year: Number(parts.year),
    month: Number(parts.month),
    day: Number(parts.day),
    hour: Number(parts.hour) % 24,
    minute: Number(parts.minute),
    second: Number(parts.second),
    weekday: WEEKDAY_INDEX[parts.weekday] ?? 0,
  };
}

export function jerusalemParts(value: Date): JerusalemParts {
  return zonedParts(value, JERUSALEM_TIME_ZONE);
}

/** Milliseconds `timeZone` is ahead of UTC at that instant. */
export function zonedOffsetMs(
  value: Date,
  timeZone: string | null | undefined = JERUSALEM_TIME_ZONE,
): number {
  const p = zonedParts(value, timeZone);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return asUtc - Math.floor(value.getTime() / 1000) * 1000;
}

/** Milliseconds Jerusalem is ahead of UTC at that instant (2h or 3h). */
export function jerusalemOffsetMs(value: Date): number {
  return zonedOffsetMs(value, JERUSALEM_TIME_ZONE);
}

/**
 * The instant clocks in `timeZone` show this wall time. Out-of-range day/month values
 * roll over like Date.UTC. A time skipped by a spring-forward transition lands an hour later.
 */
export function zonedWallTimeToDate(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  second = 0,
  timeZone: string | null | undefined = JERUSALEM_TIME_ZONE,
): Date {
  const zone = normalizeIanaTimeZone(timeZone);
  const wall = Date.UTC(year, month - 1, day, hour, minute, second);
  const firstGuess = wall - zonedOffsetMs(new Date(wall), zone);
  const offset = zonedOffsetMs(new Date(firstGuess), zone);
  return new Date(wall - offset);
}

/**
 * The instant Jerusalem clocks show this wall time. Out-of-range day/month values
 * roll over like Date.UTC. A time skipped by the spring change lands an hour later.
 */
export function jerusalemWallTimeToDate(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  second = 0,
): Date {
  return zonedWallTimeToDate(year, month, day, hour, minute, second, JERUSALEM_TIME_ZONE);
}

/** Same wall-clock time in `timeZone`, `days` calendar days later (DST-safe). */
export function addZonedDays(
  value: Date,
  days: number,
  timeZone: string | null | undefined = JERUSALEM_TIME_ZONE,
): Date {
  const zone = normalizeIanaTimeZone(timeZone);
  const p = zonedParts(value, zone);
  return zonedWallTimeToDate(
    p.year,
    p.month,
    p.day + days,
    p.hour,
    p.minute,
    p.second,
    zone,
  );
}

/** Same Jerusalem wall-clock time, `days` calendar days later. */
export function addJerusalemDays(value: Date, days: number): Date {
  return addZonedDays(value, days, JERUSALEM_TIME_ZONE);
}

/** Same wall-clock time and day of month in `timeZone`, clamped to target month length. */
export function addZonedMonths(
  value: Date,
  months: number,
  timeZone: string | null | undefined = JERUSALEM_TIME_ZONE,
): Date {
  const zone = normalizeIanaTimeZone(timeZone);
  const p = zonedParts(value, zone);
  const target = new Date(Date.UTC(p.year, p.month - 1 + months, 1));
  const lastDay = new Date(
    Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0),
  ).getUTCDate();
  return zonedWallTimeToDate(
    target.getUTCFullYear(),
    target.getUTCMonth() + 1,
    Math.min(p.day, lastDay),
    p.hour,
    p.minute,
    p.second,
    zone,
  );
}

/** Same Jerusalem wall-clock time and day of month, clamped to the target month's length. */
export function addJerusalemMonths(value: Date, months: number): Date {
  return addZonedMonths(value, months, JERUSALEM_TIME_ZONE);
}

/** YYYY-MM-DD in `timeZone` (defaults to Asia/Jerusalem). */
export function formatZonedYmd(
  value: Date,
  timeZone: string | null | undefined = JERUSALEM_TIME_ZONE,
): string {
  const p = zonedParts(value, timeZone);
  return `${p.year}-${String(p.month).padStart(2, "0")}-${String(p.day).padStart(2, "0")}`;
}

/**
 * YYYY-MM-DD HH:mm in an arbitrary IANA zone (Intl). Invalid zone → null.
 */
export function formatWallDateTime(
  value: Date,
  timeZone: string,
): string | null {
  const zone = String(timeZone ?? "").trim();
  if (!zone) return null;
  try {
    const dtf = new Intl.DateTimeFormat("en-US", {
      timeZone: zone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    });
    const parts: Record<string, string> = {};
    for (const part of dtf.formatToParts(value)) {
      if (part.type !== "literal") parts[part.type] = part.value;
    }
    const y = Number(parts.year);
    const m = Number(parts.month);
    const d = Number(parts.day);
    const h = Number(parts.hour) % 24;
    const min = Number(parts.minute);
    if (![y, m, d, h, min].every((n) => Number.isFinite(n))) return null;
    const pad = (part: number) => String(part).padStart(2, "0");
    return `${y}-${pad(m)}-${pad(d)} ${pad(h)}:${pad(min)}`;
  } catch {
    return null;
  }
}

/** YYYY-MM-DD HH:mm on Jerusalem clocks. */
export function formatJerusalemDateTime(value: Date): string {
  return (
    formatWallDateTime(value, JERUSALEM_TIME_ZONE) ??
    (() => {
      const p = jerusalemParts(value);
      const pad = (part: number) => String(part).padStart(2, "0");
      return `${p.year}-${pad(p.month)}-${pad(p.day)} ${pad(p.hour)}:${pad(p.minute)}`;
    })()
  );
}

/**
 * True when `ymd` is a real Gregorian calendar day as YYYY-MM-DD.
 * Regex shape alone is not enough (rejects 2025-02-29, 2025-13-01, etc.).
 */
export function isValidCalendarYmd(ymd: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(ymd)) {
    return false;
  }
  const y = Number(ymd.slice(0, 4));
  const m = Number(ymd.slice(5, 7));
  const d = Number(ymd.slice(8, 10));
  if (!Number.isFinite(y) || !Number.isFinite(m) || !Number.isFinite(d)) {
    return false;
  }
  if (m < 1 || m > 12 || d < 1 || d > 31) {
    return false;
  }
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}
