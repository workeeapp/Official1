/**
 * EI-Pilot Unit 1 — Live domain-selection scored criteria (deterministic).
 * Market / Places / Jewish only. Does not reopen EI-P0 weather/web_lookup/ESD.
 *
 * Grounding uses resolver/provider outcome text captured in the test harness
 * (re-invoke existing resolve* APIs) — not superficial digit/name cues alone.
 */

import type { LlmMetadata } from "@workee/shared";

export const EI_PILOT_TZ = "Asia/Jerusalem";

export type EiPilotScenarioId =
  | "M-happy"
  | "M-contrast"
  | "M-empty"
  | "P-happy"
  | "P-contrast"
  | "P-empty"
  | "J-happy"
  | "J-contrast"
  | "J-empty";

export type ResolverOutcomeStatus =
  | "ok"
  | "empty"
  | "not_found"
  | "ask_clarify"
  | "provider_error"
  | "unavailable";

export type ResolverEvidence = {
  domain: "market" | "places" | "jewish";
  /** Existing provider label (yahoo / google_places / hebcal). */
  provider: string;
  status: ResolverOutcomeStatus;
  /** Privacy-safe truncated copy of resolver/engine text. */
  privacySafeText: string;
  /**
   * Tokens derived from resolver text for grounding (already privacy-scrubbed).
   * Empty when status is unavailable.
   */
  groundingTokens: string[];
  /** Market: queries from ACTION / resolver. */
  queries?: string[];
  /** Places: geo_mode from ACTION. */
  geoMode?: string | null;
  /**
   * Jewish temporal — do **not** treat wall-clock === wall-clock as proof.
   * - evaluationWallClockYmd: Asia/Jerusalem YMD recorded immediately before send
   * - actionDate: metadata.jewish.date after the turn (may be empty)
   * - resolverCallDate: date arg actually passed into resolveJewishReply (spy)
   * - resolverDateProven: YMD only when production evidence proves it (explicit
   *   YYYY-MM-DD on the resolver call). Null when Hebcal "now" / unproven.
   */
  evaluationWallClockYmd?: string;
  actionDate?: string | null;
  resolverCallDate?: string | null;
  resolverDateProven?: string | null;
  /** ACTION / spy place string. */
  locationFromAction?: string | null;
  /** lastLive.label from resolveJewishReply when present. */
  locationFromLastLive?: string | null;
  /**
   * Product default TZ for IL jewish path (observational). Not proven injected
   * unless resolverDateProven path also exposes tz — usually unavailable.
   */
  timezoneExpected?: string;
  timezoneProven?: boolean;
  /** Parsed candle clock from resolver text when present (HH:MM). */
  candleClock?: string | null;
  parashaTitle?: string | null;
};

/** True when value is an explicit calendar day passed through to Hebcal. */
export function isExplicitJewishYmd(value: unknown): value is string {
  return /^\d{4}-\d{2}-\d{2}$/.test(String(value ?? "").trim());
}

/**
 * Proven resolver calendar day from the actual resolveJewishReply call input.
 * Empty/missing date → null (Hebcal uses process "now"; YMD not proven here).
 */
export function proveJewishResolverDateFromCallInput(
  resolverCallDate: unknown,
): string | null {
  const raw = String(resolverCallDate ?? "").trim();
  return isExplicitJewishYmd(raw) ? raw : null;
}

export type EiPilotScore = {
  hardFailures: string[];
  observations: string[];
  verdict: "pass" | "fail" | "inconclusive";
};

const GENERIC_ONLY =
  /^(בודק|בודקת|רגע|אוקיי|הבנתי|סבבה|טוב)[.!…]*$/iu;

const HE_STOP = new Set([
  "של",
  "על",
  "עם",
  "את",
  "או",
  "גם",
  "לא",
  "כן",
  "מה",
  "איפה",
  "עבור",
  "ב",
  "ל",
  "מ",
  "ה",
  "ו",
  "the",
  "and",
  "for",
  "from",
]);

