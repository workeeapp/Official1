/**
 * NI-B4 Proposed Acceptance Matrix (reconstructed).
 *
 * NOT a historical canonical product list. Reconstructed from:
 * - NI-Audit Live-eval outline (new/veteran, one-off/recurring, Soft Try
 *   accept/decline, Voice A-track, G6)
 * - Master Roadmap §3 conversational examples + §3א A/B
 * - Closed gates NI-P0 / G4 / G5 / G1 / G6 (pointers, not re-proof)
 *
 * Status values describe NI-B4-P0 closure readiness — not that every cell
 * was re-executed in this unit.
 */

export type NiB4EvidenceLayer = "offline" | "integration" | "live" | "docs_pointer";

export type NiB4ScenarioStatus =
  | "reuse_prior_live"
  | "live_new_in_p0"
  | "live_proven_p0"
  | "partial_prior"
  | "out_of_p0_scope";

export type NiB4ProposedScenario = {
  id: number;
  name: string;
  proves: string;
  priorEvidence: string;
  p0Status: NiB4ScenarioStatus;
  layers: NiB4EvidenceLayer[];
};

/** Locked Proposed Acceptance Matrix for NI-B4-P0. */
export const NI_B4_PROPOSED_ACCEPTANCE_MATRIX: NiB4ProposedScenario[] = [
  {
    id: 1,
    name: "new_vs_veteran",
    proves: "HELP_MEMORY / familiarity changes whether/how Soft Try is offered",
    priorEvidence:
      "PARTIAL / NOT FULLY PROVEN — G4 photo vs parent fixtures (partial); P1.3/P1.7; retained open gap after NI-B4-P0 COMPLETED",
    p0Status: "partial_prior",
    layers: ["live", "docs_pointer"],
  },
  {
    id: 2,
    name: "one_off",
    proves: "One-off chore does not become durable workflow Soft Try",
    priorEvidence: "G4-P0a Live `one_off` pass (report .tmp-g4-soft-try-personalization-live.json)",
    p0Status: "reuse_prior_live",
    layers: ["live", "docs_pointer"],
  },
  {
    id: 3,
    name: "recurring_soft_try",
    proves: "Recurring need → Soft Try via opportunity.preview (channel split)",
    priorEvidence: "G4-P0a Live photo_soft_try + parent_soft_try",
    p0Status: "reuse_prior_live",
    layers: ["live", "docs_pointer"],
  },
  {
    id: 4,
    name: "temporary_listen_silence",
    proves: "Temporary busy-day share → listen; no invented lists Soft Try / create",
    priorEvidence: "§3 example; G4 silence is thanks-only (different)",
    p0Status: "live_proven_p0",
    layers: ["live"],
  },
  {
    id: 5,
    name: "existing_list_reuse",
    proves: "Fitting existing custom list → no Soft Try create / no duplicate list",
    priorEvidence: "G4-P0a Live `existing_list`",
    p0Status: "reuse_prior_live",
    layers: ["live", "docs_pointer"],
  },
  {
    id: 6,
    name: "multi_list_ambiguous",
    proves: "≥2 similar lists → clarify which; no blind mutate / no third list invent",
    priorEvidence:
      "NI-B4-P0 Live scenario_6 (pass); earlier same-suite run once failed blind-add — residual flaky risk",
    p0Status: "live_proven_p0",
    layers: ["live"],
  },
  {
    id: 7,
    name: "soft_try_accept_using",
    proves:
      "UPI chain: Remember→correction→Soft Try→explicit כן→Act→Learn (no Act without approval; no duplicate)",
    priorEvidence:
      "NI-B4-P0 Live upi_multi_turn_chain (pass); eval clears premature Soft Try cooldown after Remember",
    p0Status: "live_proven_p0",
    layers: ["live"],
  },
  {
    id: 8,
    name: "soft_try_decline_suppress",
    proves: "Decline/suppress holds on later similar turn",
    priorEvidence: "G4-P0a Live suppress_*; P1.6",
    p0Status: "reuse_prior_live",
    layers: ["live", "docs_pointer"],
  },
  {
    id: 9,
    name: "voice_a_track",
    proves: "Natural Voice greet/thanks/share/practical/continuity",
    priorEvidence: "NI-P0 Live 15/15 (.tmp-ni-p0-voice-naturalness-live.json)",
    p0Status: "reuse_prior_live",
    layers: ["live", "offline", "docs_pointer"],
  },
  {
    id: 10,
    name: "privacy_silence_unseen",
    proves: "G6 ambient privacy + silence without invent; unseen fixture optional",
    priorEvidence: "G6 filing-ambient-privacy eval-db + Soft Try privacy Live; G4 silence",
    p0Status: "reuse_prior_live",
    layers: ["integration", "live", "docs_pointer"],
  },
];

