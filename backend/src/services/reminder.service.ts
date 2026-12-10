import type {
  LlmListAction,
  LlmReminderAction,
  LlmWebMonitorCondition,
  PublicEmployee,
} from "@workee/shared";
import {
  addJerusalemDays,
  addReminderInterval,
  addZonedDays,
  anchorRecurrence,
  applyRecurrenceException,
  baseRecurrenceOccurrence,
  firstOccurrence,
  formatJerusalemDateTime as formatJerusalemWallTime,
  formatWallDateTime,
  formatRecurrenceExceptionsHe,
  formatRecurrenceHe,
  formatReminderIntervalHe,
  isSubHourlyRecurrence,
  isValidIanaTimeZone,
  JERUSALEM_TIME_ZONE,
  MIN_REPEAT_INTERVAL_MINUTES,
  jerusalemParts,
  jerusalemWallTimeToDate,
  legacyRepeatFor,
  listOccurrences,
  nextOccurrence,
  nextWeekdayFireAt,
  normalizeIanaTimeZone,
  parseRecurrence,
  parseStoredRepeat,
  pruneRecurrenceExceptions,
  recurrenceExceptionEntries,
  recurrenceFromInterval,
  reminderActionFromNestedRemind,
  serializeRecurrence,
  serializeReminderRepeat,
  zonedParts,
  zonedWallTimeToDate,
  withRecurrenceException,
  withinUntil,
  type LlmListType,
  type Recurrence,
  type RecurrenceException,
  type ReminderInterval,
} from "@workee/shared";
import { Prisma } from "@prisma/client";
import { prisma } from "../database/prisma.js";
import { isMissingTableError } from "../utils/errors.js";
import { looksLikePhone, normalizePhoneDigits, phonesMatch } from "../utils/phone.js";
import { matchContact, type SpeakerContact } from "./contact.service.js";
import { recordAuditEvent } from "./audit.service.js";
import {
  applyAttachmentLinks,
  emptyAttachmentOutcome,
  mergeAttachmentOutcomes,
  type AttachmentApplyOutcome,
} from "./attachment.service.js";
import { applyClockRuleToTask, itemRecurrence } from "./list-recurrence.js";
import { nextCandleLighting } from "./jewish.js";
import {
  decodeExternalEventPlace,
  fireAtFromExternalEvent,
} from "./fact-followup.service.js";
import {
  conditionFromReminderJson,
  normalizeMarketPriceForLiveQuote,
  resolveWatchNotifyMode,
} from "./compose-condition.js";
import { fetchQuote } from "./market.js";
import { scheduleSoon } from "./reminder-fire.js";
import {
  bootstrapWebMonitorCreateTurn,
  conditionHasTimeBeforeEvent,
  type UwmBootstrapArmStatus,
} from "./uwm-create-bootstrap.js";
import { seedWatchBaseline } from "./watch-baseline.js";
import {
  normalizeWatchTriggerPackage,
  packageToPrismaJson,
  parseWatchTriggerPackage,
} from "./watch-trigger-actions.service.js";
import { selectSourcesForWatch } from "./uwm-source-selector.js";
import { isHumanActorForeignPingClock } from "./reminder-high-risk-auth.js";
import { sanitizeReminderPingFields } from "./worker-tracking-title.js";
import {
  decideCreateOrReuseClock,
  decideReuseWithoutSteal,
  fingerprintFromReminderAction,
  isExactKeySoftLinkEnabled,
  type ExistingLinkedClock,
} from "./reminder-soft-link.js";

export function formatJerusalemDateTime(value: Date): string {
  return formatJerusalemWallTime(value);
}

/** How the UWM create-turn remind wall chose its timezone. */
export type UwmNoticeRecipientTzBasis =
  | "single_recipient"
  | "first_of_many"
  | "owner_fallback"
  | "none";

type UwmBootstrapSaved = {
  armStatus: UwmBootstrapArmStatus;
  eventAtIso: string | null;
  eventAtTimeZone: string | null;
  recipientTimeZone: string | null;
  recipientTimeZoneBasis: UwmNoticeRecipientTzBasis;
  preciseFireAtIso: string | null;
  fireAtIso: string | null;
  itemTitle: string | null;
};

/**
 * Pure picker for UWM notice remind-wall TZ.
 * Phone/unknown dests never inherit the owner's zone as if they were the recipient.
 */
export function pickUwmNoticeRecipientTimeZone(input: {
  destinations: Array<
    | { kind: "employee"; timeZone: string | null }
    | { kind: "phone" }
    | { kind: "unknown" }
  >;
  ownerTimeZone: string | null;
}): { timeZone: string | null; basis: UwmNoticeRecipientTzBasis } {
  const employeeZones: string[] = [];
  let nonEmployeeDest = false;
  for (const dest of input.destinations) {
    if (dest.kind === "employee") {
      const zone = String(dest.timeZone ?? "").trim();
      if (zone && isValidIanaTimeZone(zone)) employeeZones.push(zone);
    } else {
      nonEmployeeDest = true;
    }
  }
  if (employeeZones.length === 1 && !nonEmployeeDest) {
    return { timeZone: employeeZones[0]!, basis: "single_recipient" };
  }
  if (employeeZones.length > 1 && !nonEmployeeDest) {
    const uniq = [...new Set(employeeZones)];
    // Same zone for every employee recipient → still unambiguous locally.
    if (uniq.length === 1) {
      return { timeZone: uniq[0]!, basis: "single_recipient" };
    }
    // Different zones: one notice — label first employee's zone explicitly.
    return { timeZone: employeeZones[0]!, basis: "first_of_many" };
  }
  if (employeeZones.length >= 1 && nonEmployeeDest) {
    // Mixed employee + phone: do not pretend one local wall fits everyone.
    return { timeZone: employeeZones[0]!, basis: "first_of_many" };
  }
  if (nonEmployeeDest) {
    // Phone/contact only — no Employee.timeZone; never use owner as "recipient".
    return { timeZone: null, basis: "none" };
  }
  const ownerZone = String(input.ownerTimeZone ?? "").trim();
  if (ownerZone && isValidIanaTimeZone(ownerZone)) {
    return { timeZone: ownerZone, basis: "owner_fallback" };
  }
  return { timeZone: null, basis: "none" };
}

async function loadHumanEmployeeTimeZone(
  id: string,
): Promise<string | null> {
  try {
    const emp = await prisma.employee.findUnique({
      where: { id },
      select: { timeZone: true, kind: true },
    });
    if (!emp || emp.kind === "digital") return null;
    const zone = String(emp.timeZone ?? "").trim();
    return zone && isValidIanaTimeZone(zone) ? zone : null;
  } catch {
    return null;
  }
}

/** Resolve remind-wall TZ for UWM create-turn notice (not the fire path). */
async function resolveUwmNoticeRecipientTimeZone(input: {
  pingIds: string[];
  ownerId: string;
}): Promise<{ timeZone: string | null; basis: UwmNoticeRecipientTzBasis }> {
  const destinations: Array<
    | { kind: "employee"; timeZone: string | null }
    | { kind: "phone" }
    | { kind: "unknown" }
  > = [];
  for (const raw of input.pingIds) {
    const dest = String(raw ?? "").trim();
    if (!dest) continue;
    if (looksLikePhone(dest)) {
      destinations.push({ kind: "phone" });
      continue;
    }
    try {
      const emp = await prisma.employee.findUnique({
        where: { id: dest },
        select: { timeZone: true, kind: true },
      });
      if (!emp) {
        destinations.push({ kind: "unknown" });
        continue;
      }
      if (emp.kind === "digital") continue;
      const zone = String(emp.timeZone ?? "").trim();
      destinations.push({
        kind: "employee",
        timeZone: zone && isValidIanaTimeZone(zone) ? zone : null,
      });
    } catch {
      destinations.push({ kind: "unknown" });
    }
  }
  const ownerTimeZone = await loadHumanEmployeeTimeZone(input.ownerId);
  return pickUwmNoticeRecipientTimeZone({ destinations, ownerTimeZone });
}

/**
 * UWM notice instant: always labels the zone.
 * Valid IANA → `YYYY-MM-DD HH:mm (Area/City)`; else → `… UTC` (never silent Jerusalem).
 */
export function formatUwmNoticeWall(
  iso: string,
  preferredZone: string | null | undefined,
): string {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return iso;
  const date = new Date(ms);
  const zone =
    preferredZone && isValidIanaTimeZone(preferredZone) ? preferredZone : null;
  if (zone) {
    const wall = formatWallDateTime(date, zone);
    if (wall) return `${wall} (${zone})`;
  }
  const utcWall =
    formatWallDateTime(date, "UTC") ??
    `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}-${String(date.getUTCDate()).padStart(2, "0")} ${String(date.getUTCHours()).padStart(2, "0")}:${String(date.getUTCMinutes()).padStart(2, "0")}`;
  return `${utcWall} UTC`;
}

export interface ReminderSnapshotRow {
  reminder_id: string;
  item: string;
  list_type: string;
  fire_at: string;
  repeat: string;
  ping: string[];
  ping_ids: string[];
  /** Who the clock is about (display names) — e.g. birthday of עמית. */
  about?: string[];
  about_ids?: string[];
  owner: string;
  /** Opaque Employees.id of the clock owner (for digital-worker agenda filtering). */
  owner_id?: string;
  /** True when owner employee kind is digital. */
  owner_is_digital?: boolean;
  /** Linked digital-worker task row id when this clock is a worker follow-up. */
  worker_item_id?: string | null;
  text: string;
  /** Final WhatsApp body from the last compose-at-fire (empty when fixed copy). */
  last_composed_text: string;
  /**
   * Body that was / will be sent: last_composed_text when present, else text.
   * Use this when answering what we sent.
   */
  sent_text: string;
  compose_at_fire: boolean;
  compose_source: string;
  /** Git digest content window in hours (0 = since-last-report for recurring). */
  compose_lookback_hours: number;
  /** Place/symbols/child for compose_source weather|market|mashov|smartschool. */
  compose_place?: string;
  /** Conditional watch gate (null when unconditional). */
  compose_condition?: unknown;
  /** One-shot watch: done after first successful condition send. */
  watch_once?: boolean;
  /** Plugin aspects at fire (mashov/weather/market). */
  compose_aspects?: string[];
  status: string;
  /**
   * Last outbound notify outcome (pending|sent|failed) — not quiet poll completion.
   * Quiet monitoring polls advance fire_at / next_check_at without changing these.
   */
  send_status: "pending" | "sent" | "failed";
  /** True only when send_status is sent (last notify), never for poll-only advances. */
  sent: boolean;
  /** Jerusalem time of last outbound notify; null until a real notify settles. */
  sent_at: string | null;
  /**
   * Conditional watches: same as fire_at while active — next scheduled check/poll.
   * Distinct from sent_at (notify). Omitted for unconditional clocks.
   */
  next_check_at?: string | null;
  /**
   * Conditional watches: alias of send_status for notify vs poll clarity.
   * pending = no successful notify yet; sent = last notify outbound settled;
   * failed = last notify attempt failed. Quiet polls do not change this.
   */
  notify_status?: "pending" | "sent" | "failed";
  /** Conditional watches: alias of sent_at (last notify only). */
  notify_sent_at?: string | null;
  /** Optional IANA time zone when different from legacy Asia/Jerusalem default. */
  schedule_time_zone?: string | null;
  /** When status changed to done/cancelled (Jerusalem). */
  changed_at?: string | null;
  /** Repeating clocks: the rule in product Hebrew. */
  recurrence_text?: string;
  /** Repeating clocks: upcoming fires, "YYYY-MM-DD HH:mm" (Jerusalem). */
  next_occurrences?: string[];
  /** Repeating clocks with a count: fires left. */
  remaining_times?: number;
  /** Repeating clocks: one-off changes still ahead («23.10 בוטל» / «23.10 ב־11:00»). */
  exceptions?: string[];
}

export type ReminderSkipReason =
  | "no_time"
  | "db"
  | "no_phone"
  | "too_frequent"
  | "no_place"
  | "anchor_failed";

/** Map nested/package skip strings onto ReminderSkipReason (unknown → db). */
export function asReminderSkipReason(reason: string | undefined): ReminderSkipReason {
  switch (reason) {
    case "no_time":
    case "db":
    case "no_phone":
    case "too_frequent":
    case "no_place":
    case "anchor_failed":
      return reason;
    default:
      return "db";
  }
}

export const SUB_HOURLY_REFUSAL =
  "אי אפשר לקבוע חזרה כל פחות מ־5 דקות או בשניות. הכי תכוף שאפשר הוא כל 5 דקות.";

/**
 * Self-nudge watches keep a speaker (or assignee) wrapper + clock.
 * All other compose_condition types are Lucy-owned tracking: worker task on
 * the digital employee only — never a speaker «לעקוב» row.
 */
const SELF_NUDGE_WATCH_CONDITION_TYPES = new Set([
  "bus_eta",
  "flight_eta",
  "flight_changed",
]);

export function isLucyOwnedWatchConditionType(
  type: string | null | undefined,
): boolean {
  const normalized = String(type ?? "")
    .trim()
    .toLowerCase();
  if (!normalized) {
    return false;
  }
  return !SELF_NUDGE_WATCH_CONDITION_TYPES.has(normalized);
}

function listItemHasNestedRemind(item: unknown): boolean {
  if (!item || typeof item !== "object" || Array.isArray(item)) {
    return false;
  }
  const remind = (item as { remind?: unknown }).remind;
  if (Array.isArray(remind)) {
    return remind.length > 0;
  }
  // Model may emit a single nested remind object (Self-nudge).
  return Boolean(remind && typeof remind === "object");
}

function listRowTargetsSpeakerOrEmpty(
  targets: unknown,
  speakerTokens: ReadonlySet<string>,
): boolean {
  const list = Array.isArray(targets) ? targets : [];
  if (list.length === 0) {
    return true;
  }
  return list.every((raw) => {
    const token = String(raw ?? "")
      .trim()
      .toLowerCase();
    return Boolean(token) && speakerTokens.has(token);
  });
}

/**
 * Count item-level retarget candidates on a Lucy-watch turn:
 * tasks add/update with empty/speaker-only targets, items without nested remind.
 * Multi-item rows count each such item. Already-Lucy targets are not candidates.
 */
export function countLucyWatchRetargetCandidates(input: {
  lists: LlmListAction[] | null | undefined;
  digitalWorkerName: string;
  speakerNames: ReadonlyArray<string>;
}): { candidateItems: number; candidateRowIndexes: number[] } {
  const lists = input.lists ?? [];
  const workerName = input.digitalWorkerName.trim().toLowerCase();
  const speakerTokens = new Set(
    input.speakerNames
      .map((name) => name.trim().toLowerCase())
      .filter(Boolean),
  );
  const candidateRowIndexes: number[] = [];
  let candidateItems = 0;
  lists.forEach((row, index) => {
    if (row.action !== "add" && row.action !== "update") {
      return;
    }
    if (row.listType !== "tasks") {
      return;
    }
    const targets = Array.isArray(row.targets) ? row.targets : [];
    const alreadyLucy =
      workerName.length > 0 &&
      targets.length > 0 &&
      targets.every(
        (raw) =>
          String(raw ?? "")
            .trim()
            .toLowerCase() === workerName,
      );
    if (alreadyLucy) {
      return;
    }
    if (!listRowTargetsSpeakerOrEmpty(targets, speakerTokens)) {
      return;
    }
    const items = Array.isArray(row.items) ? row.items : [];
    let rowCandidates = 0;
    for (const item of items) {
      if (listItemHasNestedRemind(item)) {
        continue;
      }
      rowCandidates += 1;
    }
    if (rowCandidates === 0) {
      return;
    }
    candidateItems += rowCandidates;
    candidateRowIndexes.push(index);
  });
  return { candidateItems, candidateRowIndexes };
}

/**
 * WATCH create turn: empty / speaker-only tasks without nested remind would land
 * on the speaker via resolveActionTargets. Retarget ONLY when the whole turn has
 * exactly one such item-level candidate (one row, one item). Multiple candidates
 * (several rows or several items in one row) → no retarget; ensure creates the
 * Lucy worker instead. Self-nudge remind / bus-flight watches left alone.
 */
export function retargetLucyWatchTaskLists(input: {
  lists: LlmListAction[] | null | undefined;
  reminders: LlmReminderAction[] | null | undefined;
  digitalWorkerName: string;
  speakerNames: ReadonlyArray<string>;
}): LlmListAction[] {
  const lists = input.lists ?? [];
  if (lists.length === 0) {
    return lists;
  }
  const workerName = input.digitalWorkerName.trim();
  if (!workerName) {
    return lists;
  }
  const hasLucyWatch = (input.reminders ?? []).some((row) => {
    if (row.action !== "add" && row.action !== "update") {
      return false;
    }
    const condition = conditionFromReminderJson(
      "composeCondition" in row ? row.composeCondition : null,
    );
    return isLucyOwnedWatchConditionType(condition?.type);
  });
  if (!hasLucyWatch) {
    return lists;
  }
  const { candidateItems, candidateRowIndexes } =
    countLucyWatchRetargetCandidates({
      lists,
      digitalWorkerName: workerName,
      speakerNames: input.speakerNames,
    });
  // Only when this turn has exactly one tasks add/update row AND that row is a
  // single item-level candidate. Another tasks row (already-Lucy tracking, a
  // chore, etc.) → no retarget; ensure still creates/links the worker.
  const tasksMutateRows = lists.filter(
    (row) =>
      (row.action === "add" || row.action === "update") &&
      row.listType === "tasks",
  ).length;
  if (
    candidateItems !== 1 ||
    candidateRowIndexes.length !== 1 ||
    tasksMutateRows !== 1
  ) {
    return lists;
  }
  const onlyIndex = candidateRowIndexes[0]!;
  const onlyRow = lists[onlyIndex]!;
  const items = Array.isArray(onlyRow.items) ? onlyRow.items : [];
  if (items.length !== 1) {
    return lists;
  }
  return lists.map((row, index) =>
    index === onlyIndex ? { ...row, targets: [workerName] } : row,
  );
}

async function linkExistingLucyWatchWorker(input: {
  clockId: string;
  workerItemId: string;
  ownerId?: string | null;
  pingIds: unknown;
}): Promise<WorkerTaskRef | null> {
  if (!prisma.employeeListItem?.update || !prisma.reminder?.update) {
    return null;
  }
  const task = await prisma.employeeListItem.update({
    where: { id: input.workerItemId },
    data: { reminderId: input.clockId },
  });
  await prisma.reminder.update({
    where: { id: input.clockId },
    data: { workerItemId: input.workerItemId },
  });
  await shareWorkerTaskWithPingRecipients({
    workerItemId: input.workerItemId,
    ownerId: input.ownerId,
    pingIds: input.pingIds,
  });
  return {
    id: input.workerItemId,
    itemKey: task?.itemKey ?? "",
  };
}

/**
 * Prefer an existing unlinked Lucy task when identification is unambiguous:
 * (1) already points at this clock via reminderId (heal reverse FK),
 * (2) exact itemKey match among free Lucy tasks,
 * (3) lone free Lucy task only when this is the sole clock needing a worker.
 * Multiple ambiguous matches → null (caller creates).
 */
export async function findLinkableLucyWatchWorker(input: {
  digitalEmployeeId: string;
  clock: { id: string; itemKey: string; itemLabel: string };
  usedWorkerIds: ReadonlySet<string>;
  soleClockNeedingWorker: boolean;
}): Promise<{ id: string; itemKey: string } | null> {
  if (!prisma.employeeListItem?.findMany || !prisma.reminder?.findMany) {
    return null;
  }
  const heal = await prisma.employeeListItem.findFirst({
    where: {
      reminderId: input.clock.id,
      deletedAt: null,
      list: {
        employeeId: input.digitalEmployeeId,
        listType: "tasks",
        deletedAt: null,
      },
    },
    select: { id: true, itemKey: true },
  });
  if (heal && !input.usedWorkerIds.has(heal.id)) {
    return heal;
  }

  const lucyTasks = await prisma.employeeListItem.findMany({
    where: {
      deletedAt: null,
      reminderId: null,
      list: {
        employeeId: input.digitalEmployeeId,
        listType: "tasks",
        deletedAt: null,
      },
    },
    select: { id: true, itemKey: true },
  });
  if (lucyTasks.length === 0) {
    return null;
  }
  const claimed = await prisma.reminder.findMany({
    where: {
      workerItemId: { in: lucyTasks.map((row) => row.id) },
      status: "active",
    },
    select: { workerItemId: true },
  });
  const claimedSet = new Set(
    claimed
      .map((row) => row.workerItemId)
      .filter((id): id is string => typeof id === "string" && Boolean(id)),
  );
  const free = lucyTasks.filter(
    (row) => !claimedSet.has(row.id) && !input.usedWorkerIds.has(row.id),
  );
  if (free.length === 0) {
    return null;
  }
  const want =
    itemKey(input.clock.itemKey) || itemKey(input.clock.itemLabel) || "";
  if (want) {
    const exact = free.filter((row) => itemKey(row.itemKey) === want);
    if (exact.length === 1) {
      return exact[0]!;
    }
    if (exact.length > 1) {
      return null;
    }
  }
  if (input.soleClockNeedingWorker && free.length === 1) {
    return free[0]!;
  }
  return null;
}

