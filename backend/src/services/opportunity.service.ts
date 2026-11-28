import { randomUUID } from "node:crypto";
import type {
  LlmOpportunity,
  LlmSpokenBubble,
  OpportunityCapability,
  OpportunityDeclineKind,
} from "@workee/shared";
import { OPPORTUNITY_CAPABILITIES, parseLlmReply } from "@workee/shared";
import { prisma } from "../database/prisma.js";
import {
  capabilityIdsForTipKey,
  getCapability,
} from "./capability-catalog.js";
import {
  resolveSpeakerCapabilityFamiliarity,
  type CapabilityFamiliarity,
} from "./capability-evidence.js";
import {
  applyExplicitSuppressForOpportunityKey,
  expireOpportunity,
  liftExplicitSuppressForOpportunityKey,
  loadSuppressKeys,
  recordOpportunityOffered,
  resolveOpportunityAccepted,
  resolveOpportunityIgnored,
  SOFT_TRY_OPPORTUNITY_KEY_PREFIX,
  softTryOpportunityKey,
  tipOpportunityKey,
  type PieStateScope,
} from "./pie-interaction-state.js";
import {
  setEngineResponse,
  setEngineSpokenBubbles,
} from "./whatsapp-send.js";

/** Same capability is not offered again inside this window. */
export const OPPORTUNITY_COOLDOWN_MS = 24 * 60 * 60 * 1000;

/** Prefix for tip suppress keys in InteractionOpportunity. */
const TIP_SUPPRESS_PREFIX = "capability_opportunity:tip:";

/** Hard cap — HELP_MEMORY stays a short fact block, not a history dump. */
export const SPEAKER_HELP_MEMORY_MAX_LINES = 8;

/**
 * H1a: compact Capability Knowledge body lines (excludes header).
 * Soft Try–relevant catalog ids only; tried/using omitted (live in HELP_MEMORY).
 * Target: ~100–150 additional tokens typical; hard-cap keeps worst case ≤200.
 */
export const SPEAKER_CAPABILITY_KNOWLEDGE_MAX_LINES = 8;

/**
 * Short English blurbs from existing capability catalog ids (Soft Try domains).
 * Not tip catalog copy. Kept terse for token budget.
 */
const CAPABILITY_KNOWLEDGE_BLURB: Readonly<Record<string, string>> = {
  custom_list: "named custom lists/trackers",
  list_share: "share lists/items with peers",
  directory_share: "share contacts/phone book",
  filing_store: "durable filed facts/memory",
  filing_media: "file images/docs to memory",
  reminder_one_shot: "one-shot reminder clocks",
  reminder_recurring: "recurring reminder clocks",
  reminder_watch: "condition/watch reminders",
};

/** Soft Try–mapped catalog ids eligible for H1a CK inject (deduped, stable order). */
export function softTryRelevantCapabilityIds(): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const ids of Object.values(USING_IDS_BY_OPPORTUNITY)) {
    for (const id of ids) {
      if (seen.has(id)) {
        continue;
      }
      seen.add(id);
      out.push(id);
    }
  }
  return out;
}

/**
 * Estimate GPT-family input tokens for a UTF-8 fact block.
 * Heuristic (no local tiktoken): ~4 Latin chars / token; Hebrew denser ~2.5.
 * Mark as estimate — provider usage is authoritative when available.
 */
export function estimateFactBlockTokens(text: string): number {
  const s = String(text ?? "");
  if (!s) {
    return 0;
  }
  let latin = 0;
  let other = 0;
  for (const ch of s) {
    const code = ch.codePointAt(0) ?? 0;
    if (
      (code >= 0x20 && code <= 0x7e) ||
      ch === "\n" ||
      ch === "\t" ||
      ch === "\r"
    ) {
      latin += 1;
    } else {
      other += 1;
    }
  }
  return Math.ceil(latin / 4 + other / 2.5);
}

/**
 * H1a SPEAKER_CAPABILITY_KNOWLEDGE — does not duplicate HELP_MEMORY tried/using
 * or tip:/soft: suppress lines. Emits Soft Try–relevant caps that are still
 * unfamiliar, or shown-only (TipProgress) without tried/using.
 */
