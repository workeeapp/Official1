/**
 * H1b verification — run lucy prompt sync against eval DB only (workee_test :5436).
 * Fail-closed: refuses product .env / :5435 / non-approved URL.
 * Confirms persisted Lucy instructions SHA vs LLM.config.json after write.
 *
 * Usage (cwd backend):
 *   node scripts/_h1b-lucy-sync-eval-db.mjs
 */
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { PrismaClient } from "@prisma/client";
import { loadLiveFullEvalEnv } from "../src/eval/load-live-full-eval-env.js";
import { assertApprovedEvalDatabaseUrl } from "../src/eval/studio-db-guard.js";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const reportPath = resolve(
  dirname(fileURLToPath(import.meta.url)),
  ".tmp-h1b-lucy-sync-eval.json",
);

const loaded = loadLiveFullEvalEnv({
  apply: true,
  cwd: root,
});
assertApprovedEvalDatabaseUrl(process.env.DATABASE_URL);
const u = new URL(process.env.DATABASE_URL);
if (u.port !== "5436" || u.hostname !== "127.0.0.1") {
  throw new Error(
    `Refusing sync: expected 127.0.0.1:5436, got ${u.hostname}:${u.port}`,
  );
}
if (process.env.WORKEE_DISABLE_WHATSAPP_OUTBOUND !== "1") {
  throw new Error("WORKEE_DISABLE_WHATSAPP_OUTBOUND must be 1");
}

const cfg = JSON.parse(readFileSync(resolve(root, "LLM.config.json"), "utf8"));
const filePrompt = Array.isArray(cfg.systemMessage)
  ? cfg.systemMessage.join("\n")
  : String(cfg.systemMessage ?? "");
const fileSha = createHash("sha256").update(filePrompt, "utf8").digest("hex");
const sha = (t) => createHash("sha256").update(String(t ?? ""), "utf8").digest("hex");

const prisma = new PrismaClient();
const lucyWhere = {
  kind: "digital",
  OR: [{ isProtected: true }, { name: "לוסי" }],
};

try {
  const before = await prisma.employee.findMany({
    where: lucyWhere,
    select: {
      id: true,
      name: true,
      isProtected: true,
      instructions: true,
    },
  });
  const beforePrimary =
    before.find((r) => r.isProtected) ?? before[0] ?? null;

  const previousPrompts = [
    ...new Set(
      before
        .map((row) => row.instructions?.trim() ?? "")
        .filter((text) => text.length > 0),
    ),
  ];
  const digitalWorkers = await prisma.employee.findMany({
    where: { kind: "digital", id: { notIn: before.map((r) => r.id) } },
    select: { id: true, instructions: true },
  });
  const inheritedIds = digitalWorkers
    .filter((row) => previousPrompts.includes(row.instructions?.trim() ?? ""))
    .map((row) => row.id);

  const lucyResult = await prisma.employee.updateMany({
    where: lucyWhere,
    data: {
      instructions: filePrompt,
      model: cfg.model,
      temperature: cfg.temperature,
      reasoningEffort: cfg.reasoningEffort ?? null,
    },
  });
  const inheritedResult = await prisma.employee.updateMany({
    where: { id: { in: inheritedIds } },
    data: { instructions: filePrompt },
  });

  const after = await prisma.employee.findMany({
    where: lucyWhere,
    select: {
      id: true,
      name: true,
      isProtected: true,
      instructions: true,
      model: true,
      temperature: true,
    },
  });
  const afterPrimary =
    after.find((r) => r.isProtected) ?? after[0] ?? null;
  const afterSha = sha(afterPrimary?.instructions ?? "");
  const tipLadderInFile = /Tip ladder \(H1b\)|sole tip selector/.test(filePrompt);
  const tipLadderInDb = /Tip ladder \(H1b\)|sole tip selector/.test(
    afterPrimary?.instructions ?? "",
  );

  const report = {
    mode: "EVAL_DB_WRITE_SYNC",
    envPath: loaded.path,
    database: {
      host: u.hostname,
      port: u.port,
      db: u.pathname.replace(/^\//, ""),
    },
    file: {
      chars: filePrompt.length,
      sha256: fileSha,
      model: cfg.model,
      tipLadderH1bInLlmConfig: tipLadderInFile,
    },
    before: beforePrimary
      ? {
          id: beforePrimary.id,
          name: beforePrimary.name,
          chars: (beforePrimary.instructions ?? "").length,
          sha256: sha(beforePrimary.instructions),
        }
      : null,
    writes: {
      lucyRowsUpdated: lucyResult.count,
      inheritedWorkersUpdated: inheritedResult.count,
    },
    after: afterPrimary
      ? {
          id: afterPrimary.id,
          name: afterPrimary.name,
          chars: (afterPrimary.instructions ?? "").length,
          sha256: afterSha,
          model: afterPrimary.model,
          temperature: afterPrimary.temperature,
          equalsFileSha: afterSha === fileSha,
          tipLadderH1bInPersistedInstructions: tipLadderInDb,
        }
      : null,
    note: tipLadderInFile
      ? "H1b tip ladder text present in LLM.config.json"
      : "H1b tip ladder lives in runtime SOFT_TRY_OPPORTUNITY_RULE (chat.service), not LLM.config — sync persists file prompt only",
  };

  writeFileSync(reportPath, JSON.stringify(report, null, 2), "utf8");
  console.log(JSON.stringify(report, null, 2));
  if (!afterPrimary || afterSha !== fileSha) {
    process.exitCode = 1;
  }
} finally {
  await prisma.$disconnect();
}
