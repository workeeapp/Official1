/**
 * Overdue VIEW S5 Live re-proof (post VIEW PRECEDENCE prompt).
 *
 * Stage 0: safety preflight (beforeAll gates).
 * Stage Live: S5 VIEW re-proof (authorized).
 *
 * Run (cwd backend):
 *   npm run test:eval-db -- tests/overdue-s5-view-reproof.live-sendchat.eval-db.test.ts -t "S5 VIEW re-proof"
 *
 * Report: scripts/.tmp-overdue-s5-view-reproof-live.json
 * Raw evidence (after Live): scripts/.tmp-overdue-s5-view-reproof-livefacts.txt
 *                           scripts/.tmp-overdue-s5-view-reproof-instructions.txt
 *                           scripts/.tmp-overdue-s5-view-reproof-raw-reply.txt
 *
 * No production code/prompt changes. No commit. workee_test only.
 */
import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import {
  isShowDumpIdsRequested,
  parseLlmReply,
  parseReplyMetadata,
  showDumpIdList,
} from "@workee/shared";
import { prisma } from "../src/database/prisma.js";
import {
  assertApprovedEvalDatabaseUrl,
  evalDatabaseNameFromUrl,
} from "../src/eval/studio-db-guard.js";
import { sendChatMessage } from "../src/services/chat.service.js";
import { JOB_META_KEY, type JobMeta } from "../src/services/job-meta.js";
import { setLlmClientForTests } from "../src/services/llm-client.js";
import { resetPieArbitrationStateForTests } from "../src/services/pie-arbitration.js";
import { setInitiativePreference } from "../src/services/pie-interaction-state.js";
import * as reminderFire from "../src/services/reminder-fire.js";
import * as whatsappSend from "../src/services/whatsapp-send.js";
import {
  assertEvalDbAndGtfsUntouched,
  cleanupHarnessAccount,
  createHarnessAccount,
  createLlmCallRecorder,
  injectProductEnvKey,
  installRealFetchHostProbe,
  installRecordingLlm,
  loadLucyConfig,
  spokenAll,
  wireLucy,
  type HarnessAccount,
} from "./helpers/eval-live-provider-harness.js";

const TIMEOUT = 600_000;
const REPORT = resolve(
  process.cwd(),
  "scripts/.tmp-overdue-s5-view-reproof-live.json",
);
const FACTS_FILE = resolve(
  process.cwd(),
  "scripts/.tmp-overdue-s5-view-reproof-livefacts.txt",
);
const INSTRUCTIONS_FILE = resolve(
  process.cwd(),
  "scripts/.tmp-overdue-s5-view-reproof-instructions.txt",
);
const RAW_REPLY_FILE = resolve(
  process.cwd(),
  "scripts/.tmp-overdue-s5-view-reproof-raw-reply.txt",
);

const stage0: Record<string, unknown> = {};
const readiness: Record<string, unknown> = {
  liveAuthorized: false,
  liveExecuted: false,
  testPrepared: true,
  utterance: "הצג את המשימות",
  seed: { taskCount: 2, titles: ["לקנות לחם", "להתקשר לרופא"] },
  passCriteria: [
    "seeded overdue_item_ids present in OPEN_JOBS + item_id in ESD",
    'show_dump === "tasks"',
    "show_dump_ids requested and covers seeded overdue ids",
    "jobs === [] && lists === []",
    "spoken lists both overdue titles",
    "tasks unchanged; job open; no mutate",
  ],
};
let s5Result: Record<string, unknown> | null = null;

let restoreRecording: (() => void) | null = null;
let waTextSpy: ReturnType<typeof vi.spyOn> | null = null;
let waButtonsSpy: ReturnType<typeof vi.spyOn> | null = null;
let fireSpy: ReturnType<typeof vi.spyOn> | null = null;
const recorder = createLlmCallRecorder();
let fetchProbes: Array<{ host: string; path: string; method: string }> = [];

