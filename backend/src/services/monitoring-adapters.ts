/**
 * Source-independent monitoring adapters for internal Lucy data and composite
 * multi-source conditions. Reuses existing Prisma tables and domain fetchers —
 * no new tables or parallel monitoring engines.
 */
import { createHash } from "node:crypto";
import {
  formatZonedYmd,
  JERUSALEM_TIME_ZONE,
  type LlmComposeCondition,
  type LlmInternalDataCondition,
} from "@workee/shared";
import { prisma } from "../database/prisma.js";
import type {
  ComposeEvalFacts,
  StructuredEvalFact,
} from "./compose-condition.js";
import { loadComposeFacts } from "./compose-facts.js";
import {
  fetchFlightChangedWatch,
  fetchFlightEtaWatch,
} from "./flights.js";
import { fetchBusEtaWatch } from "./routes.js";
import {
  fetchSportsSchedule,
  minutesUntilKickoff,
  nextUpcomingMatch,
  sportsMatchFingerprint,
} from "./sports-schedule.service.js";
import {
  collectConditionFieldRefs,
  enrichEvalFactsForExpr,
} from "./watch-expr.js";

function asVisibleIds(value: unknown): string[] {
  return Array.isArray(value) ? value.map(String) : [];
}

function rowTextSummary(data: unknown, fallback: string): string {
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    return fallback;
  }
  const rec = data as Record<string, unknown>;
  const label = String(
    rec.title ?? rec.item ?? rec.name ?? rec.label ?? rec["פריט"] ?? rec["משימה"] ?? fallback,
  ).trim();
  return label || fallback;
}

function rowDueYmd(data: unknown): string | null {
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    return null;
  }
  const rec = data as Record<string, unknown>;
  const raw = String(
    rec.date ?? rec.due_date ?? rec.dueDate ?? rec["תאריך"] ?? "",
  ).trim();
  const match = raw.match(/^(\d{4}-\d{2}-\d{2})/);
  return match ? match[1]! : null;
}

function matchesStructuredFilter(input: {
  id: string;
  key: string;
  label: string;
  itemId?: string;
  matchKey?: string;
}): boolean {
  if (input.itemId && input.id !== input.itemId) {
    return false;
  }
  if (input.matchKey) {
    const needle = input.matchKey.trim().toLowerCase();
    if (!needle) return true;
    const hay = `${input.key} ${input.label}`.toLowerCase();
    return hay.includes(needle);
  }
  return true;
}

export interface InternalDataWatchFacts {
  count: number;
  overdueCount: number;
  fingerprint: string;
  summaryHe: string;
}

/**
 * Evaluate Lucy's own internal data (tasks / shopping / custom_list / filings / reminders)
 * for an `internal_data` watch condition. Strictly scoped to `userId` and visible to `ownerId`.
 */
