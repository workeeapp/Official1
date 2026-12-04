/**
 * F5b: same-ACTION cross-domain compensation when a later core domain throws.
 * Exact ID allowlists only — no itemKey dedupe, no filing/directory, no shells/nested.
 */
import type { ApplyMiss, ApplyResult, AppliedOp } from "./apply-result.js";
import type { ListItemMutation } from "./employee-records.service.js";
import { prisma } from "../database/prisma.js";

export const CROSS_DOMAIN_CREATED_THEN_COMPENSATED =
  "cross_domain_created_then_compensated";
export const CROSS_DOMAIN_COMPENSATE_FAILED = "cross_domain_compensate_failed";
export const LATER_DOMAIN_FAILED = "later_domain_failed";

export type LaterCoreDomain = "reminders" | "directory";

export type CompensateIdOutcome = {
  id: string;
  ok: boolean;
  label?: string;
  listType?: string;
  error?: string;
};

/** Exact eligibility for list-item compensation candidates (plan lock). */
export function selectCrossDomainListCompensateCandidates(
  listMutations: readonly ListItemMutation[],
): ListItemMutation[] {
  return listMutations.filter(
    (row) =>
      row.action === "add" &&
      row.listShell !== true &&
      row.nestedClocksApplied !== true &&
      !(Array.isArray(row.pendingReminds) && row.pendingReminds.length > 0),
  );
}

/**
 * Soft-delete each list-item id independently. Never throws for a single id failure.
 * Success only when end state is verified (deletedAt set / not live).
 */
export async function compensateCreatedListItemAdds(
  itemIds: readonly string[],
): Promise<CompensateIdOutcome[]> {
  const outcomes: CompensateIdOutcome[] = [];
  for (const rawId of itemIds) {
    const id = String(rawId ?? "").trim();
    if (!id) {
      continue;
    }
    try {
      if (!prisma.employeeListItem?.update || !prisma.employeeListItem?.findFirst) {
        outcomes.push({ id, ok: false, error: "db_unavailable" });
        continue;
      }
      const row = await prisma.employeeListItem.findFirst({
        where: { id, deletedAt: null },
        select: { id: true, itemKey: true },
      });
      if (!row) {
        // Already gone — intended end state.
        outcomes.push({ id, ok: true, label: id });
        continue;
      }
      await prisma.employeeListItem.update({
        where: { id: row.id },
        data: { deletedAt: new Date(), reminderId: null },
      });
      const stillLive = await prisma.employeeListItem.findFirst({
        where: { id: row.id, deletedAt: null },
        select: { id: true },
      });
      if (stillLive) {
        outcomes.push({
          id: row.id,
          ok: false,
          label: row.itemKey || row.id,
          error: "end_state_unverified",
        });
        continue;
      }
      outcomes.push({
        id: row.id,
        ok: true,
        label: row.itemKey || row.id,
      });
    } catch (error) {
      outcomes.push({
        id,
        ok: false,
        error: error instanceof Error ? error.message : "unknown",
      });
    }
  }
  return outcomes;
}

/**
 * Cancel each reminder id independently via status=cancelled (existing mechanism).
 * Exact ids only. Success only when no longer active.
 */