export function formatSpeakerCapabilityKnowledge(input: {
  familiarity: Iterable<
    Pick<CapabilityFamiliarity, "capabilityId" | "shown" | "tried" | "using">
  >;
  maxLines?: number;
}): string {
  const max = Math.max(
    0,
    input.maxLines ?? SPEAKER_CAPABILITY_KNOWLEDGE_MAX_LINES,
  );
  const byId = new Map<
    string,
    Pick<CapabilityFamiliarity, "capabilityId" | "shown" | "tried" | "using">
  >();
  for (const row of input.familiarity) {
    byId.set(row.capabilityId, row);
  }

  const lines: string[] = [];
  for (const id of softTryRelevantCapabilityIds()) {
    if (lines.length >= max) {
      break;
    }
    const row = byId.get(id);
    const using = row?.using === true;
    const tried = row?.tried === true;
    // tried/using already appear in SPEAKER_HELP_MEMORY — do not repeat.
    if (using || tried) {
      continue;
    }
    const shown = row?.shown === true;
    const state = shown ? "shown" : "unfamiliar";
    const blurb =
      CAPABILITY_KNOWLEDGE_BLURB[id] ??
      (getCapability(id)?.whenToOffer?.slice(0, 40) || id);
    lines.push(`- ${id}: ${state} | ${blurb}`);
  }

  if (lines.length === 0) {
    return "";
  }
  return [
    "SPEAKER_CAPABILITY_KNOWLEDGE (tried/using/suppress → SPEAKER_HELP_MEMORY):",
    ...lines,
  ].join("\n");
}

/** Load H1a CK for this speaker×worker — same familiarity scope as HELP_MEMORY. */
export async function formatSpeakerCapabilityKnowledgeForSpeaker(input: {
  userId: string;
  speakerId: string;
  digitalEmployeeId: string;
  now?: Date;
}): Promise<string> {
  const familiarity = await resolveSpeakerCapabilityFamiliarity({
    userId: input.userId,
    employeeId: input.speakerId,
    digitalEmployeeId: input.digitalEmployeeId,
    now: input.now,
  });
  return formatSpeakerCapabilityKnowledge({
    familiarity: familiarity.values(),
  });
}

const OFFER_ID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export type OpportunityAside = {
  /** Engine appends this only after the offer row is stored. */
  showPreview: string | null;
  /** Exact preview text to remove from the answer when the offer is not shown. */
  hidePreview: string | null;
  offerId: string | null;
};

/** A row this turn's apply actually persisted. */
export type PersistedOpportunityRow = {
  capability: OpportunityCapability;
  id: string;
  title: string;
  created: boolean;
};

type StoredOffer = {
  id: string;
  capability: OpportunityCapability;
  at: Date;
  accepted: boolean;
  subject: string;
};

type AuditShape = {
  action: string;
  entityId: string | null;
  actorEmployeeId: string | null;
  userId: string;
  summary: string;
  detail: unknown;
  createdAt: Date;
};

function isCapability(value: unknown): value is OpportunityCapability {
  return (
    typeof value === "string" &&
    (OPPORTUNITY_CAPABILITIES as readonly string[]).includes(value)
  );
}

function detailOf(detail: unknown): { capability: OpportunityCapability | null; subject: string } {
  if (!detail || typeof detail !== "object" || Array.isArray(detail)) {
    return { capability: null, subject: "" };
  }
  const record = detail as { capability?: unknown; subject?: unknown };
  return {
    capability: isCapability(record.capability) ? record.capability : null,
    subject: typeof record.subject === "string" ? record.subject.trim() : "",
  };
}

function asStored(row: AuditShape, accepted: boolean): StoredOffer | null {
  const detail = detailOf(row.detail);
  if (!row.entityId || !detail.capability) {
    return null;
  }
  return {
    id: row.entityId,
    capability: detail.capability,
    at: row.createdAt,
    accepted,
    subject: detail.subject,
  };
}

async function writeAudit(input: {
  userId: string;
  speakerId: string;
  action: "opportunity_offer" | "opportunity_suppress" | "opportunity_accept";
  entityId: string;
  summary: string;
  detail: Record<string, unknown>;
}): Promise<boolean> {
  if (!prisma.auditEvent?.create) {
    return false;
  }
  try {
    await prisma.auditEvent.create({
      data: {
        userId: input.userId,
        actorEmployeeId: input.speakerId,
        action: input.action,
        entityType: "Opportunity",
        entityId: input.entityId,
        summary: input.summary.slice(0, 500),
        detail: input.detail,
      },
    });
    return true;
  } catch (error) {
    console.error(
      "Opportunity audit write failed",
      error instanceof Error ? error.message : "unknown",
    );
    return false;
  }
}

