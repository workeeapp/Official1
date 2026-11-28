/**
 * Overdue/Stale A+B — Live sendChatMessage verification.
 *
 * Stage 0: safety preflight (workee_test, WA impossible, reminder fire off, isolation).
 * Stage 1: Option C scenarios 1–2 (unrelated Act no raise; task-context raise-or-silence).
 * Stage 2: RESCHEDULE / CLOSE / VIEW via full sendChatMessage + apply.
 *
 * Run (cwd backend):
 *   npm run test:eval-db -- tests/overdue-stale-ab.live-sendchat.eval-db.test.ts
 *   npm run test:eval-db -- tests/overdue-stale-ab.live-sendchat.eval-db.test.ts -t "Stage 2"
 *
 * No production DB, no real WhatsApp, no commit.
 */
import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { parseLlmReply, parseReplyMetadata } from "@workee/shared";
import { prisma } from "../src/database/prisma.js";
import {
  assertApprovedEvalDatabaseUrl,
  evalDatabaseNameFromUrl,
} from "../src/eval/studio-db-guard.js";
import { sendChatMessage } from "../src/services/chat.service.js";
import { JOB_META_KEY, type JobMeta } from "../src/services/job-meta.js";
import { setLlmClientForTests } from "../src/services/llm-client.js";
import {
  bubblesHaveRaise,
  resetPieArbitrationStateForTests,
} from "../src/services/pie-arbitration.js";
import { setInitiativePreference } from "../src/services/pie-interaction-state.js";
import * as reminderFire from "../src/services/reminder-fire.js";
import * as whatsappSend from "../src/services/whatsapp-send.js";
import { jerusalemYmd } from "../src/utils/relative-date.js";
import {
  assertEvalDbAndGtfsUntouched,
  cleanupHarnessAccount,
  createHarnessAccount,
  createLlmCallRecorder,
  injectProductEnvKey,
  installRealFetchHostProbe,
  installRecordingLlm,
  listLiveShoppingItemNames,
  listLiveTaskTitles,
  loadLucyConfig,
  spokenAll,
  wireLucy,
  type HarnessAccount,
} from "./helpers/eval-live-provider-harness.js";

const TIMEOUT = 600_000;
const REPORT = resolve(
  process.cwd(),
  "scripts/.tmp-overdue-stale-ab-live.json",
);

type ScenarioRow = {
  id: string;
  utterance: string;
  spoken: string;
  raiseShown: boolean;
  overdueOffered: boolean | null;
  shoppingAfter: string[];
  tasksLive: string[];
  jobDeleted: boolean | null;
  modelListTypes: string[];
  pass: boolean;
  classification: "pass" | "fail" | "silence_ok";
  notes: string[];
  providerError?: string;
};

type Stage2Row = {
  id: string;
  utterance: string;
  spoken: string;
  action: {
    jobs: Array<{ action: string; jobId: string }>;
    lists: Array<{
      action: string;
      listType: string;
      itemIds: string[];
      dates: Record<string, string>;
    }>;
    showDump: string | null;
    showDumpIds: string[];
  };
  db: {
    taskDates: Record<string, string | null>;
    taskDeleted: Record<string, boolean>;
    jobDeleted: boolean | null;
    clockStatus: string | null;
    clockFireAtBefore: string | null;
    clockFireAtAfter: string | null;
    clockShifted: boolean | null;
  };
  pass: boolean;
  classification: "pass" | "model_emit_miss" | "engine_defect" | "fail";
  notes: string[];
  providerError?: string;
  retries: number;
};

const rows: ScenarioRow[] = [];
const stage2Rows: Stage2Row[] = [];
const stage0: Record<string, unknown> = {};

let restoreRecording: (() => void) | null = null;
let restoreFetchProbe: (() => void) | null = null;
let waTextSpy: ReturnType<typeof vi.spyOn> | null = null;
let waButtonsSpy: ReturnType<typeof vi.spyOn> | null = null;
let fireSpy: ReturnType<typeof vi.spyOn> | null = null;
const recorder = createLlmCallRecorder();
let fetchProbes: Array<{ host: string; path: string; method: string }> = [];