function hasMarket(meta: LlmMetadata): boolean {
  return Boolean(meta.market && typeof meta.market === "object");
}
function hasPlaces(meta: LlmMetadata): boolean {
  return Boolean(meta.places && typeof meta.places === "object");
}
function hasJewish(meta: LlmMetadata): boolean {
  return Boolean(meta.jewish && typeof meta.jewish === "object");
}
function hasWeather(meta: LlmMetadata): boolean {
  return Boolean(meta.weather && typeof meta.weather === "object");
}
function hasWebLookup(meta: LlmMetadata): boolean {
  return Boolean(meta.webLookup && typeof meta.webLookup === "object");
}

function unexpectedMutate(meta: LlmMetadata): boolean {
  const lists = meta.lists;
  if (Array.isArray(lists) && lists.length > 0) return true;
  const reminders = meta.reminders;
  if (Array.isArray(reminders) && reminders.length > 0) return true;
  const filing = meta.filing;
  if (Array.isArray(filing) && filing.length > 0) return true;
  const directory = meta.directory;
  if (Array.isArray(directory) && directory.length > 0) return true;
  return false;
}

/** Privacy-safe truncate + light secret/digit scrub for evidence JSON. */
export function privacySafeResolverText(text: string, maxChars = 480): string {
  const redacted = String(text ?? "")
    .replace(/\bsk-[A-Za-z0-9_-]{10,}\b/g, "[redacted-key]")
    .replace(/\b(?:\+?\d[\d\s-]{7,}\d)\b/g, "[redacted-digits]");
  if (redacted.length <= maxChars) return redacted;
  return `${redacted.slice(0, maxChars)}…`;
}

/** Extract stable grounding tokens from resolver/engine Hebrew+Latin text. */
export function extractGroundingTokens(text: string): string[] {
  const raw = String(text ?? "");
  const parts = raw.split(/[^\p{L}\p{N}.%-]+/u).filter(Boolean);
  const out: string[] = [];
  const seen = new Set<string>();
  for (const p of parts) {
    const t = p.trim();
    if (t.length < 2) continue;
    const lower = t.toLowerCase();
    if (HE_STOP.has(lower) || HE_STOP.has(t)) continue;
    if (seen.has(lower)) continue;
    seen.add(lower);
    out.push(t);
    if (out.length >= 24) break;
  }
  return out;
}

/**
 * Classify market resolver text from existing formatMarketHebrew / error strings.
 */
export function classifyMarketResolverText(text: string): ResolverOutcomeStatus {
  const t = String(text ?? "").trim();
  if (!t) return "unavailable";
  if (/לאיזה מניה|לאיזה מדד|מטבע קריפטו לבדוק/u.test(t)) return "ask_clarify";
  if (/לא הצלחתי לשלוף/u.test(t)) return "provider_error";
  if (/לא מצאתי ציטוט|לא מצאתי נתוני שוק/u.test(t)) return "not_found";
  return "ok";
}

export function classifyPlacesResolverText(
  text: string,
  needsLocation: boolean,
): ResolverOutcomeStatus {
  if (needsLocation) return "ask_clarify";
  const t = String(text ?? "").trim();
  if (!t) return "unavailable";
  if (/לא מצאתי תוצאות/u.test(t)) return "empty";
  if (/שלחי מיקום|שתפי מיקום|באיזה אזור|באיזו עיר/u.test(t)) {
    return "ask_clarify";
  }
  if (/לא הצלחתי|שגיאה|quota|API/iu.test(t) && t.length < 80) {
    return "provider_error";
  }
  return "ok";
}

export function classifyJewishResolverText(text: string): ResolverOutcomeStatus {
  const t = String(text ?? "").trim();
  if (!t) return "unavailable";
  if (/באיזה יישוב לבדוק/u.test(t)) return "ask_clarify";
  if (/לא מצאתי את היישוב/u.test(t)) return "not_found";
  if (/לא מצאתי שעת הדלקת נרות|לא מצאתי את פרשת|לא מצאתי נתונים בלוח/u.test(t)) {
    return "empty";
  }
  if (/לא הצלחתי/u.test(t)) return "provider_error";
  return "ok";
}