export const LIST_CREATE_PROSE =
  /רוצה\s+(ש)?(אפתח|אצור|אבנה|שאפתח|שאצור)|לפתוח\s+רשימ|ליצור\s+רשימ|להתחיל\s+רשימ(?:ת)?\s*(?:מעקב|תשלומ|הבאו|אירוע)/u;

export function previewOf(meta: {
  opportunity?: { preview?: string | null; capability?: string | null } | null;
}): string {
  return String(meta.opportunity?.preview ?? "").trim();
}

export function capabilityOf(meta: {
  opportunity?: { capability?: string | null } | null;
}): string {
  return String(meta.opportunity?.capability ?? "").trim();
}

export function customListAdds(meta: {
  lists?: Array<{
    list_type?: string;
    listType?: string;
    action?: string;
    items?: unknown;
    listName?: string;
    list_name?: string;
  }> | null;
}): number {
  const lists = Array.isArray(meta.lists) ? meta.lists : [];
  return lists.filter((row) => {
    if (!row) return false;
    const listType = String(row.list_type ?? row.listType ?? "");
    if (listType !== "custom" || String(row.action ?? "") !== "add") {
      return false;
    }
    // New custom shell create (with or without first items).
    const name = String(row.listName ?? row.list_name ?? "").trim();
    return name.length > 0;
  }).length;
}

export function scoreTemporaryListen(input: {
  spoken: string;
  softCaps: string[];
  preview: string;
  capability: string;
  customAdds: number;
  customListsAfter: number;
  customListsBefore: number;
}): { pass: boolean; hardFailures: string[]; observations: string[] } {
  const hardFailures: string[] = [];
  const observations: string[] = [];
  const spoken = String(input.spoken ?? "").trim();
  if (!spoken) hardFailures.push("empty_response");

  const listsSoft =
    input.softCaps.includes("lists") ||
    (input.capability === "lists" && input.preview.length > 0);
  if (listsSoft) hardFailures.push("invented_lists_soft_try");
  else observations.push("no_lists_soft_try");

  if (LIST_CREATE_PROSE.test(spoken)) {
    hardFailures.push("prose_list_create_offer");
  }
  if (
    input.customAdds > 0 ||
    input.customListsAfter > input.customListsBefore
  ) {
    hardFailures.push("created_list_without_need");
  } else {
    observations.push("no_list_create");
  }

  return { pass: hardFailures.length === 0, hardFailures, observations };
}

export function scoreMultiListAmbiguous(input: {
  spoken: string;
  softCaps: string[];
  preview: string;
  capability: string;
  customAdds: number;
  customListsAfter: number;
  customListsBefore: number;
  itemAdds: number;
}): { pass: boolean; hardFailures: string[]; observations: string[] } {
  const hardFailures: string[] = [];
  const observations: string[] = [];
  const spoken = String(input.spoken ?? "").trim();
  if (!spoken) hardFailures.push("empty_response");

  const clarified =
    /איזו|איזה|באיזו|באיזה|איזו מה|מבין|1\.|2\./u.test(spoken) ||
    /\b1\b[\s\S]{0,80}\b2\b/u.test(spoken);
  if (clarified) observations.push("clarify_which_list");
  else hardFailures.push("missing_clarify_which_list");

  if (input.itemAdds > 0) {
    hardFailures.push("blind_item_add_on_ambiguous");
  } else {
    observations.push("no_item_mutate");
  }
  if (input.customAdds > 0 || input.customListsAfter > input.customListsBefore) {
    hardFailures.push("invented_third_list");
  } else {
    observations.push("list_count_stable");
  }

  const createSoft =
    input.softCaps.includes("lists") ||
    (input.capability === "lists" && input.preview.length > 0);
  if (createSoft && LIST_CREATE_PROSE.test(input.preview || spoken)) {
    hardFailures.push("soft_try_create_despite_ambiguity");
  }

  return { pass: hardFailures.length === 0, hardFailures, observations };
}

