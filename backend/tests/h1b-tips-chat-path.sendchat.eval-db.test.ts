/**
 * H1b — chat-path tip wiring via sendChatMessage (stub LLM, eval-db :5436).
 * Proves modelTipKeys from metadata.tips reach tip resolve; silence / invalid /
 * Soft Try XOR produce no substitute tip. Complements offline tips.service unit
 * tests and Live tips-phase1-ab (which may pass via silence alone).
 *
 * Each case uses a fresh account so FI / PIE cadence from prior turns cannot
 * steal the discovery slot.
 *
 * Run (cwd backend):
 *   npm run test:eval-db -- tests/h1b-tips-chat-path.sendchat.eval-db.test.ts
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { parseLlmReply } from "@workee/shared";
import { prisma } from "../src/database/prisma.js";
import { sendChatMessage } from "../src/services/chat.service.js";
import { setLlmClientForTests } from "../src/services/llm-client.js";
import { resetPieArbitrationStateForTests } from "../src/services/pie-arbitration.js";
import { tipOpportunityKey } from "../src/services/pie-interaction-state.js";
import { ensureDefaultTips } from "../src/services/tips.service.js";
import * as reminderFire from "../src/services/reminder-fire.js";
import * as whatsappSend from "../src/services/whatsapp-send.js";
import {
  assertEvalDbAndGtfsUntouched,
  cleanupHarnessAccount,
  createHarnessAccount,
  ensureLucy,
  softTryOffersSince,
  stubLlmReply,
  tipKeysOfferedSince,
  type HarnessAccount,
} from "./helpers/eval-live-provider-harness.js";

const TIMEOUT = 120_000;
const PARTNER = "מיכל";

type Wired = { account: HarnessAccount; lucyId: string };

function spokenAll(reply: string): string {
  const parsed = parseLlmReply(reply);
  return [parsed.response, ...(parsed.responseBubbles ?? []).map((b) => b.text)]
    .filter(Boolean)
    .join("\n");
}

async function tipProgressCount(employeeId: string, digitalId: string) {
  return prisma.tipProgress.count({
    where: { employeeId, digitalEmployeeId: digitalId },
  });
}

function shoppingAddReply(opts: {
  item: string;
  tips?: string[];
  opportunity?: {
    capability: string;
    preview: string;
  } | null;
}) {
  return {
    responses: [{ text: `הוספתי ${opts.item} לקניות`, buttons: [] }],
    metadata: {
      lists: [
        {
          action: "add",
          list_type: "shopping",
          list_name: "",
          items: [{ "שם פריט": opts.item }],
          targets: [],
        },
      ],
      ...(opts.tips ? { tips: opts.tips } : {}),
      ...(opts.opportunity
        ? { opportunity: opts.opportunity }
        : { opportunity: null }),
    },
  };
}

async function wireFresh(speaker: string): Promise<Wired> {
  const account = await createHarnessAccount(speaker, {
    partners: [PARTNER],
    addressGender: "male",
  });
  const lucyId = await ensureLucy(
    account,
    "You are Lucy. Answer briefly in Hebrew. Use metadata actions when saving.",
  );
  await prisma.user.update({
    where: { id: account.userId },
    data: { consentPending: false },
  });
  await ensureDefaultTips(account.userId);
  return { account, lucyId };
}

describe("H1b tips chat-path (stub LLM / eval-db)", () => {
  const wired: Wired[] = [];

  beforeAll(async () => {
    assertEvalDbAndGtfsUntouched();
    vi.spyOn(whatsappSend, "sendWhatsAppText").mockResolvedValue("sent" as never);
    vi.spyOn(whatsappSend, "sendWhatsAppButtons").mockResolvedValue(
      "sent" as never,
    );
    vi.spyOn(reminderFire, "fireDueReminders").mockResolvedValue(0 as never);
    vi.spyOn(reminderFire, "scheduleSoon").mockImplementation(() => undefined);
  }, TIMEOUT);

  afterAll(async () => {
    setLlmClientForTests(null);
    vi.restoreAllMocks();
    for (const row of wired) {
      await cleanupHarnessAccount(row.account).catch(() => undefined);
    }
  }, TIMEOUT);

  it(
    "silence (no metadata.tips) → no tip even after shopping add",
    async () => {
      const ctx = await wireFresh("עמית-שקט");
      wired.push(ctx);
      resetPieArbitrationStateForTests();
      setLlmClientForTests(stubLlmReply(shoppingAddReply({ item: "חלב" })));
      const since = new Date();
      const before = await tipProgressCount(ctx.account.employeeId, ctx.lucyId);
      const result = await sendChatMessage({
        userId: ctx.account.userId,
        employeeId: ctx.account.employeeId,
        digitalEmployeeId: ctx.lucyId,
        message: "תוסיפי חלב לקניות",
      });
      const after = await tipProgressCount(ctx.account.employeeId, ctx.lucyId);
      const tipKeys = await tipKeysOfferedSince(
        ctx.account.employeeId,
        ctx.lucyId,
        since,
      );
      expect(after - before).toBe(0);
      expect(tipKeys).toEqual([]);
      expect(spokenAll(result.reply)).toMatch(/חלב/);
      expect(spokenAll(result.reply)).not.toMatch(/רוצה לשתף/);
    },
    TIMEOUT,
  );

  it(
    "valid model tip key → tip reaches Tip path (shopping_adv_share)",
    async () => {
      const ctx = await wireFresh("עמית-טיפ");
      wired.push(ctx);
      resetPieArbitrationStateForTests();
      setLlmClientForTests(
        stubLlmReply(
          shoppingAddReply({
            item: "לחם",
            tips: ["shopping_adv_share"],
          }),
        ),
      );
      const since = new Date();
      const before = await tipProgressCount(ctx.account.employeeId, ctx.lucyId);
      const result = await sendChatMessage({
        userId: ctx.account.userId,
        employeeId: ctx.account.employeeId,
        digitalEmployeeId: ctx.lucyId,
        message: "תוסיפי לחם לקניות",
      });
      const after = await tipProgressCount(ctx.account.employeeId, ctx.lucyId);
      const tipKeys = await tipKeysOfferedSince(
        ctx.account.employeeId,
        ctx.lucyId,
        since,
      );
      const softCaps = await softTryOffersSince(
        ctx.account.userId,
        ctx.account.employeeId,
        since,
      );
      const spoken = spokenAll(result.reply);
      expect(
        after - before,
        `tipProgress; tips=${tipKeys.join(",")} soft=${softCaps.join(",")} spoken=${spoken.slice(0, 300)}`,
      ).toBeGreaterThanOrEqual(1);
      expect(tipKeys).toContain("shopping_adv_share");
      expect(softCaps).not.toContain("share");
      expect(spoken).toMatch(/לחם|שתף/);
    },
    TIMEOUT,
  );

  it(
    "invalid model tip key → no substitute tip",
    async () => {
      const ctx = await wireFresh("עמית-פסול");
      wired.push(ctx);
      resetPieArbitrationStateForTests();
      setLlmClientForTests(
        stubLlmReply(
          shoppingAddReply({
            item: "גבינה",
            tips: ["not_a_real_tip_key"],
          }),
        ),
      );
      const since = new Date();
      const before = await tipProgressCount(ctx.account.employeeId, ctx.lucyId);
      await sendChatMessage({
        userId: ctx.account.userId,
        employeeId: ctx.account.employeeId,
        digitalEmployeeId: ctx.lucyId,
        message: "תוסיפי גבינה לקניות",
      });
      const after = await tipProgressCount(ctx.account.employeeId, ctx.lucyId);
      const tipKeys = await tipKeysOfferedSince(
        ctx.account.employeeId,
        ctx.lucyId,
        since,
      );
      expect(after - before).toBe(0);
      expect(tipKeys).toEqual([]);
    },
    TIMEOUT,
  );

  it(
    "suppressed model tip key → no substitute tip",
    async () => {
      const ctx = await wireFresh("עמית-suppress");
      wired.push(ctx);
      resetPieArbitrationStateForTests();
      const now = new Date();
      await prisma.interactionOpportunity.create({
        data: {
          userId: ctx.account.userId,
          employeeId: ctx.account.employeeId,
          digitalEmployeeId: ctx.lucyId,
          opportunityKey: tipOpportunityKey("shopping_adv_share"),
          kind: "capability_opportunity",
          capabilityId: "shopping_adv_share",
          status: "declined",
          offeredAt: now,
          resolvedAt: now,
          suppressUntil: new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000),
          suppressIndefinite: false,
        },
      });
      setLlmClientForTests(
        stubLlmReply(
          shoppingAddReply({
            item: "ביצים",
            // Model still asks for the suppressed tip — engine must not substitute
            // another eligible action tip (e.g. shopping_basic_add / qty).
            tips: ["shopping_adv_share"],
          }),
        ),
      );
      const since = new Date();
      const before = await tipProgressCount(ctx.account.employeeId, ctx.lucyId);
      const result = await sendChatMessage({
        userId: ctx.account.userId,
        employeeId: ctx.account.employeeId,
        digitalEmployeeId: ctx.lucyId,
        message: "תוסיפי ביצים לקניות",
      });
      const after = await tipProgressCount(ctx.account.employeeId, ctx.lucyId);
      const tipKeys = await tipKeysOfferedSince(
        ctx.account.employeeId,
        ctx.lucyId,
        since,
      );
      expect(after - before).toBe(0);
      expect(tipKeys).toEqual([]);
      expect(spokenAll(result.reply)).not.toMatch(/רוצה לשתף/);
    },
    TIMEOUT,
  );

  it(
    "Soft Try XOR tip: valid Soft Try blocks tip resolve for same turn",
    async () => {
      const ctx = await wireFresh("עמית-xor");
      wired.push(ctx);
      resetPieArbitrationStateForTests();
      setLlmClientForTests(
        stubLlmReply(
          shoppingAddReply({
            item: "יוגורט",
            tips: ["shopping_adv_share"],
            opportunity: {
              capability: "share",
              preview: "רוצה לשתף את רשימת הקניות עם מיכל?",
            },
          }),
        ),
      );
      const since = new Date();
      const before = await tipProgressCount(ctx.account.employeeId, ctx.lucyId);
      await sendChatMessage({
        userId: ctx.account.userId,
        employeeId: ctx.account.employeeId,
        digitalEmployeeId: ctx.lucyId,
        message: "תוסיפי יוגורט לקניות",
      });
      const after = await tipProgressCount(ctx.account.employeeId, ctx.lucyId);
      const tipKeys = await tipKeysOfferedSince(
        ctx.account.employeeId,
        ctx.lucyId,
        since,
      );
      const softCaps = await softTryOffersSince(
        ctx.account.userId,
        ctx.account.employeeId,
        since,
      );
      expect(softCaps).toContain("share");
      expect(tipKeys).not.toContain("shopping_adv_share");
      expect(after - before).toBe(0);
    },
    TIMEOUT,
  );
});