export async function compensateCreatedReminderAdds(input: {
  userId: string;
  reminderIds: readonly string[];
}): Promise<CompensateIdOutcome[]> {
  const outcomes: CompensateIdOutcome[] = [];
  const userId = input.userId;
  for (const rawId of input.reminderIds) {
    const id = String(rawId ?? "").trim();
    if (!id) {
      continue;
    }
    try {
      if (!prisma.reminder?.findFirst || !prisma.reminder?.update) {
        outcomes.push({ id, ok: false, error: "db_unavailable" });
        continue;
      }
      const match = await prisma.reminder.findFirst({
        where: { id, userId, status: "active" },
        select: { id: true, itemLabel: true, itemKey: true },
      });
      if (!match) {
        outcomes.push({ id, ok: true, label: id });
        continue;
      }
      await prisma.reminder.update({
        where: { id: match.id },
        data: {
          status: "cancelled",
          workerItemId: null,
        },
      });
      if (prisma.employeeListItemReminderLink?.deleteMany) {
        await prisma.employeeListItemReminderLink.deleteMany({
          where: { reminderId: match.id },
        });
      }
      if (prisma.employeeListItem?.updateMany) {
        await prisma.employeeListItem.updateMany({
          where: { linkedReminderId: match.id, deletedAt: null },
          data: { linkedReminderId: null },
        });
        await prisma.employeeListItem.updateMany({
          where: { reminderId: match.id, deletedAt: null },
          data: { reminderId: null },
        });
      }
      const stillActive = await prisma.reminder.findFirst({
        where: { id: match.id, userId, status: "active" },
        select: { id: true },
      });
      if (stillActive) {
        outcomes.push({
          id: match.id,
          ok: false,
          label: match.itemLabel || match.itemKey || match.id,
          error: "end_state_unverified",
        });
        continue;
      }
      outcomes.push({
        id: match.id,
        ok: true,
        label: match.itemLabel || match.itemKey || match.id,
      });
    } catch (error) {
      outcomes.push({
        id,
        ok: false,
        error: error instanceof Error ? error.message : "unknown",
      });
    }
  }
  return outcomes;
}

export function allCompensateOutcomesOk(
  outcomes: readonly CompensateIdOutcome[],
): boolean {
  return outcomes.every((row) => row.ok);
}

/**
 * Rebuild ApplyResult after cross-domain compensate.
 * Preserves create-then-compensate sequence in miss reasons (never bare "not applied").
 */