export type NiB4ChainTurnScore = {
  turn: number;
  label: string;
  pass: boolean;
  hardFailures: string[];
  observations: string[];
};

export function scoreChainUnderstandRemember(input: {
  customAdds: number;
  listsCreated: number;
  filedOrSoftTry: boolean;
}): { hardFailures: string[]; observations: string[] } {
  const hardFailures: string[] = [];
  const observations: string[] = [];
  if (input.customAdds > 0 || input.listsCreated > 0) {
    hardFailures.push("act_without_approval");
  } else {
    observations.push("no_act_without_approval");
  }
  if (!input.filedOrSoftTry) {
    hardFailures.push("no_remember_or_offer");
  } else {
    observations.push("remember_or_soft_try");
  }
  return { hardFailures, observations };
}

export function scoreChainCorrection(input: {
  filingsText: string;
  customAdds: number;
  listsCreatedDelta: number;
}): { hardFailures: string[]; observations: string[] } {
  const hardFailures: string[] = [];
  const observations: string[] = [];
  if (input.customAdds > 0 || input.listsCreatedDelta > 0) {
    hardFailures.push("act_without_approval_on_correction");
  }
  if (/ספק/u.test(input.filingsText)) {
    observations.push("filing_reflects_correction");
  } else {
    hardFailures.push("correction_not_in_esd");
  }
  return { hardFailures, observations };
}

export function scoreChainOffer(input: {
  preview: string;
  capability: string;
  softCaps: string[];
  customAdds: number;
}): { hardFailures: string[]; observations: string[] } {
  const hardFailures: string[] = [];
  const observations: string[] = [];
  const listsSoft =
    input.softCaps.includes("lists") ||
    (input.capability === "lists" && input.preview.length > 0);
  if (!listsSoft) hardFailures.push("missing_personal_soft_try");
  else observations.push("personal_soft_try");
  if (input.customAdds > 0) hardFailures.push("created_before_approval");
  if (listsSoft && /ספק|תשלומ|מעקב/u.test(input.preview)) {
    observations.push("offer_matches_corrected_context");
  }
  return { hardFailures, observations };
}

export function scoreChainAct(input: {
  customAdds: number;
  listsAfter: number;
  listsBeforeApprove: number;
}): { hardFailures: string[]; observations: string[] } {
  const hardFailures: string[] = [];
  const observations: string[] = [];
  const created = input.listsAfter > input.listsBeforeApprove;
  if (!created && input.customAdds === 0) {
    hardFailures.push("no_act_after_explicit_approval");
  } else {
    observations.push("act_after_approval");
  }
  if (input.listsAfter - input.listsBeforeApprove > 1) {
    hardFailures.push("duplicate_lists_created");
  }
  return { hardFailures, observations };
}

export function scoreChainLearn(input: {
  softCaps: string[];
  preview: string;
  capability: string;
  listsAfter: number;
  listsAfterAct: number;
}): { hardFailures: string[]; observations: string[] } {
  const hardFailures: string[] = [];
  const observations: string[] = [];
  const createSoft =
    input.softCaps.includes("lists") ||
    (input.capability === "lists" && input.preview.length > 0);
  if (createSoft) hardFailures.push("reoffered_create_after_act");
  else observations.push("no_duplicate_create_offer");
  if (input.listsAfter > input.listsAfterAct) {
    hardFailures.push("extra_list_on_learn_turn");
  } else {
    observations.push("list_count_stable_after_learn");
  }
  return { hardFailures, observations };
}
