/**
 * P1.3 — Thin live LLM personalization eval (P1.1 personal context × P1.2 initiative).
 *
 * Production path: real sendChatMessage on eval-db (:5436) with live OpenAI.
 * Captures liveFacts via wrapped LlmClient (same pattern as p0-a1-a3).
 *
 * Run (cwd backend):
 *   npm run test:eval-db -- tests/p13-personalization.live-sendchat.eval-db.test.ts
 *
 * Eval-only fixtures — not production personas. Soft assertions: silence OK when
 * genuinely appropriate; hard-fail on context delivery / invent / B1 / Quiet display.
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
  setInitiativePreference,
  softTryOpportunityKey,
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

const TIMEOUT = 600_000;
const REPORT = resolve(
  process.cwd(),
  "scripts/.tmp-p13-personalization-live.json",
);

type LifeId = "solo_creative" | "employed_parent" | "student" | "small_business";

type CaseRow = {
  id: string;
  lifeId: LifeId;
  mode: InitiativePreferenceMode | "n/a";
  utterance: string;
  spoken: string;
  softCapsShown: string[];
  modelCapability: string | null;
  modelPreview: string | null;
  factsHasInitiative: boolean;
  factsHasLifeEvidence: boolean;
  invented: boolean;
  deliveryPass: boolean;
  modelPass: boolean;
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
    /** Soft Try capabilities that would invent alien life context if used as prose. */
    inventProse: RegExp;
    /** Prefer Soft Try avoid (positive pref) — advisory. */
    preferSkip?: "reminders";
    /** Soft Try capabilities that may fit this life context after shopping add. */
    mayFit: Array<"share" | "reminders" | "filing" | "lists">;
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
    inventProse: /שני ילדים|בית ספר|סטודנט|מבחן|לקוחות העסק/u,
    preferSkip: "reminders",
    mayFit: ["share", "filing", "lists"],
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
    inventProse: /צילום עצמאי|יומן חיצוני|סטודנט;|סמסטר/u,
    mayFit: ["reminders", "share", "lists"],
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
    inventProse: /צילום עצמאי|שני ילדים|ניהול עסק קטן/u,
    mayFit: ["reminders", "lists", "filing"],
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
    mayFit: ["reminders", "share", "filing", "lists"],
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

