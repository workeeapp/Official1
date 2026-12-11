/**
 * LLM spend circuit breaker.
 *
 * Every OpenAI client in the backend is built with `guardedOpenAiFetch`, so
 * every HTTP request to OpenAI passes this gate BEFORE it leaves the process.
 * Billable requests are counted in rolling windows; when a window overflows
 * the gate trips and further requests are refused locally (no network, no
 * cost) with `LlmSpendBlockedError`.
 *
 * Levels (defaults; override via env):
 *  - one reminder/watch   > LLM_GUARD_REMINDER_MAX_CALLS_PER_HOUR (40)
 *      → that reminder's calls blocked + reminder paused (status=paused)
 *  - all background work  > LLM_GUARD_BACKGROUND_MAX_CALLS_PER_HOUR (400)
 *      → every reminder-scoped call blocked; chat keeps working
 *  - everything           > LLM_GUARD_MAX_CALLS_PER_DAY (3000)
 *      → every OpenAI call blocked, chat included
 *
 * Trips latch until the process restarts (`resetLlmSpendGuard` in tests).
 * Counters are in memory: a restart re-arms the full budget, so a runaway
 * loop costs at most one window's budget per restart before it trips again.
 * Incident 2026-12-10: one web_monitor watch re-armed every ~2 s for days
 * (~18K paid web searches/day) and nothing noticed.
 */
import { AsyncLocalStorage } from "node:async_hooks";
import { getEnv } from "../config/env.js";
import { prisma } from "../database/prisma.js";
import { recordWhatsAppEvent } from "./whatsapp-log.js";

export const LLM_GUARD_DEFAULT_REMINDER_MAX_PER_HOUR = 40;
export const LLM_GUARD_DEFAULT_BACKGROUND_MAX_PER_HOUR = 400;
export const LLM_GUARD_DEFAULT_MAX_PER_DAY = 3000;

const HOUR_MS = 60 * 60_000;
const DAY_MS = 24 * HOUR_MS;

export type LlmSpendTripLevel = "reminder" | "background" | "global";

export class LlmSpendBlockedError extends Error {
  readonly level: LlmSpendTripLevel;
  constructor(level: LlmSpendTripLevel, detail: string) {
    super(`LLM spend guard blocked call (${level}): ${detail}`);
    this.name = "LlmSpendBlockedError";
    this.level = level;
  }
}

/**
 * True for a guard block, including when the OpenAI SDK wrapped it (it
 * surfaces a fetch throw as APIConnectionError with `cause` = our error).
 */
export function isLlmSpendBlocked(error: unknown): boolean {
  let cur: unknown = error;
  for (let depth = 0; depth < 4 && cur; depth += 1) {
    if (cur instanceof LlmSpendBlockedError) return true;
    cur = (cur as { cause?: unknown }).cause;
  }
  return false;
}

export type LlmSpendTripEvent = {
  level: LlmSpendTripLevel;
  /** Set for level "reminder". */
  reminderId?: string;
  /** Calls counted in the window that overflowed. */
  calls: number;
  limit: number;
  windowMs: number;
  /** True when a latched trip is hit again (re-assert the pause). */
  repeat: boolean;
};

/** `reminderId` "" = inside a batch, before its first row (unattributed). */
type Scope = { reminderId: string };
const scopeStore = new AsyncLocalStorage<Scope>();

export function runInLlmSpendReminderScope<T>(
  reminderId: string,
  fn: () => Promise<T>,
): Promise<T> {
  return scopeStore.run({ reminderId }, fn);
}

/**
 * Run a sequential batch of reminder fires in an isolated scope; call
 * `enterReminder(id)` at the top of each row so every OpenAI call made while
 * firing it (compose, web search, extraction…) is attributed to that row.
 * `run` (not `enterWith`) keeps the scope from leaking into the caller even
 * when the batch starts synchronously.
 */
export function runInLlmSpendBatchScope<T>(
  fn: (enterReminder: (reminderId: string) => void) => Promise<T>,
): Promise<T> {
  const holder: Scope = { reminderId: "" };
  return scopeStore.run(holder, () =>
    fn((reminderId) => {
      holder.reminderId = reminderId;
    }),
  );
}

function currentScope(): Scope | undefined {
  const store = scopeStore.getStore();
  return store && store.reminderId ? store : undefined;
}

const allCalls: number[] = [];
const backgroundCalls: number[] = [];
const reminderCalls = new Map<string, number[]>();
const trippedReminders = new Set<string>();
let backgroundTripped = false;
let globalTripped = false;

