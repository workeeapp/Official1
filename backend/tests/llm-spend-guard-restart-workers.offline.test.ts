/**
 * Spend protection across process restarts and multiple workers.
 * Each "process" is a fresh module instance (vi.resetModules) of the real
 * guard + reminder-fire code; only the DB (Reminders rows) is a shared
 * in-memory stand-in, exactly as two API processes share Postgres.
 *
 * What must hold: a watch the guard paused stays stopped in every process and
 * after any restart (the pause is in the DB; in-memory counters are not), and
 * two workers never poll the same watch twice inside the minimum interval.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type Row = { id: string; status: string; fireAt: Date; [k: string]: unknown };
const { store } = vi.hoisted(() => ({ store: new Map<string, Row>() }));

vi.mock("../src/database/prisma.js", () => ({
  prisma: {
    reminder: {
      updateMany: vi.fn(async ({ where, data }: { where: Record<string, unknown>; data: object }) => {
        // Single-statement compare-and-set, as Postgres executes UPDATE … WHERE.
        let count = 0;
        for (const row of store.values()) {
          const lte = (where.fireAt as { lte?: Date } | undefined)?.lte;
          if (where.id !== row.id || where.status !== row.status) continue;
          if (lte && row.fireAt.getTime() > lte.getTime()) continue;
          Object.assign(row, data);
          count += 1;
        }
        return { count };
      }),
    },
  },
}));
vi.mock("../src/services/whatsapp-log.js", () => ({ recordWhatsAppEvent: vi.fn() }));
vi.mock("../src/config/env.js", () => ({ getEnv: () => ({ NODE_ENV: "test" }) }));
vi.mock("../src/services/audit.service.js", () => ({ recordAuditEvent: vi.fn() }));

const now = new Date("2026-12-10T10:00:00.000Z");
const watch = { type: "web_monitor", intent: "alert me when the portal opens", canonicalQuery: "portal opening", objectives: [{ id: "o", kind: "discover_new" }] };

/** Boot one API process: fresh guard counters, fresh scheduler module. */
async function bootProcess() {
  vi.resetModules();
  const guard = await import("../src/services/llm-spend-guard.js");
  const fire = await import("../src/services/reminder-fire.js");
  const sched = await import("../src/services/uwm-schedule.js");
  return { guard, fire, floor: sched.UWM_MIN_POLL_INTERVAL_MS };
}

const flush = () => new Promise((r) => setTimeout(r, 0));

beforeEach(() => {
  store.clear();
  store.set("w", { id: "w", status: "active", fireAt: now, composeCondition: watch });
  process.env.LLM_GUARD_REMINDER_MAX_CALLS_PER_HOUR = "3";
});
afterEach(() => {
  delete process.env.LLM_GUARD_REMINDER_MAX_CALLS_PER_HOUR;
});

describe("restart", () => {
  it("watch tripped in process A stays stopped after a restart (fresh counters)", async () => {
    const A = await bootProcess();
    await A.guard.runInLlmSpendReminderScope("w", async () => {
      for (let i = 0; i < 3; i++) A.guard.admitLlmCall({ billable: true, nowMs: now.getTime() });
      expect(() => A.guard.admitLlmCall({ billable: true, nowMs: now.getTime() })).toThrow();
    });
    await flush();
    expect(store.get("w")!.status).toBe("paused");

    // Restart: in-memory trip and counters are gone …
    const B = await bootProcess();
    expect(B.guard.llmSpendGuardSnapshot().trippedReminders ?? []).toHaveLength(0);
    // … but the row is paused in the DB, so no process will ever claim/poll it.
    for (const later of [0, 1, 24]) {
      const t = new Date(now.getTime() + later * 3_600_000);
      store.get("w")!.fireAt = t;
      expect(await B.fire.claimDueReminder("w", t, B.floor)).toBe(false);
    }
    expect(store.get("w")!.status).toBe("paused");
  });
});

describe("multiple workers", () => {
  it("two workers racing on one due watch → exactly one polls; neither again inside the floor", async () => {
    const A = await bootProcess();
    const B = await bootProcess();
    const results = await Promise.all([
      A.fire.claimDueReminder("w", now, A.floor),
      B.fire.claimDueReminder("w", now, B.floor),
    ]);
    expect(results.filter(Boolean)).toHaveLength(1);
    // Winner's poll throws (no settle). Neither worker can re-poll before the floor.
    const early = new Date(now.getTime() + A.floor - 1_000);
    expect(await A.fire.claimDueReminder("w", early, A.floor)).toBe(false);
    expect(await B.fire.claimDueReminder("w", early, B.floor)).toBe(false);
  });

  it("trip in worker A stops the watch for worker B (B's counters never saw it)", async () => {
    const A = await bootProcess();
    const B = await bootProcess();
    await A.guard.runInLlmSpendReminderScope("w", async () => {
      for (let i = 0; i < 3; i++) A.guard.admitLlmCall({ billable: true, nowMs: now.getTime() });
      expect(() => A.guard.admitLlmCall({ billable: true, nowMs: now.getTime() })).toThrow();
    });
    await flush();
    expect(await B.fire.claimDueReminder("w", now, B.floor)).toBe(false);
    expect(store.get("w")!.status).toBe("paused");
  });

  it("a split runaway (calls spread over 2 workers) is still bounded: each trips at its own limit", async () => {
    const A = await bootProcess();
    const B = await bootProcess();
    let allowed = 0;
    for (const P of [A, B]) {
      await P.guard.runInLlmSpendReminderScope("w", async () => {
        for (let i = 0; i < 10; i++) {
          try {
            P.guard.admitLlmCall({ billable: true, nowMs: now.getTime() });
            allowed += 1;
          } catch {
            /* blocked */
          }
        }
      });
    }
    // Per-process counters: worst case N × limit before the shared pause lands.
    expect(allowed).toBe(2 * 3);
    await flush();
    expect(store.get("w")!.status).toBe("paused");
  });
});
