/**
 * Model-driven UWM event candidate extraction (generic, domain-agnostic).
 *
 * Hosted web_search / page fetch return prose; when deterministic
 * extractEventAtFromRetrievalText cannot resolve a single eventAt (common on
 * multi-event listings), a thin model pass returns structured candidates.
 * Backend independently validates calendar/timezone/UTC and never trusts the
 * model as proof. Feeds the existing RawMonitorCandidate → normalize pipeline.
 */
import OpenAI from "openai";
import { getEnv } from "../config/env.js";
import { loadLlmConfig } from "../config/llm.js";
import {
  extractOutputText,
  usesGpt6RequestRules,
} from "./llm-client.js";
import {
  inferLocaleTimeZone,
  isValidIanaTimeZone,
  zonedLocalToUtc,
} from "./uwm-event-at.js";
import type { RawMonitorCandidate } from "./uwm-normalize.js";

/** Structured candidate proposed by the model — not yet trusted. */
export type ModelEventCandidateProposal = {
  title: string;
  /** YYYY-MM-DD local civil date when known. */
  localDate?: string | null;
  /** HH:mm local start when known. */
  localTime?: string | null;
  /** IANA zone or null when only grounded by locale/user default. */
  timeZone?: string | null;
  /** Absolute ISO with Z/offset when the source already states one. */
  absoluteEventAt?: string | null;
  url?: string | null;
  evidenceSnippet?: string | null;
  temporalStatus?: "upcoming" | "past" | "unknown" | null;
  /** Model marks the intent-matching pick; Backend may override. */
  selectedForIntent?: boolean | null;
  confidence?: number | null;
  ambiguity?: string | null;
};

export type ValidatedEventCandidate = {
  candidate: RawMonitorCandidate;
  eventAtIso: string;
  localWall: string;
  timeZone: string;
  timeZoneSource: "explicit_offset" | "named_zone" | "user_default" | "locale_default";
  temporalStatus: "upcoming" | "past" | "unknown";
  selectedForIntent: boolean;
  evidenceSnippet: string;
  ambiguity: string | null;
  validation: "accepted";
};

export type RejectedEventCandidate = {
  proposal: ModelEventCandidateProposal;
  validation: "rejected";
  reason: string;
};

export type EventCandidateExtractResult = {
  accepted: ValidatedEventCandidate[];
  rejected: RejectedEventCandidate[];
  /** Intent-matching upcoming pick after Backend selection, or null. */
  selected: ValidatedEventCandidate | null;
  rawModelText: string;
};

export type EventCandidateExtractImpl = (input: {
  text: string;
  sources: string[];
  intent: string;
  canonicalQuery: string;
  nowIso: string;
  defaultTimeZone: string | null;
}) => Promise<string>;

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const TIME_RE = /^(\d{1,2}):(\d{2})$/;

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

function parseJsonPayload(raw: string): unknown {
  const trimmed = String(raw ?? "").trim();
  if (!trimmed) return null;
  try {
    return JSON.parse(trimmed);
  } catch {
    const fence = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
    if (fence?.[1]) {
      try {
        return JSON.parse(fence[1].trim());
      } catch {
        // fall through
      }
    }
    const start = trimmed.indexOf("{");
    const end = trimmed.lastIndexOf("}");
    if (start >= 0 && end > start) {
      try {
        return JSON.parse(trimmed.slice(start, end + 1));
      } catch {
        return null;
      }
    }
    return null;
  }
}