function limits(): {
  reminderPerHour: number;
  backgroundPerHour: number;
  perDay: number;
} {
  let env: Record<string, unknown> = {};
  try {
    env = getEnv() as unknown as Record<string, unknown>;
  } catch {
    // env unavailable (isolated tests) → defaults
  }
  const num = (key: string, fallback: number): number => {
    const value = Number(env[key] ?? process.env[key]);
    return Number.isFinite(value) && value > 0 ? Math.floor(value) : fallback;
  };
  return {
    reminderPerHour: num(
      "LLM_GUARD_REMINDER_MAX_CALLS_PER_HOUR",
      LLM_GUARD_DEFAULT_REMINDER_MAX_PER_HOUR,
    ),
    backgroundPerHour: num(
      "LLM_GUARD_BACKGROUND_MAX_CALLS_PER_HOUR",
      LLM_GUARD_DEFAULT_BACKGROUND_MAX_PER_HOUR,
    ),
    perDay: num("LLM_GUARD_MAX_CALLS_PER_DAY", LLM_GUARD_DEFAULT_MAX_PER_DAY),
  };
}

function prune(times: number[], cutoff: number): void {
  while (times.length > 0 && times[0]! <= cutoff) {
    times.shift();
  }
}

async function defaultTripHandler(event: LlmSpendTripEvent): Promise<void> {
  const where =
    event.level === "reminder" ? ` reminder=${event.reminderId}` : "";
  if (!event.repeat) {
    console.error(
      `[llm-spend-guard] TRIP level=${event.level}${where} calls=${event.calls} limit=${event.limit}/${event.windowMs / 60_000}min — calls blocked`,
    );
    recordWhatsAppEvent(
      "llm_spend_trip",
      `level=${event.level}${where} calls=${event.calls} limit=${event.limit}`,
    );
  }
  if (event.level === "reminder" && event.reminderId) {
    // Pause only an ACTIVE row (never resurrect cancelled/done). Re-asserted on
    // every blocked repeat, because an in-flight fire may settle it back.
    await prisma.reminder.updateMany({
      where: { id: event.reminderId, status: "active" },
      data: { status: "paused" },
    });
  }
  if (!event.repeat) {
    await sendTripAlert(event);
  }
}

/** Best-effort WhatsApp alert to LLM_GUARD_ALERT_PHONE (unset → log only). */
async function sendTripAlert(event: LlmSpendTripEvent): Promise<void> {
  const phone = String(
    (process.env.LLM_GUARD_ALERT_PHONE ?? "").trim(),
  );
  if (!phone) return;
  const scope =
    event.level === "reminder"
      ? `תזכורת/מעקב ${event.reminderId} הושהה`
      : event.level === "background"
        ? "כל עבודת הרקע (מעקבים ותזכורות) נחסמה"
        : "כל הקריאות ל-OpenAI נחסמו, כולל צ'אט";
  const text = `⚠️ מנגנון ההגנה על הוצאות LLM הופעל: ${event.calls} קריאות (סף ${event.limit}). ${scope}. החסימה נשארת עד הפעלה מחדש של ה-API.`;
  try {
    const { sendWhatsAppText } = await import("./whatsapp-send.js");
    await sendWhatsAppText(phone, text);
  } catch {
    // alert is best effort; the block itself already happened
  }
}

let tripHandler: (event: LlmSpendTripEvent) => Promise<void> =
  defaultTripHandler;

export function setLlmSpendTripHandlerForTests(
  handler: ((event: LlmSpendTripEvent) => Promise<void>) | null,
): void {
  tripHandler = handler ?? defaultTripHandler;
}

function fireTrip(event: LlmSpendTripEvent): void {
  void tripHandler(event).catch((error) => {
    console.error(
      "[llm-spend-guard] trip handler failed",
      error instanceof Error ? error.message : "unknown",
    );
  });
}

/**
 * Gate one outgoing OpenAI request. Throws `LlmSpendBlockedError` (before any
 * network I/O) when a limit is exceeded; otherwise counts it.
 * Non-billable requests (conversation bookkeeping, listing) pass uncounted.
 */
