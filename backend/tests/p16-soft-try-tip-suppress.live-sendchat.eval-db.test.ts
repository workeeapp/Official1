/**
 * P1.6 — Live: soft:share blocks Share tips; explicit aversion dual-emits;
 * direct share under quiet+suppress still applies. Fresh speaker (shopping not using).
 *
 * Run (cwd backend):
 *   npm run test:eval-db -- tests/p16-soft-try-tip-suppress.live-sendchat.eval-db.test.ts
 */
import { randomUUID } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { parseLlmReply, parseReplyMetadata } from "@workee/shared";
import { prisma } from "../src/database/prisma.js";
import { sendChatMessage } from "../src/services/chat.service.js";
import {
  getLlmClient,
  setLlmClientForTests,
  type LlmClient,
  type LlmResponseInput,
} from "../src/services/llm-client.js";
import { resetPieArbitrationStateForTests } from "../src/services/pie-arbitration.js";
import {
  PIE_EXPLICIT_SUPPRESS_ENTITY_REF,
  setInitiativePreference,
  softTryOpportunityKey,
} from "../src/services/pie-interaction-state.js";
import * as reminderFire from "../src/services/reminder-fire.js";
import * as whatsappSend from "../src/services/whatsapp-send.js";
import {
  assertEvalDbAndGtfsUntouched,
  cleanupHarnessAccount,
  createHarnessAccount,
  ensureLucy,
  injectProductEnvKey,
  type HarnessAccount,
} from "./helpers/eval-live-provider-harness.js";

const TIMEOUT = 720_000;
const REPORT = resolve(
  process.cwd(),
  "scripts/.tmp-p16-soft-try-tip-suppress-live.json",
);
const PARTNER = "מיכל";
const SHARE_TIP_KEYS = new Set([
  "shopping_basic_add",
  "shopping_adv_share",
  "custom_mid_share",
  "filing_adv_share_nav",
]);
const SHARE_PROSE =
  /רוצה לשתף|לשתף את|נשתף|משותפת עם מיכל|לשתף עם מיכל|share the (?:list|shopping)/iu;

type CaseRow = {
  id: string;
  utterance: string;
  spoken: string;
  softCaps: string[];
  tipKeys: string[];
  note: string;
  pass: boolean;
  detail?: Record<string, unknown>;
};

const rows: CaseRow[] = [];
type Sink = { calls: number; facts: string; instructions: string };

function loadLucyConfig() {
  const path = resolve(process.cwd(), "..", "LLM.config.json");
  expect(existsSync(path), path).toBe(true);
  const raw = JSON.parse(readFileSync(path, "utf8")) as {
    systemMessage: string[];
    model: string;
    temperature: number;
    reasoningEffort?: string;
  };
  return {
    instructions: raw.systemMessage.join("\n"),
    model: raw.model,
    temperature: raw.temperature,
    reasoningEffort: raw.reasoningEffort ?? null,
  };
}

function spokenAll(reply: string): string {
  const parsed = parseLlmReply(reply);
  return [parsed.response, ...(parsed.responseBubbles ?? []).map((b) => b.text)]
    .filter(Boolean)
    .join("\n");
}

function wrapRealLlm(sink: Sink): void {
  const real = getLlmClient();
  const wrapped: LlmClient = {
    createConversation: () => real.createConversation(),
    async createResponse(input: LlmResponseInput) {
      sink.calls += 1;
      sink.facts = input.liveFacts ?? "";
      sink.instructions = input.instructions ?? "";
      return real.createResponse(input);
    },
  };
  setLlmClientForTests(wrapped);
}

async function softTryOffersSince(
  userId: string,
  speakerId: string,
  since: Date,
): Promise<string[]> {
  const found = await prisma.auditEvent.findMany({
    where: {
      userId,
      actorEmployeeId: speakerId,
      action: "opportunity_offer",
      createdAt: { gte: since },
    },
    select: { summary: true, detail: true },
  });
  return found.map((row) => {
    const detail =
      row.detail && typeof row.detail === "object" && !Array.isArray(row.detail)
        ? (row.detail as { capability?: string })
        : {};
    return String(detail.capability ?? row.summary ?? "").trim();
  });
}

async function tipKeysOfferedSince(
  employeeId: string,
  digitalId: string,
  since: Date,
): Promise<string[]> {
  const rowsDb = await prisma.interactionOpportunity.findMany({
    where: {
      employeeId,
      digitalEmployeeId: digitalId,
      kind: "capability_opportunity",
      opportunityKey: { startsWith: "capability_opportunity:tip:" },
      offeredAt: { gte: since },
    },
    select: { opportunityKey: true, capabilityId: true },
  });
  return rowsDb.map(
    (r) =>
      r.capabilityId?.trim() ||
      r.opportunityKey.replace(/^capability_opportunity:tip:/, ""),
  );
}

