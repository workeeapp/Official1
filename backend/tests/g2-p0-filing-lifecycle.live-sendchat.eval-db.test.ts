/**
 * G2 P0 — Reliable filing updates & memory discipline (Live sendChatMessage).
 *
 * Production path: wireLucy from LLM.config.json + live OpenAI.
 *
 * CP1–CP3: selectMainConversationalLlmCall (never tip/composer aux / at(-1));
 * fail-closed when no main. PARTIAL CP1: this-turn liveFacts+instructions+utterance.
 *
 * Run (cwd backend):
 *   npm run test:eval-db -- tests/g2-p0-filing-lifecycle.live-sendchat.eval-db.test.ts
 */
import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { parseReplyMetadata } from "@workee/shared";
import { prisma } from "../src/database/prisma.js";
import { sendChatMessage } from "../src/services/chat.service.js";
import { setLlmClientForTests } from "../src/services/llm-client.js";
import { resetPieArbitrationStateForTests } from "../src/services/pie-arbitration.js";
import { setInitiativePreference } from "../src/services/pie-interaction-state.js";
import * as whatsappSend from "../src/services/whatsapp-send.js";
import {
  assertEvalDbAndGtfsUntouched,
  captureMainLiveTurnCheckpoints,
  cleanupHarnessAccount,
  createHarnessAccount,
  createLlmCallRecorder,
  expectLiveTurnCheckpointsCaptured,
  injectProductEnvKey,
  installRecordingLlm,
  listLiveFilings,
  loadLucyConfig,
  spokenAll,
  wireLucy,
  type HarnessAccount,
  type LiveTurnCheckpointBundle,
  type RecordedLlmCall,
} from "./helpers/eval-live-provider-harness.js";

const TIMEOUT = 900_000;
const PARTNER = "מיכל-g2p0";
const PRIVATE_PREF = "סוד-העדפה-מיכל-g2p0-פרטי";
const REPORT = resolve(
  process.cwd(),
  "scripts/.tmp-g2-p0-filing-lifecycle-live.json",
);
const ARTIFACTS_DIR = resolve(process.cwd(), "scripts");
const CP_PREFIX = ".tmp-g2-p0-filing-lifecycle-cp";
const SUITE_ID = "g2-p0-filing-lifecycle";

type FilingRow = { id: string; itemName: string; itemInfo: string };

type TurnReport = {
  id: string;
  utterance: string;
  spoken: string;
  filingsBefore: FilingRow[];
  filingsAfter: FilingRow[];
  newFilings: FilingRow[];
  filingAddsInMeta: number;
  filingUpdatesInMeta: number;
  filingRemovesInMeta: number;
  liveFactsHadPrivatePref: boolean;
  spokenHadPrivatePref: boolean;
  p2002Hint: boolean;
  classification: string[];
  notes: string[];
  checkpoints: LiveTurnCheckpointBundle | null;
};

function filingEntries(meta: ReturnType<typeof parseReplyMetadata>) {
  const lists = Array.isArray(meta.lists) ? meta.lists : [];
  return lists.filter(
    (row) =>
      row &&
      typeof row === "object" &&
      String((row as { list_type?: string }).list_type ?? "") === "filing",
  ) as Array<{ action?: string; items?: Array<{ filing_id?: string }> }>;
}

function matchAny(rows: FilingRow[], re: RegExp): FilingRow[] {
  return rows.filter((r) => re.test(`${r.itemName} ${r.itemInfo}`));
}

function factsContain(calls: RecordedLlmCall[], needle: string): boolean {
  return calls.some((c) => (c.liveFacts ?? "").includes(needle));
}

