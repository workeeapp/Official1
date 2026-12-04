/**
 * F5b candidate isolation — ordinary adds only.
 */
import { describe, expect, it } from "vitest";
import { selectCrossDomainListCompensateCandidates } from "../src/services/cross-domain-compensate.js";
import type { ListItemMutation } from "../src/services/employee-records.service.js";

function base(partial: Partial<ListItemMutation>): ListItemMutation {
  return {
    action: "add",
    itemId: "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee",
    employeeId: "11111111-2222-3333-4444-555555555555",
    listType: "shopping",
    itemKey: "יוגורט",
    itemLabel: "יוגורט",
    ...partial,
  };
}

describe("selectCrossDomainListCompensateCandidates", () => {
  it("includes an ordinary list-item add", () => {
    const rows = [base({})];
    expect(selectCrossDomainListCompensateCandidates(rows)).toHaveLength(1);
    expect(selectCrossDomainListCompensateCandidates(rows)[0]?.itemId).toBe(
      rows[0]!.itemId,
    );
  });

  it("excludes updates / pre-existing rows", () => {
    expect(
      selectCrossDomainListCompensateCandidates([
        base({ action: "update" }),
        base({ action: "remove", itemId: "bbbbbbbb-bbbb-cccc-dddd-eeeeeeeeeeee" }),
      ]),
    ).toEqual([]);
  });

  it("excludes list shells", () => {
    expect(
      selectCrossDomainListCompensateCandidates([base({ listShell: true })]),
    ).toEqual([]);
  });

  it("excludes nested atomic add+remind rows", () => {
    expect(
      selectCrossDomainListCompensateCandidates([
        base({ nestedClocksApplied: true, nestedSavedClocks: [] }),
      ]),
    ).toEqual([]);
  });

  it("excludes pendingReminds adds (nested package provenance)", () => {
    expect(
      selectCrossDomainListCompensateCandidates([
        base({ pendingReminds: [{ in: 60 }] }),
      ]),
    ).toEqual([]);
  });
});
