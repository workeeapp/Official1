/**
 * Live setup interpretation only: Hebrew subject-qualified grade threshold.
 * Real sendChatMessage on workee_test :5436. No Mashov API, no WhatsApp Graph,
 * no production watches, no prompt sync.
 *
 *   npm run test:eval-db -- tests/generic-monitoring-mashov-grade-expr.live-sendchat.eval-db.test.ts
 */
import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { parseComposeCondition, parseReplyMetadata } from "@workee/shared";
import { resetEnvCache } from "../src/config/env.js";
import { prisma } from "../src/database/prisma.js";
import { assertApprovedEvalDatabaseUrl } from "../src/eval/studio-db-guard.js";
import { sendChatMessage } from "../src/services/chat.service.js";
import { setLlmClientForTests } from "../src/services/llm-client.js";
import * as reminderFire from "../src/services/reminder-fire.js";
import * as whatsappSend from "../src/services/whatsapp-send.js";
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

const TIMEOUT = 180_000;
const REPORT = resolve(
  process.cwd(),
  "scripts/.tmp-generic-monitoring-mashov-grade-expr-live.json",
);

describe("Generic Monitoring — Live Hebrew mashov.grade setup", () => {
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
    "Hebrew request for math grade above 84 emits mashov.grade with child and subject",
    async () => {
      vi.spyOn(whatsappSend, "sendWhatsAppText").mockResolvedValue("sent");
      vi.spyOn(whatsappSend, "sendWhatsAppButtons").mockResolvedValue("sent");
      vi.spyOn(reminderFire, "scheduleSoon").mockImplementation(() => undefined);

      const account = await createHarnessAccount("טל-grade-expr");
      const recorder = createLlmCallRecorder();
      const restoreRecording = installRecordingLlm(recorder);
      const report: Record<string, unknown> = { at: new Date().toISOString() };
      try {
        await prisma.employee.update({
          where: { id: account.employeeId },
          data: { phone: "972500009992", isOwner: true },
        });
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
        const lucyId = await wireLucy(account, loadLucyConfig());
        const utterance =
          "תעקבי ברציפות אחרי הציון של יואב במתמטיקה במשוב. תעדכני אותי רק כשהציון במתמטיקה גבוה מ-84. זה מעקב על מתמטיקה בלבד, לא על כל ציון חדש, ואל תוסיפי משימה.";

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
          where: { userId: account.userId, status: "active" },
          orderBy: { createdAt: "desc" },
        });
        const cond = row ? parseComposeCondition(row.composeCondition) : null;
        const cp = captureMainLiveTurnCheckpoints({
          suiteId: "generic-monitoring-mashov-grade-expr",
          caseId: "grade_gt_84_he",
          calls: recorder.calls.slice(startIdx),
          utterance,
          finalReply: spoken,
          applied: {
            reminderId: row?.id ?? null,
            conditionType: cond?.type ?? null,
          },
          artifactsDir: resolve(process.cwd(), "scripts"),
          filePrefix: ".tmp-generic-monitoring-mashov-grade-expr-cp",
        });
        report.capture = {
          spoken: spoken.slice(0, 500),
          modelConditions: (rawMeta.reminders ?? []).map((r) => r.composeCondition ?? null),
          persisted: row
            ? {
                itemLabel: row.itemLabel,
                composeSource: row.composeSource,
                composePlace: row.composePlace,
                watchOnce: row.watchOnce,
                condition: row.composeCondition,
              }
            : null,
          parsed: cond,
          cp: cp.checkpoints
            ? {
                cp1: cp.checkpoints.cp1.status,
                cp2: cp.checkpoints.cp2.status,
                cp3: cp.checkpoints.cp3.status,
              }
            : null,
        };
        writeFileSync(REPORT, JSON.stringify(report, null, 2), "utf8");

        expect(row, `no watch persisted. spoken=${spoken.slice(0, 300)}`).toBeTruthy();
        expect(cond?.type, JSON.stringify(cond)).toBe("expr");
        if (cond?.type === "expr") {
          expect(cond.compare).toBe("gt");
          expect(cond.left).toMatchObject({
            field: "mashov.grade",
            entity: "יואב",
            qualifier: "מתמטיקה",
          });
          expect(cond.right).toMatchObject({ const: 84 });
        }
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
