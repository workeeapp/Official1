/**
 * Regression: a pause applied between claim and settle (e.g. the LLM spend
 * guard pausing a runaway reminder mid-fire) must survive the settle write.
 * Settle used to write `status: "active"` on the no-session defer and the
 * one-shot retry paths, silently undoing the pause.
 * Domain-agnostic: plain reminder rows, no monitoring-specific inputs.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

type Row = { id: string; status: string; fireAt: Date; [k: string]: unknown };

const { store } = vi.hoisted(() => ({ store: new Map<string, Row>() }));

function matches(row: Row, where: Record<string, unknown>): boolean {
  for (const [k, v] of Object.entries(where)) {
    if (k === "fireAt" && v && typeof v === "object" && "lte" in v) {
      if (row.fireAt.getTime() > (v as { lte: Date }).lte.getTime()) return false;
      continue;
    }
    if (row[k] !== v) return false;
  }
  return true;
}

vi.mock("../src/database/prisma.js", () => ({
  prisma: {
    reminder: {
      update: vi.fn(async ({ where, data }: { where: { id: string }; data: object }) => {
        const row = store.get(where.id);
        if (!row) throw new Error("not found");
        Object.assign(row, data);
        return row;
      }),
      updateMany: vi.fn(
        async ({ where, data }: { where: Record<string, unknown>; data: object }) => {
          let count = 0;
          for (const row of store.values()) {
            if (matches(row, where)) {
              Object.assign(row, data);
              count += 1;
            }
          }
          return { count };
        },
      ),
      findUnique: vi.fn(async () => ({ workerItemId: null })),
      delete: vi.fn(),
    },
    employeeListItem: {
      updateMany: vi.fn(async () => ({ count: 0 })),
      update: vi.fn(async () => ({})),
      findMany: vi.fn(async () => []),
    },
  },
}));

vi.mock("../src/config/env.js", () => ({ getEnv: () => ({ NODE_ENV: "test" }) }));
vi.mock("../src/services/audit.service.js", () => ({ recordAuditEvent: vi.fn() }));
vi.mock("../src/services/jobs.service.js", () => ({
  continueJobAfterNudge: vi.fn(),
  activateScheduledJob: vi.fn(async () => false),
}));

import { claimDueReminder, settleFiredReminder } from "../src/services/reminder-fire.js";

const fireAt = new Date("2026-12-10T10:00:00.000Z");
const now = new Date("2026-12-10T10:00:05.000Z");

function seed(id: string, extra: Partial<Row> = {}): Row {
  const row: Row = { id, status: "active", fireAt, ...extra };
  store.set(id, row);
  return row;
}

/** Claim while active, then the breaker pauses it (same write the guard does). */
async function claimThenPause(id: string): Promise<void> {
  expect(await claimDueReminder(id, now)).toBe(true);
  const { prisma } = await import("../src/database/prisma.js");
  const paused = await prisma.reminder.updateMany({
    where: { id, status: "active" },
    data: { status: "paused" },
  });
  expect(paused.count).toBe(1);
}

describe("pause between claim and settle survives settle", () => {
  beforeEach(() => store.clear());

  it("no-session defer keeps the row paused (still parks fireAt)", async () => {
    seed("r1");
    await claimThenPause("r1");
    await settleFiredReminder({ id: "r1", fireAt, repeat: "once" }, now, "failed", {
      deferForSession: true,
    });
    expect(store.get("r1")!.status).toBe("paused");
    expect(store.get("r1")!.sendStatus).toBe("failed");
  });

  it("one-shot delivery retry keeps the row paused", async () => {
    seed("r2");
    await claimThenPause("r2");
    await settleFiredReminder(
      { id: "r2", fireAt, repeat: "once", occurrencesFired: 0 },
      now,
      "failed",
      { retryWhenFailed: true },
    );
    expect(store.get("r2")!.status).toBe("paused");
    expect(store.get("r2")!.occurrencesFired).toBe(1);
  });

  it("recurring advance keeps the row paused (fireAt still advances)", async () => {
    seed("r4");
    await claimThenPause("r4");
    const next = new Date(now.getTime() + 3 * 60 * 60_000);
    await settleFiredReminder(
      { id: "r4", fireAt, repeat: "3:hours", recurrence: { freq: "interval", interval: 3, unit: "hours" } },
      now,
      "sent",
      { nextFireAtOverride: next },
    );
    expect(store.get("r4")!.status).toBe("paused");
    expect(store.get("r4")!.fireAt.toISOString()).toBe(next.toISOString());
  });

  it("a paused row is never claimed again, even once fireAt is due", async () => {
    seed("r5", { status: "paused" });
    expect(await claimDueReminder("r5", new Date(now.getTime() + 24 * 60 * 60_000))).toBe(false);
    expect(store.get("r5")!.status).toBe("paused");
  });

  it("without a pause, the same paths leave an active row active", async () => {
    for (const id of ["a1", "a2"]) seed(id);
    for (const id of ["a1", "a2"]) expect(await claimDueReminder(id, now)).toBe(true);
    await settleFiredReminder({ id: "a1", fireAt, repeat: "once" }, now, "failed", {
      deferForSession: true,
    });
    await settleFiredReminder({ id: "a2", fireAt, repeat: "once" }, now, "failed", {
      retryWhenFailed: true,
    });
    for (const id of ["a1", "a2"]) expect(store.get(id)!.status).toBe("active");
  });

  it("terminal completion still wins over a pause (forceDone → done)", async () => {
    seed("r6");
    await claimThenPause("r6");
    await settleFiredReminder({ id: "r6", fireAt, repeat: "once" }, now, "sent", {
      forceDone: true,
    });
    expect(store.get("r6")!.status).toBe("done");
  });
});