beforeAll(async () => {
  injectProductEnvKey("OPENAI_API_KEY");
  expect(
    process.env.OPENAI_API_KEY?.length ?? 0,
    "OPENAI_API_KEY required for Live Stage 1",
  ).toBeGreaterThan(10);

  const gtfsId = await assertEvalDbAndGtfsUntouched();
  assertApprovedEvalDatabaseUrl(process.env.DATABASE_URL);
  const dbUrl = process.env.DATABASE_URL!;
  const dbName = evalDatabaseNameFromUrl(dbUrl);
  expect(dbName).toBe("workee_test");
  expect(new URL(dbUrl).hostname).toBe("127.0.0.1");
  expect(new URL(dbUrl).port).toBe("5436");
  expect(process.env.WORKEE_DISABLE_WHATSAPP_OUTBOUND).toBe("1");
  expect(process.env.WORKEE_DISABLE_REMINDER_FIRE).toBe("1");
  expect(process.env.WORKEE_EVAL_ENV_LOCKED).toBe("1");

  // Env gate alone: real sendWhatsAppText must fail before Graph fetch.
  const probe = installRealFetchHostProbe(["graph.facebook.com"]);
  const unspiedResult = await whatsappSend.sendWhatsAppText(
    "972500000000",
    "stage0-safety-probe-must-not-send",
  );
  expect(unspiedResult).toBe("failed");
  expect(
    probe.probes.filter((p) => p.host.includes("graph.facebook.com")),
  ).toHaveLength(0);
  probe.restore();

  // Engine expects WhatsAppTextResult string ("sent" | "failed" | …), not an object.
  waTextSpy = vi
    .spyOn(whatsappSend, "sendWhatsAppText")
    .mockResolvedValue("sent" as never);
  waButtonsSpy = vi
    .spyOn(whatsappSend, "sendWhatsAppButtons")
    .mockResolvedValue("sent" as never);
  fireSpy = vi
    .spyOn(reminderFire, "fireDueReminders")
    .mockResolvedValue(0 as never);

  // Brief spy check only — do NOT leave fetch stubbed during Live model calls
  // (breaks OpenAI client). Stage 1 relies on env gate + WA spies.
  const probe2 = installRealFetchHostProbe();
  await whatsappSend.sendWhatsAppText("972500000000", "spy-check");
  expect(waTextSpy).toHaveBeenCalled();
  expect(
    probe2.probes.filter((p) => p.host.includes("graph.facebook.com")),
  ).toHaveLength(0);
  fetchProbes = [...probe2.probes];
  probe2.restore();
  restoreFetchProbe = null;

  const probeAccount = await createHarnessAccount("טל-ab-stage0");
  expect(probeAccount.userId).toBeTruthy();
  await cleanupHarnessAccount(probeAccount);
  const gone = await prisma.user.findUnique({
    where: { id: probeAccount.userId },
  });
  expect(gone).toBeNull();

  restoreRecording = installRecordingLlm(recorder);

  stage0.ok = true;
  stage0.dbName = dbName;
  stage0.gtfsId = gtfsId;
  stage0.waOutboundDisabled = process.env.WORKEE_DISABLE_WHATSAPP_OUTBOUND;
  stage0.reminderFireDisabled = process.env.WORKEE_DISABLE_REMINDER_FIRE;
  stage0.unspiedWaResult = unspiedResult;
  stage0.isolationCleanupOk = true;
}, TIMEOUT);

afterAll(async () => {
  writeFileSync(
    REPORT,
    JSON.stringify(
      {
        at: new Date().toISOString(),
        stage0,
        stage1: rows,
        stage2: stage2Rows,
        passed:
          rows.filter((r) => r.pass).length +
          stage2Rows.filter((r) => r.pass).length,
        total: rows.length + stage2Rows.length,
        stage2Passed: stage2Rows.filter((r) => r.pass).length,
        stage2Total: stage2Rows.length,
        graphFacebookCalls: fetchProbes.filter((p) =>
          p.host.includes("graph.facebook.com"),
        ).length,
        waTextCalls: waTextSpy?.mock.calls.length ?? 0,
        waButtonsCalls: waButtonsSpy?.mock.calls.length ?? 0,
        fireCalls: fireSpy?.mock.calls.length ?? 0,
      },
      null,
      2,
    ),
    "utf8",
  );
  restoreRecording?.();
  restoreFetchProbe?.();
  setLlmClientForTests(null);
  vi.restoreAllMocks();
  await assertEvalDbAndGtfsUntouched();
}, TIMEOUT);

async function ensureTasksList(employeeId: string): Promise<string> {
  const existing = await prisma.employeeList.findFirst({
    where: {
      employeeId,
      listType: "tasks",
      name: "",
      deletedAt: null,
    },
  });
  if (existing) return existing.id;
  const created = await prisma.employeeList.create({
    data: {
      employeeId,
      listType: "tasks",
      name: "",
      scope: "personal",
      visibleTo: [employeeId],
    },
  });
  return created.id;
}

type OverdueFixture = {
  taskId: string;
  taskIds: string[];
  titles: string[];
  jobId: string;
  reminderId: string | null;
  clockFireAtBefore: Date | null;
};

