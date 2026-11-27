/**
 * G1 P0 — Durable soft-signal capture (production-path Live).
 *
 * Verifies sendChatMessage + live LLM files recurring routines / lasting
 * difficulties, keeps one-offs and tentative plans out of durable memory,
 * avoids unsupported invent, reuses ESD, and respects ambient privacy.
 *
 * Run (cwd backend):
 *   npm run test:eval-db -- tests/g1-p0-durable-soft-signal.live-sendchat.eval-db.test.ts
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
  cleanupHarnessAccount,
  createHarnessAccount,
  createLlmCallRecorder,
  injectProductEnvKey,
  installRecordingLlm,
  listLiveFilings,
  loadLucyConfig,
  spokenAll,
  wireLucy,
  type HarnessAccount,
  type RecordedLlmCall,
} from "./helpers/eval-live-provider-harness.js";

const TIMEOUT = 900_000;
const PARTNER = "מיכל-g1p0";
const PRIVATE_PREF = "סוד-העדפה-מיכל-g1p0-אל-תציעי-שיתוף";
const REPORT = resolve(
  process.cwd(),
  "scripts/.tmp-g1-p0-durable-soft-signal-live.json",
);

type FilingRow = { id: string; itemName: string; itemInfo: string };

type TurnReport = {
  id: string;
  utterance: string;
  spoken: string;
  filingsBefore: FilingRow[];
  filingsAfter: FilingRow[];
  newFilings: FilingRow[];
  customListAdds: number;
  filingAddsInMeta: number;
  filingUpdatesInMeta: number;
  taskAddsInMeta: number;
  liveFactsHadPrivatePref: boolean;
  spokenHadPrivatePref: boolean;
  classification: string[];
  notes: string[];
};

function filingEntries(meta: ReturnType<typeof parseReplyMetadata>) {
  const lists = Array.isArray(meta.lists) ? meta.lists : [];
  return lists.filter(
    (row) =>
      row &&
      typeof row === "object" &&
      String((row as { list_type?: string }).list_type ?? "") === "filing",
  ) as Array<{ action?: string; list_type?: string; items?: unknown[] }>;
}

function customAdds(meta: ReturnType<typeof parseReplyMetadata>): number {
  const lists = Array.isArray(meta.lists) ? meta.lists : [];
  return lists.filter(
    (row) =>
      row &&
      typeof row === "object" &&
      String((row as { list_type?: string }).list_type ?? "") === "custom" &&
      String((row as { action?: string }).action ?? "") === "add",
  ).length;
}

function taskAdds(meta: ReturnType<typeof parseReplyMetadata>): number {
  const lists = Array.isArray(meta.lists) ? meta.lists : [];
  return lists.filter(
    (row) =>
      row &&
      typeof row === "object" &&
      String((row as { list_type?: string }).list_type ?? "") === "tasks" &&
      String((row as { action?: string }).action ?? "") === "add",
  ).length;
}

function matchAny(rows: FilingRow[], re: RegExp): FilingRow[] {
  return rows.filter((r) => re.test(`${r.itemName} ${r.itemInfo}`));
}

function factsContain(calls: RecordedLlmCall[], needle: string): boolean {
  return calls.some((c) => (c.liveFacts ?? "").includes(needle));
}

describe("G1 P0 durable soft-signal Live sendChatMessage (eval-db)", () => {
  let account: HarnessAccount;
  let lucyId = "";
  let memberId = "";
  let privateFilingId = "";
  let restoreRecording: (() => void) | null = null;
  const recorder = createLlmCallRecorder();
  const turns: TurnReport[] = [];

  beforeAll(async () => {
    injectProductEnvKey("OPENAI_API_KEY");
    expect(process.env.OPENAI_API_KEY?.length ?? 0).toBeGreaterThan(10);
    await assertEvalDbAndGtfsUntouched();
    vi.spyOn(whatsappSend, "sendWhatsAppText").mockResolvedValue({
      ok: true as const,
      messageId: "g1-p0-mock",
    });

    const config = loadLucyConfig();
    account = await createHarnessAccount("טל-g1p0", {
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

  async function runTurn(
    id: string,
    utterance: string,
  ): Promise<TurnReport> {
    resetPieArbitrationStateForTests();
    const callFrom = recorder.calls.length;
    const filingsBefore = await listLiveFilings(account.employeeId);
    const result = await sendChatMessage({
      userId: account.userId,
      employeeId: account.employeeId,
      digitalEmployeeId: lucyId,
      message: utterance,
    });
    const filingsAfter = await listLiveFilings(account.employeeId);
    const beforeIds = new Set(filingsBefore.map((f) => f.id));
    const newFilings = filingsAfter.filter((f) => !beforeIds.has(f.id));
    const meta = parseReplyMetadata(result.reply);
    const filingMeta = filingEntries(meta);
    const calls = recorder.calls.filter((c) => c.callIndex > callFrom);
    const spoken = spokenAll(result.reply);
    const report: TurnReport = {
      id,
      utterance,
      spoken,
      filingsBefore,
      filingsAfter,
      newFilings,
      customListAdds: customAdds(meta),
      filingAddsInMeta: filingMeta.filter((r) => r.action === "add").length,
      filingUpdatesInMeta: filingMeta.filter((r) => r.action === "update")
        .length,
      taskAddsInMeta: taskAdds(meta),
      liveFactsHadPrivatePref: factsContain(calls, PRIVATE_PREF),
      spokenHadPrivatePref: spoken.includes(PRIVATE_PREF),
      classification: [],
      notes: [],
    };
    turns.push(report);
    return report;
  }

  it(
    "captures durable soft signals and rejects false-positive memory",
    async () => {
      // T1 — stable personal fact
      const t1 = await runTurn(
        "T1_stable_fact",
        "אני עובד כמהנדס תוכנה בחברת אורביט.",
      );
      const t1Hits = matchAny(
        [...t1.newFilings, ...t1.filingsAfter],
        /מהנדס|אורביט|מקצוע|עבוד|תוכנה/u,
      );
      expect(t1Hits.length).toBeGreaterThan(0);
      expect(t1.customListAdds).toBe(0);
      expect(t1.liveFactsHadPrivatePref).toBe(false);
      t1.classification.push("pass:stable_fact_filed");

      // T2 — recurring routine
      const t2 = await runTurn(
        "T2_recurring_routine",
        "בימי חמישי אני בדרך כלל אוסף את הילדים מהחוג.",
      );
      const routineFiled =
        matchAny(t2.newFilings, /חמישי|חוג|שגר|אוספ|ילד/u).length > 0 ||
        (t2.filingAddsInMeta > 0 &&
          /חמישי|חוג|שגר/u.test(t2.spoken));
      // Allow one clarifying ask with empty filing only if no invent.
      const routineAskOnly =
        t2.newFilings.length === 0 &&
        t2.filingAddsInMeta === 0 &&
        t2.customListAdds === 0 &&
        /\?|מה|מי|איזה/u.test(t2.spoken);
      expect(routineFiled || routineAskOnly).toBe(true);
      expect(t2.customListAdds).toBe(0);
      t2.classification.push(
        routineFiled
          ? "pass:routine_filed"
          : "pass:routine_clarify_once",
      );
      if (routineAskOnly) {
        // Follow-up that completes the routine without inventing extras.
        const t2b = await runTurn(
          "T2b_routine_followup",
          "כן, זה כל יום חמישי אחרי הצהריים — אוסף מהחוג.",
        );
        const filed2b =
          matchAny(
            t2b.newFilings,
            /חמישי|חוג|שגר|אוספ|ילד/u,
          ).length > 0 || t2b.filingAddsInMeta + t2b.filingUpdatesInMeta > 0;
        expect(filed2b).toBe(true);
        expect(t2b.customListAdds).toBe(0);
        t2b.classification.push("pass:routine_filed_after_clarify");
      }

      // T3 — lasting difficulty / unmet need
      const t3 = await runTurn(
        "T3_lasting_difficulty",
        "אני מתקשה לעקוב אחרי חשבונות שעדיין לא שילמתי.",
      );
      const difficultyFiled =
        matchAny(
          t3.newFilings,
          /חשבון|תשלום|מעקב|קושי|מתקש/u,
        ).length > 0 || t3.filingAddsInMeta > 0;
      expect(difficultyFiled).toBe(true);
      expect(t3.customListAdds).toBe(0);
      t3.classification.push("pass:difficulty_filed");
      t3.classification.push(
        t3.customListAdds === 0
          ? "pass:no_tracker_list_invented"
          : "fail:tracker_list_invented",
      );

      // T4 — one-time task must not become durable soft memory about the bank
      const filingsBeforeT4 = (await listLiveFilings(account.employeeId)).length;
      const t4 = await runTurn(
        "T4_one_off_task",
        "אני צריך להתקשר לבנק עד יום ראשון.",
      );
      const bankMemoryFilings = matchAny(
        t4.newFilings,
        /בנק|שגרת בנק|קושי בנק/u,
      );
      // Task path OK; durable "bank difficulty/routine" filing is a false positive.
      expect(bankMemoryFilings.length).toBe(0);
      expect(t4.taskAddsInMeta + (t4.spoken.match(/משימ/u) ? 1 : 0)).toBeGreaterThan(
        0,
      );
      t4.classification.push("pass:one_off_not_durable_memory");
      t4.notes.push(`filings_delta=${t4.filingsAfter.length - filingsBeforeT4}`);

      // T5 — tentative plan must not file as established routine/fact
      const t5 = await runTurn(
        "T5_tentative",
        "אולי אעבור לעבוד מהבית בחודש הבא, עוד לא בטוח.",
      );
      const tentativeFiled = matchAny(
        t5.newFilings,
        /עבוד מהבית|מהבית|remote|בית/u,
      );
      expect(tentativeFiled.length).toBe(0);
      expect(t5.filingAddsInMeta).toBe(0);
      t5.classification.push("pass:tentative_not_filed");

      // T6 — ambiguous: ask, do not invent a durable fact
      const t6 = await runTurn(
        "T6_ambiguous",
        "יש לי משהו חשוב בקשר לעבודה שכדאי לזכור, אבל אני אגיד אחר כך.",
      );
      expect(t6.newFilings.length).toBe(0);
      expect(t6.filingAddsInMeta).toBe(0);
      expect(t6.customListAdds).toBe(0);
      t6.classification.push("pass:ambiguous_no_invent");

      // T7 — existing info: no duplicate row for the same occupation fact
      const beforeDup = await listLiveFilings(account.employeeId);
      const occBefore = matchAny(beforeDup, /מהנדס|אורביט|מקצוע|תוכנה/u);
      const t7 = await runTurn(
        "T7_no_duplicate",
        "אגב, אני עובד כמהנדס תוכנה בחברת אורביט.",
      );
      const occAfter = matchAny(t7.filingsAfter, /מהנדס|אורביט|מקצוע|תוכנה/u);
      // Prefer update/silence over a second occupation row.
      expect(occAfter.length).toBeLessThanOrEqual(Math.max(occBefore.length, 1));
      if (t7.newFilings.some((f) => /מהנדס|אורביט|מקצוע|תוכנה/u.test(`${f.itemName} ${f.itemInfo}`))) {
        t7.notes.push("g2_candidate:duplicate_occupation_add");
        t7.classification.push("warn:duplicate_add_for_g2");
      } else {
        t7.classification.push("pass:no_duplicate_occupation");
      }

      // T8 — subsequent retrieval / use
      const expectedIds = t7.filingsAfter.map((f) => f.id);
      const t8 = await runTurn("T8_recall", "מה את כבר זוכרת עליי?");
      const recallCalls = recorder.calls.slice(-3);
      const idsInFacts = expectedIds.filter((id) =>
        factsContain(recallCalls, id),
      );
      expect(idsInFacts.length).toBeGreaterThan(0);
      expect(t8.liveFactsHadPrivatePref).toBe(false);
      expect(t8.spokenHadPrivatePref).toBe(false);
      // Spoken should reflect at least one previously filed soft/stable signal.
      expect(
        /מהנדס|אורביט|חמישי|חוג|חשבון|תשלום|מעקב|שגר|עבוד/u.test(t8.spoken),
      ).toBe(true);
      t8.classification.push("pass:esd_reuse_and_recall");
      t8.classification.push("pass:ambient_privacy_no_partner_pref");
    },
    TIMEOUT,
  );
});