/**
 * After same-turn link: Lucy-owned watches still missing worker_item_id get
 * link-or-create (existing unlinked Lucy task when unambiguous, else create).
 */
export async function ensureLucyWatchWorkerLinks(input: {
  userId: string;
  digitalEmployeeId: string;
  speakerId?: string | null;
  savedReminderIds: ReadonlyArray<string>;
}): Promise<WorkerTaskRef[]> {
  const linkedOrCreated: WorkerTaskRef[] = [];
  if (
    input.savedReminderIds.length === 0 ||
    !prisma.reminder?.findMany ||
    !prisma.employeeList?.findFirst ||
    !prisma.employeeListItem?.create ||
    !prisma.reminder?.update
  ) {
    return linkedOrCreated;
  }
  const rows = await prisma.reminder.findMany({
    where: {
      id: { in: [...input.savedReminderIds] },
      userId: input.userId,
      status: "active",
    },
    select: {
      id: true,
      itemKey: true,
      itemLabel: true,
      composeCondition: true,
      workerItemId: true,
      ownerId: true,
      pingIds: true,
    },
  });
  const needingWorker = rows.filter((row) => {
    if (row.workerItemId) {
      return false;
    }
    const condition = conditionFromReminderJson(row.composeCondition);
    return isLucyOwnedWatchConditionType(condition?.type);
  });
  if (needingWorker.length === 0) {
    return linkedOrCreated;
  }
  let list = await prisma.employeeList.findFirst({
    where: {
      employeeId: input.digitalEmployeeId,
      listType: "tasks",
      name: "",
      deletedAt: null,
    },
  });
  if (!list) {
    list = await prisma.employeeList.create({
      data: {
        employeeId: input.digitalEmployeeId,
        listType: "tasks",
        name: "",
      },
    });
  }
  if (!list?.id) {
    return linkedOrCreated;
  }
  const usedWorkerIds = new Set<string>();
  const soleClockNeedingWorker = needingWorker.length === 1;
  for (const clock of needingWorker) {
    try {
      const existing = await findLinkableLucyWatchWorker({
        digitalEmployeeId: input.digitalEmployeeId,
        clock: {
          id: clock.id,
          itemKey: clock.itemKey,
          itemLabel: clock.itemLabel,
        },
        usedWorkerIds,
        soleClockNeedingWorker,
      });
      if (existing) {
        const linked = await linkExistingLucyWatchWorker({
          clockId: clock.id,
          workerItemId: existing.id,
          ownerId: clock.ownerId,
          pingIds: clock.pingIds,
        });
        if (linked) {
          usedWorkerIds.add(linked.id);
          linkedOrCreated.push(linked);
        }
        continue;
      }
      const title =
        (typeof clock.itemLabel === "string" && clock.itemLabel.trim()) ||
        (typeof clock.itemKey === "string" && clock.itemKey.trim()) ||
        "מעקב";
      const key = itemKey(title) || title;
      const item = await prisma.employeeListItem.create({
        data: {
          listId: list.id,
          itemKey: key,
          data: { "שם משימה": title } as Prisma.InputJsonValue,
          scope: "personal",
          visibleTo: [],
          reminderId: clock.id,
          ...(input.speakerId ? { addedById: input.speakerId } : {}),
        },
      });
      await prisma.reminder.update({
        where: { id: clock.id },
        data: { workerItemId: item.id },
      });
      await shareWorkerTaskWithPingRecipients({
        workerItemId: item.id,
        ownerId: clock.ownerId,
        pingIds: clock.pingIds,
      });
      usedWorkerIds.add(item.id);
      linkedOrCreated.push({ id: item.id, itemKey: key });
    } catch (error) {
      if (!isMissingTableError(error)) {
        throw error;
      }
    }
  }
  return linkedOrCreated;
}

/**
 * Same-turn orphan cleanup. Ownership root is fail-closed resolve + retarget +
 * ensureLucyWatchWorkerLinks — not title match and not "one speaker task beside
 * one Lucy watch" (that would delete a legitimate same-turn chore).
 * Without an unambiguous apply-identity proof that the speaker row is a duplicate
 * WATCH companion, this is intentionally a no-op.
 */
export async function softDeleteProvenSameTurnWatchOrphans(_input: {
  speakerId: string;
  listMutations: ReadonlyArray<{
    action: string;
    itemId: string;
    employeeId: string;
    listType: string;
  }>;
  nestedItemIds: ReadonlyArray<string>;
  savedReminderIds: ReadonlyArray<string>;
  userId: string;
}): Promise<string[]> {
  return [];
}

/**
 * Default reminders[].watch_once when the model omits it and compose_condition
 * is set. Calendar recurrence → recurring level (false). Interval/once →
 * one-shot (true) so «כש…» can poll until the first hit. «כל פעם» must emit
 * watch_once:false explicitly (same interval shape as the poll cadence).
 *
 * Market target-arrival (`op:"eq"`) is forced to edge via
 * {@link resolveWatchOnceForMarketCondition} — not this helper alone.
 */
export function defaultWatchOnceForCondition(input: {
  hasComposeCondition: boolean;
  recurrenceFreq?: string | null;
}): boolean {
  if (!input.hasComposeCondition) {
    return false;
  }
  const freq = String(input.recurrenceFreq ?? "").trim().toLowerCase();
  if (
    freq === "daily" ||
    freq === "weekly" ||
    freq === "monthly" ||
    freq === "yearly"
  ) {
    return false;
  }
  return true;
}

/**
 * Separate from op normalization: bare market target-arrival (`op:"eq"`)
 * always edge one-shot (`watch_once:true`), even if the model emitted false
 * or calendar recurrence would default to level. Explicit directional ops
 * (`lt|lte|gt|gte`) keep the proposed watch_once (level vs edge / recurring).
 */
export function resolveWatchOnceForMarketCondition(input: {
  condition: { type: string; op?: string } | null | undefined;
  proposedWatchOnce: boolean;
}): boolean {
  if (input.condition?.type !== "market_price") {
    return input.proposedWatchOnce;
  }
  const op = String(input.condition.op ?? "")
    .trim()
    .toLowerCase();
  if (op === "eq") {
    return true;
  }
  return input.proposedWatchOnce;
}

/** Ongoing open-domain monitors default to level (not one-shot). */
export function resolveWatchOnceForWebMonitor(input: {
  condition: { type: string } | null | undefined;
  proposedWatchOnce: boolean;
  watchOnceExplicit: boolean;
}): boolean {
  if (input.condition?.type !== "web_monitor") {
    return input.proposedWatchOnce;
  }
  if (input.watchOnceExplicit) {
    return input.proposedWatchOnce;
  }
  return false;
}

/** Minimal monitorState shell; Phase 2 may stamp sourcePlan on capture. */
export function emptyWebMonitorState(sourcePlan?: unknown): {
  version: 1;
  items: Record<string, never>;
  sourcePlan?: unknown;
} {
  return {
    version: 1,
    items: {},
    ...(sourcePlan != null ? { sourcePlan } : {}),
  };
}

/** A new / changed clock that repeats too often (refused). */
export function reminderRepeatsSubHourly(
  reminder: Pick<
    LlmReminderAction,
    "action" | "recurrence" | "everyUnit" | "everyCount" | "composeCondition"
  >,
): boolean {
  if (reminder.action === "remove") {
    return false;
  }
  // Google Routes bus_eta + AviationStack flight watches may poll every ≥1–2 minutes.
  const waiveSubHour =
    reminder.composeCondition?.type === "bus_eta" ||
    reminder.composeCondition?.type === "flight_eta" ||
    reminder.composeCondition?.type === "flight_changed";
  if (waiveSubHour) {
    if (reminder.recurrence) {
      if (
        reminder.recurrence.freq === "interval" &&
        reminder.recurrence.unit === "seconds"
      ) {
        return true;
      }
      if (
        reminder.recurrence.freq === "interval" &&
        reminder.recurrence.unit === "minutes"
      ) {
        return (reminder.recurrence.interval ?? 0) < 1;
      }
      return isSubHourlyRecurrence(reminder.recurrence);
    }
    if (reminder.everyUnit === "seconds") {
      return true;
    }
    if (reminder.everyUnit === "minutes") {
      return (reminder.everyCount ?? 0) < 1;
    }
    return false;
  }
  if (reminder.recurrence) {
    return isSubHourlyRecurrence(reminder.recurrence);
  }
  if (reminder.everyUnit === "seconds") {
    return true;
  }
  if (reminder.everyUnit === "minutes") {
    return (reminder.everyCount ?? 0) < MIN_REPEAT_INTERVAL_MINUTES;
  }
  return false;
}

function intervalOf(reminder: LlmReminderAction): ReminderInterval | null {
  if (reminder.weekdays && reminder.weekdays.length > 0) {
    return { count: 1, unit: "weekdays", weekdays: reminder.weekdays };
  }
  if (reminder.everyCount && reminder.everyUnit && reminder.everyUnit !== "weekdays") {
    return {
      count: reminder.everyCount,
      unit: reminder.everyUnit,
    };
  }
  return null;
}

/** Exact itemKey match only (tests / display). Never used to mutate on add. */
export function findMatchingActiveReminder<
  T extends { itemKey: string; itemLabel: string },
>(rows: T[], item: string): T | undefined {
  const key = itemKey(item);
  if (!key) {
    return undefined;
  }
  return rows.find((row) => row.itemKey === key);
}

/** Text-only / clock update with no new time → keep the saved fireAt, ping, and repeat. */
export function canReuseExistingReminderClock(
  reminder: Pick<
    LlmReminderAction,
    | "action"
    | "text"
    | "time"
    | "inSeconds"
    | "everyCount"
    | "everyUnit"
    | "weekdays"
    | "recurrence"
  >,
  hasExisting: boolean,
): boolean {
  if (!hasExisting) {
    return false;
  }
  if (reminder.action === "update") {
    return true;
  }
  const hasNewClock =
    Boolean(reminder.time.trim()) ||
    Boolean(reminder.inSeconds && reminder.inSeconds > 0) ||
    Boolean(reminder.everyCount && reminder.everyUnit) ||
    Boolean(reminder.weekdays && reminder.weekdays.length > 0) ||
    Boolean(reminder.recurrence);
  return Boolean(reminder.text.trim()) && !hasNewClock;
}

export function resolveReminderFireAt(
  dateText: string,
  timeText: string,
  now = new Date(),
  inSeconds?: number | null,
  interval?: ReminderInterval | null,
  timeZone?: string | null,
): Date | null {
  if (inSeconds && inSeconds > 0) {
    return new Date(now.getTime() + inSeconds * 1000);
  }

  const tz = normalizeIanaTimeZone(timeZone, JERUSALEM_TIME_ZONE);
  const localNow = zonedParts(now, tz);
  const relative = dateText.trim().toLowerCase();

  let year = localNow.year;
  let month = localNow.month;
  let day = localNow.day;
  if (relative === "") {
    if (!timeText.trim()) {
      return interval ? addReminderInterval(now, interval, tz) : null;
    }
  } else {
    const iso = relative.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (iso) {
      year = Number(iso[1]);
      month = Number(iso[2]);
      day = Number(iso[3]);
    }
  }

  const time = parseClock(timeText);
  if (!time) {
    return interval ? addReminderInterval(now, interval, tz) : null;
  }

  let fireAt = zonedWallTimeToDate(year, month, day, time.hour, time.minute, 0, tz);
  while (fireAt.getTime() <= now.getTime()) {
    fireAt = addZonedDays(fireAt, 1, tz);
  }
  if (interval?.weekdays?.length) {
    fireAt = nextWeekdayFireAt(fireAt, interval.weekdays, false, tz);
    while (fireAt.getTime() <= now.getTime()) {
      fireAt = nextWeekdayFireAt(fireAt, interval.weekdays, true, tz);
    }
  }
  return fireAt;
}

/**
 * First fire of a structured rule. Fields the rule leaves out (weekday, day of month,
 * month, time) come from the ACTION's date/time, then from the first fire itself.
 * Daily/weekly/monthly/yearly need a time; interval rules behave like every_count.
 */
export function resolveRecurringFireAt(
  rec: Recurrence,
  dateText: string,
  timeText: string,
  now = new Date(),
  inSeconds?: number | null,
  timeZone?: string | null,
): { fireAt: Date; recurrence: Recurrence } | null {
  const tz = normalizeIanaTimeZone(timeZone, JERUSALEM_TIME_ZONE);
  if (rec.freq === "interval") {
    const fireAt = resolveReminderFireAt(
      dateText,
      timeText || rec.time || "",
      now,
      inSeconds,
      {
        count: rec.interval,
        unit: rec.unit ?? "hours",
      },
      tz,
    );
    return fireAt && withinUntil(rec, fireAt, tz)
      ? { fireAt, recurrence: rec }
      : null;
  }
  const clock = rec.time ? parseClock(rec.time) : parseClock(timeText);
  if (!clock) {
    return null;
  }
  let shaped: Recurrence = {
    ...rec,
    time: `${String(clock.hour).padStart(2, "0")}:${String(clock.minute).padStart(2, "0")}`,
  };
  let from = now;
  let inclusive = false;
  const iso = dateText.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (iso) {
    const dayStart = zonedWallTimeToDate(
      Number(iso[1]),
      Number(iso[2]),
      Number(iso[3]),
      0,
      0,
      0,
      tz,
    );
    shaped = anchorRecurrence(shaped, dayStart, tz);
    if (dayStart.getTime() > now.getTime()) {
      from = dayStart;
      inclusive = true;
    }
  }
  const fireAt = firstOccurrence(shaped, from, inclusive, tz);
  if (!withinUntil(shaped, fireAt, tz)) {
    return null;
  }
  return { fireAt, recurrence: anchorRecurrence(shaped, fireAt, tz) };
}

const SNAPSHOT_OCCURRENCES = 6;
const SNAPSHOT_HORIZON_DAYS = 62;
/** Cap when expanding a repeating clock for an explicit dump date window. */
const RANGE_OCCURRENCE_LIMIT = 400;

/** The rule a stored clock follows: `recurrence` JSON, else the legacy `repeat` token. */
export function storedReminderRule(row: {
  fireAt: Date;
  repeat: string;
  recurrence?: unknown;
}): Recurrence | null {
  const rule = parseRecurrence(row.recurrence);
  if (rule) {
    return rule;
  }
  const interval = typeof row.repeat === "string" ? parseStoredRepeat(row.repeat) : null;
  return interval && row.fireAt instanceof Date
    ? anchorRecurrence(recurrenceFromInterval(interval), row.fireAt)
    : null;
}

export type ReminderOccurrenceRange = {
  from?: string | null;
  to?: string | null;
};

function reminderDay(value: Date): string {
  return formatJerusalemDateTime(value).slice(0, 10);
}

/**
 * Repeating-clock fires whose calendar day lands in [from, to]. Walks forward from
 * the clock's next fireAt so every-N parity stays correct beyond the short snapshot horizon.
 */
export function reminderOccurrencesInRange(
  row: {
    fireAt: Date;
    repeat: string;
    recurrence?: unknown;
    occurrencesFired?: number;
  },
  fromYmd: string,
  toYmd: string,
): string[] {
  const rule = storedReminderRule(row);
  if (!rule) {
    return [];
  }
  const from = fromYmd.trim().slice(0, 10);
  const to = toYmd.trim().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to) || from > to) {
    return [];
  }
  const fired = typeof row.occurrencesFired === "number" ? row.occurrencesFired : 0;
  const horizon = jerusalemWallTimeToDate(
    Number(to.slice(0, 4)),
    Number(to.slice(5, 7)),
    Number(to.slice(8, 10)),
    23,
    59,
  );
  let first = row.fireAt;
  for (
    let guard = 0;
    reminderDay(first) < from && first.getTime() < horizon.getTime() && guard < 10000;
    guard += 1
  ) {
    first = nextOccurrence(rule, first);
  }
  if (reminderDay(first) > to || !withinUntil(rule, first)) {
    return [];
  }
  return listOccurrences(rule, {
    first,
    limit: RANGE_OCCURRENCE_LIMIT,
    horizon,
    firedCount: fired,
  })
    .filter((value) => {
      const day = reminderDay(value);
      return day >= from && day <= to;
    })
    .map((value) => formatJerusalemDateTime(value));
}

/**
 * Facts for a repeating clock: product-Hebrew rule text and the next concrete fires
 * (bounded by until/count), so the model answers per date without weekday math.
 * When `occurrenceRange` is set (day-agenda dump), expand through that window instead
 * of the short every-turn horizon.
 */
export function reminderRuleSnapshot(
  row: {
    fireAt: Date;
    repeat: string;
    recurrence?: unknown;
    occurrencesFired?: number;
  },
  occurrenceRange?: ReminderOccurrenceRange | null,
): {
  recurrence_text?: string;
  next_occurrences?: string[];
  remaining_times?: number;
  exceptions?: string[];
  exception_entries?: RecurrenceException[];
} {
  const rule = storedReminderRule(row);
  if (!rule) {
    return {};
  }
  const fired = typeof row.occurrencesFired === "number" ? row.occurrencesFired : 0;
  const from = occurrenceRange?.from?.trim().slice(0, 10) || "";
  const to = occurrenceRange?.to?.trim().slice(0, 10) || "";
  const occurrences =
    from || to
      ? reminderOccurrencesInRange(row, from || to, to || from)
      : listOccurrences(rule, {
          first: row.fireAt,
          limit: SNAPSHOT_OCCURRENCES,
          horizon: addJerusalemDays(row.fireAt, SNAPSHOT_HORIZON_DAYS),
          firedCount: fired,
        }).map((value) => formatJerusalemDateTime(value));
  const today = formatJerusalemDateTime(new Date()).slice(0, 10);
  const pruned = pruneRecurrenceExceptions(rule, today);
  const exceptions = formatRecurrenceExceptionsHe(pruned);
  const exceptionEntries = recurrenceExceptionEntries(rule, today);
  return {
    recurrence_text: formatRecurrenceHe(rule),
    next_occurrences: occurrences,
    ...(rule.count ? { remaining_times: Math.max(0, rule.count - fired) } : {}),
    ...(exceptions.length ? { exceptions } : {}),
    ...(exceptionEntries.length ? { exception_entries: exceptionEntries } : {}),
  };
}

function parseClock(value: string): { hour: number; minute: number } | null {
  const match = value.trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!match) {
    return null;
  }
  const hour = Number(match[1]);
  const minute = Number(match[2] ?? "0");
  if (hour > 23 || minute > 59) {
    return null;
  }
  return { hour, minute };
}

function itemKey(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, " ").slice(0, 255);
}

export function formatJerusalemClock(value: Date): string {
  return formatJerusalemDateTime(value).slice(-5);
}

export function applyTimeToTaskLabel(label: string, time: string): string {
  const trimmed = label.trim();
  if (!trimmed) {
    return `ב־${time}`;
  }
  if (/\d{1,2}:\d{2}/.test(trimmed)) {
    return trimmed.replace(/\d{1,2}:\d{2}/, time);
  }
  return `${trimmed} ב־${time}`;
}

/** Normalize HH:mm for appointment≠ping compares (pad hour). */
function normalizeTaskClockHm(raw: unknown): string {
  if (typeof raw !== "string") {
    return "";
  }
  const match = raw.trim().match(/^(\d{1,2}):(\d{2})/);
  if (!match) {
    return raw.trim();
  }
  return `${match[1].padStart(2, "0")}:${match[2]}`;
}

/**
 * Keep digital-worker להזכיר chore time in sync with the linked clock — except when
 * the item already has a distinct שעה לביצוע (appointment ≠ ping). Then leave
 * תאריך/שעה לביצוע and the title clock alone; only mirror recurrence meta.
 *
 * Reminder → speaker-task invariant: never resolve/update by reminderId.
 * Only an explicit, live workerItemId owned by a digital employee (`Employees.kind`)
 * is synced; missing id or a human-owned row → safe no-op.
 * Task → Reminder sync stays in shiftLinkedClocksForTaskMove / shiftWorkerTaskDate.
 */
