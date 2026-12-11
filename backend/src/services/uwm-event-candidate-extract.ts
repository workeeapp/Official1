/**
 * Model-driven UWM event candidate extraction (generic, domain-agnostic).
 *
 * When a trusted event clock is required, the Model interprets retrieved
 * prose and proposes structured candidates. Deterministic regex may supply
 * optional hints only — never semantic authority and never a reason to skip
 * this pass. Backend independently validates calendar/timezone/UTC, grounds
 * evidence in the corpus, and never trusts the model as proof. Feeds the
 * existing RawMonitorCandidate → normalize pipeline.
 */
import { createHash } from "node:crypto";
import OpenAI from "openai";
import { withExternalCache } from "./external-cache.service.js";
import { guardedOpenAiFetch, isLlmSpendBlocked } from "./llm-spend-guard.js";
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
  /** Optional deterministic parse hint — Model must still verify against text. */
  regexHintEventAt?: string | null;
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

/** Collapse punctuation/whitespace for evidence ↔ corpus grounding. */
export function normalizeEvidenceCorpusText(value: string): string {
  return String(value ?? "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}:/.-]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Lexical grounding only: evidence text must appear in the retrieved corpus
 * (full normalized substring, or every significant token).
 *
 * Limitation — this does **not** prove the snippet semantically asserts the
 * proposed event. Unrelated co-occurrence of similar tokens can still pass.
 * `evidenceSupportsProposedClock` adds a date/time-token check; full semantic
 * support remains Model-proposed + Backend fail-closed on ambiguity.
 */
export function isEvidenceGroundedInCorpus(
  evidence: string | null | undefined,
  corpus: string | null | undefined,
): boolean {
  const rawEv = String(evidence ?? "").trim();
  const rawCorp = String(corpus ?? "").trim();
  if (rawEv.length < 4 || rawCorp.length < 4) return false;
  const ev = normalizeEvidenceCorpusText(rawEv);
  const corp = normalizeEvidenceCorpusText(rawCorp);
  if (!ev || !corp) return false;
  if (corp.includes(ev)) return true;
  const tokens = ev.split(" ").filter((t) => t.length >= 4 || /\d/.test(t));
  if (tokens.length === 0) return false;
  return tokens.every((t) => corp.includes(t));
}

/**
 * Require the evidence to carry the proposed civil date (and time when known)
 * so grounding is not satisfied by unrelated words elsewhere in the page.
 */
export function evidenceSupportsProposedClock(input: {
  evidence: string;
  localDate?: string | null;
  localTime?: string | null;
  absoluteEventAt?: string | null;
}): boolean {
  const ev = normalizeEvidenceCorpusText(input.evidence);
  if (!ev) return false;
  const abs = String(input.absoluteEventAt ?? "").trim();
  if (abs) {
    const ms = Date.parse(abs);
    if (!Number.isFinite(ms)) return false;
    const d = new Date(ms);
    const y = String(d.getUTCFullYear());
    const month = pad2(d.getUTCMonth() + 1);
    const day = pad2(d.getUTCDate());
    const hour = pad2(d.getUTCHours());
    const minute = pad2(d.getUTCMinutes());
    const hasDate =
      ev.includes(`${y}-${month}-${day}`) ||
      ev.includes(`${day}/${month}/${y}`) ||
      ev.includes(`${day}.${month}.${y}`) ||
      (ev.includes(y) && ev.includes(`${day}/${month}`));
    const hasTime = ev.includes(`${hour}:${minute}`) || ev.includes("t" + `${hour}:${minute}`);
    return hasDate && hasTime;
  }
  const date = String(input.localDate ?? "").trim();
  const time = String(input.localTime ?? "").trim();
  const dm = date.match(DATE_RE);
  if (!dm) return false;
  const y = dm[1]!;
  const month = dm[2]!;
  const day = dm[3]!;
  const dayNum = String(Number(day));
  const monthNum = String(Number(month));
  const hasDate =
    ev.includes(`${y}-${month}-${day}`) ||
    ev.includes(`${day}/${month}/${y}`) ||
    ev.includes(`${dayNum}/${monthNum}/${y}`) ||
    ev.includes(`${day}.${month}.${y}`) ||
    (ev.includes(y) &&
      (ev.includes(`${dayNum}/${monthNum}`) ||
        ev.includes(` ${dayNum} `) ||
        ev.startsWith(`${dayNum} `)));
  if (!hasDate) return false;
  if (!time) return true;
  const tm = time.match(TIME_RE);
  if (!tm) return false;
  const hour = pad2(Number(tm[1]));
  const minute = pad2(Number(tm[2]));
  const hourNum = String(Number(tm[1]));
  return (
    ev.includes(`${hour}:${minute}`) ||
    ev.includes(`${hourNum}:${minute}`) ||
    ev.includes(`בשעה ${hourNum}:${minute}`) ||
    ev.includes(`בשעה ${hour}:${minute}`)
  );
}

/**
 * Backend validation: calendar + timezone + UTC. Model proposal is never
 * automatic proof. Ambiguity and ungrounded evidence always reject.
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
  if (p.ambiguity && String(p.ambiguity).trim().length > 0) {
    return { proposal: p, validation: "rejected", reason: "ambiguous" };
  }
  const evidence = String(p.evidenceSnippet ?? "").trim();
  if (!evidence) {
    return { proposal: p, validation: "rejected", reason: "missing_evidence" };
  }
  const corpus = String(input.corpus ?? "").trim();
  if (corpus.length >= 8 && !isEvidenceGroundedInCorpus(evidence, corpus)) {
    return {
      proposal: p,
      validation: "rejected",
      reason: "ungrounded_evidence",
    };
  }
  if (
    !evidenceSupportsProposedClock({
      evidence,
      localDate: p.localDate,
      localTime: p.localTime,
      absoluteEventAt: p.absoluteEventAt,
    })
  ) {
    return {
      proposal: p,
      validation: "rejected",
      reason: "evidence_clock_mismatch",
    };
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
 * Choose a uniquely identified upcoming event. Never picks arbitrarily among
 * multiple equally plausible upcoming candidates.
 * - Exactly one selectedForIntent among upcoming → that pick.
 * - Multiple selectedForIntent → fail-closed null.
 * - None selected → only if exactly one upcoming remains; else null.
 * Never returns a past event.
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
  const modelPicks = upcoming.filter((a) => a.selectedForIntent);
  if (modelPicks.length === 1) return modelPicks[0]!;
  if (modelPicks.length > 1) return null;
  if (upcoming.length === 1) return upcoming[0]!;
  return null;
}

function buildExtractPrompt(input: {
  text: string;
  sources: string[];
  intent: string;
  canonicalQuery: string;
  nowIso: string;
  defaultTimeZone: string | null;
  regexHintEventAt?: string | null;
}): string {
  const hint = String(input.regexHintEventAt ?? "").trim();
  return [
    "Extract structured event candidates from the retrieval text for an open-domain monitor.",
    "Domain-agnostic: sports, concerts, conferences, flights, ticket sales, deadlines, or any dated event.",
    "You are the semantic authority for this text — do not defer to any deterministic hint.",
    "Return ONLY JSON: {\"candidates\":[{...}]}",
    "Each candidate fields: title (string), localDate (YYYY-MM-DD|null), localTime (HH:mm|null),",
    "timeZone (IANA|null), absoluteEventAt (ISO with Z/offset|null), url (string|null),",
    "evidenceSnippet (short quote copied from the text), temporalStatus (upcoming|past|unknown),",
    "selectedForIntent (boolean — true for the single best match to the user intent),",
    "confidence (0-1), ambiguity (string|null when unclear).",
    "Rules:",
    "- Do NOT invent dates or times absent from the text.",
    "- evidenceSnippet MUST be a short quote that appears in the retrieval text.",
    "- Multi-event pages: list distinct dated rows; mark past vs upcoming using nowIso.",
    "- selectedForIntent: exactly one upcoming match for the intent when possible; else all false.",
    "- Prefer absoluteEventAt only when the source states an explicit offset/Z.",
    "- Otherwise localDate+localTime+timeZone (use defaultTimeZone only when the text is clearly in that locale and no conflicting foreign zone).",
    "- If the text is ambiguous or conflicting, set ambiguity and do not invent a single certain pick.",
    hint
      ? `- optionalDeterministicHintEventAt: ${hint} (verify against full text; ignore if stale, incomplete, or conflicts with other dated rows).`
      : "- optionalDeterministicHintEventAt: none",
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
  regexHintEventAt?: string | null;
}): Promise<string> {
  const apiKey = getEnv().OPENAI_API_KEY;
  if (!apiKey) return '{"candidates":[]}';
  const model = loadLlmConfig().model;
  const callModel = async (): Promise<string> => {
    const client = new OpenAI({ apiKey, fetch: guardedOpenAiFetch });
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
  };
  // Identical retrieval text (e.g. a web-search cache hit re-polled) must not
  // pay for the same extraction again. Same day only: "upcoming" vs "past"
  // depends on now. Cache trouble never blocks extraction.
  let cacheKeyHash: string;
  try {
    cacheKeyHash = extractCacheHash(model, input);
  } catch {
    return callModel();
  }
  let modelCalled = false;
  let modelText: string | undefined;
  try {
    const cached = await withExternalCache<{ text: string }>({
      provider: "uwm_extract",
      scope: "global",
      query: cacheKeyHash,
      date: input.nowIso.slice(0, 10),
      ttlTier: "DAILY",
      fetcher: async () => {
        modelCalled = true;
        modelText = await callModel();
        return { text: modelText };
      },
    });
    return cached.payload.text;
  } catch (error) {
    // Model ran but the cache write failed → keep its (paid) answer.
    if (modelText !== undefined) return modelText;
    // Model (or spend guard) failure: surface it — never call the model twice.
    if (modelCalled || isLlmSpendBlocked(error)) throw error;
    // Cache read failed before any model call → extract uncached.
    return callModel();
  }
}

/** Stable hash of everything that shapes the extraction except `now`. */
export function extractCacheHash(
  model: string,
  input: {
    text: string;
    sources: string[];
    intent: string;
    canonicalQuery: string;
    defaultTimeZone: string | null;
    regexHintEventAt?: string | null;
  },
): string {
  return createHash("sha256")
    .update(
      JSON.stringify([
        model,
        input.intent,
        input.canonicalQuery,
        input.defaultTimeZone ?? "",
        String(input.regexHintEventAt ?? ""),
        input.sources,
        input.text.slice(0, 12_000),
      ]),
    )
    .digest("hex");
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
  /** Optional regex/deterministic hint — never trusted for arming. */
  regexHintEventAt?: string | null;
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
    regexHintEventAt: input.regexHintEventAt ?? null,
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

/**
 * Convert validated candidates into RawMonitorCandidate rows for normalize.
 * Requires a unique selected pick to emit any rows (fail-closed). Additional
 * Backend-accepted upcoming extras may be persisted alongside the selection
 * (series / multi-event pages) — they are independently validated clocks, not
 * an arbitrary substitute for selection.
 */
export function validatedToRawCandidates(
  selected: ValidatedEventCandidate | null,
  extras: ValidatedEventCandidate[] = [],
): RawMonitorCandidate[] {
  if (!selected) return [];
  const extraCand = extras
    .filter((e) => e.eventAtIso !== selected.eventAtIso)
    .map((e) => e.candidate);
  return [selected.candidate, ...extraCand];
}

export function __testOnly_buildExtractPrompt(
  input: Parameters<typeof buildExtractPrompt>[0],
): string {
  return buildExtractPrompt(input);
}
