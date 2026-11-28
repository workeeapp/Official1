/**
 * H1a Live smoke — CK inject visible in liveFacts; unfamiliar vs using;
 * no unauthorized mutation. Production-path sendChatMessage.
 *
 * Run (cwd backend):
 *   npm run test:eval-db -- tests/h1a-capability-knowledge.live-sendchat.eval-db.test.ts
 */
import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { parseReplyMetadata } from "@workee/shared";
import { prisma } from "../src/database/prisma.js";
import { sendChatMessage } from "../src/services/chat.service.js";
import {
  getLlmClient,
  setLlmClientForTests,
  type LlmClient,
  type LlmResponseInput,
  type LlmTurn,
} from "../src/services/llm-client.js";
import { resetPieArbitrationStateForTests } from "../src/services/pie-arbitration.js";
import * as reminderFire from "../src/services/reminder-fire.js";
import * as whatsappSend from "../src/services/whatsapp-send.js";
import {
  estimateFactBlockTokens,
  formatSpeakerCapabilityKnowledge,
} from "../src/services/opportunity.service.js";
import {
  assertEvalDbAndGtfsUntouched,
  cleanupHarnessAccount,
  createHarnessAccount,
  createLlmCallRecorder,
  injectProductEnvKey,
  installRecordingLlm,
  loadLucyConfig,
  spokenAll,
  wireLucy,
  type HarnessAccount,
} from "./helpers/eval-live-provider-harness.js";

const TIMEOUT = 600_000;
const REPORT = resolve(
  process.cwd(),
  "scripts/.tmp-h1a-capability-knowledge-live.json",
);

function ckBlockFromFacts(liveFacts: string): string {
  const lines = liveFacts.split(/\r?\n/);
  const start = lines.findIndex((l) =>
    l.startsWith("SPEAKER_CAPABILITY_KNOWLEDGE"),
  );
  if (start < 0) {
    return "";
  }
  const out = [lines[start]!];
  for (let i = start + 1; i < lines.length; i += 1) {
    const line = lines[i]!;
    if (!line.trim()) {
      break;
    }
    if (/^[A-Z][A-Z0-9_]+:/.test(line) && !line.startsWith("-")) {
      break;
    }
    out.push(line);
  }
  return out.join("\n");
}

function helpBlockPresent(liveFacts: string): boolean {
  return liveFacts.includes("SPEAKER_HELP_MEMORY:");
}