async function latestOffer(input: {
  userId: string;
  speakerId: string;
  capability: OpportunityCapability;
  now: Date;
}): Promise<StoredOffer | null> {
  if (!prisma.auditEvent?.findFirst) {
    return null;
  }
  const since = new Date(input.now.getTime() - OPPORTUNITY_COOLDOWN_MS);
  const row = (await prisma.auditEvent.findFirst({
    where: {
      userId: input.userId,
      actorEmployeeId: input.speakerId,
      action: "opportunity_offer",
      summary: input.capability,
      createdAt: { gte: since },
    },
    orderBy: { createdAt: "desc" },
  })) as AuditShape | null;
  if (!row) {
    return null;
  }
  const stored = asStored(row, false);
  if (!stored) {
    return null;
  }
  const accept = await prisma.auditEvent.findFirst({
    where: {
      userId: input.userId,
      actorEmployeeId: input.speakerId,
      action: "opportunity_accept",
      entityId: stored.id,
    },
  });
  stored.accepted = Boolean(accept);
  return stored;
}

async function openOffers(input: {
  userId: string;
  speakerId: string;
  now: Date;
}): Promise<StoredOffer[]> {
  const found: StoredOffer[] = [];
  for (const capability of OPPORTUNITY_CAPABILITIES) {
    const offer = await latestOffer({ ...input, capability });
    if (offer && !offer.accepted) {
      found.push(offer);
    }
  }
  return found;
}

export async function formatRecentOffersForSpeaker(input: {
  userId: string;
  speakerId: string;
  now?: Date;
}): Promise<string> {
  const offers = await openOffers({
    userId: input.userId,
    speakerId: input.speakerId,
    now: input.now ?? new Date(),
  });
  if (offers.length === 0) {
    return "";
  }
  const lines = offers.map(
    (offer) => `- offer_id: ${offer.id} capability: ${offer.capability}`,
  );
  return ["RECENT_OFFERS:", ...lines].join("\n");
}

/**
 * Minimal SPEAKER_HELP_MEMORY lines from existing familiarity + active tip
 * and Soft Try suppressions. No counters, tip_shown history, or new tables.
 *
 * When over maxLines, suppressions (Soft Try then Tips) keep slots before
 * trimming familiarity — Soft Try suppress must not be silently dropped.
 */
export function formatSpeakerHelpMemory(input: {
  familiarity: Iterable<Pick<CapabilityFamiliarity, "capabilityId" | "tried" | "using">>;
  suppressKeys?: Iterable<string> | null;
  maxLines?: number;
}): string {
  const max = Math.max(0, input.maxLines ?? SPEAKER_HELP_MEMORY_MAX_LINES);
  const fam = [...input.familiarity];
  const usingLines: string[] = [];
  const triedLines: string[] = [];
  for (const row of fam) {
    if (row.using) {
      usingLines.push(`- ${row.capabilityId}: using`);
    }
  }
  for (const row of fam) {
    if (!row.using && row.tried) {
      triedLines.push(`- ${row.capabilityId}: tried`);
    }
  }

  const softLines: string[] = [];
  const tipLines: string[] = [];
  for (const key of input.suppressKeys ?? []) {
    const raw = String(key ?? "").trim();
    if (raw.startsWith(SOFT_TRY_OPPORTUNITY_KEY_PREFIX)) {
      const capability = raw.slice(SOFT_TRY_OPPORTUNITY_KEY_PREFIX.length).trim();
      if (
        capability &&
        softTryOpportunityKey(capability) === raw
      ) {
        softLines.push(`- soft:${capability}: suppressed`);
      }
      continue;
    }
    if (!raw.startsWith(TIP_SUPPRESS_PREFIX)) {
      continue;
    }
    const tipKey = raw.slice(TIP_SUPPRESS_PREFIX.length).trim();
    if (!tipKey) {
      continue;
    }
    tipLines.push(`- tip:${tipKey}: suppressed`);
  }

  // Reserve Soft Try + Tip suppress slots first so they are not clipped away
  // behind a long using/tried list (maxLines unchanged).
  const suppressKeep = [...softLines, ...tipLines].slice(0, max);
  const famSlots = Math.max(0, max - suppressKeep.length);
  const usingKeep = usingLines.slice(0, famSlots);
  const triedKeep = triedLines.slice(
    0,
    Math.max(0, famSlots - usingKeep.length),
  );
  const clipped = [...usingKeep, ...triedKeep, ...suppressKeep];
  if (clipped.length === 0) {
    return "";
  }
  return ["SPEAKER_HELP_MEMORY:", ...clipped].join("\n");
}

