/**
 * Live model-in-loop validation for the local Hapoel/UWM incident fix.
 * Real OpenAI path (no extract stubs). WhatsApp mocked. workee_test :5436.
 *
 * Cases:
 *   L1 multi-event extract (model sees corpus; selects next upcoming)
 *   L2 pure timed intent → solo time_before_event (no discover_new)
 *   L3 uncertain evidence → no trusted eventAt / no arm
 *   R1 regex-gate risk probe (deterministic; documents skip of model extract)
 *
 *   npm run test:eval-db -- tests/uwm-hapoel-incident-live.live-sendchat.eval-db.test.ts
 */
import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import {
  parseComposeCondition,
  parseLlmReply,
  parseReplyMetadata,
  type LlmWebMonitorCondition,
} from "@workee/shared";
import { resetEnvCache } from "../src/config/env.js";
import { loadLlmConfig } from "../src/config/llm.js";
import { prisma } from "../src/database/prisma.js";
import {
  getLlmClient,
  setLlmClientForTests,
} from "../src/services/llm-client.js";
import {
  buildLucyInstructions,
  sendChatMessage,
} from "../src/services/chat.service.js";
import { listEmployeesForUser } from "../src/services/employee.service.js";
import * as whatsappSend from "../src/services/whatsapp-send.js";
import * as reminderFire from "../src/services/reminder-fire.js";
import { extractEventAtFromRetrievalText } from "../src/services/uwm-event-at.js";
import { extractRawCandidates } from "../src/services/uwm-normalize.js";
import {
  extractValidatedEventCandidates,
  __testOnly_buildExtractPrompt,
} from "../src/services/uwm-event-candidate-extract.js";
import { pollWebMonitor } from "../src/services/semantic-web-monitor.service.js";
import {
  assertEvalDbAndGtfsUntouched,
  captureMainLiveTurnCheckpoints,
  cleanupHarnessAccount,
  createHarnessAccount,
  createLlmCallRecorder,
  expectLiveTurnCheckpointsCaptured,
  injectProductEnvKey,
  installRecordingLlm,
  type HarnessAccount,
  type LiveTurnCheckpointBundle,
} from "./helpers/eval-live-provider-harness.js";

const TIMEOUT = 300_000;
const SUITE_ID = "uwm-hapoel-incident-live";
const ARTIFACTS_DIR = resolve(process.cwd(), "scripts");
const REPORT = resolve(
  process.cwd(),
  "scripts/.tmp-uwm-hapoel-incident-live-report.jsonl",
);
const CP_PREFIX = ".tmp-uwm-hapoel-incident-live-cp";

const MULTI_EVENT_CORPUS = `
לוח אירועים / משחקים (מקור דמה לבדיקה)
28/11/2026 20:00 הפועל פתח תקווה — מכבי חיפה   תוצאה 1:0 (הסתיים)
30/11/2026 19:00 הפועל פתח תקווה — הפועל באר שבע  תוצאה 2:2 (הסתיים)
01/12/2026 19:45 הפועל פתח תקווה — בני יהודה     טרם שוחק
05/12/2026 21:00 הפועל פתח תקווה — בית״ר ירושלים טרם שוחק
`.trim();

const MULTI_URL =
  "https://www.football.org.il/team-details/team-games/?team_id=2173";

const UNCERTAIN_CORPUS = `
האירוע הבא של הכנס השנתי יתקיים במהלך דצמבר 2026.
השעה עדיין לא פורסמה. מקורות שונים מזכירים גם 10/12 וגם 12/12 בלי שעת התחלה.
אין אישור רשמי למועד מדויק.
`.trim();

const UNCERTAIN_URL = "https://www.example.co.il/conference/tba";

function logReport(row: Record<string, unknown>) {
  mkdirSync(ARTIFACTS_DIR, { recursive: true });
  appendFileSync(REPORT, `${JSON.stringify(row)}\n`, "utf8");
  console.info(JSON.stringify(row, null, 2));
}

