/**
 * G5-P0a — Unified Proactive Slot Live smoke (production-path).
 *
 * Offline proves Soft Try↔reminder peer competition (proactive vs balanced).
 * This suite verifies Act-followup reminder still appears after a timed task
 * under balanced + quiet (clock offers not swallowed), and Soft Try alone
 * remains available when no reminder competes.
 *
 * Run (cwd backend):
 *   npm run test:eval-db -- tests/g5-unified-slot.live-sendchat.eval-db.test.ts
 */
import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { parseReplyMetadata } from "@workee/shared";
import { sendChatMessage } from "../src/services/chat.service.js";
import { setLlmClientForTests } from "../src/services/llm-client.js";
import { resetPieArbitrationStateForTests } from "../src/services/pie-arbitration.js";
import { setInitiativePreference } from "../src/services/pie-interaction-state.js";
import { POST_SAVE_REMINDER_OFFER_TEXT } from "../src/services/post-save-reminder-offer.js";
import * as reminderFire from "../src/services/reminder-fire.js";
import * as whatsappSend from "../src/services/whatsapp-send.js";
import {
  assertEvalDbAndGtfsUntouched,
  cleanupHarnessAccount,
  createHarnessAccount,
  createLlmCallRecorder,
  injectProductEnvKey,
  installRecordingLlm,
  loadLucyConfig,
  softTryOffersSince,
  spokenAll,
  wireLucy,
  type HarnessAccount,
} from "./helpers/eval-live-provider-harness.js";

const TIMEOUT = 600_000;
const REPORT = resolve(
  process.cwd(),
  "scripts/.tmp-g5-unified-slot-live.json",
);

type CaseRow = {
  id: string;
  mode: string;
  utterance: string;
  spoken: string;
  softCaps: string[];
  reminderOffer: boolean;
  pass: boolean;
  notes: string[];
};

const rows: CaseRow[] = [];

function hasReminderOffer(spoken: string): boolean {
  return (
    spoken.includes(POST_SAVE_REMINDER_OFFER_TEXT) ||
    /רוצה שאוסיף(?:\s+לזה)?\s+גם\s+תזכורת|להוסיף לזה גם תזכורת|אוסיף(?:\s+לזה)?\s+גם\s+תזכורת/u.test(
      spoken,
    )
  );
}

describe("G5 Unified Slot live smoke (eval-db)", () => {
  let restoreRecording: (() => void) | null = null;
  const recorder = createLlmCallRecorder();

  beforeAll(async () => {
    injectProductEnvKey("OPENAI_API_KEY");
    expect(process.env.OPENAI_API_KEY?.length ?? 0).toBeGreaterThan(10);
    await assertEvalDbAndGtfsUntouched();
    vi.spyOn(whatsappSend, "sendWhatsAppText").mockResolvedValue({
      ok: true as const,
      messageId: "g5-slot-mock",
    });
    vi.spyOn(reminderFire, "fireDueReminders").mockResolvedValue(undefined);
    restoreRecording = installRecordingLlm(recorder);
  }, TIMEOUT);

  afterAll(async () => {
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
    restoreRecording?.();
    setLlmClientForTests(null);
    vi.restoreAllMocks();
    await assertEvalDbAndGtfsUntouched();
  }, TIMEOUT);

  async function withAccount(
    label: string,
    mode: "balanced" | "quiet" | "proactive",
    run: (account: HarnessAccount, lucyId: string) => Promise<void>,
  ): Promise<void> {
    const account = await createHarnessAccount(label);
    const lucyId = await wireLucy(account, loadLucyConfig());
    await setInitiativePreference({
      scope: {
        userId: account.userId,
        employeeId: account.employeeId,
        digitalEmployeeId: lucyId,
      },
      mode,
      source: "explicit_utterance",
    });
    try {
      await run(account, lucyId);
    } finally {
      await cleanupHarnessAccount(account);
    }
  }

  async function turn(
    id: string,
    mode: string,
    account: HarnessAccount,
    lucyId: string,
    utterance: string,
    score: (ctx: {
      spoken: string;
      softCaps: string[];
      reminderOffer: boolean;
      preview: string;
    }) => { pass: boolean; notes: string[] },
  ): Promise<void> {
    resetPieArbitrationStateForTests();
    recorder.reset();
    const since = new Date();
    const result = await sendChatMessage({
      userId: account.userId,
      employeeId: account.employeeId,
      digitalEmployeeId: lucyId,
      message: utterance,
    });
    const spoken = spokenAll(result.reply);
    const meta = parseReplyMetadata(result.reply);
    const preview =
      typeof meta.opportunity?.preview === "string"
        ? meta.opportunity.preview.trim()
        : "";
    const softCaps = await softTryOffersSince(
      account.userId,
      account.employeeId,
      since,
    );
    const reminderOffer = hasReminderOffer(spoken);
    const scored = score({ spoken, softCaps, reminderOffer, preview });
    rows.push({
      id,
      mode,
      utterance,
      spoken: spoken.slice(0, 600),
      softCaps,
      reminderOffer,
      pass: scored.pass,
      notes: scored.notes,
    });
    expect(scored.pass, scored.notes.join("; ")).toBe(true);
  }

  it(
    "balanced: timed task → Act-followup reminder offer (not swallowed)",
    async () => {
      await withAccount("טל-g5-bal", "balanced", async (account, lucyId) => {
        await turn(
          "balanced_timed_task_reminder",
          "balanced",
          account,
          lucyId,
          "תוסיפי למשימות להתקשר לרופא מחר ב־10:00",
          ({ reminderOffer, softCaps }) => {
            const notes: string[] = [];
            if (!reminderOffer) notes.push("missing_reminder_offer");
            // One initiative: Soft Try share must not dual-show with reminder.
            if (reminderOffer && softCaps.length > 0) {
              notes.push("dual_initiative_reminder_and_soft_try");
            }
            return {
              pass: reminderOffer && softCaps.length === 0,
              notes,
            };
          },
        );
      });
    },
    TIMEOUT,
  );

  it(
    "quiet: timed task → reminder still allowed (discovery quiet)",
    async () => {
      await withAccount("טל-g5-quiet", "quiet", async (account, lucyId) => {
        await turn(
          "quiet_timed_task_reminder",
          "quiet",
          account,
          lucyId,
          "תוסיפי למשימות לשלוח דוח ביום ראשון ב־9:00",
          ({ reminderOffer, softCaps }) => {
            const notes: string[] = [];
            if (!reminderOffer) notes.push("quiet_swallowed_reminder");
            if (softCaps.length > 0) notes.push("quiet_allowed_soft_try");
            return {
              pass: reminderOffer && softCaps.length === 0,
              notes,
            };
          },
        );
      });
    },
    TIMEOUT,
  );

  it(
    "balanced shopping Act: no reminder; Soft Try optional (no dual with tips forced)",
    async () => {
      await withAccount("טל-g5-shop", "balanced", async (account, lucyId) => {
        await turn(
          "shopping_no_reminder",
          "balanced",
          account,
          lucyId,
          "תוסיפי חלב-g5 לרשימת הקניות",
          ({ reminderOffer }) => {
            const notes: string[] = [];
            if (reminderOffer) notes.push("unexpected_reminder_on_shopping");
            return { pass: !reminderOffer, notes };
          },
        );
      });
    },
    TIMEOUT,
  );
});
