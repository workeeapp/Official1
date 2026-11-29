/**
 * Shared helpers for non-destructive real-provider eval-db suites.
 * Never logs secrets. Does not wipe GTFS.
 *
 * Shared helpers for Act-first + G4 Soft Try personalization Live suites
 * (wireLucy / recording / Soft Try+tip readers / DB persist readers).
 */
import { createHash, randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { relative, resolve } from "node:path";
import { expect, vi } from "vitest";
import { parseLlmReply, parseReplyMetadata } from "@workee/shared";
import { prisma } from "../../src/database/prisma.js";
import { resetEnvCache } from "../../src/config/env.js";
import {
  assertApprovedEvalDatabaseUrl,
  evalDatabaseNameFromUrl,
} from "../../src/eval/studio-db-guard.js";
import {
  createHarnessAccount,
  destroyHarnessAccount,
  type HarnessAccount,
} from "../../src/eval/run-multi-turn.js";
import { getActiveGenerationId } from "../../src/services/gtfs-query.js";
import {
  getLlmClient,
  setLlmClientForTests,
  type LlmClient,
  type LlmResponseInput,
  type LlmTurn,
} from "../../src/services/llm-client.js";

/** Validated MOT day-slice — real-provider suites must leave this alone. */
export const EXPECTED_GTFS_GENERATION_ID =
  "997e5f5f-fbd8-422a-90f3-ce6eaf4eb0f3";

export function stubLlmReply(payload: unknown) {
  return {
    async createConversation() {
      return `conv-${randomUUID()}`;
    },
    async createResponse() {
      return { reply: JSON.stringify(payload), raw: {} };
    },
  };
}

export function readProductEnvValue(key: string): string {
  for (const candidate of [
    resolve(process.cwd(), "../.env"),
    resolve(process.cwd(), ".env"),
  ]) {
    if (!existsSync(candidate)) continue;
    const match = readFileSync(candidate, "utf8").match(
      new RegExp(`^${key}\\s*=\\s*(.+)$`, "m"),
    );
    if (!match?.[1]) continue;
    let value = match[1].trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (value) return value;
  }
  return "";
}

/** Inject a product .env key into process + clear getEnv cache (eval lock). */
export function injectProductEnvKey(key: string): { present: boolean; len: number } {
  const value = readProductEnvValue(key);
  if (value) {
    process.env[key] = value;
    resetEnvCache();
  }
  return { present: value.length > 0, len: value.length };
}

export async function ensureLucy(
  account: HarnessAccount,
  instructions = "You answer in Hebrew.",
): Promise<string> {
  const existing = await prisma.employee.findFirst({
    where: { userId: account.userId, kind: "digital" },
  });
  if (existing) return existing.id;
  const lucy = await prisma.employee.create({
    data: {
      userId: account.userId,
      kind: "digital",
      isProtected: true,
      name: "לוסי",
      surname: "",
      nickname: "לוסי",
      model: "gpt-4.1-mini",
      temperature: 0,
      instructions,
    },
  });
  return lucy.id;
}

export async function cleanupHarnessAccount(account: HarnessAccount) {
  await prisma.tipProgress
    .deleteMany({ where: { tip: { userId: account.userId } } })
    .catch(() => undefined);
  await prisma.tip
    .deleteMany({ where: { userId: account.userId } })
    .catch(() => undefined);
  await prisma.chatMessage
    .deleteMany({ where: { conversation: { userId: account.userId } } })
    .catch(() => undefined);
  await prisma.chatConversation
    .deleteMany({ where: { userId: account.userId } })
    .catch(() => undefined);
  await destroyHarnessAccount(account);
}

export { createHarnessAccount, type HarnessAccount };

/** Product Lucy prompt + model settings from repo-root LLM.config.json. */
export type LucyConfig = {
  instructions: string;
  model: string;
  temperature: number;
  reasoningEffort: string | null;
};

export function loadLucyConfig(
  configPath = resolve(process.cwd(), "..", "LLM.config.json"),
): LucyConfig {
  expect(existsSync(configPath), configPath).toBe(true);
  const raw = JSON.parse(readFileSync(configPath, "utf8")) as {
    systemMessage: string[];
    model: string;
    temperature: number;
    reasoningEffort?: string;
  };
  return {
    instructions: raw.systemMessage.join("\n"),
    model: raw.model,
    temperature: raw.temperature,
    reasoningEffort: raw.reasoningEffort ?? null,
  };
}

/** Ensure Lucy exists and matches the given config; clear consentPending. */
export async function wireLucy(
  account: HarnessAccount,
  config: LucyConfig,
): Promise<string> {
  const lucyId = await ensureLucy(account, config.instructions);
  await prisma.employee.update({
    where: { id: lucyId },
    data: {
      instructions: config.instructions,
      model: config.model,
      temperature: config.temperature,
      reasoningEffort: config.reasoningEffort,
    },
  });
  await prisma.user.update({
    where: { id: account.userId },
    data: { consentPending: false },
  });
  return lucyId;
}

/** Flatten spoken response + engine bubbles for Soft Try/tip prose checks. */
export function spokenAll(reply: string): string {
  const parsed = parseLlmReply(reply);
  return [parsed.response, ...(parsed.responseBubbles ?? []).map((b) => b.text)]
    .filter(Boolean)
    .join("\n");
}

export async function softTryOffersSince(
  userId: string,
  speakerId: string,
  since: Date,
): Promise<string[]> {
  const found = await prisma.auditEvent.findMany({
    where: {
      userId,
      actorEmployeeId: speakerId,
      action: "opportunity_offer",
      createdAt: { gte: since },
    },
    select: { summary: true, detail: true },
  });
  return found.map((row) => {
    const detail =
      row.detail && typeof row.detail === "object" && !Array.isArray(row.detail)
        ? (row.detail as { capability?: string })
        : {};
    return String(detail.capability ?? row.summary ?? "").trim();
  });
}

export async function tipKeysOfferedSince(
  employeeId: string,
  digitalId: string,
  since: Date,
): Promise<string[]> {
  const rowsDb = await prisma.interactionOpportunity.findMany({
    where: {
      employeeId,
      digitalEmployeeId: digitalId,
      kind: "capability_opportunity",
      opportunityKey: { startsWith: "capability_opportunity:tip:" },
      offeredAt: { gte: since },
    },
    select: { opportunityKey: true, capabilityId: true },
  });
  return rowsDb.map(
    (r) =>
      r.capabilityId?.trim() ||
      r.opportunityKey.replace(/^capability_opportunity:tip:/, ""),
  );
}

/** Active speaker filings (deleted_at null) for persistence checks. */
export async function listLiveFilings(employeeId: string): Promise<
  Array<{ id: string; itemName: string; itemInfo: string }>
> {
  const rows = await prisma.employeeFiling.findMany({
    where: { employeeId, deletedAt: null },
    select: { id: true, itemName: true, itemInfo: true },
    orderBy: { createdAt: "asc" },
  });
  return rows.map((r) => ({
    id: r.id,
    itemName: r.itemName,
    itemInfo: r.itemInfo,
  }));
}

/**
 * Active shopping item names for this speaker (deleted_at null), from DB —
 * not model ACTION. Used by shopping-intent persist Live suites.
 */
export async function listLiveShoppingItemNames(
  employeeId: string,
): Promise<string[]> {
  const rows = await prisma.employeeListItem.findMany({
    where: {
      deletedAt: null,
      list: {
        employeeId,
        listType: "shopping",
        deletedAt: null,
      },
    },
    select: { itemKey: true, data: true },
    orderBy: { createdAt: "asc" },
  });
  return rows
    .map((r) => {
      const data =
        r.data && typeof r.data === "object" && !Array.isArray(r.data)
          ? (r.data as Record<string, unknown>)
          : {};
      const name = String(
        data["שם פריט"] ?? data["שם"] ?? data.name ?? r.itemKey ?? "",
      ).trim();
      return name;
    })
    .filter(Boolean);
}

/** Active task titles for this speaker (deleted_at null). */
export async function listLiveTaskTitles(
  employeeId: string,
): Promise<string[]> {
  const rows = await prisma.employeeListItem.findMany({
    where: {
      deletedAt: null,
      list: {
        employeeId,
        listType: "tasks",
        deletedAt: null,
      },
    },
    select: { itemKey: true, data: true },
    orderBy: { createdAt: "asc" },
  });
  return rows
    .map((r) => {
      const data =
        r.data && typeof r.data === "object" && !Array.isArray(r.data)
          ? (r.data as Record<string, unknown>)
          : {};
      const name = String(
        data["שם משימה"] ?? data["שם"] ?? data.name ?? r.itemKey ?? "",
      ).trim();
      return name;
    })
    .filter(Boolean);
}

/** Lines under SPEAKER_HELP_MEMORY in a liveFacts block (empty if absent). */
export function helpMemoryLines(liveFacts: string): string[] {
  const lines = liveFacts.split(/\r?\n/);
  const start = lines.findIndex((l) => l.trim() === "SPEAKER_HELP_MEMORY:");
  if (start < 0) {
    return [];
  }
  const out: string[] = [];
  for (let i = start + 1; i < lines.length; i += 1) {
    const line = lines[i]!;
    if (!line.trim()) {
      break;
    }
    if (/^[A-Z][A-Z0-9_]+:\s*$/.test(line) || /^[A-Z][A-Z0-9_]+: /.test(line)) {
      break;
    }
    out.push(line);
  }
  return out;
}

/** One model createResponse as seen by the recording wrapper (pre-engine). */
export type RecordedLlmCall = {
  /** 1-based order within this recorder lifetime / since last reset. */
  callIndex: number;
  at: string;
  conversationId: string;
  message: string;
  liveFacts: string;
  instructions: string;
  /** Raw model reply string before engine strip/compose. */
  rawReply: string;
  model: string;
  temperature: number;
};

export type RecordedAppendCall = {
  at: string;
  conversationId: string;
  text: string;
};

export type SelectMainConversationalLlmCallOptions = {
  /**
   * Original case utterance. When set, the main call's `message` must include
   * this substring (as assembled by sendChatMessage: speaker + utterance).
   */
  utterance?: string;
};

/**
 * Pick Lucy's main conversational createResponse from a recorder — never
 * `calls[0]` / `calls.at(-1)` alone.
 *
 * Rules (fail closed → null):
 * 1. Candidate must have non-empty liveFacts (excludes weather-tip / catalog-tip
 *    compose, which omit liveFacts).
 * 2. When `utterance` is supplied, `message` must include that utterance.
 * 3. If several match, return the **latest** among matches (retry-safe).
 *
 * CP1 built from this call remains PARTIAL (this-turn facts + instructions +
 * utterance) — not a full Responses API wire dump.
 */
export function selectMainConversationalLlmCall(
  calls: readonly RecordedLlmCall[],
  options: SelectMainConversationalLlmCallOptions = {},
): RecordedLlmCall | null {
  const utterance = options.utterance?.trim() ?? "";
  const withFacts = calls.filter((c) => (c.liveFacts ?? "").trim().length > 0);
  const matched = utterance
    ? withFacts.filter((c) => (c.message ?? "").includes(utterance))
    : withFacts;
  if (matched.length === 0) {
    return null;
  }
  return matched[matched.length - 1] ?? null;
}

/** Calls that are not the selected main conversational turn (tip compose, etc.). */
export function listAuxiliaryLlmCalls(
  calls: readonly RecordedLlmCall[],
  main: RecordedLlmCall | null,
): RecordedLlmCall[] {
  if (!main) {
    return [...calls];
  }
  return calls.filter((c) => c.callIndex !== main.callIndex);
}

/** Privacy-safe summary of auxiliary LLM calls for suite evidence JSON. */
export function summarizeAuxiliaryLlmCalls(
  calls: readonly RecordedLlmCall[],
): Array<{
  callIndex: number;
  conversationId: string;
  liveFactsChars: number;
  instructionsPreview: string;
  messagePreview: string;
  rawReplyPreview: string;
  temperature: number;
  model: string;
}> {
  return calls.map((c) => ({
    callIndex: c.callIndex,
    conversationId: c.conversationId,
    liveFactsChars: (c.liveFacts ?? "").length,
    instructionsPreview: privacySafePreview(c.instructions ?? "", 160),
    messagePreview: privacySafePreview(c.message ?? "", 160),
    rawReplyPreview: privacySafePreview(c.rawReply ?? "", 200),
    temperature: c.temperature,
    model: c.model,
  }));
}

/** Diagnostic when {@link selectMainConversationalLlmCall} returns null. */
export function mainConversationalLlmCallDiagnostic(
  calls: readonly RecordedLlmCall[],
  options: SelectMainConversationalLlmCallOptions = {},
): string {
  const utterance = options.utterance?.trim() ?? "";
  const withFacts = calls.filter((c) => (c.liveFacts ?? "").trim().length > 0)
    .length;
  const withUtterance = utterance
    ? calls.filter((c) => (c.message ?? "").includes(utterance)).length
    : null;
  return [
    "no_main_conversational_llm_call",
    `totalCalls=${calls.length}`,
    `withLiveFacts=${withFacts}`,
    utterance
      ? `withUtteranceInMessage=${withUtterance}`
      : "utteranceFilter=off",
    "rule=nonEmptyLiveFacts(+utteranceMatch); never fallback to first/last",
  ].join(" ");
}

/**
 * Per-call LLM recording for multi-turn personalization evals.
 * Compatible with the P1.3 sink shape via callCount / lastFacts / lastInstructions.
 */
export type LlmCallRecorder = {
  calls: RecordedLlmCall[];
  appendCalls: RecordedAppendCall[];
  readonly callCount: number;
  readonly lastFacts: string;
  readonly lastInstructions: string;
  reset: () => void;
};

export function createLlmCallRecorder(): LlmCallRecorder {
  const state: {
    calls: RecordedLlmCall[];
    appendCalls: RecordedAppendCall[];
  } = { calls: [], appendCalls: [] };
  return {
    get calls() {
      return state.calls;
    },
    get appendCalls() {
      return state.appendCalls;
    },
    get callCount() {
      return state.calls.length;
    },
    get lastFacts() {
      return state.calls[state.calls.length - 1]?.liveFacts ?? "";
    },
    get lastInstructions() {
      return state.calls[state.calls.length - 1]?.instructions ?? "";
    },
    reset() {
      state.calls = [];
      state.appendCalls = [];
    },
  };
}

/**
 * Build a recording wrapper around an explicit inner client (offline unit tests).
 * Does not touch the global LlmClient override.
 */
export function wrapLlmClientWithRecording(
  inner: LlmClient,
  recorder: LlmCallRecorder,
): LlmClient {
  return {
    createConversation: () => inner.createConversation(),
    async createResponse(input: LlmResponseInput): Promise<LlmTurn> {
      const turn = await inner.createResponse(input);
      recorder.calls.push({
        callIndex: recorder.calls.length + 1,
        at: new Date().toISOString(),
        conversationId: input.conversationId,
        message: input.message,
        liveFacts: input.liveFacts ?? "",
        instructions: input.instructions ?? "",
        rawReply: turn.reply,
        model: input.model,
        temperature: input.temperature,
      });
      return turn;
    },
    appendAssistantMessage: inner.appendAssistantMessage
      ? async (conversationId, text) => {
          recorder.appendCalls.push({
            at: new Date().toISOString(),
            conversationId,
            text,
          });
          await inner.appendAssistantMessage!(conversationId, text);
        }
      : undefined,
  };
}

/**
 * Wrap the active LlmClient like P1.3 wrapRealLlm: forward createConversation,
 * createResponse, and appendAssistantMessage; record every model call in order.
 * Returns a restore() that clears the test override (does not restore a prior override).
 */
export function installRecordingLlm(recorder: LlmCallRecorder): () => void {
  const real = getLlmClient();
  setLlmClientForTests(wrapLlmClientWithRecording(real, recorder));
  return () => {
    setLlmClientForTests(null);
  };
}

/* -------------------------------------------------------------------------- */
/* Live model-in-loop checkpoints (CP1 / CP2 / CP3) — harness standardization */
/* -------------------------------------------------------------------------- */

/** Privacy-safe: never put secrets in checkpoint JSON; redact digit runs. */
export function privacySafePreview(text: string, maxChars = 400): string {
  const redacted = text
    .replace(/\bsk-[A-Za-z0-9_-]{10,}\b/g, "[redacted-key]")
    .replace(/\b(?:\+?\d[\d\s-]{7,}\d)\b/g, "[redacted-digits]");
  if (redacted.length <= maxChars) return redacted;
  return `${redacted.slice(0, maxChars)}…`;
}

export function sha256Hex(text: string): string {
  return createHash("sha256").update(text, "utf8").digest("hex");
}

/** Top-level FACT / SPEAKER / OPEN_JOBS style headers present in liveFacts. */
export function liveFactBlockHeaders(liveFacts: string): string[] {
  const headers: string[] = [];
  for (const line of liveFacts.split(/\r?\n/)) {
    const m = line.match(/^([A-Z][A-Z0-9_]{2,}):\s*$/);
    if (m?.[1]) headers.push(m[1]);
  }
  return headers;
}

export type LiveMetaActionSummary = {
  opportunityCapability: string | null;
  opportunityHasPreview: boolean;
  tipKeys: string[];
  listActions: string[];
  reminderActions: string[];
  filingActions: string[];
  directoryActions: string[];
  messageActions: string[];
  weather: boolean;
  webLookup: boolean;
  places: boolean;
};

export function summarizeReplyMetadata(rawOrFinal: string): LiveMetaActionSummary {
  const empty: LiveMetaActionSummary = {
    opportunityCapability: null,
    opportunityHasPreview: false,
    tipKeys: [],
    listActions: [],
    reminderActions: [],
    filingActions: [],
    directoryActions: [],
    messageActions: [],
    weather: false,
    webLookup: false,
    places: false,
  };
  try {
    const meta = parseReplyMetadata(rawOrFinal);
    const lists = Array.isArray(meta.lists) ? meta.lists : [];
    const listActions: string[] = [];
    const filingActions: string[] = [];
    for (const row of lists) {
      if (!row || typeof row !== "object") continue;
      const r = row as { action?: string; list_type?: string; listType?: string };
      const action = String(r.action ?? "").trim() || "?";
      // parseReplyMetadata normalizes to camelCase listType.
      const lt = String(r.listType ?? r.list_type ?? "").trim();
      if (lt === "filing") filingActions.push(action);
      else listActions.push(lt ? `${action}:${lt}` : action);
    }
    const rem = Array.isArray(meta.reminders) ? meta.reminders : [];
    const reminderActions = rem.map((row) => {
      if (!row || typeof row !== "object") return "?";
      return String((row as { action?: string }).action ?? "").trim() || "?";
    });
    const dir = Array.isArray(meta.directory) ? meta.directory : [];
    const directoryActions = dir.map((row) => {
      if (!row || typeof row !== "object") return "?";
      return String((row as { action?: string }).action ?? "").trim() || "?";
    });
    const msgs = Array.isArray(meta.messages) ? meta.messages : [];
    const messageActions = msgs.map((row) => {
      if (!row || typeof row !== "object") return "?";
      return String((row as { action?: string }).action ?? "").trim() || "?";
    });
    const tipKeys = Array.isArray(meta.tips)
      ? meta.tips.map((k) => String(k).trim()).filter(Boolean)
      : [];
    const cap =
      typeof meta.opportunity?.capability === "string"
        ? meta.opportunity.capability.trim()
        : null;
    const preview =
      typeof meta.opportunity?.preview === "string" &&
      meta.opportunity.preview.trim().length > 0;
    return {
      opportunityCapability: cap,
      opportunityHasPreview: preview,
      tipKeys,
      listActions,
      reminderActions,
      filingActions,
      directoryActions,
      messageActions,
      weather: Boolean(meta.weather),
      webLookup: Boolean(meta.webLookup),
      places: Boolean(meta.places),
    };
  } catch {
    return empty;
  }
}

export type LiveTurnCheckpointBundle = {
  /** Correlates CP1–CP3 for one turn across JSON + side files. */
  correlationId: string;
  suiteId: string;
  caseId: string;
  at: string;
  callIndex: number | null;
  model: string | null;
  temperature: number | null;
  cp1: {
    status: "captured" | "missing";
    message: string;
    liveFactsSha256: string | null;
    liveFactsChars: number;
    instructionsSha256: string | null;
    instructionsChars: number;
    factBlockHeaders: string[];
    helpMemory: string[];
    artifacts: {
      liveFacts: string | null;
      instructions: string | null;
    };
  };
  cp2: {
    status: "captured" | "missing";
    rawReplySha256: string | null;
    rawReplyChars: number;
    metaSummary: LiveMetaActionSummary;
    artifacts: { rawReply: string | null };
  };
  cp3: {
    status: "captured" | "missing";
    finalReplySha256: string | null;
    finalReplyChars: number;
    spokenPreview: string;
    metaSummary: LiveMetaActionSummary;
    /** Caller-supplied applied / DB outcome — never invent. */
    applied: Record<string, unknown> | null;
    artifacts: { finalReply: string | null };
  };
};

export type BuildLiveTurnCheckpointsInput = {
  suiteId: string;
  caseId: string;
  /** Last (or selected) recorded LLM call for this turn. */
  recorded: RecordedLlmCall | null | undefined;
  /** Final engine reply after PIE/Backend (sendChatMessage result). */
  finalReply: string;
  /** Optional DB / delivery facts the suite already measured. */
  applied?: Record<string, unknown> | null;
  /** Stable id when suite already has one; else generated. */
  correlationId?: string;
  spokenPreviewMaxChars?: number;
};

/**
 * Build correlatable CP1–CP3 from the existing LLM recorder + final reply.
 * Deterministic given inputs — does not call the model or DB.
 * Artifact paths are filled by {@link writeLiveCheckpointArtifacts}.
 */
export function buildLiveTurnCheckpoints(
  input: BuildLiveTurnCheckpointsInput,
): LiveTurnCheckpointBundle {
  const recorded = input.recorded ?? null;
  const liveFacts = recorded?.liveFacts ?? "";
  const instructions = recorded?.instructions ?? "";
  const rawReply = recorded?.rawReply ?? "";
  const finalReply = input.finalReply ?? "";
  const spoken = privacySafePreview(
    spokenAll(finalReply),
    input.spokenPreviewMaxChars ?? 400,
  );
  const cp1Ok = Boolean(recorded && liveFacts.length > 0);
  const cp2Ok = Boolean(recorded && rawReply.length > 0);
  const cp3Ok = finalReply.length > 0;
  return {
    correlationId: input.correlationId ?? randomUUID(),
    suiteId: input.suiteId,
    caseId: input.caseId,
    at: recorded?.at ?? new Date().toISOString(),
    callIndex: recorded?.callIndex ?? null,
    model: recorded?.model ?? null,
    temperature: recorded?.temperature ?? null,
    cp1: {
      status: cp1Ok ? "captured" : "missing",
      message: privacySafePreview(recorded?.message ?? "", 200),
      liveFactsSha256: liveFacts ? sha256Hex(liveFacts) : null,
      liveFactsChars: liveFacts.length,
      instructionsSha256: instructions ? sha256Hex(instructions) : null,
      instructionsChars: instructions.length,
      factBlockHeaders: liveFactBlockHeaders(liveFacts),
      helpMemory: helpMemoryLines(liveFacts),
      artifacts: { liveFacts: null, instructions: null },
    },
    cp2: {
      status: cp2Ok ? "captured" : "missing",
      rawReplySha256: rawReply ? sha256Hex(rawReply) : null,
      rawReplyChars: rawReply.length,
      metaSummary: summarizeReplyMetadata(rawReply),
      artifacts: { rawReply: null },
    },
    cp3: {
      status: cp3Ok ? "captured" : "missing",
      finalReplySha256: finalReply ? sha256Hex(finalReply) : null,
      finalReplyChars: finalReply.length,
      spokenPreview: spoken,
      metaSummary: summarizeReplyMetadata(finalReply),
      applied: input.applied ?? null,
      artifacts: { finalReply: null },
    },
  };
}

export type WriteLiveCheckpointArtifactsInput = {
  /** Absolute directory, typically `backend/scripts`. */
  dir: string;
  /** File stem prefix, e.g. `.tmp-shopping-intent-persist-cp`. */
  filePrefix: string;
  bundle: LiveTurnCheckpointBundle;
  recorded: RecordedLlmCall | null | undefined;
  finalReply: string;
  /** Repo-relative paths in the returned bundle (cwd-relative preferred). */
  cwd?: string;
};

/**
 * Persist exact CP1–CP2 blobs (+ final reply) beside the suite JSON report.
 * Returns the same bundle with relative artifact paths filled in.
 */
export function writeLiveCheckpointArtifacts(
  input: WriteLiveCheckpointArtifactsInput,
): LiveTurnCheckpointBundle {
  const cwd = input.cwd ?? process.cwd();
  const stem = `${input.filePrefix}-${input.bundle.caseId}-${input.bundle.correlationId.slice(0, 8)}`;
  mkdirSync(input.dir, { recursive: true });

  const rel = (abs: string) => {
    try {
      return relative(cwd, abs).replace(/\\/g, "/");
    } catch {
      return abs;
    }
  };

  const out = structuredClone(input.bundle) as LiveTurnCheckpointBundle;
  const liveFacts = input.recorded?.liveFacts ?? "";
  const instructions = input.recorded?.instructions ?? "";
  const rawReply = input.recorded?.rawReply ?? "";
  const finalReply = input.finalReply ?? "";

  if (liveFacts) {
    const abs = resolve(input.dir, `${stem}-cp1-livefacts.txt`);
    writeFileSync(abs, liveFacts, "utf8");
    out.cp1.artifacts.liveFacts = rel(abs);
  }
  if (instructions) {
    const abs = resolve(input.dir, `${stem}-cp1-instructions.txt`);
    writeFileSync(abs, instructions, "utf8");
    out.cp1.artifacts.instructions = rel(abs);
  }
  if (rawReply) {
    const abs = resolve(input.dir, `${stem}-cp2-raw-reply.txt`);
    writeFileSync(abs, rawReply, "utf8");
    out.cp2.artifacts.rawReply = rel(abs);
  }
  if (finalReply) {
    const abs = resolve(input.dir, `${stem}-cp3-final-reply.txt`);
    writeFileSync(abs, finalReply, "utf8");
    out.cp3.artifacts.finalReply = rel(abs);
  }
  return out;
}

/**
 * One-shot: build CP1–CP3 + write side artifacts. Safe for suite afterAll/report rows.
 */
export function captureLiveTurnCheckpoints(input: {
  suiteId: string;
  caseId: string;
  recorded: RecordedLlmCall | null | undefined;
  finalReply: string;
  applied?: Record<string, unknown> | null;
  artifactsDir: string;
  filePrefix: string;
  correlationId?: string;
}): LiveTurnCheckpointBundle {
  const bundle = buildLiveTurnCheckpoints({
    suiteId: input.suiteId,
    caseId: input.caseId,
    recorded: input.recorded,
    finalReply: input.finalReply,
    applied: input.applied,
    correlationId: input.correlationId,
  });
  return writeLiveCheckpointArtifacts({
    dir: input.artifactsDir,
    filePrefix: input.filePrefix,
    bundle,
    recorded: input.recorded,
    finalReply: input.finalReply,
  });
}

/**
 * Select Lucy's main conversational call (never tip/composer aux), then capture
 * correlatable CP1–CP3. Fail-closed: no main → checkpoints null (do not fall
 * back to calls[0] / at(-1)).
 *
 * CP1 scope remains PARTIAL: this-turn liveFacts + instructions + utterance
 * only — not full Responses wire / history / images.
 */
export function captureMainLiveTurnCheckpoints(input: {
  suiteId: string;
  caseId: string;
  /** Full recorder, or a turn-scoped slice already filtered by the suite. */
  calls: readonly RecordedLlmCall[];
  utterance: string;
  finalReply: string;
  applied?: Record<string, unknown> | null;
  artifactsDir: string;
  filePrefix: string;
  correlationId?: string;
}): {
  main: RecordedLlmCall | null;
  checkpoints: LiveTurnCheckpointBundle | null;
  selectionDiagnostic: string | null;
  auxiliaryCalls: ReturnType<typeof summarizeAuxiliaryLlmCalls>;
} {
  const main = selectMainConversationalLlmCall(input.calls, {
    utterance: input.utterance,
  });
  const auxiliaryCalls = summarizeAuxiliaryLlmCalls(
    listAuxiliaryLlmCalls(input.calls, main),
  );
  if (!main) {
    return {
      main: null,
      checkpoints: null,
      selectionDiagnostic: mainConversationalLlmCallDiagnostic(input.calls, {
        utterance: input.utterance,
      }),
      auxiliaryCalls,
    };
  }
  const checkpoints = captureLiveTurnCheckpoints({
    suiteId: input.suiteId,
    caseId: input.caseId,
    recorded: main,
    finalReply: input.finalReply,
    applied: {
      ...(input.applied ?? {}),
      mainCallIndex: main.callIndex,
      auxiliaryCallCount: auxiliaryCalls.length,
      /** CP1 PARTIAL: this-turn liveFacts+instructions+utterance only. */
      cp1Scope: "partial_this_turn_liveFacts_instructions_utterance",
    },
    artifactsDir: input.artifactsDir,
    filePrefix: input.filePrefix,
    correlationId: input.correlationId,
  });
  return {
    main,
    checkpoints,
    selectionDiagnostic: null,
    auxiliaryCalls,
  };
}

/** Assert standardized CP1–CP3 captured on the same correlatable main call. */
export function expectLiveTurnCheckpointsCaptured(
  checkpoints: LiveTurnCheckpointBundle | null | undefined,
  label: string,
): asserts checkpoints is LiveTurnCheckpointBundle {
  expect(
    checkpoints,
    `${label}: CP1–CP3 bundle missing (main conversational call fail-closed?)`,
  ).toBeTruthy();
  expect(
    checkpoints!.cp1.status === "captured" &&
      checkpoints!.cp2.status === "captured" &&
      checkpoints!.cp3.status === "captured",
    `${label}: CP1–CP3 must be captured on Live turns (PARTIAL CP1: this-turn liveFacts+instructions+utterance)`,
  ).toBe(true);
  expect(
    checkpoints!.callIndex,
    `${label}: callIndex must identify the main conversational LLM call`,
  ).not.toBeNull();
  expect(
    checkpoints!.correlationId.length,
    `${label}: correlationId must tie CP1–CP3`,
  ).toBeGreaterThan(0);
}

export async function assertEvalDbAndGtfsUntouched(): Promise<string> {
  assertApprovedEvalDatabaseUrl(process.env.DATABASE_URL);
  expect(process.env.WORKEE_EVAL_ENV_LOCKED).toBe("1");
  expect(process.env.WORKEE_DISABLE_WHATSAPP_OUTBOUND).toBe("1");
  expect(process.env.WORKEE_DISABLE_REMINDER_FIRE).toBe("1");
  const dbUrl = process.env.DATABASE_URL!;
  const u = new URL(dbUrl);
  expect(u.hostname).toBe("127.0.0.1");
  expect(u.port).toBe("5436");
  expect(evalDatabaseNameFromUrl(dbUrl)).toBe("workee_test");
  const activeId = await getActiveGenerationId(prisma);
  expect(activeId).toBe(EXPECTED_GTFS_GENERATION_ID);
  return activeId!;
}

export type HostProbe = { host: string; path: string; method: string };

/** Spy real fetch; record host/path only (never headers). */
export function installRealFetchHostProbe(allowedHosts?: string[]): {
  probes: HostProbe[];
  restore: () => void;
} {
  const probes: HostProbe[] = [];
  const realFetch = globalThis.fetch.bind(globalThis);
  const allow = allowedHosts ? new Set(allowedHosts) : null;
  const spy = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    let host = "";
    let path = "";
    try {
      const u = new URL(url);
      host = u.host;
      path = u.pathname;
    } catch {
      host = "(unparseable)";
    }
    if (!allow || allow.has(host)) {
      probes.push({
        host,
        path,
        method: String(init?.method ?? "GET").toUpperCase(),
      });
    }
    return realFetch(input, init);
  });
  vi.stubGlobal("fetch", spy);
  return {
    probes,
    restore() {
      vi.unstubAllGlobals();
    },
  };
}