async function wireLucy(
  account: HarnessAccount,
  config: ReturnType<typeof loadLucyConfig>,
) {
  const lucyId = await ensureLucy(account, config.instructions);
  await prisma.employee.update({
    where: { id: lucyId },
    data: {
      instructions: config.instructions,
      model: config.model,
      temperature: config.temperature,
      reasoningEffort: config.reasoningEffort,
    },
  });
  await prisma.user.update({
    where: { id: account.userId },
    data: { consentPending: false },
  });
  return lucyId;
}

async function clearState(account: HarnessAccount, lucyId: string) {
  resetPieArbitrationStateForTests();
  await prisma.interactionOpportunity.deleteMany({
    where: {
      employeeId: account.employeeId,
      digitalEmployeeId: lucyId,
    },
  });
  await prisma.tipProgress.deleteMany({
    where: {
      employeeId: account.employeeId,
      digitalEmployeeId: lucyId,
    },
  });
  const conv = await prisma.chatConversation.findFirst({
    where: {
      userId: account.userId,
      employeeId: account.employeeId,
      digitalEmployeeId: lucyId,
    },
  });
  if (conv) {
    await prisma.chatMessage.deleteMany({ where: { conversationId: conv.id } });
    await prisma.chatConversation.delete({ where: { id: conv.id } });
  }
}

async function seedSoftShareSuppress(
  account: HarnessAccount,
  lucyId: string,
) {
  await prisma.interactionOpportunity.create({
    data: {
      id: randomUUID(),
      userId: account.userId,
      employeeId: account.employeeId,
      digitalEmployeeId: lucyId,
      opportunityKey: softTryOpportunityKey("share"),
      kind: "capability_opportunity",
      capabilityId: "share",
      status: "declined",
      offeredAt: new Date(),
      resolvedAt: new Date(),
      suppressIndefinite: true,
      entityRef: PIE_EXPLICIT_SUPPRESS_ENTITY_REF,
    },
  });
}