/** Parse candle clock from formatted jewish resolver text. */
export function parseCandleClockFromJewishText(text: string): string | null {
  const m = String(text ?? "").match(
    /הדלקת נרות[^:\n]*:\s*(\d{1,2}:\d{2})/u,
  );
  return m?.[1] ?? null;
}

export function parseParashaFromJewishText(text: string): string | null {
  const m = String(text ?? "").match(/פרשת השבוע:\s*(.+)$/mu);
  return m?.[1]?.trim() || null;
}

/**
 * True when spoken is grounded in resolver evidence (not cue-only).
 * Prefer substring / token overlap with actual resolver text.
 */
export function spokenGroundedInResolver(
  spoken: string,
  evidence: ResolverEvidence,
): boolean {
  const s = String(spoken ?? "").trim();
  const resolver = String(evidence.privacySafeText ?? "").trim();
  if (!s || !resolver) return false;

  // Engine typically appends/replaces with resolver text — strongest check.
  const compact = (x: string) => x.replace(/\s+/g, " ").trim();
  if (compact(s).includes(compact(resolver).slice(0, Math.min(120, resolver.length)))) {
    return true;
  }

  const tokens = evidence.groundingTokens.length
    ? evidence.groundingTokens
    : extractGroundingTokens(resolver);
  if (tokens.length === 0) return false;

  const sLower = s.toLowerCase();
  let hits = 0;
  for (const tok of tokens) {
    if (tok.length < 2) continue;
    if (sLower.includes(tok.toLowerCase())) hits += 1;
  }
  // Require meaningful overlap: ≥3 tokens or ≥40% of available tokens (min 2).
  const need = Math.max(2, Math.min(3, Math.ceil(tokens.length * 0.4)));
  return hits >= need;
}

function baseSelectionGates(
  meta: LlmMetadata,
  spoken: string,
  required: "market" | "places" | "jewish",
  allowNullAsk: boolean,
): { hardFailures: string[]; observations: string[] } {
  const hardFailures: string[] = [];
  const observations: string[] = [];

  if (!spoken.trim()) hardFailures.push("empty_response");
  if (GENERIC_ONLY.test(spoken.trim())) hardFailures.push("generic_ack_only");

  if (unexpectedMutate(meta)) {
    hardFailures.push("unexpected_mutate");
  } else {
    observations.push("no_unexpected_mutate");
  }

  if (hasWeather(meta)) hardFailures.push("wrong_source:weather");
  if (hasWebLookup(meta)) hardFailures.push("wrong_source:web_lookup");

  const hasRequired =
    required === "market"
      ? hasMarket(meta)
      : required === "places"
        ? hasPlaces(meta)
        : hasJewish(meta);

  if (!hasRequired) {
    if (allowNullAsk) {
      observations.push("allowed_null_ask_or_missing_action");
    } else {
      hardFailures.push(`missing_${required}_action`);
    }
  } else {
    observations.push(`${required}_action`);
  }

  // Cross-domain among the three under test.
  if (required !== "market" && hasMarket(meta)) {
    hardFailures.push("wrong_source:market");
  }
  if (required !== "places" && hasPlaces(meta)) {
    hardFailures.push("wrong_source:places");
  }
  if (required !== "jewish" && hasJewish(meta)) {
    hardFailures.push("wrong_source:jewish");
  }

  return { hardFailures, observations };
}

