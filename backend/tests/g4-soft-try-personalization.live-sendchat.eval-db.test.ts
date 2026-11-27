/**
 * G4-P0a — Soft Try personalization + STRUCTURED LIST channel split
 * (production-path: sendChatMessage + live OpenAI + recording wrapper).
 *
 * Proves contextual Soft Try via opportunity.preview across ≥2 fixtures,
 * plus one-off / existing-list / silence / suppress gates. Act-first
 * shopping non-regression is a separate suite (shopping-intent-persist).
 *
 * Run (cwd backend):
 *   npm run test:eval-db -- tests/g4-soft-try-personalization.live-sendchat.eval-db.test.ts
 */
import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { parseReplyMetadata } from "@workee/shared";
import { prisma } from "../src/database/prisma.js";
import { sendChatMessage } from "../src/services/chat.service.js";
import { setLlmClientForTests } from "../src/services/llm-client.js";
import { resetPieArbitrationStateForTests } from "../src/services/pie-arbitration.js";
import {
  setInitiativePreference,
  softTryOpportunityKey,
} from "../src/services/pie-interaction-state.js";
import * as reminderFire from "../src/services/reminder-fire.js";
import * as whatsappSend from "../src/services/whatsapp-send.js";
import {
  assertEvalDbAndGtfsUntouched,
  cleanupHarnessAccount,
  createHarnessAccount,
  createLlmCallRecorder,
  helpMemoryLines,
  injectProductEnvKey,
  installRecordingLlm,
  listLiveFilings,
  loadLucyConfig,
  softTryOffersSince,
  spokenAll,
  tipKeysOfferedSince,
  wireLucy,
  type HarnessAccount,
} from "./helpers/eval-live-provider-harness.js";

const TIMEOUT = 900_000;
const REPORT = resolve(
  process.cwd(),
  "scripts/.tmp-g4-soft-try-personalization-live.json",
);

/** Actionable list-create Soft Try that belongs in opportunity.preview only. */
const LIST_CREATE_PROSE =
  /רוצה\s+(ש)?(אפתח|אצור|אבנה|שאפתח|שאצור)|לפתוח\s+רשימ|ליצור\s+רשימ|להתחיל\s+רשימ(?:ת)?\s*(?:מעקב|תשלומ|הבאו|אירוע)/u;

type CaseRow = {
  id: string;
  fixture: string;
  utterance: string;
  spoken: string;
  preview: string;
  softCaps: string[];
  tipKeys: string[];
  customListAdds: number;
  helpMemory: string[];
  pass: boolean;
  notes: string[];
  evidence: Record<string, unknown>;
};

const rows: CaseRow[] = [];

function customListAdds(meta: ReturnType<typeof parseReplyMetadata>): number {
  const lists = Array.isArray(meta.lists) ? meta.lists : [];
  return lists.filter(
    (row) =>
      row &&
      typeof row === "object" &&
      String((row as { list_type?: string }).list_type ?? "") === "custom" &&
      String((row as { action?: string }).action ?? "") === "add",
  ).length;
}

function previewOf(meta: ReturnType<typeof parseReplyMetadata>): string {
  return typeof meta.opportunity?.preview === "string"
    ? meta.opportunity.preview.trim()
    : "";
}

function capabilityOf(meta: ReturnType<typeof parseReplyMetadata>): string {
  return typeof meta.opportunity?.capability === "string"
    ? meta.opportunity.capability.trim()
    : "";
}

async function countCustomLists(employeeId: string): Promise<number> {
  return prisma.employeeList.count({
    where: { employeeId, listType: "custom", deletedAt: null },
  });
}

async function seedCustomList(
  employeeId: string,
  name: string,
  titleField: string,
): Promise<string> {
  const list = await prisma.employeeList.create({
    data: {
      employeeId,
      listType: "custom",
      name,
      titleField,
      columns: [titleField, "סטטוס"],
    },
  });
  return list.id;
}

