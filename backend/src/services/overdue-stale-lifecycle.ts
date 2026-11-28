/**
 * A+B overdue/stale lifecycle: classify CLOSE | RESCHEDULE | VIEW | LEAVE_OPEN
 * from structured ACTION companions only (never answerText / button NL).
 * CLOSE/RESCHEDULE run in one prisma.$transaction (tasks + clocks + Lucy job).
 */
import type { LlmJobAction, LlmListAction } from "@workee/shared";
import { prisma } from "../database/prisma.js";
import { jerusalemYmd } from "../utils/relative-date.js";
import type { OpenJobRow } from "./jobs.service.js";
import { readKeepReminderTime } from "./keep-reminder-time.js";
import { ymdFromTaskValue } from "./overdue-tasks.js";

export type OverdueStaleIntent = "CLOSE" | "RESCHEDULE" | "VIEW" | "LEAVE_OPEN";

export type OverdueStaleClassification = {
  intent: OverdueStaleIntent;
  job: OpenJobRow | null;
  /** Live ref ids from job meta (overdue or stale). */
  refIds: string[];
  /** RESCHEDULE: itemId → YYYY-MM-DD (today or future). */
  datesById: Record<string, string>;
  /**
   * RESCHEDULE Keep-Clock: itemId → true when lists.update emitted
   * keep_reminder_time:true for that id (structured only).
   */
  keepReminderTimeById: Record<string, boolean>;
  /** VIEW: show_dump_ids failed subset check. */
  viewRefused: boolean;
  /** Job ids that must not be closed by ordinary applyJobActions. */
  holdJobIds: string[];
};

const TASK_DATE_KEY = "תאריך לביצוע";
const TASK_END_KEY = "תאריך סיום";

function readItemId(item: Record<string, unknown>): string {
  const raw = item.item_id ?? item.itemId ?? item.id;
  return typeof raw === "string" ? raw.trim() : "";
}

function readDateField(item: Record<string, unknown>): string {
  const raw =
    item[TASK_DATE_KEY] ?? item.date ?? item["תאריך"] ?? item.due_date;
  if (typeof raw !== "string") {
    return "";
  }
  const trimmed = raw.trim();
  if (trimmed === "היום") {
    return "";
  }
  return ymdFromTaskValue(trimmed) ?? "";
}

/** Live item ids attached to an overdue/stale self-job. */
export function overdueStaleRefIds(job: OpenJobRow): string[] {
  const overdue = job.meta.overdueItemIds ?? [];
  if (overdue.length > 0) {
    return [...overdue];
  }
  return [...(job.meta.staleUndatedItemIds ?? [])];
}

export function isOverdueOrStaleSelfJob(job: OpenJobRow): boolean {
  if (job.meta.askerId !== job.meta.subjectId) {
    return false;
  }
  return overdueStaleRefIds(job).length > 0;
}

function isAnswerOrClose(action: LlmJobAction): boolean {
  return action.action === "answer" || action.action === "close";
}

function sameIdSet(a: string[], b: string[]): boolean {
  if (a.length !== b.length) {
    return false;
  }
  const left = new Set(a);
  return b.every((id) => left.has(id));
}

function isSubset(ids: string[], allowed: Set<string>): boolean {
  return ids.length > 0 && ids.every((id) => allowed.has(id));
}

/**
 * Classify overdue/stale resolution from structured metadata only.
 */
