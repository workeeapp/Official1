/**
 * G8: production live facts come from ONE composer (composeTurnContext) used by
 * sendChatMessage and by the LIVE_FULL harness — order and gating cannot drift.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  composeTurnContext,
  type TurnContextParts,
} from "../src/services/chat.service.js";
import { mapSeededDumpLines } from "../src/eval/run-live-full.js";
import type { EmployeeRecordSnapshot } from "../src/services/employee-records.service.js";
import { sessionClock } from "../src/utils/relative-date.js";
import { shouldRewritePastOneOffDateUpdateAsAdd } from "../src/services/one-off-task-occurrence.js";

const root = resolve(import.meta.dirname, "..");
const read = (rel: string) => readFileSync(resolve(root, rel), "utf8");

const snapshot = (name: string): EmployeeRecordSnapshot => ({
  lists: [
    {
      list_type: "custom",
      list_name: name,
      owner: "טל",
      scope: "personal",
      items: [],
    },
  ],
  filing: [],
});

function parts(over: Partial<TurnContextParts> = {}): TurnContextParts {
  return {
    guestSpeaker: false,
    consultFrom: false,
    viewerId: "viewer-1",
    addressGender: "male",
    speakerSnapshot: snapshot("רשימת-דובר"),
    workerSnapshot: snapshot("רשימת-לוסי"),
    speakerContacts: [],
    contactBookShare: null,
    teamSchedules: [],
    recentOutbound: [],
    openJobs: [],
    activeMissionsBlock: "",
    lastNumberedDump: [{ n: 1, id: "item-1", kind: "custom", title_stem: "חלב" }],
    pendingAttachments: [
      {
        attachment_id: "att-1",
        file_name: "קבלה.pdf",
      } as TurnContextParts["pendingAttachments"][number],
    ],
    pendingLocation: null,
    lastLiveLocation: null,
    pendingInvite: null,
    tipsContext: "",
    ...over,
  };
}

describe("composeTurnContext", () => {
  it("keeps production order", () => {
    const text = composeTurnContext(parts());
    const at = (needle: string) => {
      const i = text.indexOf(needle);
      expect(i, needle).toBeGreaterThanOrEqual(0);
      return i;
    };
    // Data markers (block prose may mention other blocks' names).
    const order = [
      at("gender: male"),
      at("רשימת-דובר"),
      at("רשימת-לוסי"),
      at('"item-1"'),
      at('"att-1"'),
    ];
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    expect(text).toContain("gender: male");
  });

  it("S1: injects SPEAKER_HELP_MEMORY after tips and before RECENT_OFFERS", () => {
    const text = composeTurnContext(
      parts({
        tipsContext: "AVAILABLE_TIPS:\n- shopping_basic_add",
        speakerHelpMemory:
          "SPEAKER_HELP_MEMORY:\n- shopping_list: using\n- tip:shopping_basic_add: suppressed",
        recentOffers: "RECENT_OFFERS:\n- offer_id: abc capability: lists",
      }),
    );
    const tipsAt = text.indexOf("AVAILABLE_TIPS:");
    const helpAt = text.indexOf("SPEAKER_HELP_MEMORY:");
    const offersAt = text.indexOf("RECENT_OFFERS:");
    expect(tipsAt).toBeGreaterThanOrEqual(0);
    expect(helpAt).toBeGreaterThan(tipsAt);
    expect(offersAt).toBeGreaterThan(helpAt);
    expect(text).toContain("- shopping_list: using");
    expect(text).toContain("- tip:shopping_basic_add: suppressed");
  });

  it("P0 A1: injects ASKER_PENDING_INVITES when provided", () => {
    const text = composeTurnContext(
      parts({
        askerPendingInvites:
          "ASKER_PENDING_INVITES\ninvite_id: aaa\nrecipient: דני",
      }),
    );
    expect(text).toContain("ASKER_PENDING_INVITES");
    expect(text).toContain("invite_id: aaa");
  });

  it("S1: omits SPEAKER_HELP_MEMORY when empty", () => {
    const text = composeTurnContext(
      parts({ speakerHelpMemory: "", recentOffers: "" }),
    );
    expect(text).not.toContain("SPEAKER_HELP_MEMORY");
  });

  it("guest receives the same fact blocks as a regular speaker", () => {
    const now = new Date("2026-11-15T02:00:00.000Z");
    const guest = composeTurnContext(
      parts({ guestSpeaker: true, tipsContext: "TIPS", now }),
    );
    const member = composeTurnContext(
      parts({ guestSpeaker: false, tipsContext: "TIPS", now }),
    );
    expect(guest).toBe(member);
    expect(guest).toContain("gender: male");
    expect(guest).toContain("רשימת-דובר");
    expect(guest).toContain("רשימת-לוסי");
    expect(guest).toContain('"item-1"');
    expect(guest).toContain('"att-1"');
    expect(guest.endsWith("TIPS")).toBe(true);
    const consult = composeTurnContext(parts({ consultFrom: true }));
    expect(consult).not.toContain('"att-1"');
    expect(consult).toContain('"item-1"');
  });

  it("empty sources add nothing (no dump / files / worker → no blocks)", () => {
    const text = composeTurnContext(
      parts({ lastNumberedDump: [], pendingAttachments: [], workerSnapshot: null }),
    );
    expect(text).not.toContain('"item-1"');
    expect(text).not.toContain('"att-1"');
    expect(text).not.toContain("רשימת-לוסי");
    expect(text).not.toMatch(/^LAST_NUMBERED_DUMP:$/m);
    expect(text).not.toMatch(/^PENDING_ATTACHMENTS:$/m);
  });

  it("SESSION_CLOCK uses the pinned turn now (Jerusalem date/time + now_iso)", () => {
    // 2026-11-11 23:50 Israel — late enough that a later new Date() could cross midnight.
    const turnNow = new Date("2026-11-11T21:50:00.000Z");
    const clock = sessionClock(turnNow);
    const text = composeTurnContext(
      parts({ now: turnNow, rulesInInstructions: true }),
    );
    expect(text).toContain(`timezone: Asia/Jerusalem`);
    expect(text).toContain(`current_date: ${clock.currentDate}`);
    expect(text).toContain(`current_time: ${clock.currentTime}`);
    expect(text).toContain(`now_iso: ${clock.nowIso}`);
    expect(clock.currentDate).toBe("2026-11-11");
    // Same turnNow drives past-one-off: due earlier that Jerusalem day is past.
    expect(
      shouldRewritePastOneOffDateUpdateAsAdd({
        existingData: {
          "שם משימה": "X",
          "תאריך לביצוע": "2026-11-11",
          "שעה לביצוע": "10:00",
        },
        nextData: {
          "שם משימה": "X",
          "תאריך לביצוע": "2027-02-17",
          "שעה לביצוע": "13:30",
        },
        now: turnNow,
      }),
    ).toBe(true);
  });
});

describe("LIVE_FULL harness uses the production composer", () => {
  it("sendChatMessage pins one turnNow for SESSION_CLOCK and past-one-off apply", () => {
    const chat = read("src/services/chat.service.ts");
    expect(chat).toMatch(/const turnNow = new Date\(\)/);
    expect(chat).toMatch(/now:\s*turnNow/);
    // Apply must reuse turnNow — never a second new Date() for the guard.
    const applyBlock = chat.slice(
      chat.indexOf("allowPastOneOffDateMove"),
      chat.indexOf("allowPastOneOffDateMove") + 600,
    );
    expect(applyBlock).toContain("now: turnNow");
    expect(applyBlock).not.toContain("now: new Date()");
  });

  it("sendChatMessage and run-live-full both call composeTurnContext; facts ride as liveFacts", () => {
    const chat = read("src/services/chat.service.ts");
    expect(chat.match(/composeTurnContext\(\{/g)?.length).toBe(1);
    const harness = read("src/eval/run-live-full.ts");
    expect(harness).toContain("chat.composeTurnContext({");
    expect(harness).toContain("liveFacts = await buildProductionLiveFacts(");
    expect(harness).toContain("message = `${speaker}: ${input.utterance}`;");
    // Production loaders, not re-implementations.
    for (const loader of [
      "listOpenJobsForViewer(",
      "listPendingAttachments(",
      "getTeamSchedules(",
      "getContactBookShare(",
      "listRecentReminderOutbounds(",
      "getPendingLocation(",
      "chat.withAttachmentRefsSafe(",
    ]) {
      expect(harness, loader).toContain(loader);
    }
  });

  it("seeded dump ids map to seeded rows; unknown ids pass through", () => {
    const mapped = mapSeededDumpLines(
      [
        { n: 1, id: "eval-item-a", kind: "custom", title_stem: "א" },
        { n: 2, id: "raw-id", kind: "custom", title_stem: "ב" },
      ],
      new Map([["eval-item-a", "uuid-a"]]),
    );
    expect(mapped.map((l) => l.id)).toEqual(["uuid-a", "raw-id"]);
  });
});