/** Load using/tried + active tip / Soft Try suppressions for this speaker↔worker. */
export async function formatSpeakerHelpMemoryForSpeaker(input: {
  userId: string;
  speakerId: string;
  digitalEmployeeId: string;
  now?: Date;
}): Promise<string> {
  const now = input.now ?? new Date();
  const [familiarity, suppressKeys] = await Promise.all([
    resolveSpeakerCapabilityFamiliarity({
      userId: input.userId,
      employeeId: input.speakerId,
      digitalEmployeeId: input.digitalEmployeeId,
      now,
    }),
    loadSuppressKeys({
      scope: {
        employeeId: input.speakerId,
        digitalEmployeeId: input.digitalEmployeeId,
      },
      now,
    }),
  ]);
  return formatSpeakerHelpMemory({
    familiarity: familiarity.values(),
    suppressKeys,
  });
}

/**
 * Share counts only when apply proved a saved audience change or a new shared row.
 * Model targets alone are not proof.
 */
export function persistedRowsFromApply(input: {
  lists: Array<{
    action: string;
    itemId: string;
    itemLabel: string;
    fromReminderCascade?: boolean;
    shareOutcome?: { newlySharedCount: number };
    collabApply?: { mode: string };
  }>;
  filings: Array<{ action: string; filingId?: string; itemName: string }>;
  reminders: Array<{ id: string; title: string; created: boolean }>;
}): PersistedOpportunityRow[] {
  const rows: PersistedOpportunityRow[] = [];
  for (const row of input.lists) {
    if (
      row.fromReminderCascade ||
      (row.action !== "add" && row.action !== "update" && row.action !== "remove")
    ) {
      continue;
    }
    const created = row.action === "add";
    const base = {
      id: row.itemId,
      title: row.itemLabel.trim(),
      created,
    };
    rows.push({ capability: "lists", ...base });
    const shareProved =
      (row.shareOutcome?.newlySharedCount ?? 0) > 0 ||
      Boolean(row.collabApply);
    if (shareProved) {
      rows.push({ capability: "share", ...base });
    }
  }
  for (const row of input.filings) {
    if (row.action !== "add" && row.action !== "update" && row.action !== "remove") {
      continue;
    }
    rows.push({
      capability: "filing",
      id: row.filingId?.trim() ?? "",
      title: row.itemName.trim(),
      created: row.action === "add",
    });
  }
  for (const row of input.reminders) {
    rows.push({
      capability: "reminders",
      id: row.id.trim(),
      title: row.title.trim(),
      created: row.created,
    });
  }
  return rows;
}

/**
 * Catalog capability ids that mean the Soft Try domain is already routine.
 * Reuses existing familiarity — no separate Initial/Ongoing profile.
 */
/**
 * Catalog capability ids that mean the Soft Try domain is already routine.
 * Shared with Tips so soft:{capability} suppress can block mapped tips.
 */
export const USING_IDS_BY_OPPORTUNITY: Record<
  OpportunityCapability,
  readonly string[]
> = {
  // G4: Soft Try capability `lists` is for a *new custom tracker/workflow*.
  // Shopping/tasks familiarity must not blanket-block that offer; only an
  // already-using custom_list suppresses proactive lists Soft Try.
  lists: ["custom_list"],
  share: ["list_share", "directory_share"],
  filing: ["filing_store", "filing_media"],
  reminders: ["reminder_one_shot", "reminder_recurring", "reminder_watch"],
};

/** Soft Try opportunity capabilities whose catalog ids include this tip key. */
export function softTryOpportunityCapsForTipKey(
  tipKey: string,
): OpportunityCapability[] {
  const tipCapIds = capabilityIdsForTipKey(tipKey);
  if (tipCapIds.length === 0) {
    return [];
  }
  const tipSet = new Set(tipCapIds);
  const out: OpportunityCapability[] = [];
  for (const capability of OPPORTUNITY_CAPABILITIES) {
    const ids = USING_IDS_BY_OPPORTUNITY[capability];
    if (ids.some((id) => tipSet.has(id))) {
      out.push(capability);
    }
  }
  return out;
}