export function classifyOverdueStaleResolution(input: {
  jobs: OpenJobRow[];
  jobActions: LlmJobAction[];
  listActions: LlmListAction[];
  showDumpIds?: string[] | null;
  todayYmd?: string;
}): OverdueStaleClassification {
  const today = input.todayYmd ?? jerusalemYmd();
  const empty: OverdueStaleClassification = {
    intent: "LEAVE_OPEN",
    job: null,
    refIds: [],
    datesById: {},
    keepReminderTimeById: {},
    viewRefused: false,
    holdJobIds: [],
  };

  const selfJobs = input.jobs.filter(isOverdueOrStaleSelfJob);
  if (selfJobs.length === 0) {
    return empty;
  }

  const dumpIds = (input.showDumpIds ?? [])
    .map((id) => id.trim())
    .filter(Boolean);

  // VIEW: show_dump_ids must be a subset of exactly one job's ref ids.
  if (dumpIds.length > 0) {
    const match = selfJobs.find((job) =>
      isSubset(dumpIds, new Set(overdueStaleRefIds(job))),
    );
    if (!match) {
      return {
        ...empty,
        intent: "VIEW",
        viewRefused: true,
        holdJobIds: selfJobs.map((j) => j.id),
      };
    }
    // View with no answer/close on that job → pure VIEW.
    const answeringView = input.jobActions.some(
      (a) => isAnswerOrClose(a) && a.jobId === match.id,
    );
    if (!answeringView) {
      return {
        intent: "VIEW",
        job: match,
        refIds: overdueStaleRefIds(match),
        datesById: {},
        keepReminderTimeById: {},
        viewRefused: false,
        holdJobIds: selfJobs.map((j) => j.id),
      };
    }
  }

  const answerActions = input.jobActions.filter(
    (a) => isAnswerOrClose(a) && a.jobId.trim(),
  );
  if (answerActions.length === 0) {
    return {
      ...empty,
      holdJobIds: selfJobs.map((j) => j.id),
    };
  }

  // Prefer the answered overdue/stale self-job.
  let job: OpenJobRow | null = null;
  for (const action of answerActions) {
    const found = selfJobs.find((row) => row.id === action.jobId);
    if (found) {
      job = found;
      break;
    }
  }
  if (!job) {
    return empty;
  }

  const refIds = overdueStaleRefIds(job);
  const refSet = new Set(refIds);
  const holdJobIds = selfJobs.map((j) => j.id);

  const removeIds: string[] = [];
  const updateDates: Record<string, string> = {};
  const keepReminderTimeById: Record<string, boolean> = {};
  for (const list of input.listActions) {
    if (list.listType !== "tasks") {
      continue;
    }
    for (const raw of list.items ?? []) {
      const item = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
      const id = readItemId(item);
      if (!id || !refSet.has(id)) {
        continue;
      }
      if (list.action === "remove") {
        removeIds.push(id);
      }
      if (list.action === "update") {
        let ymd = readDateField(item);
        const rawDate = item[TASK_DATE_KEY] ?? item.date;
        if (!ymd && typeof rawDate === "string" && rawDate.trim() === "היום") {
          ymd = today;
        }
        if (ymd && ymd >= today) {
          updateDates[id] = ymd;
        }
        if (readKeepReminderTime(item)) {
          keepReminderTimeById[id] = true;
        }
      }
    }
  }

  const removeSet = new Set(removeIds);
  const updateIds = Object.keys(updateDates);
  // Conflict: same id removed and updated.
  if (updateIds.some((id) => removeSet.has(id))) {
    return {
      intent: "LEAVE_OPEN",
      job,
      refIds,
      datesById: {},
      keepReminderTimeById: {},
      viewRefused: false,
      holdJobIds,
    };
  }

  if (sameIdSet([...removeSet], refIds) && updateIds.length === 0) {
    return {
      intent: "CLOSE",
      job,
      refIds,
      datesById: {},
      keepReminderTimeById: {},
      viewRefused: false,
      holdJobIds,
    };
  }

  if (
    sameIdSet(updateIds, refIds) &&
    removeSet.size === 0 &&
    updateIds.every((id) => Boolean(updateDates[id]))
  ) {
    return {
      intent: "RESCHEDULE",
      job,
      refIds,
      datesById: updateDates,
      keepReminderTimeById,
      viewRefused: false,
      holdJobIds,
    };
  }

  return {
    intent: "LEAVE_OPEN",
    job,
    refIds,
    datesById: {},
    keepReminderTimeById: {},
    viewRefused: false,
    holdJobIds,
  };
}

/**
 * Strip companion task mutates on overdue/stale ref ids so they either
 * commit inside resolveOverdueStaleLifecycle (CLOSE/RESCHEDULE) or are
 * refused when LEAVE_OPEN after an answer attempt (partial/conflict).
 * Unrelated list ops and unanswered turns are untouched.
 */
export function stripDeferredOverdueListActions(
  lists: LlmListAction[],
  classification: OverdueStaleClassification,
): LlmListAction[] {
  const stripRemove =
    classification.intent === "CLOSE" ||
    (classification.intent === "LEAVE_OPEN" && classification.job != null);
  const stripUpdate =
    classification.intent === "RESCHEDULE" ||
    (classification.intent === "LEAVE_OPEN" && classification.job != null);
  if ((!stripRemove && !stripUpdate) || classification.refIds.length === 0) {
    return lists;
  }
  const ref = new Set(classification.refIds);
  return lists
    .map((list) => {
      if (list.listType !== "tasks") {
        return list;
      }
      if (stripRemove && list.action === "remove") {
        const kept = list.items.filter((raw) => {
          const item =
            raw && typeof raw === "object"
              ? (raw as Record<string, unknown>)
              : {};
          const id = readItemId(item);
          return !id || !ref.has(id);
        });
        return { ...list, items: kept };
      }
      if (stripUpdate && list.action === "update") {
        const kept = list.items.filter((raw) => {
          const item =
            raw && typeof raw === "object"
              ? (raw as Record<string, unknown>)
              : {};
          const id = readItemId(item);
          return !id || !ref.has(id);
        });
        return { ...list, items: kept };
      }
      return list;
    })
    .filter((list) => list.action === "add" || list.items.length > 0);
}

