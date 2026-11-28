/**
 * Overdue VIEW precedence (prompt-only) — offline.
 *
 * a) Generic task SHOW without overdue VIEW command → full-category
 *    (show_dump_ids null/omitted) remains valid in instructions.
 * b) Overdue-context VIEW → instructions require show_dump_ids=overdue_item_ids.
 * c) VIEW classify → lifecycle does not mutate (not_applicable).
 *
 * Authoritative prompt SoT: OPEN_JOBS_RULES OVERDUE TASKS in chat.service.ts.
 */
import { describe, expect, it } from "vitest";
import type { LlmJobAction } from "@workee/shared";
import { buildDefaultEvalFixtures } from "../src/eval/eval-prompt-source.js";
import { buildLucyInstructions } from "../src/services/chat.service.js";
import type { OpenJobRow } from "../src/services/jobs.service.js";
import {
  classifyOverdueStaleResolution,
  resolveOverdueStaleLifecycle,
} from "../src/services/overdue-stale-lifecycle.js";

const { employees, worker } = buildDefaultEvalFixtures("טל", {
  includeMichal: false,
});
const instructions = buildLucyInstructions({
  digital: worker,
  employees,
  speaker: "טל",
  speakerIsOwner: true,
  guestSpeaker: false,
  pendingInvite: null,
  consultFrom: "",
});

const JOB_ID = "job-overdue-view-1";
const ITEM_A = "task-view-a";
const ITEM_B = "task-view-b";

function overdueJob(): OpenJobRow {
  return {
    id: JOB_ID,
    label: "משימות שעבר המועד",
    meta: {
      kind: "job",
      askerId: "speaker-1",
      askerName: "טל",
      subjectId: "speaker-1",
      subjectName: "טל",
      ask: "משימות שעבר המועד",
      state: "open",
      createdAt: new Date().toISOString(),
      overdueItemIds: [ITEM_A, ITEM_B],
      overdueTitles: ["לקנות לחם", "להתקשר לרופא"],
    },
  };
}

describe("overdue VIEW precedence (prompt + classify)", () => {
  it("a) generic task SHOW without overdue VIEW → full-category dump (ids null) stays valid", () => {
    expect(instructions).toContain(
      "set metadata.show_dump = shopping|tasks|contacts|filings and lists=[]",
    );
    expect(instructions).toContain(
      "full inventory/date agenda -> show_dump + from/to, show_dump_ids null",
    );
    // Ordinary category SHOW is not rewritten to require overdue ids.
    expect(instructions).toContain(
      "that full-category SHOW stays valid only for ordinary status/inventory",
    );
  });

  it("b) overdue-context VIEW → overdue_item_ids must be selected (precedence over bare category SHOW)", () => {
    expect(instructions).toContain("VIEW PRECEDENCE (overdue):");
    expect(instructions).toContain(
      "show_dump=tasks + show_dump_ids=overdue_item_ids from THAT row",
    );
    expect(instructions).toContain("lists=[]; jobs=[]");
    expect(instructions).toContain(
      "FORBIDDEN answering that overdue VIEW with bare show_dump=tasks and show_dump_ids null/omitted",
    );
    // Single authoritative OVERDUE TASKS copy still.
    expect(
      instructions.split("OVERDUE TASKS (overdue_tasks=true").length - 1,
    ).toBe(1);
  });

  it("c) VIEW remains read-only — classify VIEW; lifecycle does not mutate", async () => {
    const classification = classifyOverdueStaleResolution({
      jobs: [overdueJob()],
      jobActions: [] as LlmJobAction[],
      listActions: [],
      showDumpIds: [ITEM_A, ITEM_B],
      todayYmd: "2026-11-28",
    });
    expect(classification.intent).toBe("VIEW");
    expect(classification.viewRefused).toBe(false);
    expect(classification.refIds).toEqual(
      expect.arrayContaining([ITEM_A, ITEM_B]),
    );

    const result = await resolveOverdueStaleLifecycle({
      userId: "user-1",
      speakerId: "speaker-1",
      actorIsOwner: true,
      classification,
    });
    expect(result).toEqual({ ok: false, reason: "not_applicable" });
  });
});