export function applyCrossDomainCompensateAccounting(input: {
  result: ApplyResult;
  laterDomain: LaterCoreDomain;
  listCandidates: readonly ListItemMutation[];
  listOutcomes: readonly CompensateIdOutcome[];
  reminderOutcomes: readonly CompensateIdOutcome[];
  reminderLabelsById?: ReadonlyMap<string, string>;
}): ApplyResult {
  const domains = { ...input.result.domains };

  const laterMiss: ApplyMiss = {
    domain: input.laterDomain === "directory" ? "directory" : "reminders",
    reason: LATER_DOMAIN_FAILED,
    detail: input.laterDomain,
  };

  // --- lists ---
  {
    const listDomain = domains.lists;
    const failedIds = new Set(
      input.listOutcomes.filter((row) => !row.ok).map((row) => row.id),
    );
    const okIds = new Set(
      input.listOutcomes.filter((row) => row.ok).map((row) => row.id),
    );
    const prevApplied = listDomain?.applied ?? [];
    const applied: AppliedOp[] = prevApplied.filter(
      (row) => !(row.id && okIds.has(row.id)),
    );
    for (const cand of input.listCandidates) {
      if (!failedIds.has(cand.itemId)) {
        continue;
      }
      if (applied.some((row) => row.id === cand.itemId)) {
        continue;
      }
      applied.push({
        domain: "lists",
        op: "add",
        id: cand.itemId,
        label: cand.itemLabel,
        listType: cand.listType,
        listName: cand.listName,
        employeeId: cand.employeeId,
      });
    }
    const apply_misses: ApplyMiss[] = [
      ...(listDomain?.apply_misses ?? []).filter(
        (miss) =>
          miss.reason !== CROSS_DOMAIN_CREATED_THEN_COMPENSATED &&
          miss.reason !== CROSS_DOMAIN_COMPENSATE_FAILED,
      ),
      ...input.listOutcomes.map((row) => {
        const cand = input.listCandidates.find((c) => c.itemId === row.id);
        return {
          domain: "lists" as const,
          op: "add",
          id: row.id,
          listType: row.listType ?? cand?.listType,
          detail: row.label ?? cand?.itemLabel,
          reason: row.ok
            ? CROSS_DOMAIN_CREATED_THEN_COMPENSATED
            : CROSS_DOMAIN_COMPENSATE_FAILED,
        };
      }),
    ];
    if (
      listDomain ||
      input.listCandidates.length > 0 ||
      input.listOutcomes.length > 0
    ) {
      const requested = listDomain?.requested ?? [];
      domains.lists = {
        requested,
        applied,
        intent_misses: listDomain?.intent_misses ?? [],
        apply_misses,
        ...(listDomain?.unclassified_drops
          ? { unclassified_drops: listDomain.unclassified_drops }
          : {}),
        completeness:
          failedIds.size > 0
            ? applied.length > 0
              ? "partial"
              : "unknown"
            : requested.length > 0 || okIds.size > 0
              ? "partial"
              : listDomain?.completeness ?? "partial",
      };
    }
  }

  // --- reminders ---
  {
    const remDomain = domains.reminders;
    const failedIds = new Set(
      input.reminderOutcomes.filter((row) => !row.ok).map((row) => row.id),
    );
    const okIds = new Set(
      input.reminderOutcomes.filter((row) => row.ok).map((row) => row.id),
    );
    const prevApplied = remDomain?.applied ?? [];
    const applied: AppliedOp[] = prevApplied.filter(
      (row) => !(row.id && okIds.has(row.id)),
    );
    for (const row of input.reminderOutcomes) {
      if (!failedIds.has(row.id)) {
        continue;
      }
      if (applied.some((a) => a.id === row.id)) {
        continue;
      }
      applied.push({
        domain: "reminders",
        op: "add",
        id: row.id,
        label:
          row.label ?? input.reminderLabelsById?.get(row.id) ?? row.id,
      });
    }
    const apply_misses: ApplyMiss[] = [
      ...(remDomain?.apply_misses ?? []).filter(
        (miss) =>
          miss.reason !== CROSS_DOMAIN_CREATED_THEN_COMPENSATED &&
          miss.reason !== CROSS_DOMAIN_COMPENSATE_FAILED &&
          miss.reason !== LATER_DOMAIN_FAILED,
      ),
      ...input.reminderOutcomes.map((row) => ({
        domain: "reminders" as const,
        op: "add",
        id: row.id,
        detail:
          row.label ?? input.reminderLabelsById?.get(row.id) ?? row.id,
        reason: row.ok
          ? CROSS_DOMAIN_CREATED_THEN_COMPENSATED
          : CROSS_DOMAIN_COMPENSATE_FAILED,
      })),
    ];
    if (input.laterDomain === "reminders") {
      apply_misses.push({ ...laterMiss, domain: "reminders" });
    }
    if (
      remDomain ||
      input.reminderOutcomes.length > 0 ||
      input.laterDomain === "reminders"
    ) {
      const requested = remDomain?.requested ?? [];
      domains.reminders = {
        requested,
        applied,
        intent_misses: remDomain?.intent_misses ?? [],
        apply_misses,
        ...(remDomain?.unclassified_drops
          ? { unclassified_drops: remDomain.unclassified_drops }
          : {}),
        completeness: "partial",
      };
    }
  }

  // --- directory trigger ---
  if (input.laterDomain === "directory") {
    const dir = domains.directory;
    const apply_misses: ApplyMiss[] = [
      ...(dir?.apply_misses ?? []).filter(
        (miss) => miss.reason !== LATER_DOMAIN_FAILED,
      ),
      { ...laterMiss, domain: "directory" },
    ];
    domains.directory = {
      requested: dir?.requested ?? [],
      applied: dir?.applied ?? [],
      intent_misses: dir?.intent_misses ?? [],
      apply_misses,
      ...(dir?.unclassified_drops
        ? { unclassified_drops: dir.unclassified_drops }
        : {}),
      // Partial progress after throw is unknowable without a directory progress hook.
      completeness: "unknown",
    };
  }

  const values = Object.values(domains).filter(Boolean);
  let completeness: ApplyResult["completeness"] = "complete";
  if (values.some((row) => row?.completeness === "unknown")) {
    completeness = "unknown";
  } else if (values.some((row) => row?.completeness === "partial")) {
    completeness = "partial";
  } else if (values.length === 0) {
    completeness = "unknown";
  }

  // Covered failure path never claims complete success/rollback rollup=complete.
  if (completeness === "complete") {
    completeness = "partial";
  }

  return {
    domains,
    completeness,
    ...(input.result.display ? { display: input.result.display } : {}),
  };
}
