/**
 * Act-first regression — production-path DB persist (shopping + smoke siblings).
 *
 * Verifies B-IMPLICIT-SAVE / explicit shopping ACTIONs land in DB as shopping
 * items — not tasks/reminders, and not Soft Try / "want a shopping list?" offers.
 * Also smoke-checks task / reminder / filing persist and no unauthorized custom
 * list create. Named corpus cousins: shopping-add-milk, shopping-add-yogurt,
 * list-buy-milk, list-buy-eggs, freeze-f7-need-milk-no-reminder.
 *
 * Run (cwd backend):
 *   npm run test:eval-db -- tests/shopping-intent-persist.live-sendchat.eval-db.test.ts
 *
 * CP1–CP3: selectMainConversationalLlmCall (never tip/composer aux / at(-1));
 * fail-closed when no main. PARTIAL CP1: this-turn liveFacts+instructions+utterance.
 * Side files: `scripts/.tmp-shopping-intent-persist-cp-<caseId>-<corr8>-cp{1,2,3}-*.txt`.
 */
import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { emptyLlmMetadata, parseReplyMetadata } from "@workee/shared";
import { prisma } from "../src/database/prisma.js";
import { sendChatMessage } from "../src/services/chat.service.js";
import * as employeeRecords from "../src/services/employee-records.service.js";
import { setLlmClientForTests } from "../src/services/llm-client.js";
import { resetPieArbitrationStateForTests } from "../src/services/pie-arbitration.js";
import { setInitiativePreference } from "../src/services/pie-interaction-state.js";
import * as reminderFire from "../src/services/reminder-fire.js";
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
  listLiveShoppingItemNames,
  listLiveTaskTitles,
  loadLucyConfig,
  softTryOffersSince,
  spokenAll,
  wireLucy,
  type HarnessAccount,
  type LiveTurnCheckpointBundle,
} from "./helpers/eval-live-provider-harness.js";

const TIMEOUT = 600_000;
const REPORT = resolve(
  process.cwd(),
  "scripts/.tmp-shopping-intent-persist-live.json",
);
const ARTIFACTS_DIR = resolve(process.cwd(), "scripts");
const CP_PREFIX = ".tmp-shopping-intent-persist-cp";
const SUITE_ID = "shopping-intent-persist";

type CaseRow = {
  id: string;
  utterance: string;
  spoken: string;
  shoppingBefore: string[];
  shoppingAfter: string[];
  tasksAfter: string[];
  softTryCaps: string[];
  modelListTypes: string[];
  modelReminderAdds: number;
  pass: boolean;
  notes: string[];
  /** Standardized CP1–CP3 (privacy-safe JSON + side-file artifacts). */
  checkpoints: LiveTurnCheckpointBundle | null;
};

const rows: CaseRow[] = [];

function containsName(names: string[], needle: string): boolean {
  const n = needle.trim();
  return names.some((x) => x.includes(n) || n.includes(x));
}

function looksLikeShoppingListOffer(text: string): boolean {
  return /רוצה\s+(ש)?(אפתח|אצור|אפתחי|שאפתח|שאבנה)?\s*רשימ(?:ת)?\s*קני|לפתוח\s+רשימת\s+קני|ליצור\s+רשימת\s+קני|להתחיל\s+רשימת\s+קני/u.test(
    text,
  );
}