/** Normalize model JSON into proposal rows (fail soft on junk). */
export function parseModelEventCandidateProposals(
  raw: string,
): ModelEventCandidateProposal[] {
  const parsed = parseJsonPayload(raw);
  if (!parsed || typeof parsed !== "object") return [];
  const root = parsed as Record<string, unknown>;
  const rowsRaw = Array.isArray(root)
    ? root
    : Array.isArray(root.candidates)
      ? root.candidates
      : Array.isArray(root.events)
        ? root.events
        : [];
  const out: ModelEventCandidateProposal[] = [];
  for (const row of rowsRaw) {
    if (!row || typeof row !== "object" || Array.isArray(row)) continue;
    const r = row as Record<string, unknown>;
    const title = String(r.title ?? r.name ?? r.event ?? "").trim();
    if (!title) continue;
    const temporalRaw = String(r.temporalStatus ?? r.status ?? r.temporal ?? "")
      .trim()
      .toLowerCase();
    let temporalStatus: ModelEventCandidateProposal["temporalStatus"] = "unknown";
    if (temporalRaw === "upcoming" || temporalRaw === "future") {
      temporalStatus = "upcoming";
    } else if (
      temporalRaw === "past" ||
      temporalRaw === "completed" ||
      temporalRaw === "done"
    ) {
      temporalStatus = "past";
    }
    out.push({
      title: title.slice(0, 200),
      localDate: r.localDate != null ? String(r.localDate).trim() : null,
      localTime: r.localTime != null ? String(r.localTime).trim() : null,
      timeZone: r.timeZone != null ? String(r.timeZone).trim() : null,
      absoluteEventAt:
        r.absoluteEventAt != null
          ? String(r.absoluteEventAt).trim()
          : r.eventAt != null
            ? String(r.eventAt).trim()
            : null,
      url: r.url != null ? String(r.url).trim() : null,
      evidenceSnippet:
        r.evidenceSnippet != null
          ? String(r.evidenceSnippet).trim().slice(0, 400)
          : r.evidence != null
            ? String(r.evidence).trim().slice(0, 400)
            : null,
      temporalStatus,
      selectedForIntent:
        r.selectedForIntent === true ||
        r.selected === true ||
        r.isSelected === true,
      confidence:
        typeof r.confidence === "number" && Number.isFinite(r.confidence)
          ? r.confidence
          : null,
      ambiguity: r.ambiguity != null ? String(r.ambiguity).trim() : null,
    });
  }
  return out;
}

/**
 * Backend validation: calendar + timezone + UTC. Model proposal is never
 * automatic proof.
 */
