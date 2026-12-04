/**
 * Per-ID compensate isolation: one failure must not block remaining IDs.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { prisma } from "../src/database/prisma.js";
import { compensateCreatedListItemAdds } from "../src/services/cross-domain-compensate.js";

describe("compensateCreatedListItemAdds per-id isolation", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("continues after a mid-list failure and marks that id failed", async () => {
    const ids = ["id-a", "id-b", "id-c"];
    const findFirst = vi.fn(async ({ where }: { where?: { id?: string } }) => {
      const id = String(where?.id ?? "");
      if (id === "id-b") {
        throw new Error("injected_list_compensate_fail");
      }
      // Live row lookup vs verification: first call per id returns row when
      // deletedAt filter present; we distinguish via call order in update path.
      return { id, itemKey: id };
    });
    // Override: track calls per id
    const liveSeen = new Set<string>();
    findFirst.mockImplementation(
      async ({ where }: { where?: { id?: string } }) => {
        const id = String(where?.id ?? "");
        if (id === "id-b") {
          throw new Error("injected_list_compensate_fail");
        }
        if (!liveSeen.has(id)) {
          liveSeen.add(id);
          return { id, itemKey: id };
        }
        // Verification after soft-delete: not live.
        return null;
      },
    );
    vi.spyOn(prisma.employeeListItem, "findFirst").mockImplementation(
      findFirst as never,
    );
    vi.spyOn(prisma.employeeListItem, "update").mockResolvedValue({} as never);

    const outcomes = await compensateCreatedListItemAdds(ids);
    expect(outcomes.map((o) => o.ok)).toEqual([true, false, true]);
    expect(outcomes[1]?.error).toMatch(/injected_list_compensate_fail/);
    expect(prisma.employeeListItem.update).toHaveBeenCalledTimes(2);
  });
});