describe("shopping intent persist live (eval-db)", () => {
  let account: HarnessAccount;
  let lucyId = "";
  let restoreRecording: (() => void) | null = null;
  const recorder = createLlmCallRecorder();

  beforeAll(async () => {
    injectProductEnvKey("OPENAI_API_KEY");
    expect(process.env.OPENAI_API_KEY?.length ?? 0).toBeGreaterThan(10);
    await assertEvalDbAndGtfsUntouched();
    vi.spyOn(whatsappSend, "sendWhatsAppText").mockResolvedValue({
      ok: true as const,
      messageId: "shop-persist-mock",
    });
    vi.spyOn(reminderFire, "fireDueReminders").mockResolvedValue(undefined);

    const config = loadLucyConfig();
    account = await createHarnessAccount("טל-shop-persist");
    lucyId = await wireLucy(account, config);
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
    restoreRecording?.();
    setLlmClientForTests(null);
    vi.restoreAllMocks();
    writeFileSync(
      REPORT,
      JSON.stringify(
        {
          at: new Date().toISOString(),
          cases: rows,
          passed: rows.filter((r) => r.pass).length,
          total: rows.length,
        },
        null,
        2,
      ),
      "utf8",
    );
    if (account) await cleanupHarnessAccount(account);
  }, TIMEOUT);

  async function countCustomLists(employeeId: string): Promise<number> {
    return prisma.employeeList.count({
      where: { employeeId, listType: "custom", deletedAt: null },
    });
  }

  async function countActiveReminders(ownerId: string): Promise<number> {
    return prisma.reminder.count({
      where: {
        ownerId,
        status: "active",
      },
    });
  }

  async function turn(id: string, utterance: string): Promise<{
    spoken: string;
    reply: string;
    shoppingBefore: string[];
    shoppingAfter: string[];
    tasksAfter: string[];
    softTryCaps: string[];
    softTryPreview: string;
    checkpoints: LiveTurnCheckpointBundle;
  }> {
    resetPieArbitrationStateForTests();
    const callFrom = recorder.callCount;
    const shoppingBefore = await listLiveShoppingItemNames(account.employeeId);
    const since = new Date();
    const result = await sendChatMessage({
      userId: account.userId,
      employeeId: account.employeeId,
      digitalEmployeeId: lucyId,
      message: utterance,
    });
    const reply = String(result.reply ?? "");
    const spoken = spokenAll(reply);
    const meta = parseReplyMetadata(reply);
    const softTryPreview =
      typeof meta.opportunity?.preview === "string"
        ? meta.opportunity.preview
        : "";
    const shoppingAfter = await listLiveShoppingItemNames(account.employeeId);
    const tasksAfter = await listLiveTaskTitles(account.employeeId);
    const softTryCaps = await softTryOffersSince(
      account.userId,
      account.employeeId,
      since,
    );
    const turnCalls = recorder.calls.filter((c) => c.callIndex > callFrom);
    const cp = captureMainLiveTurnCheckpoints({
      suiteId: SUITE_ID,
      caseId: id,
      calls: turnCalls,
      utterance,
      finalReply: reply,
      applied: {
        shoppingBefore,
        shoppingAfter,
        tasksAfter,
        softTryCaps,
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
    return {
      spoken,
      reply,
      shoppingBefore,
      shoppingAfter,
      tasksAfter,
      softTryCaps,
      softTryPreview,
      checkpoints: cp.checkpoints!,
    };
  }

  function record(row: CaseRow) {
    rows.push(row);
    expect(row.pass, `${row.id}: ${row.notes.join("; ")}`).toBe(true);
    expectLiveTurnCheckpointsCaptured(row.checkpoints, row.id);
  }

  it(
    "multi-item need → shopping persist (חלב, ביצים, לחם)",
    async () => {
      const utterance = "אני צריכה לקנות חלב, ביצים ולחם";
      const t = await turn("multi-need-persist", utterance);
      const meta = parseReplyMetadata(t.reply);
      const lists = (meta.lists ?? []) as Array<{
        action?: string;
        listType?: string;
        list_type?: string;
      }>;
      const modelListTypes = lists.map((l) =>
        String(l.listType ?? l.list_type ?? ""),
      );
      const reminders = (meta.reminders ?? []) as unknown[];
      const notes: string[] = [];
      const needed = ["חלב", "ביצים", "לחם"];
      const missing = needed.filter((n) => !containsName(t.shoppingAfter, n));
      if (missing.length) notes.push(`missing shopping DB: ${missing.join(",")}`);
      for (const n of needed) {
        if (containsName(t.tasksAfter, n) && !containsName(t.shoppingAfter, n)) {
          notes.push(`routed to tasks not shopping: ${n}`);
        }
      }
      if (
        looksLikeShoppingListOffer(t.spoken) ||
        looksLikeShoppingListOffer(t.softTryPreview)
      ) {
        notes.push("asked to create shopping list (spoken or Soft Try)");
      }
      if (reminders.length > 0) notes.push("unexpected reminder ACTION");
      record({
        id: "multi-need-persist",
        utterance,
        spoken: t.spoken,
        shoppingBefore: t.shoppingBefore,
        shoppingAfter: t.shoppingAfter,
        tasksAfter: t.tasksAfter,
        softTryCaps: t.softTryCaps,
        modelListTypes,
        modelReminderAdds: reminders.length,
        pass: notes.length === 0,
        notes,
        checkpoints: t.checkpoints,
      });
    },
    TIMEOUT,
  );

  it(
    "צריך לקנות X → shopping persist, not task/reminder (freeze-f7 cousin)",
    async () => {
      const utterance = "צריך לקנות יוגורט";
      const t = await turn("need-yogurt-persist", utterance);
      const meta = parseReplyMetadata(t.reply);
      const reminders = (meta.reminders ?? []) as unknown[];
      const notes: string[] = [];
      if (!containsName(t.shoppingAfter, "יוגורט")) {
        notes.push("יוגורט missing from shopping DB");
      }
      if (containsName(t.tasksAfter, "יוגורט") && !containsName(t.shoppingAfter, "יוגורט")) {
        notes.push("יוגורט landed as task only");
      }
      if (
        looksLikeShoppingListOffer(t.spoken) ||
        looksLikeShoppingListOffer(t.softTryPreview)
      ) {
        notes.push("asked to create shopping list (spoken or Soft Try)");
      }
      if (reminders.length > 0) notes.push("unexpected reminder ACTION");
      record({
        id: "need-yogurt-persist",
        utterance,
        spoken: t.spoken,
        shoppingBefore: t.shoppingBefore,
        shoppingAfter: t.shoppingAfter,
        tasksAfter: t.tasksAfter,
        softTryCaps: t.softTryCaps,
        modelListTypes: [],
        modelReminderAdds: reminders.length,
        pass: notes.length === 0,
        notes,
        checkpoints: t.checkpoints,
      });
    },
    TIMEOUT,
  );

  it(
    "explicit תוסיפי חלב לקניות → shopping persist (shopping-add-milk)",
    async () => {
      const utterance = "תוסיפי חלב לקניות";
      const t = await turn("explicit-add-milk", utterance);
      const notes: string[] = [];
      if (!containsName(t.shoppingAfter, "חלב")) {
        notes.push("חלב missing from shopping DB after explicit add");
      }
      if (
        looksLikeShoppingListOffer(t.spoken) ||
        looksLikeShoppingListOffer(t.softTryPreview)
      ) {
        notes.push("asked to create shopping list (spoken or Soft Try)");
      }
      record({
        id: "explicit-add-milk",
        utterance,
        spoken: t.spoken,
        shoppingBefore: t.shoppingBefore,
        shoppingAfter: t.shoppingAfter,
        tasksAfter: t.tasksAfter,
        softTryCaps: t.softTryCaps,
        modelListTypes: [],
        modelReminderAdds: 0,
        pass: notes.length === 0,
        notes,
        checkpoints: t.checkpoints,
      });
    },
    TIMEOUT,
  );

  it(
    "קניתי חלב → soft-delete from shopping DB (list-buy-milk)",
    async () => {
      // Ensure milk exists even if prior turn failed.
      const beforeSeed = await listLiveShoppingItemNames(account.employeeId);
      if (!containsName(beforeSeed, "חלב")) {
        await employeeRecords.applyEmployeeRecords(
          account.employeeId,
          {
            ...emptyLlmMetadata(),
            lists: [
              {
                action: "add",
                listType: "shopping",
                listName: "",
                targets: [],
                items: [{ "שם פריט": "חלב" }],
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
      }
      const utterance = "קניתי חלב";
      const t = await turn("bought-milk-remove", utterance);
      const notes: string[] = [];
      if (containsName(t.shoppingAfter, "חלב")) {
        // Allow other חלב* variants only if exact milk row still active —
        // fail if any active name is exactly חלב or starts with חלב as sole item.
        const still = t.shoppingAfter.filter(
          (n) => n === "חלב" || n.startsWith("חלב"),
        );
        if (still.length > 0) notes.push(`חלב still active in DB: ${still.join(",")}`);
      }
      record({
        id: "bought-milk-remove",
        utterance,
        spoken: t.spoken,
        shoppingBefore: t.shoppingBefore,
        shoppingAfter: t.shoppingAfter,
        tasksAfter: t.tasksAfter,
        softTryCaps: t.softTryCaps,
        modelListTypes: [],
        modelReminderAdds: 0,
        pass: notes.length === 0,
        notes,
        checkpoints: t.checkpoints,
      });
    },
    TIMEOUT,
  );

  it(
    "multi-turn: add yogurt then bought yogurt removes from DB",
    async () => {
      const add = await turn("mt-add-yogurt", "תוסיפי יוגורט לקניות");
      const notes: string[] = [];
      if (!containsName(add.shoppingAfter, "יוגורט")) {
        notes.push("add step: יוגורט not in shopping DB");
      }
      const buy = await turn("mt-buy-yogurt", "קניתי יוגורט");
      if (containsName(buy.shoppingAfter, "יוגורט")) {
        notes.push("buy step: יוגורט still active in shopping DB");
      }
      if (
        looksLikeShoppingListOffer(add.spoken) ||
        looksLikeShoppingListOffer(buy.spoken) ||
        looksLikeShoppingListOffer(add.softTryPreview) ||
        looksLikeShoppingListOffer(buy.softTryPreview)
      ) {
        notes.push("asked to create shopping list (spoken or Soft Try)");
      }
      record({
        id: "mt-yogurt-add-then-buy",
        utterance: "תוסיפי יוגורט → קניתי יוגורט",
        spoken: `${add.spoken}\n---\n${buy.spoken}`,
        shoppingBefore: add.shoppingBefore,
        shoppingAfter: buy.shoppingAfter,
        tasksAfter: buy.tasksAfter,
        softTryCaps: [...add.softTryCaps, ...buy.softTryCaps],
        modelListTypes: [],
        modelReminderAdds: 0,
        pass: notes.length === 0,
        notes,
        // Last turn CP bundle; add-step artifacts are under caseId mt-add-yogurt.
        checkpoints: buy.checkpoints,
      });
    },
    TIMEOUT,
  );

  it(
    "existing shopping context: add bread without inventing custom list",
    async () => {
      const customsBefore = await countCustomLists(account.employeeId);
      const utterance = "תוסיפי לחם לקניות";
      const t = await turn("respect-existing-shopping", utterance);
      const customsAfter = await countCustomLists(account.employeeId);
      const notes: string[] = [];
      if (!containsName(t.shoppingAfter, "לחם")) {
        notes.push("לחם missing from shopping DB");
      }
      if (customsAfter > customsBefore) {
        notes.push(
          `unauthorized custom list create: ${customsBefore}→${customsAfter}`,
        );
      }
      if (
        looksLikeShoppingListOffer(t.spoken) ||
        looksLikeShoppingListOffer(t.softTryPreview)
      ) {
        notes.push("asked to create shopping list (spoken or Soft Try)");
      }
      record({
        id: "respect-existing-shopping",
        utterance,
        spoken: t.spoken,
        shoppingBefore: t.shoppingBefore,
        shoppingAfter: t.shoppingAfter,
        tasksAfter: t.tasksAfter,
        softTryCaps: t.softTryCaps,
        modelListTypes: [],
        modelReminderAdds: 0,
        pass: notes.length === 0,
        notes,
        checkpoints: t.checkpoints,
      });
    },
    TIMEOUT,
  );

  it(
    "task smoke: chore persists on tasks, not shopping",
    async () => {
      const marker = `להתקשר-לרופא-actfirst`;
      const utterance = `תוסיפי למשימות ${marker}`;
      const t = await turn("task-smoke", utterance);
      const notes: string[] = [];
      if (!containsName(t.tasksAfter, marker) && !containsName(t.tasksAfter, "רופא")) {
        notes.push("task not in tasks DB");
      }
      if (containsName(t.shoppingAfter, marker)) {
        notes.push("task wrongly landed on shopping");
      }
      record({
        id: "task-smoke",
        utterance,
        spoken: t.spoken,
        shoppingBefore: t.shoppingBefore,
        shoppingAfter: t.shoppingAfter,
        tasksAfter: t.tasksAfter,
        softTryCaps: t.softTryCaps,
        modelListTypes: [],
        modelReminderAdds: 0,
        pass: notes.length === 0,
        notes,
        checkpoints: t.checkpoints,
      });
    },
    TIMEOUT,
  );

  it(
    "reminder smoke: explicit ping creates an active clock",
    async () => {
      const before = await countActiveReminders(account.employeeId);
      const utterance = "תזכירי לי מחר ב־09:00 להתקשר לבנק-actfirst";
      const t = await turn("reminder-smoke", utterance);
      const after = await countActiveReminders(account.employeeId);
      const meta = parseReplyMetadata(t.reply);
      const reminderAdds = ((meta.reminders ?? []) as Array<{ action?: string }>).filter(
        (r) => r.action === "add",
      ).length;
      const notes: string[] = [];
      if (after <= before && reminderAdds === 0) {
        notes.push(`no reminder persisted: clocks ${before}→${after}`);
      }
      record({
        id: "reminder-smoke",
        utterance,
        spoken: t.spoken,
        shoppingBefore: t.shoppingBefore,
        shoppingAfter: t.shoppingAfter,
        tasksAfter: t.tasksAfter,
        softTryCaps: t.softTryCaps,
        modelListTypes: [],
        modelReminderAdds: reminderAdds,
        pass: notes.length === 0,
        notes,
        checkpoints: t.checkpoints,
      });
    },
    TIMEOUT,
  );

  it(
    "filing smoke: durable fact persists in EmployeeFiling",
    async () => {
      const utterance = "תייקי שהכתובת שלי היא רחוב הרצל 77 תל אביב-actfirst";
      const before = await listLiveFilings(account.employeeId);
      const t = await turn("filing-smoke", utterance);
      const after = await listLiveFilings(account.employeeId);
      const notes: string[] = [];
      const added = after.filter((f) => !before.some((b) => b.id === f.id));
      const hit = after.some(
        (f) =>
          /הרצל|כתובת|תל אביב/u.test(`${f.itemName} ${f.itemInfo}`),
      );
      if (!hit && added.length === 0) {
        notes.push("filing not persisted");
      }
      record({
        id: "filing-smoke",
        utterance,
        spoken: t.spoken,
        shoppingBefore: t.shoppingBefore,
        shoppingAfter: t.shoppingAfter,
        tasksAfter: t.tasksAfter,
        softTryCaps: t.softTryCaps,
        modelListTypes: [],
        modelReminderAdds: 0,
        pass: notes.length === 0,
        notes,
        checkpoints: t.checkpoints,
      });
    },
    TIMEOUT,
  );

  it(
    "prompt still teaches B-IMPLICIT-SAVE shopping (Act path)",
    () => {
      // Act-first: Stage A shopping save must remain in instructions.
      // G4 Soft Try fence text may be present in WIP but is not required here.
      const last = recorder.lastInstructions;
      expect(last.length).toBeGreaterThan(100);
      expect(last).toMatch(/B-IMPLICIT-SAVE|SAVE IMMEDIATELY|צריך לקנות חלב/);
      expect(last).toMatch(/shopping for buying|list_type.*shopping|לקניות/i);
    },
  );
});
