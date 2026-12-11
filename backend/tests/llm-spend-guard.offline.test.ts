/**
 * LLM spend circuit breaker — limits, latching, scope attribution, the
 * fetch-level gate, and the reminder auto-pause. Domain-agnostic: any
 * reminder / watch / background source, not one specific watch.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const updateMany = vi.fn(async () => ({ count: 1 }));
vi.mock("../src/database/prisma.js", () => ({
  prisma: { reminder: { updateMany: (...a: unknown[]) => updateMany(...a) } },
}));
vi.mock("../src/services/whatsapp-log.js", () => ({ recordWhatsAppEvent: vi.fn() }));
vi.mock("../src/config/env.js", () => ({ getEnv: () => ({ NODE_ENV: "test" }) }));

import {
  LLM_GUARD_DEFAULT_BACKGROUND_MAX_PER_HOUR,
  LLM_GUARD_DEFAULT_MAX_PER_DAY,
  LLM_GUARD_DEFAULT_REMINDER_MAX_PER_HOUR,
  LlmSpendBlockedError,
  admitLlmCall,
  runInLlmSpendBatchScope,
  guardedOpenAiFetch,
  isBillableOpenAiRequest,
  isLlmSpendBlocked,
  llmSpendGuardSnapshot,
  resetLlmSpendGuard,
  runInLlmSpendReminderScope,
  setLlmSpendTripHandlerForTests,
  type LlmSpendTripEvent,
} from "../src/services/llm-spend-guard.js";

const T0 = Date.parse("2026-12-10T10:00:00.000Z");
let trips: LlmSpendTripEvent[];

function admitIn(reminderId: string | null, nowMs: number): Promise<void> {
  const call = async () => admitLlmCall({ billable: true, nowMs });
  return reminderId ? runInLlmSpendReminderScope(reminderId, call) : call();
}

async function blockedLevel(p: Promise<void>): Promise<string | null> {
  try {
    await p;
    return null;
  } catch (error) {
    expect(error).toBeInstanceOf(LlmSpendBlockedError);
    return (error as LlmSpendBlockedError).level;
  }
}

beforeEach(() => {
  resetLlmSpendGuard();
  trips = [];
  updateMany.mockClear();
  setLlmSpendTripHandlerForTests(async (e) => {
    trips.push(e);
  });
});

afterEach(() => {
  setLlmSpendTripHandlerForTests(null);
  resetLlmSpendGuard();
  vi.unstubAllGlobals();
  for (const k of [
    "LLM_GUARD_REMINDER_MAX_CALLS_PER_HOUR",
    "LLM_GUARD_BACKGROUND_MAX_CALLS_PER_HOUR",
    "LLM_GUARD_MAX_CALLS_PER_DAY",
  ]) {
    delete process.env[k];
  }
});

describe("per-reminder limit", () => {
  it("a runaway reminder is cut off at the hourly limit and latches", async () => {
    const limit = LLM_GUARD_DEFAULT_REMINDER_MAX_PER_HOUR;
    for (let i = 0; i < limit; i += 1) {
      expect(await blockedLevel(admitIn("r-loop", T0 + i * 2_000))).toBeNull();
    }
    // incident shape: one poll every ~2 s
    expect(await blockedLevel(admitIn("r-loop", T0 + limit * 2_000))).toBe("reminder");
    expect(trips).toHaveLength(1);
    expect(trips[0]).toMatchObject({ level: "reminder", reminderId: "r-loop", repeat: false });
    // latched: even after the hour window empties it stays blocked
    expect(await blockedLevel(admitIn("r-loop", T0 + 3 * 60 * 60_000))).toBe("reminder");
    expect(trips.at(-1)).toMatchObject({ repeat: true });
    expect(llmSpendGuardSnapshot().trippedReminders).toEqual(["r-loop"]);
  });

  it("other reminders and chat keep working after one reminder trips", async () => {
    const limit = LLM_GUARD_DEFAULT_REMINDER_MAX_PER_HOUR;
    for (let i = 0; i <= limit; i += 1) {
      await blockedLevel(admitIn("r-loop", T0 + i));
    }
    expect(await blockedLevel(admitIn("r-healthy", T0 + 10_000))).toBeNull();
    expect(await blockedLevel(admitIn(null, T0 + 10_000))).toBeNull();
  });

  it("a healthy watch (2 polls/hour × 3 calls for a day) never trips", async () => {
    for (let h = 0; h < 24; h += 1) {
      for (let k = 0; k < 6; k += 1) {
        expect(
          await blockedLevel(admitIn("r-ok", T0 + h * 60 * 60_000 + k * 60_000)),
        ).toBeNull();
      }
    }
    expect(trips).toHaveLength(0);
  });

  it("calls older than an hour leave the window (no trip on spread-out use)", async () => {
    const limit = LLM_GUARD_DEFAULT_REMINDER_MAX_PER_HOUR;
    for (let i = 0; i < limit * 3; i += 1) {
      // one call every 2 minutes → 30/hour < 40
      expect(await blockedLevel(admitIn("r-steady", T0 + i * 2 * 60_000))).toBeNull();
    }
  });

  it("limit is configurable via env", async () => {
    process.env.LLM_GUARD_REMINDER_MAX_CALLS_PER_HOUR = "3";
    for (let i = 0; i < 3; i += 1) {
      expect(await blockedLevel(admitIn("r-env", T0 + i))).toBeNull();
    }
    expect(await blockedLevel(admitIn("r-env", T0 + 3))).toBe("reminder");
  });
});

describe("background and global limits", () => {
  it("many reminders together trip the background limit; chat still works", async () => {
    process.env.LLM_GUARD_REMINDER_MAX_CALLS_PER_HOUR = "1000";
    const limit = LLM_GUARD_DEFAULT_BACKGROUND_MAX_PER_HOUR;
    for (let i = 0; i < limit; i += 1) {
      expect(await blockedLevel(admitIn(`r-${i % 50}`, T0 + i))).toBeNull();
    }
    expect(await blockedLevel(admitIn("r-new", T0 + limit))).toBe("background");
    expect(trips.at(-1)).toMatchObject({ level: "background" });
    expect(await blockedLevel(admitIn(null, T0 + limit + 1))).toBeNull();
    // latched for background
    expect(await blockedLevel(admitIn("r-x", T0 + 5 * 60 * 60_000))).toBe("background");
  });

  it("daily total trips everything, chat included", async () => {
    process.env.LLM_GUARD_MAX_CALLS_PER_DAY = "5";
    for (let i = 0; i < 5; i += 1) {
      expect(await blockedLevel(admitIn(null, T0 + i))).toBeNull();
    }
    expect(await blockedLevel(admitIn(null, T0 + 5))).toBe("global");
    expect(await blockedLevel(admitIn("r-any", T0 + 6))).toBe("global");
    expect(trips.filter((t) => t.level === "global")).toHaveLength(1);
  });

  it("default daily limit is the documented value", () => {
    expect(LLM_GUARD_DEFAULT_MAX_PER_DAY).toBe(3000);
  });

  it("non-billable requests are never counted or blocked", async () => {
    process.env.LLM_GUARD_MAX_CALLS_PER_DAY = "1";
    admitLlmCall({ billable: true, nowMs: T0 });
    for (let i = 0; i < 10; i += 1) {
      expect(() => admitLlmCall({ billable: false, nowMs: T0 + i })).not.toThrow();
    }
  });
});

describe("fetch-level gate (what every OpenAI client uses)", () => {
  it("classifies billable OpenAI endpoints", () => {
    const b = "https://api.openai.com/v1";
    expect(isBillableOpenAiRequest(`${b}/responses`, "POST")).toBe(true);
    expect(isBillableOpenAiRequest(`${b}/chat/completions`, "POST")).toBe(true);
    expect(isBillableOpenAiRequest(`${b}/images/generations`, "POST")).toBe(true);
    expect(isBillableOpenAiRequest(`${b}/images/edits`, "POST")).toBe(true);
    expect(isBillableOpenAiRequest(`${b}/audio/transcriptions`, "POST")).toBe(true);
    expect(isBillableOpenAiRequest(`${b}/embeddings`, "POST")).toBe(true);
    expect(isBillableOpenAiRequest(`${b}/conversations`, "POST")).toBe(false);
    expect(isBillableOpenAiRequest(`${b}/conversations/c1/items`, "POST")).toBe(false);
    expect(isBillableOpenAiRequest(`${b}/conversations/c1/items`, "GET")).toBe(false);
    expect(isBillableOpenAiRequest(`${b}/responses/resp_1`, "GET")).toBe(false);
  });

  it("a blocked request never reaches the network", async () => {
    process.env.LLM_GUARD_REMINDER_MAX_CALLS_PER_HOUR = "2";
    const net = vi.fn(async () => new Response("{}", { status: 200 }));
    vi.stubGlobal("fetch", net);
    const call = () =>
      guardedOpenAiFetch("https://api.openai.com/v1/responses", { method: "POST" });
    await runInLlmSpendReminderScope("r-net", async () => {
      await call();
      await call();
      await expect(call()).rejects.toBeInstanceOf(LlmSpendBlockedError);
    });
    expect(net).toHaveBeenCalledTimes(2);
  });

  it("scope follows awaited calls (attribution to the right reminder)", async () => {
    process.env.LLM_GUARD_REMINDER_MAX_CALLS_PER_HOUR = "1";
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}")));
    const nested = async () => {
      await new Promise((r) => setTimeout(r, 1));
      return guardedOpenAiFetch("https://api.openai.com/v1/responses", { method: "POST" });
    };
    await runInLlmSpendReminderScope("r-a", nested);
    // r-b is a different reminder → its own budget
    await expect(runInLlmSpendReminderScope("r-b", nested)).resolves.toBeDefined();
    await expect(runInLlmSpendReminderScope("r-a", nested)).rejects.toBeInstanceOf(
      LlmSpendBlockedError,
    );
  });
});

describe("real OpenAI SDK client with the guarded fetch", () => {
  it("over the limit the SDK call fails as a guard block and the network is never hit", async () => {
    process.env.LLM_GUARD_REMINDER_MAX_CALLS_PER_HOUR = "1";
    const net = vi.fn(
      async () =>
        new Response(JSON.stringify({ id: "resp_1", output: [] }), {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
    );
    vi.stubGlobal("fetch", net);
    const { default: OpenAI } = await import("openai");
    const client = new OpenAI({ apiKey: "sk-test", fetch: guardedOpenAiFetch });
    let err: unknown;
    await runInLlmSpendReminderScope("r-sdk", async () => {
      await client.responses.create({ model: "m", input: "x" });
      try {
        await client.responses.create({ model: "m", input: "x" });
      } catch (error) {
        err = error;
      }
    });
    expect(isLlmSpendBlocked(err)).toBe(true);
    expect(net).toHaveBeenCalledTimes(1);
  });

  it("isLlmSpendBlocked is false for ordinary errors", () => {
    expect(isLlmSpendBlocked(new Error("429"))).toBe(false);
    expect(isLlmSpendBlocked(undefined)).toBe(false);
  });
});

describe("reminder scope wiring (fireDueReminders shape)", () => {
  it("batch scope attributes calls per row and never leaks to the caller", async () => {
    process.env.LLM_GUARD_REMINDER_MAX_CALLS_PER_HOUR = "2";
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}")));
    const hit = () =>
      guardedOpenAiFetch("https://api.openai.com/v1/responses", { method: "POST" });
    const outcomes: Record<string, string[]> = {};
    // fireReminderBatch shape: the loop starts SYNCHRONOUSLY (no await before
    // it) and is called from webhook / chat paths.
    const fireLoop = (ids: string[]) =>
      runInLlmSpendBatchScope(async (enterReminder) => {
      for (const id of ids) {
        enterReminder(id);
        await new Promise((r) => setTimeout(r, 1));
        for (let i = 0; i < 3; i += 1) {
          try {
            await hit();
            (outcomes[id] ??= []).push("ok");
          } catch {
            (outcomes[id] ??= []).push("blocked");
          }
        }
      }
      });
    // caller (e.g. a chat turn) keeps running alongside the batch
    const callerOutcomes: string[] = [];
    const caller = async () => {
      for (let i = 0; i < 3; i += 1) {
        await hit();
        callerOutcomes.push("ok");
      }
    };
    const batch = fireLoop(["r-1", "r-2"]);
    await caller();
    await batch;
    // each row has its own budget of 2
    expect(outcomes["r-1"]).toEqual(["ok", "ok", "blocked"]);
    expect(outcomes["r-2"]).toEqual(["ok", "ok", "blocked"]);
    // caller context is NOT inside any row's scope: unscoped calls pass
    expect(callerOutcomes).toEqual(["ok", "ok", "ok"]);
    await expect(hit()).resolves.toBeDefined();
  });

  it("calls before the first row of a batch are unattributed (no empty-id bucket)", async () => {
    process.env.LLM_GUARD_REMINDER_MAX_CALLS_PER_HOUR = "1";
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}")));
    const hit = () =>
      guardedOpenAiFetch("https://api.openai.com/v1/responses", { method: "POST" });
    await runInLlmSpendBatchScope(async () => {
      await hit();
      await hit();
    });
    expect(llmSpendGuardSnapshot().trippedReminders).toEqual([]);
  });
});

describe("no OpenAI client bypasses the guard", () => {
  it("every `new OpenAI(` in backend/src passes guardedOpenAiFetch", async () => {
    const { readdirSync, readFileSync, statSync } = await import("node:fs");
    const { join } = await import("node:path");
    const root = join(__dirname, "..", "src");
    const offenders: string[] = [];
    const walk = (dir: string) => {
      for (const name of readdirSync(dir)) {
        const p = join(dir, name);
        if (statSync(p).isDirectory()) {
          walk(p);
        } else if (p.endsWith(".ts")) {
          readFileSync(p, "utf8")
            .split(/\r?\n/)
            .forEach((line, i) => {
              if (/new OpenAI\(/.test(line) && !/guardedOpenAiFetch/.test(line)) {
                offenders.push(`${p.slice(root.length + 1)}:${i + 1}`);
              }
            });
        }
      }
    };
    walk(root);
    expect(offenders).toEqual([]);
  });
});

describe("default trip handler", () => {
  it("pauses only an ACTIVE reminder and re-asserts the pause on repeats", async () => {
    setLlmSpendTripHandlerForTests(null);
    process.env.LLM_GUARD_REMINDER_MAX_CALLS_PER_HOUR = "1";
    await blockedLevel(admitIn("r-p", T0));
    await blockedLevel(admitIn("r-p", T0 + 1));
    await blockedLevel(admitIn("r-p", T0 + 2));
    await new Promise((r) => setTimeout(r, 5));
    expect(updateMany).toHaveBeenCalledTimes(2);
    expect(updateMany).toHaveBeenCalledWith({
      where: { id: "r-p", status: "active" },
      data: { status: "paused" },
    });
  });
});
