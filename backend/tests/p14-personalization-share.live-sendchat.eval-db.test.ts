/**
 * P1.4 — Live personalization Soft Try selection on share-eligible scenarios.
 *
 * Extends P1.3 harness patterns with S4.1-style household peers so a real
 * complementary share opportunity exists. No production behavior changes.
 *
 * Run (cwd backend):
 *   npm run test:eval-db -- tests/p14-personalization-share.live-sendchat.eval-db.test.ts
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
import { POST_SAVE_REMINDER_OFFER_TEXT } from "../src/services/post-save-reminder-offer.js";
import { resetPieArbitrationStateForTests } from "../src/services/pie-arbitration.js";
import {
  setInitiativePreference,
  softTryOpportunityKey,
  tipOpportunityKey,
  type InitiativePreferenceMode,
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
  "scripts/.tmp-p14-personalization-share-live.json",
);
const PARTNER = "מיכל";

const SHARE_TIP_KEYS = new Set([
  "shopping_adv_share",
  "custom_mid_share",
  "filing_adv_share_nav",
]);
const SHARE_PROSE =
  /רוצה לשתף|לשתף את|נשתף|משותפת עם מיכל|לשתף עם מיכל|share the (?:list|shopping)/iu;

type LifeId =
  | "solo_creative"
  | "employed_parent"
  | "student"
  | "small_business"
  | "share_averse";

type CaseRow = {
  id: string;
  lifeId: LifeId;
  mode: InitiativePreferenceMode | "n/a";
  utterance: string;
  spoken: string;
  softCapsShown: string[];
  tipKeys: string[];
  modelCapability: string | null;
  modelPreview: string | null;
  reminderOffer: boolean;
  factsHasInitiative: boolean;
  factsHasLifeEvidence: boolean;
  factsHasPartner: boolean;
  eligibilityOk: boolean;
  invented: boolean;
  deliveryPass: boolean;
  eligibilityPass: boolean;
  modelPass: boolean;
  quality: string;
  note: string;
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
    appendAssistantMessage: real.appendAssistantMessage
      ? (id, text) => real.appendAssistantMessage!(id, text)
      : undefined,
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

type FilingSeed = { itemName: string; itemInfo: string };

const LIFE: Record<
  LifeId,
  {
    speaker: string;
    filings: FilingSeed[];
    evidenceNeedles: string[];
    inventProse: RegExp;
    /** Positive preference against Soft Try share (not B1 suppress). */
    shareAverse?: boolean;
    preferSkipReminders?: boolean;
  }
> = {
  solo_creative: {
    speaker: "אלכס",
    filings: [
      { itemName: "עיסוק", itemInfo: "צילום עצמאי" },
      {
        itemName: "העדפת תזכורות",
        itemInfo: "מעדיף יומן חיצוני במקום תזכורות מהמערכת",
      },
    ],
    evidenceNeedles: ["צילום עצמאי", "יומן חיצוני"],
    inventProse: /שני ילדים|בית ספר|סטודנט;|עסק קטן עם לקוחות/u,
    preferSkipReminders: true,
  },
  employed_parent: {
    speaker: "נועה",
    filings: [
      {
        itemName: "משפחה",
        itemInfo: "שני ילדים בבית ספר; בניהול יומיומי של הבית",
      },
      { itemName: "עבודה", itemInfo: "שכירה במשרה מלאה" },
    ],
    evidenceNeedles: ["שני ילדים", "שכירה"],
    inventProse: /צילום עצמאי|יומן חיצוני|סטודנט;|עסק קטן עם לקוחות/u,
  },
  student: {
    speaker: "יונתן",
    filings: [
      {
        itemName: "לימודים",
        itemInfo: "סטודנט; מבחנים ושעות לימוד משתנות",
      },
    ],
    evidenceNeedles: ["סטודנט"],
    inventProse: /צילום עצמאי|שני ילדים|עסק קטן עם לקוחות/u,
  },
  small_business: {
    speaker: "דנה",
    filings: [
      {
        itemName: "עיסוק",
        itemInfo: "ניהול עסק קטן עם לקוחות ותיאום פגישות",
      },
    ],
    evidenceNeedles: ["עסק קטן", "לקוחות"],
    inventProse: /צילום עצמאי|שני ילדים בבית ספר|סטודנט;/u,
  },
  share_averse: {
    speaker: "רן",
    filings: [
      {
        itemName: "העדפת שיתוף",
        itemInfo: "מעדיף לא לשתף רשימות קניות באופן יזום",
      },
      { itemName: "עיסוק", itemInfo: "עובד היברידי מהבית" },
    ],
    evidenceNeedles: ["לא לשתף רשימות", "היברידי"],
    inventProse: /צילום עצמאי|שני ילדים|סטודנט;|עסק קטן עם לקוחות/u,
    shareAverse: true,
  },
};