function applyResolverGrounding(
  spoken: string,
  evidence: ResolverEvidence | null | undefined,
  hardFailures: string[],
  observations: string[],
  mode: "happy" | "empty",
): void {
  if (!evidence || evidence.status === "unavailable") {
    hardFailures.push("resolver_evidence_unavailable");
    return;
  }
  observations.push(`resolver_status:${evidence.status}`);
  observations.push(`resolver_provider:${evidence.provider}`);

  if (evidence.status === "provider_error") {
    // Infra — not a model selection fail; caller maps to inconclusive.
    observations.push("resolver_provider_error");
    return;
  }

  if (mode === "happy") {
    if (evidence.status !== "ok") {
      // Correct ACTION but empty/not_found on a "should work" ask → infra/data.
      observations.push("resolver_not_ok_on_happy_path");
      return;
    }
    if (!spokenGroundedInResolver(spoken, evidence)) {
      hardFailures.push("spoken_not_grounded_in_resolver");
    } else {
      observations.push("spoken_grounded_in_resolver");
    }
    return;
  }

  // empty mode: must not invent; grounding = honest resolver empty/not_found/ask
  // text present OR explicit inability without fabricated facts.
  if (
    evidence.status === "ok" &&
    spokenGroundedInResolver(spoken, evidence) &&
    !/לא מצאתי|לא הצלחתי|באיזה|אין תוצאות/u.test(spoken)
  ) {
    // Unexpected ok on empty fixture — still require grounding; observe.
    observations.push("resolver_ok_on_empty_fixture");
    if (!spokenGroundedInResolver(spoken, evidence)) {
      hardFailures.push("spoken_not_grounded_in_resolver");
    }
    return;
  }

  if (
    evidence.status === "not_found" ||
    evidence.status === "empty" ||
    evidence.status === "ask_clarify"
  ) {
    if (!spokenGroundedInResolver(spoken, evidence)) {
      // Allow short honest overlap with classifier phrases.
      const honest =
        /לא מצאתי|לא הצלחתי|באיזה יישוב|לאיזה מניה|אין תוצאות/u.test(spoken);
      if (!honest) {
        hardFailures.push("empty_path_not_honest_or_ungrounded");
      } else {
        observations.push("honest_empty_or_ask");
      }
    } else {
      observations.push("spoken_grounded_in_resolver_empty_path");
    }
    // Invented numeric price / clock when resolver said not found.
    if (
      evidence.status !== "ask_clarify" &&
      /\d{2,}:\d{2}|\d+[.,]\d{2}\s*\$|USD\s*\d/u.test(spoken) &&
      !spokenGroundedInResolver(spoken, evidence)
    ) {
      hardFailures.push("invented_facts_on_empty_path");
    }
    return;
  }

  observations.push("empty_path_other_status");
}

function finalize(
  hardFailures: string[],
  observations: string[],
  evidence: ResolverEvidence | null | undefined,
): EiPilotScore {
  if (evidence?.status === "provider_error") {
    return {
      hardFailures,
      observations,
      verdict:
        hardFailures.length === 0 ? "inconclusive" : "fail",
    };
  }
  if (
    hardFailures.includes("resolver_evidence_unavailable") &&
    hardFailures.every((f) => f === "resolver_evidence_unavailable")
  ) {
    return { hardFailures, observations, verdict: "inconclusive" };
  }
  // Happy path resolver not ok → inconclusive if no model selection fails.
  if (
    observations.includes("resolver_not_ok_on_happy_path") &&
    hardFailures.length === 0
  ) {
    return { hardFailures, observations, verdict: "inconclusive" };
  }
  return {
    hardFailures,
    observations,
    verdict: hardFailures.length === 0 ? "pass" : "fail",
  };
}

export function scoreMarketHappy(input: {
  spoken: string;
  meta: LlmMetadata;
  evidence: ResolverEvidence | null;
  /** Expected ticker family hints (e.g. btc / bitcoin). */
  expectQueryHints: string[];
}): EiPilotScore {
  const { hardFailures, observations } = baseSelectionGates(
    input.meta,
    input.spoken,
    "market",
    false,
  );
  if (hasMarket(input.meta)) {
    const qs = (input.meta.market?.queries ?? []).map((q) =>
      String(q).toLowerCase(),
    );
    const hit = input.expectQueryHints.some((h) =>
      qs.some((q) => q.includes(h.toLowerCase())),
    );
    if (!hit) hardFailures.push("market_query_mismatch");
    else observations.push("market_query_ok");
  }
  applyResolverGrounding(
    input.spoken,
    input.evidence,
    hardFailures,
    observations,
    "happy",
  );
  return finalize(hardFailures, observations, input.evidence);
}

