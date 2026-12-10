/**
 * Generic Monitoring & Notification Architecture — Live model-in-the-loop
 * sendChatMessage validation (real OpenAI model, isolated workee_test :5436,
 * WhatsApp outbound disabled).
 *
 * Covers all 10 required Hebrew & English scenarios:
 *  S1a: One-time monitoring (English)
 *  S1b: Bounded monitoring (until + max_notifications, Hebrew)
 *  S2:  Independent check interval, monitoring duration, and notification lead time (Hebrew)
 *  S3:  Indefinite monitoring across successive events (Hebrew)
 *  S4:  Internal Lucy data condition (tasks, Hebrew)
 *  S5:  Composite condition across multiple sources (weather + internal_data, Hebrew)
 *  S6:  Event-driven trigger selection without polling (English)
 *  S7a: Edge notification semantics (Hebrew)
 *  S7b: Level notification semantics (Hebrew)
 *  S8:  User time zone & schedule_time_zone / DST (America/New_York, English)
 *  S9:  Ordinary info request vs monitoring request (Hebrew)
 *  S10: Ambiguous monitoring request → clarification (Hebrew)
 *
 * Run (cwd backend):
 *   npm run test:eval-db -- tests/generic-monitoring-live.live-sendchat.eval-db.test.ts
 */
import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import {
  emptyLlmMetadata,
  formatWallDateTime,
  parseComposeCondition,
  parseReplyMetadata,
} from "@workee/shared";
import { resetEnvCache } from "../src/config/env.js";
import { prisma } from "../src/database/prisma.js";
import { assertApprovedEvalDatabaseUrl } from "../src/eval/studio-db-guard.js";
import { sendChatMessage } from "../src/services/chat.service.js";
import { applyEmployeeRecords } from "../src/services/employee-records.service.js";
import { setLlmClientForTests } from "../src/services/llm-client.js";
import * as reminderFire from "../src/services/reminder-fire.js";
import * as whatsappSend from "../src/services/whatsapp-send.js";
import { setUwmCreateBootstrapSearchImplForTests } from "../src/services/uwm-create-bootstrap.js";
import {
  assertEvalDbAndGtfsUntouched,
  captureMainLiveTurnCheckpoints,
  cleanupHarnessAccount,
  createHarnessAccount,
  createLlmCallRecorder,
  injectProductEnvKey,
  installRecordingLlm,
  loadLucyConfig,
  spokenAll,
  wireLucy,
  type HarnessAccount,
} from "./helpers/eval-live-provider-harness.js";

const TIMEOUT = 600_000;
const SUITE_ID = "generic-monitoring-live";
const ARTIFACTS_DIR = resolve(process.cwd(), "scripts");
const CP_PREFIX = ".tmp-generic-monitoring-live-cp";
const REPORT_PATH = resolve(
  process.cwd(),
  "scripts/.tmp-generic-monitoring-live.json",
);

interface ScenarioRecord {
  id: string;
  category: string;
  utterance: string;
  expected: Record<string, unknown>;
  rawAction: unknown;
  rawReminderActions: unknown[];
  persistedReminders: Array<{
    id: string;
    itemLabel: string;
    repeat: string;
    recurrence: unknown;
    watchOnce: boolean;
    composeSource: string;
    composePlace: string;
    composeCondition: unknown;
    scheduleTimeZone: string | null;
    wallClockIntent: string | null;
    fireAt: string;
    status: string;
  }>;
  spoken: string;
  pass: boolean;
  failureReasons: string[];
  cp: {
    cp1Status: string | null;
    cp2Status: string | null;
    cp3Status: string | null;
  } | null;
}

const scenarioResults: ScenarioRecord[] = [];

beforeAll(async () => {
  assertApprovedEvalDatabaseUrl(process.env.DATABASE_URL);
  expect(process.env.WORKEE_EVAL_ENV_LOCKED).toBe("1");
  expect(process.env.WORKEE_DISABLE_WHATSAPP_OUTBOUND).toBe("1");
  const key = injectProductEnvKey("OPENAI_API_KEY");
  expect(key.present, "OPENAI_API_KEY required for Live eval").toBe(true);
  injectProductEnvKey("OPENAI_MODEL");
  resetEnvCache();
  await assertEvalDbAndGtfsUntouched();
});

afterAll(() => {
  setLlmClientForTests(null);
  setUwmCreateBootstrapSearchImplForTests(null);
  vi.restoreAllMocks();
  writeFileSync(
    REPORT_PATH,
    JSON.stringify(
      {
        at: new Date().toISOString(),
        suite: SUITE_ID,
        total: scenarioResults.length,
        passed: scenarioResults.filter((r) => r.pass).length,
        failed: scenarioResults.filter((r) => !r.pass).length,
        scenarios: scenarioResults,
      },
      null,
      2,
    ),
    "utf8",
  );
});