export function validateModelEventCandidate(input: {
  proposal: ModelEventCandidateProposal;
  now: Date;
  defaultTimeZone?: string | null;
  fallbackSources?: string[];
  /** Retrieval corpus for locale/place zone inference (existing UWM policy). */
  corpus?: string;
}): ValidatedEventCandidate | RejectedEventCandidate {
  const p = input.proposal;
  if (p.ambiguity && String(p.ambiguity).trim().length > 0 && !p.absoluteEventAt && !p.localDate) {
    return { proposal: p, validation: "rejected", reason: "ambiguous" };
  }

  let eventAtIso: string | null = null;
  let localWall = "";
  let timeZone = "";
  let timeZoneSource: ValidatedEventCandidate["timeZoneSource"] = "named_zone";

  const abs = String(p.absoluteEventAt ?? "").trim();
  if (abs) {
    const ms = Date.parse(abs);
    if (!Number.isFinite(ms)) {
      return { proposal: p, validation: "rejected", reason: "invalid_absolute" };
    }
    // Require explicit Z or numeric offset for absolute trust.
    if (!/(Z|[+-]\d{2}:?\d{2})$/i.test(abs.replace(/\s+/, "T"))) {
      return {
        proposal: p,
        validation: "rejected",
        reason: "absolute_missing_offset",
      };
    }
    eventAtIso = new Date(ms).toISOString();
    localWall = eventAtIso.slice(0, 16);
    timeZone = "UTC";
    timeZoneSource = "explicit_offset";
  } else {
    const date = String(p.localDate ?? "").trim();
    const time = String(p.localTime ?? "").trim();
    const dm = date.match(DATE_RE);
    const tm = time.match(TIME_RE);
    if (!dm || !tm) {
      return {
        proposal: p,
        validation: "rejected",
        reason: !dm ? "missing_or_invalid_date" : "missing_or_invalid_time",
      };
    }
    const year = Number(dm[1]);
    const month = Number(dm[2]);
    const day = Number(dm[3]);
    const hour = Number(tm[1]);
    const minute = Number(tm[2]);
    if (month < 1 || month > 12 || day < 1 || day > 31 || hour > 23 || minute > 59) {
      return { proposal: p, validation: "rejected", reason: "calendar_out_of_range" };
    }
    const zoneCand = String(p.timeZone ?? "").trim();
    const userZone = String(input.defaultTimeZone ?? "").trim();
    if (zoneCand && isValidIanaTimeZone(zoneCand)) {
      timeZone = zoneCand;
      timeZoneSource = "named_zone";
    } else if (userZone && isValidIanaTimeZone(userZone)) {
      timeZone = userZone;
      timeZoneSource = "user_default";
    } else {
      const inferred = inferLocaleTimeZone(
        input.corpus ?? `${p.title} ${p.evidenceSnippet ?? ""}`,
        input.fallbackSources,
        input.defaultTimeZone,
      );
      if (!inferred) {
        return { proposal: p, validation: "rejected", reason: "missing_timezone" };
      }
      timeZone = inferred.zone;
      timeZoneSource =
        inferred.source === "user_default"
          ? "user_default"
          : inferred.source === "locale_default"
            ? "locale_default"
            : "named_zone";
    }
    const utc = zonedLocalToUtc({
      year,
      month,
      day,
      hour,
      minute,
      timeZone,
    });
    if (!utc) {
      return { proposal: p, validation: "rejected", reason: "tz_conversion_failed" };
    }
    eventAtIso = utc.toISOString();
    localWall = `${year}-${pad2(month)}-${pad2(day)}T${pad2(hour)}:${pad2(minute)}`;
  }

  if (!eventAtIso) {
    return { proposal: p, validation: "rejected", reason: "no_event_at" };
  }

  const eventMs = Date.parse(eventAtIso);
  let temporalStatus: ValidatedEventCandidate["temporalStatus"] = "unknown";
  if (Number.isFinite(eventMs)) {
    temporalStatus = eventMs > input.now.getTime() ? "upcoming" : "past";
  }
  // Model "past" label cannot override a still-future absolute instant, and
  // vice versa — Backend clock wins.
  if (p.temporalStatus === "past" && temporalStatus === "upcoming") {
    // keep upcoming from clock
  }

  const url =
    String(p.url ?? "").trim() ||
    (input.fallbackSources ?? []).find((s) => /^https?:\/\//i.test(s)) ||
    undefined;

  const candidate: RawMonitorCandidate = {
    title: p.title,
    url,
    sourceUrls: url ? [url] : [...(input.fallbackSources ?? [])].slice(0, 3),
    summary: (p.evidenceSnippet ?? "").slice(0, 280) || undefined,
    eventAt: eventAtIso,
    retrievalOk: true,
    attributes: {
      eventAtLocal: localWall,
      eventAtTimeZone: timeZone,
      eventAtTimeZoneSource: timeZoneSource,
      eventAtSnippet: (p.evidenceSnippet ?? "").slice(0, 160),
      eventAtExtractedFrom: "model_structured",
      modelConfidence:
        typeof p.confidence === "number" ? p.confidence : null,
    },
  };

  return {
    candidate,
    eventAtIso,
    localWall,
    timeZone,
    timeZoneSource,
    temporalStatus,
    selectedForIntent: Boolean(p.selectedForIntent),
    evidenceSnippet: p.evidenceSnippet ?? "",
    ambiguity: p.ambiguity ?? null,
    validation: "accepted",
  };
}

/**
 * Choose the intent-matching upcoming event. Prefers model selection when it
 * is upcoming+valid; else earliest upcoming. Never returns a past event.
 */
export function selectIntentMatchingCandidate(
  accepted: ValidatedEventCandidate[],
): ValidatedEventCandidate | null {
  const upcoming = accepted
    .filter((a) => a.temporalStatus === "upcoming")
    .sort(
      (a, b) => Date.parse(a.eventAtIso) - Date.parse(b.eventAtIso),
    );
  if (upcoming.length === 0) return null;
  const modelPick = upcoming.find((a) => a.selectedForIntent);
  return modelPick ?? upcoming[0]!;
}

function buildExtractPrompt(input: {
  text: string;
  sources: string[];
  intent: string;
  canonicalQuery: string;
  nowIso: string;
  defaultTimeZone: string | null;
}): string {
  return [
    "Extract structured event candidates from the retrieval text for an open-domain monitor.",
    "Domain-agnostic: sports, concerts, conferences, flights, ticket sales, deadlines, or any dated event.",
    "Return ONLY JSON: {\"candidates\":[{...}]}",
    "Each candidate fields: title (string), localDate (YYYY-MM-DD|null), localTime (HH:mm|null),",
    "timeZone (IANA|null), absoluteEventAt (ISO with Z/offset|null), url (string|null),",
    "evidenceSnippet (short quote from the text), temporalStatus (upcoming|past|unknown),",
    "selectedForIntent (boolean — true for the single best match to the user intent),",
    "confidence (0-1), ambiguity (string|null when unclear).",
    "Rules:",
    "- Do NOT invent dates or times absent from the text.",
    "- Multi-event pages: list distinct dated rows; mark past vs upcoming using nowIso.",
    "- selectedForIntent: exactly one upcoming match for the intent when possible; else all false.",
    "- Prefer absoluteEventAt only when the source states an explicit offset/Z.",
    "- Otherwise localDate+localTime+timeZone (use defaultTimeZone only when the text is clearly in that locale and no conflicting foreign zone).",
    `- nowIso: ${input.nowIso}`,
    `- defaultTimeZone: ${input.defaultTimeZone ?? "null"}`,
    `- intent: ${input.intent || "(none)"}`,
    `- canonicalQuery: ${input.canonicalQuery || "(none)"}`,
    `sources:\n${(input.sources ?? []).slice(0, 8).join("\n") || "(none)"}`,
    "retrieval text:",
    input.text.slice(0, 12_000),
  ].join("\n");
}

async function defaultExtractImpl(input: {
  text: string;
  sources: string[];
  intent: string;
  canonicalQuery: string;
  nowIso: string;
  defaultTimeZone: string | null;
}): Promise<string> {
  const apiKey = getEnv().OPENAI_API_KEY;
  if (!apiKey) return '{"candidates":[]}';
  const client = new OpenAI({ apiKey });
  const model = loadLlmConfig().model;
  const body: Record<string, unknown> = {
    model,
    store: false,
    input: buildExtractPrompt(input),
  };
  if (usesGpt6RequestRules(model)) {
    body.reasoning = { effort: "low" };
  }
  const response = await client.responses.create(
    body as OpenAI.Responses.ResponseCreateParamsNonStreaming,
  );
  return extractOutputText(
    response as unknown as Parameters<typeof extractOutputText>[0],
  );
}

/**
 * Model propose → Backend validate → select upcoming intent match.
 */
export async function extractValidatedEventCandidates(input: {
  text: string;
  sources: string[];
  intent: string;
  canonicalQuery: string;
  now: Date;
  defaultTimeZone?: string | null;
  extractImpl?: EventCandidateExtractImpl | null;
}): Promise<EventCandidateExtractResult> {
  const text = String(input.text ?? "").trim();
  if (text.length < 8) {
    return {
      accepted: [],
      rejected: [],
      selected: null,
      rawModelText: "",
    };
  }
  const impl = input.extractImpl ?? defaultExtractImpl;
  const rawModelText = await impl({
    text,
    sources: input.sources,
    intent: input.intent,
    canonicalQuery: input.canonicalQuery,
    nowIso: input.now.toISOString(),
    defaultTimeZone: input.defaultTimeZone ?? null,
  });
  const proposals = parseModelEventCandidateProposals(rawModelText);
  const accepted: ValidatedEventCandidate[] = [];
  const rejected: RejectedEventCandidate[] = [];
  for (const proposal of proposals) {
    const result = validateModelEventCandidate({
      proposal,
      now: input.now,
      defaultTimeZone: input.defaultTimeZone,
      fallbackSources: input.sources,
      corpus: text,
    });
    if (result.validation === "accepted") accepted.push(result);
    else rejected.push(result);
  }
  return {
    accepted,
    rejected,
    selected: selectIntentMatchingCandidate(accepted),
    rawModelText,
  };
}

/** Convert selected validated candidate into RawMonitorCandidate list for normalize. */
export function validatedToRawCandidates(
  selected: ValidatedEventCandidate | null,
  extras: ValidatedEventCandidate[] = [],
): RawMonitorCandidate[] {
  const rows = selected
    ? [selected, ...extras.filter((e) => e.eventAtIso !== selected.eventAtIso)]
    : extras;
  // For precise arming we only need the selected upcoming item as primary;
  // still return selected alone to avoid multi-item discover fan-out.
  if (selected) return [selected.candidate];
  return rows.map((r) => r.candidate);
}

export function __testOnly_buildExtractPrompt(
  input: Parameters<typeof buildExtractPrompt>[0],
): string {
  return buildExtractPrompt(input);
}