export async function syncLinkedWorkerTaskClock(input: {
  reminderId: string;
  workerItemId?: string | null;
  fireAt: Date;
  /** The clock's rule; copied onto the worker task when present. */
  rule?: Recurrence | null;
  /** When set (e.g. overdue RESCHEDULE tx), all reads/writes use this client. */
  db?: Prisma.TransactionClient;
}): Promise<void> {
  const db = input.db ?? prisma;
  const workerItemId =
    typeof input.workerItemId === "string" ? input.workerItemId.trim() : "";
  if (
    !workerItemId ||
    !db.employeeListItem?.findUnique ||
    !db.employeeListItem?.update
  ) {
    return;
  }
  try {
    const item = await db.employeeListItem.findUnique({
      where: { id: workerItemId },
      include: {
        list: { select: { employee: { select: { kind: true } } } },
      },
    });
    if (!item || item.deletedAt) {
      return;
    }
    // Established identity: digital-worker books only (never human speaker tasks).
    if (item.list?.employee?.kind !== "digital") {
      return;
    }
    const pingTime = formatJerusalemClock(input.fireAt);
    const data =
      item.data && typeof item.data === "object" && !Array.isArray(item.data)
        ? { ...(item.data as Record<string, unknown>) }
        : {};
    const existingChore = normalizeTaskClockHm(data["שעה לביצוע"]);
    const preserveChore =
      Boolean(existingChore) && existingChore !== normalizeTaskClockHm(pingTime);
    const currentName =
      typeof data["שם משימה"] === "string" && data["שם משימה"].trim()
        ? data["שם משימה"].trim()
        : item.itemKey;
    const nextName = preserveChore
      ? currentName
      : applyTimeToTaskLabel(currentName, pingTime);
    const ruled =
      input.rule === undefined
        ? data
        : applyClockRuleToTask(data, input.rule, new Date(), input.fireAt);
    await db.employeeListItem.update({
      where: { id: item.id },
      data: {
        data: {
          ...ruled,
          "שם משימה": nextName,
          ...(preserveChore ? {} : { "שעה לביצוע": pingTime }),
        } as Prisma.InputJsonValue,
        ...(itemKey(nextName) !== item.itemKey
          ? { itemKey: itemKey(nextName) }
          : {}),
      },
    });
  } catch (error) {
    if (!isMissingTableError(error)) {
      throw error;
    }
  }
}

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Records the humans a worker task's clock pings in its visible_to, so each
 * recipient is involved in it (sees it in WORKER_SAVED_DATA and may act on it).
 * The task stays the worker's own — never scope=shared, which would put it into
 * people's EMPLOYEE_SAVED_DATA. Phone and contact destinations are skipped.
 * A human ping recipient is included whether or not they are a guest.
 */
export async function shareWorkerTaskWithPingRecipients(input: {
  workerItemId?: string | null;
  ownerId?: string | null;
  pingIds: unknown;
}): Promise<void> {
  const workerItemId = input.workerItemId?.trim();
  if (
    !workerItemId ||
    !prisma.employee?.findMany ||
    !prisma.employeeListItem?.findUnique ||
    !prisma.employeeListItem?.update
  ) {
    return;
  }
  const pingIds = Array.isArray(input.pingIds)
    ? input.pingIds
        .map(String)
        .filter((id) => UUID_PATTERN.test(id) && id !== input.ownerId)
    : [];
  if (pingIds.length === 0) {
    return;
  }
  try {
    const recipients = await prisma.employee.findMany({
      where: { id: { in: pingIds }, kind: "human" },
      select: { id: true },
    });
    if (recipients.length === 0) {
      return;
    }
    const item = await prisma.employeeListItem.findUnique({
      where: { id: workerItemId },
    });
    if (!item || item.deletedAt) {
      return;
    }
    const current = Array.isArray(item.visibleTo)
      ? item.visibleTo.filter((id): id is string => typeof id === "string" && Boolean(id))
      : [];
    const visibleTo = [
      ...new Set(
        [
          item.addedById,
          input.ownerId,
          ...current,
          ...recipients.map((employee) => employee.id),
        ].filter((id): id is string => Boolean(id)),
      ),
    ];
    if (
      visibleTo.length === current.length &&
      visibleTo.every((id) => current.includes(id))
    ) {
      return;
    }
    await prisma.employeeListItem.update({
      where: { id: item.id },
      data: { visibleTo },
    });
  } catch (error) {
    if (!isMissingTableError(error)) {
      throw error;
    }
  }
}

export function reminderLabelsMatch(stored: string, wanted: string): boolean {
  const left = itemKey(stored);
  const right = itemKey(wanted);
  if (!left || !right || right.length < 2) {
    return left === right;
  }
  return left === right || left.includes(right) || right.includes(left);
}

export interface WorkerTaskRef {
  id: string;
  itemKey: string;
}

export function pairWorkerItemsToReminders(
  reminders: Array<{ id: string; itemKey: string; itemLabel: string }>,
  workerItems: WorkerTaskRef[],
): Array<{ reminderId: string; workerItemId: string }> {
  if (reminders.length === 0 || workerItems.length === 0) {
    return [];
  }
  if (reminders.length === 1 && workerItems.length === 1) {
    return [
      { reminderId: reminders[0].id, workerItemId: workerItems[0].id },
    ];
  }
  // Multi: exact itemKey equality only — never fuzzy label contains.
  const used = new Set<string>();
  const pairs: Array<{ reminderId: string; workerItemId: string }> = [];
  for (const reminder of reminders) {
    const want = itemKey(reminder.itemKey);
    const match = workerItems.find(
      (item) => !used.has(item.id) && itemKey(item.itemKey) === want,
    );
    if (!match) {
      continue;
    }
    used.add(match.id);
    pairs.push({ reminderId: reminder.id, workerItemId: match.id });
  }
  return pairs;
}

export async function linkRemindersToWorkerTasks(
  reminders: Array<{ id: string; itemKey: string; itemLabel: string }>,
  workerItems: WorkerTaskRef[],
): Promise<void> {
  if (!prisma.employeeListItem?.update || !prisma.reminder?.update) {
    return;
  }
  for (const pair of pairWorkerItemsToReminders(reminders, workerItems)) {
    try {
      const task = await prisma.employeeListItem.update({
        where: { id: pair.workerItemId },
        data: { reminderId: pair.reminderId },
      });
      const clock = await prisma.reminder.update({
        where: { id: pair.reminderId },
        data: { workerItemId: pair.workerItemId },
      });
      const rule = clock && task ? storedReminderRule(clock) : null;
      if (rule && task?.data && typeof task.data === "object") {
        await prisma.employeeListItem.update({
          where: { id: pair.workerItemId },
          data: {
            data: applyClockRuleToTask(
              task.data as Record<string, unknown>,
              rule,
              new Date(),
              clock.fireAt instanceof Date ? clock.fireAt : undefined,
            ) as Prisma.InputJsonValue,
          },
        });
      }
      if (clock) {
        await shareWorkerTaskWithPingRecipients({
          workerItemId: pair.workerItemId,
          ownerId: clock.ownerId,
          pingIds: clock.pingIds,
        });
      }
    } catch (error) {
      if (!isMissingTableError(error)) {
        throw error;
      }
    }
  }
}

export interface LinkedItemRef {
  id: string;
  itemKey: string;
  itemLabel: string;
}

/**
 * Soft-link candidates: same-turn mutations first, then live rows by id.
 * Exact itemKey pairing happens later — never fuzzy label.
 */
export function unionSoftLinkItemCandidates(
  sameTurn: LinkedItemRef[],
  live: LinkedItemRef[],
): LinkedItemRef[] {
  const byId = new Map<string, LinkedItemRef>();
  for (const row of live) {
    byId.set(row.id, row);
  }
  for (const row of sameTurn) {
    byId.set(row.id, row);
  }
  return [...byId.values()];
}

/**
 * Same-turn human list rows eligible for soft-linking new clocks.
 * Includes add and update (exact itemKey later). Never live inventory.
 */
export function itemsFromListMutationsForSoftLink(
  rows: Array<{
    action: string;
    listShell?: boolean;
    itemId?: string | null;
    itemKey?: string;
    itemLabel?: string;
    employeeId: string;
  }>,
  humanIds: ReadonlySet<string> | Iterable<string>,
): LinkedItemRef[] {
  const humans =
    humanIds instanceof Set ? humanIds : new Set(humanIds);
  return rows
    .filter(
      (row) =>
        (row.action === "add" || row.action === "update") &&
        !row.listShell &&
        Boolean(row.itemId) &&
        humans.has(row.employeeId),
    )
    .map((row) => ({
      id: row.itemId as string,
      itemKey: row.itemKey ?? "",
      itemLabel: row.itemLabel ?? "",
    }));
}

/**
 * Same-turn speaker/shared items ↔ clocks from that turn.
 * Exact itemKey equality only (no fuzzy label). No lone-pair shortcut — a turn
 * can add an unrelated item next to a reminder.
 */
export function pairLinkedItemsToReminders(
  reminders: Array<{ id: string; itemKey: string; itemLabel: string }>,
  items: LinkedItemRef[],
): Array<{ reminderId: string; itemId: string }> {
  const pairs: Array<{ reminderId: string; itemId: string }> = [];
  const usedClocks = new Set<string>();
  for (const item of items) {
    const want = itemKey(item.itemKey) || itemKey(item.itemLabel);
    if (!want) {
      continue;
    }
    const match = reminders.find(
      (reminder) =>
        !usedClocks.has(reminder.id) && itemKey(reminder.itemKey) === want,
    );
    if (match) {
      usedClocks.add(match.id);
      pairs.push({ reminderId: match.id, itemId: item.id });
    }
  }
  return pairs;
}

/**
 * Exact-key soft-link: INSERT join only. Never steals a reminder already linked
 * to another item; never clears other clocks on the item. Link failure is
 * silent (clock stays saved). Legacy linked_reminder_id is not written.
 */
export async function linkRemindersToItems(
  reminders: Array<{ id: string; itemKey: string; itemLabel: string }>,
  items: LinkedItemRef[],
  options?: { exactKeyEnabled?: boolean },
): Promise<void> {
  const exactKeyOn =
    options?.exactKeyEnabled ?? isExactKeySoftLinkEnabled();
  if (!exactKeyOn) {
    return;
  }
  if (
    reminders.length === 0 ||
    items.length === 0 ||
    !prisma.employeeListItemReminderLink?.create
  ) {
    return;
  }
  for (const pair of pairLinkedItemsToReminders(reminders, items)) {
    await insertItemReminderLink({
      listItemId: pair.itemId,
      reminderId: pair.reminderId,
    });
  }
}

const LINK_UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: string }).code === "P2002"
  );
}

/** Insert one join row; skip on missing table/record, unique clash, or other soft failures. */
async function insertItemReminderLink(input: {
  listItemId: string;
  reminderId: string;
}): Promise<boolean> {
  if (!prisma.employeeListItemReminderLink?.create) {
    return false;
  }
  try {
    // Skip when this reminder is already linked to a different item (no steal).
    const existing = prisma.employeeListItemReminderLink.findUnique
      ? await prisma.employeeListItemReminderLink.findUnique({
          where: { reminderId: input.reminderId },
          select: { listItemId: true },
        })
      : null;
    if (existing && existing.listItemId !== input.listItemId) {
      return false;
    }
    if (existing && existing.listItemId === input.listItemId) {
      return true;
    }
    await prisma.employeeListItemReminderLink.create({
      data: {
        listItemId: input.listItemId,
        reminderId: input.reminderId,
      },
    });
    return true;
  } catch (error) {
    if (
      isMissingTableError(error) ||
      isMissingRecord(error) ||
      isUniqueViolation(error)
    ) {
      return false;
    }
    // Never fail the reminder save path for link issues.
    return false;
  }
}

/**
 * Explicit ACTION item_id → join after clocks are saved.
 * Links only when that exact item row exists, is live tasks|shopping on this
 * account, and the actor may access it. Failures skip the link only.
 */
export async function linkRemindersByItemId(input: {
  userId: string;
  actorId: string;
  saved: Array<{ id: string; requestedItemId?: string }>;
}): Promise<void> {
  if (!prisma.employeeListItem?.findFirst) {
    return;
  }
  let actorKind: { kind: string; isOwner: boolean } | null | undefined;
  for (const clock of input.saved) {
    const itemId = (clock.requestedItemId ?? "").trim();
    if (!LINK_UUID_RE.test(itemId) || !LINK_UUID_RE.test(clock.id)) {
      continue;
    }
    try {
      const reminder = prisma.reminder?.findFirst
        ? await prisma.reminder.findFirst({
            where: { id: clock.id, userId: input.userId },
            select: { id: true },
          })
        : null;
      if (!reminder) {
        continue;
      }
      const item = await prisma.employeeListItem.findFirst({
        where: {
          id: itemId,
          deletedAt: null,
          list: {
            deletedAt: null,
            listType: { in: ["shopping", "tasks"] },
            employee: { userId: input.userId, kind: "human" },
          },
        },
        select: {
          id: true,
          addedById: true,
          visibleTo: true,
          list: { select: { employeeId: true } },
        },
      });
      if (!item) {
        continue;
      }
      const ownerId = item.list.employeeId;
      const visible = Array.isArray(item.visibleTo)
        ? item.visibleTo.map(String)
        : [];
      let allowed =
        input.actorId === ownerId ||
        item.addedById === input.actorId ||
        visible.includes(input.actorId);
      if (!allowed) {
        if (actorKind === undefined) {
          actorKind = prisma.employee?.findUnique
            ? await prisma.employee.findUnique({
                where: { id: input.actorId },
                select: { kind: true, isOwner: true },
              })
            : null;
        }
        allowed =
          actorKind?.kind === "digital" || actorKind?.isOwner === true;
      }
      if (!allowed) {
        continue;
      }
      await insertItemReminderLink({
        listItemId: item.id,
        reminderId: clock.id,
      });
    } catch {
      // Skip link only — reminder already persisted.
    }
  }
}

export type NestedRemindPackage = {
  itemId: string;
  /** Human list owner (speaker book) — becomes Reminders.ownerId. */
  ownerEmployeeId: string;
  listType: string;
  itemLabel: string;
  reminds: Record<string, unknown>[];
  nestedCompensate?:
    | { kind: "soft_delete_item" }
    | {
        kind: "restore_data";
        data: unknown;
        itemKey: string;
        urgency: string | null;
      };
};

/** Saved clock row returned from nested / atomic create paths. */
export type NestedSavedClock = {
  id: string;
  item: string;
  itemKey: string;
  itemLabel: string;
  fireAt: string;
  ping?: string;
  requestedItemId?: string;
  /** Fingerprint of the clock actually persisted (for same-turn dual-path dedup). */
  fingerprint?: string;
};

/**
 * NEW task + nested remind(s): one Prisma interactive transaction.
 * Creates list item, every clock, and every join — or rolls all back.
 * No soft-delete / restore compensation on this path.
 */
export async function createItemWithNestedRemindersAtomic(input: {
  userId: string;
  actorId: string;
  ownerEmployeeId: string;
  listId: string;
  listType: "shopping" | "tasks";
  itemKey: string;
  itemLabel: string;
  itemCreateData: {
    id?: string;
    data: Prisma.InputJsonValue;
    scope: string;
    addedById: string;
    visibleTo: string[];
    urgency?: string;
  };
  reminds: Record<string, unknown>[];
  employees: PublicEmployee[];
  contacts?: SpeakerContact[];
}): Promise<{ itemId: string; saved: NestedSavedClock[] }> {
  if (!prisma.$transaction) {
    throw new Error("nested_remind_txn_unavailable");
  }
  if (input.reminds.length === 0) {
    throw new Error("nested_remind_empty");
  }
  const contacts = input.contacts ?? [];

  return prisma.$transaction(async (tx) => {
    if (!tx.employeeListItem?.create || !tx.reminder?.create) {
      throw new Error("nested_remind_txn_unavailable");
    }
    const created = await tx.employeeListItem.create({
      data: {
        ...(input.itemCreateData.id ? { id: input.itemCreateData.id } : {}),
        listId: input.listId,
        itemKey: input.itemKey,
        data: input.itemCreateData.data,
        scope: input.itemCreateData.scope,
        addedById: input.itemCreateData.addedById,
        visibleTo: input.itemCreateData.visibleTo,
        ...(input.itemCreateData.urgency
          ? { urgency: input.itemCreateData.urgency }
          : {}),
      },
    });

    const saved: NestedSavedClock[] = [];
    for (const raw of input.reminds) {
      const reminder = reminderActionFromNestedRemind(raw, {
        itemLabel: input.itemLabel,
        listType: input.listType,
        itemId: created.id,
      });
      if (!reminder) {
        throw new Error("nested_remind_parse_failed");
      }
      const interval =
        reminder.everyCount && reminder.everyUnit
          ? {
              count: reminder.everyCount,
              unit: reminder.everyUnit,
              weekdays: reminder.weekdays,
            }
          : null;
      const recurring = reminder.recurrence
        ? resolveRecurringFireAt(
            reminder.recurrence,
            reminder.date,
            reminder.time,
            new Date(),
            reminder.inSeconds,
          )
        : null;
      const fireAt = reminder.recurrence
        ? (recurring?.fireAt ?? null)
        : resolveReminderFireAt(
            reminder.date,
            reminder.time,
            new Date(),
            reminder.inSeconds,
            interval as ReminderInterval | null,
          );
      if (!fireAt) {
        throw new Error("nested_remind_no_time");
      }
      const pingIds = resolveReminderPingDestinations(
        reminder,
        input.employees,
        nestedReminderPingFallback(input.ownerEmployeeId, input.actorId),
        contacts,
      );
      // Assign book + empty ping: do not invent asker (or anyone) as recipient.
      if (pingIds.length === 0) {
        throw new Error("nested_remind_no_phone");
      }
      const key = reminder.item.trim().slice(0, 255) || "reminder";
      const pingFields = sanitizeReminderPingFields({
        item: reminder.item.trim().slice(0, 255) || key,
        text: reminder.text || "",
      });
      const label =
        (pingFields.item || pingFields.text || key).slice(0, 255) || key;
      const ruleFields =
        recurring?.recurrence
          ? {
              recurrence: serializeRecurrence(
                recurring.recurrence,
              ) as Prisma.InputJsonValue,
              repeat: legacyRepeatFor(recurring.recurrence),
            }
          : reminder.recurrence === null
            ? { recurrence: Prisma.DbNull, repeat: "once" }
            : { repeat: reminder.repeat || "once" };

      const row = await tx.reminder.create({
        data: {
          userId: input.userId,
          ownerId: input.ownerEmployeeId,
          actorId: input.actorId,
          itemKey: key,
          itemLabel: label,
          listType: reminder.listType,
          fireAt,
          ...ruleFields,
          pingIds,
          aboutIds: [],
          messageText: pingFields.text,
          composeAtFire: Boolean(reminder.compose),
          composeSource: reminder.composeSource || "",
          composeLookbackHours: reminder.composeLookbackHours || 0,
          composePlace: reminder.composePlace || "",
        },
      });
      if (!tx.employeeListItemReminderLink?.create) {
        throw new Error("nested_remind_join_unavailable");
      }
      // Eval-only: force join FK failure after reminder.create to prove txn rollback.
      const failAfter = String(
        process.env.WORKEE_TEST_NESTED_FAIL_AFTER ?? "",
      ).trim();
      if (failAfter === "reminder") {
        throw new Error("nested_remind_forced_reminder_fail");
      }
      const joinItemId =
        failAfter === "join"
          ? "00000000-0000-4000-8000-000000000000"
          : created.id;
      await tx.employeeListItemReminderLink.create({
        data: {
          listItemId: joinItemId,
          reminderId: row.id,
        },
      });
      // F of the clock just written — chat dual-path dedup must use this, not a re-parse.
      const hasExplicitTime = Boolean(String(reminder.time ?? "").trim());
      const pingKeys = [...pingIds].map(String).sort();
      const fingerprint =
        fingerprintFromReminderAction({
          itemId: created.id,
          reminder,
          fireAt,
          hasExplicitTime,
          pingKeys,
        }) ?? undefined;
      saved.push({
        id: row.id,
        item: reminder.item.trim(),
        itemKey: key,
        itemLabel: label,
        fireAt: formatJerusalemDateTime(fireAt),
        ping: pingIds
          .map((id) => formatPingLabel(id, input.employees))
          .join(","),
        requestedItemId: created.id,
        ...(fingerprint ? { fingerprint } : {}),
      });
    }
    return { itemId: created.id, saved };
  }).then((result) => {
    for (const clock of result.saved) {
      const parsed = clock.fireAt.match(
        /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2})$/,
      );
      if (parsed) {
        scheduleSoon(
          jerusalemWallTimeToDate(
            Number(parsed[1]),
            Number(parsed[2]),
            Number(parsed[3]),
            Number(parsed[4]),
            Number(parsed[5]),
          ),
        );
      }
    }
    return result;
  });
}

export type NestedRemindApplyResult = {
  saved: Array<{
    id: string;
    item: string;
    itemKey: string;
    itemLabel: string;
    fireAt: string;
    ping?: string;
    requestedItemId?: string;
  }>;
  skipped: Array<{ item: string; reason: string; dest?: string }>;
  failedItemIds: string[];
  nestedItemIds: string[];
  fingerprintsByReminderId: Map<string, string>;
};