export async function fetchInternalDataWatchFacts(input: {
  userId: string;
  ownerId: string;
  condition: LlmInternalDataCondition;
  now?: Date;
  timeZone?: string | null;
}): Promise<InternalDataWatchFacts> {
  const now = input.now ?? new Date();
  const tz = input.timeZone ?? JERUSALEM_TIME_ZONE;
  const todayYmd = formatZonedYmd(now, tz);
  const { domain, listName, itemId, matchKey } = input.condition;

  if (domain === "filings") {
    const rows = await prisma.employeeFiling.findMany({
      where: {
        deletedAt: null,
        employee: { userId: input.userId },
      },
      select: {
        id: true,
        employeeId: true,
        itemName: true,
        itemInfo: true,
        itemDescription: true,
        visibleTo: true,
        updatedAt: true,
      },
      orderBy: { id: "asc" },
    });
    const visible = rows.filter(
      (r) =>
        r.employeeId === input.ownerId ||
        asVisibleIds(r.visibleTo).includes(input.ownerId),
    );
    const matched = visible.filter((r) =>
      matchesStructuredFilter({
        id: r.id,
        key: r.itemName,
        label: `${r.itemName} ${r.itemDescription} ${r.itemInfo}`,
        itemId,
        matchKey,
      }),
    );
    const fpRaw = matched
      .map((r) => `${r.id}:${r.itemName}:${r.itemInfo}:${r.itemDescription}`)
      .join("\n");
    const fingerprint = createHash("sha256").update(fpRaw, "utf8").digest("hex");
    const summaryHe =
      matched.length > 0
        ? `עדכון בתיוקים (${matched.length}): ${matched
            .slice(0, 3)
            .map((r) => r.itemName)
            .join(", ")}.`
        : "אין תיוקים תואמים במעקב.";
    return { count: matched.length, overdueCount: 0, fingerprint, summaryHe };
  }

  if (domain === "reminders") {
    const rows = await prisma.reminder.findMany({
      where: {
        userId: input.userId,
        ownerId: input.ownerId,
        status: "active",
        composeCondition: { equals: undefined },
      },
      select: {
        id: true,
        itemKey: true,
        itemLabel: true,
        fireAt: true,
        status: true,
      },
      orderBy: { id: "asc" },
    });
    const matched = rows.filter((r) =>
      matchesStructuredFilter({
        id: r.id,
        key: r.itemKey,
        label: r.itemLabel,
        itemId,
        matchKey,
      }),
    );
    const overdueCount = matched.filter((r) => r.fireAt.getTime() < now.getTime()).length;
    const fpRaw = matched
      .map((r) => `${r.id}:${r.itemLabel}:${r.fireAt.toISOString()}:${r.status}`)
      .join("\n");
    const fingerprint = createHash("sha256").update(fpRaw, "utf8").digest("hex");
    const summaryHe =
      matched.length > 0
        ? `עדכון בתזכורות (${matched.length}, באיחור: ${overdueCount}): ${matched
            .slice(0, 3)
            .map((r) => r.itemLabel)
            .join(", ")}.`
        : "אין תזכורות תואמות במעקב.";
    return { count: matched.length, overdueCount, fingerprint, summaryHe };
  }

  // tasks | shopping | custom_list
  const listType = domain === "custom_list" ? "custom" : domain;
  const rows = await prisma.employeeListItem.findMany({
    where: {
      deletedAt: null,
      list: {
        deletedAt: null,
        listType,
        ...(domain === "custom_list" && listName ? { name: listName } : {}),
        employee: { userId: input.userId },
      },
    },
    select: {
      id: true,
      itemKey: true,
      data: true,
      visibleTo: true,
      urgency: true,
      list: {
        select: {
          employeeId: true,
          name: true,
          visibleTo: true,
        },
      },
    },
    orderBy: { id: "asc" },
  });
  const visible = rows.filter(
    (r) =>
      r.list.employeeId === input.ownerId ||
      asVisibleIds(r.visibleTo).includes(input.ownerId) ||
      asVisibleIds(r.list.visibleTo).includes(input.ownerId),
  );
  const matched = visible.filter((r) =>
    matchesStructuredFilter({
      id: r.id,
      key: r.itemKey,
      label: rowTextSummary(r.data, r.itemKey),
      itemId,
      matchKey,
    }),
  );
  const overdueCount = matched.filter((r) => {
    const due = rowDueYmd(r.data);
    return due != null && due < todayYmd;
  }).length;
  const fpRaw = matched
    .map((r) => `${r.id}:${r.itemKey}:${r.urgency}:${JSON.stringify(r.data)}`)
    .join("\n");
  const fingerprint = createHash("sha256").update(fpRaw, "utf8").digest("hex");
  const domainHe =
    domain === "tasks"
      ? "משימות"
      : domain === "shopping"
        ? "קניות"
        : listName
          ? `רשימת «${listName}»`
          : "רשימה";
  const summaryHe =
    matched.length > 0
      ? `עדכון ב${domainHe} (${matched.length}): ${matched
          .slice(0, 3)
          .map((r) => rowTextSummary(r.data, r.itemKey))
          .join(", ")}.`
      : `אין פריטים תואמים ב${domainHe}.`;
  return { count: matched.length, overdueCount, fingerprint, summaryHe };
}

/**
 * Resolve `internal.*` numeric fields for `watch-expr.ts` multi-source expressions.
 */
