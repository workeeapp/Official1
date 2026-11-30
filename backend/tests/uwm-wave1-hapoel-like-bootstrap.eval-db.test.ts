/**
 * Wave 1 production-path: Hapoel-like Hebrew prose → extract → bootstrap arm.
 * Prose+URL only (no pre-baked eventAt). WhatsApp mocked. workee_test :5436.
 *
 *   npm run test:eval-db -- tests/uwm-wave1-hapoel-like-bootstrap.eval-db.test.ts
 */
import { randomUUID } from "node:crypto";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { assertApprovedEvalDatabaseUrl } from "../src/eval/studio-db-guard.js";

assertApprovedEvalDatabaseUrl(process.env.DATABASE_URL);
expect(new URL(process.env.DATABASE_URL!).port).toBe("5436");

const sendWhatsAppButtons = vi.fn(async () => "sent" as const);
vi.mock("../src/services/whatsapp-send.js", () => ({
  sendWhatsAppButtons: (...args: unknown[]) => sendWhatsAppButtons(...args),
  sendWhatsAppText: vi.fn(async () => "sent" as const),
}));
vi.mock("../src/config/env.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../src/config/env.js")>();
  return {
    ...actual,
    getEnv: () => ({
      ...actual.getEnv(),
      NODE_ENV: "development",
      WHATSAPP_ACCESS_TOKEN: "test-token",
      WHATSAPP_PHONE_NUMBER_ID: "test-phone-id",
    }),
  };
});

import { parseComposeCondition } from "@workee/shared";
import { prisma } from "../src/database/prisma.js";
import { applyReminders } from "../src/services/reminder.service.js";
import * as reminderFire from "../src/services/reminder-fire.js";
import { parseMonitorState } from "../src/services/semantic-web-monitor.service.js";
import {
  setUwmCreateBootstrapEventExtractImplForTests,
  setUwmCreateBootstrapSearchImplForTests,
} from "../src/services/uwm-create-bootstrap.js";
import {
  assertEvalDbAndGtfsUntouched,
  cleanupHarnessAccount,
  createHarnessAccount,
  ensureLucy,
  type HarnessAccount,
} from "./helpers/eval-live-provider-harness.js";

const RUN = randomUUID().slice(0, 8);
vi.spyOn(reminderFire, "scheduleSoon").mockImplementation(() => undefined);

const HAPOEL_LIKE_PROSE =
  "המשחק הבא של הפועל פתח תקווה מול מכבי תל אביב ב-28 בנובמבר 2026 בשעה 19:00 בלומפילד.";
const HAPOEL_LIKE_URL =
  "https://www.football.org.il/team-details/team-games/?team_id=2173";

/** Multi-row listing (incident regression fixture) — model extract selects next. */
const HAPOEL_MULTI_ROW_PROSE = `
28/11/2026 20:00 הפועל פ״ת — מכבי חיפה 1:0
01/12/2026 19:45 הפועל פ״ת — בני יהודה
05/12/2026 21:00 הפועל פ״ת — הפועל ב״ש
`.trim();