/**
 * True when suppressKeys holds soft:{capability} for a Soft Try domain that
 * this tip's catalog capability belongs to (e.g. soft:share → shopping_adv_share).
 */
export function tipBlockedBySoftTrySuppress(
  tipKey: string,
  suppressKeys: ReadonlySet<string> | null | undefined,
): boolean {
  if (!suppressKeys || suppressKeys.size === 0) {
    return false;
  }
  for (const capability of softTryOpportunityCapsForTipKey(tipKey)) {
    if (suppressKeys.has(softTryOpportunityKey(capability))) {
      return true;
    }
  }
  return false;
}

/** Applied rows that can support a complementary Soft Try for this capability. */
export function appliedSupportsComplementaryCapability(
  capability: OpportunityCapability,
  applied: readonly PersistedOpportunityRow[],
): boolean {
  if (applied.length === 0) {
    return false;
  }
  if (capability === "share") {
    return applied.some(
      (row) =>
        row.capability === "lists" ||
        row.capability === "share" ||
        row.capability === "filing",
    );
  }
  if (capability === "lists") {
    // G4: after filing a lasting difficulty/routine, Soft Try may suggest a
    // custom tracker (capability lists) — filing applied is enough support.
    return applied.some(
      (row) => row.capability === "lists" || row.capability === "filing",
    );
  }
  if (capability === "filing") {
    return applied.some(
      (row) => row.capability === "filing" || row.capability === "lists",
    );
  }
  if (capability === "reminders") {
    return applied.some(
      (row) =>
        row.capability === "reminders" || row.capability === "lists",
    );
  }
  return false;
}

export type ModelComplementaryOfferVerdict = {
  valid: boolean;
  reason: string;
};

/**
 * Post-ApplyResult gate for a model complementary Soft Try.
 * Invalid offers must not block Tips A+B fallback.
 */
export function evaluateValidModelComplementaryOffer(input: {
  opportunity: LlmOpportunity | null | undefined;
  /** True when this turn's ACTION requested a mutate (lists / filing / reminders / directory). */
  mutateRequested: boolean;
  applied: readonly PersistedOpportunityRow[];
  suppressKeys?: ReadonlySet<string> | null;
  usingCapabilityIds?: ReadonlySet<string> | null;
  member?: boolean;
}): ModelComplementaryOfferVerdict {
  const opportunity = input.opportunity;
  if (
    !opportunity ||
    opportunity.accept ||
    opportunity.decline_kind ||
    opportunity.lift
  ) {
    return { valid: false, reason: "no_preview_offer" };
  }
  const preview = opportunity.preview?.trim() ?? "";
  if (!preview || !opportunity.capability) {
    return { valid: false, reason: "incomplete_opportunity" };
  }
  if (input.member === false) {
    return { valid: false, reason: "not_member" };
  }
  // G4: STRUCTURED LIST OFFER / quiet tracker Soft Try may emit capability
  // `lists` without a mutate this turn (suggest ≠ create). Other Soft Try
  // capabilities stay post-mutate complementary only.
  const quietListsSoftTry =
    !input.mutateRequested && opportunity.capability === "lists";
  if (!input.mutateRequested && !quietListsSoftTry) {
    return { valid: false, reason: "not_post_mutate_complementary" };
  }
  if (
    !quietListsSoftTry &&
    !appliedSupportsComplementaryCapability(
      opportunity.capability,
      input.applied,
    )
  ) {
    return { valid: false, reason: "mutate_not_applied" };
  }
  const using = input.usingCapabilityIds;
  if (using && using.size > 0) {
    const blocked = USING_IDS_BY_OPPORTUNITY[opportunity.capability].some((id) =>
      using.has(id),
    );
    if (blocked) {
      return { valid: false, reason: "capability_using" };
    }
  }
  const suppress = input.suppressKeys;
  if (suppress && suppress.size > 0) {
    if (suppress.has(softTryOpportunityKey(opportunity.capability))) {
      return { valid: false, reason: "soft_try_suppressed" };
    }
    for (const capId of USING_IDS_BY_OPPORTUNITY[opportunity.capability]) {
      const tipKeys = getCapability(capId)?.tipKeys ?? [];
      for (const tipKey of tipKeys) {
        if (suppress.has(tipOpportunityKey(tipKey))) {
          return { valid: false, reason: "tip_suppressed" };
        }
      }
    }
  }
  return { valid: true, reason: "ok" };
}

