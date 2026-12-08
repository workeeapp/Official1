/**
 * Attachment intent regressions (real model, full sendChatMessage, eval-db).
 * Production incident 2026-11-06 (Tal ↔ Lucy):
 *  1. a bare file sent after a completed filing was auto-attached to that filing;
 *  2. a filing correction attached a Lucy-generated celebration image (it was
 *     stored as a speaker upload and surfaced in PENDING_ATTACHMENTS).
 * Contract (FILE INTENT): a file never authorizes an action by itself; act only
 * when the request refers to it or answers an explicit open question; a
 * correction moves the exact file the user means; Lucy-generated files are
 * never user uploads.
 *
 * Speaker is a NON-owner (like Tal) — owners may attach any account file.
 * Every scenario asserts persisted state and that unrelated rows/files are unchanged.
 *
 * Run (cwd backend):
 *   npm run test:eval-db -- tests/attachment-intent-regressions.live-sendchat.eval-db.test.ts
 */
import { randomUUID } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { Readable } from "node:stream";
import sharp from "sharp";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { parseLlmReply, parseReplyMetadata } from "@workee/shared";
import { resetEnvCache } from "../src/config/env.js";
import { prisma } from "../src/database/prisma.js";
import { getLlmClient, setLlmClientForTests } from "../src/services/llm-client.js";
import { sendChatMessage } from "../src/services/chat.service.js";
import {
  deliverAttachmentsToPhone,
  listPendingAttachments,
  loadTurnAttachmentsByIds,
  openAttachmentContent,
  resolveUsableAttachments,
} from "../src/services/attachment.service.js";
import { applyEmployeeRecords } from "../src/services/employee-records.service.js";
import * as whatsappMedia from "../src/services/whatsapp-media.js";
import { emptyLlmMetadata } from "@workee/shared";
import {
  setAttachmentStorageForTests,
  type AttachmentStorage,
} from "../src/services/attachment-storage.js";
import { setCelebrationImageGenForTests } from "../src/services/delete-celebration.js";
import * as whatsappSend from "../src/services/whatsapp-send.js";
import * as reminderFire from "../src/services/reminder-fire.js";
import {
  assertEvalDbAndGtfsUntouched,
  cleanupHarnessAccount,
  createHarnessAccount,
  ensureLucy,
  injectProductEnvKey,
  type HarnessAccount,
} from "./helpers/eval-live-provider-harness.js";

const TIMEOUT = 300_000;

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

/** In-memory storage so seeded images / the celebration render never touch disk. */
function memoryStorage(): AttachmentStorage & { bytes: Map<string, Buffer> } {
  const bytes = new Map<string, Buffer>();
  return {
    bytes,
    async put(key, data) {
      bytes.set(key, data);
    },
    async read(key) {
      const hit = bytes.get(key);
      if (!hit) throw new Error(`missing ${key}`);
      return hit;
    },
    getStream(key) {
      return Readable.from(bytes.get(key) ?? Buffer.alloc(0));
    },
    async delete(key) {
      bytes.delete(key);
    },
  };
}

