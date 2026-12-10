/**
 * Narrow Live follow-up: Hebrew Mashov mashov_new watch + on_trigger_actions.
 * Real sendChatMessage (model-in-the-loop) on workee_test :5436.
 * Mashov grades are controlled fixtures (loadComposeFacts spy) — no Mashov API,
 * no real student data, no WhatsApp Graph, no production watches.
 *
 *   npm run test:eval-db -- tests/generic-monitoring-mashov-trigger.live-sendchat.eval-db.test.ts
 */
import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { parseComposeCondition, parseReplyMetadata } from "@workee/shared";
import { resetEnvCache } from "../src/config/env.js";
import * as envConfig from "../src/config/env.js";
import { prisma } from "../src/database/prisma.js";
import { assertApprovedEvalDatabaseUrl } from "../src/eval/studio-db-guard.js";
import * as composeFacts from "../src/services/compose-facts.js";
import { sendChatMessage } from "../src/services/chat.service.js";
import { setLlmClientForTests } from "../src/services/llm-client.js";
import * as reminderFire from "../src/services/reminder-fire.js";
import * as whatsappSend from "../src/services/whatsapp-send.js";
import {
  parseWatchTriggerExecLedger,
  parseWatchTriggerPackage,
} from "../src/services/watch-trigger-actions.service.js";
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
} from "./helpers/eval-live-provider-harness.js";

const TIMEOUT = 360_000;
const PHONE = "972500009991";
const REPORT = resolve(
  process.cwd(),
  "scripts/.tmp-generic-monitoring-mashov-live.json",
);

type GradeFixture = { fp: string; body: string };

let grade: GradeFixture = {
  fp: "fp-mashov-baseline-live",
  body: "אין ציון חדש (קו בסיס לבדיקה)",
};

async function fireDueForEval(now = new Date()): Promise<number> {
  const baseline = envConfig.getEnv();
  const spy = vi.spyOn(envConfig, "getEnv").mockReturnValue({
    ...baseline,
    NODE_ENV: "development",
    WHATSAPP_ACCESS_TOKEN: "test-token",
    WHATSAPP_PHONE_NUMBER_ID: "test-phone-id",
  });
  try {
    return await reminderFire.fireDueReminders(now);
  } finally {
    spy.mockRestore();
  }
}

