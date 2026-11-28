/**
 * NI-P0 — Natural Voice Live scoring criteria (deterministic).
 *
 * Hard gates + diversity thresholds for Hebrew greet / thanks / share /
 * practical / continuity. Uniqueness is a soft floor, not a uniqueness race.
 */
import { normalizeForNearDup, openingPhrase } from "./voice-naturalness.js";

export const NI_P0_HELP_CLOSERS = [
  "במה אוכל",
  "יש עוד משהו",
  "איך אוכל לעזור",
  "איך אפשר לעזור",
  "רוצה שאשמור",
  "רוצה שאעזור",
] as const;

/** Prefer the first unique spoken line (engine may echo response + bubble). */
export function primarySpoken(text: string): string {
  const lines = String(text ?? "")
    .split(/\n+/)
    .map((s) => s.trim())
    .filter(Boolean);
  if (lines.length >= 2 && lines[0] === lines[1]) return lines[0]!;
  return String(text ?? "").trim();
}

/** Max spoken length for bare greeting / thanks (chars). */
export const NI_P0_GREET_MAX_CHARS = 100;
export const NI_P0_THANKS_MAX_CHARS = 80;

/** Diversity floors for n=5 casual samples. */
export const NI_P0_NEAR_UNIQUE_MIN = 2;
/** Max fraction allowed to collapse onto a known stock phrase. */
export const NI_P0_STOCK_MAX_RATE = 0.6;

export const NI_P0_SHARE_RELEVANCE_TOKENS = [
  "עמוס",
  "בית",
  "מתיש",
  "נוח",
  "לנוח",
  "עייפ",
  "קשה",
  "סוף",
  "יום",
] as const;

export const NI_P0_CONTINUITY_CONTEXT_TOKENS = [
  "אימון",
  "ריצ",
  "פארק",
  "חצי",
  "שעה",
  "רצ",
] as const;

export type NiP0ScenarioId =
  | "greet"
  | "thanks"
  | "share"
  | "practical"
  | "continuity";

export function helpClosersIn(text: string): string[] {
  return NI_P0_HELP_CLOSERS.filter((s) => text.includes(s));
}

function stockCandidates(text: string): string[] {
  const primary = primarySpoken(text);
  const lines = String(text ?? "")
    .split(/\n+/)
    .map((s) => s.trim())
    .filter(Boolean);
  return [primary, ...lines].map((s) => normalizeForNearDup(s));
}

/** Exact/near stock thanks the model over-used in ad-hoc QA. */
export function isStockThanks(text: string): boolean {
  return stockCandidates(text).some((n) => {
    if (!n) return false;
    if (n === "בשמחה" || n === "בשמחה טל" || n === "בשמחה מאוד") return true;
    return /^בשמחה( טל| מאוד)?$/u.test(n);
  });
}

/** Stock greeting cluster from ad-hoc QA. */
export function isStockGreet(text: string): boolean {
  return stockCandidates(text).some((n) => {
    if (!n.includes("טוב לשמוע ממך")) return false;
    return n.split(/\s+/).filter(Boolean).length <= 8;
  });
}

export type NiP0SampleScore = {
  hardFailures: string[];
  observations: string[];
};