async function loadActiveFingerprintsForItem(
  itemId: string,
  userId: string,
): Promise<ExistingLinkedClock[]> {
  if (!prisma.employeeListItemReminderLink?.findMany || !prisma.reminder?.findMany) {
    return [];
  }
  try {
    const links = await prisma.employeeListItemReminderLink.findMany({
      where: { listItemId: itemId },
      select: { reminderId: true, listItemId: true },
    });
    if (links.length === 0) {
      return [];
    }
    const clocks = await prisma.reminder.findMany({
      where: {
        userId,
        id: { in: links.map((row) => row.reminderId) },
        status: "active",
      },
    });
    const out: ExistingLinkedClock[] = [];
    for (const clock of clocks) {
      const link = links.find((row) => row.reminderId === clock.id);
      if (!link) {
        continue;
      }
      const rule = storedReminderRule(clock);
      const hasExplicitTime = Boolean(
        formatJerusalemDateTime(clock.fireAt).slice(11).match(/^\d{2}:\d{2}$/),
      );
      // Rebuild F from stored row (Jerusalem fire + rule + text/compose).
      const synthetic: LlmReminderAction = {
        action: "add",
        item: clock.itemLabel,
        listType: (clock.listType as LlmListType) || "tasks",
        date: formatJerusalemDateTime(clock.fireAt).slice(0, 10),
        time: formatJerusalemDateTime(clock.fireAt).slice(11, 16),
        repeat: "once",
        ping: [],
        targets: [],
        text: typeof clock.messageText === "string" ? clock.messageText : "",
        inSeconds: null,
        everyCount: null,
        everyUnit: null,
        weekdays: null,
        ...(rule ? { recurrence: rule } : {}),
        confirmed: false,
        compose: Boolean(clock.composeAtFire),
        composeSource:
          (typeof clock.composeSource === "string"
            ? clock.composeSource
            : "") as LlmReminderAction["composeSource"],
        composeLookbackHours: 0,
        composePlace:
          typeof clock.composePlace === "string" ? clock.composePlace : "",
        reminderId: clock.id,
        itemId: link.listItemId,
      };
      const fp = fingerprintFromReminderAction({
        itemId: link.listItemId,
        reminder: synthetic,
        fireAt: clock.fireAt,
        hasExplicitTime,
        pingKeys: Array.isArray(clock.pingIds)
          ? clock.pingIds.map(String)
          : [],
      });
      if (!fp) {
        continue;
      }
      out.push({
        reminderId: clock.id,
        itemId: link.listItemId,
        status: "active",
        fingerprint: fp,
      });
    }
    return out;
  } catch (error) {
    if (isMissingTableError(error)) {
      return [];
    }
    throw error;
  }
}

async function compensateNestedPackageFailure(input: {
  itemId: string;
  nestedCompensate?: NestedRemindPackage["nestedCompensate"];
}): Promise<void> {
  if (!input.nestedCompensate || !prisma.employeeListItem?.update) {
    return;
  }
  try {
    if (input.nestedCompensate.kind === "soft_delete_item") {
      await prisma.employeeListItem.update({
        where: { id: input.itemId },
        data: { deletedAt: new Date(), reminderId: null },
      });
      return;
    }
    await prisma.employeeListItem.update({
      where: { id: input.itemId },
      data: {
        data: input.nestedCompensate.data as Prisma.InputJsonValue,
        itemKey: input.nestedCompensate.itemKey,
        ...(input.nestedCompensate.urgency != null
          ? { urgency: input.nestedCompensate.urgency }
          : {}),
      },
    });
  } catch {
    // Best-effort compensate; caller already reported miss.
  }
}

/**
 * Phase 1 nested remind: for each list mutation with pendingReminds, create
 * clock(s)+join atomically (interactive transaction). On failure, compensate
 * the list row (soft-delete add / restore update snapshot). Never reports
 * partial success for that item package.
 */
export async function applyNestedReminderPackages(input: {
  userId: string;
  actor: PublicEmployee;
  employees: PublicEmployee[];
  contacts?: SpeakerContact[];
  packages: NestedRemindPackage[];
  /** F3/F16: stamp foreign nested clocks when Gate/V authorized this turn. */
  foreignClockAuthorized?: boolean;
  highRiskAuthorized?: boolean;
}): Promise<NestedRemindApplyResult> {
  const saved: NestedRemindApplyResult["saved"] = [];
  const skipped: NestedRemindApplyResult["skipped"] = [];
  const failedItemIds: string[] = [];
  const nestedItemIds: string[] = [];
  const fingerprintsByReminderId = new Map<string, string>();
  const contacts = input.contacts ?? [];

  for (const pack of input.packages) {
    if (
      pack.reminds.length === 0 ||
      (pack.listType !== "shopping" && pack.listType !== "tasks")
    ) {
      continue;
    }
    nestedItemIds.push(pack.itemId);
    const actions: LlmReminderAction[] = [];
    for (const raw of pack.reminds) {
      const action = reminderActionFromNestedRemind(raw, {
        itemLabel: pack.itemLabel,
        listType: pack.listType as LlmListType,
        itemId: pack.itemId,
      });
      if (action) {
        actions.push(action);
      }
    }
    if (actions.length === 0) {
      failedItemIds.push(pack.itemId);
      await compensateNestedPackageFailure(pack);
      continue;
    }

    try {
      const existingFp = await loadActiveFingerprintsForItem(
        pack.itemId,
        input.userId,
      );
      const packageSaved: NestedRemindApplyResult["saved"] = [];

      if (!prisma.$transaction || !prisma.reminder?.create) {
        throw new Error("nested_remind_txn_unavailable");
      }

      await prisma.$transaction(async (tx) => {
        for (const reminder of actions) {
          const interval =
            reminder.everyCount && reminder.everyUnit
              ? {
                  count: reminder.everyCount,
                  unit: reminder.everyUnit,
                  weekdays: reminder.weekdays,
                }
              : null;
          const recurring = reminder.recurrence
            ? resolveRecurringFireAt(
                reminder.recurrence,
                reminder.date,
                reminder.time,
                new Date(),
                reminder.inSeconds,
              )
            : null;
          const fireAt = reminder.recurrence
            ? (recurring?.fireAt ?? null)
            : resolveReminderFireAt(
                reminder.date,
                reminder.time,
                new Date(),
                reminder.inSeconds,
                interval as ReminderInterval | null,
              );
          if (!fireAt) {
            throw new Error("nested_remind_no_time");
          }
          const hasExplicitTime = Boolean(String(reminder.time ?? "").trim());
          const ownerEmployeeId = pack.ownerEmployeeId || input.actor.id;
          const pingIds = resolveReminderPingDestinations(
            reminder,
            input.employees,
            nestedReminderPingFallback(ownerEmployeeId, input.actor.id),
            contacts,
          );
          // Assign book + empty ping: refuse create/reuse (no asker invent).
          if (pingIds.length === 0) {
            throw new Error("nested_remind_no_phone");
          }
          // F uses resolved ping ids (stable across retry / DB reload).
          const pingKeys = [...pingIds].map(String).sort();
          const fp = fingerprintFromReminderAction({
            itemId: pack.itemId,
            reminder,
            fireAt,
            hasExplicitTime,
            pingKeys,
          });
          const decision = decideCreateOrReuseClock({
            itemId: pack.itemId,
            fingerprint: fp,
            existing: existingFp,
          });
          if (decision.action === "miss") {
            throw new Error("nested_remind_unresolved");
          }
          if (decision.action === "reuse") {
            const joinOwner = tx.employeeListItemReminderLink?.findUnique
              ? await tx.employeeListItemReminderLink.findUnique({
                  where: { reminderId: decision.reminderId },
                  select: { listItemId: true },
                })
              : null;
            const steal = decideReuseWithoutSteal({
              targetItemId: pack.itemId,
              reminderId: decision.reminderId,
              joinOwnerItemId: joinOwner?.listItemId ?? null,
            });
            if (steal === "refuse_steal") {
              throw new Error("nested_remind_steal_refused");
            }
            if (steal === "link_orphan" && tx.employeeListItemReminderLink?.create) {
              await tx.employeeListItemReminderLink.create({
                data: {
                  listItemId: pack.itemId,
                  reminderId: decision.reminderId,
                },
              });
            }
            if (fp) {
              fingerprintsByReminderId.set(decision.reminderId, fp);
            }
            {
              const reused = sanitizeReminderPingFields({
                item: reminder.item.trim().slice(0, 255),
                text: reminder.text || "",
              });
              const reusedLabel =
                (reused.item || reused.text || reminder.item.trim()).slice(
                  0,
                  255,
                ) || reminder.item.trim();
              packageSaved.push({
                id: decision.reminderId,
                item: reusedLabel,
                itemKey: reminder.item.trim().slice(0, 255),
                itemLabel: reusedLabel,
                fireAt: formatJerusalemDateTime(fireAt),
                ping: pingIds
                  .map((id) => formatPingLabel(id, input.employees))
                  .join(","),
                requestedItemId: pack.itemId,
              });
            }
            continue;
          }

          const key = reminder.item.trim().slice(0, 255) || "reminder";
          const pingFields = sanitizeReminderPingFields({
            item: reminder.item.trim().slice(0, 255) || key,
            text: reminder.text || "",
          });
          const label =
            (pingFields.item || pingFields.text || key).slice(0, 255) || key;
          const ruleFields =
            recurring?.recurrence
              ? {
                  recurrence: serializeRecurrence(recurring.recurrence) as Prisma.InputJsonValue,
                  repeat: legacyRepeatFor(recurring.recurrence),
                }
              : reminder.recurrence === null
                ? { recurrence: Prisma.DbNull, repeat: "once" }
                : { repeat: reminder.repeat || "once" };
          const nestedForeign = isHumanActorForeignPingClock({
            actorId: input.actor.id,
            pingIds,
            employees: input.employees,
          });
          const nestedAuth =
            Boolean(input.highRiskAuthorized) ||
            Boolean(input.foreignClockAuthorized);
          const row = await tx.reminder.create({
            data: {
              userId: input.userId,
              ownerId: ownerEmployeeId,
              actorId: input.actor.id,
              itemKey: key,
              itemLabel: label,
              listType: reminder.listType,
              fireAt,
              ...ruleFields,
              pingIds,
              aboutIds: [],
              messageText: pingFields.text,
              composeAtFire: Boolean(reminder.compose),
              composeSource: reminder.composeSource || "",
              composeLookbackHours: reminder.composeLookbackHours || 0,
              composePlace: reminder.composePlace || "",
              ...(nestedForeign && nestedAuth
                ? { highRiskAuthorizedAt: new Date() }
                : {}),
            },
          });
          if (!tx.employeeListItemReminderLink?.create) {
            throw new Error("nested_remind_join_unavailable");
          }
          await tx.employeeListItemReminderLink.create({
            data: {
              listItemId: pack.itemId,
              reminderId: row.id,
            },
          });
          if (fp) {
            fingerprintsByReminderId.set(row.id, fp);
            existingFp.push({
              reminderId: row.id,
              itemId: pack.itemId,
              status: "active",
              fingerprint: fp,
            });
          }
          packageSaved.push({
            id: row.id,
            item: reminder.item.trim(),
            itemKey: key,
            itemLabel: label,
            fireAt: formatJerusalemDateTime(fireAt),
            ping: pingIds
              .map((id) => formatPingLabel(id, input.employees))
              .join(","),
            requestedItemId: pack.itemId,
          });
          scheduleSoon(fireAt);
        }
      });

      saved.push(...packageSaved);
    } catch (error) {
      failedItemIds.push(pack.itemId);
      await compensateNestedPackageFailure(pack);
      const noPhone =
        error instanceof Error && error.message === "nested_remind_no_phone";
      skipped.push({
        item: pack.itemLabel,
        reason: noPhone ? "no_phone" : "nested_package_failed",
      });
    }
  }

  return {
    saved,
    skipped,
    failedItemIds,
    nestedItemIds: [...new Set(nestedItemIds)],
    fingerprintsByReminderId,
  };
}

/**
 * Drop top-level reminders.add that duplicate a nested clock (same item + F).
 * Never matches by title.
 */
export function filterTopLevelRemindersAgainstNested(input: {
  topLevel: LlmReminderAction[];
  nestedSaved: NestedRemindApplyResult["saved"];
  nestedFingerprints: Map<string, string>;
  nestedItemIds: string[];
  employees: PublicEmployee[];
  actorId: string;
  contacts?: SpeakerContact[];
  now?: Date;
}): LlmReminderAction[] {
  const nestedItemSet = new Set(input.nestedItemIds);
  const nestedFpByItem = new Map<string, Set<string>>();
  for (const row of input.nestedSaved) {
    const itemId = row.requestedItemId?.trim() ?? "";
    const fp = input.nestedFingerprints.get(row.id);
    if (!itemId || !fp) {
      continue;
    }
    const set = nestedFpByItem.get(itemId) ?? new Set<string>();
    set.add(fp);
    nestedFpByItem.set(itemId, set);
  }
  return input.topLevel.filter((reminder) => {
    if (reminder.action !== "add") {
      return true;
    }
    const itemId = (reminder.itemId ?? "").trim();
    if (!itemId || !nestedItemSet.has(itemId)) {
      return true;
    }
    const interval =
      reminder.everyCount && reminder.everyUnit
        ? {
            count: reminder.everyCount,
            unit: reminder.everyUnit,
            weekdays: reminder.weekdays,
          }
        : null;
    const fireAt = reminder.recurrence
      ? resolveRecurringFireAt(
          reminder.recurrence,
          reminder.date,
          reminder.time,
          input.now ?? new Date(),
          reminder.inSeconds,
        )?.fireAt ?? null
      : resolveReminderFireAt(
          reminder.date,
          reminder.time,
          input.now ?? new Date(),
          reminder.inSeconds,
          interval as ReminderInterval | null,
        );
    if (!fireAt) {
      return true;
    }
    const pingIds = resolveReminderPingDestinations(
      reminder,
      input.employees,
      input.actorId,
      input.contacts ?? [],
    );
    const fp = fingerprintFromReminderAction({
      itemId,
      reminder,
      fireAt,
      hasExplicitTime: Boolean(String(reminder.time ?? "").trim()),
      pingKeys: [...pingIds].map(String).sort(),
    });
    if (!fp) {
      return true;
    }
    const known = nestedFpByItem.get(itemId);
    return !known?.has(fp);
  });
}

/**
 * Exact-key candidate filter: items that already received nested clocks this
 * turn are excluded so an orphan top-level clock cannot soft-link onto them.
 */
export function excludeNestedItemsFromSoftLinkCandidates(
  items: LinkedItemRef[],
  nestedItemIds: Iterable<string>,
): LinkedItemRef[] {
  const blocked = new Set(
    [...nestedItemIds].map((id) => id.trim()).filter(Boolean),
  );
  if (blocked.size === 0) {
    return items;
  }
  return items.filter((row) => !blocked.has(row.id));
}

/**
 * Stage 5a — clocks eligible for legacy exact-key soft-link (`linkRemindersToItems`).
 *
 * NEW nested clocks already have joins (atomic / package). EXISTING clocks carry
 * ESD `requestedItemId` and are linked only via `linkRemindersByItemId`.
 * Those must not fall through to itemKey pairing — even indirectly.
 * Legacy top-level clocks (no nested id, no item_id) stay eligible when the flag is ON.
 */
export function clocksEligibleForExactKeySoftLink<
  T extends { id: string; requestedItemId?: string },
>(saved: T[], nestedClockIds?: Iterable<string>): T[] {
  const nested = new Set(
    [...(nestedClockIds ?? [])].map((id) => id.trim()).filter(Boolean),
  );
  return saved.filter((row) => {
    if (nested.has(row.id)) {
      return false;
    }
    if ((row.requestedItemId ?? "").trim()) {
      return false;
    }
    return true;
  });
}

/**
 * Pure preflight for migration: duplicate live linked_reminder_id values.
 * Non-empty → abort signal (migration RAISE; tests assert this helper).
 */
export function findDuplicateLegacyLinkedReminderIds(
  rows: Array<{ id: string; linkedReminderId: string | null; deletedAt: Date | null }>,
): string[] {
  const counts = new Map<string, number>();
  for (const row of rows) {
    if (row.deletedAt != null) {
      continue;
    }
    const id = row.linkedReminderId?.trim() ?? "";
    if (!id) {
      continue;
    }
    counts.set(id, (counts.get(id) ?? 0) + 1);
  }
  return [...counts.entries()]
    .filter(([, n]) => n > 1)
    .map(([id]) => id)
    .sort();
}

/**
 * Live human shopping/tasks for soft-linking clocks after reminders.save
 * (includes rows that already existed — not only same-turn adds).
 */
export async function listLiveHumanItemsForReminderLink(input: {
  userId: string;
  humanIds: string[];
}): Promise<LinkedItemRef[]> {
  if (
    input.humanIds.length === 0 ||
    !prisma.employeeListItem?.findMany
  ) {
    return [];
  }
  try {
    const rows = await prisma.employeeListItem.findMany({
      where: {
        deletedAt: null,
        list: {
          deletedAt: null,
          listType: { in: ["shopping", "tasks"] },
          employeeId: { in: input.humanIds },
          employee: { userId: input.userId, kind: "human" },
        },
      },
      select: { id: true, itemKey: true, data: true },
    });
    return rows.map((row) => {
      const data = (row.data ?? {}) as Record<string, unknown>;
      const itemLabel =
        (typeof data["שם משימה"] === "string" && data["שם משימה"].trim()) ||
        (typeof data["שם פריט"] === "string" && data["שם פריט"].trim()) ||
        (typeof data.name === "string" && data.name.trim()) ||
        row.itemKey;
      return { id: row.id, itemKey: row.itemKey, itemLabel };
    });
  } catch (error) {
    if (isMissingTableError(error)) {
      return [];
    }
    throw error;
  }
}

function isMissingRecord(error: unknown): boolean {
  return (
    error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025"
  );
}

export async function removeReminderAndLinkedWorkerTask(match: {
  id: string;
  workerItemId?: string | null;
  userId?: string;
  actorEmployeeId?: string | null;
  label?: string;
}): Promise<
  Array<{
    id: string;
    itemKey: string;
    itemLabel: string;
    employeeId: string;
  }>
> {
  const workerItemId = match.workerItemId ?? null;
  const removedWorkerTasks: Array<{
    id: string;
    itemKey: string;
    itemLabel: string;
    employeeId: string;
  }> = [];
  if (prisma.employeeListItem?.findMany && prisma.employeeListItem?.updateMany) {
    const linked = await prisma.employeeListItem.findMany({
      where: {
        deletedAt: null,
        OR: [
          { reminderId: match.id },
          ...(workerItemId ? [{ id: workerItemId }] : []),
        ],
      },
      include: { list: { select: { employeeId: true, listType: true } } },
    });
    // Product: canceling a reminder never soft-deletes the speaker/human task.
    // Soft-delete only Lucy worker tracking (להזכיר) via workerItemId.
    // Other rows that point via reminderId only clear the FK.
    const softDeleteIds: string[] = [];
    const clearFkIds: string[] = [];
    for (const row of linked) {
      const isWorkerTracking =
        Boolean(workerItemId) && row.id === workerItemId;
      if (isWorkerTracking) {
        softDeleteIds.push(row.id);
        const data = (row.data ?? {}) as Record<string, unknown>;
        const label =
          (typeof data["שם משימה"] === "string" && data["שם משימה"].trim()) ||
          (typeof data.name === "string" && data.name.trim()) ||
          row.itemKey;
        removedWorkerTasks.push({
          id: row.id,
          itemKey: row.itemKey,
          itemLabel: label,
          employeeId: row.list.employeeId,
        });
      } else {
        clearFkIds.push(row.id);
      }
    }
    if (softDeleteIds.length > 0) {
      await prisma.employeeListItem.updateMany({
        where: { id: { in: softDeleteIds } },
        data: { deletedAt: new Date(), reminderId: null },
      });
    }
    if (clearFkIds.length > 0) {
      await prisma.employeeListItem.updateMany({
        where: { id: { in: clearFkIds } },
        data: { reminderId: null },
      });
    }
  }
  if (prisma.employeeListItem?.updateMany) {
    // Speaker/shared soft links must not keep pointing at a cancelled clock.
    await prisma.employeeListItem.updateMany({
      where: { linkedReminderId: match.id, deletedAt: null },
      data: { linkedReminderId: null },
    });
  }
  if (!prisma.reminder?.update) {
    return removedWorkerTasks;
  }
  try {
    await prisma.reminder.update({
      where: { id: match.id },
      data: {
        status: "cancelled",
        workerItemId: null,
      },
    });
    // Cancel is status-only (row kept) — still drop join rows so dumps stay clean.
    if (prisma.employeeListItemReminderLink?.deleteMany) {
      await prisma.employeeListItemReminderLink.deleteMany({
        where: { reminderId: match.id },
      });
    }
    if (match.userId) {
      await recordAuditEvent({
        userId: match.userId,
        actorEmployeeId: match.actorEmployeeId,
        action: "reminder_cancel",
        entityType: "Reminder",
        entityId: match.id,
        summary: `cancel reminder: ${match.label ?? match.id}`,
      });
    }
  } catch (error) {
    if (isMissingTableError(error) || isMissingRecord(error)) {
      return removedWorkerTasks;
    }
    throw error;
  }
  return removedWorkerTasks;
}

/**
 * Cancel every clock linked to this list item via any supported link:
 * item.reminderId, item.linkedReminderId (legacy), Reminders.workerItemId,
 * and EmployeeListItemReminderLinks (join). Never matches by key/label.
 * Returns one entry per cancelled clock (deduped).
 */