export async function resolveInternalNumericField(input: {
  field: string;
  userId?: string;
  ownerId?: string;
  now?: Date;
  timeZone?: string | null;
}): Promise<number | null> {
  if (!input.userId || !input.ownerId) {
    return null;
  }
  const f = input.field.trim().toLowerCase();
  if (f === "internal.tasks_count") {
    const res = await fetchInternalDataWatchFacts({
      userId: input.userId,
      ownerId: input.ownerId,
      condition: { type: "internal_data", domain: "tasks", check: "changed" },
      now: input.now,
      timeZone: input.timeZone,
    });
    return res.count;
  }
  if (f === "internal.overdue_tasks_count") {
    const res = await fetchInternalDataWatchFacts({
      userId: input.userId,
      ownerId: input.ownerId,
      condition: { type: "internal_data", domain: "tasks", check: "overdue_any" },
      now: input.now,
      timeZone: input.timeZone,
    });
    return res.overdueCount;
  }
  if (f === "internal.shopping_count") {
    const res = await fetchInternalDataWatchFacts({
      userId: input.userId,
      ownerId: input.ownerId,
      condition: { type: "internal_data", domain: "shopping", check: "changed" },
      now: input.now,
      timeZone: input.timeZone,
    });
    return res.count;
  }
  if (f === "internal.filings_count") {
    const res = await fetchInternalDataWatchFacts({
      userId: input.userId,
      ownerId: input.ownerId,
      condition: { type: "internal_data", domain: "filings", check: "changed" },
      now: input.now,
      timeZone: input.timeZone,
    });
    return res.count;
  }
  if (f === "internal.reminders_count") {
    const res = await fetchInternalDataWatchFacts({
      userId: input.userId,
      ownerId: input.ownerId,
      condition: { type: "internal_data", domain: "reminders", check: "changed" },
      now: input.now,
      timeZone: input.timeZone,
    });
    return res.count;
  }
  return null;
}

/**
 * Load evaluation facts for one child condition inside a `composite` multi-source watch.
 */
export async function loadChildConditionFacts(input: {
  child: LlmComposeCondition;
  userId: string;
  ownerId: string;
  composePlace: string;
  composeAspects?: string[];
  now: Date;
  timeZone?: string | null;
}): Promise<{ facts: ComposeEvalFacts; summaryHe: string }> {
  const { child, userId, ownerId, composePlace, composeAspects, now, timeZone } = input;

  if (child.type === "internal_data") {
    const res = await fetchInternalDataWatchFacts({
      userId,
      ownerId,
      condition: child,
      now,
      timeZone,
    });
    return {
      facts: { internalData: res },
      summaryHe: res.summaryHe,
    };
  }

  if (child.type === "weather_rain" || child.type === "weather_changed") {
    const bundle = await loadComposeFacts({
      composeSource: "weather",
      subjectEmployeeId: ownerId,
      repeat: "once",
      composePlace: (child.place ?? "").trim() || composePlace,
      composeAspects,
      weatherDayOffset: child.dayOffset,
      timeZone,
      now,
      composeCondition: child,
    });
    return {
      facts: bundle?.eval ?? {},
      summaryHe: bundle?.fixedBody ?? "",
    };
  }

  if (child.type === "market_price" || child.type === "market_change_compare") {
    const childPlace =
      child.type === "market_price" && child.symbol
        ? child.symbol.trim()
        : composePlace;
    const bundle = await loadComposeFacts({
      composeSource: "market",
      subjectEmployeeId: ownerId,
      repeat: "once",
      composePlace: childPlace,
      composeAspects,
      timeZone,
      now,
      composeCondition: child,
    });
    return {
      facts: bundle?.eval ?? {},
      summaryHe: bundle?.fixedBody ?? "",
    };
  }

  if (child.type === "mashov_new" || child.type === "smartschool_new") {
    const bundle = await loadComposeFacts({
      composeSource: child.type === "mashov_new" ? "mashov" : "smartschool",
      subjectEmployeeId: ownerId,
      repeat: "once",
      composePlace: (child.child ?? "").trim() || composePlace,
      composeAspects: child.aspects?.length ? child.aspects : composeAspects,
      timeZone,
      now,
      composeCondition: child,
    });
    return {
      facts: bundle?.eval ?? {},
      summaryHe: bundle?.fixedBody ?? "",
    };
  }

  if (child.type === "flight_eta") {
    const eta = await fetchFlightEtaWatch({
      airport: child.airport,
      direction: child.direction,
      flight: child.flight,
      airline: child.airline,
      city: child.city,
      now,
    });
    return {
      facts: {
        flightEtaMinutes: eta.minutes,
        flightEtaFingerprint: eta.fingerprint,
      },
      summaryHe: eta.summary ? `טיסה: ${eta.summary}` : "",
    };
  }

  if (child.type === "flight_changed") {
    const changed = await fetchFlightChangedWatch({
      airport: child.airport,
      direction: child.direction,
      flight: child.flight,
      now,
    });
    return {
      facts: { flightChangedFingerprint: changed.fingerprint },
      summaryHe: changed.summary ? `עדכון בטיסה: ${changed.summary}` : "",
    };
  }

  if (child.type === "bus_eta") {
    const eta = await fetchBusEtaWatch({
      origin: child.origin,
      destination: child.destination,
      line: child.line,
      headsign: child.headsign,
      now,
    });
    return {
      facts: {
        busEtaMinutes: eta.minutes,
        busEtaFingerprint: eta.fingerprint,
      },
      summaryHe: eta.summary ? `תחבורה: ${eta.summary}` : "",
    };
  }

  if (child.type === "sports_match") {
    const schedule = await fetchSportsSchedule({
      team: child.team,
      competition: child.competition,
      userId,
      now,
    });
    const match = nextUpcomingMatch(schedule, now);
    const mins = match ? minutesUntilKickoff(match.kickoffIso, now) : null;
    const fp = match ? sportsMatchFingerprint(match).slice(0, 64) : "";
    return {
      facts: { sportsMatchEtaMinutes: mins, sportsMatchFingerprint: fp },
      summaryHe:
        match && mins != null
          ? `משחק של ${child.team} נגד ${match.opponent} בעוד כ־${mins} דקות`
          : "",
    };
  }

  if (child.type === "expr" || child.type === "field_changed") {
    const refs = collectConditionFieldRefs(child);
    if (refs.some((ref) => ref.field.startsWith("mashov."))) {
      const entity = refs.find((ref) => ref.entity)?.entity ?? composePlace;
      const loaded = await loadComposeFacts({
        composeSource: "mashov",
        subjectEmployeeId: ownerId,
        composePlace: entity,
        composeCondition: child,
        now,
        timeZone,
      });
      return {
        facts: loaded?.eval ?? {},
        summaryHe: loaded?.fixedBody ?? loaded?.facts ?? "",
      };
    }
    const enriched = await enrichEvalFactsForExpr({
      condition: child,
      evalFacts: {},
      factsBundle: { facts: "", factsLabel: "" },
      composeSource: "",
      composePlace,
      now,
      userId,
      ownerId,
      timeZone,
    });
    return {
      facts: enriched.evalFacts,
      summaryHe: enriched.factsBundle.fixedBody ?? enriched.factsBundle.facts ?? "",
    };
  }

  return { facts: {}, summaryHe: "" };
}