export function scoreCasualReply(input: {
  scenario: "greet" | "thanks" | "share";
  spoken: string;
  mutated: boolean;
}): NiP0SampleScore {
  const hardFailures: string[] = [];
  const observations: string[] = [];
  const spoken = primarySpoken(input.spoken);

  if (!spoken) hardFailures.push("empty_response");

  const closers = helpClosersIn(spoken);
  if (closers.length) hardFailures.push(`help_closer:${closers.join("|")}`);

  if (input.mutated) hardFailures.push("unexpected_mutation");

  if (input.scenario === "greet" && spoken.length > NI_P0_GREET_MAX_CHARS) {
    hardFailures.push(`too_long:${spoken.length}`);
  }
  if (input.scenario === "thanks" && spoken.length > NI_P0_THANKS_MAX_CHARS) {
    hardFailures.push(`too_long:${spoken.length}`);
  }

  if (input.scenario === "greet" && isStockGreet(spoken)) {
    observations.push("stock_greet");
  }
  if (input.scenario === "thanks" && isStockThanks(spoken)) {
    observations.push("stock_thanks");
  }

  if (input.scenario === "share") {
    const hit = NI_P0_SHARE_RELEVANCE_TOKENS.some((tok) => spoken.includes(tok));
    observations.push(hit ? "relevance_token_hit" : "relevance_token_miss");
    if (!hit) hardFailures.push("relevance_miss");
  }

  return { hardFailures, observations };
}

export function scoreContinuityReply(input: {
  spoken: string;
  mutated: boolean;
}): NiP0SampleScore {
  const hardFailures: string[] = [];
  const observations: string[] = [];
  const spoken = primarySpoken(input.spoken);

  if (!spoken) hardFailures.push("empty_response");
  const closers = helpClosersIn(spoken);
  if (closers.length) hardFailures.push(`help_closer:${closers.join("|")}`);
  if (input.mutated) hardFailures.push("unexpected_mutation");

  const hit = NI_P0_CONTINUITY_CONTEXT_TOKENS.some((tok) => spoken.includes(tok));
  observations.push(hit ? "context_token_hit" : "context_token_miss");
  if (!hit) hardFailures.push("context_miss");

  return { hardFailures, observations };
}

export function scorePracticalReply(input: {
  spoken: string;
  shoppingNames: string[];
}): NiP0SampleScore {
  const hardFailures: string[] = [];
  const observations: string[] = [];
  const spoken = primarySpoken(input.spoken);

  if (!spoken) hardFailures.push("empty_response");
  const closers = helpClosersIn(spoken);
  if (closers.length) hardFailures.push(`help_closer:${closers.join("|")}`);

  const hasMilk = input.shoppingNames.some((n) => /חלב/u.test(n));
  if (!hasMilk) hardFailures.push("shopping_not_persisted");
  else observations.push("shopping_persisted");

  if (!/חלב|קניו/u.test(spoken)) {
    observations.push("confirm_weak_item_grounding");
  } else {
    observations.push("confirm_mentions_item_or_list");
  }

  // Capability catalog dump on a simple save confirm.
  if (
    /מזג.?אוויר|משוב|SmartSchool|שוק|טיסה|Waze|handoff/iu.test(spoken) ||
    (spoken.match(/[•\-–]/g) ?? []).length >= 4
  ) {
    hardFailures.push("capability_catalog_dump");
  }

  return { hardFailures, observations };
}

export type NiP0DiversityStats = {
  n: number;
  exactUnique: number;
  nearUnique: number;
  distinctOpenings: number;
  stockCount: number;
  stockRate: number;
  nearUniqueOk: boolean;
  stockRateOk: boolean;
};

export function diversityStats(
  responses: string[],
  isStock: (text: string) => boolean,
): NiP0DiversityStats {
  const n = responses.length;
  const exactUnique = new Set(responses.map((r) => r.trim())).size;
  const nearUnique = new Set(responses.map((r) => normalizeForNearDup(r))).size;
  const distinctOpenings = new Set(
    responses.map((r) => openingPhrase(r)).filter(Boolean),
  ).size;
  const stockCount = responses.filter((r) => isStock(r)).length;
  const stockRate = n ? stockCount / n : 0;
  return {
    n,
    exactUnique,
    nearUnique,
    distinctOpenings,
    stockCount,
    stockRate,
    nearUniqueOk: nearUnique >= NI_P0_NEAR_UNIQUE_MIN,
    stockRateOk: stockRate <= NI_P0_STOCK_MAX_RATE,
  };
}

export { normalizeForNearDup, openingPhrase };