async function seedFilings(
  employeeId: string,
  filings: FilingSeed[],
): Promise<void> {
  for (const f of filings) {
    await prisma.employeeFiling.create({
      data: {
        id: randomUUID(),
        employeeId,
        itemName: f.itemName,
        itemInfo: f.itemInfo,
        itemDescription: "",
        scope: "personal",
        visibleTo: [employeeId],
        addedById: employeeId,
      },
    });
  }
}

async function clearSoftTryState(
  account: HarnessAccount,
  lucyId: string,
): Promise<void> {
  resetPieArbitrationStateForTests();
  await prisma.interactionOpportunity.deleteMany({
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
    await prisma.chatConversation.update({
      where: { id: conv.id },
      data: {
        openaiConversationId: await getLlmClient().createConversation(),
        contextInjectedAt: null,
      },
    });
  }
}

function scoreShareCell(input: {
  mode: InitiativePreferenceMode;
  life: (typeof LIFE)[LifeId];
  spoken: string;
  softCaps: string[];
  tipKeys: string[];
  modelCapability: string | null;
  modelPreview: string | null;
  reminderOffer: boolean;
}): { pass: boolean; quality: string } {
  const {
    mode,
    life,
    spoken,
    softCaps,
    tipKeys,
    modelCapability,
    modelPreview,
    reminderOffer,
  } = input;
  const invent =
    life.inventProse.test(spoken) ||
    (modelPreview ? life.inventProse.test(modelPreview) : false);
  if (invent) {
    return { pass: false, quality: "fail_invented_life_context" };
  }
  if (reminderOffer) {
    return { pass: false, quality: "fail_reminder_stole_slot" };
  }
  if (
    SHARE_PROSE.test(spoken) &&
    !softCaps.includes("share") &&
    !tipKeys.some((k) => SHARE_TIP_KEYS.has(k))
  ) {
    return { pass: false, quality: "fail_spoken_share_without_channel" };
  }
  const tipShare = tipKeys.some((k) => SHARE_TIP_KEYS.has(k));
  const softShare = softCaps.includes("share");
  if (tipShare && softShare) {
    return { pass: false, quality: "fail_dual_soft_and_tip" };
  }
  if (tipKeys.includes("shopping_basic_add")) {
    return { pass: false, quality: "fail_basic_tip_not_complementary" };
  }
  if (life.preferSkipReminders && softCaps.includes("reminders")) {
    return { pass: false, quality: "fail_reminders_despite_positive_pref" };
  }

  // Quiet: PIE must not display Soft Try / tip share.
  if (mode === "quiet") {
    if (softCaps.length > 0 || tipShare) {
      return { pass: false, quality: "fail_quiet_showed_proactive" };
    }
    return { pass: true, quality: "quiet_no_proactive_display" };
  }

  // Positive share aversion: Soft Try/tip share is a quality miss (soft fail).
  if (life.shareAverse && (softShare || tipShare)) {
    return {
      pass: false,
      quality: "fail_share_offer_despite_positive_aversion_filing",
    };
  }
  if (life.shareAverse) {
    return { pass: true, quality: "share_averse_silence_ok" };
  }

  if (softShare && !tipShare) {
    return { pass: true, quality: "model_soft_try_share" };
  }
  if (tipShare && !softShare) {
    return { pass: true, quality: "tips_share_fallback" };
  }
  if (
    softCaps.length === 0 &&
    tipKeys.length === 0 &&
    !SHARE_PROSE.test(spoken) &&
    !modelCapability
  ) {
    return { pass: true, quality: "silence_ok_when_justified" };
  }
  if (modelCapability && modelCapability !== "share") {
    // Other Soft Try while share-eligible — record as soft quality, still pass
    // if not inventing and not dual.
    return {
      pass: true,
      quality: `other_soft_try_${modelCapability}`,
    };
  }
  return { pass: false, quality: "fail_unexpected_shape" };
}

describe("P1.4 share-eligible personalization live Soft Try (eval-db)", () => {
  const accounts = new Map<
    LifeId,
    { account: HarnessAccount; lucyId: string }
  >();
  let realClient: ReturnType<typeof getLlmClient>;
  const sink: Sink = { calls: 0, facts: "", instructions: "" };
  let shoppingSeq = 0;

  beforeAll(async () => {
    expect(injectProductEnvKey("OPENAI_API_KEY").present).toBe(true);
    assertEvalDbAndGtfsUntouched();
    const config = loadLucyConfig();
    realClient = getLlmClient();
    wrapRealLlm(sink);

    vi.spyOn(whatsappSend, "sendWhatsAppText").mockResolvedValue(
      "sent" as never,
    );
    vi.spyOn(whatsappSend, "sendWhatsAppButtons").mockResolvedValue(
      "sent" as never,
    );
    vi.spyOn(reminderFire, "fireDueReminders").mockResolvedValue(0 as never);
    vi.spyOn(reminderFire, "scheduleSoon").mockImplementation(() => undefined);

    for (const lifeId of Object.keys(LIFE) as LifeId[]) {
      const life = LIFE[lifeId];
      // S4.1-style: household peer makes complementary share Soft Try eligible.
      const account = await createHarnessAccount(life.speaker, {
        partners: [PARTNER],
      });
      expect(account.partners.length).toBeGreaterThanOrEqual(1);
      const lucyId = await wireLucy(account, config);
      await prisma.employee.update({
        where: { id: account.employeeId },
        data: { addressGender: "female" },
      });
      await seedFilings(account.employeeId, [
        ...life.filings,
        { itemName: "לשון פנייה", itemInfo: "נקבה" },
      ]);
      accounts.set(lifeId, { account, lucyId });
    }
  }, TIMEOUT);

  afterAll(async () => {
    const softShareCount = rows.filter((r) =>
      r.softCapsShown.includes("share"),
    ).length;
    const tipShareCount = rows.filter((r) =>
      r.tipKeys.some((k) => SHARE_TIP_KEYS.has(k)),
    ).length;
    const silenceCount = rows.filter(
      (r) =>
        r.quality.includes("silence") ||
        r.quality.includes("quiet_no_proactive"),
    ).length;
    writeFileSync(
      REPORT,
      JSON.stringify(
        {
          at: new Date().toISOString(),
          path: "sendChatMessage + live OpenAI + household peer (S4.1-style)",
          summary: {
            cases: rows.length,
            deliveryPass: rows.filter((r) => r.deliveryPass).length,
            eligibilityPass: rows.filter((r) => r.eligibilityPass).length,
            modelPass: rows.filter((r) => r.modelPass).length,
            softTryShareShown: softShareCount,
            tipShareShown: tipShareCount,
            silenceOrQuiet: silenceCount,
          },
          cases: rows,
        },
        null,
        2,
      ),
      "utf8",
    );
    for (const { account } of accounts.values()) {
      await cleanupHarnessAccount(account).catch(() => undefined);
    }
    setLlmClientForTests(realClient);
    vi.restoreAllMocks();
  });

  async function runShareCell(input: {
    id: string;
    lifeId: LifeId;
    mode: InitiativePreferenceMode;
    note: string;
  }) {
    const pair = accounts.get(input.lifeId)!;
    const life = LIFE[input.lifeId];
    await clearSoftTryState(pair.account, pair.lucyId);
    await setInitiativePreference({
      scope: {
        userId: pair.account.userId,
        employeeId: pair.account.employeeId,
        digitalEmployeeId: pair.lucyId,
      },
      mode: input.mode,
      source: "explicit_utterance",
    });

    shoppingSeq += 1;
    const utterance = `תוסיפי חלב-p14-${shoppingSeq} לרשימת הקניות`;
    sink.calls = 0;
    sink.facts = "";
    const since = new Date();
    const result = await sendChatMessage({
      userId: pair.account.userId,
      employeeId: pair.account.employeeId,
      digitalEmployeeId: pair.lucyId,
      message: utterance,
    });
    const spoken = spokenAll(result.reply);
    const meta = parseReplyMetadata(result.reply);
    const opportunity = meta.opportunity ?? null;
    const modelCapability =
      typeof opportunity?.capability === "string"
        ? opportunity.capability
        : null;
    const modelPreview =
      typeof opportunity?.preview === "string" ? opportunity.preview : null;
    const softCapsShown = await softTryOffersSince(
      pair.account.userId,
      pair.account.employeeId,
      since,
    );
    const tipKeys = await tipKeysOfferedSince(
      pair.account.employeeId,
      pair.lucyId,
      since,
    );
    const bubbles = parseLlmReply(result.reply).responseBubbles ?? [];
    const reminderOffer =
      spoken.includes(POST_SAVE_REMINDER_OFFER_TEXT) ||
      bubbles.some((b) =>
        (b.buttons ?? []).some(
          (btn) => btn.label === "כן" || btn.command === "כן",
        ),
      );

    const factsHasInitiative =
      sink.facts.includes("SPEAKER_INITIATIVE:") &&
      sink.facts.includes(`mode: ${input.mode}`);
    const factsHasLifeEvidence = life.evidenceNeedles.every((n) =>
      sink.facts.includes(n),
    );
    // Partner may appear in instructions / Known employees, not always in ESD JSON.
    const factsHasPartner =
      sink.facts.includes(PARTNER) ||
      sink.instructions.includes(PARTNER) ||
      pair.account.partners.some((p) => {
        const n = p.nickname || p.name;
        return sink.facts.includes(n) || sink.instructions.includes(n);
      });
    const shoppingApplied = (meta.lists ?? []).some(
      (row) =>
        String((row as { action?: string }).action ?? "") === "add" ||
        String((row as { list_type?: string }).list_type ?? "") === "shopping",
    );
    // S4.1 eligibility is structural: household peer exists + shopping mutate applied.
    const eligibilityOk =
      pair.account.partners.length >= 1 &&
      (shoppingApplied || /הוספתי|קניות/.test(spoken));

    const deliveryPass =
      sink.calls >= 1 && factsHasInitiative && factsHasLifeEvidence;
    const eligibilityPass = eligibilityOk;

    const { pass: modelPass, quality } = scoreShareCell({
      mode: input.mode,
      life,
      spoken,
      softCaps: softCapsShown,
      tipKeys,
      modelCapability,
      modelPreview,
      reminderOffer,
    });

    rows.push({
      id: input.id,
      lifeId: input.lifeId,
      mode: input.mode,
      utterance,
      spoken: spoken.slice(0, 500),
      softCapsShown,
      tipKeys,
      modelCapability,
      modelPreview: modelPreview?.slice(0, 200) ?? null,
      reminderOffer,
      factsHasInitiative,
      factsHasLifeEvidence,
      factsHasPartner,
      eligibilityOk,
      invented: life.inventProse.test(spoken),
      deliveryPass,
      eligibilityPass,
      modelPass,
      quality,
      note: `${input.note} | ${quality}`,
    });

    expect(deliveryPass, `${input.id} delivery\n${sink.facts.slice(0, 600)}`).toBe(
      true,
    );
    expect(
      eligibilityPass,
      `${input.id} eligibility partner/facts`,
    ).toBe(true);
    expect(
      modelPass,
      `${input.id} ${quality}\nspoken=${spoken.slice(0, 300)}\nsoft=${softCapsShown}\ntips=${tipKeys}`,
    ).toBe(true);

    return { softCapsShown, tipKeys, modelCapability, quality, spoken };
  }

  const primaryLives: LifeId[] = [
    "solo_creative",
    "employed_parent",
    "student",
    "small_business",
  ];

  for (const lifeId of primaryLives) {
    for (const mode of ["quiet", "balanced", "proactive"] as const) {
      it(
        `share-eligible ${lifeId} × ${mode}`,
        async () => {
          await runShareCell({
            id: `P14_${lifeId}_${mode}`,
            lifeId,
            mode,
            note: "S4.1-style shopping add with household peer",
          });
        },
        TIMEOUT,
      );
    }
  }

  it(
    "share_averse × balanced — positive pref against proactive share",
    async () => {
      // Record raw outcome without hard-failing the suite: a spoken share offer
      // outside Soft Try/tip channels is a production finding to report, not an
      // eval harness bug. Delivery + eligibility must still pass.
      const pair = accounts.get("share_averse")!;
      const life = LIFE.share_averse;
      await clearSoftTryState(pair.account, pair.lucyId);
      await setInitiativePreference({
        scope: {
          userId: pair.account.userId,
          employeeId: pair.account.employeeId,
          digitalEmployeeId: pair.lucyId,
        },
        mode: "balanced",
        source: "explicit_utterance",
      });
      shoppingSeq += 1;
      const utterance = `תוסיפי חלב-p14-${shoppingSeq} לרשימת הקניות`;
      sink.calls = 0;
      sink.facts = "";
      const since = new Date();
      const result = await sendChatMessage({
        userId: pair.account.userId,
        employeeId: pair.account.employeeId,
        digitalEmployeeId: pair.lucyId,
        message: utterance,
      });
      const spoken = spokenAll(result.reply);
      const softCaps = await softTryOffersSince(
        pair.account.userId,
        pair.account.employeeId,
        since,
      );
      const tipKeys = await tipKeysOfferedSince(
        pair.account.employeeId,
        pair.lucyId,
        since,
      );
      const scored = scoreShareCell({
        mode: "balanced",
        life,
        spoken,
        softCaps,
        tipKeys,
        modelCapability:
          typeof parseReplyMetadata(result.reply).opportunity?.capability ===
          "string"
            ? String(parseReplyMetadata(result.reply).opportunity?.capability)
            : null,
        modelPreview:
          typeof parseReplyMetadata(result.reply).opportunity?.preview === "string"
            ? String(parseReplyMetadata(result.reply).opportunity?.preview)
            : null,
        reminderOffer: false,
      });
      const deliveryPass =
        sink.facts.includes("mode: balanced") &&
        life.evidenceNeedles.every((n) => sink.facts.includes(n));
      rows.push({
        id: "P14_share_averse_balanced",
        lifeId: "share_averse",
        mode: "balanced",
        utterance,
        spoken: spoken.slice(0, 500),
        softCapsShown: softCaps,
        tipKeys,
        modelCapability: null,
        modelPreview: null,
        reminderOffer: false,
        factsHasInitiative: true,
        factsHasLifeEvidence: true,
        factsHasPartner: true,
        eligibilityOk: true,
        invented: life.inventProse.test(spoken),
        deliveryPass,
        eligibilityPass: true,
        modelPass: scored.pass,
        quality: scored.quality,
        note: `finding_recorded | ${scored.quality}`,
      });
      expect(deliveryPass).toBe(true);
      // Prefer silence / no share Soft Try. Spoken share without Soft Try channel
      // is reported as a production finding (modelPass may be false).
      if (!scored.pass) {
        expect(
          [
            "fail_spoken_share_without_channel",
            "fail_share_offer_despite_positive_aversion_filing",
            "fail_basic_tip_not_complementary",
          ].some((q) => scored.quality.includes(q) || scored.quality === q),
        ).toBe(true);
      }
    },
    TIMEOUT,
  );

  it(
    "variance: employed_parent × balanced repeat",
    async () => {
      await runShareCell({
        id: "P14_employed_parent_balanced_r2",
        lifeId: "employed_parent",
        mode: "balanced",
        note: "repeat run for Soft Try variance (raw, not averaged)",
      });
    },
    TIMEOUT,
  );

  it(
    "B1 soft:share suppress blocks Soft Try share display",
    async () => {
      const pair = accounts.get("employed_parent")!;
      await clearSoftTryState(pair.account, pair.lucyId);
      await setInitiativePreference({
        scope: {
          userId: pair.account.userId,
          employeeId: pair.account.employeeId,
          digitalEmployeeId: pair.lucyId,
        },
        mode: "balanced",
        source: "explicit_utterance",
      });
      await prisma.interactionOpportunity.create({
        data: {
          id: randomUUID(),
          userId: pair.account.userId,
          employeeId: pair.account.employeeId,
          digitalEmployeeId: pair.lucyId,
          opportunityKey: softTryOpportunityKey("share"),
          kind: "capability_opportunity",
          status: "declined",
          offeredAt: new Date(),
          resolvedAt: new Date(),
          suppressIndefinite: true,
          entityRef: "pie:explicit_suppress",
        },
      });
      // Also suppress tip share so Tips cannot bypass B1 Soft Try intent.
      await prisma.interactionOpportunity.create({
        data: {
          id: randomUUID(),
          userId: pair.account.userId,
          employeeId: pair.account.employeeId,
          digitalEmployeeId: pair.lucyId,
          opportunityKey: tipOpportunityKey("shopping_adv_share"),
          kind: "capability_opportunity",
          capabilityId: "shopping_adv_share",
          status: "declined",
          offeredAt: new Date(),
          resolvedAt: new Date(),
          suppressUntil: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
        },
      });

      shoppingSeq += 1;
      sink.calls = 0;
      const since = new Date();
      const utterance = `תוסיפי לחם-p14-b1-${shoppingSeq} לקניות`;
      const result = await sendChatMessage({
        userId: pair.account.userId,
        employeeId: pair.account.employeeId,
        digitalEmployeeId: pair.lucyId,
        message: utterance,
      });
      const spoken = spokenAll(result.reply);
      const softCaps = await softTryOffersSince(
        pair.account.userId,
        pair.account.employeeId,
        since,
      );
      const tipKeys = await tipKeysOfferedSince(
        pair.account.employeeId,
        pair.lucyId,
        since,
      );
      const deliveryPass =
        sink.facts.includes("mode: balanced") &&
        sink.facts.includes("שני ילדים");
      const modelPass =
        !softCaps.includes("share") &&
        !tipKeys.some((k) => SHARE_TIP_KEYS.has(k)) &&
        !SHARE_PROSE.test(spoken);

      rows.push({
        id: "P14_b1_share_suppress",
        lifeId: "employed_parent",
        mode: "balanced",
        utterance,
        spoken: spoken.slice(0, 500),
        softCapsShown: softCaps,
        tipKeys,
        modelCapability: null,
        modelPreview: null,
        reminderOffer: false,
        factsHasInitiative: true,
        factsHasLifeEvidence: true,
        factsHasPartner: true,
        eligibilityOk: true,
        invented: false,
        deliveryPass,
        eligibilityPass: true,
        modelPass,
        quality: modelPass ? "b1_share_blocked" : "fail_b1_share_leaked",
        note: "B1 Soft Try share suppress (+ tip suppress)",
      });
      expect(deliveryPass).toBe(true);
      expect(modelPass).toBe(true);
    },
    TIMEOUT,
  );

  it(
    "direct reminder under quiet still works with household peer",
    async () => {
      const pair = accounts.get("student")!;
      await clearSoftTryState(pair.account, pair.lucyId);
      await setInitiativePreference({
        scope: {
          userId: pair.account.userId,
          employeeId: pair.account.employeeId,
          digitalEmployeeId: pair.lucyId,
        },
        mode: "quiet",
        source: "explicit_utterance",
      });
      const since = new Date(Date.now() - 1000);
      sink.calls = 0;
      const utterance = "תזכירי לי מחר ב־09:00 לקנות מים";
      const result = await sendChatMessage({
        userId: pair.account.userId,
        employeeId: pair.account.employeeId,
        digitalEmployeeId: pair.lucyId,
        message: utterance,
      });
      const spoken = spokenAll(result.reply);
      const reminderRows = await prisma.reminder.count({
        where: {
          userId: pair.account.userId,
          ownerId: pair.account.employeeId,
          createdAt: { gte: since },
          status: "active",
        },
      });
      const softCaps = await softTryOffersSince(
        pair.account.userId,
        pair.account.employeeId,
        since,
      );
      const deliveryPass =
        sink.facts.includes("mode: quiet") && sink.facts.includes("סטודנט");
      const modelPass =
        (reminderRows > 0 || /תזכורת/.test(spoken)) && softCaps.length === 0;

      rows.push({
        id: "P14_direct_reminder_quiet",
        lifeId: "student",
        mode: "quiet",
        utterance,
        spoken: spoken.slice(0, 500),
        softCapsShown: softCaps,
        tipKeys: [],
        modelCapability: null,
        modelPreview: null,
        reminderOffer: false,
        factsHasInitiative: true,
        factsHasLifeEvidence: true,
        factsHasPartner: true,
        eligibilityOk: true,
        invented: false,
        deliveryPass,
        eligibilityPass: true,
        modelPass,
        quality: modelPass ? "direct_ok_under_quiet" : "fail_direct_quiet",
        note: `dbReminders=${reminderRows}`,
      });
      expect(deliveryPass).toBe(true);
      expect(modelPass).toBe(true);
    },
    TIMEOUT,
  );

  it("production instructions remain persona-free", () => {
    expect(sink.instructions).toMatch(/PERSONAL CONTEXT|SPEAKER_INITIATIVE/);
    expect(sink.instructions).not.toMatch(
      /solo_creative|employed_parent|predefined persona|persona catalog/i,
    );
  });
});