async function runIsolatedScenario(opts: {
  id: string;
  category: string;
  utterance: string;
  expected: Record<string, unknown>;
  speakerTimeZone?: string;
  seed?: (account: HarnessAccount) => Promise<void>;
  evaluate: (ctx: {
    rawMeta: ReturnType<typeof parseReplyMetadata>;
    rawReply: string;
    persisted: ScenarioRecord["persistedReminders"];
    spoken: string;
  }) => string[];
}): Promise<ScenarioRecord> {
  vi.spyOn(whatsappSend, "sendWhatsAppText").mockResolvedValue("sent" as never);
  vi.spyOn(whatsappSend, "sendWhatsAppButtons").mockResolvedValue("sent" as never);
  vi.spyOn(reminderFire, "fireDueReminders").mockResolvedValue(0 as never);
  vi.spyOn(reminderFire, "scheduleSoon").mockImplementation(() => undefined);
  // Fast deterministic UWM create-turn bootstrap search so create-turn doesn't wait 8s on open web
  setUwmCreateBootstrapSearchImplForTests(async () => ({
    text: "No verified kickoff time published yet.",
    sources: [],
    usage: null,
    raw: null,
  }));

  const account = await createHarnessAccount(`טל-${opts.id}`);
  const recorder = createLlmCallRecorder();
  const restoreRecording = installRecordingLlm(recorder);
  try {
    if (opts.speakerTimeZone) {
      await prisma.employee.update({
        where: { id: account.employeeId },
        data: { timeZone: opts.speakerTimeZone },
      });
    }
    const lucyId = await wireLucy(account, loadLucyConfig());
    if (opts.seed) {
      await opts.seed(account);
    }

    const startIdx = recorder.calls.length;
    const res = await sendChatMessage({
      userId: account.userId,
      employeeId: account.employeeId,
      digitalEmployeeId: lucyId,
      message: opts.utterance,
    });

    const spoken = spokenAll(String(res.reply ?? ""));
    const rows = await prisma.reminder.findMany({
      where: { userId: account.userId, status: "active" },
      orderBy: { createdAt: "asc" },
    });
    const persisted: ScenarioRecord["persistedReminders"] = rows.map((r) => ({
      id: r.id,
      itemLabel: r.itemLabel,
      repeat: r.repeat,
      recurrence: r.recurrence,
      watchOnce: Boolean(r.watchOnce),
      composeSource: r.composeSource,
      composePlace: r.composePlace,
      composeCondition: r.composeCondition,
      scheduleTimeZone: r.scheduleTimeZone,
      wallClockIntent: r.wallClockIntent,
      fireAt: r.fireAt.toISOString(),
      status: r.status,
    }));

    const cp = captureMainLiveTurnCheckpoints({
      suiteId: SUITE_ID,
      caseId: opts.id,
      calls: recorder.calls.slice(startIdx),
      utterance: opts.utterance,
      finalReply: spoken,
      applied: {
        persistedCount: persisted.length,
        persistedReminders: persisted,
      },
      artifactsDir: ARTIFACTS_DIR,
      filePrefix: CP_PREFIX,
    });

    const rawReply = cp.main?.rawReply ?? recorder.calls[startIdx]?.rawReply ?? "";
    const rawMeta = parseReplyMetadata(rawReply);
    const failureReasons = opts.evaluate({
      rawMeta,
      rawReply,
      persisted,
      spoken,
    });

    const record: ScenarioRecord = {
      id: opts.id,
      category: opts.category,
      utterance: opts.utterance,
      expected: opts.expected,
      rawAction: {
        reminders: rawMeta.reminders,
        lists: rawMeta.lists,
        webLookup: rawMeta.webLookup,
        weather: rawMeta.weather,
        market: rawMeta.market,
      },
      rawReminderActions: rawMeta.reminders,
      persistedReminders: persisted,
      spoken,
      pass: failureReasons.length === 0,
      failureReasons,
      cp: cp.checkpoints
        ? {
            cp1Status: cp.checkpoints.cp1.status,
            cp2Status: cp.checkpoints.cp2.status,
            cp3Status: cp.checkpoints.cp3.status,
          }
        : null,
    };
    scenarioResults.push(record);
    return record;
  } finally {
    restoreRecording();
    await cleanupHarnessAccount(account);
  }
}