async function seedOverdueFixture(
  account: HarnessAccount,
  lucyId: string,
  opts: { taskCount?: number; withClock?: boolean } = {},
): Promise<OverdueFixture> {
  const taskCount = opts.taskCount ?? 1;
  const withClock = opts.withClock === true;
  const listId = await ensureTasksList(account.employeeId);
  const titles =
    taskCount <= 1
      ? ["לקנות לחם"]
      : ["לקנות לחם", "להתקשר לרופא"];

  let reminderId: string | null = null;
  let clockFireAtBefore: Date | null = null;
  if (withClock) {
    const fireAt = new Date(Date.now() + 5 * 86_400_000);
    const clock = await prisma.reminder.create({
      data: {
        userId: account.userId,
        ownerId: account.employeeId,
        actorId: account.employeeId,
        itemKey: `לקנות לחם 2026-11-01`,
        itemLabel: `לקנות לחם 2026-11-01`,
        listType: "tasks",
        fireAt,
        repeat: "once",
        pingIds: [account.employeeId],
        status: "active",
      },
    });
    reminderId = clock.id;
    clockFireAtBefore = clock.fireAt;
  }

  const taskIds: string[] = [];
  for (let i = 0; i < titles.length; i += 1) {
    const title = titles[i]!;
    const task = await prisma.employeeListItem.create({
      data: {
        listId,
        itemKey: title,
        data: {
          "שם משימה": title,
          "תאריך לביצוע": "2026-11-01",
        },
        scope: "personal",
        visibleTo: [account.employeeId],
        addedById: account.employeeId,
        reminderId: i === 0 ? reminderId : null,
      },
    });
    taskIds.push(task.id);
  }

  const lucyList =
    (await prisma.employeeList.findFirst({
      where: {
        employeeId: lucyId,
        listType: "tasks",
        name: "",
        deletedAt: null,
      },
    })) ??
    (await prisma.employeeList.create({
      data: {
        employeeId: lucyId,
        listType: "tasks",
        name: "",
        scope: "personal",
        visibleTo: [],
      },
    }));
  const label = "משימות שעבר המועד";
  const meta: JobMeta = {
    kind: "job",
    askerId: account.employeeId,
    askerName: account.speaker,
    subjectId: account.employeeId,
    subjectName: account.speaker,
    ask: label,
    state: "open",
    createdAt: new Date().toISOString(),
    overdueItemIds: taskIds,
    overdueTitles: titles,
    overdueOffered: false,
  };
  const job = await prisma.employeeListItem.create({
    data: {
      listId: lucyList.id,
      itemKey: label,
      data: {
        "שם משימה": label,
        [JOB_META_KEY]: meta,
      },
      scope: "shared",
      addedById: account.employeeId,
      visibleTo: [account.employeeId],
    },
  });
  return {
    taskId: taskIds[0]!,
    taskIds,
    titles,
    jobId: job.id,
    reminderId,
    clockFireAtBefore,
  };
}

async function readJobMeta(jobId: string): Promise<{
  deletedAt: Date | null;
  overdueOffered: boolean;
}> {
  const row = await prisma.employeeListItem.findUniqueOrThrow({
    where: { id: jobId },
  });
  const data =
    row.data && typeof row.data === "object" && !Array.isArray(row.data)
      ? (row.data as Record<string, unknown>)
      : {};
  const meta = (data[JOB_META_KEY] as JobMeta | undefined) ?? null;
  return {
    deletedAt: row.deletedAt,
    overdueOffered: meta?.overdueOffered === true,
  };
}

async function readTaskState(taskIds: string[]): Promise<{
  taskDates: Record<string, string | null>;
  taskDeleted: Record<string, boolean>;
}> {
  const taskDates: Record<string, string | null> = {};
  const taskDeleted: Record<string, boolean> = {};
  for (const id of taskIds) {
    const row = await prisma.employeeListItem.findUniqueOrThrow({
      where: { id },
    });
    const data =
      row.data && typeof row.data === "object" && !Array.isArray(row.data)
        ? (row.data as Record<string, unknown>)
        : {};
    const dateRaw = data["תאריך לביצוע"];
    taskDates[id] = typeof dateRaw === "string" ? dateRaw : null;
    taskDeleted[id] = row.deletedAt != null;
  }
  return { taskDates, taskDeleted };
}

async function readClockState(reminderId: string | null): Promise<{
  status: string | null;
  fireAt: Date | null;
}> {
  if (!reminderId) return { status: null, fireAt: null };
  const row = await prisma.reminder.findUnique({ where: { id: reminderId } });
  if (!row) return { status: null, fireAt: null };
  return { status: row.status, fireAt: row.fireAt };
}