/**
 * Enforce VIEW subset: clear showDumpIds when out of scope.
 */
export function enforceOverdueStaleViewDumpIds(
  showDumpIds: string[] | null | undefined,
  classification: OverdueStaleClassification,
): string[] | null | undefined {
  if (!classification.viewRefused) {
    return showDumpIds;
  }
  return [];
}

/** Option C: mark offered only when that raise was actually shown. */
export function decideOverdueStaleOfferedMarks(input: {
  raiseShownFinal: boolean;
  raisableOverdue: boolean;
  raisableStale: boolean;
}): { markOverdue: boolean; markStale: boolean } {
  if (!input.raiseShownFinal) {
    return { markOverdue: false, markStale: false };
  }
  return {
    markOverdue: input.raisableOverdue,
    markStale: input.raisableStale,
  };
}

/** Past-tense close/reschedule claims — Orch-Outcome style false-success gate. */
const FALSE_CLOSE_RESCHEDULE_RE =
  /סגרת[יי]|עדכנת[יי]|סגרתי|עדכנתי|סיימת[יי]|סגרנו|עדכנו/u;

export const OVERDUE_STALE_HOLD_OPEN_LINE =
  "המשימות עדיין פתוחות — אפשר לסגור או לעדכן מועד כשתרצה.";

export type OverdueStaleLifecycleResult = {
  ok: boolean;
  reason?: string;
};

/**
 * When CLOSE/RESCHEDULE did not land, strip false past-tense success claims.
 * Structured outcome only (classification / lifecycle result) — not NL intent.
 */
export function gateOverdueStaleFalseSuccessSpoken(input: {
  spoken: string;
  classification: OverdueStaleClassification;
  lifecycleOk: boolean | null;
}): string {
  const { classification, lifecycleOk } = input;
  const heldIncomplete =
    classification.intent === "LEAVE_OPEN" && classification.job != null;
  const failedBundle =
    (classification.intent === "CLOSE" ||
      classification.intent === "RESCHEDULE") &&
    lifecycleOk === false;
  const viewOnly = classification.intent === "VIEW";
  if (!heldIncomplete && !failedBundle && !viewOnly) {
    return input.spoken;
  }
  if (!FALSE_CLOSE_RESCHEDULE_RE.test(input.spoken)) {
    return input.spoken;
  }
  const cleaned = input.spoken
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line && !FALSE_CLOSE_RESCHEDULE_RE.test(line));
  if (cleaned.length === 0) {
    return OVERDUE_STALE_HOLD_OPEN_LINE;
  }
  if (!cleaned.includes(OVERDUE_STALE_HOLD_OPEN_LINE)) {
    cleaned.push(OVERDUE_STALE_HOLD_OPEN_LINE);
  }
  return cleaned.join("\n");
}

type TxClient = Parameters<
  Parameters<typeof prisma.$transaction>[0]
>[0];

async function collectLinkedClockIds(
  tx: TxClient,
  listItemId: string,
): Promise<string[]> {
  const item = await tx.employeeListItem.findUnique({
    where: { id: listItemId },
    select: { reminderId: true, linkedReminderId: true },
  });
  const joinRows = await tx.employeeListItemReminderLink.findMany({
    where: { listItemId },
    select: { reminderId: true },
  });
  const ids = new Set<string>();
  for (const raw of [
    item?.reminderId,
    item?.linkedReminderId,
    ...joinRows.map((r) => r.reminderId),
  ]) {
    const id = typeof raw === "string" ? raw.trim() : "";
    if (id) {
      ids.add(id);
    }
  }
  return [...ids];
}

/**
 * Cancel clocks linked to a speaker task without soft-deleting that task.
 * Soft-deletes Lucy worker להזכיר only when workerItemId ≠ listItemId.
 */