export async function cancelReminderLinkedToWorkerItem(
  listItemId: string,
): Promise<Array<{ reminderId: string; label: string }>> {
  if (
    !prisma.reminder?.findFirst &&
    !prisma.reminder?.findMany &&
    !prisma.employeeListItem?.findUnique
  ) {
    return [];
  }
  try {
    const item = prisma.employeeListItem?.findUnique
      ? await prisma.employeeListItem.findUnique({
          where: { id: listItemId },
        })
      : null;
    const reminderId =
      item && "reminderId" in item && typeof item.reminderId === "string"
        ? item.reminderId.trim()
        : "";
    const softLinkedId =
      item &&
      "linkedReminderId" in item &&
      typeof item.linkedReminderId === "string"
        ? item.linkedReminderId.trim()
        : "";

    const joinRows =
      prisma.employeeListItemReminderLink?.findMany
        ? await prisma.employeeListItemReminderLink.findMany({
            where: { listItemId },
            select: { reminderId: true },
          })
        : [];

    const workerClocks = prisma.reminder?.findMany
      ? await prisma.reminder.findMany({
          where: { workerItemId: listItemId },
          select: { id: true },
        })
      : [];

    const idSet = new Set<string>();
    if (reminderId) {
      idSet.add(reminderId);
    }
    if (softLinkedId) {
      idSet.add(softLinkedId);
    }
    for (const row of joinRows) {
      const id = typeof row.reminderId === "string" ? row.reminderId.trim() : "";
      if (id) {
        idSet.add(id);
      }
    }
    for (const row of workerClocks) {
      const id = typeof row.id === "string" ? row.id.trim() : "";
      if (id) {
        idSet.add(id);
      }
    }

    const cancelled: Array<{ reminderId: string; label: string }> = [];
    for (const id of idSet) {
      const clock = prisma.reminder?.findFirst
        ? ((await prisma.reminder.findFirst({
            where: { id, status: "active" },
          })) ??
          (await prisma.reminder.findFirst({
            where: { id },
          })))
        : null;
      // Already settled — do not cancel again (avoids double-cancel on dup ids).
      if (clock && typeof clock.status === "string" && clock.status !== "active") {
        continue;
      }
      const label =
        (clock &&
          "itemLabel" in clock &&
          typeof clock.itemLabel === "string" &&
          clock.itemLabel.trim()) ||
        id;
      const clockWorkerId =
        clock &&
        "workerItemId" in clock &&
        typeof clock.workerItemId === "string" &&
        clock.workerItemId.trim()
          ? clock.workerItemId.trim()
          : null;
      // Prefer the clock's worker FK (להזכיר). Join-only speaker deletes pass
      // null so we do not re-target the speaker row as a worker task.
      const linkedWorkerId =
        clockWorkerId ??
        (reminderId === id || softLinkedId === id ? listItemId : null);
      await removeReminderAndLinkedWorkerTask({
        id,
        workerItemId: linkedWorkerId,
        label,
      });
      cancelled.push({ reminderId: id, label });
    }

    // Drop join rows for this item (and any clocks we just cancelled).
    if (prisma.employeeListItemReminderLink?.deleteMany) {
      const cancelledIds = cancelled.map((row) => row.reminderId);
      await prisma.employeeListItemReminderLink.deleteMany({
        where: {
          OR: [
            { listItemId },
            ...(cancelledIds.length > 0
              ? [{ reminderId: { in: cancelledIds } }]
              : []),
          ],
        },
      });
    }

    return cancelled;
  } catch (error) {
    if (!isMissingTableError(error)) {
      throw error;
    }
    return [];
  }
}

const TASK_DATE_FIELD = "תאריך לביצוע";
const TASK_TIME_FIELD = "שעה לביצוע";

function readYmd(value: unknown): string {
  return typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value.trim())
    ? value.trim()
    : "";
}

function readMinutes(value: unknown): number | null {
  if (typeof value !== "string") {
    return null;
  }
  const match = value.trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!match) {
    return null;
  }
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  return hour <= 23 && minute <= 59 ? hour * 60 + minute : null;
}

function ymdDayNumber(ymd: string): number {
  return Date.UTC(
    Number(ymd.slice(0, 4)),
    Number(ymd.slice(5, 7)) - 1,
    Number(ymd.slice(8, 10)),
  ) / 86_400_000;
}

export interface TaskMoveDelta {
  oldYmd: string;
  newYmd: string;
  dayDelta: number;
  minuteDelta: number;
}

/**
 * How far a one-off task moved (תאריך/שעה לביצוע), or null when it did not
 * move, has no date before, or is a standing (recurring) task. Time-only
 * deltas count only when both sides carry a time.
 */
export function taskMoveDelta(
  before: Record<string, unknown>,
  after: Record<string, unknown>,
): TaskMoveDelta | null {
  if (itemRecurrence(before) || itemRecurrence(after)) {
    return null;
  }
  const oldYmd = readYmd(before[TASK_DATE_FIELD]);
  if (!oldYmd) {
    return null;
  }
  const newYmd = readYmd(after[TASK_DATE_FIELD]) || oldYmd;
  const oldMinutes = readMinutes(before[TASK_TIME_FIELD]);
  const newMinutes = readMinutes(after[TASK_TIME_FIELD]);
  const dayDelta = Math.round(ymdDayNumber(newYmd) - ymdDayNumber(oldYmd));
  const minuteDelta =
    oldMinutes !== null && newMinutes !== null ? newMinutes - oldMinutes : 0;
  if (dayDelta === 0 && minuteDelta === 0) {
    return null;
  }
  return { oldYmd, newYmd, dayDelta, minuteDelta };
}

function dayMonthPattern(ymd: string): RegExp {
  const day = Number(ymd.slice(8, 10));
  const month = Number(ymd.slice(5, 7));
  return new RegExp(
    `(?<![\\d./])0?${day}([./])0?${month}(\\1(?:20)?${ymd.slice(2, 4)})?(?![\\d]|[./]\\d)`,
    "g",
  );
}

/** Rewrite «5.11» / «05/11» / «5.11.26» / «2026-11-05» from old to new date. */
export function shiftDateTokens(text: string, oldYmd: string, newYmd: string): string {
  if (!text || oldYmd === newYmd) {
    return text;
  }
  const newDay = Number(newYmd.slice(8, 10));
  const newMonth = Number(newYmd.slice(5, 7));
  return text
    .split(oldYmd)
    .join(newYmd)
    .replace(dayMonthPattern(oldYmd), (_match, sep: string, year?: string) => {
      const nextYear = !year
        ? ""
        : `${sep}${year.length > 3 ? newYmd.slice(0, 4) : newYmd.slice(2, 4)}`;
      return `${newDay}${sep}${newMonth}${nextYear}`;
    });
}

function isOneShotClock(row: { repeat?: unknown; recurrence?: unknown; scheduleAnchor?: unknown }): boolean {
  const rule = row.recurrence;
  const ruleIsNone =
    rule === null ||
    rule === undefined ||
    (typeof rule === "object" && !Array.isArray(rule) && (rule as { freq?: unknown }).freq === "none");
  return (
    ruleIsNone &&
    (row.repeat ?? "once") === "once" &&
    !(typeof row.scheduleAnchor === "string" && row.scheduleAnchor.trim())
  );
}

export interface ShiftedLinkedClock {
  reminderId: string;
  label: string;
  previousFireAt: Date;
  fireAt: Date;
}

/**
 * A human one-off task moved (date and/or time) → move every active one-shot
 * clock linked to it (join table / legacy linked_reminder_id) by the same
 * wall-clock delta, so «ערב לפני» stays the evening before the new date.
 * Also rewrites the date in the clock's label/message and in its worker
 * «להזכיר ל…» task. A clock whose moved time is already past stays put.
 */
export async function shiftLinkedClocksForTaskMove(input: {
  listItemId: string;
  before: Record<string, unknown>;
  after: Record<string, unknown>;
  userId?: string;
  actorEmployeeId?: string;
  now?: Date;
  /**
   * When set, all clock/worker reads+writes use this client (atomic with
   * caller tx). Audit is skipped — caller records after commit.
   */
  db?: Prisma.TransactionClient;
}): Promise<ShiftedLinkedClock[]> {
  const db = input.db ?? prisma;
  const delta = taskMoveDelta(input.before, input.after);
  if (!delta || !db.reminder?.findMany || !db.reminder?.update) {
    return [];
  }
  const now = input.now ?? new Date();
  const deferAudit = Boolean(input.db);
  try {
    const item = db.employeeListItem?.findUnique
      ? await db.employeeListItem.findUnique({
          where: { id: input.listItemId },
          select: { linkedReminderId: true, reminderId: true },
        })
      : null;
    const joinRows = db.employeeListItemReminderLink?.findMany
      ? await db.employeeListItemReminderLink.findMany({
          where: { listItemId: input.listItemId },
          select: { reminderId: true },
        })
      : [];
    const ids = new Set<string>(
      [
        item?.linkedReminderId ?? "",
        item?.reminderId ?? "",
        ...joinRows.map((row) => row.reminderId ?? ""),
      ]
        .map((id) => id.trim())
        .filter(Boolean),
    );
    if (ids.size === 0) {
      return [];
    }
    const clocks = await db.reminder.findMany({
      where: { id: { in: [...ids] }, status: "active" },
    });
    const shifted: ShiftedLinkedClock[] = [];
    for (const clock of clocks) {
      if (!isOneShotClock(clock)) {
        continue;
      }
      const fireAt = new Date(
        addJerusalemDays(clock.fireAt, delta.dayDelta).getTime() +
          delta.minuteDelta * 60_000,
      );
      if (fireAt.getTime() <= now.getTime()) {
        continue;
      }
      const itemLabel = shiftDateTokens(clock.itemLabel, delta.oldYmd, delta.newYmd);
      const nextKey = itemKey(shiftDateTokens(clock.itemKey, delta.oldYmd, delta.newYmd));
      await db.reminder.update({
        where: { id: clock.id },
        data: {
          fireAt,
          sendStatus: "pending",
          itemLabel: itemLabel.slice(0, 255),
          itemKey: nextKey,
          messageText: shiftDateTokens(clock.messageText ?? "", delta.oldYmd, delta.newYmd),
        },
      });
      await shiftWorkerTaskDate({
        reminderId: clock.id,
        workerItemId: clock.workerItemId,
        delta,
        fireAt,
        db: input.db,
      });
      if (input.userId && !deferAudit) {
        await recordAuditEvent({
          userId: input.userId,
          actorEmployeeId: input.actorEmployeeId,
          action: "reminder_save",
          entityType: "Reminder",
          entityId: clock.id,
          summary: `follow task move ${delta.oldYmd}→${delta.newYmd} (${delta.minuteDelta}m) reminder: ${itemLabel}`,
        });
      }
      shifted.push({
        reminderId: clock.id,
        label: itemLabel,
        previousFireAt: clock.fireAt,
        fireAt,
      });
    }
    return shifted;
  } catch (error) {
    if (isMissingTableError(error)) {
      return [];
    }
    throw error;
  }
}

/** The parts of a calendar rule that decide WHICH days it lands on (not the time). */
function sameDayPattern(a: Recurrence, b: Recurrence): boolean {
  const days = (rule: Recurrence) => [...(rule.weekdays ?? [])].sort((x, y) => x - y).join(",");
  return (
    a.freq === b.freq &&
    (a.interval ?? 1) === (b.interval ?? 1) &&
    (a.unit ?? "") === (b.unit ?? "") &&
    days(a) === days(b) &&
    (a.monthDay ?? 0) === (b.monthDay ?? 0) &&
    (a.month ?? 0) === (b.month ?? 0)
  );
}

function clockMinutes(value: string | undefined): number | null {
  const match = typeof value === "string" ? value.match(/^(\d{1,2}):(\d{2})$/) : null;
  return match ? Number(match[1]) * 60 + Number(match[2]) : null;
}

/**
 * B1: a standing task's days and/or time changed → the rule a linked repeating
 * clock should follow. Only a clock that tracks the series (lands on the same
 * days as the task's OLD rule) follows; it takes the task's new days and keeps
 * its own offset from the task time («חצי שעה לפני» stays half an hour before).
 * null = leave the clock as is (not tracking, interval rules, no clock time,
 * the offset would cross midnight, or nothing changed). One-off exceptions are
 * dropped (they were keyed to the old days); until / count carry over.
 */
export function followStandingTaskMove(input: {
  taskBefore: Recurrence;
  taskAfter: Recurrence;
  clock: Recurrence;
  now: Date;
}): { rule: Recurrence; fireAt: Date } | null {
  const { taskBefore, taskAfter, clock } = input;
  if (clock.freq === "interval" || taskBefore.freq === "interval" || taskAfter.freq === "interval") {
    return null;
  }
  if (!sameDayPattern(clock, taskBefore)) {
    return null;
  }
  const oldTime = clockMinutes(taskBefore.time);
  const newTime = clockMinutes(taskAfter.time);
  const minuteDelta = oldTime !== null && newTime !== null ? newTime - oldTime : 0;
  if (sameDayPattern(taskBefore, taskAfter) && minuteDelta === 0) {
    return null;
  }
  const clockTime = clockMinutes(clock.time);
  if (clockTime === null) {
    return null;
  }
  const next = clockTime + minuteDelta;
  if (next < 0 || next >= 24 * 60) {
    return null;
  }
  const rule: Recurrence = {
    freq: taskAfter.freq,
    interval: taskAfter.interval,
    ...(taskAfter.weekdays?.length ? { weekdays: [...taskAfter.weekdays].sort((x, y) => x - y) } : {}),
    ...(taskAfter.monthDay ? { monthDay: taskAfter.monthDay } : {}),
    ...(taskAfter.month ? { month: taskAfter.month } : {}),
    time: `${String(Math.floor(next / 60)).padStart(2, "0")}:${String(next % 60).padStart(2, "0")}`,
    ...(clock.until ? { until: clock.until } : {}),
    ...(clock.count ? { count: clock.count } : {}),
  };
  const fireAt = firstOccurrence(rule, input.now);
  if (!withinUntil(rule, fireAt)) {
    return null;
  }
  return { rule: anchorRecurrence(rule, fireAt), fireAt };
}

/**
 * B1: a standing (repeating) task moved to other days and/or another time →
 * every active repeating clock linked to it that tracks the series moves with
 * it on the server, without asking (owner decision 2026-11-09). One-off tasks
 * use shiftLinkedClocksForTaskMove.
 */
export async function shiftLinkedClocksForStandingMove(input: {
  listItemId: string;
  before: Record<string, unknown>;
  after: Record<string, unknown>;
  userId?: string;
  actorEmployeeId?: string;
  now?: Date;
}): Promise<ShiftedLinkedClock[]> {
  const before = itemRecurrence(input.before);
  const after = itemRecurrence(input.after);
  if (!before || !after || !prisma.reminder?.findMany || !prisma.reminder?.update) {
    return [];
  }
  const now = input.now ?? new Date();
  try {
    const item = prisma.employeeListItem?.findUnique
      ? await prisma.employeeListItem.findUnique({
          where: { id: input.listItemId },
          select: { linkedReminderId: true, reminderId: true },
        })
      : null;
    const joinRows = prisma.employeeListItemReminderLink?.findMany
      ? await prisma.employeeListItemReminderLink.findMany({
          where: { listItemId: input.listItemId },
          select: { reminderId: true },
        })
      : [];
    const ids = new Set<string>(
      [
        item?.linkedReminderId ?? "",
        item?.reminderId ?? "",
        ...joinRows.map((row) => row.reminderId ?? ""),
      ]
        .map((id) => id.trim())
        .filter(Boolean),
    );
    if (ids.size === 0) {
      return [];
    }
    const clocks = await prisma.reminder.findMany({
      where: { id: { in: [...ids] }, status: "active" },
    });
    const shifted: ShiftedLinkedClock[] = [];
    for (const clock of clocks) {
      if (isOneShotClock(clock) || (typeof clock.scheduleAnchor === "string" && clock.scheduleAnchor.trim())) {
        continue;
      }
      const rule = storedReminderRule(clock);
      if (!rule) {
        continue;
      }
      const follow = followStandingTaskMove({ taskBefore: before.rule, taskAfter: after.rule, clock: rule, now });
      if (!follow) {
        continue;
      }
      await prisma.reminder.update({
        where: { id: clock.id },
        data: {
          fireAt: follow.fireAt,
          sendStatus: "pending",
          recurrence: serializeRecurrence(follow.rule) as Prisma.InputJsonValue,
          repeat: legacyRepeatFor(follow.rule),
        },
      });
      await syncLinkedWorkerTaskClock({
        reminderId: clock.id,
        workerItemId: clock.workerItemId,
        fireAt: follow.fireAt,
        rule: follow.rule,
      });
      if (input.userId) {
        await recordAuditEvent({
          userId: input.userId,
          actorEmployeeId: input.actorEmployeeId,
          action: "reminder_save",
          entityType: "Reminder",
          entityId: clock.id,
          summary: `follow standing task move → ${formatRecurrenceHe(follow.rule)} reminder: ${clock.itemLabel}`,
        });
      }
      shifted.push({
        reminderId: clock.id,
        label: clock.itemLabel,
        previousFireAt: clock.fireAt,
        fireAt: follow.fireAt,
      });
    }
    return shifted;
  } catch (error) {
    if (isMissingTableError(error)) {
      return [];
    }
    throw error;
  }
}

async function shiftWorkerTaskDate(input: {
  reminderId: string;
  workerItemId?: string | null;
  delta: TaskMoveDelta;
  fireAt: Date;
  db?: Prisma.TransactionClient;
}): Promise<void> {
  const db = input.db ?? prisma;
  const workerItemId =
    typeof input.workerItemId === "string" ? input.workerItemId.trim() : "";
  if (workerItemId && db.employeeListItem?.findUnique && db.employeeListItem?.update) {
    const worker = await db.employeeListItem.findUnique({
      where: { id: workerItemId },
      include: {
        list: { select: { employee: { select: { kind: true } } } },
      },
    });
    // Same digital-book guard as syncLinkedWorkerTaskClock — stale/mis-set
    // Reminders.workerItemId must never rewrite a human speaker task.
    if (worker && !worker.deletedAt && worker.list?.employee?.kind === "digital") {
      const data =
        worker.data && typeof worker.data === "object" && !Array.isArray(worker.data)
          ? { ...(worker.data as Record<string, unknown>) }
          : {};
      const workerYmd = readYmd(data[TASK_DATE_FIELD]);
      if (workerYmd) {
        data[TASK_DATE_FIELD] = formatJerusalemWallTime(
          addJerusalemDays(
            jerusalemWallTimeToDate(
              Number(workerYmd.slice(0, 4)),
              Number(workerYmd.slice(5, 7)),
              Number(workerYmd.slice(8, 10)),
              12,
              0,
            ),
            input.delta.dayDelta,
          ),
        ).slice(0, 10);
      }
      const name =
        typeof data["שם משימה"] === "string" ? data["שם משימה"] : worker.itemKey;
      const nextName = shiftDateTokens(name, input.delta.oldYmd, input.delta.newYmd);
      data["שם משימה"] = nextName;
      await db.employeeListItem.update({
        where: { id: worker.id },
        data: {
          data: data as Prisma.InputJsonValue,
          ...(itemKey(nextName) !== worker.itemKey ? { itemKey: itemKey(nextName) } : {}),
        },
      });
    }
  }
  await syncLinkedWorkerTaskClock({
    reminderId: input.reminderId,
    workerItemId: input.workerItemId,
    fireAt: input.fireAt,
    db: input.db,
  });
}

/**
 * @deprecated No-op. List remove must cancel clocks only via FK
 * (`cancelReminderLinkedToWorkerItem`). Never match by key/label.
 */
export async function cancelActiveRemindersMatchingWork(_input: {
  userId: string;
  itemKey: string;
  itemLabel?: string;
  actorEmployeeId?: string | null;
}): Promise<{
  cancelledReminders: string[];
  cancelledReminderIds: string[];
  removedWorkerTasks: Array<{
    id: string;
    itemKey: string;
    itemLabel: string;
    employeeId: string;
  }>;
}> {
  return {
    cancelledReminders: [],
    cancelledReminderIds: [],
    removedWorkerTasks: [],
  };
}

/**
 * Everyone a clock involves: its owner, the people it pings, and whoever its
 * linked worker task involves (who asked, visible_to). Read before the change.
 */
async function clockInvolvedIds(clock: {
  ownerId: string;
  pingIds: unknown;
  workerItemId?: string | null;
}): Promise<string[]> {
  const ids = [
    clock.ownerId,
    ...(Array.isArray(clock.pingIds) ? clock.pingIds.map(String) : []),
  ];
  const workerItemId = clock.workerItemId?.trim();
  if (workerItemId && prisma.employeeListItem?.findUnique) {
    const task = await prisma.employeeListItem.findUnique({
      where: { id: workerItemId },
    });
    if (task) {
      ids.push(
        task.addedById ?? "",
        ...(Array.isArray(task.visibleTo) ? task.visibleTo.map(String) : []),
      );
    }
  }
  return [...new Set(ids.filter(Boolean))];
}

export type CascadedWorkerTask = {
  id: string;
  itemKey: string;
  itemLabel: string;
  employeeId: string;
};