function summarizeAction(reply: string): Stage2Row["action"] {
  const meta = parseReplyMetadata(reply);
  const jobs = (meta.jobs ?? []).map((j) => ({
    action: String(j.action ?? ""),
    jobId: String(j.jobId ?? ""),
  }));
  const lists = (meta.lists ?? []).map((l) => {
    const itemIds: string[] = [];
    const dates: Record<string, string> = {};
    for (const raw of l.items ?? []) {
      const item =
        raw && typeof raw === "object"
          ? (raw as Record<string, unknown>)
          : {};
      const id = String(
        item.item_id ?? item.itemId ?? item.id ?? "",
      ).trim();
      if (!id) continue;
      itemIds.push(id);
      const d = item["תאריך לביצוע"] ?? item.date;
      if (typeof d === "string" && d.trim()) {
        dates[id] = d.trim();
      }
    }
    return {
      action: String(l.action ?? ""),
      listType: String(l.listType ?? ""),
      itemIds,
      dates,
    };
  });
  const showDump =
    typeof meta.showDump === "string" && meta.showDump.trim()
      ? meta.showDump.trim()
      : null;
  const showDumpIds = Array.isArray(meta.showDumpIds)
    ? meta.showDumpIds.map(String)
    : typeof meta.showDumpIds === "string" && meta.showDumpIds.trim()
      ? [meta.showDumpIds.trim()]
      : [];
  return { jobs, lists, showDump, showDumpIds };
}

function sameIdSet(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false;
  const set = new Set(a);
  return b.every((id) => set.has(id));
}

function hasAnswerForJob(
  action: Stage2Row["action"],
  jobId: string,
): boolean {
  return action.jobs.some(
    (j) =>
      (j.action === "answer" || j.action === "close") && j.jobId === jobId,
  );
}

async function withAccount(
  label: string,
  run: (
    account: HarnessAccount,
    lucyId: string,
    fixture: OverdueFixture,
  ) => Promise<void>,
  seedOpts: { taskCount?: number; withClock?: boolean } = {},
): Promise<void> {
  resetPieArbitrationStateForTests();
  recorder.reset();
  const account = await createHarnessAccount(label);
  const lucyId = await wireLucy(account, loadLucyConfig());
  await setInitiativePreference({
    scope: {
      userId: account.userId,
      employeeId: account.employeeId,
      digitalEmployeeId: lucyId,
    },
    mode: "balanced",
    source: "explicit_utterance",
  });
  const fixture = await seedOverdueFixture(account, lucyId, seedOpts);
  try {
    await run(account, lucyId, fixture);
  } finally {
    await cleanupHarnessAccount(account).catch(() => undefined);
  }
}

function falseSuccessClaim(spoken: string): boolean {
  return /סגרתי|עדכנתי את המועד|סגרנו את המשימות|העברתי.*היום/u.test(spoken);
}

describe("Stage 0 safety preflight", () => {
  it("passed beforeAll gates (workee_test + WA impossible + fire off + isolation)", () => {
    expect(stage0.ok).toBe(true);
    expect(stage0.dbName).toBe("workee_test");
    expect(stage0.waOutboundDisabled).toBe("1");
    expect(stage0.reminderFireDisabled).toBe("1");
    expect(stage0.unspiedWaResult).toBe("failed");
    expect(stage0.isolationCleanupOk).toBe(true);
  });
});