async function cancelClocksForTaskTx(
  tx: TxClient,
  listItemId: string,
): Promise<void> {
  const clockIds = await collectLinkedClockIds(tx, listItemId);
  for (const clockId of clockIds) {
    const clock = await tx.reminder.findFirst({
      where: { id: clockId },
      select: { id: true, status: true, workerItemId: true },
    });
    if (!clock) {
      continue;
    }
    const workerId =
      typeof clock.workerItemId === "string" ? clock.workerItemId.trim() : "";
    if (workerId && workerId !== listItemId) {
      await tx.employeeListItem.updateMany({
        where: { id: workerId, deletedAt: null },
        data: { deletedAt: new Date(), reminderId: null },
      });
    }
    if (clock.status === "active") {
      await tx.reminder.update({
        where: { id: clockId },
        data: { status: "cancelled", workerItemId: null },
      });
    } else {
      await tx.reminder.update({
        where: { id: clockId },
        data: { workerItemId: null },
      });
    }
    await tx.employeeListItemReminderLink.deleteMany({
      where: { reminderId: clockId },
    });
  }
  await tx.employeeListItem.updateMany({
    where: { id: listItemId },
    data: { reminderId: null, linkedReminderId: null },
  });
}

async function authorizeSpeakerTask(
  itemId: string,
  speakerId: string,
  actorIsOwner: boolean,
): Promise<{
  ok: boolean;
  alreadyGone: boolean;
  row?: {
    id: string;
    data: unknown;
    deletedAt: Date | null;
  };
}> {
  const row = await prisma.employeeListItem.findUnique({
    where: { id: itemId },
    include: {
      list: { select: { employeeId: true, employee: { select: { kind: true } } } },
    },
  });
  if (!row) {
    return { ok: false, alreadyGone: true };
  }
  if (row.deletedAt) {
    return { ok: true, alreadyGone: true, row };
  }
  const ownerId = row.list.employeeId;
  const allowed =
    ownerId === speakerId ||
    (actorIsOwner && row.list.employee.kind === "human");
  if (!allowed) {
    return { ok: false, alreadyGone: false };
  }
  return { ok: true, alreadyGone: false, row };
}

/**
 * Atomic CLOSE or RESCHEDULE: speaker tasks + linked clocks + Lucy self-job.
 * RESCHEDULE: task dates + one-shot clock shifts + job (+ nudge) in one tx.
 */
export async function resolveOverdueStaleLifecycle(input: {
  userId: string;
  speakerId: string;
  actorIsOwner: boolean;
  classification: OverdueStaleClassification;
  now?: Date;
}): Promise<OverdueStaleLifecycleResult> {
  const { classification } = input;
  if (
    (classification.intent !== "CLOSE" &&
      classification.intent !== "RESCHEDULE") ||
    !classification.job
  ) {
    return { ok: false, reason: "not_applicable" };
  }
  const job = classification.job;
  const today = jerusalemYmd(input.now ?? new Date());

  // Pre-validate authz (read-only).
  for (const itemId of classification.refIds) {
    const access = await authorizeSpeakerTask(
      itemId,
      input.speakerId,
      input.actorIsOwner,
    );
    if (!access.ok && !access.alreadyGone) {
      return { ok: false, reason: "forbidden" };
    }
    if (
      classification.intent === "RESCHEDULE" &&
      access.alreadyGone &&
      !access.row?.deletedAt
    ) {
      return { ok: false, reason: "missing" };
    }
  }

  const beforeById = new Map<string, Record<string, unknown>>();
  if (classification.intent === "RESCHEDULE") {
    for (const itemId of classification.refIds) {
      const snap = await prisma.employeeListItem.findUnique({
        where: { id: itemId },
      });
      if (
        snap?.data &&
        typeof snap.data === "object" &&
        !Array.isArray(snap.data)
      ) {
        beforeById.set(itemId, { ...(snap.data as Record<string, unknown>) });
      }
    }
  }

  type ShiftedClock = {
    reminderId: string;
    label: string;
    previousFireAt: Date;
    fireAt: Date;
    oldYmd: string;
    newYmd: string;
    minuteDelta: number;
  };
  const shiftedForAudit: ShiftedClock[] = [];

  const { shiftLinkedClocksForTaskMove } = await import(
    "./reminder.service.js"
  );

  try {
    await prisma.$transaction(async (tx) => {
      for (const itemId of classification.refIds) {
        const live = await tx.employeeListItem.findUnique({
          where: { id: itemId },
        });
        if (!live) {
          continue;
        }
        if (classification.intent === "CLOSE") {
          if (!live.deletedAt) {
            await cancelClocksForTaskTx(tx, itemId);
            await tx.employeeListItem.update({
              where: { id: itemId },
              data: {
                deletedAt: new Date(),
                reminderId: null,
                linkedReminderId: null,
              },
            });
          }
          continue;
        }
        // RESCHEDULE — task date + linked one-shot clocks in the same tx.
        if (live.deletedAt) {
          continue;
        }
        const ymd = classification.datesById[itemId] ?? today;
        const data =
          live.data && typeof live.data === "object" && !Array.isArray(live.data)
            ? { ...(live.data as Record<string, unknown>) }
            : {};
        data[TASK_DATE_KEY] = ymd;
        const endRaw = data[TASK_END_KEY];
        const endYmd =
          typeof endRaw === "string" ? ymdFromTaskValue(endRaw) : null;
        if (endYmd && (endYmd < today || endYmd < ymd)) {
          delete data[TASK_END_KEY];
        }
        await tx.employeeListItem.update({
          where: { id: itemId },
          data: { data: data as object },
        });
        const before = beforeById.get(itemId);
        // Keep-Clock: structured keep_reminder_time:true → leave fireAt put.
        if (before && !classification.keepReminderTimeById[itemId]) {
          const after = { ...before, [TASK_DATE_KEY]: ymd };
          const afterEnd = after[TASK_END_KEY];
          const afterEndYmd =
            typeof afterEnd === "string" ? ymdFromTaskValue(afterEnd) : null;
          if (afterEndYmd && (afterEndYmd < today || afterEndYmd < ymd)) {
            delete after[TASK_END_KEY];
          }
          const shifted = await shiftLinkedClocksForTaskMove({
            listItemId: itemId,
            before,
            after,
            userId: input.userId,
            actorEmployeeId: input.speakerId,
            now: input.now,
            db: tx,
          });
          const oldYmd =
            typeof before[TASK_DATE_KEY] === "string"
              ? String(before[TASK_DATE_KEY]).slice(0, 10)
              : "";
          for (const row of shifted) {
            shiftedForAudit.push({
              ...row,
              oldYmd,
              newYmd: ymd,
              minuteDelta: 0,
            });
          }
        }
      }
      const jobRow = await tx.employeeListItem.findUnique({
        where: { id: job.id },
      });
      if (jobRow && !jobRow.deletedAt) {
        await tx.employeeListItem.update({
          where: { id: job.id },
          data: { deletedAt: new Date(), reminderId: null },
        });
      }
      // Job nudge cancel inside the same tx (speaker-safe).
      await cancelJobNudgeInTx(tx, job.meta);
    });
  } catch {
    return { ok: false, reason: "tx_failed" };
  }

  // Audits only after successful commit (shift deferred audits when db: tx).
  if (shiftedForAudit.length > 0 && input.userId) {
    const { recordAuditEvent } = await import("./audit.service.js");
    for (const row of shiftedForAudit) {
      await recordAuditEvent({
        userId: input.userId,
        actorEmployeeId: input.speakerId,
        action: "reminder_save",
        entityType: "Reminder",
        entityId: row.reminderId,
        summary: `follow task move ${row.oldYmd}→${row.newYmd} reminder: ${row.label}`,
      });
    }
  }

  return { ok: true };
}