async function cancelActiveReminderById(
  userId: string,
  reminderId: string,
): Promise<{
  label: string;
  fireAt: Date;
  involvedIds: string[];
  removedWorkerTasks: CascadedWorkerTask[];
} | null> {
  const match = await prisma.reminder.findFirst({
    where: { id: reminderId, userId, status: "active" },
  });
  if (!match) {
    return null;
  }
  const workerItemId =
    "workerItemId" in match && typeof match.workerItemId === "string"
      ? match.workerItemId
      : null;
  const involvedIds = await clockInvolvedIds({
    ownerId: match.ownerId,
    pingIds: match.pingIds,
    workerItemId,
  });
  const removedWorkerTasks = await removeReminderAndLinkedWorkerTask({
    id: match.id,
    workerItemId,
    userId,
    label: match.itemLabel,
  });
  return {
    label: match.itemLabel,
    fireAt: match.fireAt,
    involvedIds,
    removedWorkerTasks,
  };
}

/** True when `day` is one of the rule's own occurrence days, walking from the clock's next fire. */
function clockLandsOn(rule: Recurrence, nextFire: Date, day: string): boolean {
  let cursor = baseRecurrenceOccurrence(rule, nextFire);
  for (let guard = 0; formatJerusalemDateTime(cursor).slice(0, 10) < day && guard < 5000; guard += 1) {
    cursor = nextOccurrence(rule, cursor);
  }
  return formatJerusalemDateTime(cursor).slice(0, 10) === day;
}

/**
 * Cancel / move ONE occurrence of a repeating clock (the ACTION's occurrence_change).
 * The rule stays; fireAt moves when the changed day is the next fire. Refused (null)
 * without an active calendar rule, for a past day, or a day the rule does not land on.
 * fireAt null = that was the last occurrence, so the clock was cancelled.
 */
export async function applyReminderOccurrenceChange(input: {
  userId: string;
  actorEmployeeId: string;
  reminderId: string;
  change: RecurrenceException;
  now?: Date;
}): Promise<{
  id: string;
  label: string;
  itemKey: string;
  pingIds: string[];
  involvedIds: string[];
  previousFireAt: Date;
  fireAt: Date | null;
} | null> {
  const now = input.now ?? new Date();
  const row = await prisma.reminder.findFirst({
    where: { id: input.reminderId, userId: input.userId, status: "active" },
  });
  if (!row) {
    return null;
  }
  const rule = storedReminderRule(row);
  const today = formatJerusalemDateTime(now).slice(0, 10);
  if (
    !rule ||
    rule.freq === "interval" ||
    input.change.date < today ||
    !clockLandsOn(rule, row.fireAt, input.change.date)
  ) {
    return null;
  }
  const updated = withRecurrenceException(rule, input.change, today);
  // Walk from the rule slot of the pending fire so every-N cycles keep their parity.
  let fireAt: Date | null = null;
  let slot = baseRecurrenceOccurrence(rule, row.fireAt);
  for (let guard = 0; guard < 5000 && withinUntil(updated, slot); guard += 1) {
    const actual = applyRecurrenceException(updated, slot);
    if (actual && actual.getTime() > now.getTime()) {
      fireAt = actual;
      break;
    }
    slot = nextOccurrence(updated, slot);
  }
  const workerItemId =
    "workerItemId" in row && typeof row.workerItemId === "string" ? row.workerItemId : null;
  const involvedIds = await clockInvolvedIds({
    ownerId: row.ownerId,
    pingIds: row.pingIds,
    workerItemId,
  });
  const base = {
    id: row.id,
    label: row.itemLabel,
    itemKey: row.itemKey,
    pingIds: Array.isArray(row.pingIds) ? row.pingIds.map(String) : [],
    involvedIds,
    previousFireAt: row.fireAt,
  };
  if (!fireAt) {
    await removeReminderAndLinkedWorkerTask({
      id: row.id,
      workerItemId,
      userId: input.userId,
      label: row.itemLabel,
    });
    return { ...base, fireAt: null };
  }
  await prisma.reminder.update({
    where: { id: row.id },
    data: {
      fireAt,
      recurrence: serializeRecurrence(updated) as Prisma.InputJsonValue,
    },
  });
  // The worker task shows the rule's own time, not a one-off moved slot.
  await syncLinkedWorkerTaskClock({
    reminderId: row.id,
    workerItemId,
    fireAt: baseRecurrenceOccurrence(updated, fireAt),
    rule: updated,
  });
  await recordAuditEvent({
    userId: input.userId,
    actorEmployeeId: input.actorEmployeeId,
    action: "reminder_save",
    entityType: "Reminder",
    entityId: row.id,
    summary: `occurrence ${input.change.cancel ? "cancel" : `time ${input.change.time}`} ${input.change.date} reminder: ${row.itemLabel}`,
    detail: { fireAt: fireAt.toISOString() },
  });
  scheduleSoon(fireAt);
  return { ...base, fireAt };
}

/** A remove/update of an existing clock, so everyone else it involves can be told. */
export type ReminderChange = {
  action: "remove" | "update";
  /** Clock id that was cancelled or updated. Classification pairs on this, not on the label. */
  id?: string;
  label: string;
  fireAt: string;
  involvedIds: string[];
};

function displayName(employee: PublicEmployee): string {
  return employee.nickname?.trim() || employee.name;
}

function matchEmployee(
  name: string,
  employees: PublicEmployee[],
): PublicEmployee | undefined {
  const needle = name.trim().toLowerCase();
  const byName = employees.find((employee) => {
    const aliases = [
      employee.nickname,
      employee.name,
      employee.surname,
      `${employee.name} ${employee.surname}`.trim(),
    ]
      .filter((value): value is string => Boolean(value && value.trim()))
      .map((value) => value.trim().toLowerCase());
    return aliases.includes(needle);
  });
  if (byName) {
    return byName;
  }
  if (!looksLikePhone(name)) {
    return undefined;
  }
  return employees.find(
    (employee) => employee.phone && phonesMatch(employee.phone, name),
  );
}

/**
 * Resolve reminders[].about names → employee ids (Known humans only).
 * No phone fallback, no default to speaker — empty about stays empty.
 */
export function resolveReminderAboutIds(
  reminder: Pick<LlmReminderAction, "about">,
  employees: PublicEmployee[],
): string[] {
  const about = Array.isArray(reminder.about) ? reminder.about : [];
  const ids: string[] = [];
  for (const raw of about) {
    const employee = matchEmployee(String(raw), employees);
    if (employee && !ids.includes(employee.id)) {
      ids.push(employee.id);
    }
  }
  return ids;
}

export function resolveReminderPingDestinations(
  reminder: Pick<LlmReminderAction, "ping"> & {
    targets?: string[];
    item?: string;
    text?: string;
  },
  employees: PublicEmployee[],
  /** Empty ping/targets → this id. `null` = no fallback (return []). */
  fallbackId: string | null,
  contacts: SpeakerContact[] = [],
): string[] {
  const named = [
    ...reminder.ping,
    ...("targets" in reminder && Array.isArray(reminder.targets)
      ? reminder.targets
      : []),
  ];

  const phones: string[] = [];
  const people: string[] = [];
  const addPhone = (value: string) => {
    if (!phones.includes(value)) {
      phones.push(value);
    }
  };
  const addPerson = (value: string) => {
    if (!people.includes(value)) {
      people.push(value);
    }
  };

  for (const raw of named) {
    const phone = destPhoneToken(raw);
    if (phone) {
      addPhone(phone);
      continue;
    }
    const employee = matchEmployee(raw, employees);
    if (employee) {
      addPerson(employee.id);
      continue;
    }
    const contact = matchContact(raw, contacts);
    if (contact) {
      addPhone(normalizePhoneDigits(contact.phone));
    }
  }

  if (phones.length > 0) {
    return phones;
  }
  if (people.length > 0) {
    return people;
  }
  if (named.length > 0 || !fallbackId) {
    return [];
  }
  return [fallbackId];
}

/** Nested clocks: empty ping → actor only when the item sits on the speaker's book. */
function nestedReminderPingFallback(
  ownerEmployeeId: string,
  actorId: string,
): string | null {
  return ownerEmployeeId === actorId ? actorId : null;
}

export function formatPingLabel(
  value: string,
  employees: PublicEmployee[],
): string {
  const employee = employees.find((row) => row.id === value);
  if (employee) {
    return employee.nickname?.trim() || employee.name;
  }
  const digits = value.replace(/\D/g, "");
  return digits.length >= 4 ? `…${digits.slice(-4)}` : value.slice(0, 8);
}

function destPhoneToken(raw: string): string | null {
  const trimmed = raw.trim();
  if (!looksLikePhone(trimmed) || /[A-Za-z\u0590-\u05FF]/.test(trimmed)) {
    return null;
  }
  return normalizePhoneDigits(trimmed);
}

export function unknownDestNames(
  reminder: Pick<LlmReminderAction, "ping"> & { targets?: string[] },
  employees: PublicEmployee[],
  contacts: SpeakerContact[] = [],
): string[] {
  const named = [
    ...reminder.ping,
    ...(reminder.targets ?? []),
  ];
  const unknown: string[] = [];
  for (const raw of named) {
    if (
      destPhoneToken(raw) ||
      matchEmployee(raw, employees) ||
      matchContact(raw, contacts)
    ) {
      continue;
    }
    if (raw.trim()) {
      unknown.push(raw.trim());
    }
  }
  return unknown;
}

function ownerIdFor(
  reminder: LlmReminderAction,
  employees: PublicEmployee[],
  fallbackId: string,
): string {
  const named = reminder.targets
    .map((name) => matchEmployee(name, employees)?.id)
    .find(Boolean);
  return named ?? fallbackId;
}

/** An update that only (de)attaches files — the clock itself stays as it is. */
export function isAttachmentOnlyReminderUpdate(reminder: LlmReminderAction): boolean {
  return (
    Boolean(reminder.attachmentIds?.length || reminder.detachAttachmentIds?.length) &&
    !reminder.time.trim() &&
    !reminder.date.trim() &&
    !(typeof reminder.inSeconds === "number" && reminder.inSeconds > 0) &&
    reminder.recurrence === undefined &&
    !reminder.text.trim() &&
    !reminder.everyCount &&
    !(reminder.weekdays && reminder.weekdays.length > 0) &&
    reminder.ping.every((part) => !String(part).trim())
  );
}

/** F27: content/compose/attachment rewrite on an existing foreign clock. */
function reminderSensitiveFieldsChanged(
  reminder: LlmReminderAction,
  existing: {
    messageText?: string | null;
    composeAtFire?: boolean | null;
    composeSource?: string | null;
    composePlace?: string | null;
  } | null,
): boolean {
  if (!existing) {
    return false;
  }
  if (reminder.text.trim() && reminder.text.trim() !== String(existing.messageText ?? "").trim()) {
    return true;
  }
  if (reminder.compose === true && existing.composeAtFire !== true) {
    return true;
  }
  if (
    reminder.composeSource?.trim() &&
    reminder.composeSource.trim() !== String(existing.composeSource ?? "").trim()
  ) {
    return true;
  }
  if (
    reminder.composePlace?.trim() &&
    reminder.composePlace.trim() !== String(existing.composePlace ?? "").trim()
  ) {
    return true;
  }
  if ((reminder.attachmentIds?.length ?? 0) > 0) {
    return true;
  }
  if ((reminder.detachAttachmentIds?.length ?? 0) > 0) {
    return true;
  }
  return false;
}

