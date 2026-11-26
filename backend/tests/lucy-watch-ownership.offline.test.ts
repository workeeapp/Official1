import { describe, expect, it } from "vitest";
import { emptyLlmMetadata, type PublicEmployee } from "@workee/shared";
import {
  planTargetedActions,
  resolveActionTargetsDetailed,
} from "../src/services/employee-targets.service.js";
import {
  countLucyWatchRetargetCandidates,
  isLucyOwnedWatchConditionType,
  retargetLucyWatchTaskLists,
} from "../src/services/reminder.service.js";

const speaker: PublicEmployee = {
  id: "speaker-1",
  kind: "human",
  name: "טל",
  surname: "",
  nickname: "טל",
  email: null,
  phone: null,
};

const lucy: PublicEmployee = {
  id: "lucy-1",
  kind: "digital",
  name: "לוסי",
  surname: "",
  nickname: "לוסי",
  email: null,
  phone: null,
  protected: true,
};

const WATCH = {
  action: "add" as const,
  item: "להתריע אם SOLT יורד מתחת ל־23",
  composeCondition: {
    type: "market_price" as const,
    op: "lte" as const,
    value: 23,
  },
};

describe("Lucy-owned WATCH task ownership helpers", () => {
  it("classifies Lucy vs Self-nudge watch condition types", () => {
    expect(isLucyOwnedWatchConditionType("market_price")).toBe(true);
    expect(isLucyOwnedWatchConditionType("mashov_new")).toBe(true);
    expect(isLucyOwnedWatchConditionType("bus_eta")).toBe(false);
    expect(isLucyOwnedWatchConditionType("flight_eta")).toBe(false);
    expect(isLucyOwnedWatchConditionType("flight_changed")).toBe(false);
    expect(isLucyOwnedWatchConditionType(null)).toBe(false);
  });

  it("retargets a single empty-target tracking item to Lucy", () => {
    const lists = retargetLucyWatchTaskLists({
      digitalWorkerName: "לוסי",
      speakerNames: ["טל"],
      reminders: [WATCH],
      lists: [
        {
          action: "add",
          listType: "tasks",
          listName: "",
          targets: [],
          items: [{ "שם משימה": "לעקוב אם SOLT יורד מתחת ל־23" }],
        },
      ],
    });
    expect(lists[0]?.targets).toEqual(["לוסי"]);
  });

  it("retargets speaker-only single candidate", () => {
    const lists = retargetLucyWatchTaskLists({
      digitalWorkerName: "לוסי",
      speakerNames: ["טל"],
      reminders: [WATCH],
      lists: [
        {
          action: "add",
          listType: "tasks",
          listName: "",
          targets: ["טל"],
          items: [{ "שם משימה": "לעקוב אם SOLT" }],
        },
      ],
    });
    expect(lists[0]?.targets).toEqual(["לוסי"]);
  });

  it("does NOT retarget when WATCH + unrelated speaker chore (two rows)", () => {
    const lists = retargetLucyWatchTaskLists({
      digitalWorkerName: "לוסי",
      speakerNames: ["טל"],
      reminders: [WATCH],
      lists: [
        {
          action: "add",
          listType: "tasks",
          listName: "",
          targets: [],
          items: [{ "שם משימה": "לעקוב אם SOLT יורד מתחת ל־23" }],
        },
        {
          action: "add",
          listType: "tasks",
          listName: "",
          targets: [],
          items: [{ "שם משימה": "לקנות חלב" }],
        },
      ],
    });
    expect(lists[0]?.targets).toEqual([]);
    expect(lists[1]?.targets).toEqual([]);
    expect(
      countLucyWatchRetargetCandidates({
        lists,
        digitalWorkerName: "לוסי",
        speakerNames: ["טל"],
      }).candidateItems,
    ).toBe(2);
  });

  it("does NOT retarget a multi-item row (counts items, not only rows)", () => {
    const lists = retargetLucyWatchTaskLists({
      digitalWorkerName: "לוסי",
      speakerNames: ["טל"],
      reminders: [WATCH],
      lists: [
        {
          action: "add",
          listType: "tasks",
          listName: "",
          targets: [],
          items: [
            { "שם משימה": "לעקוב אם SOLT" },
            { "שם משימה": "לקנות חלב" },
          ],
        },
      ],
    });
    expect(lists[0]?.targets).toEqual([]);
    expect(
      countLucyWatchRetargetCandidates({
        lists,
        digitalWorkerName: "לוסי",
        speakerNames: ["טל"],
      }).candidateItems,
    ).toBe(2);
  });

  it("keeps milk on speaker when tracking already targets Lucy", () => {
    const lists = retargetLucyWatchTaskLists({
      digitalWorkerName: "לוסי",
      speakerNames: ["טל"],
      reminders: [WATCH],
      lists: [
        {
          action: "add",
          listType: "tasks",
          listName: "",
          targets: ["לוסי"],
          items: [{ "שם משימה": "לעקוב אם SOLT" }],
        },
        {
          action: "add",
          listType: "tasks",
          listName: "",
          targets: [],
          items: [{ "שם משימה": "לקנות חלב" }],
        },
      ],
    });
    expect(lists[0]?.targets).toEqual(["לוסי"]);
    expect(lists[1]?.targets).toEqual([]);
  });

  it("keeps nested-remind Self-nudge even beside a Lucy watch", () => {
    const lists = retargetLucyWatchTaskLists({
      digitalWorkerName: "לוסי",
      speakerNames: ["טל"],
      reminders: [WATCH],
      lists: [
        {
          action: "add",
          listType: "tasks",
          listName: "",
          targets: [],
          items: [
            {
              "שם משימה": "לבדוק SOLT מחר",
              remind: { text: "לבדוק", date: "2099-12-01", time: "09:00" },
            },
          ],
        },
      ],
    });
    expect(lists[0]?.targets).toEqual([]);
  });

  it("does not retarget bus_eta (not Lucy-owned)", () => {
    const lists = retargetLucyWatchTaskLists({
      digitalWorkerName: "לוסי",
      speakerNames: ["טל"],
      reminders: [
        {
          action: "add",
          item: "קו 51",
          composeCondition: {
            type: "bus_eta",
            origin: "A",
            destination: "B",
            line: "51",
            minutes_before: 10,
          },
        },
      ],
      lists: [
        {
          action: "add",
          listType: "tasks",
          listName: "",
          targets: [],
          items: [{ "שם משימה": "קו 51" }],
        },
      ],
    });
    expect(lists[0]?.targets).toEqual([]);
  });

  it("does not retarget when no Lucy-owned watch reminder", () => {
    const lists = retargetLucyWatchTaskLists({
      digitalWorkerName: "לוסי",
      speakerNames: ["טל"],
      reminders: [{ action: "add", item: "לקנות חלב", in: "tomorrow 09:00" }],
      lists: [
        {
          action: "add",
          listType: "tasks",
          listName: "",
          targets: [],
          items: [{ "שם משימה": "לקנות חלב" }],
        },
      ],
    });
    expect(lists[0]?.targets).toEqual([]);
  });

  it("keeps explicit Lucy targets unchanged", () => {
    const lists = retargetLucyWatchTaskLists({
      digitalWorkerName: "לוסי",
      speakerNames: ["טל"],
      reminders: [WATCH],
      lists: [
        {
          action: "add",
          listType: "tasks",
          listName: "",
          targets: ["לוסי"],
          items: [{ "שם משימה": "לעקוב אם SOLT מגיע ל־10" }],
        },
      ],
    });
    expect(lists[0]?.targets).toEqual(["לוסי"]);
  });

  it("fail-closed: unresolved לוסי never falls back to speaker (prod/replay gap)", () => {
    const detailed = resolveActionTargetsDetailed(
      ["לוסי"],
      [speaker],
      speaker.id,
      [],
      ["לוסי"],
    );
    expect(detailed.targets).toEqual([]);
    expect(detailed.unresolvedProtectedDigital).toEqual(["לוסי"]);

    const plan = planTargetedActions({
      actor: speaker,
      employees: [speaker],
      workers: [],
      protectedDigitalNames: ["לוסי"],
      metadata: {
        ...emptyLlmMetadata(),
        lists: [
          {
            action: "add",
            listType: "tasks",
            listName: "",
            items: [{ "שם משימה": "לעקוב אם SOLT יורד מתחת ל־0.01" }],
            targets: ["לוסי"],
          },
        ],
      },
    });
    expect(plan.applications).toEqual([]);
    expect(plan.targetMisses).toEqual([
      expect.objectContaining({
        reason: "unresolved_protected_digital",
        targets: ["לוסי"],
        listType: "tasks",
      }),
    ]);
  });

  it("replay parity: לוסי in workers lands on Lucy application", () => {
    const plan = planTargetedActions({
      actor: speaker,
      employees: [speaker],
      workers: [lucy],
      metadata: {
        ...emptyLlmMetadata(),
        lists: [
          {
            action: "add",
            listType: "tasks",
            listName: "",
            items: [{ "שם משימה": "לעקוב אם SOLT יורד מתחת ל־0.01" }],
            targets: ["לוסי"],
          },
        ],
      },
    });
    expect(plan.targetMisses).toEqual([]);
    expect(plan.applications).toHaveLength(1);
    expect(plan.applications[0]?.employeeId).toBe(lucy.id);
  });
});