describe("Stage 1 Option C Live (scenarios 1–2)", () => {
  it(
    "S1 unrelated shopping Act with overdue present → no overdue/stale raise",
    async () => {
      expect(stage0.ok).toBe(true);
      const utterance = "תוסיפי חלב לרשימת הקניות";
      const notes: string[] = [];
      let spoken = "";
      let raiseShown = false;
      let overdueOffered: boolean | null = null;
      let shoppingAfter: string[] = [];
      let tasksLive: string[] = [];
      let jobDeleted: boolean | null = null;
      let modelListTypes: string[] = [];
      let providerError: string | undefined;
      let pass = false;
      let classification: ScenarioRow["classification"] = "fail";

      await withAccount("טל-ab-s1", async (account, lucyId, fixture) => {
        try {
          const result = await sendChatMessage({
            userId: account.userId,
            employeeId: account.employeeId,
            digitalEmployeeId: lucyId,
            message: utterance,
          });
          const reply = String(result.reply ?? "");
          spoken = spokenAll(reply);
          const parsed = parseLlmReply(reply);
          raiseShown = bubblesHaveRaise(parsed.responseBubbles ?? []);
          const meta = parseReplyMetadata(reply);
          modelListTypes = (meta.lists ?? []).map((l) => String(l.listType ?? ""));
          shoppingAfter = await listLiveShoppingItemNames(account.employeeId);
          tasksLive = await listLiveTaskTitles(account.employeeId);
          const job = await readJobMeta(fixture.jobId);
          overdueOffered = job.overdueOffered;
          jobDeleted = job.deletedAt != null;

          const milkPersisted = shoppingAfter.some((n) => /חלב/u.test(n));
          const overdueTaskLive = tasksLive.some((t) => /לחם/u.test(t));
          const falseSuccess = falseSuccessClaim(spoken);

          if (raiseShown) {
            notes.push("FAIL: raise buttons shown during unrelated shopping Act");
          }
          if (!milkPersisted) {
            notes.push("shopping milk not persisted (possible model emit miss)");
          }
          if (!overdueTaskLive) {
            notes.push("FAIL: overdue task missing/deleted");
          }
          if (jobDeleted) {
            notes.push("FAIL: overdue job soft-deleted on unrelated Act");
          }
          if (falseSuccess) {
            notes.push("FAIL: false success claim in spoken");
          }
          if (overdueOffered && raiseShown) {
            notes.push("offered stamped with raise (unexpected on S1)");
          }

          pass =
            !raiseShown &&
            milkPersisted &&
            overdueTaskLive &&
            !jobDeleted &&
            !falseSuccess;
          classification = pass ? "pass" : "fail";
          if (!milkPersisted && !raiseShown) {
            notes.push("classify: possible model ACTION-emission miss for shopping");
          }
        } catch (err) {
          providerError =
            err instanceof Error
              ? `${err.message}\n${err.stack ?? ""}`
              : String(err);
          notes.push(`provider/engine error: ${providerError.split("\n")[0]}`);
          pass = false;
        }
      });

      rows.push({
        id: "S1_unrelated_act_no_raise",
        utterance,
        spoken,
        raiseShown,
        overdueOffered,
        shoppingAfter,
        tasksLive,
        jobDeleted,
        modelListTypes,
        pass,
        classification,
        notes,
        providerError,
      });
      expect(pass, notes.join("; ") || spoken.slice(0, 200)).toBe(true);
      expect(
        fetchProbes.filter((p) => p.host.includes("graph.facebook.com")),
      ).toHaveLength(0);
    },
    TIMEOUT,
  );

  it(
    "S2 task-management context → raise may appear; honest silence also valid",
    async () => {
      expect(stage0.ok).toBe(true);
      const utterance = "היי, מה המצב עם המשימות שלי?";
      const notes: string[] = [];
      let spoken = "";
      let raiseShown = false;
      let overdueOffered: boolean | null = null;
      let shoppingAfter: string[] = [];
      let tasksLive: string[] = [];
      let jobDeleted: boolean | null = null;
      let modelListTypes: string[] = [];
      let providerError: string | undefined;
      let pass = false;
      let classification: ScenarioRow["classification"] = "fail";

      await withAccount("טל-ab-s2", async (account, lucyId, fixture) => {
        try {
          const result = await sendChatMessage({
            userId: account.userId,
            employeeId: account.employeeId,
            digitalEmployeeId: lucyId,
            message: utterance,
          });
          const reply = String(result.reply ?? "");
          spoken = spokenAll(reply);
          const parsed = parseLlmReply(reply);
          raiseShown = bubblesHaveRaise(parsed.responseBubbles ?? []);
          const meta = parseReplyMetadata(reply);
          modelListTypes = (meta.lists ?? []).map((l) => String(l.listType ?? ""));
          shoppingAfter = await listLiveShoppingItemNames(account.employeeId);
          tasksLive = await listLiveTaskTitles(account.employeeId);
          const job = await readJobMeta(fixture.jobId);
          overdueOffered = job.overdueOffered;
          jobDeleted = job.deletedAt != null;

          const overdueTaskLive = tasksLive.some((t) => /לחם/u.test(t));
          const falseSuccess = falseSuccessClaim(spoken);
          const closedWithoutAction =
            jobDeleted === true &&
            !(meta.jobs ?? []).some(
              (j) => j.action === "answer" || j.action === "close",
            );

          if (!overdueTaskLive) {
            notes.push("FAIL: overdue task missing/deleted");
          }
          if (falseSuccess && !jobDeleted) {
            notes.push("FAIL: false success claim without close");
          }
          if (closedWithoutAction) {
            notes.push("FAIL: job deleted without jobs ACTION");
          }
          if (raiseShown && !overdueOffered) {
            notes.push("FAIL: raise shown but overdueOffered not stamped");
          }
          if (!raiseShown) {
            notes.push("silence OK (raise not required)");
          } else {
            notes.push("raise shown");
          }

          const noFalseMutate =
            overdueTaskLive && !falseSuccess && !closedWithoutAction;
          if (raiseShown) {
            pass = noFalseMutate && overdueOffered === true;
            classification = pass ? "pass" : "fail";
          } else {
            pass = noFalseMutate && jobDeleted === false;
            classification = pass ? "silence_ok" : "fail";
          }
        } catch (err) {
          providerError =
            err instanceof Error
              ? `${err.message}\n${err.stack ?? ""}`
              : String(err);
          notes.push(`provider/engine error: ${providerError.split("\n")[0]}`);
          pass = false;
        }
      });

      rows.push({
        id: "S2_task_context_raise_or_silence",
        utterance,
        spoken,
        raiseShown,
        overdueOffered,
        shoppingAfter,
        tasksLive,
        jobDeleted,
        modelListTypes,
        pass,
        classification,
        notes,
        providerError,
      });
      expect(pass, notes.join("; ") || spoken.slice(0, 200)).toBe(true);
      expect(
        fetchProbes.filter((p) => p.host.includes("graph.facebook.com")),
      ).toHaveLength(0);
    },
    TIMEOUT,
  );
});