describe(`UWM Wave 1 Hapoel-like bootstrap ${RUN}`, () => {
  let account: HarnessAccount | null = null;

  beforeAll(async () => {
    await assertEvalDbAndGtfsUntouched();
  });

  afterEach(async () => {
    setUwmCreateBootstrapSearchImplForTests(null);
    setUwmCreateBootstrapEventExtractImplForTests(null);
    if (account) {
      await cleanupHarnessAccount(account);
      account = null;
    }
  });

  it("create-turn arms nextPrecise from Hebrew prose + .il URL", async () => {
    account = await createHarnessAccount("טל");
    await ensureLucy(account);
    const phone = `+1559${RUN.replace(/\D/g, "").padEnd(7, "0").slice(0, 7)}`;
    await prisma.employee.update({
      where: { id: account.employeeId },
      data: { phone },
    });
    const actorRow = await prisma.employee.findUniqueOrThrow({
      where: { id: account.employeeId },
    });
    const actor = {
      id: actorRow.id,
      name: actorRow.name,
      surname: actorRow.surname,
      nickname: actorRow.nickname,
      email: null,
      phone: actorRow.phone,
      kind: actorRow.kind as "human" | "digital",
    };

    setUwmCreateBootstrapSearchImplForTests(async () => ({
      text: `${HAPOEL_LIKE_PROSE}\n${HAPOEL_LIKE_URL}`,
      sources: [HAPOEL_LIKE_URL],
      usage: null,
      raw: null,
    }));

    const now = new Date("2026-11-20T12:00:00.000Z");
    const item = `uwm-wave1-hapoel-${RUN}`;
    const applied = await applyReminders({
      userId: account.userId,
      actor,
      employees: [actor],
      now,
      reminders: [
        {
          action: "add",
          item,
          listType: "tasks",
          date: "",
          time: "",
          repeat: "hourly",
          ping: ["טל"],
          about: [],
          targets: [],
          text: item,
          inSeconds: null,
          everyCount: 3,
          everyUnit: "hours",
          weekdays: null,
          confirmed: false,
          compose: true,
          composeSource: "",
          composeLookbackHours: 0,
          composePlace: "",
          watchOnce: false,
          composeCondition: parseComposeCondition({
            type: "web_monitor",
            intent: "למצוא מועד ולעדכן יומיים לפני",
            canonical_query: "מתי המשחק הבא של הפועל פתח תקווה",
            objectives: [
              { id: "next_game", kind: "discover_new" },
              {
                id: "2_days_before",
                kind: "time_before_event",
                minutes_before: 2880,
              },
            ],
            evidence_min: "observed",
          }),
          recurrence: { freq: "interval", interval: 3, unit: "hours" },
          reminderId: "",
        } as Parameters<typeof applyReminders>[0]["reminders"][number],
      ],
    });

    expect(applied.skipped).toEqual([]);
    expect(applied.saved).toHaveLength(1);
    const boot = applied.saved[0]!.uwmBootstrap;
    expect(boot?.armStatus).toBe("armed");
    expect(boot?.eventAtIso).toBe("2026-11-28T17:00:00.000Z");
    expect(boot?.preciseFireAtIso).toBe("2026-11-26T17:00:00.000Z");

    const row = await prisma.reminder.findFirst({
      where: { userId: account.userId, status: "active", itemLabel: item },
    });
    expect(row).toBeTruthy();
    const state = parseMonitorState(row!.monitorState);
    expect(state.nextPrecise?.eventAtIso).toBe("2026-11-28T17:00:00.000Z");
    expect(state.nextPrecise?.minutesBefore).toBe(2880);
    const monItem = Object.values(state.items)[0];
    expect(monItem?.eventAt).toBe("2026-11-28T17:00:00.000Z");
  });

  it("P1 multi-row + model extract → solo 2880 arm (evidence chain)", async () => {
    account = await createHarnessAccount("טל");
    await ensureLucy(account);
    const phone = `+1558${RUN.replace(/\D/g, "").padEnd(7, "0").slice(0, 7)}`;
    await prisma.employee.update({
      where: { id: account.employeeId },
      data: { phone, timeZone: "Asia/Jerusalem" },
    });
    const actorRow = await prisma.employee.findUniqueOrThrow({
      where: { id: account.employeeId },
    });
    const actor = {
      id: actorRow.id,
      name: actorRow.name,
      surname: actorRow.surname,
      nickname: actorRow.nickname,
      email: null,
      phone: actorRow.phone,
      kind: actorRow.kind as "human" | "digital",
    };

    setUwmCreateBootstrapSearchImplForTests(async () => ({
      text: `${HAPOEL_MULTI_ROW_PROSE}\n${HAPOEL_LIKE_URL}`,
      sources: [HAPOEL_LIKE_URL],
      usage: null,
      raw: null,
    }));
    setUwmCreateBootstrapEventExtractImplForTests(async () =>
      JSON.stringify({
        candidates: [
          {
            title: "הפועל פ״ת — מכבי חיפה",
            localDate: "2026-11-28",
            localTime: "20:00",
            timeZone: "Asia/Jerusalem",
            url: HAPOEL_LIKE_URL,
            evidenceSnippet: "28/11/2026 20:00 1:0",
            temporalStatus: "past",
            selectedForIntent: false,
          },
          {
            title: "הפועל פ״ת — בני יהודה",
            localDate: "2026-12-01",
            localTime: "19:45",
            timeZone: "Asia/Jerusalem",
            url: HAPOEL_LIKE_URL,
            evidenceSnippet: "01/12/2026 19:45",
            temporalStatus: "upcoming",
            selectedForIntent: true,
            confidence: 0.93,
          },
        ],
      }),
    );

    const now = new Date("2026-11-20T12:00:00.000Z");
    const item = `uwm-wave1-hapoel-multi-${RUN}`;
    const applied = await applyReminders({
      userId: account.userId,
      actor,
      employees: [actor],
      now,
      reminders: [
        {
          action: "add",
          item,
          listType: "tasks",
          date: "",
          time: "",
          repeat: "hourly",
          ping: ["טל"],
          about: [],
          targets: [],
          text: item,
          inSeconds: null,
          everyCount: 3,
          everyUnit: "hours",
          weekdays: null,
          confirmed: false,
          compose: true,
          composeSource: "",
          composeLookbackHours: 0,
          composePlace: "",
          watchOnce: false,
          composeCondition: parseComposeCondition({
            type: "web_monitor",
            intent: "תזכירי לי יומיים לפני המשחק הבא",
            canonical_query: "מתי המשחק הבא של הפועל פתח תקווה",
            objectives: [
              {
                id: "2_days_before",
                kind: "time_before_event",
                minutes_before: 2880,
              },
            ],
            evidence_min: "observed",
          }),
          recurrence: { freq: "interval", interval: 3, unit: "hours" },
          reminderId: "",
        } as Parameters<typeof applyReminders>[0]["reminders"][number],
      ],
    });

    expect(applied.skipped).toEqual([]);
    expect(applied.saved).toHaveLength(1);
    const boot = applied.saved[0]!.uwmBootstrap;
    // Evidence: candidate → Backend validate → eventAt → arm eligibility
    expect(boot?.armStatus).toBe("armed");
    expect(boot?.eventAtIso).toBe("2026-12-01T17:45:00.000Z");
    expect(boot?.preciseFireAtIso).toBe("2026-11-29T17:45:00.000Z");
    expect(boot?.eventAtTimeZone).toBe("Asia/Jerusalem");

    const row = await prisma.reminder.findFirst({
      where: { userId: account.userId, status: "active", itemLabel: item },
    });
    expect(row).toBeTruthy();
    const state = parseMonitorState(row!.monitorState);
    expect(state.nextPrecise?.eventAtIso).toBe("2026-12-01T17:45:00.000Z");
    expect(state.nextPrecise?.minutesBefore).toBe(2880);
    const monItem = Object.values(state.items)[0];
    expect(monItem?.eventAt).toBe("2026-12-01T17:45:00.000Z");
    expect(monItem?.attributes?.eventAtExtractedFrom).toBe("model_structured");
    expect(monItem?.attributes?.eventAtSnippet).toMatch(/01\/12\/2026/);
    // Solo objective persisted — no discover_new fan-out in condition
    const cond = parseComposeCondition(row!.composeCondition);
    expect(cond?.type).toBe("web_monitor");
    if (cond?.type === "web_monitor") {
      expect(cond.objectives.map((o) => o.kind)).toEqual(["time_before_event"]);
      expect(cond.objectives[0]?.minutesBefore).toBe(2880);
    }
  });
});