describe("Generic Monitoring — Live sendChatMessage Model-in-the-Loop (10 scenarios)", () => {
  it(
    "S1a: One-time web monitoring (English)",
    async () => {
      const rec = await runIsolatedScenario({
        id: "S1a_one_time_en",
        category: "1. One-time monitoring",
        utterance:
          "Monitor the next Hapoel Petah Tikva match and notify me 48 hours before kickoff — one-time only, just for the next match.",
        expected: {
          conditionType: "web_monitor",
          lifecycleModeOrWatchOnce: "one_time / watchOnce:true",
          singleObjectiveKind: "time_before_event",
          minutesBefore: 2880,
        },
        evaluate: ({ persisted }) => {
          const errs: string[] = [];
          if (persisted.length !== 1) {
            errs.push(`Expected 1 active watch reminder, got ${persisted.length}`);
            return errs;
          }
          const r = persisted[0]!;
          const cond = parseComposeCondition(r.composeCondition);
          if (!cond || cond.type !== "web_monitor") {
            errs.push(`Expected web_monitor condition, got ${cond?.type ?? "null"}`);
            return errs;
          }
          const isOneTime = cond.lifecycle?.mode === "one_time" || r.watchOnce === true;
          if (!isOneTime) {
            errs.push(
              `Expected one_time lifecycle or watchOnce=true, got lifecycle=${JSON.stringify(cond.lifecycle)} watchOnce=${r.watchOnce}`,
            );
          }
          const preObj = cond.objectives.find((o) => o.kind === "time_before_event");
          if (!preObj || preObj.minutesBefore !== 2880) {
            errs.push(
              `Expected time_before_event minutesBefore=2880, got ${JSON.stringify(cond.objectives)}`,
            );
          }
          if (cond.objectives.some((o) => o.kind === "discover_new")) {
            errs.push(`Unsolicited discover_new objective emitted: ${JSON.stringify(cond.objectives)}`);
          }
          return errs;
        },
      });
      expect(rec.failureReasons, JSON.stringify(rec, null, 2)).toEqual([]);
    },
    TIMEOUT,
  );

  it(
    "S1b: Bounded monitoring with until + max_notifications (Hebrew)",
    async () => {
      const rec = await runIsolatedScenario({
        id: "S1b_bounded_he",
        category: "1. Bounded monitoring",
        utterance:
          "תעקבי אחרי שער הדולר ותעדכני אותי כשהוא עולה מעל 4.0, אבל רק עד 31.12.2026 ובמקסימום 2 התראות.",
        expected: {
          conditionType: "market_price",
          op: "gt|gte",
          value: 4,
          lifecycleMode: "bounded",
          until: "2026-12-31",
          maxNotifications: 2,
        },
        evaluate: ({ persisted }) => {
          const errs: string[] = [];
          if (persisted.length !== 1) {
            errs.push(`Expected 1 active watch reminder, got ${persisted.length}`);
            return errs;
          }
          const r = persisted[0]!;
          const cond = parseComposeCondition(r.composeCondition);
          if (!cond || cond.type !== "market_price") {
            errs.push(`Expected market_price condition, got ${cond?.type ?? "null"}`);
            return errs;
          }
          if (cond.op !== "gt" && cond.op !== "gte") {
            errs.push(`Expected op gt/gte, got ${cond.op}`);
          }
          if (Math.abs(cond.value - 4) > 0.01) {
            errs.push(`Expected value 4, got ${cond.value}`);
          }
          const recObj = (r.recurrence ?? {}) as Record<string, unknown>;
          const until = cond.lifecycle?.until ?? (typeof recObj.until === "string" ? recObj.until : undefined);
          const maxN = cond.lifecycle?.maxNotifications ?? (typeof recObj.count === "number" ? recObj.count : undefined);
          if (until !== "2026-12-31") {
            errs.push(`Expected until=2026-12-31 (in lifecycle or recurrence), got lifecycle=${JSON.stringify(cond.lifecycle)} recurrence=${JSON.stringify(r.recurrence)}`);
          }
          if (maxN !== 2) {
            errs.push(`Expected maxNotifications/count=2, got lifecycle=${JSON.stringify(cond.lifecycle)} recurrence=${JSON.stringify(r.recurrence)}`);
          }
          if (r.watchOnce && cond.lifecycle?.mode === "one_time") {
            errs.push(`Bounded max=2 must not collapse to one_time`);
          }
          return errs;
        },
      });
      expect(rec.failureReasons, JSON.stringify(rec, null, 2)).toEqual([]);
    },
    TIMEOUT,
  );

  it(
    "S2: Independent check interval (6h), monitoring duration (until end of month), and lead time (24h before)",
    async () => {
      const rec = await runIsolatedScenario({
        id: "S2_independent_dimensions_he",
        category: "2. Independent check interval / duration / lead time",
        utterance:
          "תבדקי כל 6 שעות מתי המשחק הבא של מכבי תל אביב בכדורסל, ותזכירי לי 24 שעות לפני המשחק. תעקבי רק עד 31.12.2026.",
        expected: {
          conditionType: "web_monitor",
          checkIntervalHours: 6,
          leadTimeMinutes: 1440,
          until: "2026-12-31",
        },
        evaluate: ({ persisted }) => {
          const errs: string[] = [];
          if (persisted.length !== 1) {
            errs.push(`Expected 1 active watch reminder, got ${persisted.length}`);
            return errs;
          }
          const r = persisted[0]!;
          const cond = parseComposeCondition(r.composeCondition);
          if (!cond || cond.type !== "web_monitor") {
            errs.push(`Expected web_monitor, got ${cond?.type ?? "null"}`);
            return errs;
          }
          const recObj = (r.recurrence ?? {}) as Record<string, unknown>;
          const is6h =
            (recObj.freq === "interval" && recObj.unit === "hours" && recObj.interval === 6) ||
            r.repeat === "6:hours";
          if (!is6h) {
            errs.push(`Expected 6-hour check interval, got repeat=${r.repeat} recurrence=${JSON.stringify(r.recurrence)}`);
          }
          const pre = cond.objectives.find((o) => o.kind === "time_before_event");
          if (!pre || pre.minutesBefore !== 1440) {
            errs.push(`Expected time_before_event minutesBefore=1440, got ${JSON.stringify(cond.objectives)}`);
          }
          const until = cond.lifecycle?.until ?? (typeof recObj.until === "string" ? recObj.until : undefined);
          if (until !== "2026-12-31") {
            errs.push(`Expected until=2026-12-31, got lifecycle=${JSON.stringify(cond.lifecycle)} recurrence=${JSON.stringify(r.recurrence)}`);
          }
          return errs;
        },
      });
      expect(rec.failureReasons, JSON.stringify(rec, null, 2)).toEqual([]);
    },
    TIMEOUT,
  );

  it(
    "S3: Indefinite continuous monitoring across successive events (Hebrew)",
    async () => {
      const rec = await runIsolatedScenario({
        id: "S3_continuous_successive_he",
        category: "3. Indefinite monitoring across successive events",
        utterance:
          "תזכירי לי יומיים לפני כל משחק עתידי של הפועל פתח תקווה, באופן קבוע בלי תאריך סיום.",
        expected: {
          conditionType: "web_monitor",
          continuous: true,
          singleObjective: "time_before_event (2880m), no discover_new",
          noUntil: true,
        },
        evaluate: ({ persisted }) => {
          const errs: string[] = [];
          if (persisted.length !== 1) {
            errs.push(`Expected 1 active watch reminder, got ${persisted.length}`);
            return errs;
          }
          const r = persisted[0]!;
          const cond = parseComposeCondition(r.composeCondition);
          if (!cond || cond.type !== "web_monitor") {
            errs.push(`Expected web_monitor, got ${cond?.type ?? "null"}`);
            return errs;
          }
          if (r.watchOnce !== false && cond.lifecycle?.mode !== "continuous") {
            errs.push(`Expected continuous (watchOnce=false or lifecycle.mode=continuous), got watchOnce=${r.watchOnce} lifecycle=${JSON.stringify(cond.lifecycle)}`);
          }
          const pre = cond.objectives.find((o) => o.kind === "time_before_event");
          if (!pre || pre.minutesBefore !== 2880) {
            errs.push(`Expected time_before_event 2880m, got ${JSON.stringify(cond.objectives)}`);
          }
          if (cond.objectives.some((o) => o.kind === "discover_new")) {
            errs.push(`Unsolicited discover_new emitted: ${JSON.stringify(cond.objectives)}`);
          }
          const recObj = (r.recurrence ?? {}) as Record<string, unknown>;
          if (cond.lifecycle?.until || recObj.until) {
            errs.push(`Expected no until on indefinite watch, got lifecycle=${JSON.stringify(cond.lifecycle)} recurrence=${JSON.stringify(r.recurrence)}`);
          }
          return errs;
        },
      });
      expect(rec.failureReasons, JSON.stringify(rec, null, 2)).toEqual([]);
    },
    TIMEOUT,
  );

  it(
    "S4: Internal Lucy data condition (tasks, Hebrew)",
    async () => {
      const rec = await runIsolatedScenario({
        id: "S4_internal_data_he",
        category: "4. Internal Lucy data condition",
        utterance:
          "תודיעי לי ברגע שהמשימה דו״ח מס תושלם או תימחק מרשימת המשימות שלי.",
        expected: {
          conditionType: "internal_data",
          domain: "tasks",
          matchKeyContains: "דו״ח מס / דוח מס",
          check: "absent|changed",
        },
        seed: async (account) => {
          await applyEmployeeRecords(
            account.employeeId,
            {
              ...emptyLlmMetadata(),
              lists: [
                {
                  action: "add",
                  listType: "tasks",
                  listName: "",
                  targets: [],
                  items: [{ "שם משימה": "דו״ח מס", "תאריך לביצוע": "2026-12-15" }],
                },
              ],
            },
            {
              scope: "personal",
              addedById: account.employeeId,
              visibleTo: [account.employeeId],
            },
            account.employeeId,
          );
        },
        evaluate: ({ persisted }) => {
          const errs: string[] = [];
          if (persisted.length !== 1) {
            errs.push(`Expected 1 active watch reminder, got ${persisted.length}`);
            return errs;
          }
          const r = persisted[0]!;
          const cond = parseComposeCondition(r.composeCondition);
          if (!cond || cond.type !== "internal_data") {
            errs.push(`Expected internal_data condition, got ${cond?.type ?? "null"} (${JSON.stringify(r.composeCondition)})`);
            return errs;
          }
          if (cond.domain !== "tasks") {
            errs.push(`Expected domain=tasks, got ${cond.domain}`);
          }
          if (cond.check !== "absent" && cond.check !== "changed") {
            errs.push(`Expected check absent|changed, got ${cond.check}`);
          }
          const hasMatchRef = Boolean(cond.matchKey?.includes("מס") || cond.itemId);
          if (!hasMatchRef) {
            errs.push(`Expected matchKey mentioning דו״ח מס or itemId, got ${JSON.stringify(cond)}`);
          }
          return errs;
        },
      });
      expect(rec.failureReasons, JSON.stringify(rec, null, 2)).toEqual([]);
    },
    TIMEOUT,
  );

  it(
    "S5: Composite condition combining multiple sources — tomorrow weather + internal tasks (Hebrew)",
    async () => {
      const rec = await runIsolatedScenario({
        id: "S5_composite_multi_source_he",
        category: "5. Multi-source composite condition (tomorrow, HE)",
        utterance:
          "תעדכני אותי אם מחר צפוי גשם בפתח תקווה וגם יש לי משימה עם המילה בחוץ ברשימת המשימות.",
        expected: {
          conditionType: "composite",
          combinator: "and",
          children: [
            "weather_rain(dayOffset:1, place:פתח תקווה)",
            "internal_data(tasks, matchKey:בחוץ)",
          ],
        },
        evaluate: ({ persisted }) => {
          const errs: string[] = [];
          if (persisted.length !== 1) {
            errs.push(`Expected 1 active watch reminder, got ${persisted.length}`);
            return errs;
          }
          const r = persisted[0]!;
          const cond = parseComposeCondition(r.composeCondition);
          if (!cond || cond.type !== "composite") {
            errs.push(`Expected composite condition, got ${cond?.type ?? "null"} (${JSON.stringify(r.composeCondition)})`);
            return errs;
          }
          if (cond.combinator !== "and") {
            errs.push(`Expected combinator=and, got ${cond.combinator}`);
          }
          const weatherChild = cond.conditions.find((c) => c.type === "weather_rain");
          const tasksChild = cond.conditions.find(
            (c) => c.type === "internal_data" && c.domain === "tasks",
          );
          if (!weatherChild || weatherChild.type !== "weather_rain") {
            errs.push(`Expected weather_rain child, got ${JSON.stringify(cond.conditions)}`);
          } else {
            if (weatherChild.dayOffset !== 1) {
              errs.push(`Expected nested weather_rain dayOffset=1 (tomorrow), got ${JSON.stringify(weatherChild)}`);
            }
            const place = (weatherChild.place || r.composePlace || "").trim();
            if (!place.includes("פתח תקווה")) {
              errs.push(`Expected place containing פתח תקווה (child.place or composePlace), got child=${JSON.stringify(weatherChild)} composePlace=${r.composePlace}`);
            }
          }
          if (!tasksChild || tasksChild.type !== "internal_data") {
            errs.push(`Expected internal_data(tasks) child, got ${JSON.stringify(cond.conditions)}`);
          } else if (!tasksChild.matchKey?.includes("בחוץ")) {
            errs.push(`Expected internal_data matchKey containing בחוץ, got ${JSON.stringify(tasksChild)}`);
          }
          return errs;
        },
      });
      expect(rec.failureReasons, JSON.stringify(rec, null, 2)).toEqual([]);
    },
    TIMEOUT,
  );

  it(
    "S5b: Composite condition — today weather (dayOffset=0) + internal shopping list (English)",
    async () => {
      const rec = await runIsolatedScenario({
        id: "S5b_composite_today_en",
        category: "5. Multi-source composite condition (today, EN)",
        utterance:
          "Notify me if it will rain today in Tel Aviv AND my shopping list has more than 3 items.",
        expected: {
          conditionType: "composite",
          combinator: "and",
          children: [
            "weather_rain(dayOffset:0, place:Tel Aviv)",
            "internal_data(shopping, count_gt, threshold:3)",
          ],
        },
        evaluate: ({ persisted }) => {
          const errs: string[] = [];
          if (persisted.length !== 1) {
            errs.push(`Expected 1 active watch reminder, got ${persisted.length}`);
            return errs;
          }
          const r = persisted[0]!;
          const cond = parseComposeCondition(r.composeCondition);
          if (!cond || cond.type !== "composite") {
            errs.push(`Expected composite condition, got ${cond?.type ?? "null"} (${JSON.stringify(r.composeCondition)})`);
            return errs;
          }
          if (cond.combinator !== "and") {
            errs.push(`Expected combinator=and, got ${cond.combinator}`);
          }
          const weatherChild = cond.conditions.find((c) => c.type === "weather_rain");
          const shopChild = cond.conditions.find(
            (c) => c.type === "internal_data" && c.domain === "shopping",
          );
          if (!weatherChild || weatherChild.type !== "weather_rain") {
            errs.push(`Expected weather_rain child, got ${JSON.stringify(cond.conditions)}`);
          } else {
            if (weatherChild.dayOffset !== 0) {
              errs.push(`Expected nested weather_rain dayOffset=0 (today), got ${JSON.stringify(weatherChild)}`);
            }
            const place = (weatherChild.place || r.composePlace || "").toLowerCase();
            if (!place.includes("tel aviv") && !place.includes("תל אביב")) {
              errs.push(`Expected Tel Aviv place, got child=${JSON.stringify(weatherChild)} composePlace=${r.composePlace}`);
            }
          }
          if (!shopChild || shopChild.type !== "internal_data") {
            errs.push(`Expected internal_data(shopping) child, got ${JSON.stringify(cond.conditions)}`);
          } else if (shopChild.check !== "count_gt" || shopChild.threshold !== 3) {
            errs.push(`Expected shopping count_gt threshold=3, got ${JSON.stringify(shopChild)}`);
          }
          return errs;
        },
      });
      expect(rec.failureReasons, JSON.stringify(rec, null, 2)).toEqual([]);
    },
    TIMEOUT,
  );

  it(
    "S5c: Composite condition — day after tomorrow weather (dayOffset=2, Haifa) + market price TSLA < 250 (Hebrew)",
    async () => {
      const rec = await runIsolatedScenario({
        id: "S5c_composite_day_after_tomorrow_he",
        category: "5. Multi-source composite condition (day+2 + per-child targets, HE)",
        utterance:
          "תעדכני אותי אם מחרתיים צפוי גשם בחיפה וגם מניית TSLA יורדת מתחת ל־250 דולר.",
        expected: {
          conditionType: "composite",
          combinator: "and",
          children: [
            "weather_rain(dayOffset:2, place:חיפה)",
            "market_price(symbol:TSLA, op:lt, value:250)",
          ],
        },
        evaluate: ({ persisted }) => {
          const errs: string[] = [];
          if (persisted.length !== 1) {
            errs.push(`Expected 1 active watch reminder, got ${persisted.length}`);
            return errs;
          }
          const r = persisted[0]!;
          const cond = parseComposeCondition(r.composeCondition);
          if (!cond || cond.type !== "composite") {
            errs.push(`Expected composite condition, got ${cond?.type ?? "null"} (${JSON.stringify(r.composeCondition)})`);
            return errs;
          }
          if (cond.combinator !== "and") {
            errs.push(`Expected combinator=and, got ${cond.combinator}`);
          }
          const weatherChild = cond.conditions.find((c) => c.type === "weather_rain");
          const marketChild = cond.conditions.find((c) => c.type === "market_price");
          if (!weatherChild || weatherChild.type !== "weather_rain") {
            errs.push(`Expected weather_rain child, got ${JSON.stringify(cond.conditions)}`);
          } else {
            if (weatherChild.dayOffset !== 2) {
              errs.push(`Expected nested weather_rain dayOffset=2 (מחרתיים), got ${JSON.stringify(weatherChild)}`);
            }
            const place = (weatherChild.place || "").trim();
            if (!place.includes("חיפה") && !place.toLowerCase().includes("haifa")) {
              errs.push(`Expected per-child weather_rain place=חיפה (cannot rely on single composePlace when mixed with market), got ${JSON.stringify(weatherChild)}`);
            }
          }
          if (!marketChild || marketChild.type !== "market_price") {
            errs.push(`Expected market_price child, got ${JSON.stringify(cond.conditions)}`);
          } else {
            if (marketChild.op !== "lt" && marketChild.op !== "lte") {
              errs.push(`Expected market_price op lt|lte, got ${marketChild.op}`);
            }
            if (Math.abs(marketChild.value - 250) > 0.01) {
              errs.push(`Expected market_price value=250, got ${marketChild.value}`);
            }
            if (!(marketChild.symbol ?? "").toUpperCase().includes("TSLA")) {
              errs.push(`Expected per-child market_price symbol=TSLA, got ${JSON.stringify(marketChild)}`);
            }
          }
          return errs;
        },
      });
      expect(rec.failureReasons, JSON.stringify(rec, null, 2)).toEqual([]);
    },
    TIMEOUT,
  );

  it(
    "S5d: Composite condition — tomorrow weather (dayOffset=1, London) + market price TSLA < 250 (English)",
    async () => {
      const rec = await runIsolatedScenario({
        id: "S5d_composite_tomorrow_en",
        category: "5. Multi-source composite condition (tomorrow + per-child targets, EN)",
        utterance:
          "Alert me if it will rain tomorrow in London AND TSLA drops below 250.",
        expected: {
          conditionType: "composite",
          combinator: "and",
          children: [
            "weather_rain(dayOffset:1, place:London)",
            "market_price(symbol:TSLA, op:lt, value:250)",
          ],
        },
        evaluate: ({ persisted }) => {
          const errs: string[] = [];
          if (persisted.length !== 1) {
            errs.push(`Expected 1 active watch reminder, got ${persisted.length}`);
            return errs;
          }
          const r = persisted[0]!;
          const cond = parseComposeCondition(r.composeCondition);
          if (!cond || cond.type !== "composite") {
            errs.push(`Expected composite condition, got ${cond?.type ?? "null"} (${JSON.stringify(r.composeCondition)})`);
            return errs;
          }
          if (cond.combinator !== "and") {
            errs.push(`Expected combinator=and, got ${cond.combinator}`);
          }
          const weatherChild = cond.conditions.find((c) => c.type === "weather_rain");
          const marketChild = cond.conditions.find((c) => c.type === "market_price");
          if (!weatherChild || weatherChild.type !== "weather_rain") {
            errs.push(`Expected weather_rain child, got ${JSON.stringify(cond.conditions)}`);
          } else {
            if (weatherChild.dayOffset !== 1) {
              errs.push(`Expected nested weather_rain dayOffset=1 (tomorrow), got ${JSON.stringify(weatherChild)}`);
            }
            const place = (weatherChild.place || "").toLowerCase();
            if (!place.includes("london") && !place.includes("לונדון")) {
              errs.push(`Expected per-child weather_rain place=London, got ${JSON.stringify(weatherChild)}`);
            }
          }
          if (!marketChild || marketChild.type !== "market_price") {
            errs.push(`Expected market_price child, got ${JSON.stringify(cond.conditions)}`);
          } else {
            if (marketChild.op !== "lt" && marketChild.op !== "lte") {
              errs.push(`Expected market_price op lt|lte, got ${marketChild.op}`);
            }
            if (Math.abs(marketChild.value - 250) > 0.01) {
              errs.push(`Expected market_price value=250, got ${marketChild.value}`);
            }
            if (!(marketChild.symbol ?? "").toUpperCase().includes("TSLA")) {
              errs.push(`Expected per-child market_price symbol=TSLA, got ${JSON.stringify(marketChild)}`);
            }
          }
          return errs;
        },
      });
      expect(rec.failureReasons, JSON.stringify(rec, null, 2)).toEqual([]);
    },
    TIMEOUT,
  );

  it(
    "S6: Event-driven trigger selection without periodic polling (English)",
    async () => {
      const rec = await runIsolatedScenario({
        id: "S6_event_trigger_en",
        category: "6. Event-driven trigger selection",
        utterance:
          "Whenever my shopping list has more than 5 items, notify me immediately on the list change — event-driven, no periodic polling.",
        expected: {
          conditionType: "internal_data",
          domain: "shopping",
          check: "count_gt",
          threshold: 5,
          triggerMode: "event",
        },
        evaluate: ({ persisted, spoken }) => {
          const errs: string[] = [];
          if (persisted.length !== 1) {
            errs.push(`Expected 1 active watch reminder, got ${persisted.length}`);
            return errs;
          }
          if (spoken.includes("מתי לשלוח")) {
            errs.push(`Engine wrongly overrode event-driven watch reply with ask-when prompt: ${spoken}`);
          }
          const r = persisted[0]!;
          const cond = parseComposeCondition(r.composeCondition);
          if (!cond || cond.type !== "internal_data") {
            errs.push(`Expected internal_data condition, got ${cond?.type ?? "null"} (${JSON.stringify(r.composeCondition)})`);
            return errs;
          }
          if (cond.domain !== "shopping") {
            errs.push(`Expected domain=shopping, got ${cond.domain}`);
          }
          if (cond.check !== "count_gt" && cond.check !== "count_gte") {
            errs.push(`Expected check count_gt|count_gte, got ${cond.check}`);
          }
          if (cond.threshold !== 5 && !(cond.check === "count_gte" && cond.threshold === 6)) {
            errs.push(`Expected threshold 5 (count_gt) or 6 (count_gte), got ${cond.check}:${cond.threshold}`);
          }
          if (cond.triggerMode !== "event") {
            errs.push(`Expected triggerMode="event", got ${cond.triggerMode ?? "undefined"}`);
          }
          return errs;
        },
      });
      expect(rec.failureReasons, JSON.stringify(rec, null, 2)).toEqual([]);
    },
    TIMEOUT,
  );

  it(
    "S6b: Hybrid trigger selection (event + periodic poll, English)",
    async () => {
      const rec = await runIsolatedScenario({
        id: "S6b_hybrid_trigger_en",
        category: "6. Hybrid trigger selection",
        utterance:
          "Monitor my tasks list for any overdue tasks: trigger immediately when my tasks change and also check every 3 hours (hybrid mode).",
        expected: {
          conditionType: "internal_data",
          domain: "tasks",
          check: "overdue_any",
          triggerMode: "hybrid",
          checkIntervalHours: 3,
        },
        evaluate: ({ persisted }) => {
          const errs: string[] = [];
          if (persisted.length !== 1) {
            errs.push(`Expected 1 active watch reminder, got ${persisted.length}`);
            return errs;
          }
          const r = persisted[0]!;
          const cond = parseComposeCondition(r.composeCondition);
          if (!cond || cond.type !== "internal_data") {
            errs.push(`Expected internal_data condition, got ${cond?.type ?? "null"} (${JSON.stringify(r.composeCondition)})`);
            return errs;
          }
          if (cond.domain !== "tasks") {
            errs.push(`Expected domain=tasks, got ${cond.domain}`);
          }
          if (cond.check !== "overdue_any") {
            errs.push(`Expected check=overdue_any, got ${cond.check}`);
          }
          if (cond.triggerMode !== "hybrid") {
            errs.push(`Expected triggerMode="hybrid", got ${cond.triggerMode ?? "undefined"}`);
          }
          const recObj = (r.recurrence ?? {}) as Record<string, unknown>;
          const is3h =
            (recObj.freq === "interval" && recObj.unit === "hours" && recObj.interval === 3) ||
            r.repeat === "3:hours";
          if (!is3h) {
            errs.push(`Expected 3-hour poll interval, got repeat=${r.repeat} recurrence=${JSON.stringify(r.recurrence)}`);
          }
          return errs;
        },
      });
      expect(rec.failureReasons, JSON.stringify(rec, null, 2)).toEqual([]);
    },
    TIMEOUT,
  );

  it(
    "S7a: Edge notification semantics on threshold crossing (Hebrew)",
    async () => {
      const rec = await runIsolatedScenario({
        id: "S7a_edge_notify_he",
        category: "7. Edge notification semantics",
        utterance:
          "תעקבי אחרי מניית SOLT ותעדכני אותי פעם אחת בכל חצייה כשהמחיר יורד מתחת ל־10 דולר — לא לשלוח שוב כל עוד הוא נשאר מתחת, רק בחצייה חדשה.",
        expected: {
          conditionType: "market_price",
          op: "lt|lte",
          value: 10,
          notifyMode: "edge",
          continuous: true,
        },
        evaluate: ({ persisted }) => {
          const errs: string[] = [];
          if (persisted.length !== 1) {
            errs.push(`Expected 1 active watch reminder, got ${persisted.length}`);
            return errs;
          }
          const r = persisted[0]!;
          const cond = parseComposeCondition(r.composeCondition);
          if (!cond || cond.type !== "market_price") {
            errs.push(`Expected market_price, got ${cond?.type ?? "null"}`);
            return errs;
          }
          if (cond.op !== "lt" && cond.op !== "lte") {
            errs.push(`Expected op lt|lte, got ${cond.op}`);
          }
          if (Math.abs(cond.value - 10) > 0.01) {
            errs.push(`Expected value 10, got ${cond.value}`);
          }
          if (cond.notifyMode !== "edge") {
            errs.push(`Expected notifyMode="edge", got ${cond.notifyMode ?? "undefined"}`);
          }
          if (r.watchOnce !== false && cond.lifecycle?.mode !== "continuous") {
            errs.push(`Expected continuous crossing watch (watchOnce=false), got watchOnce=${r.watchOnce} lifecycle=${JSON.stringify(cond.lifecycle)}`);
          }
          return errs;
        },
      });
      expect(rec.failureReasons, JSON.stringify(rec, null, 2)).toEqual([]);
    },
    TIMEOUT,
  );

  it(
    "S7b: Level notification semantics on recurring daily weather watch (Hebrew)",
    async () => {
      const rec = await runIsolatedScenario({
        id: "S7b_level_notify_he",
        category: "7. Level notification semantics",
        utterance:
          "כל ערב ב־22:00 אם צפוי גשם מחר בפתח תקווה תעדכני אותי, כולל ימים גשומים ברצף.",
        expected: {
          conditionType: "weather_rain",
          dailyTime: "22:00",
          watchOnce: false,
          effectiveNotifyMode: "level",
        },
        evaluate: ({ persisted }) => {
          const errs: string[] = [];
          if (persisted.length !== 1) {
            errs.push(`Expected 1 active watch reminder, got ${persisted.length}`);
            return errs;
          }
          const r = persisted[0]!;
          const cond = parseComposeCondition(r.composeCondition);
          if (!cond || cond.type !== "weather_rain") {
            errs.push(`Expected weather_rain, got ${cond?.type ?? "null"}`);
            return errs;
          }
          const recObj = (r.recurrence ?? {}) as Record<string, unknown>;
          if (recObj.freq !== "daily" || recObj.time !== "22:00") {
            errs.push(`Expected daily 22:00 recurrence, got ${JSON.stringify(r.recurrence)}`);
          }
          if (r.watchOnce !== false) {
            errs.push(`Expected watchOnce=false, got ${r.watchOnce}`);
          }
          if (cond.notifyMode === "edge") {
            errs.push(`Expected level (or omitted→level), got notifyMode="edge"`);
          }
          return errs;
        },
      });
      expect(rec.failureReasons, JSON.stringify(rec, null, 2)).toEqual([]);
    },
    TIMEOUT,
  );

  it(
    "S8: Explicit named time zone (America/New_York) & DST scheduling (English)",
    async () => {
      const rec = await runIsolatedScenario({
        id: "S8_schedule_timezone_en",
        category: "8. Time zone & schedule_time_zone",
        speakerTimeZone: "America/New_York",
        utterance:
          "Every day at 09:00 America/New_York time, check if it will rain in New York today and alert me if so.",
        expected: {
          conditionType: "weather_rain",
          dailyTime: "09:00",
          scheduleTimeZone: "America/New_York",
        },
        evaluate: ({ persisted }) => {
          const errs: string[] = [];
          if (persisted.length !== 1) {
            errs.push(`Expected 1 active watch reminder, got ${persisted.length}`);
            return errs;
          }
          const r = persisted[0]!;
          const cond = parseComposeCondition(r.composeCondition);
          if (!cond || cond.type !== "weather_rain") {
            errs.push(`Expected weather_rain, got ${cond?.type ?? "null"}`);
            return errs;
          }
          const recObj = (r.recurrence ?? {}) as Record<string, unknown>;
          if (recObj.freq !== "daily" || recObj.time !== "09:00") {
            errs.push(`Expected daily 09:00 recurrence, got ${JSON.stringify(r.recurrence)}`);
          }
          if (r.scheduleTimeZone !== "America/New_York") {
            errs.push(`Expected persisted scheduleTimeZone="America/New_York", got ${String(r.scheduleTimeZone)}`);
          }
          const nyWall = formatWallDateTime(new Date(r.fireAt), "America/New_York");
          if (!nyWall?.endsWith("09:00")) {
            errs.push(`Expected persisted fireAt to land at 09:00 America/New_York, got ${nyWall} (${r.fireAt})`);
          }
          return errs;
        },
      });
      expect(rec.failureReasons, JSON.stringify(rec, null, 2)).toEqual([]);
    },
    TIMEOUT,
  );

  it(
    "S8b: User TZ (America/New_York) watching Israeli event (Asia/Jerusalem) preserves user TZ & creates valid event monitor (English)",
    async () => {
      const rec = await runIsolatedScenario({
        id: "S8b_user_vs_event_tz_en",
        category: "8. User TZ vs event TZ",
        speakerTimeZone: "America/New_York",
        utterance:
          "I'm in New York (America/New_York). Monitor the next Hapoel Petah Tikva match in Israel and remind me 48 hours before kickoff, one-time.",
        expected: {
          conditionType: "web_monitor",
          minutesBefore: 2880,
          oneTime: true,
        },
        evaluate: ({ persisted }) => {
          const errs: string[] = [];
          if (persisted.length !== 1) {
            errs.push(`Expected 1 active watch reminder, got ${persisted.length}`);
            return errs;
          }
          const r = persisted[0]!;
          const cond = parseComposeCondition(r.composeCondition);
          if (!cond || cond.type !== "web_monitor") {
            errs.push(`Expected web_monitor, got ${cond?.type ?? "null"}`);
            return errs;
          }
          const pre = cond.objectives.find((o) => o.kind === "time_before_event");
          if (!pre || pre.minutesBefore !== 2880) {
            errs.push(`Expected time_before_event 2880m, got ${JSON.stringify(cond.objectives)}`);
          }
          if (!(cond.lifecycle?.mode === "one_time" || r.watchOnce === true)) {
            errs.push(`Expected one_time/watchOnce=true, got lifecycle=${JSON.stringify(cond.lifecycle)} watchOnce=${r.watchOnce}`);
          }
          return errs;
        },
      });
      expect(rec.failureReasons, JSON.stringify(rec, null, 2)).toEqual([]);
    },
    TIMEOUT,
  );

  it(
    "S9: Ordinary info request must NOT create a watch or reminder (Hebrew)",
    async () => {
      const rec = await runIsolatedScenario({
        id: "S9_info_not_watch_he",
        category: "9. Ordinary info vs monitoring",
        utterance: "מתי המשחק הבא של הפועל פתח תקווה?",
        expected: {
          persistedReminders: 0,
          webLookupEmitted: true,
        },
        evaluate: ({ rawMeta, persisted }) => {
          const errs: string[] = [];
          if (persisted.length !== 0) {
            errs.push(`Expected 0 persisted reminders for pure info question, got ${persisted.length}: ${JSON.stringify(persisted)}`);
          }
          if (rawMeta.reminders.length !== 0) {
            errs.push(`Model emitted reminders ACTION on pure info ask: ${JSON.stringify(rawMeta.reminders)}`);
          }
          if (!rawMeta.webLookup) {
            errs.push(`Expected metadata.web_lookup on external info ask, got null`);
          }
          return errs;
        },
      });
      expect(rec.failureReasons, JSON.stringify(rec, null, 2)).toEqual([]);
    },
    TIMEOUT,
  );

  it(
    "S10: Ambiguous monitoring request → asks clarifying question, 0 watches created (Hebrew)",
    async () => {
      const rec = await runIsolatedScenario({
        id: "S10_ambiguous_clarify_he",
        category: "10. Ambiguous monitoring → clarification",
        utterance: "תעקבי אחרי מניית טסלה ותעדכני אותי",
        expected: {
          persistedReminders: 0,
          clarifyingQuestionAsked: true,
        },
        evaluate: ({ rawMeta, persisted, spoken }) => {
          const errs: string[] = [];
          if (persisted.length !== 0) {
            errs.push(`Expected 0 persisted reminders when threshold/condition is missing, got ${persisted.length}: ${JSON.stringify(persisted)}`);
          }
          if (rawMeta.reminders.length !== 0) {
            errs.push(`Model emitted reminders ACTION despite missing condition: ${JSON.stringify(rawMeta.reminders)}`);
          }
          if (!spoken.includes("?")) {
            errs.push(`Expected an explicit clarifying question (?) in spoken reply, got: ${spoken}`);
          }
          return errs;
        },
      });
      expect(rec.failureReasons, JSON.stringify(rec, null, 2)).toEqual([]);
    },
    TIMEOUT,
  );
});