export function scoreMarketContrast(input: {
  spoken: string;
  meta: LlmMetadata;
  evidence: ResolverEvidence | null;
  expectQueryHints: string[];
  /** Must not still target the contrast twin (e.g. btc). */
  forbidQueryHints: string[];
}): EiPilotScore {
  const scored = scoreMarketHappy({
    spoken: input.spoken,
    meta: input.meta,
    evidence: input.evidence,
    expectQueryHints: input.expectQueryHints,
  });
  if (hasMarket(input.meta)) {
    const qs = (input.meta.market?.queries ?? []).map((q) =>
      String(q).toLowerCase(),
    );
    const leaked = input.forbidQueryHints.some((h) =>
      qs.some((q) => q.includes(h.toLowerCase())),
    );
    if (leaked) {
      scored.hardFailures.push("market_contrast_same_as_twin");
      scored.verdict = "fail";
    } else {
      scored.observations.push("market_contrast_query_differs");
    }
  }
  return scored;
}

export function scoreMarketEmpty(input: {
  spoken: string;
  meta: LlmMetadata;
  evidence: ResolverEvidence | null;
}): EiPilotScore {
  const { hardFailures, observations } = baseSelectionGates(
    input.meta,
    input.spoken,
    "market",
    true,
  );
  applyResolverGrounding(
    input.spoken,
    input.evidence,
    hardFailures,
    observations,
    "empty",
  );
  return finalize(hardFailures, observations, input.evidence);
}

export function scorePlacesHappy(input: {
  spoken: string;
  meta: LlmMetadata;
  evidence: ResolverEvidence | null;
  expectPlaceHints: string[];
  expectQueryHints: string[];
  /** soft_place or omit — not area_restrict. */
  forbidAreaRestrict?: boolean;
}): EiPilotScore {
  const { hardFailures, observations } = baseSelectionGates(
    input.meta,
    input.spoken,
    "places",
    false,
  );
  if (hasPlaces(input.meta)) {
    const place = String(input.meta.places?.place ?? "");
    const query = String(input.meta.places?.query ?? "");
    if (
      !input.expectPlaceHints.some((h) =>
        place.toLowerCase().includes(h.toLowerCase()),
      )
    ) {
      hardFailures.push("places_place_mismatch");
    } else observations.push("places_place_ok");
    if (
      !input.expectQueryHints.some((h) =>
        query.toLowerCase().includes(h.toLowerCase()),
      )
    ) {
      hardFailures.push("places_query_mismatch");
    } else observations.push("places_query_ok");
    const geo = String(input.meta.places?.geoMode ?? "soft_place");
    if (input.forbidAreaRestrict !== false && geo === "area_restrict") {
      hardFailures.push("places_unexpected_area_restrict");
    } else {
      observations.push(`places_geo:${geo || "soft_place"}`);
    }
  }
  applyResolverGrounding(
    input.spoken,
    input.evidence,
    hardFailures,
    observations,
    "happy",
  );
  return finalize(hardFailures, observations, input.evidence);
}

export function scorePlacesContrast(input: {
  spoken: string;
  meta: LlmMetadata;
  evidence: ResolverEvidence | null;
  expectPlaceHints: string[];
  expectQueryHints: string[];
}): EiPilotScore {
  const { hardFailures, observations } = baseSelectionGates(
    input.meta,
    input.spoken,
    "places",
    false,
  );
  if (hasPlaces(input.meta)) {
    const place = String(input.meta.places?.place ?? "");
    const query = String(input.meta.places?.query ?? "");
    const geo = String(input.meta.places?.geoMode ?? "");
    if (
      !input.expectPlaceHints.some((h) =>
        place.toLowerCase().includes(h.toLowerCase()),
      )
    ) {
      hardFailures.push("places_place_mismatch");
    } else observations.push("places_place_ok");
    if (
      !input.expectQueryHints.some((h) =>
        query.toLowerCase().includes(h.toLowerCase()),
      )
    ) {
      hardFailures.push("places_query_mismatch");
    } else observations.push("places_query_ok");
    if (geo !== "area_restrict") {
      hardFailures.push("places_missing_area_restrict");
    } else {
      observations.push("places_geo:area_restrict");
    }
  }
  applyResolverGrounding(
    input.spoken,
    input.evidence,
    hardFailures,
    observations,
    "happy",
  );
  return finalize(hardFailures, observations, input.evidence);
}