/** Cancel Lucy job nudge clock/worker inside an open tx — never soft-delete speaker tasks. */
async function cancelJobNudgeInTx(
  tx: TxClient,
  meta: { nudgeReminderId?: string; nudgeItemId?: string },
): Promise<void> {
  const nudgeReminderId = meta.nudgeReminderId?.trim() ?? "";
  const nudgeItemId = meta.nudgeItemId?.trim() ?? "";
  if (nudgeItemId) {
    await tx.employeeListItem.updateMany({
      where: { id: nudgeItemId, deletedAt: null },
      data: { deletedAt: new Date(), reminderId: null },
    });
  }
  if (!nudgeReminderId) {
    return;
  }
  // Clear FKs on any non-worker rows pointing at the nudge clock (speaker-safe).
  if (nudgeItemId) {
    await tx.employeeListItem.updateMany({
      where: {
        reminderId: nudgeReminderId,
        id: { not: nudgeItemId },
        deletedAt: null,
      },
      data: { reminderId: null },
    });
  } else {
    await tx.employeeListItem.updateMany({
      where: { reminderId: nudgeReminderId, deletedAt: null },
      data: { reminderId: null },
    });
  }
  await tx.employeeListItem.updateMany({
    where: { linkedReminderId: nudgeReminderId, deletedAt: null },
    data: { linkedReminderId: null },
  });
  await tx.employeeListItemReminderLink.deleteMany({
    where: { reminderId: nudgeReminderId },
  });
  const clock = await tx.reminder.findFirst({
    where: { id: nudgeReminderId },
    select: { id: true, status: true },
  });
  if (clock?.status === "active") {
    await tx.reminder.update({
      where: { id: nudgeReminderId },
      data: { status: "cancelled", workerItemId: null },
    });
  } else if (clock) {
    await tx.reminder.update({
      where: { id: nudgeReminderId },
      data: { workerItemId: null },
    });
  }
}