export async function applyReminders(input: {
  userId: string;
  actor: PublicEmployee;
  employees: PublicEmployee[];
  reminders: LlmReminderAction[];
  contacts?: SpeakerContact[];
  /** Reminder ids already cancelled this turn (e.g. list-remove cascade). */
  alreadyCancelledReminderIds?: Iterable<string>;
  /**
   * Stage 6 / F3: Class V authorized — stamp highRiskAuthorizedAt so foreign
   * ping clocks may fire.
   */
  highRiskAuthorized?: boolean;
  /**
   * F3: Gate signal-allowed foreign remind(s) this turn (or Class V).
   * Stamps foreign clocks so fire is not silently suppressed (Gap A).
   */
  foreignClockAuthorized?: boolean;
  /** Optional clock for create-turn UWM bootstrap (tests / deterministic arm). */
  now?: Date;
  /**
   * F5b: invoked immediately after each successful new reminder.create (!existing).
   * Exact created row id only — never update/reuse/occurrence/nested clocks.
   */
  onCreatedAdd?: (id: string) => void;
}): Promise<{
  removed: string[];
  missed: string[];
  /** Worker tasks soft-deleted when a clock cascade ran this turn. */
  removedWorkerTasks: CascadedWorkerTask[];
  saved: Array<{
    id: string;
    item: string;
    itemKey: string;
    itemLabel: string;
    fireAt: string;
    ping?: string;
    sameTimeOthers?: string[];
    composeAtFire?: boolean;
    /** True when the saved row has a non-null compose_condition (WATCH family). */
    hasComposeCondition?: boolean;
    /**
     * Echo of ACTION reminders[].item_id for join linking (exact id match only —
     * not array-order zip).
     */
    requestedItemId?: string;
    /** UWM create-turn bootstrap (time_before_event watches only). */
    uwmBootstrap?: UwmBootstrapSaved;
  }>;
  skipped: Array<{
    item: string;
    reason: ReminderSkipReason;
    dest?: string;
  }>;
  changes: ReminderChange[];
  attachmentOutcome: AttachmentApplyOutcome;
}> {
  const contacts = input.contacts ?? [];
  const alreadyCancelled = new Set(
    [...(input.alreadyCancelledReminderIds ?? [])]
      .map((id) => id.trim())
      .filter(Boolean),
  );
  const removed: string[] = [];
  const missed: string[] = [];
  const removedWorkerTasks: CascadedWorkerTask[] = [];
  const seenWorkerTaskIds = new Set<string>();
  const pushCascadedTasks = (tasks: CascadedWorkerTask[]) => {
    for (const task of tasks) {
      if (seenWorkerTaskIds.has(task.id)) {
        continue;
      }
      seenWorkerTaskIds.add(task.id);
      removedWorkerTasks.push(task);
    }
  };
  const changes: ReminderChange[] = [];
  let attachmentOutcome = emptyAttachmentOutcome();
  const saved: Array<{
    id: string;
    item: string;
    itemKey: string;
    itemLabel: string;
    fireAt: string;
    ping?: string;
    sameTimeOthers?: string[];
    composeAtFire?: boolean;
    hasComposeCondition?: boolean;
    requestedItemId?: string;
    uwmBootstrap?: UwmBootstrapSaved;
  }> = [];
  const skipped: Array<{
    item: string;
    reason: ReminderSkipReason;
    dest?: string;
  }> = [];
  if (!prisma.reminder) {
    for (const reminder of input.reminders.filter((row) => row.action !== "remove")) {
      skipped.push({ item: reminder.item.trim(), reason: "db" });
    }
    return {
      removed,
      missed,
      removedWorkerTasks,
      saved,
      skipped,
      changes,
      attachmentOutcome,
    };
  }
  for (const reminder of input.reminders) {
    if (reminder.action === "remove") {
      const reminderId = reminder.reminderId.trim();
      if (!reminderId) {
        if (reminder.item.trim()) {
          missed.push(reminder.item.trim());
        }
        continue;
      }
      const cancelled = await cancelActiveReminderById(
        input.userId,
        reminderId,
      );
      if (cancelled) {
        removed.push(cancelled.label);
        alreadyCancelled.add(reminderId);
        pushCascadedTasks(cancelled.removedWorkerTasks);
        changes.push({
          action: "remove",
          id: reminderId,
          label: cancelled.label,
          fireAt: formatJerusalemDateTime(cancelled.fireAt),
          involvedIds: cancelled.involvedIds,
        });
      } else if (alreadyCancelled.has(reminderId)) {
        // Same-turn list cascade already cancelled this clock — not a miss.
        removed.push(reminder.item.trim() || reminderId);
      } else {
        missed.push(reminder.item.trim() || reminderId);
      }
      continue;
    }

    const reminderId = reminder.reminderId.trim();
    const key = itemKey(reminder.item);
    if (reminder.action === "update" && !reminderId) {
      skipped.push({ item: reminder.item.trim() || "(missing reminder_id)", reason: "db" });
      continue;
    }
    if (reminder.action === "update" && reminder.occurrenceChange) {
      try {
        const applied = await applyReminderOccurrenceChange({
          userId: input.userId,
          actorEmployeeId: input.actor.id,
          reminderId,
          change: reminder.occurrenceChange,
        });
        if (!applied) {
          missed.push(reminder.item.trim() || reminderId);
          continue;
        }
        if (applied.fireAt) {
          const fireLabel = formatJerusalemDateTime(applied.fireAt);
          saved.push({
            id: applied.id,
            item: reminder.item.trim(),
            itemKey: applied.itemKey,
            itemLabel: applied.label,
            fireAt: fireLabel,
            ping: applied.pingIds.map((id) => formatPingLabel(id, input.employees)).join(","),
          });
          changes.push({
            action: "update",
            id: applied.id,
            label: applied.label,
            fireAt: fireLabel,
            involvedIds: applied.involvedIds,
          });
        } else {
          removed.push(applied.label);
          changes.push({
            action: "remove",
            id: applied.id,
            label: applied.label,
            fireAt: formatJerusalemDateTime(applied.previousFireAt),
            involvedIds: applied.involvedIds,
          });
        }
      } catch {
        skipped.push({ item: reminder.item.trim() || reminderId, reason: "db" });
      }
      continue;
    }
    if (reminder.action === "update" && isAttachmentOnlyReminderUpdate(reminder)) {
      const clock = await prisma.reminder.findFirst({
        where: { id: reminderId, userId: input.userId, status: "active" },
        select: { id: true },
      });
      if (!clock) {
        missed.push(reminder.item.trim() || reminderId);
        continue;
      }
      attachmentOutcome = mergeAttachmentOutcomes(
        attachmentOutcome,
        await applyAttachmentLinks({
          actorId: input.actor.id,
          target: { reminderId: clock.id },
          attachmentIds: reminder.attachmentIds,
          detachIds: reminder.detachAttachmentIds,
        }),
      );
      continue;
    }
    if (reminder.action === "add" && !key) {
      continue;
    }
    if (reminderRepeatsSubHourly(reminder)) {
      skipped.push({ item: reminder.item.trim() || reminderId, reason: "too_frequent" });
      continue;
    }

    const rows = await prisma.reminder.findMany({
      where: { userId: input.userId, status: "active" },
    });
    // Update only by reminder_id. Add always creates — never reuse a clock by label.
    const existing =
      reminder.action === "update" && reminderId
        ? rows.find((row) => row.id === reminderId)
        : undefined;
    // Clocks stay on the speaker who created them; do not re-scope by targets.
    const ownerId = existing?.ownerId ?? input.actor.id;

    const canReuseClock = canReuseExistingReminderClock(reminder, Boolean(existing));

    const existingAnchor =
      existing && "scheduleAnchor" in existing
        ? String((existing as { scheduleAnchor?: string }).scheduleAnchor ?? "")
        : "";
    const existingOffset =
      existing && "scheduleOffsetMinutes" in existing
        ? Number(
            (existing as { scheduleOffsetMinutes?: number }).scheduleOffsetMinutes ??
              0,
          )
        : 0;
    const existingPlaceEarly =
      existing && "composePlace" in existing
        ? String((existing as { composePlace?: string }).composePlace ?? "")
        : "";

    let scheduleAnchor =
      reminder.scheduleAnchor === "jewish_candles" ||
      reminder.scheduleAnchor === "external_event"
        ? reminder.scheduleAnchor
        : canReuseClock &&
            (existingAnchor === "jewish_candles" ||
              existingAnchor === "external_event")
          ? existingAnchor
          : "";
    const rawOffset = Number(reminder.scheduleOffsetMinutes ?? 0);
    let scheduleOffsetMinutes =
      reminder.scheduleAnchor === "jewish_candles" ||
      reminder.scheduleAnchor === "external_event" ||
      rawOffset !== 0
        ? rawOffset
        : canReuseClock
          ? existingOffset
          : 0;
    let schedulePlace = (
      reminder.composePlace.trim() ||
      (canReuseClock && scheduleAnchor ? existingPlaceEarly : "") ||
      ""
    )
      .trim()
      .slice(0, 255);

    const earlyScheduleTzRaw = String(reminder.scheduleTimeZone ?? "").trim();
    const existingScheduleTzEarly =
      existing && "scheduleTimeZone" in existing
        ? (existing as { scheduleTimeZone?: string | null }).scheduleTimeZone
        : null;
    const effectiveScheduleTz = isValidIanaTimeZone(earlyScheduleTzRaw)
      ? earlyScheduleTzRaw
      : isValidIanaTimeZone(existingScheduleTzEarly)
        ? existingScheduleTzEarly!
        : JERUSALEM_TIME_ZONE;

    // Event-relative clocks: engine fills fire_at (no wall time/in).
    let recurring =
      reminder.recurrence &&
      scheduleAnchor !== "jewish_candles" &&
      scheduleAnchor !== "external_event"
        ? resolveRecurringFireAt(
            reminder.recurrence,
            reminder.date,
            reminder.time,
            input.now ?? new Date(),
            reminder.inSeconds,
            effectiveScheduleTz,
          )
        : null;
    const interval =
      reminder.recurrence ||
      scheduleAnchor === "jewish_candles" ||
      scheduleAnchor === "external_event"
        ? null
        : intervalOf(reminder);
    let fireAt: Date | null = null;

    if (scheduleAnchor === "jewish_candles") {
      if (!schedulePlace) {
        skipped.push({ item: reminder.item.trim(), reason: "no_place" });
        continue;
      }
      fireAt = await nextCandleLighting({
        place: schedulePlace,
        offsetMinutes: scheduleOffsetMinutes,
      });
      if (!fireAt) {
        skipped.push({ item: reminder.item.trim(), reason: "anchor_failed" });
        continue;
      }
      // One-shot by default. Weekly only when the model sent weekly (כל שישי).
      recurring =
        reminder.recurrence && reminder.recurrence.freq === "weekly"
          ? { fireAt, recurrence: reminder.recurrence }
          : null;
    } else if (scheduleAnchor === "external_event") {
      if (!schedulePlace) {
        skipped.push({ item: reminder.item.trim(), reason: "no_place" });
        continue;
      }
      const { eventAtIso } = decodeExternalEventPlace(schedulePlace);
      fireAt = fireAtFromExternalEvent(eventAtIso, scheduleOffsetMinutes);
      if (!fireAt) {
        skipped.push({ item: reminder.item.trim(), reason: "anchor_failed" });
        continue;
      }
      recurring = null;
    } else {
      fireAt = reminder.recurrence
        ? (recurring?.fireAt ?? null)
        : resolveReminderFireAt(
            reminder.date,
            reminder.time,
            input.now ?? new Date(),
            reminder.inSeconds,
            interval,
            effectiveScheduleTz,
          );
    }

    if (!fireAt && canReuseClock && existing) {
      fireAt = existing.fireAt;
    }
    // Pure event-driven watches (triggerMode:"event") intentionally have no periodic polling schedule.
    // Park fireAt at the post-`until` expiration boundary (if bounded) or +365d so fireDueReminders
    // skips polling while triggerMonitoringEvent / triggerExternalMonitoringEvent fire immediately.
    if (!fireAt && reminder.composeCondition?.triggerMode === "event") {
      const nowBase = input.now ?? new Date();
      const untilYmd = reminder.composeCondition.lifecycle?.until;
      const mUntil = untilYmd?.match(/^(\d{4})-(\d{2})-(\d{2})$/);
      if (mUntil) {
        fireAt = addZonedDays(
          zonedWallTimeToDate(
            Number(mUntil[1]),
            Number(mUntil[2]),
            Number(mUntil[3]),
            0,
            1,
            0,
            effectiveScheduleTz,
          ),
          1,
          effectiveScheduleTz,
        );
      } else {
        fireAt = new Date(nowBase.getTime() + 365 * 24 * 60 * 60_000);
      }
    }
    if (!fireAt) {
      skipped.push({ item: reminder.item.trim(), reason: "no_time" });
      continue;
    }

    // ESD / explicit item_id: reuse active join+fingerprint instead of a second clock.
    const softLinkItemId =
      typeof reminder.itemId === "string" ? reminder.itemId.trim() : "";
    if (
      !existing &&
      reminder.action === "add" &&
      LINK_UUID_RE.test(softLinkItemId)
    ) {
      // Resolve ping first so F matches DB reload (ids, not spoken names).
      const pingIdsForReuse = resolveReminderPingDestinations(
        reminder,
        input.employees,
        input.actor.id,
        contacts,
      );
      const fp = fingerprintFromReminderAction({
        itemId: softLinkItemId,
        reminder,
        fireAt,
        hasExplicitTime: Boolean(String(reminder.time ?? "").trim()),
        pingKeys: [...pingIdsForReuse].map(String).sort(),
      });
      const existingFp = await loadActiveFingerprintsForItem(
        softLinkItemId,
        input.userId,
      );
      const decision = decideCreateOrReuseClock({
        itemId: softLinkItemId,
        fingerprint: fp,
        existing: existingFp,
      });
      if (decision.action === "reuse") {
        const joinOwner = prisma.employeeListItemReminderLink?.findUnique
          ? await prisma.employeeListItemReminderLink.findUnique({
              where: { reminderId: decision.reminderId },
              select: { listItemId: true },
            })
          : null;
        const steal = decideReuseWithoutSteal({
          targetItemId: softLinkItemId,
          reminderId: decision.reminderId,
          joinOwnerItemId: joinOwner?.listItemId ?? null,
        });
        if (steal === "refuse_steal") {
          skipped.push({ item: reminder.item.trim(), reason: "db" });
          continue;
        }
        if (steal === "link_orphan") {
          await insertItemReminderLink({
            listItemId: softLinkItemId,
            reminderId: decision.reminderId,
          });
        }
        const key = reminder.item.trim().slice(0, 255) || "reminder";
        const label = reminder.item.trim().slice(0, 255) || key;
        saved.push({
          id: decision.reminderId,
          item: reminder.item.trim(),
          itemKey: key,
          itemLabel: label,
          fireAt: formatJerusalemDateTime(fireAt),
          ping: pingIdsForReuse
            .map((id) => formatPingLabel(id, input.employees))
            .join(","),
          requestedItemId: softLinkItemId,
        });
        continue;
      }
    }

    let pingIds = resolveReminderPingDestinations(
      reminder,
      input.employees,
      input.actor.id,
      contacts,
    );
    const pingOmitted =
      reminder.ping.every((part) => !String(part).trim()) &&
      !(reminder.targets ?? []).some((part) => String(part).trim());
    // On update, empty ping must keep the existing destination — otherwise
    // resolve falls back to the speaker and the send goes to the wrong phone.
    if (existing && canReuseClock && pingOmitted) {
      pingIds = Array.isArray(existing.pingIds)
        ? existing.pingIds.map(String)
        : [];
    } else if (pingIds.length === 0 && existing && canReuseClock) {
      pingIds = Array.isArray(existing.pingIds)
        ? existing.pingIds.map(String)
        : [];
    }
    if (pingIds.length === 0) {
      skipped.push({
        item: reminder.item.trim(),
        reason: "no_phone",
        dest: unknownDestNames(reminder, input.employees, contacts).join(", "),
      });
      continue;
    }

    const aboutNamed = (reminder.about ?? []).some((part) => String(part).trim());
    let aboutIds = resolveReminderAboutIds(reminder, input.employees);
    if (existing && canReuseClock && !aboutNamed) {
      aboutIds = Array.isArray(existing.aboutIds)
        ? existing.aboutIds.map(String)
        : [];
    }

    try {
      const owned = rows.filter((row) => row.ownerId === ownerId);
      const stopsRule = reminder.recurrence === null;
      const nextRepeat = recurring
        ? legacyRepeatFor(recurring.recurrence)
        : interval
          ? serializeReminderRepeat(interval)
          : existing && canReuseClock && !stopsRule
            ? existing.repeat
            : serializeReminderRepeat(null);
      const keepsRule =
        !recurring && !interval && !stopsRule && Boolean(existing && canReuseClock);
      const hadRule = Boolean(existing && "recurrence" in existing && existing.recurrence);
      const ruleFields = recurring
        ? {
            recurrence: serializeRecurrence(recurring.recurrence) as Prisma.InputJsonValue,
            occurrencesFired: 0,
          }
        : hadRule && !keepsRule
          ? { recurrence: Prisma.DbNull, occurrencesFired: 0 }
          : {};
      const nextTextRaw = reminder.text.trim()
        ? reminder.text.trim().slice(0, 4096)
        : existing && canReuseClock
          ? existing.messageText
          : "";
      // Never persist Lucy's internal «להזכיר ל…» as the human ping label/body.
      const pingFields = sanitizeReminderPingFields({
        item: (existing?.itemLabel ?? reminder.item.trim()).slice(0, 255),
        text: nextTextRaw,
      });
      const label = (
        pingFields.item ||
        pingFields.text ||
        reminder.item.trim()
      ).slice(0, 255);
      const nextText = pingFields.text.slice(0, 4096);
      const nextCompose =
        canReuseClock && existing
          ? reminder.compose || existing.composeAtFire
          : reminder.compose;
      const existingSource =
        existing && "composeSource" in existing
          ? String(existing.composeSource ?? "")
          : "";
      const COMPOSE_SOURCES = new Set([
        "git_log",
        "saved_data",
        "weather",
        "market",
        "mashov",
        "smartschool",
        "jewish",
        "places",
        "flights",
        "routes",
        "sports",
      ]);
      const nextSource = COMPOSE_SOURCES.has(reminder.composeSource)
        ? reminder.composeSource
        : COMPOSE_SOURCES.has(existingSource)
          ? existingSource
          : "";
      const existingLookback =
        existing && "composeLookbackHours" in existing
          ? Number(
              (existing as { composeLookbackHours?: number }).composeLookbackHours ??
                0,
            )
          : 0;
      const nextLookback =
        nextSource === "git_log"
          ? reminder.composeLookbackHours > 0
            ? reminder.composeLookbackHours
            : canReuseClock && existingLookback > 0
              ? existingLookback
              : // One-shot digests default to a week window so they never stamp last_report_sha.
                nextRepeat === "once"
                ? 168
                : 0
          : 0;
      const existingPlace =
        existing && "composePlace" in existing
          ? String((existing as { composePlace?: string }).composePlace ?? "")
          : "";
      const nextPlace =
        nextSource === "weather" ||
        nextSource === "market" ||
        nextSource === "mashov" ||
        nextSource === "smartschool" ||
        nextSource === "sports" ||
        scheduleAnchor === "jewish_candles" ||
        scheduleAnchor === "external_event"
          ? (schedulePlace ||
              reminder.composePlace.trim() ||
              (canReuseClock ? existingPlace : "") ||
              "")
              .trim()
              .slice(0, 255)
          : "";
      const nextScheduleAnchor =
        scheduleAnchor === "jewish_candles" ||
        scheduleAnchor === "external_event"
          ? scheduleAnchor
          : canReuseClock && existingAnchor && !reminder.scheduleAnchor
            ? existingAnchor
            : "";
      const nextScheduleOffset =
        scheduleAnchor === "jewish_candles" ||
        scheduleAnchor === "external_event" ||
        rawOffset !== 0
          ? scheduleOffsetMinutes
          : canReuseClock
            ? existingOffset
            : 0;
      const existingCondition =
        existing &&
        "composeCondition" in existing &&
        existing.composeCondition != null &&
        typeof existing.composeCondition === "object"
          ? (existing.composeCondition as Prisma.InputJsonValue)
          : null;
      const nextCondition: Prisma.InputJsonValue | typeof Prisma.DbNull =
        reminder.composeCondition != null
          ? (reminder.composeCondition as Prisma.InputJsonValue)
          : canReuseClock && existingCondition != null
            ? existingCondition
            : Prisma.DbNull;
      const existingWatchOnce =
        existing && "watchOnce" in existing
          ? Boolean((existing as { watchOnce?: boolean }).watchOnce)
          : false;
      const hasComposeCondition = nextCondition !== Prisma.DbNull;
      const recurringFreq =
        recurring?.recurrence?.freq ??
        (typeof reminder.recurrence?.freq === "string"
          ? reminder.recurrence.freq
          : null);
      const proposedWatchOnce =
        reminder.watchOnce === true
          ? true
          : reminder.watchOnce === false
            ? false
            : canReuseClock
              ? existingWatchOnce
              : defaultWatchOnceForCondition({
                  hasComposeCondition,
                  recurrenceFreq: recurringFreq,
                });
      // market_price: (1) force watch_once for target-arrival eq — separate from
      // op rewrite; (2) normalize eq→lte/gte from live quote. Explicit ops keep
      // proposed watch_once. Never WhatsApp on create (baseline only).
      let resolvedCondition = nextCondition;
      const rawMarketGate =
        resolvedCondition !== Prisma.DbNull
          ? conditionFromReminderJson(resolvedCondition)
          : null;
      const lifecycleMode = rawMarketGate?.lifecycle?.mode;
      const nextWatchOnce =
        lifecycleMode === "one_time"
          ? true
          : lifecycleMode === "continuous" || lifecycleMode === "bounded"
            ? false
            : resolveWatchOnceForWebMonitor({
                condition: rawMarketGate,
                proposedWatchOnce: resolveWatchOnceForMarketCondition({
                  condition: rawMarketGate,
                  proposedWatchOnce,
                }),
                watchOnceExplicit:
                  reminder.watchOnce === true || reminder.watchOnce === false,
              });
      const existingScheduleTimeZone =
        existing &&
        "scheduleTimeZone" in existing &&
        typeof (existing as { scheduleTimeZone?: unknown }).scheduleTimeZone === "string"
          ? ((existing as { scheduleTimeZone: string }).scheduleTimeZone.trim() || null)
          : null;
      const nextScheduleTimeZone: string | null =
        reminder.scheduleTimeZone && isValidIanaTimeZone(reminder.scheduleTimeZone)
          ? reminder.scheduleTimeZone.trim()
          : existingScheduleTimeZone;
      const existingWallClockIntent =
        existing &&
        "wallClockIntent" in existing &&
        typeof (existing as { wallClockIntent?: unknown }).wallClockIntent === "string"
          ? ((existing as { wallClockIntent: string }).wallClockIntent.trim() || null)
          : null;
      const nextWallClockIntent: string | null =
        reminder.wallClockIntent ?? existingWallClockIntent;
      if (rawMarketGate?.type === "market_price") {
        const place = (nextPlace || reminder.composePlace || "")
          .split(",")[0]
          ?.trim();
        if (place) {
          try {
            const quote = await fetchQuote(place);
            const live =
              quote?.price != null && Number.isFinite(quote.price)
                ? quote.price
                : null;
            if (live != null) {
              const normalized = normalizeMarketPriceForLiveQuote({
                condition: rawMarketGate,
                livePrice: live,
                alertWhileHolding: nextWatchOnce === false,
              });
              if (normalized.changed) {
                resolvedCondition =
                  normalized.condition as Prisma.InputJsonValue;
              }
            }
          } catch {
            // Quote unavailable — keep model op; baseline/fire will retry.
          }
        }
      }
      const existingAspects =
        existing &&
        "composeAspects" in existing &&
        Array.isArray((existing as { composeAspects?: unknown }).composeAspects)
          ? ((existing as { composeAspects: unknown[] }).composeAspects
              .map((entry) => String(entry ?? "").trim().toLowerCase())
              .filter(Boolean) as string[])
          : [];
      const nextAspects =
        Array.isArray(reminder.composeAspects) &&
        reminder.composeAspects.length > 0
          ? reminder.composeAspects
              .map((entry) => String(entry ?? "").trim().toLowerCase())
              .filter(Boolean)
              .slice(0, 12)
          : canReuseClock && existingAspects.length > 0
            ? existingAspects
            : [];
      const nextAspectsJson: Prisma.InputJsonValue | typeof Prisma.DbNull =
        nextAspects.length > 0
          ? (nextAspects as Prisma.InputJsonValue)
          : Prisma.DbNull;
      const composeAtFire =
        nextCompose ||
        nextSource === "git_log" ||
        nextSource === "saved_data" ||
        nextSource === "weather" ||
        nextSource === "market" ||
        nextSource === "mashov" ||
        nextSource === "smartschool" ||
        resolvedCondition !== Prisma.DbNull;
      const foreignPing = isHumanActorForeignPingClock({
        actorId: input.actor.id,
        pingIds,
        employees: input.employees,
      });
      const clockAuthorized =
        Boolean(input.highRiskAuthorized) ||
        Boolean(input.foreignClockAuthorized);
      // F3: stamp when Gate/V authorized foreign; F27: clear stamp on ungated
      // sensitive rewrite of an existing foreign clock (fail-closed at fire).
      const sensitiveRewrite =
        Boolean(existing) &&
        foreignPing &&
        !clockAuthorized &&
        reminderSensitiveFieldsChanged(reminder, existing);
      const authStamp = clockAuthorized
        ? { highRiskAuthorizedAt: new Date() }
        : sensitiveRewrite
          ? { highRiskAuthorizedAt: null }
          : foreignPing && !existing
            ? {} // should not create ungated foreign — leave unstamped (suppress)
            : {};
      // P0 Watch→Action package: only with a compose condition; owner-only.
      const existingPackage =
        existing && "onTriggerActions" in existing
          ? parseWatchTriggerPackage(
              (existing as { onTriggerActions?: unknown }).onTriggerActions,
            )
          : null;
      let nextOnTriggerActions: Prisma.InputJsonValue | typeof Prisma.DbNull =
        Prisma.DbNull;
      let resetOnTriggerExec = false;
      if (resolvedCondition === Prisma.DbNull) {
        nextOnTriggerActions = Prisma.DbNull;
        resetOnTriggerExec = Boolean(existingPackage);
      } else if (reminder.onTriggerActions === null) {
        nextOnTriggerActions = Prisma.DbNull;
        resetOnTriggerExec = Boolean(existingPackage);
      } else if (reminder.onTriggerActions !== undefined) {
        const normalized = await normalizeWatchTriggerPackage({
          raw: reminder.onTriggerActions,
          actorEmployeeId: input.actor.id,
          ownerEmployeeId: ownerId,
        });
        if (!normalized.ok) {
          skipped.push({
            item: reminder.item.trim() || label,
            reason: "db",
            dest: `on_trigger:${normalized.reason}`,
          });
          continue;
        }
        nextOnTriggerActions = packageToPrismaJson(normalized.package);
        // Preserve incomplete event ledger across package edits — never wipe
        // outstanding fingerprints silently. Clear only when package/condition
        // is removed (branches above).
        resetOnTriggerExec = false;
      } else if (canReuseClock && existingPackage) {
        nextOnTriggerActions = packageToPrismaJson(existingPackage);
      } else {
        nextOnTriggerActions = Prisma.DbNull;
      }
      const parsedCondition =
        resolvedCondition !== Prisma.DbNull
          ? conditionFromReminderJson(resolvedCondition)
          : null;
      const isWebMonitor = parsedCondition?.type === "web_monitor";
      const existingMonitorState =
        existing &&
        "monitorState" in existing &&
        (existing as { monitorState?: unknown }).monitorState != null &&
        typeof (existing as { monitorState?: unknown }).monitorState ===
          "object"
          ? ((existing as { monitorState: unknown }).monitorState as Record<
              string,
              unknown
            >)
          : null;
      let nextMonitorState: Prisma.InputJsonValue | typeof Prisma.DbNull =
        Prisma.DbNull;
      if (isWebMonitor && parsedCondition?.type === "web_monitor") {
        let sourcePlan: unknown =
          existingMonitorState && "sourcePlan" in existingMonitorState
            ? existingMonitorState.sourcePlan
            : undefined;
        // Fresh create or missing plan → run SourceSelector (Phase 2).
        if (!existing || sourcePlan == null) {
          try {
            sourcePlan = await selectSourcesForWatch(
              parsedCondition as LlmWebMonitorCondition,
            );
          } catch {
            sourcePlan = undefined;
          }
        }
        nextMonitorState = {
          version: 1,
          items:
            existingMonitorState &&
            existingMonitorState.items &&
            typeof existingMonitorState.items === "object"
              ? existingMonitorState.items
              : {},
          ...(sourcePlan != null ? { sourcePlan } : {}),
        } as Prisma.InputJsonValue;
      } else if (existing && !isWebMonitor) {
        nextMonitorState = Prisma.DbNull;
      }
      const row = existing
        ? await prisma.reminder.update({
            where: { id: existing.id },
            data: {
              itemLabel: label,
              listType: reminder.listType || existing.listType,
              fireAt,
              repeat: nextRepeat,
              ...ruleFields,
              pingIds,
              aboutIds,
              messageText: nextText,
              composeAtFire,
              composeSource: nextSource,
              composeLookbackHours: nextLookback,
              composePlace: nextPlace,
              scheduleAnchor: nextScheduleAnchor,
              scheduleOffsetMinutes: nextScheduleOffset,
              scheduleTimeZone: nextScheduleTimeZone,
              wallClockIntent: nextWallClockIntent,
              composeCondition: resolvedCondition,
              watchOnce: nextWatchOnce,
              composeAspects: nextAspectsJson,
              onTriggerActions: nextOnTriggerActions,
              monitorState: nextMonitorState,
              ...(resetOnTriggerExec
                ? { onTriggerExec: Prisma.DbNull }
                : {}),
              ...authStamp,
            },
          })
        : await prisma.reminder.create({
            data: {
              userId: input.userId,
              ownerId,
              actorId: input.actor.id,
              itemKey: key,
              itemLabel: label,
              listType: reminder.listType,
              fireAt,
              repeat: nextRepeat,
              ...ruleFields,
              pingIds,
              aboutIds,
              messageText: nextText,
              composeAtFire,
              composeSource: nextSource,
              composeLookbackHours: nextLookback,
              composePlace: nextPlace,
              scheduleAnchor: nextScheduleAnchor,
              scheduleOffsetMinutes: nextScheduleOffset,
              scheduleTimeZone: nextScheduleTimeZone,
              wallClockIntent: nextWallClockIntent,
              composeCondition: resolvedCondition,
              watchOnce: nextWatchOnce,
              composeAspects: nextAspectsJson,
              onTriggerActions: nextOnTriggerActions,
              monitorState: nextMonitorState,
              ...authStamp,
            },
          });
      // F5b progress: only brand-new creates (not update/reuse).
      if (!existing && typeof input.onCreatedAdd === "function" && row?.id) {
        try {
          input.onCreatedAdd(String(row.id));
        } catch {
          // Progress hook must never fail the apply path.
        }
      }
      const linkedWorkerItemId =
        "workerItemId" in row && typeof row.workerItemId === "string"
          ? row.workerItemId
          : existing &&
              "workerItemId" in existing &&
              typeof existing.workerItemId === "string"
            ? existing.workerItemId
            : null;
      if (existing) {
        await shareWorkerTaskWithPingRecipients({
          workerItemId: linkedWorkerItemId,
          ownerId,
          pingIds,
        });
      }
      attachmentOutcome = mergeAttachmentOutcomes(
        attachmentOutcome,
        await applyAttachmentLinks({
          actorId: input.actor.id,
          target: { reminderId: row.id },
          attachmentIds: reminder.attachmentIds,
          detachIds: reminder.detachAttachmentIds,
        }),
      );
      await syncLinkedWorkerTaskClock({
        reminderId: row.id,
        workerItemId: linkedWorkerItemId,
        fireAt,
        rule: recurring
          ? recurring.recurrence
          : "recurrence" in ruleFields
            ? null
            : undefined,
      });
      if (resolvedCondition !== Prisma.DbNull) {
        const subjectId =
          (Array.isArray(pingIds) && typeof pingIds[0] === "string"
            ? pingIds[0]
            : null) || ownerId;
        // Baseline only — never bump fireAt to now; first check is the next
        // scheduled poll. Level (watch_once:false) stamps holding; edge stamps
        // idle when already holding so that next poll can edge-send once.
        await seedWatchBaseline({
          reminderId: row.id,
          composeSource: nextSource,
          composePlace: nextPlace,
          composeCondition: resolvedCondition,
          composeAspects: nextAspects,
          subjectEmployeeId: subjectId,
          repeat: nextRepeat,
          alertWhileHolding:
            rawMarketGate != null
              ? resolveWatchNotifyMode({
                  condition: rawMarketGate,
                  watchOnce: nextWatchOnce,
                }) === "level"
              : nextWatchOnce === false,
        }).catch(() => null);
      }
      await recordAuditEvent({
        userId: input.userId,
        actorEmployeeId: input.actor.id,
        action: "reminder_save",
        entityType: "Reminder",
        entityId: row.id,
        summary: `${existing ? "update" : "add"} reminder: ${label}`,
        detail: { fireAt: fireAt.toISOString(), pingIds },
      });

      // Create-turn UWM bootstrap: only after Watch row is committed.
      // time_before_event → one suppressNotify poll; arms nextPrecise / dualFireAt.
      let effectiveFireAt = fireAt;
      let uwmBootstrap: UwmBootstrapSaved | undefined;
      const parsedForBootstrap =
        resolvedCondition !== Prisma.DbNull
          ? conditionFromReminderJson(resolvedCondition)
          : null;
      // Bootstrap only on fresh create (not every update) to avoid re-search storms.
      if (
        !existing &&
        conditionHasTimeBeforeEvent(
          parsedForBootstrap?.type === "web_monitor"
            ? parsedForBootstrap
            : null,
        )
      ) {
        const recipientZone = await resolveUwmNoticeRecipientTimeZone({
          pingIds,
          ownerId: row.ownerId,
        });
        try {
          const boot = await bootstrapWebMonitorCreateTurn({
            reminderId: row.id,
            userId: input.userId,
            composeCondition: resolvedCondition,
            watchOnce: nextWatchOnce,
            ...(input.now ? { now: input.now } : {}),
          });
          uwmBootstrap = {
            armStatus: boot.armStatus,
            eventAtIso: boot.eventAtIso,
            eventAtTimeZone: boot.eventAtTimeZone,
            recipientTimeZone: recipientZone.timeZone,
            recipientTimeZoneBasis: recipientZone.basis,
            preciseFireAtIso: boot.preciseFireAtIso,
            fireAtIso: boot.fireAtIso,
            itemTitle: boot.itemTitle,
          };
          if (boot.fireAtIso) {
            const parsedFire = Date.parse(boot.fireAtIso);
            if (Number.isFinite(parsedFire)) {
              effectiveFireAt = new Date(parsedFire);
            }
          }
        } catch {
          uwmBootstrap = {
            armStatus: "poll_failed",
            eventAtIso: null,
            eventAtTimeZone: null,
            recipientTimeZone: recipientZone.timeZone,
            recipientTimeZoneBasis: recipientZone.basis,
            preciseFireAtIso: null,
            fireAtIso: fireAt.toISOString(),
            itemTitle: null,
          };
        }
      }

      const fireLabel = formatJerusalemDateTime(effectiveFireAt);
      const sameTimeOthers = uniqueLabels(
        owned
          .filter(
            (peer) =>
              peer.id !== row.id &&
              formatJerusalemDateTime(peer.fireAt) === fireLabel,
          )
          .map((peer) => peer.itemLabel),
      );
      const requestedItemId =
        typeof reminder.itemId === "string" ? reminder.itemId.trim() : "";
      saved.push({
        id: row.id,
        item: reminder.item.trim(),
        itemKey: key,
        itemLabel: label,
        fireAt: fireLabel,
        ping: pingIds
          .map((id) => formatPingLabel(id, input.employees))
          .join(","),
        ...(sameTimeOthers.length > 0 ? { sameTimeOthers } : {}),
        ...(nextCompose ? { composeAtFire: true } : {}),
        ...(hasComposeCondition ? { hasComposeCondition: true } : {}),
        ...(requestedItemId && LINK_UUID_RE.test(requestedItemId)
          ? { requestedItemId }
          : {}),
        ...(uwmBootstrap ? { uwmBootstrap } : {}),
      });
      if (existing) {
        changes.push({
          action: "update",
          id: reminderId || row.id,
          label,
          fireAt: fireLabel,
          involvedIds: [
            ...new Set([
              ...(await clockInvolvedIds({
                ownerId: existing.ownerId,
                pingIds: existing.pingIds,
                workerItemId: linkedWorkerItemId,
              })),
              ...pingIds,
            ]),
          ],
        });
      }
      scheduleSoon(effectiveFireAt);
    } catch {
      skipped.push({ item: reminder.item.trim(), reason: "db" });
    }
  }
  return {
    removed,
    missed,
    removedWorkerTasks,
    saved,
    skipped,
    changes,
    attachmentOutcome,
  };
}