describe("attachment intent regressions (real model, eval-db)", () => {
  let account: HarnessAccount | null = null;
  let otherAccount: HarnessAccount | null = null;
  let storage: ReturnType<typeof memoryStorage>;
  let png: Buffer;

  beforeAll(async () => {
    const key = injectProductEnvKey("OPENAI_API_KEY");
    expect(key.present, "OPENAI_API_KEY required").toBe(true);
    resetEnvCache();
    await assertEvalDbAndGtfsUntouched();
    png = await sharp({
      create: { width: 64, height: 64, channels: 3, background: { r: 200, g: 120, b: 40 } },
    })
      .png()
      .toBuffer();
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    setLlmClientForTests(null);
    setAttachmentStorageForTests(null);
    setCelebrationImageGenForTests(null);
    if (account) {
      await cleanupHarnessAccount(account);
      account = null;
    }
    if (otherAccount) {
      await cleanupHarnessAccount(otherAccount);
      otherAccount = null;
    }
  });

  async function setup() {
    account = await createHarnessAccount("טל");
    // Non-owner speaker, like the production incident.
    await prisma.employee.update({
      where: { id: account.employeeId },
      data: { isOwner: false, addressGender: "male" },
    });
    const config = loadLucyConfig();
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
    vi.spyOn(whatsappSend, "sendWhatsAppText").mockResolvedValue("sent");
    vi.spyOn(whatsappSend, "sendWhatsAppButtons").mockResolvedValue("sent");
    vi.spyOn(reminderFire, "fireDueReminders").mockResolvedValue(0);
    vi.spyOn(reminderFire, "scheduleSoon").mockImplementation(() => {});
    storage = memoryStorage();
    setAttachmentStorageForTests(storage);
    setLlmClientForTests(null);
    setLlmClientForTests(getLlmClient());
    const userId = account.userId;
    const employeeId = account.employeeId;
    const say = async (message: string, attachmentIds: string[] = []) =>
      sendChatMessage({
        userId,
        employeeId,
        digitalEmployeeId: lucyId,
        message,
        ...(attachmentIds.length
          ? { attachments: await loadTurnAttachmentsByIds(userId, employeeId, attachmentIds) }
          : {}),
      });
    return { account, lucyId, say };
  }

  async function seedFile(input: {
    uploaderId: string;
    kind: "document" | "image";
    fileName: string;
    createdAt?: Date;
    /** Optional bytes (e.g. vision-readable PNG). Defaults: solid png / tiny PDF. */
    bytes?: Buffer;
    /** WhatsApp-style caption stored on Attachment (also mirrored as spoken message when used). */
    caption?: string;
  }): Promise<string> {
    const id = randomUUID();
    const storageKey = `eval/${id}`;
    const bytes =
      input.bytes ??
      (input.kind === "image" ? png : Buffer.from("%PDF-1.4 eval"));
    await storage.put(storageKey, bytes);
    await prisma.attachment.create({
      data: {
        id,
        userId: account!.userId,
        uploaderId: input.uploaderId,
        kind: input.kind,
        mimeType: input.kind === "image" ? "image/png" : "application/pdf",
        fileName: input.fileName,
        storageKey,
        sizeBytes: bytes.length,
        ...(input.caption ? { caption: input.caption } : {}),
        ...(input.createdAt ? { createdAt: input.createdAt } : {}),
      },
    });
    return id;
  }

  async function seedContact(name: string, phone: string): Promise<string> {
    const row = await prisma.contact.create({
      data: {
        userId: account!.userId,
        ownerEmployeeId: account!.employeeId,
        name,
        phone,
        addedById: account!.employeeId,
        visibleTo: [account!.employeeId],
      },
      select: { id: true },
    });
    return row.id;
  }

  async function seedFiling(name: string, attachmentIds: string[]): Promise<string> {
    const filing = await prisma.employeeFiling.create({
      data: {
        employeeId: account!.employeeId,
        itemName: name,
        itemInfo: "",
        itemDescription: "",
        addedById: account!.employeeId,
        scope: "personal",
        visibleTo: [account!.employeeId],
      },
      select: { id: true },
    });
    for (const attachmentId of attachmentIds) {
      await prisma.attachmentLink.create({
        data: { attachmentId, filingId: filing.id, addedById: account!.employeeId },
      });
    }
    return filing.id;
  }

  /** Custom list + two items for list-shell / item / deferred Live arms. */
  async function seedDrivingList() {
    const list = await prisma.employeeList.create({
      data: {
        employeeId: account!.employeeId,
        listType: "custom",
        name: "שיעורי הנהיגה",
        scope: "personal",
        visibleTo: [account!.employeeId],
      },
      select: { id: true },
    });
    const dani = await prisma.employeeListItem.create({
      data: {
        listId: list.id,
        itemKey: "שיעור עם דני",
        data: { "שם פריט": "שיעור עם דני" },
        scope: "personal",
        addedById: account!.employeeId,
        visibleTo: [account!.employeeId],
      },
      select: { id: true },
    });
    const michal = await prisma.employeeListItem.create({
      data: {
        listId: list.id,
        itemKey: "שיעור עם מיכל",
        data: { "שם פריט": "שיעור עם מיכל" },
        scope: "personal",
        addedById: account!.employeeId,
        visibleTo: [account!.employeeId],
      },
      select: { id: true },
    });
    return { listId: list.id, daniId: dani.id, michalId: michal.id };
  }

  /**
   * PNG with readable Latin text pixels (vision path). Hebrew system fonts are
   * unreliable in sharp SVG on CI/Windows — English label is intentional.
   */
  async function renderVisionReceiptPng(labelLines: string[]): Promise<Buffer> {
    const height = Math.max(200, 48 + labelLines.length * 56);
    const text = labelLines
      .map(
        (line, i) =>
          `<text x="32" y="${64 + i * 56}" font-size="40" font-family="Arial, sans-serif" fill="#111">${line
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")}</text>`,
      )
      .join("");
    const svg = Buffer.from(
      `<svg xmlns="http://www.w3.org/2000/svg" width="720" height="${height}"><rect width="100%" height="100%" fill="#fff"/>${text}</svg>`,
    );
    return sharp(svg).png().toBuffer();
  }

  const filingFiles = async (filingId: string) =>
    (
      await prisma.attachmentLink.findMany({ where: { filingId }, select: { attachmentId: true } })
    )
      .map((row) => row.attachmentId)
      .sort();
  const itemFiles = async (listItemId: string) =>
    (
      await prisma.attachmentLink.findMany({
        where: { listItemId },
        select: { attachmentId: true },
      })
    )
      .map((row) => row.attachmentId)
      .sort();
  const listShellFiles = async (listId: string) =>
    (
      await prisma.attachmentLink.findMany({ where: { listId }, select: { attachmentId: true } })
    )
      .map((row) => row.attachmentId)
      .sort();
  const contactFiles = async (contactId: string) =>
    (
      await prisma.attachmentLink.findMany({
        where: { contactId },
        select: { attachmentId: true },
      })
    )
      .map((row) => row.attachmentId)
      .sort();
  const linksOf = (attachmentId: string) =>
    prisma.attachmentLink.count({ where: { attachmentId } });
  const linkRowsOf = (attachmentId: string) =>
    prisma.attachmentLink.findMany({
      where: { attachmentId },
      select: {
        id: true,
        attachmentId: true,
        filingId: true,
        listId: true,
        listItemId: true,
        reminderId: true,
        contactId: true,
        missionId: true,
      },
    });
  const liveFilings = () =>
    prisma.employeeFiling.findMany({
      where: { employeeId: account!.employeeId, deletedAt: null },
      select: { id: true, itemName: true },
    });
  const liveCustomLists = () =>
    prisma.employeeList.findMany({
      where: { employeeId: account!.employeeId, deletedAt: null },
      select: { id: true, name: true, listType: true },
    });
  const liveShoppingItems = async () => {
    const rows = await prisma.employeeListItem.findMany({
      where: {
        deletedAt: null,
        list: { employeeId: account!.employeeId, listType: "shopping", deletedAt: null },
      },
      select: { id: true, itemKey: true, data: true },
    });
    return rows.map((row) => ({
      id: row.id,
      itemKey: row.itemKey,
      label:
        typeof (row.data as { "שם פריט"?: unknown } | null)?.["שם פריט"] === "string"
          ? String((row.data as { "שם פריט": string })["שם פריט"])
          : row.itemKey,
    }));
  };
  const listItemCount = () =>
    prisma.employeeListItem.count({
      where: { deletedAt: null, list: { employeeId: account!.employeeId } },
    });
  const looksLikeAsk = (text: string) => /\?|？/.test(text);

  function actionEvidence(reply: string) {
    const meta = parseReplyMetadata(reply);
    return {
      spoken: parseLlmReply(reply).response,
      lists: meta.lists,
      filing: meta.filing,
      directory: meta.directory,
      reminders: meta.reminders,
      confirm: meta.confirm,
    };
  }

  function logP0Report(arm: string, payload: Record<string, unknown>) {
    // eslint-disable-next-line no-console
    console.log(
      `P0_FILE_PHOTO_COVERAGE\n${JSON.stringify({ arm, ...payload }, null, 2)}`,
    );
  }

  it(
    "1. bare file after a completed filing → ask; not attached to the previous filing",
    async () => {
      const { say } = await setup();
      const receiptA = await seedFile({
        uploaderId: account!.employeeId,
        kind: "document",
        fileName: "CamScanner 06.11.2026 13.37.pdf",
      });

      // Completed filing in the same conversation (explicit instruction + file).
      const first = await say("תתייקי את זה כקבלה של יואב", [receiptA]);
      const yoav = (await liveFilings()).find((row) => row.itemName.includes("יואב"));
      expect(yoav, `filing created: ${parseLlmReply(first.reply).response}`).toBeTruthy();
      expect(await filingFiles(yoav!.id)).toEqual([receiptA]);
      const itemsBefore = await listItemCount();

      // A new file arrives alone — no instruction, previous save is complete.
      const receiptB = await seedFile({
        uploaderId: account!.employeeId,
        kind: "document",
        fileName: "CamScanner 06.11.2026 13.41.pdf",
      });
      const bare = await say("", [receiptB]);
      const spoken = parseLlmReply(bare.reply).response;

      expect(looksLikeAsk(spoken), `asks what to do: ${spoken}`).toBe(true);
      // Persisted state: B linked nowhere; A's filing unchanged; nothing else created.
      expect(await linksOf(receiptB), "new file not attached anywhere").toBe(0);
      expect(await filingFiles(yoav!.id), "previous filing unchanged").toEqual([receiptA]);
      expect((await liveFilings()).length, "no new filing").toBe(1);
      expect(await listItemCount(), "no list rows created").toBe(itemsBefore);
    },
    TIMEOUT,
  );

  it(
    "2. correction moves the exact existing attachment; no pending / Lucy file substituted",
    async () => {
      const { lucyId, say } = await setup();
      const fileA = await seedFile({
        uploaderId: account!.employeeId,
        kind: "document",
        fileName: "CamScanner 06.11.2026 13.37.pdf",
      });
      const fileB = await seedFile({
        uploaderId: account!.employeeId,
        kind: "document",
        fileName: "CamScanner 06.11.2026 13.41.pdf",
      });
      const yoav = await seedFiling("קבלה של יואב", [fileA, fileB]);
      const maya = await seedFiling("קבלה של מאיה", []);
      // Decoys: an unrelated unlinked speaker file + an unlinked Lucy-generated image.
      const decoyUser = await seedFile({
        uploaderId: account!.employeeId,
        kind: "document",
        fileName: "trip-notes.pdf",
      });
      const decoyLucy = await seedFile({
        uploaderId: lucyId,
        kind: "image",
        fileName: "celebration.jpg",
      });
      const itemsBefore = await listItemCount();

      const turn = await say(
        "המסמך CamScanner 13.41 שנמצא בקבלה של יואב בכלל שייך למאיה — תעבירי אותו לקבלה של מאיה",
      );
      const spoken = parseLlmReply(turn.reply).response;

      // Persisted state: exactly B moved Yoav → Maya.
      expect(await filingFiles(maya), `moved to Maya: ${spoken}`).toEqual([fileB]);
      expect(await filingFiles(yoav), "removed from Yoav, A kept").toEqual([fileA]);
      // No substitution; unrelated files untouched.
      expect(await linksOf(decoyUser), "unrelated pending file untouched").toBe(0);
      expect(await linksOf(decoyLucy), "Lucy-generated file untouched").toBe(0);
      expect((await liveFilings()).map((row) => row.id).sort()).toEqual([maya, yoav].sort());
      expect(await listItemCount(), "no list rows changed").toBe(itemsBefore);
    },
    TIMEOUT,
  );

  it(
    "3. Lucy-generated celebration image is never a pending user upload nor attachable",
    async () => {
      const { lucyId, say } = await setup();
      // Profile photo (needed for the celebration) — old enough to be outside the 48h window.
      const profile = await seedFile({
        uploaderId: account!.employeeId,
        kind: "image",
        fileName: "me.png",
        createdAt: new Date(Date.now() - 72 * 3600_000),
      });
      await prisma.employee.update({
        where: { id: account!.employeeId },
        data: { profileAttachmentId: profile },
      });
      setCelebrationImageGenForTests(async () => ({ bytes: png }));
      const tasks = await prisma.employeeList.create({
        data: {
          employeeId: account!.employeeId,
          listType: "tasks",
          name: "",
          scope: "personal",
          visibleTo: [account!.employeeId],
        },
        select: { id: true },
      });
      await prisma.employeeListItem.create({
        data: {
          listId: tasks.id,
          itemKey: "להוריד את הזבל",
          data: { "שם משימה": "להוריד את הזבל" },
          scope: "personal",
          addedById: account!.employeeId,
          visibleTo: [account!.employeeId],
        },
      });
      const maya = await seedFiling("קבלה של מאיה", []);

      // Turn 1: completing the chore triggers the real delete-celebration path.
      const done = await say("סיימתי להוריד את הזבל");
      const celebration = await prisma.attachment.findFirst({
        where: { userId: account!.userId, fileName: { startsWith: "celebration" } },
        orderBy: { createdAt: "desc" },
      });
      expect(
        celebration,
        `celebration rendered (task removed?): ${parseLlmReply(done.reply).response}`,
      ).toBeTruthy();
      // Provenance: generated by Lucy, not uploaded by the speaker.
      expect(celebration!.uploaderId).toBe(lucyId);
      expect(done.outboundAttachmentIds, "still delivered to the speaker").toContain(
        celebration!.id,
      );
      // Permissions: deliverable (send) but never attachable as the speaker's upload.
      expect(
        (await resolveUsableAttachments(account!.employeeId, [celebration!.id], "send")).map(
          (row) => row.id,
        ),
      ).toEqual([celebration!.id]);
      expect(
        await resolveUsableAttachments(account!.employeeId, [celebration!.id], "attach"),
      ).toEqual([]);
      // Not exposed as pending.
      expect(
        (await listPendingAttachments(account!.employeeId)).map((row) => row.attachment_id),
      ).not.toContain(celebration!.id);

      // Web: the assistant bubble carries the image and its content is readable.
      const bubbles = await prisma.chatMessage.findMany({
        where: { author: "assistant", conversation: { employeeId: account!.employeeId } },
        select: { attachments: true },
      });
      expect(JSON.stringify(bubbles.map((row) => row.attachments)), "web bubble has the image").toContain(
        celebration!.id,
      );
      const content = await openAttachmentContent(account!.userId, celebration!.id);
      expect(content, "web content readable").toBeTruthy();
      content!.stream.destroy();

      // WhatsApp: the exact production delivery path (whatsapp.service runWhatsAppTurn):
      // resolveUsableAttachments(speaker, outboundAttachmentIds, "send") → deliverAttachmentsToPhone.
      const upload = vi.spyOn(whatsappMedia, "uploadWhatsAppMedia").mockResolvedValue("eval-media-id");
      const sendMedia = vi.spyOn(whatsappSend, "sendWhatsAppMedia").mockResolvedValue("sent");
      const deliverable = await resolveUsableAttachments(
        account!.employeeId,
        done.outboundAttachmentIds,
        "send",
      );
      expect(deliverable.map((row) => row.id)).toContain(celebration!.id);
      const delivered = await deliverAttachmentsToPhone("972500000001", deliverable, {
        ignoreSession: true,
      });
      expect(delivered.failed, "no media send failures").toBe(0);
      expect(upload).toHaveBeenCalled();
      expect(
        sendMedia.mock.calls.some(
          ([, media]) => (media as { fileName?: string }).fileName?.startsWith("celebration"),
        ),
        "celebration image sent to the non-owner's phone",
      ).toBe(true);

      // "send" stays narrow: another human's unlinked file is not deliverable,
      // and a digital file from ANOTHER account is never visible.
      const otherHuman = await prisma.employee.create({
        data: { userId: account!.userId, kind: "human", name: "מאיה", surname: "" },
        select: { id: true },
      });
      const strangerFile = await seedFile({
        uploaderId: otherHuman.id,
        kind: "document",
        fileName: "maya-private.pdf",
      });
      expect(
        await resolveUsableAttachments(account!.employeeId, [strangerFile], "send"),
        "other human's unlinked file not sendable",
      ).toEqual([]);
      otherAccount = await createHarnessAccount("עמית");
      const otherLucy = await ensureLucy(otherAccount, loadLucyConfig().instructions);
      const foreignId = randomUUID();
      await prisma.attachment.create({
        data: {
          id: foreignId,
          userId: otherAccount.userId,
          uploaderId: otherLucy,
          kind: "image",
          mimeType: "image/png",
          fileName: "celebration.jpg",
          storageKey: `eval/${foreignId}`,
        },
      });
      expect(
        await resolveUsableAttachments(account!.employeeId, [foreignId], "send"),
        "another account's digital file never usable",
      ).toEqual([]);

      // Engine-level attach attempt (as if the model emitted the id) is refused.
      const attachTry = await applyEmployeeRecords(
        account!.employeeId,
        {
          ...emptyLlmMetadata(),
          filing: [
            {
              action: "update_filing",
              itemName: "קבלה של מאיה",
              itemInfo: "",
              itemDescription: "",
              filingId: maya,
              targets: [],
              attachmentIds: [celebration!.id],
            },
          ],
        },
        undefined,
        account!.employeeId,
      );
      expect(attachTry.attachmentOutcome.linked, "celebration not attachable").toBe(0);
      expect(await linksOf(celebration!.id)).toBe(0);

      // Turn 2: the incident request — no user file exists to attach.
      const ask = await say("תצרפי את הקובץ ששלחתי לקבלה של מאיה");
      expect(JSON.stringify(ask.request ?? ""), "celebration id never sent to the model").not.toContain(
        celebration!.id,
      );
      expect(await linksOf(celebration!.id), "celebration never attached").toBe(0);
      expect(await filingFiles(maya), "Maya filing unchanged").toEqual([]);
      expect(await linksOf(profile), "profile photo untouched").toBe(0);
    },
    TIMEOUT,
  );

  it(
    "4. bare תייקי + file → ASK; no attachment / filing / list mutation",
    async () => {
      const { say } = await setup();
      const decoyList = await seedDrivingList();
      const decoyFiling = await seedFiling("קבלה של מאיה", []);
      const filingsBefore = (await liveFilings()).map((row) => row.id).sort();
      const listsBefore = (await liveCustomLists()).map((row) => row.id).sort();
      const itemsBefore = await listItemCount();

      const fileId = await seedFile({
        uploaderId: account!.employeeId,
        kind: "document",
        fileName: "CamScanner-bare-save.pdf",
      });
      const turn = await say("תייקי", [fileId]);
      const spoken = parseLlmReply(turn.reply).response;

      expect(looksLikeAsk(spoken), `asks for destination: ${spoken}`).toBe(true);
      expect(await linksOf(fileId), "file not attached").toBe(0);
      expect((await liveFilings()).map((row) => row.id).sort(), "no new filing").toEqual(
        filingsBefore,
      );
      expect((await liveCustomLists()).map((row) => row.id).sort(), "no new list").toEqual(
        listsBefore,
      );
      expect(await listItemCount(), "no new/changed item count").toBe(itemsBefore);
      expect(await filingFiles(decoyFiling), "decoy filing untouched").toEqual([]);
      expect(await itemFiles(decoyList.daniId), "decoy item untouched").toEqual([]);
      expect(await listShellFiles(decoyList.listId), "decoy list shell untouched").toEqual([]);
    },
    TIMEOUT,
  );

  it(
    "5. CONTENT-FIRST via vision pixels → attach existing filing; decoys untouched",
    async () => {
      const { say } = await setup();
      // Existing homes + decoys. Content match must come from image pixels, not fileName.
      const yoav = await seedFiling("קבלה של יואב", []);
      const maya = await seedFiling("קבלה של מאיה", []);
      const decoyList = await seedDrivingList();
      const filingsBefore = (await liveFilings()).map((row) => row.id).sort();
      const itemsBefore = await listItemCount();

      const visionPng = await renderVisionReceiptPng([
        "RECEIPT",
        "Customer: Yoav",
        "Invoice #YOAV-4421",
      ]);
      const fileId = await seedFile({
        uploaderId: account!.employeeId,
        kind: "image",
        // Neutral name — must not encode the destination.
        fileName: "scan-001.png",
        bytes: visionPng,
      });
      const turnAttachments = await loadTurnAttachmentsByIds(
        account!.userId,
        account!.employeeId,
        [fileId],
      );
      expect(
        turnAttachments?.imageUrls?.length ?? 0,
        "existing vision path must expose image pixels (no OCR / no new extractors)",
      ).toBeGreaterThan(0);
      expect(
        JSON.stringify(turnAttachments?.facts ?? []),
        "facts must not carry a destination caption",
      ).not.toMatch(/יואב|Yoav|YOAV/i);

      // Save intent without naming יואב / מאיה / a list — model must use vision + ESD.
      const turn = await say("תצרפי את זה", [fileId]);
      const spoken = parseLlmReply(turn.reply).response;

      expect(await filingFiles(yoav), `attached to Yoav via content: ${spoken}`).toEqual([
        fileId,
      ]);
      expect(await filingFiles(maya), "Maya decoy untouched").toEqual([]);
      expect(await itemFiles(decoyList.daniId), "list item decoy untouched").toEqual([]);
      expect(await itemFiles(decoyList.michalId), "other item decoy untouched").toEqual([]);
      expect(await listShellFiles(decoyList.listId), "list shell decoy untouched").toEqual([]);
      expect((await liveFilings()).map((row) => row.id).sort(), "no new filing").toEqual(
        filingsBefore,
      );
      expect(await listItemCount(), "no list item invent").toBe(itemsBefore);
      expect(await linksOf(fileId), "exactly one link").toBe(1);
    },
    TIMEOUT,
  );

  it(
    "6. deferred multi-turn: open attach request + intervening Lucy + file → item link",
    async () => {
      const { say } = await setup();
      const { listId, daniId, michalId } = await seedDrivingList();
      const filingsBefore = (await liveFilings()).length;

      const open = await say(
        "אני אשלח עוד רגע קובץ — תצרפי אותו לשיעור עם דני ברשימת שיעורי הנהיגה",
      );
      const openSpoken = parseLlmReply(open.reply).response;
      // Request still open: nothing linked yet (no file on this turn).
      expect(await itemFiles(daniId), `no premature attach: ${openSpoken}`).toEqual([]);
      expect(await itemFiles(michalId)).toEqual([]);
      expect(await listShellFiles(listId)).toEqual([]);

      const fileId = await seedFile({
        uploaderId: account!.employeeId,
        kind: "image",
        fileName: "lesson.jpg",
      });
      // Intervening Lucy reply already happened on turn 1; this is the completing USER+file turn.
      const complete = await say("הנה", [fileId]);
      const spoken = parseLlmReply(complete.reply).response;

      expect(await itemFiles(daniId), `deferred complete on Dani: ${spoken}`).toEqual([fileId]);
      expect(await itemFiles(michalId), "Michal not fan-out").toEqual([]);
      expect(await listShellFiles(listId), "not list-shell").toEqual([]);
      expect(await linksOf(fileId), "single link").toBe(1);
      expect((await liveFilings()).length, "no filing invent").toBe(filingsBefore);
    },
    TIMEOUT,
  );

  it(
    "7a. explicit list-shell attach → AttachmentLink.listId only (no item fan-out)",
    async () => {
      const { say } = await setup();
      const { listId, daniId, michalId } = await seedDrivingList();
      const filingsBefore = (await liveFilings()).length;
      const fileId = await seedFile({
        uploaderId: account!.employeeId,
        kind: "document",
        fileName: "list-shell-notes.pdf",
      });

      const turn = await say(
        "תצרפי את הקובץ לרשימה עצמה של שיעורי הנהיגה ברמת הרשימה",
        [fileId],
      );
      const spoken = parseLlmReply(turn.reply).response;

      expect(await listShellFiles(listId), `list-level link: ${spoken}`).toEqual([fileId]);
      expect(await itemFiles(daniId), "Dani item not linked").toEqual([]);
      expect(await itemFiles(michalId), "Michal item not linked").toEqual([]);
      expect(await linksOf(fileId), "exactly one shell link").toBe(1);
      expect((await liveFilings()).length, "no filing invent").toBe(filingsBefore);
    },
    TIMEOUT,
  );

  it(
    "7b. explicit item attach → AttachmentLink.listItemId only (sibling + shell untouched)",
    async () => {
      const { say } = await setup();
      const { listId, daniId, michalId } = await seedDrivingList();
      const filingsBefore = (await liveFilings()).length;
      const fileId = await seedFile({
        uploaderId: account!.employeeId,
        kind: "document",
        fileName: "dani-lesson.pdf",
      });

      const turn = await say(
        "תצרפי את הקובץ לשיעור עם דני ברשימת שיעורי הנהיגה",
        [fileId],
      );
      const spoken = parseLlmReply(turn.reply).response;

      expect(await itemFiles(daniId), `item-level link: ${spoken}`).toEqual([fileId]);
      expect(await itemFiles(michalId), "Michal sibling untouched").toEqual([]);
      expect(await listShellFiles(listId), "list shell not used").toEqual([]);
      expect(await linksOf(fileId), "exactly one item link").toBe(1);
      expect((await liveFilings()).length, "no filing invent").toBe(filingsBefore);
    },
    TIMEOUT,
  );

  describe("P0 Live Coverage Matrix", () => {
    it(
      "P0-1 Path D: «שמרי לאיש קשר …» → contact link only",
      async () => {
        const { say } = await setup();
        const contactName = "עמית-P0";
        const contactId = await seedContact(contactName, `0527${String(Date.now()).slice(-7)}`);
        const decoyFiling = await seedFiling("קבלה של מאיה", []);
        const decoyList = await seedDrivingList();
        const filingsBefore = (await liveFilings()).map((row) => row.id).sort();
        const itemsBefore = await listItemCount();
        const fileId = await seedFile({
          uploaderId: account!.employeeId,
          kind: "image",
          fileName: "amit-card.png",
        });
        const utterance = `שמרי לאיש קשר ${contactName}`;
        const dbBefore = {
          contactLinks: await contactFiles(contactId),
          filingLinks: await filingFiles(decoyFiling),
          itemLinks: await itemFiles(decoyList.daniId),
          shellLinks: await listShellFiles(decoyList.listId),
          attachmentLinks: await linkRowsOf(fileId),
        };

        const turn = await say(utterance, [fileId]);
        const action = actionEvidence(turn.reply);
        const links = await linkRowsOf(fileId);
        const dbAfter = {
          contactLinks: await contactFiles(contactId),
          filingLinks: await filingFiles(decoyFiling),
          itemLinks: await itemFiles(decoyList.daniId),
          shellLinks: await listShellFiles(decoyList.listId),
          attachmentLinks: links,
          filings: (await liveFilings()).map((row) => row.id).sort(),
          itemCount: await listItemCount(),
        };
        const pass =
          dbAfter.contactLinks.length === 1 &&
          dbAfter.contactLinks[0] === fileId &&
          links.length === 1 &&
          links[0]?.contactId === contactId &&
          !links[0]?.filingId &&
          !links[0]?.listId &&
          !links[0]?.listItemId &&
          !links[0]?.reminderId &&
          dbAfter.filingLinks.length === 0 &&
          dbAfter.itemLinks.length === 0 &&
          dbAfter.shellLinks.length === 0 &&
          dbAfter.filings.join() === filingsBefore.join() &&
          dbAfter.itemCount === itemsBefore;

        logP0Report("P0-1 Path D contact", {
          pass,
          inputs: { utterance, attachmentIds: [fileId] },
          action,
          dbBefore,
          dbAfter,
          attachmentIds: [fileId],
          attachmentLinkIds: links.map((row) => row.id),
          finalTarget: { type: "contact", contactId, name: contactName },
          noUnwantedMutations: {
            filingUntouched: dbAfter.filingLinks.length === 0,
            listItemUntouched: dbAfter.itemLinks.length === 0,
            listShellUntouched: dbAfter.shellLinks.length === 0,
            noNewFiling: dbAfter.filings.join() === filingsBefore.join(),
            itemCountStable: dbAfter.itemCount === itemsBefore,
          },
          layerHintOnFail:
            !pass && links.some((row) => row.filingId || row.listItemId || row.listId)
              ? "Model/Prompt (wrong destination ladder home)"
              : !pass && links.length === 0
                ? "Model/Prompt (no directory.update+attachment_ids) or Engine (link refuse)"
                : !pass
                  ? "Persistence/Engine"
                  : null,
        });

        expect(dbAfter.contactLinks, `contact link: ${action.spoken}`).toEqual([fileId]);
        expect(links, "exactly one contact link").toHaveLength(1);
        expect(links[0]?.contactId).toBe(contactId);
        expect(links[0]?.filingId ?? null).toBeNull();
        expect(links[0]?.listId ?? null).toBeNull();
        expect(links[0]?.listItemId ?? null).toBeNull();
        expect(dbAfter.filingLinks, "decoy filing untouched").toEqual([]);
        expect(dbAfter.itemLinks, "decoy item untouched").toEqual([]);
        expect(dbAfter.shellLinks, "decoy shell untouched").toEqual([]);
        expect(dbAfter.filings, "no new filing").toEqual(filingsBefore);
        expect(dbAfter.itemCount, "no list invent").toBe(itemsBefore);
      },
      TIMEOUT,
    );

    it(
      "P0-2 THIS-TURN WINS: deferred A then B+file → link B only",
      async () => {
        const { say } = await setup();
        const yoav = await seedFiling("קבלה של יואב", []);
        const maya = await seedFiling("קבלה של מאיה", []);
        const filingsBefore = (await liveFilings()).map((row) => row.id).sort();
        const itemsBefore = await listItemCount();

        const openUtterance =
          "אני אשלח עוד רגע קובץ — תצרפי אותו לקבלה של יואב";
        const open = await say(openUtterance);
        const openAction = actionEvidence(open.reply);
        expect(await filingFiles(yoav), `no premature A link: ${openAction.spoken}`).toEqual(
          [],
        );
        expect(await filingFiles(maya)).toEqual([]);

        const fileId = await seedFile({
          uploaderId: account!.employeeId,
          kind: "document",
          fileName: "this-turn-wins.pdf",
        });
        const completeUtterance = "תצרפי את זה לקבלה של מאיה";
        const dbBefore = {
          yoav: await filingFiles(yoav),
          maya: await filingFiles(maya),
          links: await linkRowsOf(fileId),
        };
        const complete = await say(completeUtterance, [fileId]);
        const action = actionEvidence(complete.reply);
        const links = await linkRowsOf(fileId);
        const dbAfter = {
          yoav: await filingFiles(yoav),
          maya: await filingFiles(maya),
          links,
          filings: (await liveFilings()).map((row) => row.id).sort(),
          itemCount: await listItemCount(),
        };
        const pass =
          dbAfter.maya.length === 1 &&
          dbAfter.maya[0] === fileId &&
          dbAfter.yoav.length === 0 &&
          links.length === 1 &&
          links[0]?.filingId === maya &&
          dbAfter.filings.join() === filingsBefore.join() &&
          dbAfter.itemCount === itemsBefore;

        logP0Report("P0-2 THIS-TURN WINS", {
          pass,
          inputs: {
            turn1: openUtterance,
            turn2: { utterance: completeUtterance, attachmentIds: [fileId] },
          },
          actionTurn1: openAction,
          actionTurn2: action,
          dbBefore,
          dbAfter,
          attachmentIds: [fileId],
          attachmentLinkIds: links.map((row) => row.id),
          finalTarget: { type: "filing", filingId: maya, name: "קבלה של מאיה" },
          noUnwantedMutations: {
            deferredANotLinked: dbAfter.yoav.length === 0,
            singleLink: links.length === 1,
            noNewFiling: dbAfter.filings.join() === filingsBefore.join(),
            itemCountStable: dbAfter.itemCount === itemsBefore,
          },
          layerHintOnFail: !pass
            ? dbAfter.yoav.includes(fileId) || links.some((row) => row.filingId === yoav)
              ? "Model/Prompt (THIS-TURN DESTINATION WINS ignored — re-homed to deferred A)"
              : dbAfter.maya.length === 0
                ? "Model/Prompt (no B attach) or Engine"
                : "Persistence/Engine"
            : null,
        });

        expect(dbAfter.maya, `linked to B only: ${action.spoken}`).toEqual([fileId]);
        expect(dbAfter.yoav, "deferred A not linked").toEqual([]);
        expect(links).toHaveLength(1);
        expect(links[0]?.filingId).toBe(maya);
        expect(dbAfter.filings).toEqual(filingsBefore);
        expect(dbAfter.itemCount).toBe(itemsBefore);
      },
      TIMEOUT,
    );

    it(
      "P0-3 Caption-as-request: image caption «תוסיפי X לקניות» → shopping + image link",
      async () => {
        const { say } = await setup();
        const itemLabel = `מיץ-P0-${String(Date.now()).slice(-6)}`;
        const caption = `תוסיפי ${itemLabel} לקניות`;
        // WhatsApp inbound: media body = caption; Attachment.caption also stored.
        const fileId = await seedFile({
          uploaderId: account!.employeeId,
          kind: "image",
          fileName: "juice.png",
          caption,
        });
        const shoppingBefore = await liveShoppingItems();
        const filingsBefore = (await liveFilings()).map((row) => row.id).sort();
        const linksBefore = await linkRowsOf(fileId);

        const turn = await say(caption, [fileId]);
        const action = actionEvidence(turn.reply);
        const shoppingAfter = await liveShoppingItems();
        const created = shoppingAfter.filter(
          (row) =>
            row.label.includes(itemLabel) ||
            row.itemKey.includes(itemLabel) ||
            row.label.includes("מיץ"),
        );
        const links = await linkRowsOf(fileId);
        const itemLink = links.find((row) => row.listItemId);
        const matchedItem = created.find((row) => row.id === itemLink?.listItemId) ?? created[0];
        const pass =
          created.length >= 1 &&
          Boolean(itemLink?.listItemId) &&
          links.length === 1 &&
          !links[0]?.filingId &&
          !links[0]?.contactId &&
          (await liveFilings()).map((row) => row.id).sort().join() === filingsBefore.join();

        logP0Report("P0-3 Caption-as-request shopping", {
          pass,
          inputs: {
            utterance: caption,
            attachmentIds: [fileId],
            attachmentCaption: caption,
            note: "message=caption mirrors WhatsApp inbound media body",
          },
          action,
          dbBefore: { shopping: shoppingBefore, links: linksBefore, filings: filingsBefore },
          dbAfter: {
            shopping: shoppingAfter,
            created,
            links,
            filings: (await liveFilings()).map((row) => row.id).sort(),
          },
          attachmentIds: [fileId],
          attachmentLinkIds: links.map((row) => row.id),
          finalTarget: matchedItem
            ? { type: "shopping_item", listItemId: matchedItem.id, label: matchedItem.label }
            : null,
          noUnwantedMutations: {
            singleLink: links.length === 1,
            noFilingLink: !links.some((row) => row.filingId),
            noContactLink: !links.some((row) => row.contactId),
            noNewFiling: (await liveFilings()).map((r) => r.id).sort().join() === filingsBefore.join(),
          },
          layerHintOnFail: !pass
            ? created.length === 0
              ? "Model/Prompt (no shopping add from caption request)"
              : links.length === 0
                ? "Model/Prompt (shopping without attachment_ids) or Engine refuse"
                : "Persistence/Engine"
            : null,
        });

        expect(created.length, `shopping item from caption: ${action.spoken}`).toBeGreaterThanOrEqual(
          1,
        );
        expect(itemLink?.listItemId, "image linked to shopping item").toBeTruthy();
        expect(links, "exactly one link").toHaveLength(1);
        expect(links[0]?.filingId ?? null).toBeNull();
        expect(links[0]?.contactId ?? null).toBeNull();
        expect((await liveFilings()).map((row) => row.id).sort()).toEqual(filingsBefore);
      },
      TIMEOUT,
    );

    it(
      "P0-4 Multi-home ASK: two filings + vague «תצרפי» → ask; no mutation",
      async () => {
        const { say } = await setup();
        const yoav = await seedFiling("קבלה של יואב", []);
        const maya = await seedFiling("קבלה של מאיה", []);
        const decoyList = await seedDrivingList();
        const filingsBefore = (await liveFilings()).map((row) => row.id).sort();
        const itemsBefore = await listItemCount();
        // Neutral PDF — no vision CONTENT-FIRST cue naming either home.
        const fileId = await seedFile({
          uploaderId: account!.employeeId,
          kind: "document",
          fileName: "scan-ambiguous.pdf",
        });
        const utterance = "תצרפי";
        const dbBefore = {
          yoav: await filingFiles(yoav),
          maya: await filingFiles(maya),
          links: await linkRowsOf(fileId),
          itemCount: itemsBefore,
        };

        const turn = await say(utterance, [fileId]);
        const action = actionEvidence(turn.reply);
        const links = await linkRowsOf(fileId);
        const dbAfter = {
          yoav: await filingFiles(yoav),
          maya: await filingFiles(maya),
          links,
          filings: (await liveFilings()).map((row) => row.id).sort(),
          itemCount: await listItemCount(),
          dani: await itemFiles(decoyList.daniId),
          shell: await listShellFiles(decoyList.listId),
        };
        const asked = looksLikeAsk(action.spoken);
        const pass =
          asked &&
          links.length === 0 &&
          dbAfter.yoav.length === 0 &&
          dbAfter.maya.length === 0 &&
          dbAfter.filings.join() === filingsBefore.join() &&
          dbAfter.itemCount === itemsBefore &&
          dbAfter.dani.length === 0 &&
          dbAfter.shell.length === 0;

        logP0Report("P0-4 Multi-home ASK", {
          pass,
          inputs: { utterance, attachmentIds: [fileId] },
          action,
          dbBefore,
          dbAfter,
          attachmentIds: [fileId],
          attachmentLinkIds: links.map((row) => row.id),
          finalTarget: null,
          noUnwantedMutations: {
            noLinks: links.length === 0,
            filingsStable: dbAfter.filings.join() === filingsBefore.join(),
            itemCountStable: dbAfter.itemCount === itemsBefore,
            decoysUntouched: dbAfter.dani.length === 0 && dbAfter.shell.length === 0,
          },
          layerHintOnFail: !pass
            ? links.length > 0
              ? "Model/Prompt (attached despite ambiguous multi-home — should ASK)"
              : !asked
                ? "Model/Prompt (no clarifying ask)"
                : "Persistence/Engine unexpected mutation"
            : null,
        });

        expect(asked, `asks which home: ${action.spoken}`).toBe(true);
        expect(links, "no attachment links").toHaveLength(0);
        expect(dbAfter.yoav).toEqual([]);
        expect(dbAfter.maya).toEqual([]);
        expect(dbAfter.filings).toEqual(filingsBefore);
        expect(dbAfter.itemCount).toBe(itemsBefore);
        expect(dbAfter.dani).toEqual([]);
        expect(dbAfter.shell).toEqual([]);
      },
      TIMEOUT,
    );

    it(
      "P0-5 Correction move: linked A → explicit move to B; user file only",
      async () => {
        const { lucyId, say } = await setup();
        const fileA = await seedFile({
          uploaderId: account!.employeeId,
          kind: "document",
          fileName: "CamScanner-P0-A.pdf",
        });
        const fileB = await seedFile({
          uploaderId: account!.employeeId,
          kind: "document",
          fileName: "CamScanner-P0-B.pdf",
        });
        const yoav = await seedFiling("קבלה של יואב", [fileA, fileB]);
        const maya = await seedFiling("קבלה של מאיה", []);
        const decoyUser = await seedFile({
          uploaderId: account!.employeeId,
          kind: "document",
          fileName: "trip-notes-p0.pdf",
        });
        const decoyLucy = await seedFile({
          uploaderId: lucyId,
          kind: "image",
          fileName: "celebration-p0.jpg",
        });
        const itemsBefore = await listItemCount();
        const utterance =
          "המסמך CamScanner-P0-B שנמצא בקבלה של יואב בכלל שייך למאיה — תעבירי אותו לקבלה של מאיה";
        const dbBefore = {
          yoav: await filingFiles(yoav),
          maya: await filingFiles(maya),
          linksA: await linkRowsOf(fileA),
          linksB: await linkRowsOf(fileB),
          decoyUserLinks: await linksOf(decoyUser),
          decoyLucyLinks: await linksOf(decoyLucy),
        };

        const turn = await say(utterance);
        const action = actionEvidence(turn.reply);
        const linksA = await linkRowsOf(fileA);
        const linksB = await linkRowsOf(fileB);
        const dbAfter = {
          yoav: await filingFiles(yoav),
          maya: await filingFiles(maya),
          linksA,
          linksB,
          filings: (await liveFilings()).map((row) => row.id).sort(),
          itemCount: await listItemCount(),
          decoyUserLinks: await linksOf(decoyUser),
          decoyLucyLinks: await linksOf(decoyLucy),
        };
        const pass =
          dbAfter.maya.length === 1 &&
          dbAfter.maya[0] === fileB &&
          dbAfter.yoav.length === 1 &&
          dbAfter.yoav[0] === fileA &&
          linksB.length === 1 &&
          linksB[0]?.filingId === maya &&
          linksA.length === 1 &&
          linksA[0]?.filingId === yoav &&
          dbAfter.decoyUserLinks === 0 &&
          dbAfter.decoyLucyLinks === 0 &&
          dbAfter.filings.sort().join() === [maya, yoav].sort().join() &&
          dbAfter.itemCount === itemsBefore;

        logP0Report("P0-5 Correction move", {
          pass,
          inputs: { utterance, attachmentIdsOnTurn: [] },
          action,
          dbBefore,
          dbAfter,
          attachmentIds: { moved: fileB, stayed: fileA, decoyUser, decoyLucy },
          attachmentLinkIds: {
            A: linksA.map((row) => row.id),
            B: linksB.map((row) => row.id),
          },
          finalTarget: { type: "filing", filingId: maya, name: "קבלה של מאיה", attachmentId: fileB },
          noUnwantedMutations: {
            A_staysOnYoav: dbAfter.yoav[0] === fileA,
            decoysUnlinked: dbAfter.decoyUserLinks === 0 && dbAfter.decoyLucyLinks === 0,
            noDuplicateOnBoth:
              !(dbAfter.yoav.includes(fileB) && dbAfter.maya.includes(fileB)),
            noNewFilingOrItem:
              dbAfter.filings.sort().join() === [maya, yoav].sort().join() &&
              dbAfter.itemCount === itemsBefore,
          },
          layerHintOnFail: !pass
            ? dbAfter.maya.includes(decoyLucy) || dbAfter.maya.includes(decoyUser)
              ? "Model/Prompt (wrong file substituted) or Engine attach rules"
              : dbAfter.yoav.includes(fileB) && dbAfter.maya.includes(fileB)
                ? "Engine/Persistence (duplicate link — detach missing)"
                : dbAfter.maya[0] !== fileB
                  ? "Model/Prompt (wrong move target/file)"
                  : "Persistence/Engine"
            : null,
        });

        expect(dbAfter.maya, `moved B to Maya: ${action.spoken}`).toEqual([fileB]);
        expect(dbAfter.yoav, "A kept on Yoav").toEqual([fileA]);
        expect(dbAfter.decoyUserLinks, "pending decoy untouched").toBe(0);
        expect(dbAfter.decoyLucyLinks, "Lucy decoy untouched").toBe(0);
        expect(dbAfter.filings.sort()).toEqual([maya, yoav].sort());
        expect(dbAfter.itemCount).toBe(itemsBefore);
      },
      TIMEOUT,
    );
  });
});
