/**
 * Shared helpers for non-destructive real-provider eval-db suites.
 * Never logs secrets. Does not wipe GTFS.
 *
 * Shared helpers for Act-first + G4 Soft Try personalization Live suites
 * (wireLucy / recording / Soft Try+tip readers / DB persist readers).
 */
import { randomUUID } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, vi } from "vitest";
import { parseLlmReply } from "@workee/shared";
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
 * Wrap the active LlmClient like P1.3 wrapRealLlm: forward createConversation,
 * createResponse, and appendAssistantMessage; record every model call in order.
 * Returns a restore() that clears the test override (does not restore a prior override).
 */
export function installRecordingLlm(recorder: LlmCallRecorder): () => void {
  const real = getLlmClient();
  const wrapped: LlmClient = {
    createConversation: () => real.createConversation(),
    async createResponse(input: LlmResponseInput): Promise<LlmTurn> {
      const turn = await real.createResponse(input);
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
    appendAssistantMessage: real.appendAssistantMessage
      ? async (conversationId, text) => {
          recorder.appendCalls.push({
            at: new Date().toISOString(),
            conversationId,
            text,
          });
          await real.appendAssistantMessage!(conversationId, text);
        }
      : undefined,
  };
  setLlmClientForTests(wrapped);
  return () => {
    setLlmClientForTests(null);
  };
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