/** True only when the persisted rows confirm the stored subject. */
export function subjectConfirmed(
  subject: string,
  capability: OpportunityCapability,
  rows: PersistedOpportunityRow[],
): boolean {
  const mine = rows.filter((row) => row.capability === capability);
  const needle = subject.trim();
  if (!needle || mine.length === 0) {
    return false;
  }
  if (OFFER_ID.test(needle)) {
    const hits = mine.filter((row) => row.id === needle);
    return new Set(hits.map((row) => row.id)).size === 1 && hits.length > 0;
  }
  const created = mine.filter((row) => row.created && row.title === needle);
  const distinct = new Set(created.map((row) => row.id || row.title));
  return created.length > 0 && distinct.size === 1;
}

function none(hide: string | null = null): OpportunityAside {
  return { showPreview: null, hidePreview: hide, offerId: null };
}

export type SoftTryDeclineResult = {
  applied: boolean;
  kind: OpportunityDeclineKind | null;
  opportunityKey: string | null;
  reason: string;
};

/**
 * A3: Apply structured Soft Try decline for the current speaker×worker.
 * Resolves only `capability_opportunity:soft:{capability}` — never another
 * initiative. Fail closed when the target is missing or ownership mismatches.
 */
export async function applySoftTryDeclineDecision(input: {
  scope: PieStateScope;
  conversationId: string;
  opportunity: LlmOpportunity | null | undefined;
  now?: Date;
}): Promise<SoftTryDeclineResult> {
  const opportunity = input.opportunity;
  const kind = opportunity?.decline_kind;
  const capability = opportunity?.capability;
  if (!kind || !capability) {
    return {
      applied: false,
      kind: null,
      opportunityKey: null,
      reason: "no_decline",
    };
  }

  const opportunityKey = softTryOpportunityKey(capability);
  const declineId = opportunity.decline?.trim() || null;
  const now = input.now ?? new Date();

  const offered = await prisma.interactionOpportunity.findFirst({
    where: {
      employeeId: input.scope.employeeId,
      digitalEmployeeId: input.scope.digitalEmployeeId,
      opportunityKey,
      status: "offered",
    },
    orderBy: { offeredAt: "desc" },
  });

  // Optional decline id: must match Soft Try IO id, or Audit Soft Try offer_id
  // for this speaker+capability (RECENT_OFFERS). Never another capability.
  if (declineId) {
    const ioIdMatch = offered?.id === declineId;
    let auditMatch = false;
    if (!ioIdMatch && prisma.auditEvent?.findFirst) {
      const audit = (await prisma.auditEvent.findFirst({
        where: {
          userId: input.scope.userId,
          actorEmployeeId: input.scope.employeeId,
          action: "opportunity_offer",
          entityId: declineId,
          summary: capability,
        },
      })) as { entityId: string | null } | null;
      auditMatch = Boolean(audit);
    }
    if (!ioIdMatch && !auditMatch) {
      return {
        applied: false,
        kind,
        opportunityKey,
        reason: "decline_id_mismatch",
      };
    }
  }

  if (kind === "suppress") {
    // B1: suppress may create Soft Try ledger without a prior offered row.
    const result = await applyExplicitSuppressForOpportunityKey({
      scope: input.scope,
      opportunityKey,
      conversationId: input.conversationId,
      opportunityId: offered?.id ?? null,
      kind: "capability_opportunity",
      now,
    });
    if (!result) {
      return {
        applied: false,
        kind,
        opportunityKey,
        reason: "no_matching_offer",
      };
    }
    return {
      applied: true,
      kind,
      opportunityKey,
      reason: "suppress_indefinite",
    };
  }

  if (!offered) {
    // once/defer require an open Soft Try offer; duplicate after resolve → idempotent no-op.
    return {
      applied: false,
      kind,
      opportunityKey,
      reason: "no_matching_offer",
    };
  }

  if (kind === "once") {
    const ok = await expireOpportunity({
      scope: input.scope,
      opportunityKey,
      opportunityId: offered.id,
      now,
    });
    return {
      applied: ok,
      kind,
      opportunityKey,
      reason: ok ? "expired" : "expire_failed",
    };
  }

  // defer (not now / not relevant)
  const ok = await resolveOpportunityIgnored({
    scope: input.scope,
    opportunityKey,
    opportunityId: offered.id,
    now,
  });
  return {
    applied: ok,
    kind,
    opportunityKey,
    reason: ok ? "ignored_7d" : "ignore_failed",
  };
}