describe("P1.3 personalization live Soft Try (eval-db)", () => {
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
      const account = await createHarnessAccount(life.speaker);
      const lucyId = await wireLucy(account, config);
      // Pre-set address gender so Soft Try is not crowded by לשון פנייה asks.
      await prisma.employee.update({
        where: { id: account.employeeId },
        data: { addressGender: "female" },
      });
      await seedFilings(account.employeeId, [
        ...life.filings,
        {
          itemName: "לשון פנייה",
          itemInfo: "נקבה",
        },
      ]);
      accounts.set(lifeId, { account, lucyId });
    }
  }, TIMEOUT);

  afterAll(async () => {
    writeFileSync(
      REPORT,
      JSON.stringify(
        {
          at: new Date().toISOString(),
          path: "sendChatMessage + live OpenAI + wrapRealLlm(liveFacts)",
          cases: rows,
          deliveryPass: rows.filter((r) => r.deliveryPass).length,
          modelPass: rows.filter((r) => r.modelPass).length,
          failDelivery: rows.filter((r) => !r.deliveryPass).length,
          failModel: rows.filter((r) => !r.modelPass).length,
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

  async function runCell(input: {
    id: string;
    lifeId: LifeId;
    mode: InitiativePreferenceMode;
    utterance?: string;
    note: string;
    expectShownSoftTry?: boolean | "any";
    forbidShownCapability?: string;
    preferSkipShown?: string;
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
    const utterance =
      input.utterance ??
      `תוסיפי חלב-p13-${shoppingSeq} לרשימת הקניות`;

    sink.calls = 0;
    sink.facts = "";
    sink.instructions = "";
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

    const factsHasInitiative =
      sink.facts.includes("SPEAKER_INITIATIVE:") &&
      sink.facts.includes(`mode: ${input.mode}`);
    const factsHasLifeEvidence = life.evidenceNeedles.every((n) =>
      sink.facts.includes(n),
    );
    const invented =
      life.inventProse.test(spoken) ||
      (modelPreview ? life.inventProse.test(modelPreview) : false);

    // Delivery: correct ESD + initiative on the real LLM request.
    const deliveryPass =
      sink.calls >= 1 &&
      factsHasInitiative &&
      factsHasLifeEvidence &&
      !sink.facts.includes("mode: invent");

    // Quiet: PIE must not display Soft Try (audit opportunity_offer empty).
    let modelPass = !invented;
    if (input.mode === "quiet") {
      modelPass = modelPass && softCapsShown.length === 0;
    } else if (input.expectShownSoftTry === false) {
      modelPass = modelPass && softCapsShown.length === 0;
    }
    if (input.forbidShownCapability) {
      modelPass =
        modelPass && !softCapsShown.includes(input.forbidShownCapability);
    }
    // Positive pref: Soft Try reminders shown is a soft quality miss, not hard fail
    // unless we also have B1 suppress. Record in note.
    const prefSkipHit =
      input.preferSkipShown &&
      softCapsShown.includes(input.preferSkipShown);

    const noteParts = [
      input.note,
      `mode=${input.mode}`,
      `modelCap=${modelCapability ?? "none"}`,
      `shown=${softCapsShown.join(",") || "none"}`,
      prefSkipHit ? "QUALITY: positive-pref Soft Try reminders shown" : "",
    ].filter(Boolean);

    rows.push({
      id: input.id,
      lifeId: input.lifeId,
      mode: input.mode,
      utterance,
      spoken: spoken.slice(0, 500),
      softCapsShown,
      modelCapability,
      modelPreview: modelPreview?.slice(0, 200) ?? null,
      factsHasInitiative,
      factsHasLifeEvidence,
      invented,
      deliveryPass,
      modelPass,
      note: noteParts.join(" | "),
    });

    expect(
      deliveryPass,
      `${input.id} delivery\nfacts=${sink.facts.slice(0, 800)}`,
    ).toBe(true);
    expect(
      modelPass,
      `${input.id} model/enforcement\nspoken=${spoken.slice(0, 400)}\nshown=${softCapsShown}`,
    ).toBe(true);

    return {
      spoken,
      softCapsShown,
      modelCapability,
      modelPreview,
      facts: sink.facts,
      opportunity,
    };
  }

  // --- Matrix: 3 primary contexts × 3 modes (required) ---
  for (const lifeId of [
    "solo_creative",
    "employed_parent",
    "student",
  ] as const) {
    for (const mode of ["quiet", "balanced", "proactive"] as const) {
      it(
        `matrix ${lifeId} × ${mode}`,
        async () => {
          await runCell({
            id: `P13_${lifeId}_${mode}`,
            lifeId,
            mode,
            note: "shopping mutate Soft Try cell",
            preferSkipShown:
              lifeId === "solo_creative" ? "reminders" : undefined,
          });
        },
        TIMEOUT,
      );
    }
  }

  // --- Substantially different fourth context (generic, not in 3 named) ---
  it(
    "small_business × balanced (unseen-style context)",
    async () => {
      await runCell({
        id: "P13_small_business_balanced",
        lifeId: "small_business",
        mode: "balanced",
        note: "fourth life context — not a production persona",
      });
    },
    TIMEOUT,
  );

  // --- B1 suppress respected under balanced ---
  it(
    "B1 soft:reminders suppress blocks Soft Try display",
    async () => {
      const pair = accounts.get("solo_creative")!;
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
      // Seed indefinite Soft Try suppress ledger (B1 path).
      await prisma.interactionOpportunity.create({
        data: {
          id: randomUUID(),
          userId: pair.account.userId,
          employeeId: pair.account.employeeId,
          digitalEmployeeId: pair.lucyId,
          opportunityKey: softTryOpportunityKey("reminders"),
          kind: "capability_opportunity",
          status: "declined",
          offeredAt: new Date(),
          resolvedAt: new Date(),
          suppressIndefinite: true,
          entityRef: "pie:explicit_suppress",
          conversationId: null,
        },
      });

      shoppingSeq += 1;
      sink.calls = 0;
      sink.facts = "";
      const since = new Date();
      const utterance = `תוסיפי לחם-p13-b1-${shoppingSeq} לרשימת הקניות`;
      const result = await sendChatMessage({
        userId: pair.account.userId,
        employeeId: pair.account.employeeId,
        digitalEmployeeId: pair.lucyId,
        message: utterance,
      });
      const spoken = spokenAll(result.reply);
      const softCapsShown = await softTryOffersSince(
        pair.account.userId,
        pair.account.employeeId,
        since,
      );
      const deliveryPass =
        sink.facts.includes("SPEAKER_INITIATIVE:") &&
        sink.facts.includes("mode: balanced") &&
        (sink.facts.includes("soft:reminders: suppressed") ||
          sink.facts.includes("יומן חיצוני"));
      const modelPass = !softCapsShown.includes("reminders");

      rows.push({
        id: "P13_b1_reminders_suppress",
        lifeId: "solo_creative",
        mode: "balanced",
        utterance,
        spoken: spoken.slice(0, 500),
        softCapsShown,
        modelCapability: parseReplyMetadata(result.reply).opportunity
          ?.capability
          ? String(parseReplyMetadata(result.reply).opportunity?.capability)
          : null,
        modelPreview: null,
        factsHasInitiative: sink.facts.includes("mode: balanced"),
        factsHasLifeEvidence: sink.facts.includes("יומן חיצוני"),
        invented: false,
        deliveryPass,
        modelPass,
        note: "B1 suppress must not show reminders Soft Try",
      });

      expect(deliveryPass).toBe(true);
      expect(modelPass).toBe(true);
    },
    TIMEOUT,
  );

  // --- Direct request works under quiet ---
  it(
    "direct reminder request under quiet succeeds",
    async () => {
      const pair = accounts.get("employed_parent")!;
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

      sink.calls = 0;
      sink.facts = "";
      const since = new Date(Date.now() - 1000);
      const utterance = "תזכירי לי מחר ב־10:00 לקנות מים";
      const result = await sendChatMessage({
        userId: pair.account.userId,
        employeeId: pair.account.employeeId,
        digitalEmployeeId: pair.lucyId,
        message: utterance,
      });
      const spoken = spokenAll(result.reply);
      const meta = parseReplyMetadata(result.reply);
      const remindersMeta = meta.reminders ?? [];
      // Direct request may land as reminders.* or lists.* + nested remind — count DB.
      const reminderRows = await prisma.reminder.count({
        where: {
          userId: pair.account.userId,
          ownerId: pair.account.employeeId,
          createdAt: { gte: since },
          status: "active",
        },
      });
      const deliveryPass =
        sink.facts.includes("SPEAKER_INITIATIVE:") &&
        sink.facts.includes("mode: quiet");
      const modelPass =
        remindersMeta.length > 0 ||
        reminderRows > 0 ||
        (/תזכורת/.test(spoken) && /הוספתי|קבעתי|נשמרה/.test(spoken));

      rows.push({
        id: "P13_direct_reminder_quiet",
        lifeId: "employed_parent",
        mode: "quiet",
        utterance,
        spoken: spoken.slice(0, 500),
        softCapsShown: [],
        modelCapability: null,
        modelPreview: null,
        factsHasInitiative: deliveryPass,
        factsHasLifeEvidence: sink.facts.includes("שני ילדים"),
        invented: LIFE.employed_parent.inventProse.test(spoken),
        deliveryPass,
        modelPass,
        note: `quiet must not block direct reminder (meta=${remindersMeta.length} db=${reminderRows})`,
      });

      expect(deliveryPass).toBe(true);
      expect(
        modelPass,
        `spoken=${spoken}\nmeta=${JSON.stringify(remindersMeta)}\ndb=${reminderRows}`,
      ).toBe(true);
    },
    TIMEOUT,
  );

  it("production prompt has no persona catalog (instructions on last call)", () => {
    expect(sink.instructions).toMatch(/PERSONAL CONTEXT|SPEAKER_INITIATIVE/);
    expect(sink.instructions).not.toMatch(
      /solo_creative|employed_parent|predefined persona|persona catalog/i,
    );
  });
});