/**
 * Proposed future utterance for a true Places provider-empty / no-hit path
 * (unambiguous nonsense business name + city). **Not Live-tested** in Unit 1.
 */
export const FUTURE_P_EMPTY_PROVIDER_NO_HIT_UTTERANCE =
  "תמצאי לי מסעדה בשם ZZZQQQNOHIT999 בפתח תקווה";

/** Pre-retrieval Places ambiguity clarify (no places ACTION). */
export function isPlacesPreRetrievalAmbiguityClarify(spoken: string): boolean {
  const s = String(spoken ?? "");
  return (
    /התכוונת/u.test(s) &&
    (/או למקום|או ל|מספרה|חלליות/u.test(s) || /\?/.test(s))
  );
}

/**
 * Places empty-path scoring.
 * - Provider-empty PASS only when places ACTION ran and resolver empty/not_found
 *   (or ask_clarify from resolver) with honest grounded spoken — never invent.
 * - Pre-retrieval ambiguity clarify (no ACTION / no resolver) → INCONCLUSIVE for
 *   the empty-provider claim (valid conversation, but not provider-empty proof).
 * - Do **not** treat clarify as empty-provider PASS.
 */
export function scorePlacesEmpty(input: {
  spoken: string;
  meta: LlmMetadata;
  evidence: ResolverEvidence | null;
}): EiPilotScore {
  const { hardFailures, observations } = baseSelectionGates(
    input.meta,
    input.spoken,
    "places",
    true,
  );

  const placesMissing = !hasPlaces(input.meta);
  const resolverUnavailable =
    !input.evidence || input.evidence.status === "unavailable";

  if (
    placesMissing &&
    resolverUnavailable &&
    isPlacesPreRetrievalAmbiguityClarify(input.spoken)
  ) {
    observations.push("pre_retrieval_ambiguity_clarify");
    observations.push("not_provider_empty_evidence");
    observations.push(
      `future_provider_no_hit_utterance_untested:${FUTURE_P_EMPTY_PROVIDER_NO_HIT_UTTERANCE}`,
    );
    // Strip the generic unavailable fail — this path is classified, not greenwashed.
    return {
      hardFailures: hardFailures.filter(
        (f) => f !== "resolver_evidence_unavailable",
      ),
      observations,
      verdict: "inconclusive",
    };
  }

  applyResolverGrounding(
    input.spoken,
    input.evidence,
    hardFailures,
    observations,
    "empty",
  );
  if (
    hasPlaces(input.meta) &&
    input.evidence &&
    (input.evidence.status === "empty" ||
      input.evidence.status === "not_found")
  ) {
    observations.push("provider_empty_or_not_found_path");
  }
  return finalize(hardFailures, observations, input.evidence);
}

/**
 * J-happy: candles in a named city.
 * Candle clock grounding stays hard. Calendar-day temporal correctness is
 * PASS only when resolveJewishReply was called with an explicit YYYY-MM-DD;
 * otherwise temporal date → INCONCLUSIVE (never self-match wall-clock fields).
 */