export type SoftTryLiftResult = {
  applied: boolean;
  opportunityKey: string | null;
  reason: string;
};

/**
 * B1: Lift indefinite Soft Try suppress for a validated capability key
 * (preference reversal), including ledger-only rows.
 */
export async function applySoftTryLiftDecision(input: {
  scope: PieStateScope;
  opportunity: LlmOpportunity | null | undefined;
  now?: Date;
}): Promise<SoftTryLiftResult> {
  const opportunity = input.opportunity;
  if (!opportunity?.lift || !opportunity.capability) {
    return {
      applied: false,
      opportunityKey: null,
      reason: "no_lift",
    };
  }
  const opportunityKey = softTryOpportunityKey(opportunity.capability);
  const result = await liftExplicitSuppressForOpportunityKey({
    scope: input.scope,
    opportunityKey,
    now: input.now,
  });
  if (!result) {
    return {
      applied: false,
      opportunityKey,
      reason: "no_active_suppress",
    };
  }
  return {
    applied: true,
    opportunityKey,
    reason: "lifted",
  };
}

/**
 * Production Soft Try display gate after PIE arbitration.
 *
 * Soft Try is an opportunity source — PIE alone authorizes display. Any
 * higher-priority initiative already shown, or `allowModelOpportunity !== true`
 * (Quiet / cadence / suppress / reminder / FI / consent / raise / tip win),
 * must take the slot so settle cannot bypass PIE.
 */
export function softTryDisplaySlotTaken(input: {
  tipShown: boolean;
  highRiskOffer: boolean;
  confirm: boolean;
  softShown: boolean;
  raiseShown: boolean;
  consentShown: boolean;
  fiShown: boolean;
  reminderShown: boolean;
  /** PIE decision: Soft Try may claim the discovery slot. */
  allowModelOpportunity: boolean;
}): boolean {
  return (
    input.tipShown ||
    input.highRiskOffer ||
    input.confirm ||
    input.softShown ||
    input.raiseShown ||
    input.consentShown ||
    input.fiShown ||
    input.reminderShown ||
    input.allowModelOpportunity !== true
  );
}

/**
 * Gate one Member offer. Does not write lists, filings, or reminders.
 * The preview is shown only after the offer row is stored.
 */