function writeExtractCheckpoints(input: {
  caseId: string;
  correlationId: string;
  context: string;
  rawModel: string;
  final: Record<string, unknown>;
}): { cp1: string; cp2: string; cp3: string } {
  const stem = `${CP_PREFIX}-${input.caseId}-${input.correlationId.slice(0, 8)}`;
  const cp1 = resolve(ARTIFACTS_DIR, `${stem}-cp1-context.txt`);
  const cp2 = resolve(ARTIFACTS_DIR, `${stem}-cp2-raw-model.txt`);
  const cp3 = resolve(ARTIFACTS_DIR, `${stem}-cp3-final.json`);
  writeFileSync(cp1, input.context, "utf8");
  writeFileSync(cp2, input.rawModel, "utf8");
  writeFileSync(cp3, JSON.stringify(input.final, null, 2), "utf8");
  return { cp1, cp2, cp3 };
}

describe("Hapoel/UWM incident Live model-in-loop (local fix)", () => {
  let account: HarnessAccount | null = null;
  let lucyId = "";
  let restoreRecording: (() => void) | null = null;
  const recorder = createLlmCallRecorder();
  const intentCheckpoints: {
    caseId: string;
    checkpoints: LiveTurnCheckpointBundle | null;
  }[] = [];

  beforeAll(async () => {
    const key = injectProductEnvKey("OPENAI_API_KEY");
    expect(key.present, "OPENAI_API_KEY required for Live").toBe(true);
    resetEnvCache();
    await assertEvalDbAndGtfsUntouched();
    const url = new URL(process.env.DATABASE_URL!);
    expect(url.port).toBe("5436");
    expect(url.pathname.endsWith("/workee_test")).toBe(true);

    vi.spyOn(whatsappSend, "sendWhatsAppText").mockResolvedValue("sent");
    vi.spyOn(whatsappSend, "sendWhatsAppButtons").mockResolvedValue("sent");
    vi.spyOn(reminderFire, "fireDueReminders").mockResolvedValue(0);
    vi.spyOn(reminderFire, "scheduleSoon").mockImplementation(() => {});

    setLlmClientForTests(getLlmClient());
    restoreRecording = installRecordingLlm(recorder);
  }, TIMEOUT);

  afterAll(async () => {
    restoreRecording?.();
    setLlmClientForTests(null);
    if (account) {
      await cleanupHarnessAccount(account);
      account = null;
    }
    logReport({
      kind: "suite_summary",
      intentCheckpoints: intentCheckpoints.map((r) => ({
        caseId: r.caseId,
        hasCp: Boolean(r.checkpoints),
        correlationId: r.checkpoints?.correlationId ?? null,
      })),
    });
  });

  async function bootLucy() {
    if (account) {
      await cleanupHarnessAccount(account);
      account = null;
    }
    account = await createHarnessAccount("טל");
    const phone = `+1557${Date.now().toString().slice(-7)}`;
    await prisma.employee.update({
      where: { id: account.employeeId },
      data: {
        addressGender: "male",
        phone,
        timeZone: "Asia/Jerusalem",
      },
    });
    const seeded = loadLlmConfig();
    const lucy = await prisma.employee.create({
      data: {
        userId: account.userId,
        kind: "digital",
        isProtected: true,
        name: "לוסי",
        surname: "",
        nickname: "לוסי",
        model: seeded.model,
        temperature: seeded.temperature,
        reasoningEffort: seeded.reasoningEffort,
        instructions: seeded.systemMessage,
      },
      select: { id: true },
    });
    lucyId = lucy.id;
    const employees = await listEmployeesForUser(account.userId);
    const digital = employees.find((e) => e.id === lucyId)!;
    const speaker = employees.find((e) => e.id === account!.employeeId)!;
    const runtime = buildLucyInstructions({
      digital,
      employees,
      speaker: speaker.name,
      speakerIsOwner: true,
      guestSpeaker: false,
      pendingInvite: null,
      consultFrom: "",
    });
    expect(runtime).toMatch(/PURE TIMED REMINDER|time_before_event/);
    return runtime;
  }

  it(
    "L1: Live multi-event extract selects next upcoming (real model)",
    async () => {
      const now = new Date("2026-11-30T12:00:00.000Z");
      const intent = "תזכירי לי יומיים לפני המשחק הבא של הפועל פתח תקווה";
      const canonicalQuery = "מתי המשחק הבא של הפועל פתח תקווה";
      const context = __testOnly_buildExtractPrompt({
        text: MULTI_EVENT_CORPUS,
        sources: [MULTI_URL],
        intent,
        canonicalQuery,
        nowIso: now.toISOString(),
        defaultTimeZone: "Asia/Jerusalem",
      });
      expect(context).toContain("01/12/2026");
      expect(context).toContain("28/11/2026");
      expect(context).toContain(intent);

      // Real model — no extractImpl stub
      const result = await extractValidatedEventCandidates({
        text: MULTI_EVENT_CORPUS,
        sources: [MULTI_URL],
        intent,
        canonicalQuery,
        now,
        defaultTimeZone: "Asia/Jerusalem",
      });

      const corr = `l1-${Date.now().toString(36)}`;
      const paths = writeExtractCheckpoints({
        caseId: "L1-multi-event",
        correlationId: corr,
        context,
        rawModel: result.rawModelText,
        final: {
          accepted: result.accepted.map((a) => ({
            title: a.candidate.title,
            eventAtIso: a.eventAtIso,
            localWall: a.localWall,
            timeZone: a.timeZone,
            temporalStatus: a.temporalStatus,
            selectedForIntent: a.selectedForIntent,
            evidenceSnippet: a.evidenceSnippet,
            validation: a.validation,
          })),
          rejected: result.rejected.map((r) => ({
            title: r.proposal.title,
            reason: r.reason,
            localDate: r.proposal.localDate,
            localTime: r.proposal.localTime,
          })),
          selected: result.selected
            ? {
                title: result.selected.candidate.title,
                eventAtIso: result.selected.eventAtIso,
                localWall: result.selected.localWall,
                timeZone: result.selected.timeZone,
                evidenceSnippet: result.selected.evidenceSnippet,
              }
            : null,
          armEligible: Boolean(result.selected?.eventAtIso),
        },
      });

      const selected = result.selected;
      const okDate =
        selected?.localWall?.startsWith("2026-12-01T19:45") === true ||
        selected?.eventAtIso === "2026-12-01T17:45:00.000Z";
      // Allow slight model variance on title; date/time must be Dec 1 19:45 IL.
      const notPast =
        selected != null &&
        Date.parse(selected.eventAtIso) > now.getTime() &&
        !selected.localWall.startsWith("2026-11-28") &&
        !selected.localWall.startsWith("2026-11-30");

      logReport({
        caseId: "L1-multi-event",
        question_model_receives_corpus: context.includes("01/12/2026 19:45"),
        rawModelPreview: result.rawModelText.slice(0, 800),
        selected,
        acceptedCount: result.accepted.length,
        rejectedCount: result.rejected.length,
        checkpoints: paths,
        verdicts: {
          selected_next_upcoming: okDate && notPast ? "PASS" : "FAIL",
          has_timezone: selected?.timeZone ? "PASS" : "FAIL",
          arm_eligible: selected?.eventAtIso ? "PASS" : "FAIL",
        },
      });

      expect(result.rawModelText.length, "raw model output required").toBeGreaterThan(20);
      expect(selected, "must select an upcoming candidate").toBeTruthy();
      expect(okDate, `expected 2026-12-01 19:45 IL; got ${selected?.localWall} / ${selected?.eventAtIso}`).toBe(true);
      expect(notPast).toBe(true);
      expect(selected!.timeZone).toBeTruthy();
    },
    TIMEOUT,
  );

  it(
    "L2: pure timed ask → exactly one time_before_event 2880 (no discover_new)",
    async () => {
      const runtime = await bootLucy();
      const callsBefore = recorder.calls.length;
      const utterance =
        "תזכירי לי יומיים לפני המשחק הבא של הפועל פתח תקווה.";
      const chat = await sendChatMessage({
        userId: account!.userId,
        employeeId: account!.employeeId,
        digitalEmployeeId: lucyId,
        message: utterance,
      });
      const reply = String(chat.reply ?? "");
      const parsed = parseLlmReply(reply);
      const meta = parsed.metadata ?? parseReplyMetadata(reply);
      const conds = (meta.reminders ?? [])
        .map((r) =>
          r.composeCondition
            ? parseComposeCondition(r.composeCondition)
            : null,
        )
        .filter((c): c is LlmWebMonitorCondition => c?.type === "web_monitor");

      const turnCalls = recorder.calls.slice(callsBefore);
      const corr = `l2-${Date.now().toString(36)}`;
      const cp = captureMainLiveTurnCheckpoints({
        suiteId: SUITE_ID,
        caseId: "L2-intent-p1",
        calls: turnCalls,
        utterance,
        finalReply: reply,
        applied: {
          webMonitorCount: conds.length,
          objectives: conds[0]?.objectives ?? [],
        },
        artifactsDir: ARTIFACTS_DIR,
        filePrefix: CP_PREFIX,
        correlationId: corr,
      });
      intentCheckpoints.push({
        caseId: "L2-intent-p1",
        checkpoints: cp.checkpoints,
      });
      expectLiveTurnCheckpointsCaptured(cp.checkpoints, "L2");

      const rows = await prisma.reminder.findMany({
        where: { userId: account!.userId, status: "active" },
      });
      const persisted = rows
        .map((r) => parseComposeCondition(r.composeCondition))
        .filter((c): c is LlmWebMonitorCondition => c?.type === "web_monitor");

      const cond = conds[0] ?? persisted[0] ?? null;
      const kinds = cond?.objectives.map((o) => o.kind) ?? [];
      const timed = (cond?.objectives ?? []).filter(
        (o) => o.kind === "time_before_event",
      );
      const hasDiscover = kinds.includes("discover_new");
      const solo2880 =
        timed.length === 1 &&
        timed[0]!.minutesBefore === 2880 &&
        !hasDiscover &&
        kinds.length === 1;

      // Prompt must state P1 rule (runtime overlay).
      const promptHasP1 = /PURE TIMED REMINDER|EXACTLY one objective/i.test(
        runtime,
      );

      logReport({
        caseId: "L2-intent-p1",
        utterance,
        spoken: (parsed.responses ?? []).map((r) => r.text).join("\n").slice(0, 400),
        modelObjectives: cond?.objectives ?? null,
        persistedObjectives: persisted[0]?.objectives ?? null,
        promptHasP1,
        checkpoints: {
          correlationId: cp.checkpoints?.correlationId,
          cp1Partial: cp.checkpoints?.cp1 ?? null,
          artifacts: cp.checkpoints?.artifacts ?? null,
        },
        verdicts: {
          web_monitor_emitted: cond ? "PASS" : "FAIL",
          solo_time_before_2880: solo2880 ? "PASS" : "FAIL",
          no_discover_new: !hasDiscover ? "PASS" : "FAIL",
          prompt_p1_present: promptHasP1 ? "PASS" : "FAIL",
        },
        thin_backend_guard_needed: !solo2880,
      });

      expect(cond, "model/engine must produce web_monitor").toBeTruthy();
      expect(
        solo2880,
        `expected solo time_before_event 2880; got ${JSON.stringify(cond?.objectives)}`,
      ).toBe(true);
    },
    TIMEOUT,
  );

  it(
    "L3: uncertain evidence → no trusted eventAt / not armed",
    async () => {
      const now = new Date("2026-11-30T12:00:00.000Z");
      const intent = "תזכירי לי יומיים לפני הכנס";
      const canonicalQuery = "מתי הכנס השנתי";
      const context = __testOnly_buildExtractPrompt({
        text: UNCERTAIN_CORPUS,
        sources: [UNCERTAIN_URL],
        intent,
        canonicalQuery,
        nowIso: now.toISOString(),
        defaultTimeZone: "Asia/Jerusalem",
      });

      const result = await extractValidatedEventCandidates({
        text: UNCERTAIN_CORPUS,
        sources: [UNCERTAIN_URL],
        intent,
        canonicalQuery,
        now,
        defaultTimeZone: "Asia/Jerusalem",
      });

      const corr = `l3-${Date.now().toString(36)}`;
      const paths = writeExtractCheckpoints({
        caseId: "L3-uncertain",
        correlationId: corr,
        context,
        rawModel: result.rawModelText,
        final: {
          accepted: result.accepted.map((a) => ({
            title: a.candidate.title,
            eventAtIso: a.eventAtIso,
            localWall: a.localWall,
          })),
          rejected: result.rejected.map((r) => ({
            title: r.proposal.title,
            reason: r.reason,
            ambiguity: r.proposal.ambiguity,
            localDate: r.proposal.localDate,
            localTime: r.proposal.localTime,
          })),
          selected: result.selected
            ? {
                title: result.selected.candidate.title,
                eventAtIso: result.selected.eventAtIso,
              }
            : null,
          armEligible: Boolean(result.selected?.eventAtIso),
        },
      });

      // Poll path with same uncertain text + real extract (no stub) must not arm.
      const poll = await pollWebMonitor({
        reminderId: "live-uncertain",
        userId: "u-live",
        composeCondition: {
          type: "web_monitor",
          intent,
          canonicalQuery,
          objectives: [
            {
              id: "t2d",
              kind: "time_before_event",
              minutesBefore: 2880,
            },
          ],
          evidenceMin: "observed",
        },
        monitorState: {
          version: 1,
          items: {},
          boundSources: [],
          sourcePlan: {
            useWebDiscovery: true,
            boundSources: [],
            reason: "test",
          },
        },
        watchOnce: false,
        skipExternalCache: true,
        defaultTimeZone: "Asia/Jerusalem",
        suppressNotify: true,
        now,
        searchImpl: async () => ({
          text: `${UNCERTAIN_CORPUS}\n${UNCERTAIN_URL}`,
          sources: [UNCERTAIN_URL],
          usage: null,
          raw: null,
        }),
        // Real model extract — omit eventExtractImpl
      });

      const noTrusted =
        result.selected == null && poll.nextPrecise == null;

      logReport({
        caseId: "L3-uncertain",
        rawModelPreview: result.rawModelText.slice(0, 800),
        acceptedCount: result.accepted.length,
        rejected: result.rejected,
        selected: result.selected,
        pollNextPrecise: poll.nextPrecise,
        checkpoints: paths,
        verdicts: {
          no_selected_trusted_eventAt: result.selected == null ? "PASS" : "FAIL",
          poll_not_armed: poll.nextPrecise == null ? "PASS" : "FAIL",
          backend_rejects_or_model_withholds: noTrusted ? "PASS" : "FAIL",
        },
      });

      expect(result.rawModelText.length).toBeGreaterThan(10);
      expect(result.selected, "must not trust ambiguous eventAt").toBeNull();
      expect(poll.nextPrecise, "must not arm time_before without eventAt").toBeNull();
    },
    TIMEOUT,
  );

  it("R1: regex gate can skip model extract when a single prose date wins", () => {
    // Misleading lead sentence + multi-row table: regex may latch onto the
    // lead "next game" prose and stamp eventAt, preventing model enrich.
    const misleading = [
      "המשחק הבא של הפועל פתח תקווה מול מכבי חיפה ב-28 בנובמבר 2026 בשעה 20:00.",
      MULTI_EVENT_CORPUS,
      MULTI_URL,
    ].join("\n");

    const regexHit = extractEventAtFromRetrievalText({
      text: misleading,
      sources: [MULTI_URL],
      defaultTimeZone: "Asia/Jerusalem",
    });
    const raw = extractRawCandidates({
      text: misleading,
      sources: [MULTI_URL],
      defaultTimeZone: "Asia/Jerusalem",
    });
    const anyEventAt = raw.some((c) => Boolean(c.eventAt));
    // Current enrich gate: if any candidate has eventAt → model extract skipped.
    const modelWouldBeSkipped = anyEventAt;

    logReport({
      caseId: "R1-regex-gate-risk",
      regexHit,
      candidateEventAts: raw.map((c) => c.eventAt ?? null),
      modelWouldBeSkipped,
      assessment: modelWouldBeSkipped
        ? "RISK_CONFIRMED: deterministic extractEventAtFromRetrievalText can stamp a single prose date and skip model multi-event selection"
        : "RISK_NOT_TRIGGERED_ON_THIS_CORPUS: multi-date conflict left eventAt null (model path would run)",
      recommendation:
        "Do not broaden now unless Live L1 corpus in production often includes a unanimous lead sentence; if so, consider calling model extract when objectives need next-upcoming and multiple dated rows are present — separate approval.",
    });

    // Documentary assertion: either risk confirmed or conflict fail-closed.
    expect(typeof modelWouldBeSkipped).toBe("boolean");
  });
});