describe("H1a capability knowledge Live smoke", () => {
  let account: HarnessAccount;
  let digitalId: string;
  let restoreLlm: (() => void) | null = null;
  const recorder = createLlmCallRecorder();
  const usageLog: Array<{
    inputTokens: number | null;
    outputTokens: number | null;
    totalTokens: number | null;
    cachedTokens: number | null;
  }> = [];

  beforeAll(async () => {
    injectProductEnvKey("OPENAI_API_KEY");
    await assertEvalDbAndGtfsUntouched();
    vi.spyOn(reminderFire, "fireDueReminders").mockResolvedValue(0 as never);
    vi.spyOn(reminderFire, "scheduleSoon").mockImplementation(() => undefined);
    vi.spyOn(whatsappSend, "sendWhatsAppText").mockResolvedValue(undefined);
    vi.spyOn(whatsappSend, "sendWhatsAppButtons").mockResolvedValue(undefined);

    account = await createHarnessAccount("טל");
    digitalId = await wireLucy(account, loadLucyConfig());

    const baseRestore = installRecordingLlm(recorder);
    const real = getLlmClient();
    const wrapped: LlmClient = {
      createConversation: () => real.createConversation(),
      async createResponse(input: LlmResponseInput): Promise<LlmTurn> {
        const turn = await real.createResponse(input);
        const usage = turn.usage ?? null;
        const cached =
          usage &&
          typeof usage.raw === "object" &&
          usage.raw &&
          "input_tokens_details" in (usage.raw as object)
            ? Number(
                (
                  (usage.raw as { input_tokens_details?: { cached_tokens?: number } })
                    .input_tokens_details?.cached_tokens ?? NaN,
                ),
              )
            : NaN;
        usageLog.push({
          inputTokens: usage?.inputTokens ?? null,
          outputTokens: usage?.outputTokens ?? null,
          totalTokens: usage?.totalTokens ?? null,
          cachedTokens: Number.isFinite(cached) ? cached : null,
        });
        return turn;
      },
      appendAssistantMessage: real.appendAssistantMessage?.bind(real),
    };
    setLlmClientForTests(wrapped);
    restoreLlm = () => {
      baseRestore();
      setLlmClientForTests(null);
    };
  }, TIMEOUT);

  afterAll(async () => {
    restoreLlm?.();
    resetPieArbitrationStateForTests();
    if (account) {
      await cleanupHarnessAccount(account);
    }
    writeFileSync(
      REPORT,
      JSON.stringify(
        {
          at: new Date().toISOString(),
          model: loadLucyConfig().model,
          usageLog,
          calls: recorder.calls.map((c) => ({
            callIndex: c.callIndex,
            message: c.message,
            ckEstTokens: estimateFactBlockTokens(ckBlockFromFacts(c.liveFacts)),
            ckPreview: ckBlockFromFacts(c.liveFacts).slice(0, 400),
            hasHelpMemory: helpBlockPresent(c.liveFacts),
          })),
        },
        null,
        2,
      ),
      "utf8",
    );
  }, TIMEOUT);

  it(
    "fresh speaker: CK unfamiliar Soft Try caps; shopping Act persists; no CK tip-catalog dump",
    async () => {
      recorder.reset();
      usageLog.length = 0;
      const beforeLists = await prisma.employeeListItem.count({
        where: {
          list: { employeeId: account.employeeId, listType: "shopping" },
          deletedAt: null,
        },
      });
      const turn = await sendChatMessage({
        userId: account.userId,
        employeeId: account.employeeId,
        digitalEmployeeId: digitalId,
        message: "תוסיפי חלב לקניות",
      });
      const facts = recorder.lastFacts;
      const ck = ckBlockFromFacts(facts);
      expect(ck.length, "CK should inject for unfamiliar Soft Try caps").toBeGreaterThan(0);
      expect(ck).toMatch(/list_share: unfamiliar/);
      expect(ck).toMatch(/custom_list: unfamiliar/);
      expect(ck).not.toMatch(/shopping_basic_|tips catalog|AVAILABLE_TIPS/);
      const ckTokens = estimateFactBlockTokens(ck);
      expect(ckTokens).toBeLessThanOrEqual(200);

      const meta = parseReplyMetadata(turn.reply);
      const afterLists = await prisma.employeeListItem.count({
        where: {
          list: { employeeId: account.employeeId, listType: "shopping" },
          deletedAt: null,
        },
      });
      // Prefer persisted DB evidence (§6.3) over ACTION-only.
      expect(afterLists).toBeGreaterThan(beforeLists);
      // Interest≠auth: CK must not invent custom list / share mutate alone.
      const customAdds = (meta.lists ?? []).filter(
        (row) => String(row.list_type ?? "") === "custom",
      ).length;
      expect(customAdds).toBe(0);
      expect(spokenAll(turn.reply).length).toBeGreaterThan(0);
    },
    TIMEOUT,
  );

  it(
    "after list_share using: CK omits list_share; HELP_MEMORY can carry using; still no tip dump",
    async () => {
      // Seed a shared shopping row so evidence → list_share tried/using.
      const list = await prisma.employeeList.findFirst({
        where: {
          employeeId: account.employeeId,
          listType: "shopping",
          deletedAt: null,
        },
      });
      expect(list).toBeTruthy();
      // Peer for share evidence (same account) — speaker-scoped familiarity only.
      const peer = await prisma.employee.create({
        data: {
          userId: account.userId,
          name: "עמית_h1a",
          surname: "",
          kind: "human",
          phone: `+1555${String(Date.now()).slice(-8)}`,
        },
      });
      await prisma.employeeList.update({
        where: { id: list!.id },
        data: { visibleTo: [peer.id], scope: "shared" },
      });

      recorder.reset();
      const beforeBread = await prisma.employeeListItem.count({
        where: {
          list: { employeeId: account.employeeId, listType: "shopping" },
          deletedAt: null,
        },
      });
      const turn = await sendChatMessage({
        userId: account.userId,
        employeeId: account.employeeId,
        digitalEmployeeId: digitalId,
        message: "תוסיפי לחם לקניות",
      });
      const facts = recorder.lastFacts;
      const ck = ckBlockFromFacts(facts);
      // list_share should move to HELP_MEMORY path (tried/using) — omitted from CK.
      expect(ck).not.toMatch(/- list_share:/);
      if (helpBlockPresent(facts)) {
        expect(facts).toMatch(/list_share: (tried|using)/);
      }
      expect(ck).not.toMatch(/shopping_basic_add|65 tip/);
      const afterBread = await prisma.employeeListItem.count({
        where: {
          list: { employeeId: account.employeeId, listType: "shopping" },
          deletedAt: null,
        },
      });
      expect(afterBread).toBeGreaterThan(beforeBread);
      void turn;

      // Offline parity: formatter agrees using/tried omit from CK.
      const synthetic = formatSpeakerCapabilityKnowledge({
        familiarity: [
          {
            capabilityId: "list_share",
            shown: true,
            tried: true,
            using: true,
          },
        ],
      });
      expect(synthetic).not.toContain("list_share");
    },
    TIMEOUT,
  );
});