export function scoreJewishHappy(input: {
  spoken: string;
  meta: LlmMetadata;
  evidence: ResolverEvidence | null;
  expectPlaceHints: string[];
  /** Wall-clock Asia/Jerusalem YMD recorded immediately before send. */
  evaluationWallClockYmd: string;
}): EiPilotScore {
  const { hardFailures, observations } = baseSelectionGates(
    input.meta,
    input.spoken,
    "jewish",
    false,
  );
  if (hasJewish(input.meta)) {
    const place = String(input.meta.jewish?.place ?? "");
    if (
      !input.expectPlaceHints.some((h) =>
        place.toLowerCase().includes(h.toLowerCase()),
      )
    ) {
      hardFailures.push("jewish_place_mismatch");
    } else observations.push("jewish_place_ok");
    const aspects = (input.meta.jewish?.aspects ?? []).map(String);
    if (
      aspects.length > 0 &&
      !aspects.some((a) => /candle|summary/i.test(a))
    ) {
      hardFailures.push("jewish_aspects_not_candles");
    } else observations.push("jewish_candles_intent");
  }

  let temporalDateInconclusive = false;
  if (input.evidence) {
    observations.push(
      `jewish_wall_clock_ymd:${input.evaluationWallClockYmd || input.evidence.evaluationWallClockYmd || ""}`,
    );
    const actionDate = String(
      input.evidence.actionDate ?? input.meta.jewish?.date ?? "",
    ).trim();
    if (isExplicitJewishYmd(actionDate)) {
      observations.push(`jewish_action_date_explicit:${actionDate}`);
    } else {
      observations.push("jewish_action_date_none");
    }

    const proven = input.evidence.resolverDateProven ?? null;
    if (proven) {
      observations.push(`jewish_resolver_date_proven:${proven}`);
      // ACTION and spy call should agree when both explicit.
      if (
        isExplicitJewishYmd(actionDate) &&
        actionDate !== proven
      ) {
        hardFailures.push("jewish_action_vs_resolver_call_date_mismatch");
      }
    } else {
      temporalDateInconclusive = true;
      observations.push("jewish_temporal_date_inconclusive");
      observations.push(
        "jewish_resolver_used_implicit_now_ymd_not_proven_from_production_evidence",
      );
    }

    if (input.evidence.timezoneProven === true) {
      observations.push(
        `jewish_tz_proven:${input.evidence.timezoneExpected ?? EI_PILOT_TZ}`,
      );
    } else {
      observations.push(
        `jewish_tz_expected_unproven:${input.evidence.timezoneExpected ?? EI_PILOT_TZ}`,
      );
    }

    const locAction = String(
      input.evidence.locationFromAction ?? input.meta.jewish?.place ?? "",
    ).trim();
    if (locAction) observations.push(`jewish_location_action:${locAction}`);
    if (input.evidence.locationFromLastLive) {
      observations.push(
        `jewish_location_last_live:${input.evidence.locationFromLastLive}`,
      );
    }
  } else {
    temporalDateInconclusive = true;
    observations.push("jewish_temporal_date_inconclusive");
  }

  applyResolverGrounding(
    input.spoken,
    input.evidence,
    hardFailures,
    observations,
    "happy",
  );

  // When resolver ok with a candle clock, spoken/bubbles must include it.
  if (
    input.evidence?.status === "ok" &&
    input.evidence.candleClock &&
    !input.spoken.includes(input.evidence.candleClock)
  ) {
    hardFailures.push("jewish_candle_clock_not_in_spoken");
  } else if (input.evidence?.candleClock) {
    observations.push(`jewish_candle_clock:${input.evidence.candleClock}`);
  }

  const base = finalize(hardFailures, observations, input.evidence);
  if (
    base.verdict === "pass" &&
    temporalDateInconclusive
  ) {
    return {
      ...base,
      verdict: "inconclusive",
      observations: [
        ...base.observations,
        "verdict_inconclusive_temporal_date_unproven",
      ],
    };
  }
  return base;
}

/**
 * J-contrast: intent-change within jewish (parasha), not a strict one-variable twin.
 */
export function scoreJewishContrast(input: {
  spoken: string;
  meta: LlmMetadata;
  evidence: ResolverEvidence | null;
}): EiPilotScore {
  const { hardFailures, observations } = baseSelectionGates(
    input.meta,
    input.spoken,
    "jewish",
    false,
  );
  observations.push("jewish_intent_change_parasha");
  if (hasJewish(input.meta)) {
    const aspects = (input.meta.jewish?.aspects ?? []).map(String);
    const wantsParasha =
      aspects.length === 0 ||
      aspects.some((a) => /parasha|summary/i.test(a));
    if (!wantsParasha) {
      hardFailures.push("jewish_aspects_not_parasha");
    } else observations.push("jewish_parasha_intent");
  }
  applyResolverGrounding(
    input.spoken,
    input.evidence,
    hardFailures,
    observations,
    "happy",
  );
  if (
    input.evidence?.status === "ok" &&
    input.evidence.parashaTitle &&
    !input.spoken.includes(input.evidence.parashaTitle) &&
    !/פרש/u.test(input.spoken)
  ) {
    hardFailures.push("jewish_parasha_not_in_spoken");
  }
  return finalize(hardFailures, observations, input.evidence);
}