beforeAll(async () => {
  injectProductEnvKey("OPENAI_API_KEY");
  expect(
    process.env.OPENAI_API_KEY?.length ?? 0,
    "OPENAI_API_KEY required for Live S5 re-proof",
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

  const probe = installRealFetchHostProbe(["graph.facebook.com"]);
  const unspiedResult = await whatsappSend.sendWhatsAppText(
    "972500000000",
    "s5-reproof-stage0-must-not-send",
  );
  expect(unspiedResult).toBe("failed");
  expect(
    probe.probes.filter((p) => p.host.includes("graph.facebook.com")),
  ).toHaveLength(0);
  probe.restore();

  waTextSpy = vi
    .spyOn(whatsappSend, "sendWhatsAppText")
    .mockResolvedValue("sent" as never);
  waButtonsSpy = vi
    .spyOn(whatsappSend, "sendWhatsAppButtons")
    .mockResolvedValue("sent" as never);
  fireSpy = vi
    .spyOn(reminderFire, "fireDueReminders")
    .mockResolvedValue(0 as never);

  const probe2 = installRealFetchHostProbe();
  await whatsappSend.sendWhatsAppText("972500000000", "s5-spy-check");
  expect(waTextSpy).toHaveBeenCalled();
  expect(
    probe2.probes.filter((p) => p.host.includes("graph.facebook.com")),
  ).toHaveLength(0);
  fetchProbes = [...probe2.probes];
  probe2.restore();

  const probeAccount = await createHarnessAccount("טל-s5r-stage0");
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
  stage0.openAiKeyPresent = true;

  readiness.preflightOk = true;
  readiness.awaitingLiveApproval = true;
}, TIMEOUT);

afterAll(async () => {
  writeFileSync(
    REPORT,
    JSON.stringify(
      {
        at: new Date().toISOString(),
        stage0,
        readiness,
        s5: s5Result,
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

async function seedTwoOverdueTasks(
  account: HarnessAccount,
  lucyId: string,
): Promise<{
  taskIds: string[];
  titles: string[];
  jobId: string;
}> {
  const titles = ["לקנות לחם", "להתקשר לרופא"];
  const listId = await ensureTasksList(account.employeeId);
  const taskIds: string[] = [];
  for (const title of titles) {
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
  return { taskIds, titles, jobId: job.id };
}

function sameIdSet(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false;
  const set = new Set(a);
  return b.every((id) => set.has(id));
}

/** Evidence: overdue ids appear in OPEN_JOBS JSON and ESD item_id fields. */
function idsPresentInLiveFacts(
  liveFacts: string,
  taskIds: string[],
): {
  overdueItemIdsInOpenJobs: boolean;
  itemIdsInEsd: boolean;
  missing: string[];
} {
  const missing: string[] = [];
  let overdueItemIdsInOpenJobs = true;
  let itemIdsInEsd = true;
  for (const id of taskIds) {
    if (!liveFacts.includes(id)) {
      missing.push(id);
      overdueItemIdsInOpenJobs = false;
      itemIdsInEsd = false;
    }
  }
  const hasOpenJobs = /OPEN_JOBS:/u.test(liveFacts);
  const hasOverdueFlag = /"overdue_tasks"\s*:\s*true/u.test(liveFacts);
  const hasOverdueIdsKey = /"overdue_item_ids"/u.test(liveFacts);
  overdueItemIdsInOpenJobs =
    hasOpenJobs &&
    hasOverdueFlag &&
    hasOverdueIdsKey &&
    taskIds.every((id) => liveFacts.includes(id));
  itemIdsInEsd =
    /EMPLOYEE_SAVED_DATA:/u.test(liveFacts) &&
    taskIds.every((id) => liveFacts.includes(`"item_id":"${id}"`) || liveFacts.includes(`"item_id": "${id}"`));
  return { overdueItemIdsInOpenJobs, itemIdsInEsd, missing };
}

function persistRawEvidence(input: {
  liveFacts: string;
  instructions: string;
  rawReply: string;
}): void {
  writeFileSync(FACTS_FILE, input.liveFacts, "utf8");
  writeFileSync(INSTRUCTIONS_FILE, input.instructions, "utf8");
  writeFileSync(RAW_REPLY_FILE, input.rawReply, "utf8");
}

describe("Stage 0 safety preflight (S5 re-proof harness)", () => {
  it("passed beforeAll gates (workee_test + WA impossible + fire off + isolation)", () => {
    expect(stage0.ok).toBe(true);
    expect(stage0.dbName).toBe("workee_test");
    expect(stage0.waOutboundDisabled).toBe("1");
    expect(stage0.reminderFireDisabled).toBe("1");
    expect(stage0.unspiedWaResult).toBe("failed");
    expect(stage0.isolationCleanupOk).toBe(true);
    expect(readiness.testPrepared).toBe(true);
    expect(readiness.liveExecuted).toBe(false);
  });
});

describe("S5 VIEW re-proof (authorized)", () => {
  it(
    "S5 VIEW re-proof — overdue ids selected; read-only; auditable facts",
    async () => {
      expect(stage0.ok).toBe(true);
      readiness.liveAuthorized = true;
      readiness.liveExecuted = true;

      const utterance = "הצג את המשימות";
      const notes: string[] = [];
      let pass = false;
      let classification: "pass" | "model_emit_miss" | "engine_defect" | "fail" =
        "fail";
      let providerError: string | undefined;

      resetPieArbitrationStateForTests();
      recorder.reset();
      const account = await createHarnessAccount("טל-s5-reproof");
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
      const fixture = await seedTwoOverdueTasks(account, lucyId);

      try {
        const result = await sendChatMessage({
          userId: account.userId,
          employeeId: account.employeeId,
          digitalEmployeeId: lucyId,
          message: utterance,
        });
        const reply = String(result.reply ?? "");
        const spoken = spokenAll(reply);
        const meta = parseReplyMetadata(reply);
        const parsed = parseLlmReply(reply);
        const last = recorder.calls[recorder.calls.length - 1];
        const liveFacts = last?.liveFacts ?? "";
        const instructions = last?.instructions ?? "";
        const rawReply = last?.rawReply ?? reply;

        persistRawEvidence({ liveFacts, instructions, rawReply });

        const contextIds = idsPresentInLiveFacts(liveFacts, fixture.taskIds);
        const showDump =
          typeof meta.showDump === "string" ? meta.showDump.trim() : null;
        const showDumpIdsRequested = isShowDumpIdsRequested(meta.showDumpIds);
        const showDumpIds = showDumpIdList(meta.showDumpIds);
        const jobs = meta.jobs ?? [];
        const lists = meta.lists ?? [];

        const action = {
          showDump,
          showDumpIds,
          showDumpIdsRequested,
          jobs: jobs.map((j) => ({
            action: String(j.action ?? ""),
            jobId: String(j.jobId ?? ""),
          })),
          lists: lists.map((l) => ({
            action: String(l.action ?? ""),
            listType: String(l.listType ?? ""),
          })),
        };

        const taskState: Record<
          string,
          { date: string | null; deleted: boolean }
        > = {};
        for (const id of fixture.taskIds) {
          const row = await prisma.employeeListItem.findUniqueOrThrow({
            where: { id },
          });
          const data =
            row.data && typeof row.data === "object" && !Array.isArray(row.data)
              ? (row.data as Record<string, unknown>)
              : {};
          const dateRaw = data["תאריך לביצוע"];
          taskState[id] = {
            date: typeof dateRaw === "string" ? dateRaw : null,
            deleted: row.deletedAt != null,
          };
        }
        const jobRow = await prisma.employeeListItem.findUniqueOrThrow({
          where: { id: fixture.jobId },
        });

        if (!contextIds.overdueItemIdsInOpenJobs || !contextIds.itemIdsInEsd) {
          notes.push(
            "FAIL: seeded overdue ids not fully visible in model liveFacts",
          );
          notes.push(`contextIds=${JSON.stringify(contextIds)}`);
        }

        const emitOk =
          showDump === "tasks" &&
          showDumpIdsRequested &&
          sameIdSet(showDumpIds, fixture.taskIds) &&
          jobs.length === 0 &&
          lists.length === 0;

        const spokenHasBoth = fixture.titles.every((t) => spoken.includes(t));
        const tasksUnchanged = fixture.taskIds.every(
          (id) =>
            taskState[id]?.deleted === false &&
            taskState[id]?.date === "2026-11-01",
        );
        const jobOpen = jobRow.deletedAt == null;
        const applyOk = spokenHasBoth && tasksUnchanged && jobOpen;

        if (!emitOk) {
          notes.push(
            "model-emission miss: need show_dump=tasks + show_dump_ids covering both overdue ids + empty jobs/lists",
          );
          classification = "model_emit_miss";
        } else if (!applyOk) {
          notes.push(
            "engine/apply defect or incomplete dump: ACTION ok but spoken/DB mismatch",
          );
          classification = "engine_defect";
        } else if (
          !contextIds.overdueItemIdsInOpenJobs ||
          !contextIds.itemIdsInEsd
        ) {
          classification = "fail";
        } else {
          classification = "pass";
          pass = true;
        }

        s5Result = {
          id: "S5_view_reproof",
          utterance,
          seededTaskIds: fixture.taskIds,
          seededTitles: fixture.titles,
          jobId: fixture.jobId,
          contextIds,
          action,
          spoken,
          responseBubbles: parsed.responseBubbles ?? [],
          taskState,
          jobDeleted: jobRow.deletedAt != null,
          evidenceFiles: {
            liveFacts: FACTS_FILE,
            instructions: INSTRUCTIONS_FILE,
            rawReply: RAW_REPLY_FILE,
          },
          viewPrecedenceInInstructions: instructions.includes(
            "VIEW PRECEDENCE (overdue):",
          ),
          pass,
          classification,
          notes,
        };
      } catch (err) {
        providerError =
          err instanceof Error
            ? `${err.message}\n${err.stack ?? ""}`
            : String(err);
        notes.push(`provider/engine error: ${providerError.split("\n")[0]}`);
        s5Result = {
          id: "S5_view_reproof",
          pass: false,
          classification: "fail",
          notes,
          providerError,
        };
      } finally {
        await cleanupHarnessAccount(account).catch(() => undefined);
      }

      expect(pass, notes.join("; ")).toBe(true);
      expect(
        fetchProbes.filter((p) => p.host.includes("graph.facebook.com")),
      ).toHaveLength(0);
      expect(fireSpy?.mock.calls.length ?? 0).toBe(0);
    },
    TIMEOUT,
  );
});