describe("Generic Monitoring — Live Mashov mashov_new + deferred task", () => {
  beforeAll(async () => {
    assertApprovedEvalDatabaseUrl(process.env.DATABASE_URL);
    expect(process.env.WORKEE_EVAL_ENV_LOCKED).toBe("1");
    expect(process.env.WORKEE_DISABLE_WHATSAPP_OUTBOUND).toBe("1");
    const url = new URL(process.env.DATABASE_URL!);
    expect(url.hostname).toBe("127.0.0.1");
    expect(url.port).toBe("5436");
    expect(url.pathname.endsWith("/workee_test")).toBe(true);
    const key = injectProductEnvKey("OPENAI_API_KEY");
    expect(key.present, "OPENAI_API_KEY required").toBe(true);
    injectProductEnvKey("OPENAI_MODEL");
    resetEnvCache();
    await assertEvalDbAndGtfsUntouched();
  });

  afterAll(() => {
    setLlmClientForTests(null);
    vi.restoreAllMocks();
  });

  it(
    "Hebrew NL → mashov_new watch + on_trigger_actions; two grade fingerprints",
    async () => {
      vi.spyOn(whatsappSend, "sendWhatsAppText").mockResolvedValue("sent");
      const sendButtons = vi
        .spyOn(whatsappSend, "sendWhatsAppButtons")
        .mockResolvedValue("sent");
      vi.spyOn(reminderFire, "scheduleSoon").mockImplementation(() => undefined);
      vi.spyOn(composeFacts, "loadComposeFacts").mockImplementation(async (input) => {
        if (String(input.composeSource ?? "") === "mashov") {
          return {
            kind: "mashov" as const,
            facts: grade.body,
            factsLabel: "Mashov (fixture)",
            fixedBody: grade.body,
            eval: { mashovFingerprint: grade.fp },
          };
        }
        return { kind: "creative" as const, facts: "", factsLabel: "" };
      });

      const account = await createHarnessAccount("טל-mashov-live");
      const recorder = createLlmCallRecorder();
      const restoreRecording = installRecordingLlm(recorder);
      const report: Record<string, unknown> = { at: new Date().toISOString() };
      try {
        await prisma.employee.update({
          where: { id: account.employeeId },
          data: { phone: PHONE, isOwner: true },
        });
        const user = await prisma.user.findUniqueOrThrow({
          where: { id: account.userId },
          select: { consentPending: true },
        });
        expect(user.consentPending).toBe(false);

        const lucyId = await wireLucy(account, loadLucyConfig());
        // Fixture login filings only — not a real student, school, or Mashov session.
        // Lets the model emit the watch instead of stopping on a credentials ask.
        await prisma.employeeFiling.createMany({
          data: [
            {
              employeeId: account.employeeId,
              addedById: account.employeeId,
              itemName: "תעודת זהות למשוב",
              itemInfo: "000000018",
              itemDescription: "fixture-not-a-real-id",
              visibleTo: [account.employeeId],
            },
            {
              employeeId: account.employeeId,
              addedById: account.employeeId,
              itemName: "סיסמת משוב",
              itemInfo: "fixture-only",
              itemDescription: "fixture-not-a-real-password",
              visibleTo: [account.employeeId],
            },
            {
              employeeId: account.employeeId,
              addedById: account.employeeId,
              itemName: "שם בית ספר למשוב",
              itemInfo: "בית ספר לבדיקה",
              itemDescription: "fixture",
              visibleTo: [account.employeeId],
            },
            {
              employeeId: account.employeeId,
              addedById: account.employeeId,
              itemName: "שנת לימודים למשוב",
              itemInfo: "2026",
              itemDescription: "fixture",
              visibleTo: [account.employeeId],
            },
            {
              employeeId: account.employeeId,
              addedById: account.employeeId,
              itemName: "ילד במשוב",
              itemInfo: "יואב",
              itemDescription: "fixture child label",
              visibleTo: [account.employeeId],
            },
          ],
        });
        const utterance =
          "כשיש ציון חדש במשוב של יואב, תעקבי אחרי זה ברציפות, ותוסיפי לי משימה בשם «לחגוג עם יואב» רק אחרי שמופיע ציון חדש. אל תוסיפי את המשימה עכשיו.";

        const startIdx = recorder.calls.length;
        const res = await sendChatMessage({
          userId: account.userId,
          employeeId: account.employeeId,
          digitalEmployeeId: lucyId,
          message: utterance,
        });
        const spoken = spokenAll(String(res.reply ?? ""));
        const rawReply = recorder.calls[startIdx]?.rawReply ?? "";
        const rawMeta = parseReplyMetadata(rawReply);

        const row = await prisma.reminder.findFirst({
          where: {
            userId: account.userId,
            status: "active",
            composeSource: "mashov",
          },
          orderBy: { createdAt: "desc" },
        });
        const cond = row
          ? parseComposeCondition(row.composeCondition)
          : null;
        const pkg = row ? parseWatchTriggerPackage(row.onTriggerActions) : null;

        const cp = captureMainLiveTurnCheckpoints({
          suiteId: "generic-monitoring-mashov-live",
          caseId: "M1_mashov_deferred_he",
          calls: recorder.calls.slice(startIdx),
          utterance,
          finalReply: spoken,
          applied: {
            reminderId: row?.id ?? null,
            conditionType: cond?.type ?? null,
            onTrigger: Boolean(pkg),
          },
          artifactsDir: resolve(process.cwd(), "scripts"),
          filePrefix: ".tmp-generic-monitoring-mashov-live-cp",
        });

        report.capture = {
          spoken: spoken.slice(0, 400),
          modelConditionTypes: (rawMeta.reminders ?? []).map(
            (r) => r.composeCondition?.type ?? null,
          ),
          modelDeferredLists: (rawMeta.reminders ?? []).map(
            (r) => r.onTriggerActions?.lists?.length ?? 0,
          ),
          persisted: row
            ? {
                id: row.id,
                itemLabel: row.itemLabel,
                composePlace: row.composePlace,
                composeAspects: row.composeAspects,
                watchOnce: row.watchOnce,
                condition: row.composeCondition,
                lastReportSha: row.lastReportSha,
                ownerId: row.ownerId,
                actorId: row.actorId,
                pingIds: row.pingIds,
              }
            : null,
          package: pkg,
          cp: cp.checkpoints
            ? {
                cp1: cp.checkpoints.cp1.status,
                cp2: cp.checkpoints.cp2.status,
                cp3: cp.checkpoints.cp3.status,
              }
            : null,
        };

        expect(row, `no mashov watch persisted. spoken=${spoken.slice(0, 240)}`).toBeTruthy();
        expect(cond?.type).toBe("mashov_new");
        if (cond?.type === "mashov_new") {
          expect(cond.child ?? row!.composePlace).toMatch(/יואב/);
        }
        expect(pkg, "on_trigger_actions package missing").toBeTruthy();
        expect(pkg!.ownerEmployeeId).toBe(account.employeeId);
        expect(pkg!.actorEmployeeId).toBe(pkg!.ownerEmployeeId);
        expect(pkg!.actions[0]!.kind).toBe("lists.add");
        expect(pkg!.actions[0]!.list.listType).toBe("tasks");
        expect(pkg!.actions[0]!.list.targets).toEqual([]);

        const taskTitle = String(
          (pkg!.actions[0]!.list.items[0] as Record<string, unknown>)["שם משימה"] ??
            "",
        ).trim();
        expect(taskTitle.length).toBeGreaterThan(0);

        const countTitle = async () => {
          const items = await prisma.employeeListItem.findMany({
            where: {
              deletedAt: null,
              list: {
                employeeId: account.employeeId,
                listType: "tasks",
                deletedAt: null,
              },
            },
            select: { data: true, itemKey: true },
          });
          return items.filter((item) =>
            JSON.stringify(item).includes(taskTitle),
          ).length;
        };

        expect(await countTitle(), "deferred task must not exist before fire").toBe(0);

        await prisma.reminder.update({
          where: { id: row!.id },
          data: {
            fireAt: new Date(Date.now() - 60_000),
            sendStatus: "pending",
            status: "active",
            lastReportSha: "fp-mashov-baseline-live",
          },
        });

        grade = {
          fp: "fp-mashov-live-grade-a",
          body: "ציון בדיקה (fixture) ליואב: מתמטיקה 90",
        };
        sendButtons.mockClear();
        await fireDueForEval(new Date());
        const afterA = await prisma.reminder.findUniqueOrThrow({
          where: { id: row!.id },
        });
        const ledgerA = parseWatchTriggerExecLedger(afterA.onTriggerExec);
        const eventA = ledgerA.events["fp-mashov-live-grade-a"];
        const attemptsA = await prisma.deliveryAttempt.count({
          where: { userId: account.userId, purpose: "reminder_fire" },
        });
        const tasksAfterA = await countTitle();

        grade = {
          fp: "fp-mashov-live-grade-b",
          body: "ציון בדיקה (fixture) ליואב: אנגלית 96",
        };
        await prisma.reminder.update({
          where: { id: row!.id },
          data: {
            fireAt: new Date(Date.now() - 30_000),
            sendStatus: "pending",
            status: "active",
          },
        });
        const buttonsBeforeB = sendButtons.mock.calls.length;
        await fireDueForEval(new Date());
        const afterB = await prisma.reminder.findUniqueOrThrow({
          where: { id: row!.id },
        });
        const ledgerB = parseWatchTriggerExecLedger(afterB.onTriggerExec);
        const eventB = ledgerB.events["fp-mashov-live-grade-b"];
        const actionB = Object.values(eventB?.actions ?? {})[0];
        const tasksAfterB = await countTitle();
        const attemptsB = await prisma.deliveryAttempt.count({
          where: { userId: account.userId, purpose: "reminder_fire" },
        });

        report.fire = {
          taskTitle,
          tasksAfterGradeA: tasksAfterA,
          tasksAfterGradeB: tasksAfterB,
          notifyCallsAfterA: 1,
          notifyCallsOnB: sendButtons.mock.calls.length - buttonsBeforeB,
          deliveryAttemptsAfterA: attemptsA,
          deliveryAttemptsAfterB: attemptsB,
          ledgerA: eventA ?? null,
          ledgerB: eventB ?? null,
          secondEventResultHint: actionB?.resultHint ?? null,
          secondEventStatus: actionB?.status ?? null,
          dedupeScope:
            "watch-trigger lists.add skips when the same normalized item title already exists on the owner task list (findWatchDuplicateAdd). It is not per-fingerprint task creation.",
        };

        expect(tasksAfterA).toBe(1);
        expect(eventA?.notified).toBe(true);
        expect(
          Object.values(eventA?.actions ?? {}).every((s) => s.status === "done"),
        ).toBe(true);
        expect(attemptsA).toBeGreaterThanOrEqual(1);
        expect(tasksAfterB).toBe(1);
        expect(eventB?.notified).toBe(true);
        expect(actionB?.status).toBe("done");
        expect(actionB?.resultHint).toBe("skipped_duplicate_title");
        expect(attemptsB).toBeGreaterThan(attemptsA);

        writeFileSync(REPORT, JSON.stringify(report, null, 2), "utf8");
      } catch (error) {
        report.error = error instanceof Error ? error.message : String(error);
        writeFileSync(REPORT, JSON.stringify(report, null, 2), "utf8");
        throw error;
      } finally {
        restoreRecording();
        await cleanupHarnessAccount(account);
      }
    },
    TIMEOUT,
  );
});