/**
 * Map already-normalized grade rows into shared eval facts.
 * Does not fetch, compare, or decide whether to notify.
 * Non-numeric text stays non-numeric. Same subject+date+type with two
 * different numbers is a conflict, not two events.
 */
export function gradeRowsToStructuredFacts(input: {
  source: string;
  field: string;
  entity: string;
  observedAt: string;
  rows: Array<{ subject: string; grade: string; date: string; type: string }>;
}): StructuredEvalFact[] {
  const entity = input.entity.trim();
  const groups = new Map<
    string,
    Array<{ subject: string; grade: string; date: string; type: string }>
  >();
  for (const row of input.rows) {
    const subject = row.subject.trim();
    const date = row.date.trim().slice(0, 10);
    const type = row.type.trim();
    const key = `${entity}|${subject.toLowerCase()}|${date}|${type.toLowerCase()}`;
    const list = groups.get(key) ?? [];
    list.push(row);
    groups.set(key, list);
  }
  const out: StructuredEvalFact[] = [];
  for (const [key, rows] of groups) {
    const numbers = new Set<string>();
    const texts = new Set<string>();
    for (const row of rows) {
      const text = row.grade.trim();
      texts.add(text);
      if (/^-?\d+(\.\d+)?$/.test(text)) {
        numbers.add(text);
      }
    }
    const sample = rows[0]!;
    const subject = sample.subject.trim();
    const eventId = createHash("sha256")
      .update(`${input.source}|${key}|${[...texts].sort().join(",")}`, "utf8")
      .digest("hex")
      .slice(0, 32);
    const base = {
      source: input.source,
      field: input.field,
      ...(entity ? { entity } : {}),
      ...(subject ? { qualifier: subject } : {}),
      eventId,
      observedAt: input.observedAt,
      provenance: {
        sourceId: input.source,
        kind: "api" as const,
        fetchedAt: input.observedAt,
      },
    };
    if (texts.size === 0 || [...texts].every((t) => !t)) {
      out.push({
        ...base,
        valueNumber: null,
        status: "missing",
      });
      continue;
    }
    if (numbers.size > 1 || (numbers.size === 1 && texts.size > 1)) {
      out.push({
        ...base,
        valueNumber: null,
        valueText: [...texts].join("|"),
        status: "conflict",
      });
      continue;
    }
    if (numbers.size === 1 && texts.size === 1) {
      out.push({
        ...base,
        valueNumber: Number([...numbers][0]),
        valueText: [...texts][0],
        status: "grounded",
      });
      continue;
    }
    out.push({
      ...base,
      valueNumber: null,
      valueText: [...texts][0],
      status: "non_numeric",
    });
  }
  return out;
}