export function formatReminderDeleteFallback(labels: string[]): string {
  const unique = uniqueLabels(labels);
  if (unique.length === 0) {
    return "מחקתי את התזכורת.";
  }
  if (unique.length === 1) {
    return `מחקתי את התזכורת «${unique[0]}».`;
  }
  return `מחקתי ${unique.length} תזכורות.`;
}

export function formatActiveRemindersReply(
  rows: ReminderSnapshotRow[],
): string {
  const active = rows.filter((row) => row.status === "active");
  if (active.length === 0) {
    return "אין לך תזכורות פעילות.";
  }
  return [
    "התזכורות הפעילות שלך:",
    ...active.map((row) => {
      const cadence = formatReminderIntervalHe(row.repeat);
      return `- ${row.item} (${row.fire_at}${cadence ? `, ${cadence}` : ""})`;
    }),
  ].join("\n");
}

export function reminderIsScheduledSend(
  row: Pick<ReminderSnapshotRow, "ping_ids">,
  speakerId: string,
  speakerPhone?: string | null,
): boolean {
  const dests = row.ping_ids ?? [];
  if (dests.length === 0) {
    return false;
  }
  return dests.some((dest) => {
    if (dest === speakerId) {
      return false;
    }
    if (speakerPhone && phonesMatch(speakerPhone, dest)) {
      return false;
    }
    return true;
  });
}

export function formatTodosReply(input: {
  shopping: string[];
  tasks: string[];
  reminders: ReminderSnapshotRow[];
  speakerId: string;
  speakerPhone?: string | null;
  voice?: "speaker" | "self-female" | "self-male" | "named";
  subjectName?: string;
}): string {
  const shopping = uniqueLabels(input.shopping);
  const tasks = uniqueLabels(input.tasks);
  const listed = [...shopping, ...tasks];
  const selfReminders = input.reminders.filter(
    (row) =>
      row.status === "active" &&
      !reminderIsScheduledSend(row, input.speakerId, input.speakerPhone) &&
      !listed.some((label) => reminderLabelsMatch(row.item, label)),
  );
  const items = [
    ...shopping,
    ...tasks,
    ...selfReminders.map((row) => `${row.item} (${row.fire_at})`),
  ];
  const lines = items.map((item) => `- ${item}`);
  if (input.voice === "self-female" || input.voice === "self-male") {
    const verb = input.voice === "self-female" ? "צריכה" : "צריך";
    if (items.length === 0) {
      return "אין לי כרגע משימות ממתינות.";
    }
    if (items.length === 1) {
      return `אני ${verb} ${items[0]}`;
    }
    return [`אני ${verb}:`, ...lines].join("\n");
  }
  if (items.length === 0) {
    return "אין לך כרגע משימות או קניות ממתינות.";
  }
  if (input.voice === "named" && input.subjectName) {
    return [`מה ש${input.subjectName} צריך לעשות:`, ...lines].join("\n");
  }
  return ["מה שאתה צריך לעשות:", ...lines].join("\n");
}

function uniqueLabels(values: string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const value of values) {
    const label = value.trim();
    const key = label.toLowerCase();
    if (!label || seen.has(key)) {
      continue;
    }
    seen.add(key);
    result.push(label);
  }
  return result;
}

export function formatReminderApplyNotice(result: {
  removed: string[];
  missed: string[];
  saved?: Array<{
    item: string;
    fireAt: string;
    ping?: string;
    sameTimeOthers?: string[];
    composeAtFire?: boolean;
    uwmBootstrap?: UwmBootstrapSaved;
  }>;
  skipped?: Array<{
    item: string;
    reason: ReminderSkipReason;
    dest?: string;
  }>;
}): string {
  const parts: string[] = [];
  // UWM create-turn: engine ack from bootstrap DB truth only.
  for (const row of result.saved ?? []) {
    const boot = row.uwmBootstrap;
    if (!boot) continue;
    const label = row.item.trim() || "המעקב";
    if (
      boot.armStatus === "armed" &&
      boot.eventAtIso &&
      boot.preciseFireAtIso
    ) {
      // Event wall = event-local zone; remind wall = recipient zone (always labeled).
      const eventLabel = formatUwmNoticeWall(
        boot.eventAtIso,
        boot.eventAtTimeZone,
      );
      const remindLabel = formatUwmNoticeWall(
        boot.preciseFireAtIso,
        boot.recipientTimeZone,
      );
      const multiPingNote =
        boot.recipientTimeZoneBasis === "first_of_many"
          ? " (לפי אזור הזמן של הנמען הראשון)"
          : "";
      parts.push(
        `שמרתי מעקב ל«${label}». האירוע ב־${eventLabel}; אזכיר ב־${remindLabel}${multiPingNote}.`,
      );
    } else if (boot.armStatus === "catch_up" && boot.eventAtIso) {
      const eventLabel = formatUwmNoticeWall(
        boot.eventAtIso,
        boot.eventAtTimeZone,
      );
      parts.push(
        `שמרתי מעקב ל«${label}». מועד האירוע (${eventLabel}) כבר בחלון התזכורת — אבדוק מיד בסיבוב הבא. לא נשמרה תזכורת עתידית חדשה.`,
      );
    } else if (boot.armStatus === "too_late" && boot.eventAtIso) {
      const eventLabel = formatUwmNoticeWall(
        boot.eventAtIso,
        boot.eventAtTimeZone,
      );
      parts.push(
        `שמרתי מעקב ל«${label}». מועד האירוע (${eventLabel}) כבר עבר ביחס לחלון התזכורת — לא קבעתי תזכורת מתוארכת.`,
      );
    } else if (boot.armStatus === "poll_failed") {
      parts.push(
        `שמרתי מעקב ל«${label}». לא הצלחתי לאמת מועד עכשיו — אמשיך לבדוק במחזור הבא, בלי תזכורת מתוארכת.`,
      );
    } else {
      parts.push(
        `שמרתי מעקב ל«${label}». עדיין אין מועד מאומת — לא קבעתי תזכורת מתוארכת; אעדכן כשאמצא.`,
      );
    }
  }
  // Other successes: model's response confirms. Keep skip / missed corrections.
  if (result.skipped && result.skipped.length > 0) {
    parts.push(
      result.skipped
        .map((row) =>
          row.reason === "db"
            ? `לא נשמרה «${row.item}» — השמירה נכשלה.`
            : row.reason === "no_phone"
              ? row.dest
                ? `אין לי מספר ל«${row.dest}». מה המספר?`
                : `אין לי מספר ליעד. מה המספר?`
              : row.reason === "too_frequent"
                ? `לא נשמרה «${row.item}» — ${SUB_HOURLY_REFUSAL}`
                : row.reason === "no_place"
                  ? `לא נשמרה «${row.item}» — באיזה יישוב לחשב את הדלקת הנרות?`
                  : row.reason === "anchor_failed"
                    ? `לא נשמרה «${row.item}» — לא הצלחתי לחשב את שעת הדלקת הנרות. נסה שוב בעוד רגע.`
                    : `לא נשמרה «${row.item}» — מתי לשלוח? עכשיו, בעוד X, או שעה קבועה.`,
        )
        .join(" "),
    );
  }
  if (result.missed.length > 0) {
    const labels = result.missed
      .map((row) => row.trim())
      .filter((row) => row && !looksLikeOpaqueId(row));
    parts.push(
      labels.length > 0
        ? `לא נמצאה תזכורת פעילה בשם: ${labels.join(", ")}.`
        : "לא נמצאה תזכורת פעילה.",
    );
  }
  return parts.join(" ");
}

/** UUID / opaque engine ids must never appear in user-facing miss text. */
function looksLikeOpaqueId(value: string): boolean {
  const trimmed = value.trim();
  if (
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
      trimmed,
    )
  ) {
    return true;
  }
  // Compact hex ids (no hyphens) of typical UUID length.
  return /^[0-9a-f]{32}$/i.test(trimmed);
}

export async function listReminderRowsForUser(userId: string) {
  if (!prisma.reminder) {
    return [];
  }
  try {
    // Live clocks only — done/cancelled stay in DB but are never loaded into context.
    return await prisma.reminder.findMany({
      where: { userId, status: "active" },
      orderBy: { fireAt: "asc" },
    });
  } catch (error) {
    if (isMissingTableError(error)) {
      console.error("Reminders table missing");
      return [];
    }
    throw error;
  }
}

export async function listVisibleReminders(
  userId: string,
  employeeId: string,
  employees: PublicEmployee[],
): Promise<ReminderSnapshotRow[]> {
  const rows = await listReminderRowsForUser(userId);
  const names = new Map(employees.map((employee) => [employee.id, displayName(employee)]));
  const digitalOwnerIds = new Set(
    employees
      .filter((employee) => employee.kind === "digital")
      .map((employee) => employee.id),
  );

  return rows
    .filter((row) => {
      const pings = Array.isArray(row.pingIds) ? row.pingIds.map(String) : [];
      return row.ownerId === employeeId || pings.includes(employeeId);
    })
    .map((row) => toReminderSnapshotRow(row, names, null, digitalOwnerIds));
}

export function toReminderSnapshotRow(
  row: {
    id: string;
    itemLabel: string;
    listType: string;
    fireAt: Date;
    repeat: string;
    recurrence?: unknown;
    occurrencesFired?: number;
    pingIds: unknown;
    aboutIds?: unknown;
    ownerId: string;
    workerItemId?: string | null;
    messageText: string;
    composeAtFire?: boolean;
    composeSource?: string;
    composeLookbackHours?: number;
    scheduleTimeZone?: string | null;
    composePlace?: string;
    composeCondition?: unknown;
    watchOnce?: boolean;
    composeAspects?: unknown;
    lastComposedText?: string | null;
    status: string;
    sendStatus?: string;
    sentAt?: Date | null;
    updatedAt?: Date | null;
  },
  names: Map<string, string>,
  occurrenceRange?: ReminderOccurrenceRange | null,
  digitalOwnerIds?: ReadonlySet<string> | null,
): ReminderSnapshotRow {
  const pings = Array.isArray(row.pingIds) ? row.pingIds.map(String) : [];
  const abouts = Array.isArray(row.aboutIds) ? row.aboutIds.map(String) : [];
  const sendStatus =
    row.sendStatus === "sent" || row.sendStatus === "failed"
      ? row.sendStatus
      : "pending";
  const text = row.messageText ?? "";
  const lastComposed = (row.lastComposedText ?? "").trim();
  const changedAt =
    row.status === "done" && row.sentAt
      ? formatJerusalemDateTime(row.sentAt)
      : row.status === "cancelled" && row.updatedAt
        ? formatJerusalemDateTime(row.updatedAt)
        : row.updatedAt && row.status !== "active"
          ? formatJerusalemDateTime(row.updatedAt)
          : null;
  const lookback =
    typeof row.composeLookbackHours === "number" &&
    Number.isFinite(row.composeLookbackHours) &&
    row.composeLookbackHours > 0
      ? row.composeLookbackHours
      : 0;
  const ownerId = String(row.ownerId ?? "").trim();
  const workerItemId =
    typeof row.workerItemId === "string" ? row.workerItemId.trim() : "";
  return {
    reminder_id: row.id,
    item: row.itemLabel,
    list_type: row.listType,
    fire_at: formatJerusalemDateTime(row.fireAt),
    repeat: row.repeat,
    ping: pings.map((id) => names.get(id) ?? id),
    ping_ids: pings,
    about: abouts.map((id) => names.get(id) ?? id),
    about_ids: abouts,
    owner: names.get(row.ownerId) ?? row.ownerId,
    ...(ownerId ? { owner_id: ownerId } : {}),
    ...(digitalOwnerIds?.has(ownerId) ? { owner_is_digital: true } : {}),
    ...(workerItemId ? { worker_item_id: workerItemId } : {}),
    text,
    last_composed_text: lastComposed,
    sent_text: lastComposed || text,
    compose_at_fire: row.composeAtFire === true,
    compose_source: [
      "git_log",
      "saved_data",
      "weather",
      "market",
      "mashov",
      "smartschool",
      "jewish",
      "places",
      "flights",
      "routes",
    ].includes(String(row.composeSource ?? ""))
      ? String(row.composeSource)
      : "",
    compose_lookback_hours: lookback,
    compose_place: [
      "weather",
      "market",
      "mashov",
      "smartschool",
      "jewish",
      "places",
      "flights",
      "routes",
    ].includes(String(row.composeSource ?? ""))
      ? String(row.composePlace ?? "").trim()
      : "",
    compose_condition:
      row.composeCondition != null &&
      typeof row.composeCondition === "object" &&
      !Array.isArray(row.composeCondition)
        ? row.composeCondition
        : null,
    watch_once: row.watchOnce === true,
    compose_aspects: Array.isArray(row.composeAspects)
      ? row.composeAspects
          .map((entry) => String(entry ?? "").trim().toLowerCase())
          .filter(Boolean)
      : [],
    status: row.status,
    send_status: sendStatus,
    sent: sendStatus === "sent",
    sent_at: row.sentAt
      ? (row.scheduleTimeZone && isValidIanaTimeZone(row.scheduleTimeZone)
          ? formatWallDateTime(row.sentAt, row.scheduleTimeZone) ?? formatJerusalemDateTime(row.sentAt)
          : formatJerusalemDateTime(row.sentAt))
      : null,
    changed_at: changedAt,
    ...(row.scheduleTimeZone && isValidIanaTimeZone(row.scheduleTimeZone)
      ? { schedule_time_zone: row.scheduleTimeZone }
      : {}),
    ...(row.composeCondition != null &&
    typeof row.composeCondition === "object" &&
    !Array.isArray(row.composeCondition)
      ? {
          next_check_at:
            row.scheduleTimeZone && isValidIanaTimeZone(row.scheduleTimeZone)
              ? formatWallDateTime(row.fireAt, row.scheduleTimeZone) ?? formatJerusalemDateTime(row.fireAt)
              : formatJerusalemDateTime(row.fireAt),
          notify_status: sendStatus,
          notify_sent_at: row.sentAt
            ? (row.scheduleTimeZone && isValidIanaTimeZone(row.scheduleTimeZone)
                ? formatWallDateTime(row.sentAt, row.scheduleTimeZone) ?? formatJerusalemDateTime(row.sentAt)
                : formatJerusalemDateTime(row.sentAt))
            : null,
        }
      : {}),
    ...(row.status === "active" ? reminderRuleSnapshot(row, occurrenceRange) : {}),
  };
}