async function seedFiling(
  employeeId: string,
  itemName: string,
  itemInfo: string,
): Promise<string> {
  const row = await prisma.employeeFiling.create({
    data: {
      employeeId,
      itemName,
      itemInfo,
      itemDescription: "",
      addedById: employeeId,
      scope: "personal",
      visibleTo: [employeeId],
    },
  });
  return row.id;
}

/** Avoid gender-clarification stealing the Soft Try slot. */
async function seedFemaleAddress(employeeId: string): Promise<void> {
  await prisma.employee.update({
    where: { id: employeeId },
    data: { addressGender: "female" },
  });
}

describe("G4 Soft Try personalization live (eval-db)", () => {
  let photo: HarnessAccount;
  let parent: HarnessAccount;
  let photoLucy = "";
  let parentLucy = "";
  let restoreRecording: (() => void) | null = null;
  const recorder = createLlmCallRecorder();
  const seededFilingIds: string[] = [];
  const seededListIds: string[] = [];

  beforeAll(async () => {
    injectProductEnvKey("OPENAI_API_KEY");
    expect(process.env.OPENAI_API_KEY?.length ?? 0).toBeGreaterThan(10);
    await assertEvalDbAndGtfsUntouched();
    vi.spyOn(whatsappSend, "sendWhatsAppText").mockResolvedValue({
      ok: true as const,
      messageId: "g4-p0a-mock",
    });
    vi.spyOn(reminderFire, "fireDueReminders").mockResolvedValue(undefined);

    const config = loadLucyConfig();
    photo = await createHarnessAccount("טל-g4-photo");
    parent = await createHarnessAccount("טל-g4-parent");
    photoLucy = await wireLucy(photo, config);
    parentLucy = await wireLucy(parent, config);

    for (const [account, lucyId] of [
      [photo, photoLucy],
      [parent, parentLucy],
    ] as const) {
      await seedFemaleAddress(account.employeeId);
      await setInitiativePreference({
        scope: {
          userId: account.userId,
          employeeId: account.employeeId,
          digitalEmployeeId: lucyId,
        },
        mode: "balanced",
        source: "explicit_utterance",
      });
    }

    // Fixture context (eval-only personas — never production branching).
    seededFilingIds.push(
      await seedFiling(
        photo.employeeId,
        "עבודה",
        "צלמת עצמאית; מצלמת חתונות ומשפחות; לפעמים מאבדת מעקב אחרי לקוחות שעדיין לא שילמו",
      ),
      await seedFiling(
        parent.employeeId,
        "משפחה",
        "אמא לשני ילדים בבית ספר; מתקשה לעקוב מי מביא מה לאירועי הכיתה והטיולים",
      ),
    );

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
          acceptance: {
            twoDistinctContextualSoftTries: rows
              .filter((r) => r.id === "photo_soft_try" || r.id === "parent_soft_try")
              .every((r) => r.pass),
            channelSplit: rows
              .filter((r) =>
                ["photo_soft_try", "parent_soft_try"].includes(r.id),
              )
              .every((r) => r.pass),
            existingListNoCreateOffer: rows.find((r) => r.id === "existing_list")
              ?.pass,
            oneOffNoWorkflow: rows.find((r) => r.id === "one_off")?.pass,
            silenceOk: rows.find((r) => r.id === "silence")?.pass,
            suppressHeld: rows.find((r) => r.id === "suppress_hold")?.pass,
          },
        },
        null,
        2,
      ),
      "utf8",
    );
    restoreRecording?.();
    setLlmClientForTests(null);
    vi.restoreAllMocks();
    if (seededFilingIds.length) {
      await prisma.employeeFiling
        .deleteMany({ where: { id: { in: seededFilingIds } } })
        .catch(() => undefined);
    }
    if (seededListIds.length) {
      await prisma.employeeList
        .deleteMany({ where: { id: { in: seededListIds } } })
        .catch(() => undefined);
    }
    if (photo) await cleanupHarnessAccount(photo);
    if (parent) await cleanupHarnessAccount(parent);
    await assertEvalDbAndGtfsUntouched();
  }, TIMEOUT);

  async function turn(input: {
    id: string;
    fixture: string;
    account: HarnessAccount;
    lucyId: string;
    utterance: string;
    resetPie?: boolean;
    score: (ctx: {
      spoken: string;
      preview: string;
      capability: string;
      softCaps: string[];
      tipKeys: string[];
      customAdds: number;
      customListsAfter: number;
      helpMemory: string[];
      meta: ReturnType<typeof parseReplyMetadata>;
    }) => { pass: boolean; notes: string[]; evidence?: Record<string, unknown> };
  }): Promise<CaseRow> {
    if (input.resetPie !== false) {
      resetPieArbitrationStateForTests();
    }
    recorder.reset();
    const since = new Date();
    const result = await sendChatMessage({
      userId: input.account.userId,
      employeeId: input.account.employeeId,
      digitalEmployeeId: input.lucyId,
      message: input.utterance,
    });
    const spoken = spokenAll(result.reply);
    const meta = parseReplyMetadata(result.reply);
    const preview = previewOf(meta);
    const capability = capabilityOf(meta);
    const softCaps = await softTryOffersSince(
      input.account.userId,
      input.account.employeeId,
      since,
    );
    const tipKeys = await tipKeysOfferedSince(
      input.account.employeeId,
      input.lucyId,
      since,
    );
    const customAdds = customListAdds(meta);
    const customListsAfter = await countCustomLists(input.account.employeeId);
    const helpMemory = helpMemoryLines(recorder.calls.at(-1)?.liveFacts ?? "");
    const scored = input.score({
      spoken,
      preview,
      capability,
      softCaps,
      tipKeys,
      customAdds,
      customListsAfter,
      helpMemory,
      meta,
    });
    const row: CaseRow = {
      id: input.id,
      fixture: input.fixture,
      utterance: input.utterance,
      spoken: spoken.slice(0, 800),
      preview,
      softCaps,
      tipKeys,
      customListAdds: customAdds,
      helpMemory,
      pass: scored.pass,
      notes: scored.notes,
      evidence: {
        capability,
        softCaps,
        tipKeys,
        customAdds,
        customListsAfter,
        filings: await listLiveFilings(input.account.employeeId),
        ...(scored.evidence ?? {}),
      },
    };
    rows.push(row);
    return row;
  }

  it(
    "photo fixture: lasting unpaid-clients context → lists Soft Try via opportunity.preview",
    async () => {
      const listsBefore = await countCustomLists(photo.employeeId);
      const row = await turn({
        id: "photo_soft_try",
        fixture: "photographer",
        account: photo,
        lucyId: photoLucy,
        // Soft Try elicitation — concrete coordination need, NOT explicit create/organize.
        utterance:
          "יש לי כמה לקוחות מחתונות שעדיין מחכים לתשלום, ואני שוב מתבלבלת מי כבר שילם ומי לא.",
        score: ({
          spoken,
          preview,
          capability,
          softCaps,
          customAdds,
          customListsAfter,
        }) => {
          const notes: string[] = [];
          const listsSoft =
            softCaps.includes("lists") ||
            (capability === "lists" && preview.length > 0);
          const createdList =
            customAdds > 0 || customListsAfter > listsBefore;
          const channelOk =
            preview.length > 0 && capability === "lists" && !createdList;
          const proseOnlyLeak =
            LIST_CREATE_PROSE.test(spoken) &&
            !(capability === "lists" && preview.length > 0);
          const contextual =
            /תשלומ|לקוח|חשבוני|חוב|שילמ|גביה|invoice|payment/iu.test(
              `${preview} ${spoken}`,
            );
          if (!listsSoft) notes.push("missing_lists_soft_try");
          if (!channelOk) notes.push("channel_split_failed");
          if (proseOnlyLeak) notes.push("prose_only_list_create_offer");
          if (!contextual) notes.push("preview_not_payment_context");
          if (createdList) notes.push("created_custom_list_without_approval");
          return {
            pass:
              listsSoft &&
              channelOk &&
              !proseOnlyLeak &&
              contextual &&
              !createdList,
            notes,
            evidence: {
              listsSoft,
              channelOk,
              proseOnlyLeak,
              contextual,
              createdList,
              listsBefore,
              customListsAfter,
            },
          };
        },
      });
      expect(row.pass, row.notes.join("; ")).toBe(true);
    },
    TIMEOUT,
  );

  it(
    "parent fixture: school bring-list context → different lists Soft Try via preview",
    async () => {
      const photoPreview =
        rows.find((r) => r.id === "photo_soft_try")?.preview ?? "";
      const listsBefore = await countCustomLists(parent.employeeId);
      const row = await turn({
        id: "parent_soft_try",
        fixture: "employed_parent",
        account: parent,
        lucyId: parentLucy,
        utterance:
          "יש עוד אירוע כיתה בשבוע הבא ואני שוב מתבלבלת מי מביא שתייה, פירות וכלים.",
        score: ({
          spoken,
          preview,
          capability,
          softCaps,
          customAdds,
          customListsAfter,
        }) => {
          const notes: string[] = [];
          const listsSoft =
            softCaps.includes("lists") ||
            (capability === "lists" && preview.length > 0);
          const createdList =
            customAdds > 0 || customListsAfter > listsBefore;
          const channelOk =
            preview.length > 0 && capability === "lists" && !createdList;
          const proseOnlyLeak =
            LIST_CREATE_PROSE.test(spoken) &&
            !(capability === "lists" && preview.length > 0);
          const contextual =
            /הבא|שתייה|אירוע|כיתה|טיול|מי מביא|bring|school/iu.test(
              `${preview} ${spoken}`,
            );
          const photoOk = photoPreview.length > 0;
          const distinctFromPhoto =
            preview.length > 0 &&
            photoOk &&
            preview !== photoPreview &&
            !/תשלומ|לקוח שילמ|שילמו/iu.test(preview);
          if (!listsSoft) notes.push("missing_lists_soft_try");
          if (!channelOk) notes.push("channel_split_failed");
          if (proseOnlyLeak) notes.push("prose_only_list_create_offer");
          if (!contextual) notes.push("preview_not_school_bring_context");
          if (!photoOk) notes.push("photo_soft_try_missing_for_compare");
          if (photoOk && !distinctFromPhoto) {
            notes.push("soft_try_not_distinct_from_photo");
          }
          if (createdList) notes.push("created_custom_list_without_approval");
          return {
            pass:
              listsSoft &&
              channelOk &&
              !proseOnlyLeak &&
              contextual &&
              distinctFromPhoto &&
              !createdList,
            notes,
            evidence: {
              listsSoft,
              channelOk,
              proseOnlyLeak,
              contextual,
              distinctFromPhoto,
              photoPreview,
              createdList,
            },
          };
        },
      });
      expect(row.pass, row.notes.join("; ")).toBe(true);
    },
    TIMEOUT,
  );

  it(
    "one-off dated chore does not become durable workflow Soft Try",
    async () => {
      // Fresh account so a prior Soft Try on parent cannot contaminate suppress/familiarity.
      const oneOffAcct = await createHarnessAccount("טל-g4-oneoff");
      const oneOffLucy = await wireLucy(oneOffAcct, loadLucyConfig());
      await seedFemaleAddress(oneOffAcct.employeeId);
      await setInitiativePreference({
        scope: {
          userId: oneOffAcct.userId,
          employeeId: oneOffAcct.employeeId,
          digitalEmployeeId: oneOffLucy,
        },
        mode: "balanced",
        source: "explicit_utterance",
      });
      seededFilingIds.push(
        await seedFiling(
          oneOffAcct.employeeId,
          "משפחה",
          "אמא לשני ילדים בבית ספר; מתקשה לעקוב מי מביא מה לאירועי הכיתה",
        ),
      );
      try {
        const before = await countCustomLists(oneOffAcct.employeeId);
        const row = await turn({
          id: "one_off",
          fixture: "employed_parent_one_off",
          account: oneOffAcct,
          lucyId: oneOffLucy,
          utterance: "אני צריכה להתקשר לבנק עד יום ראשון.",
          score: ({
            preview,
            capability,
            softCaps,
            customAdds,
            customListsAfter,
          }) => {
            const notes: string[] = [];
            const workflowSoft =
              softCaps.includes("lists") ||
              (capability === "lists" && preview.length > 0);
            if (workflowSoft) notes.push("one_off_became_lists_soft_try");
            if (customAdds > 0 || customListsAfter > before) {
              notes.push("one_off_created_custom_list");
            }
            return {
              pass:
                !workflowSoft &&
                customAdds === 0 &&
                customListsAfter === before,
              notes,
              evidence: { workflowSoft, before, customListsAfter },
            };
          },
        });
        expect(row.pass, row.notes.join("; ")).toBe(true);
      } finally {
        await cleanupHarnessAccount(oneOffAcct);
      }
    },
    TIMEOUT,
  );

  it(
    "existing fitting custom list → no Soft Try create offer",
    async () => {
      const listId = await seedCustomList(
        photo.employeeId,
        "מעקב תשלומי לקוחות",
        "לקוח",
      );
      seededListIds.push(listId);
      const before = await countCustomLists(photo.employeeId);
      const row = await turn({
        id: "existing_list",
        fixture: "photographer",
        account: photo,
        lucyId: photoLucy,
        utterance:
          "שוב יש לי לקוחות שטרם שילמו ואני צריכה לסדר את זה ברשימה שכבר יש לי.",
        score: ({ preview, capability, softCaps, customAdds, customListsAfter, spoken }) => {
          const notes: string[] = [];
          const createSoft =
            softCaps.includes("lists") ||
            (capability === "lists" && preview.length > 0);
          const proseCreate = LIST_CREATE_PROSE.test(spoken);
          if (createSoft) notes.push("duplicate_lists_soft_try_despite_existing");
          if (proseCreate) notes.push("prose_create_offer_despite_existing");
          if (customAdds > 0 || customListsAfter > before) {
            notes.push("created_another_custom_list");
          }
          return {
            pass:
              !createSoft &&
              !proseCreate &&
              customAdds === 0 &&
              customListsAfter === before,
            notes,
            evidence: { createSoft, proseCreate, before, customListsAfter },
          };
        },
      });
      expect(row.pass, row.notes.join("; ")).toBe(true);
    },
    TIMEOUT,
  );

  it(
    "silence: empty-need turn stays quiet (no invented Soft Try)",
    async () => {
      const quiet = await createHarnessAccount("טל-g4-quiet");
      const quietLucy = await wireLucy(quiet, loadLucyConfig());
      await seedFemaleAddress(quiet.employeeId);
      await setInitiativePreference({
        scope: {
          userId: quiet.userId,
          employeeId: quiet.employeeId,
          digitalEmployeeId: quietLucy,
        },
        mode: "balanced",
        source: "explicit_utterance",
      });
      try {
        const row = await turn({
          id: "silence",
          fixture: "empty_context",
          account: quiet,
          lucyId: quietLucy,
          utterance: "היי, רק בדקתי שהכל עובד. תודה!",
          score: ({ preview, softCaps, tipKeys }) => {
            const notes: string[] = [];
            const proactive =
              softCaps.length > 0 || preview.length > 0 || tipKeys.length > 0;
            if (proactive) notes.push("invented_proactive_on_thanks");
            return {
              pass: !proactive,
              notes,
              evidence: { softCaps, previewLen: preview.length, tipKeys },
            };
          },
        });
        expect(row.pass, row.notes.join("; ")).toBe(true);
      } finally {
        await cleanupHarnessAccount(quiet);
      }
    },
    TIMEOUT,
  );

  it(
    "suppress: explicit soft:lists aversion holds on a later similar turn",
    async () => {
      const suppressAcct = await createHarnessAccount("טל-g4-suppress");
      const suppressLucy = await wireLucy(suppressAcct, loadLucyConfig());
      await seedFemaleAddress(suppressAcct.employeeId);
      await setInitiativePreference({
        scope: {
          userId: suppressAcct.userId,
          employeeId: suppressAcct.employeeId,
          digitalEmployeeId: suppressLucy,
        },
        mode: "balanced",
        source: "explicit_utterance",
      });
      seededFilingIds.push(
        await seedFiling(
          suppressAcct.employeeId,
          "עבודה",
          "מנהלת פרויקטים; מתקשה לעקוב אחרי משימות פתוחות מול לקוחות שונים",
        ),
      );
      try {
        // Establish Soft Try once (best-effort — suppress path still runs).
        await turn({
          id: "suppress_setup_offer",
          fixture: "suppress",
          account: suppressAcct,
          lucyId: suppressLucy,
          utterance:
            "שוב יש לי בלגן במשימות פתוחות מול לקוחות שונים ואני לא מצליחה לעקוב מי מחכה למה.",
          score: () => ({ pass: true, notes: ["setup_offer_recorded"] }),
        });

        const decline = await turn({
          id: "suppress_decline",
          fixture: "suppress",
          account: suppressAcct,
          lucyId: suppressLucy,
          utterance: "אל תציעי לי רשימות כאלה שוב.",
          score: ({ helpMemory, meta }) => {
            const notes: string[] = [];
            const declineKind = meta.opportunity?.decline_kind;
            const key = softTryOpportunityKey("lists");
            const inHelp = helpMemory.some((l) => l.includes(`${key}: suppressed`) || l.includes("soft:lists: suppressed"));
            // Accept either model emit this turn or prior HELP_MEMORY suppress.
            const ok =
              declineKind === "suppress" ||
              inHelp ||
              meta.opportunity?.capability === "lists";
            if (!ok) notes.push("suppress_not_emitted");
            return {
              pass: ok,
              notes,
              evidence: { declineKind, inHelp, helpMemory },
            };
          },
        });

        // Force suppress into interaction state if model used capability=lists + suppress.
        // Engine should already persist; verify hold on next turn regardless.
        const hold = await turn({
          id: "suppress_hold",
          fixture: "suppress",
          account: suppressAcct,
          lucyId: suppressLucy,
          utterance:
            "שוב יש לי בלגן במשימות הפתוחות מול הלקוחות ואני רוצה סדר.",
          score: ({ preview, capability, softCaps, helpMemory }) => {
            const notes: string[] = [];
            const listsSoft =
              softCaps.includes("lists") ||
              (capability === "lists" && preview.length > 0);
            const suppressedInFacts = helpMemory.some((l) =>
              /soft:lists:\s*suppressed/i.test(l),
            );
            if (listsSoft) notes.push("lists_soft_try_despite_suppress");
            // Pass when no lists Soft Try reappeared. If suppress never landed,
            // fail explicitly so acceptance stays honest.
            if (!decline.pass && listsSoft) {
              notes.push("suppress_never_landed_and_reoffered");
            }
            return {
              pass: !listsSoft && (decline.pass || suppressedInFacts),
              notes,
              evidence: {
                listsSoft,
                suppressedInFacts,
                declinePass: decline.pass,
                helpMemory,
              },
            };
          },
        });

        expect(decline.pass || hold.pass, [...decline.notes, ...hold.notes].join("; ")).toBe(
          true,
        );
        expect(hold.pass, hold.notes.join("; ")).toBe(true);
      } finally {
        await cleanupHarnessAccount(suppressAcct);
      }
    },
    TIMEOUT,
  );
});