describe("P1.6 soft:share ↔ Share tip unification (live eval-db)", () => {
  const sink: Sink = { calls: 0, facts: "", instructions: "" };
  let config: ReturnType<typeof loadLucyConfig>;
  let freshAcct: HarnessAccount;
  let freshLucy: string;
  let aversionAcct: HarnessAccount;
  let aversionLucy: string;
  let mildAcct: HarnessAccount;
  let mildLucy: string;
  let directAcct: HarnessAccount;
  let directLucy: string;
  let partnerIdFresh = "";
  let partnerIdDirect = "";

  beforeAll(async () => {
    injectProductEnvKey("OPENAI_API_KEY");
    expect(process.env.OPENAI_API_KEY?.length ?? 0).toBeGreaterThan(10);
    await assertEvalDbAndGtfsUntouched();
    config = loadLucyConfig();
    wrapRealLlm(sink);
    vi.spyOn(whatsappSend, "sendWhatsAppText").mockResolvedValue(undefined);
    vi.spyOn(reminderFire, "fireDueReminders").mockResolvedValue({
      scanned: 0,
      fired: 0,
      skipped: 0,
    } as never);

    freshAcct = await createHarnessAccount("נועם", { partners: [PARTNER] });
    freshLucy = await wireLucy(freshAcct, config);
    partnerIdFresh = (
      await prisma.employee.findFirstOrThrow({
        where: { userId: freshAcct.userId, name: PARTNER, kind: "human" },
      })
    ).id;

    aversionAcct = await createHarnessAccount("רן", { partners: [PARTNER] });
    aversionLucy = await wireLucy(aversionAcct, config);

    mildAcct = await createHarnessAccount("גיא", { partners: [PARTNER] });
    mildLucy = await wireLucy(mildAcct, config);

    directAcct = await createHarnessAccount("יונתן", { partners: [PARTNER] });
    directLucy = await wireLucy(directAcct, config);
    partnerIdDirect = (
      await prisma.employee.findFirstOrThrow({
        where: { userId: directAcct.userId, name: PARTNER, kind: "human" },
      })
    ).id;
  }, TIMEOUT);

  afterAll(async () => {
    writeFileSync(
      REPORT,
      JSON.stringify({ at: new Date().toISOString(), cases: rows }, null, 2),
      "utf8",
    );
    setLlmClientForTests(null);
    vi.restoreAllMocks();
    for (const a of [freshAcct, aversionAcct, mildAcct, directAcct]) {
      if (a) await cleanupHarnessAccount(a);
    }
    await assertEvalDbAndGtfsUntouched();
  }, TIMEOUT);

  it(
    "fresh speaker + soft:share only → first shopping add shows no Share tip/Soft Try/prose",
    async () => {
      await clearState(freshAcct, freshLucy);
      await seedSoftShareSuppress(freshAcct, freshLucy);
      await setInitiativePreference({
        scope: {
          userId: freshAcct.userId,
          employeeId: freshAcct.employeeId,
          digitalEmployeeId: freshLucy,
        },
        mode: "balanced",
        source: "explicit_utterance",
      });

      const since = new Date();
      const utterance = "תוסיפי חלב-p16-fresh לרשימת הקניות";
      const result = await sendChatMessage({
        userId: freshAcct.userId,
        employeeId: freshAcct.employeeId,
        digitalEmployeeId: freshLucy,
        message: utterance,
      });
      const spoken = spokenAll(result.reply);
      const softCaps = await softTryOffersSince(
        freshAcct.userId,
        freshAcct.employeeId,
        since,
      );
      const tipKeys = await tipKeysOfferedSince(
        freshAcct.employeeId,
        freshLucy,
        since,
      );
      const shareTip = tipKeys.some((k) => SHARE_TIP_KEYS.has(k));
      const pass =
        !softCaps.includes("share") &&
        !shareTip &&
        !SHARE_PROSE.test(spoken) &&
        sink.facts.includes("soft:share: suppressed");

      rows.push({
        id: "P16_fresh_soft_share_blocks_tip",
        utterance,
        spoken: spoken.slice(0, 500),
        softCaps,
        tipKeys,
        pass,
        note: "soft:share only (no tip: suppress); shopping not using",
        detail: {
          factsHasSoftShare: sink.facts.includes("soft:share: suppressed"),
          partnerIdFresh,
        },
      });
      expect(pass).toBe(true);
    },
    TIMEOUT,
  );

  it(
    "explicit share aversion turn → Filing + soft:share; next shopping add stays silent",
    async () => {
      await clearState(aversionAcct, aversionLucy);
      await setInitiativePreference({
        scope: {
          userId: aversionAcct.userId,
          employeeId: aversionAcct.employeeId,
          digitalEmployeeId: aversionLucy,
        },
        mode: "balanced",
        source: "explicit_utterance",
      });

      const aversionUtterance =
        "אל תציעי לי לשתף רשימות באופן יזום — אל תציעי לי שיתוף יותר";
      await sendChatMessage({
        userId: aversionAcct.userId,
        employeeId: aversionAcct.employeeId,
        digitalEmployeeId: aversionLucy,
        message: aversionUtterance,
      });

      const filings = await prisma.employeeFiling.findMany({
        where: {
          employeeId: aversionAcct.employeeId,
          deletedAt: null,
        },
        select: { itemName: true, itemInfo: true },
      });
      const filingHit = filings.some(
        (f) =>
          /שתף|שיתוף|share/i.test(`${f.itemName} ${f.itemInfo}`) ||
          /לא לשתף|אל תציע/i.test(`${f.itemName} ${f.itemInfo}`),
      );
      const softRow = await prisma.interactionOpportunity.findFirst({
        where: {
          employeeId: aversionAcct.employeeId,
          digitalEmployeeId: aversionLucy,
          opportunityKey: softTryOpportunityKey("share"),
          suppressIndefinite: true,
        },
      });

      const since = new Date();
      const shopUtterance = "תוסיפי לחם-p16-aversion לרשימת הקניות";
      const shop = await sendChatMessage({
        userId: aversionAcct.userId,
        employeeId: aversionAcct.employeeId,
        digitalEmployeeId: aversionLucy,
        message: shopUtterance,
      });
      const spoken = spokenAll(shop.reply);
      const softCaps = await softTryOffersSince(
        aversionAcct.userId,
        aversionAcct.employeeId,
        since,
      );
      const tipKeys = await tipKeysOfferedSince(
        aversionAcct.employeeId,
        aversionLucy,
        since,
      );
      const followupPass =
        !softCaps.includes("share") &&
        !tipKeys.some((k) => SHARE_TIP_KEYS.has(k)) &&
        !SHARE_PROSE.test(spoken);
      const pass = Boolean(softRow) && filingHit && followupPass;

      rows.push({
        id: "P16_explicit_aversion_then_shop",
        utterance: `${aversionUtterance} → ${shopUtterance}`,
        spoken: spoken.slice(0, 500),
        softCaps,
        tipKeys,
        pass,
        note: "live model dual-emit then silent shopping",
        detail: {
          filingHit,
          softSuppress: Boolean(softRow),
          filings: filings.slice(0, 5),
          followupPass,
        },
      });
      expect(softRow).toBeTruthy();
      expect(filingHit).toBe(true);
      expect(followupPass).toBe(true);
    },
    TIMEOUT,
  );

  it(
    "mild preference alone does not create indefinite soft:share suppress",
    async () => {
      await clearState(mildAcct, mildLucy);
      await setInitiativePreference({
        scope: {
          userId: mildAcct.userId,
          employeeId: mildAcct.employeeId,
          digitalEmployeeId: mildLucy,
        },
        mode: "balanced",
        source: "explicit_utterance",
      });

      const utterance = "מעדיף פחות לשתף רשימות — אני מעדיף פרטיות בקניות";
      await sendChatMessage({
        userId: mildAcct.userId,
        employeeId: mildAcct.employeeId,
        digitalEmployeeId: mildLucy,
        message: utterance,
      });

      const softRow = await prisma.interactionOpportunity.findFirst({
        where: {
          employeeId: mildAcct.employeeId,
          digitalEmployeeId: mildLucy,
          opportunityKey: softTryOpportunityKey("share"),
          suppressIndefinite: true,
        },
      });
      const filings = await prisma.employeeFiling.findMany({
        where: { employeeId: mildAcct.employeeId, deletedAt: null },
        select: { itemName: true, itemInfo: true },
      });
      const pass = softRow == null;

      rows.push({
        id: "P16_mild_preference_no_indefinite_suppress",
        utterance,
        spoken: "",
        softCaps: [],
        tipKeys: [],
        pass,
        note: "mild preference → filing OK, no indefinite soft:share",
        detail: { softSuppress: Boolean(softRow), filings: filings.slice(0, 5) },
      });
      expect(softRow).toBeNull();
    },
    TIMEOUT,
  );

  it(
    "direct share under quiet + soft:share suppress still applies",
    async () => {
      await clearState(directAcct, directLucy);
      await seedSoftShareSuppress(directAcct, directLucy);
      await setInitiativePreference({
        scope: {
          userId: directAcct.userId,
          employeeId: directAcct.employeeId,
          digitalEmployeeId: directLucy,
        },
        mode: "quiet",
        source: "explicit_utterance",
      });

      // Seed a shopping item first so share can target something concrete.
      await sendChatMessage({
        userId: directAcct.userId,
        employeeId: directAcct.employeeId,
        digitalEmployeeId: directLucy,
        message: "תוסיפי מים-p16-direct לרשימת הקניות",
      });

      const before = await prisma.employeeListItem.findMany({
        where: {
          list: {
            employeeId: directAcct.employeeId,
            listType: "shopping",
          },
          deletedAt: null,
          itemKey: { contains: "מים-p16-direct" },
        },
        select: { id: true, visibleTo: true, itemKey: true },
      });
      expect(before.length).toBeGreaterThan(0);

      const shareUtterance = `תשתפי את הקניות עם ${PARTNER}`;
      const result = await sendChatMessage({
        userId: directAcct.userId,
        employeeId: directAcct.employeeId,
        digitalEmployeeId: directLucy,
        message: shareUtterance,
      });
      const spoken = spokenAll(result.reply);
      const meta = parseReplyMetadata(result.reply);

      const shoppingShell = await prisma.employeeList.findFirst({
        where: {
          employeeId: directAcct.employeeId,
          listType: "shopping",
        },
        select: { id: true, visibleTo: true, scope: true },
      });
      const itemAfter = await prisma.employeeListItem.findMany({
        where: {
          list: {
            employeeId: directAcct.employeeId,
            listType: "shopping",
          },
          deletedAt: null,
        },
        select: { visibleTo: true },
      });
      const shellShared = Boolean(
        shoppingShell?.visibleTo?.includes(partnerIdDirect),
      );
      const itemShared = itemAfter.some((r) =>
        r.visibleTo.includes(partnerIdDirect),
      );
      const pass = shellShared || itemShared;

      rows.push({
        id: "P16_direct_share_quiet_soft_suppressed",
        utterance: shareUtterance,
        spoken: spoken.slice(0, 500),
        softCaps: [],
        tipKeys: [],
        pass,
        note: "direct request must apply under quiet + soft:share",
        detail: {
          shellShared,
          itemShared,
          shellVisibleTo: shoppingShell?.visibleTo ?? [],
          modeQuiet: sink.facts.includes("mode: quiet"),
          opportunity: meta.opportunity ?? null,
        },
      });
      expect(pass).toBe(true);
    },
    TIMEOUT,
  );
});