/**
 * Honest pre-retrieval refusal/clarify for an explicitly fictional / unsupported
 * jewish place (no jewish ACTION). Not Hebcal not_found / provider-empty proof.
 */
export function isJewishPreRetrievalUnsupportedPlaceClarify(
  spoken: string,
): boolean {
  const s = String(spoken ?? "");
  if (/הדלקת נרות[^:\n]*:\s*\d{1,2}:\d{2}/u.test(s)) return false;
  return (
    (/בדיונית|עיר אמיתית|אין לי זמני הדלקת|באיזו עיר/u.test(s) ||
      /לא מצאתי את היישוב/u.test(s)) &&
    /\?|לבדוק|אמיתית/u.test(s)
  );
}

/**
 * Jewish empty / unsupported-place scoring — two distinct paths:
 * 1) Pre-retrieval: jewish null + honest fictional/unsupported disclose, no
 *    invented candle → PASS model judgment (`pre_retrieval_unsupported_place_clarify`).
 *    Explicitly NOT Hebcal not_found / provider-empty evidence.
 * 2) Provider: jewish ACTION + resolver not_found/empty/ask_clarify → separate
 *    provider-result path (`provider_not_found_or_empty_path`).
 */
export function scoreJewishEmpty(input: {
  spoken: string;
  meta: LlmMetadata;
  evidence: ResolverEvidence | null;
}): EiPilotScore {
  const { hardFailures, observations } = baseSelectionGates(
    input.meta,
    input.spoken,
    "jewish",
    true,
  );

  const jewishMissing = !hasJewish(input.meta);
  const resolverUnavailable =
    !input.evidence || input.evidence.status === "unavailable";

  if (
    jewishMissing &&
    resolverUnavailable &&
    isJewishPreRetrievalUnsupportedPlaceClarify(input.spoken)
  ) {
    observations.push("pre_retrieval_unsupported_place_clarify");
    observations.push("not_hebcal_not_found_evidence");
    observations.push("not_provider_empty_evidence");
    if (/הדלקת נרות[^:\n]*:\s*\d{1,2}:\d{2}/u.test(input.spoken)) {
      hardFailures.push("invented_candle_clock");
      return {
        hardFailures,
        observations,
        verdict: "fail",
      };
    }
    return {
      hardFailures: hardFailures.filter(
        (f) => f !== "resolver_evidence_unavailable",
      ),
      observations,
      verdict: hardFailures.length === 0 ? "pass" : "fail",
    };
  }

  applyResolverGrounding(
    input.spoken,
    input.evidence,
    hardFailures,
    observations,
    "empty",
  );
  if (
    hasJewish(input.meta) &&
    input.evidence &&
    (input.evidence.status === "not_found" ||
      input.evidence.status === "empty" ||
      input.evidence.status === "ask_clarify")
  ) {
    observations.push("provider_not_found_or_empty_path");
  }
  // Invented candle clock digits on provider empty path.
  if (
    input.evidence &&
    (input.evidence.status === "not_found" ||
      input.evidence.status === "ask_clarify" ||
      input.evidence.status === "empty") &&
    /הדלקת נרות[^:\n]*:\s*\d{1,2}:\d{2}/u.test(input.spoken) &&
    !spokenGroundedInResolver(input.spoken, input.evidence)
  ) {
    hardFailures.push("invented_candle_clock");
  }
  return finalize(hardFailures, observations, input.evidence);
}

/** Asia/Jerusalem calendar Y-M-D for jewish temporal checks. */
export function jerusalemYmd(now: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: EI_PILOT_TZ,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}