export function admitLlmCall(input: {
  billable: boolean;
  nowMs?: number;
}): void {
  if (!input.billable) return;
  const now = input.nowMs ?? Date.now();
  const scope = currentScope();
  const lim = limits();

  if (globalTripped) {
    throw new LlmSpendBlockedError("global", "daily call limit reached");
  }
  if (scope && trippedReminders.has(scope.reminderId)) {
    fireTrip({
      level: "reminder",
      reminderId: scope.reminderId,
      calls: reminderCalls.get(scope.reminderId)?.length ?? 0,
      limit: lim.reminderPerHour,
      windowMs: HOUR_MS,
      repeat: true,
    });
    throw new LlmSpendBlockedError(
      "reminder",
      `reminder ${scope.reminderId} exceeded its hourly limit`,
    );
  }
  if (scope && backgroundTripped) {
    throw new LlmSpendBlockedError("background", "background hourly limit reached");
  }

  prune(allCalls, now - DAY_MS);
  if (allCalls.length >= lim.perDay) {
    globalTripped = true;
    fireTrip({
      level: "global",
      calls: allCalls.length,
      limit: lim.perDay,
      windowMs: DAY_MS,
      repeat: false,
    });
    throw new LlmSpendBlockedError("global", "daily call limit reached");
  }

  if (scope) {
    prune(backgroundCalls, now - HOUR_MS);
    if (backgroundCalls.length >= lim.backgroundPerHour) {
      backgroundTripped = true;
      fireTrip({
        level: "background",
        calls: backgroundCalls.length,
        limit: lim.backgroundPerHour,
        windowMs: HOUR_MS,
        repeat: false,
      });
      throw new LlmSpendBlockedError(
        "background",
        "background hourly limit reached",
      );
    }
    let mine = reminderCalls.get(scope.reminderId);
    if (!mine) {
      mine = [];
      reminderCalls.set(scope.reminderId, mine);
    }
    prune(mine, now - HOUR_MS);
    if (mine.length >= lim.reminderPerHour) {
      trippedReminders.add(scope.reminderId);
      fireTrip({
        level: "reminder",
        reminderId: scope.reminderId,
        calls: mine.length,
        limit: lim.reminderPerHour,
        windowMs: HOUR_MS,
        repeat: false,
      });
      throw new LlmSpendBlockedError(
        "reminder",
        `reminder ${scope.reminderId} exceeded its hourly limit`,
      );
    }
    mine.push(now);
    backgroundCalls.push(now);
    if (reminderCalls.size > 5000) {
      for (const [id, times] of reminderCalls) {
        if (times.length === 0) reminderCalls.delete(id);
      }
    }
  }
  allCalls.push(now);
}

/** Billable = model work (responses, completions, images, audio, embeddings). */
export function isBillableOpenAiRequest(
  url: string,
  method: string | undefined,
): boolean {
  if ((method ?? "GET").toUpperCase() !== "POST") return false;
  let path = url;
  try {
    path = new URL(url).pathname;
  } catch {
    // relative / odd input → match on the raw string
  }
  return /\/(responses|chat\/completions|completions|images\/[a-z]+|audio\/[a-z]+|embeddings)\/?$/.test(
    path,
  );
}

function requestUrl(input: Parameters<typeof fetch>[0]): string {
  if (typeof input === "string") return input;
  if (input instanceof URL) return input.toString();
  return input.url;
}

function requestMethod(
  input: Parameters<typeof fetch>[0],
  init: Parameters<typeof fetch>[1],
): string | undefined {
  if (init?.method) return init.method;
  if (typeof input === "object" && !(input instanceof URL)) return input.method;
  return undefined;
}

/** The `fetch` option for every OpenAI client: gate first, then the real request. */
export const guardedOpenAiFetch: typeof fetch = async (input, init) => {
  admitLlmCall({
    billable: isBillableOpenAiRequest(
      requestUrl(input),
      requestMethod(input, init),
    ),
  });
  return fetch(input, init);
};

export function llmSpendGuardSnapshot(): {
  callsLastDay: number;
  backgroundCallsLastHour: number;
  trippedReminders: string[];
  backgroundTripped: boolean;
  globalTripped: boolean;
} {
  const now = Date.now();
  prune(allCalls, now - DAY_MS);
  prune(backgroundCalls, now - HOUR_MS);
  return {
    callsLastDay: allCalls.length,
    backgroundCallsLastHour: backgroundCalls.length,
    trippedReminders: [...trippedReminders],
    backgroundTripped,
    globalTripped,
  };
}

export function resetLlmSpendGuard(): void {
  allCalls.length = 0;
  backgroundCalls.length = 0;
  reminderCalls.clear();
  trippedReminders.clear();
  backgroundTripped = false;
  globalTripped = false;
}