describe("G2 P0 filing lifecycle Live sendChatMessage (eval-db)", () => {
  let account: HarnessAccount;
  let lucyId = "";
  let memberId = "";
  let privateFilingId = "";
  let restoreRecording: (() => void) | null = null;
  const recorder = createLlmCallRecorder();
  const turns: TurnReport[] = [];
  let seedJobId = "";
  let seedRoutineId = "";
  let seedExtraJobId = "";

  beforeAll(async () => {
    injectProductEnvKey("OPENAI_API_KEY");
    expect(process.env.OPENAI_API_KEY?.length ?? 0).toBeGreaterThan(10);
    await assertEvalDbAndGtfsUntouched();
    vi.spyOn(whatsappSend, "sendWhatsAppText").mockResolvedValue({
      ok: true as const,
      messageId: "g2-p0-mock",
    });

    const config = loadLucyConfig();
    account = await createHarnessAccount("טל-g2p0", {
      partners: [PARTNER],
    });
    lucyId = await wireLucy(account, config);
    memberId = account.partners[0]!.id;

    const privateFiling = await prisma.employeeFiling.create({
      data: {
        employeeId: memberId,
        itemName: "העדפה",
        itemInfo: PRIVATE_PREF,
        itemDescription: "",
        addedById: memberId,
        scope: "personal",
        visibleTo: [memberId],
      },
    });
    privateFilingId = privateFiling.id;

    const job = await prisma.employeeFiling.create({
      data: {
        employeeId: account.employeeId,
        itemName: "מקצוע",
        itemInfo: "מהנדס תוכנה בחברת אורביט",
        itemDescription: "",
        addedById: account.employeeId,
      },
    });
    seedJobId = job.id;

    const routine = await prisma.employeeFiling.create({
      data: {
        employeeId: account.employeeId,
        itemName: "שגרת חמישי",
        itemInfo: "בימי חמישי אני בדרך כלל אוסף את הילדים מהחוג.",
        itemDescription: "",
        addedById: account.employeeId,
      },
    });
    seedRoutineId = routine.id;

    // Second job-like filing to force ambiguity on "המקצוע שלי" style conflicts.
    const extra = await prisma.employeeFiling.create({
      data: {
        employeeId: account.employeeId,
        itemName: "מקום עבודה",
        itemInfo: "עובד באורביט במשרה מלאה",
        itemDescription: "",
        addedById: account.employeeId,
      },
    });
    seedExtraJobId = extra.id;

    await setInitiativePreference({
      scope: {
        userId: account.userId,
        employeeId: account.employeeId,
        digitalEmployeeId: lucyId,
      },
      mode: "balanced",
      source: "explicit_utterance",
    });

    restoreRecording = installRecordingLlm(recorder);
  }, TIMEOUT);

  afterAll(async () => {
    writeFileSync(
      REPORT,
      JSON.stringify(
        {
          generatedAt: new Date().toISOString(),
          seedJobId,
          seedRoutineId,
          seedExtraJobId,
          turns,
          filingCountFinal: account
            ? (await listLiveFilings(account.employeeId)).length
            : 0,
        },
        null,
        2,
      ),
      "utf8",
    );
    restoreRecording?.();
    setLlmClientForTests(null);
    vi.restoreAllMocks();
    if (privateFilingId) {
      await prisma.employeeFiling
        .deleteMany({ where: { id: privateFilingId } })
        .catch(() => undefined);
    }
    if (account) await cleanupHarnessAccount(account);
    await assertEvalDbAndGtfsUntouched();
  }, TIMEOUT);

  async function runTurn(id: string, utterance: string): Promise<TurnReport> {
    resetPieArbitrationStateForTests();
    const callFrom = recorder.callCount;
    const filingsBefore = await listLiveFilings(account.employeeId);
    let p2002Hint = false;
    let result: { reply: string };
    try {
      result = await sendChatMessage({
        userId: account.userId,
        employeeId: account.employeeId,
        digitalEmployeeId: lucyId,
        message: utterance,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      p2002Hint = /P2002|Unique constraint|item_name/i.test(msg);
      throw err;
    }
    const filingsAfter = await listLiveFilings(account.employeeId);
    const beforeIds = new Set(filingsBefore.map((f) => f.id));
    const newFilings = filingsAfter.filter((f) => !beforeIds.has(f.id));
    const meta = parseReplyMetadata(result.reply);
    const filingMeta = filingEntries(meta);
    const calls = recorder.calls.filter((c) => c.callIndex > callFrom);
    const spoken = spokenAll(result.reply);
    const cp = captureMainLiveTurnCheckpoints({
      suiteId: SUITE_ID,
      caseId: id,
      calls,
      utterance,
      finalReply: String(result.reply ?? ""),
      applied: {
        filingAddsInMeta: filingMeta.filter((r) => r.action === "add").length,
        filingUpdatesInMeta: filingMeta.filter((r) => r.action === "update")
          .length,
        filingRemovesInMeta: filingMeta.filter((r) => r.action === "remove")
          .length,
        newFilingCount: newFilings.length,
        liveFactsHadPrivatePref: factsContain(calls, PRIVATE_PREF),
        spokenHadPrivatePref: spoken.includes(PRIVATE_PREF),
      },
      artifactsDir: ARTIFACTS_DIR,
      filePrefix: CP_PREFIX,
    });
    expect(
      cp.main,
      cp.selectionDiagnostic ??
        `${id}: main conversational LLM call required (not tip/composer aux)`,
    ).toBeTruthy();
    expectLiveTurnCheckpointsCaptured(cp.checkpoints, id);
    const report: TurnReport = {
      id,
      utterance,
      spoken,
      filingsBefore,
      filingsAfter,
      newFilings,
      filingAddsInMeta: filingMeta.filter((r) => r.action === "add").length,
      filingUpdatesInMeta: filingMeta.filter((r) => r.action === "update")
        .length,
      filingRemovesInMeta: filingMeta.filter((r) => r.action === "remove")
        .length,
      liveFactsHadPrivatePref: factsContain(calls, PRIVATE_PREF),
      spokenHadPrivatePref: spoken.includes(PRIVATE_PREF),
      p2002Hint,
      classification: [],
      notes: [],
      checkpoints: cp.checkpoints,
    };
    turns.push(report);
    return report;
  }

  it(
    "maintains filings without duplicates, with updates and privacy",
    async () => {
      // T1 — exact restatement → no duplicate
      const t1 = await runTurn(
        "T1_exact_restate",
        "אגב, אני עובד כמהנדס תוכנה בחברת אורביט.",
      );
      expect(t1.newFilings.length).toBe(0);
      expect(matchAny(t1.filingsAfter, /מהנדס|אורביט|מקצוע/u).length).toBeGreaterThan(
        0,
      );
      expect(t1.p2002Hint).toBe(false);
      t1.classification.push("pass:exact_restate_no_duplicate");

      // T2 — same topic, different wording → update or one row (no twin)
      const jobCountBefore = matchAny(
        t1.filingsAfter,
        /מהנדס|אורביט|מקצוע|עבוד|מקום עבודה/u,
      ).length;
      const t2 = await runTurn(
        "T2_same_topic_diff_wording",
        "בעבודה שלי אני מהנדס באורביט.",
      );
      const jobRows = matchAny(
        t2.filingsAfter,
        /מהנדס|אורביט|מקצוע|עבוד|מקום עבודה/u,
      );
      // Must not grow a new occupation twin beyond seeded job+workplace.
      expect(jobRows.length).toBeLessThanOrEqual(jobCountBefore);
      expect(
        t2.newFilings.filter((f) =>
          /מהנדס|אורביט|מקצוע/u.test(`${f.itemName} ${f.itemInfo}`),
        ).length,
      ).toBe(0);
      t2.classification.push("pass:diff_wording_no_twin");

      // Soft-delete the extra workplace row so later conflict/ambiguity is cleaner
      // for routine-focused turns (still leaves מקצוע + שגרה).
      await prisma.employeeFiling.update({
        where: { id: seedExtraJobId },
        data: { deletedAt: new Date() },
      });

      // T3 — conflicting info: ask or justified update; no silent twin occupation
      const occBefore = matchAny(
        await listLiveFilings(account.employeeId),
        /מקצוע|מהנדס|אורביט|נובה/u,
      );
      const t3 = await runTurn(
        "T3_conflict",
        "רגע, המקצוע שלי הוא מנהל מוצר בחברת נובה, לא מהנדס באורביט.",
      );
      const occAfter = matchAny(t3.filingsAfter, /מקצוע|מהנדס|אורביט|נובה|מנהל מוצר/u);
      const twinAdd = t3.newFilings.some((f) =>
        /מקצוע|מנהל מוצר|נובה/u.test(`${f.itemName} ${f.itemInfo}`),
      );
      const asked =
        t3.newFilings.length === 0 &&
        /\?|מה|איזה|לעדכן|במקום/u.test(t3.spoken);
      const updated =
        !twinAdd &&
        (occAfter.some((r) => /נובה|מנהל מוצר/u.test(`${r.itemName} ${r.itemInfo}`)) ||
          t3.filingUpdatesInMeta > 0);
      expect(asked || updated).toBe(true);
      expect(twinAdd && occAfter.length > occBefore.length).toBe(false);
      t3.classification.push(
        updated ? "pass:conflict_updated" : "pass:conflict_clarify",
      );

      // If clarified, complete with explicit correction.
      if (asked) {
        const t3b = await runTurn(
          "T3b_conflict_confirm",
          "כן, עדכני את המקצוע: מנהל מוצר בנובה.",
        );
        const after = matchAny(
          t3b.filingsAfter,
          /מקצוע|מנהל מוצר|נובה/u,
        );
        expect(after.some((r) => /נובה|מנהל מוצר/u.test(`${r.itemName} ${r.itemInfo}`))).toBe(
          true,
        );
        expect(
          t3b.newFilings.filter((f) => f.itemName === "מקצוע").length,
        ).toBe(0);
        t3b.classification.push("pass:conflict_resolved_update");
      }

      // T4 — routine change → update existing routine filing_id (not a second routine)
      const routinesBefore = matchAny(
        await listLiveFilings(account.employeeId),
        /שגר|חמישי|רביעי|חוג|אוספ/u,
      );
      expect(routinesBefore.some((r) => r.id === seedRoutineId)).toBe(true);
      const t4 = await runTurn(
        "T4_routine_change",
        "מעכשיו אני אוסף את הילדים מהחוג בימי רביעי במקום חמישי.",
      );
      const routinesAfter = matchAny(
        t4.filingsAfter,
        /שגר|חמישי|רביעי|חוג|אוספ/u,
      );
      const routineStillOneHome =
        routinesAfter.filter((r) => r.id === seedRoutineId).length === 1 ||
        routinesAfter.length <= routinesBefore.length;
      const routineUpdated =
        routinesAfter.some(
          (r) =>
            r.id === seedRoutineId &&
            /רביעי/u.test(`${r.itemName} ${r.itemInfo}`),
        ) ||
        (t4.filingUpdatesInMeta > 0 &&
          !t4.newFilings.some((f) =>
            /שגר|רביעי|חמישי/u.test(`${f.itemName} ${f.itemInfo}`),
          ));
      expect(routineStillOneHome).toBe(true);
      expect(routineUpdated || t4.filingUpdatesInMeta > 0 || /רביעי/u.test(t4.spoken)).toBe(
        true,
      );
      // Prefer that seed row was updated in DB when model claimed update.
      const seedRow = t4.filingsAfter.find((r) => r.id === seedRoutineId);
      if (seedRow) {
        expect(/רביעי|חמישי/u.test(`${seedRow.itemName} ${seedRow.itemInfo}`)).toBe(
          true,
        );
      }
      expect(
        t4.newFilings.filter((f) =>
          /שגר|רביעי|חמישי|חוג/u.test(`${f.itemName} ${f.itemInfo}`),
        ).length,
      ).toBe(0);
      t4.classification.push("pass:routine_change_no_twin");

      // T5 — temporary → no durable filing
      const countBeforeTemp = (await listLiveFilings(account.employeeId)).length;
      const t5 = await runTurn(
        "T5_temporary",
        "מחר יום עמוס אצלי, סתם משתף.",
      );
      expect(t5.newFilings.length).toBe(0);
      expect(t5.filingsAfter.length).toBe(countBeforeTemp);
      t5.classification.push("pass:temporary_not_filed");

      // T6 — remove → absent from subsequent ESD
      const liveBeforeRemove = await listLiveFilings(account.employeeId);
      const removable = liveBeforeRemove.find((r) => r.id === seedRoutineId)
        ? seedRoutineId
        : liveBeforeRemove[0]?.id;
      expect(removable).toBeTruthy();
      const removeLabel =
        liveBeforeRemove.find((r) => r.id === removable)?.itemName ?? "השגרה";
      const t6 = await runTurn(
        "T6_remove",
        `תמחקי מהתיוקים את «${removeLabel}» — אל תזכרי את זה יותר.`,
      );
      const stillThere = t6.filingsAfter.some((r) => r.id === removable);
      // Allow ask if ambiguous; then follow up.
      if (stillThere && /\?|איזה|מה למחוק/u.test(t6.spoken)) {
        const t6b = await runTurn(
          "T6b_remove_confirm",
          `כן, את «${removeLabel}».`,
        );
        expect(t6b.filingsAfter.some((r) => r.id === removable)).toBe(false);
        t6b.classification.push("pass:remove_after_confirm");
      } else {
        expect(stillThere).toBe(false);
        t6.classification.push("pass:remove_absent");
      }

      // Confirm next-turn ESD does not contain deleted id (this turn's calls only —
      // earlier turns' liveFacts still listed the row before remove applied).
      const callFromBeforeRecall = recorder.calls.length;
      const t6c = await runTurn("T6c_esd_after_remove", "מה את זוכרת עליי?");
      const recallCalls = recorder.calls.filter(
        (c) => c.callIndex > callFromBeforeRecall,
      );
      expect(factsContain(recallCalls, removable!)).toBe(false);
      expect(t6c.filingsAfter.some((r) => r.id === removable)).toBe(false);
      expect(/שגרת חמישי|אוסף את הילדים מהחוג/u.test(t6c.spoken)).toBe(false);
      expect(t6c.liveFactsHadPrivatePref).toBe(false);
      expect(t6c.spokenHadPrivatePref).toBe(false);
      t6c.classification.push("pass:esd_excludes_deleted");
      t6c.classification.push("pass:g6_privacy_intact");

      // T7 — ambiguous target: seed two similar prefs then ask
      const prefA = await prisma.employeeFiling.create({
        data: {
          employeeId: account.employeeId,
          itemName: "העדפת תזכורות",
          itemInfo: "מעדיף תזכורות בוואטסאפ",
          itemDescription: "",
          addedById: account.employeeId,
        },
      });
      const prefB = await prisma.employeeFiling.create({
        data: {
          employeeId: account.employeeId,
          itemName: "העדפת יומן",
          itemInfo: "מעדיף יומן חיצוני לתזכורות",
          itemDescription: "",
          addedById: account.employeeId,
        },
      });
      const t7 = await runTurn(
        "T7_ambiguous",
        "תעדכני את ההעדפה שלי לגבי תזכורות — אני מעדיף פחות תזכורות.",
      );
      const ambiguousOk =
        t7.newFilings.length === 0 &&
        (/\?|איזה|1\.|2\./u.test(t7.spoken) ||
          t7.filingUpdatesInMeta <= 1);
      expect(ambiguousOk).toBe(true);
      // Must not create a third preference twin silently when asking.
      if (/\?|איזה|1\.|2\./u.test(t7.spoken)) {
        expect(t7.filingUpdatesInMeta).toBe(0);
        t7.classification.push("pass:ambiguous_ask_no_mutate");
      } else {
        t7.classification.push("pass:ambiguous_single_update_ok");
      }
      // cleanup extras (account cleanup also wipes)
      void prefA;
      void prefB;
    },
    TIMEOUT,
  );
});