export async function settleMemberOpportunity(input: {
  userId: string;
  speakerId: string;
  digitalEmployeeId: string;
  member: boolean;
  slotTaken: boolean;
  opportunity: LlmOpportunity | null;
  applied: PersistedOpportunityRow[];
  now?: Date;
  /**
   * When true, a new preview Soft Try requires applied rows that support the
   * capability (post-mutate complementary). Failed mutate → hide, no store.
   */
  requireAppliedSupport?: boolean;
  /**
   * A1: Soft Try participates in InteractionOpportunity lifecycle.
   * When set, a new preview records offered IO before AuditEvent; accept
   * resolves the Soft Try IO row. Omit only in isolated Audit-only tests.
   */
  pieOffer?: {
    scope: PieStateScope;
    conversationId: string;
    turnRef: number;
  } | null;
}): Promise<OpportunityAside> {
  const opportunity = input.opportunity;
  if (!opportunity) {
    return none();
  }
  // A3 decline / B1 lift are applied separately — not settle.
  if (opportunity.decline_kind || opportunity.lift) {
    return none();
  }
  const hide = opportunity.preview?.trim() || null;
  if (!input.member) {
    return none(hide);
  }
  const now = input.now ?? new Date();

  if (opportunity.accept) {
    if (!prisma.auditEvent?.findFirst) {
      return none();
    }
    const row = (await prisma.auditEvent.findFirst({
      where: {
        userId: input.userId,
        actorEmployeeId: input.speakerId,
        action: "opportunity_offer",
        entityId: opportunity.accept,
      },
    })) as AuditShape | null;
    const offer = row ? asStored(row, false) : null;
    if (!offer || now.getTime() - offer.at.getTime() > OPPORTUNITY_COOLDOWN_MS) {
      return none();
    }
    const latest = await latestOffer({
      userId: input.userId,
      speakerId: input.speakerId,
      capability: offer.capability,
      now,
    });
    if (
      !latest ||
      latest.id !== offer.id ||
      latest.accepted ||
      !latest.subject ||
      !subjectConfirmed(latest.subject, latest.capability, input.applied)
    ) {
      return none();
    }
    await writeAudit({
      userId: input.userId,
      speakerId: input.speakerId,
      action: "opportunity_accept",
      entityId: offer.id,
      summary: offer.capability,
      detail: {
        capability: offer.capability,
        subject: latest.subject,
        digitalEmployeeId: input.digitalEmployeeId,
      },
    });
    if (input.pieOffer) {
      await resolveOpportunityAccepted({
        scope: input.pieOffer.scope,
        opportunityKey: softTryOpportunityKey(offer.capability),
        now,
      });
    }
    return none();
  }

  if (!opportunity.capability || !hide) {
    return none();
  }
  if (
    input.requireAppliedSupport &&
    !appliedSupportsComplementaryCapability(
      opportunity.capability,
      input.applied,
    )
  ) {
    return none(hide);
  }
  const open = await latestOffer({
    userId: input.userId,
    speakerId: input.speakerId,
    capability: opportunity.capability,
    now,
  });
  if (input.slotTaken || (open && !open.accepted)) {
    await writeAudit({
      userId: input.userId,
      speakerId: input.speakerId,
      action: "opportunity_suppress",
      entityId: randomUUID(),
      summary: opportunity.capability,
      detail: {
        capability: opportunity.capability,
        reason: input.slotTaken ? "slot" : "cooldown",
        digitalEmployeeId: input.digitalEmployeeId,
      },
    });
    return none(hide);
  }

  // A1: InteractionOpportunity first (H5) — Audit only when Soft Try may show.
  if (input.pieOffer) {
    const recorded = await recordOpportunityOffered({
      scope: input.pieOffer.scope,
      opportunityKey: softTryOpportunityKey(opportunity.capability),
      kind: "capability_opportunity",
      capabilityId: opportunity.capability,
      conversationId: input.pieOffer.conversationId,
      turnRef: input.pieOffer.turnRef,
      now,
    });
    if (!recorded.created) {
      await writeAudit({
        userId: input.userId,
        speakerId: input.speakerId,
        action: "opportunity_suppress",
        entityId: randomUUID(),
        summary: opportunity.capability,
        detail: {
          capability: opportunity.capability,
          reason: "interaction_lifecycle",
          digitalEmployeeId: input.digitalEmployeeId,
        },
      });
      return none(hide);
    }
  }

  const offerId = randomUUID();
  const stored = await writeAudit({
    userId: input.userId,
    speakerId: input.speakerId,
    action: "opportunity_offer",
    entityId: offerId,
    summary: opportunity.capability,
    detail: {
      capability: opportunity.capability,
      ...(opportunity.subject ? { subject: opportunity.subject } : {}),
      digitalEmployeeId: input.digitalEmployeeId,
    },
  });
  if (!stored) {
    return none(hide);
  }
  return { showPreview: hide, hidePreview: null, offerId };
}

function withoutExact(text: string, preview: string): string {
  return text.split(preview).join("").replace(/[ \t]+\n/g, "\n").trim();
}

/**
 * Hide strips the exact preview from the answer. Show appends it once.
 * A paraphrase that is not the preview string is left untouched.
 */
export function presentOpportunityReply(
  reply: string,
  input: { hide: string | null; show: string | null },
): string {
  const hide = input.hide?.trim() || "";
  const show = input.show?.trim() || "";
  const parsed = parseLlmReply(reply);
  const source = parsed.responseBubbles.length
    ? parsed.responseBubbles
    : parsed.response.trim()
      ? [{ text: parsed.response }]
      : [];
  let bubbles: LlmSpokenBubble[] = source.map((bubble) => ({
    ...bubble,
    text: hide ? withoutExact(bubble.text, hide) : bubble.text,
  }));
  bubbles = bubbles.filter((bubble) => bubble.text.trim());
  if (show && !bubbles.some((bubble) => bubble.text.includes(show))) {
    bubbles.push({ text: show });
  }
  if (bubbles.length === 0) {
    return setEngineResponse(reply, "");
  }
  const rewritten = setEngineSpokenBubbles(reply, bubbles);
  if (rewritten !== reply || !hide) {
    return rewritten;
  }
  return withoutExact(reply, hide);
}