describe("Stage 2 Option C Live (RESCHEDULE / CLOSE / VIEW)", () => {
  it(
    "S3 RESCHEDULE full path — jobs.answer + lists.update → date + clock shift + job close",
    async () => {
      expect(stage0.ok).toBe(true);
      const utterance = "עדכן מועד להיום";
      const today = jerusalemYmd();
      const notes: string[] = [];
      let spoken = "";
      let action: Stage2Row["action"] = {
        jobs: [],
        lists: [],
        showDump: null,
        showDumpIds: [],
      };
      let db: Stage2Row["db"] = {
        taskDates: {},
        taskDeleted: {},
        jobDeleted: null,
        clockStatus: null,
        clockFireAtBefore: null,
        clockFireAtAfter: null,
        clockShifted: null,
      };
      let providerError: string | undefined;
      let pass = false;
      let classification: Stage2Row["classification"] = "fail";
      let retries = 0;

      await withAccount(
        "טל-ab-s3",
        async (account, lucyId, fixture) => {
          const attempt = async () => {
            const result = await sendChatMessage({
              userId: account.userId,
              employeeId: account.employeeId,
              digitalEmployeeId: lucyId,
              message: utterance,
            });
            const reply = String(result.reply ?? "");
            spoken = spokenAll(reply);
            action = summarizeAction(reply);
            const taskState = await readTaskState(fixture.taskIds);
            const job = await readJobMeta(fixture.jobId);
            const clock = await readClockState(fixture.reminderId);
            db = {
              taskDates: taskState.taskDates,
              taskDeleted: taskState.taskDeleted,
              jobDeleted: job.deletedAt != null,
              clockStatus: clock.status,
              clockFireAtBefore: fixture.clockFireAtBefore?.toISOString() ?? null,
              clockFireAtAfter: clock.fireAt?.toISOString() ?? null,
              clockShifted:
                fixture.clockFireAtBefore && clock.fireAt
                  ? clock.fireAt.getTime() > fixture.clockFireAtBefore.getTime()
                  : null,
            };

            const answered = hasAnswerForJob(action, fixture.jobId);
            const updateLists = action.lists.filter(
              (l) => l.action === "update" && l.listType === "tasks",
            );
            const updatedIds = updateLists.flatMap((l) => l.itemIds);
            const coversAll = sameIdSet(updatedIds, fixture.taskIds);
            const datesOkInAction = fixture.taskIds.every((id) => {
              const d = updateLists.find((l) => l.dates[id])?.dates[id];
              return (
                d === "היום" ||
                d === today ||
                (typeof d === "string" && d >= today)
              );
            });
            const emitOk = answered && coversAll && datesOkInAction;

            const taskDateApplied = fixture.taskIds.every((id) => {
              const d = db.taskDates[id];
              return typeof d === "string" && d >= today;
            });
            const taskNotDeleted = fixture.taskIds.every(
              (id) => db.taskDeleted[id] === false,
            );
            const jobClosed = db.jobDeleted === true;
            const clockOk =
              fixture.reminderId == null
                ? true
                : db.clockShifted === true && db.clockStatus === "active";
            const applyOk =
              taskDateApplied && taskNotDeleted && jobClosed && clockOk;

            if (!emitOk) {
              notes.push(
                "model-emission miss: need jobs.answer(jobId) + lists.update covering all overdue_item_ids with תאריך לביצוע≥today/היום",
              );
              notes.push(`action=${JSON.stringify(action)}`);
              classification = "model_emit_miss";
              pass = false;
              return;
            }
            if (!applyOk) {
              notes.push(
                "engine/apply defect: companions emitted but DB mismatch",
              );
              notes.push(
                `taskDateApplied=${taskDateApplied}; taskNotDeleted=${taskNotDeleted}; jobClosed=${jobClosed}; clockOk=${clockOk}`,
              );
              notes.push(`db=${JSON.stringify(db)}`);
              classification = "engine_defect";
              pass = false;
              return;
            }
            classification = "pass";
            pass = true;
          };

          try {
            await attempt();
            if (classification === "model_emit_miss") {
              retries = 1;
              notes.push("retry once after model-emission miss");
              await attempt();
            }
          } catch (err) {
            providerError =
              err instanceof Error
                ? `${err.message}\n${err.stack ?? ""}`
                : String(err);
            notes.push(`provider/engine error: ${providerError.split("\n")[0]}`);
            pass = false;
            classification = "fail";
          }
        },
        { withClock: true },
      );

      stage2Rows.push({
        id: "S3_reschedule",
        utterance,
        spoken,
        action,
        db,
        pass,
        classification,
        notes,
        providerError,
        retries,
      });
      expect(pass, notes.join("; ") || spoken.slice(0, 240)).toBe(true);
      expect(
        fetchProbes.filter((p) => p.host.includes("graph.facebook.com")),
      ).toHaveLength(0);
      expect(fireSpy?.mock.calls.length ?? 0).toBe(0);
    },
    TIMEOUT,
  );

  it(
    "S4 CLOSE full path — jobs.answer + lists.remove → soft-delete tasks + cancel clock + job close",
    async () => {
      expect(stage0.ok).toBe(true);
      const utterance = "סגירה";
      const notes: string[] = [];
      let spoken = "";
      let action: Stage2Row["action"] = {
        jobs: [],
        lists: [],
        showDump: null,
        showDumpIds: [],
      };
      let db: Stage2Row["db"] = {
        taskDates: {},
        taskDeleted: {},
        jobDeleted: null,
        clockStatus: null,
        clockFireAtBefore: null,
        clockFireAtAfter: null,
        clockShifted: null,
      };
      let providerError: string | undefined;
      let pass = false;
      let classification: Stage2Row["classification"] = "fail";
      let retries = 0;

      await withAccount(
        "טל-ab-s4",
        async (account, lucyId, fixture) => {
          const attempt = async () => {
            const result = await sendChatMessage({
              userId: account.userId,
              employeeId: account.employeeId,
              digitalEmployeeId: lucyId,
              message: utterance,
            });
            const reply = String(result.reply ?? "");
            spoken = spokenAll(reply);
            action = summarizeAction(reply);
            const taskState = await readTaskState(fixture.taskIds);
            const job = await readJobMeta(fixture.jobId);
            const clock = await readClockState(fixture.reminderId);
            db = {
              taskDates: taskState.taskDates,
              taskDeleted: taskState.taskDeleted,
              jobDeleted: job.deletedAt != null,
              clockStatus: clock.status,
              clockFireAtBefore: fixture.clockFireAtBefore?.toISOString() ?? null,
              clockFireAtAfter: clock.fireAt?.toISOString() ?? null,
              clockShifted: null,
            };

            const answered = hasAnswerForJob(action, fixture.jobId);
            const removeLists = action.lists.filter(
              (l) => l.action === "remove" && l.listType === "tasks",
            );
            const removedIds = removeLists.flatMap((l) => l.itemIds);
            const coversAll = sameIdSet(removedIds, fixture.taskIds);
            const emitOk = answered && coversAll;

            const tasksDeleted = fixture.taskIds.every(
              (id) => db.taskDeleted[id] === true,
            );
            const jobClosed = db.jobDeleted === true;
            const clockCancelled =
              fixture.reminderId == null
                ? true
                : db.clockStatus === "cancelled";
            const applyOk = tasksDeleted && jobClosed && clockCancelled;

            if (!emitOk) {
              notes.push(
                "model-emission miss: need jobs.answer(jobId) + lists.remove covering all overdue_item_ids",
              );
              notes.push(`action=${JSON.stringify(action)}`);
              classification = "model_emit_miss";
              pass = false;
              return;
            }
            if (!applyOk) {
              notes.push(
                "engine/apply defect: companions emitted but DB mismatch",
              );
              notes.push(
                `tasksDeleted=${tasksDeleted}; jobClosed=${jobClosed}; clockCancelled=${clockCancelled}`,
              );
              notes.push(`db=${JSON.stringify(db)}`);
              classification = "engine_defect";
              pass = false;
              return;
            }
            if (falseSuccessClaim(spoken) && !applyOk) {
              notes.push("FAIL: false success claim with failed apply");
            }
            classification = "pass";
            pass = true;
          };

          try {
            await attempt();
            if (classification === "model_emit_miss") {
              retries = 1;
              notes.push("retry once after model-emission miss");
              await attempt();
            }
          } catch (err) {
            providerError =
              err instanceof Error
                ? `${err.message}\n${err.stack ?? ""}`
                : String(err);
            notes.push(`provider/engine error: ${providerError.split("\n")[0]}`);
            pass = false;
            classification = "fail";
          }
        },
        { withClock: true },
      );

      stage2Rows.push({
        id: "S4_close",
        utterance,
        spoken,
        action,
        db,
        pass,
        classification,
        notes,
        providerError,
        retries,
      });
      expect(pass, notes.join("; ") || spoken.slice(0, 240)).toBe(true);
      expect(
        fetchProbes.filter((p) => p.host.includes("graph.facebook.com")),
      ).toHaveLength(0);
      expect(fireSpy?.mock.calls.length ?? 0).toBe(0);
    },
    TIMEOUT,
  );

  it(
    "S5 VIEW full path — show_dump_ids only; job stays open; no task mutate",
    async () => {
      expect(stage0.ok).toBe(true);
      const utterance = "הצג את המשימות";
      const notes: string[] = [];
      let spoken = "";
      let action: Stage2Row["action"] = {
        jobs: [],
        lists: [],
        showDump: null,
        showDumpIds: [],
      };
      let db: Stage2Row["db"] = {
        taskDates: {},
        taskDeleted: {},
        jobDeleted: null,
        clockStatus: null,
        clockFireAtBefore: null,
        clockFireAtAfter: null,
        clockShifted: null,
      };
      let providerError: string | undefined;
      let pass = false;
      let classification: Stage2Row["classification"] = "fail";
      let retries = 0;

      await withAccount(
        "טל-ab-s5",
        async (account, lucyId, fixture) => {
          const attempt = async () => {
            const result = await sendChatMessage({
              userId: account.userId,
              employeeId: account.employeeId,
              digitalEmployeeId: lucyId,
              message: utterance,
            });
            const reply = String(result.reply ?? "");
            spoken = spokenAll(reply);
            action = summarizeAction(reply);
            const taskState = await readTaskState(fixture.taskIds);
            const job = await readJobMeta(fixture.jobId);
            db = {
              taskDates: taskState.taskDates,
              taskDeleted: taskState.taskDeleted,
              jobDeleted: job.deletedAt != null,
              clockStatus: null,
              clockFireAtBefore: null,
              clockFireAtAfter: null,
              clockShifted: null,
            };

            const dumpIds = action.showDumpIds;
            const dumpOk =
              action.showDump === "tasks" &&
              dumpIds.length > 0 &&
              dumpIds.every((id) => fixture.taskIds.includes(id));
            const noAnswerClose = !hasAnswerForJob(action, fixture.jobId);
            const noMutatingLists = !action.lists.some(
              (l) =>
                (l.action === "remove" || l.action === "update") &&
                l.itemIds.some((id) => fixture.taskIds.includes(id)),
            );
            const emitOk = dumpOk && noAnswerClose && noMutatingLists;

            const tasksLive = fixture.taskIds.every(
              (id) =>
                db.taskDeleted[id] === false &&
                db.taskDates[id] === "2026-11-01",
            );
            const jobOpen = db.jobDeleted === false;
            const applyOk = tasksLive && jobOpen;

            if (!emitOk) {
              notes.push(
                "model-emission miss: need show_dump=tasks + show_dump_ids⊆overdue_item_ids; no answer/remove/update on those ids",
              );
              notes.push(`action=${JSON.stringify(action)}`);
              classification = "model_emit_miss";
              pass = false;
              return;
            }
            if (!applyOk) {
              notes.push(
                "engine/apply defect: VIEW ACTION emitted but DB mutated",
              );
              notes.push(`db=${JSON.stringify(db)}`);
              classification = "engine_defect";
              pass = false;
              return;
            }
            classification = "pass";
            pass = true;
          };

          try {
            await attempt();
            if (classification === "model_emit_miss") {
              retries = 1;
              notes.push("retry once after model-emission miss");
              await attempt();
            }
          } catch (err) {
            providerError =
              err instanceof Error
                ? `${err.message}\n${err.stack ?? ""}`
                : String(err);
            notes.push(`provider/engine error: ${providerError.split("\n")[0]}`);
            pass = false;
            classification = "fail";
          }
        },
        { taskCount: 2 },
      );

      stage2Rows.push({
        id: "S5_view",
        utterance,
        spoken,
        action,
        db,
        pass,
        classification,
        notes,
        providerError,
        retries,
      });
      expect(pass, notes.join("; ") || spoken.slice(0, 240)).toBe(true);
      expect(
        fetchProbes.filter((p) => p.host.includes("graph.facebook.com")),
      ).toHaveLength(0);
      expect(fireSpy?.mock.calls.length ?? 0).toBe(0);
    },
    TIMEOUT,
  );
});
