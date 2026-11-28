/**
 * WA-Invite-P0: closed Meta 24h window for a *known* recipient is messaging
 * lifecycle — not acquisition invite / onboarding. Preserve outbound intent
 * for future Template delivery (WA-Templates-P0). No Template send here.
 */
import { createHash } from "node:crypto";
import type { PublicEmployee } from "@workee/shared";
import { recordAuditEvent } from "./audit.service.js";
import {
  claimDeliverySend,
  completeDeliveryAttempt,
} from "./delivery-attempt.service.js";
import { phonesMatch, toWhatsAppAddress, normalizePhoneDigits } from "../utils/phone.js";

export const WA_SESSION_EXPIRED_PENDING_ACTION = "wa_session_expired_pending" as const;
export const WA_TEMPLATE_PENDING_PURPOSE = "wa_template_pending";

/** True when phone matches a non-asker Employee or a Contact with a phone. */
export function isKnownWhatsAppRecipient(input: {
  phone: string;
  askerId: string;
  employees: PublicEmployee[];
  contacts: Array<{ name: string; phone: string | null }>;
}): boolean {
  const digits =
    toWhatsAppAddress(input.phone) || normalizePhoneDigits(input.phone);
  if (!digits) {
    return false;
  }
  const onTeam = input.employees.some(
    (row) =>
      row.id !== input.askerId &&
      row.phone &&
      phonesMatch(row.phone, digits),
  );
  if (onTeam) {
    return true;
  }
  return input.contacts.some(
    (contact) => contact.phone && phonesMatch(contact.phone, digits),
  );
}

/**
 * Prefer real outbound text; never invent «לעדכן אותי» / empty when a body exists.
 * Returns trimmed body or "".
 */
export function resolveOutboundBody(parts: {
  askSummary?: string | null;
  text?: string | null;
  fallbackText?: string | null;
}): string {
  const candidates = [
    parts.askSummary,
    parts.text,
    parts.fallbackText,
  ];
  for (const raw of candidates) {
    const trimmed = (raw ?? "").trim();
    if (!trimmed) {
      continue;
    }
    if (trimmed === "לעדכן אותי") {
      continue;
    }
    return trimmed;
  }
  return "";
}

/** Asker-facing notice: window closed for a known recipient (not “never opened”). */
export function formatSessionExpiredKnownNotice(input: {
  recipientLabel: string;
  body: string;
}): string {
  const label = input.recipientLabel.trim() || "הנמען";
  const body = input.body.trim();
  const lines = [
    `ממתין — לא שלחתי ל«${label}» בוואטסאפ כי אין כרגע חלון שיחה פתוח עם לוסי (חלון 24 שעות).`,
    "ההודעה נשמרה ותישלח כשיהיה אפשר דרך תבנית WhatsApp או כשייפתח חלון שיחה — זו לא הזמנה להצטרפות.",
  ];
  if (body) {
    lines.push("", `«${body.slice(0, 400)}»`);
  }
  return lines.join("\n");
}

/**
 * Preservation / observability marker for Templates-P0 — **not** a durable
 * claim-queue. AuditEvent detail holds full body (inserts are **not**
 * idempotent). DeliveryAttempt parks `failed`/`no_session:awaiting_template`
 * (reclaimable by decideDeliverySend). Does **not** create WhatsAppInvite and
 * does **not** send Templates.
 */
export async function recordSessionExpiredPendingOutbound(input: {
  userId: string;
  askerEmployeeId: string;
  phone: string;
  label: string;
  body: string;
  expectsReply: boolean;
}): Promise<{ recorded: boolean }> {
  const destination =
    toWhatsAppAddress(input.phone) || normalizePhoneDigits(input.phone);
  if (!destination) {
    return { recorded: false };
  }
  const body = input.body.trim();
  const bodyFingerprint = createHash("sha256")
    .update(body || input.label)
    .digest("hex")
    .slice(0, 24);
  const sourceKey = `wa_tpl_pending:${destination}:${bodyFingerprint}`;

  await recordAuditEvent({
    userId: input.userId,
    actorEmployeeId: input.askerEmployeeId,
    action: WA_SESSION_EXPIRED_PENDING_ACTION,
    entityType: "whatsapp_outbound",
    entityId: null,
    summary: `session_expired pending → ${input.label.slice(0, 80)}`.slice(
      0,
      500,
    ),
    detail: {
      kind: "wa_template_pending",
      phone: destination,
      label: input.label,
      body,
      expectsReply: input.expectsReply,
      sourceKey,
      // Templates-P0 reads this shape — do not send here.
      delivery: "awaiting_template",
    },
  });

  const claim = await claimDeliverySend({
    userId: input.userId,
    destination,
    purpose: WA_TEMPLATE_PENDING_PURPOSE,
    sourceKey,
  });
  // Park as failed/no_session — Templates-P0 will claim a fresh send path later.
  if (claim.maySend && claim.attemptId) {
    await completeDeliveryAttempt({
      attemptId: claim.attemptId,
      status: "failed",
      lastError: "no_session:awaiting_template",
    });
  }

  return { recorded: true };
}

/** Closed-window outbound candidate after harvest / body resolve. */
export type ClosedSessionOutboundCandidate = {
  phone: string;
  label: string;
  body: string;
  expectsReply: boolean;
};

export type ClosedSessionInviteCreated = {
  notice: string;
  composeUrl: string;
};

/**
 * chat.service closed-window routing apply (WA-Invite-P0): known → park marker
 * + session-expired notice; unknown → acquisition invite only. Injectable deps
 * for offline wire tests. No Template send.
 */
export async function applyClosedSessionOutboundRouting(input: {
  userId: string;
  askerEmployeeId: string;
  digitalEmployeeId: string;
  askerName: string;
  known: ClosedSessionOutboundCandidate[];
  unknown: ClosedSessionOutboundCandidate[];
  recordPending?: typeof recordSessionExpiredPendingOutbound;
  createInvite?: (args: {
    userId: string;
    askerEmployeeId: string;
    digitalEmployeeId: string;
    askerName: string;
    recipientPhone: string;
    recipientLabel: string;
    askSummary: string;
    expectsReply: boolean;
  }) => Promise<ClosedSessionInviteCreated | null>;
  saveContactButton?: (
    label: string,
    phone: string,
  ) => { label: string; command: string } | null;
}): Promise<{
  notice: string;
  composeUrl: string;
  labels: string[];
  saveContactButton: { label: string; command: string } | null;
} | null> {
  const recordPending =
    input.recordPending ?? recordSessionExpiredPendingOutbound;
  const noticeParts: string[] = [];
  const labels: string[] = [];

  for (const row of input.known) {
    await recordPending({
      userId: input.userId,
      askerEmployeeId: input.askerEmployeeId,
      phone: row.phone,
      label: row.label,
      body: row.body,
      expectsReply: row.expectsReply,
    });
    noticeParts.push(
      formatSessionExpiredKnownNotice({
        recipientLabel: row.label,
        body: row.body,
      }),
    );
    labels.push(row.label);
  }

  let composeUrl = "";
  let saveContactButton: { label: string; command: string } | null = null;
  if (input.unknown.length > 0 && input.createInvite) {
    const primary = input.unknown[0]!;
    const askSummary = primary.body.trim() || primary.label;
    const created = await input.createInvite({
      userId: input.userId,
      askerEmployeeId: input.askerEmployeeId,
      digitalEmployeeId: input.digitalEmployeeId,
      askerName: input.askerName,
      recipientPhone: primary.phone,
      recipientLabel: primary.label,
      askSummary,
      expectsReply: primary.expectsReply,
    });
    if (created) {
      noticeParts.push(created.notice);
      composeUrl = created.composeUrl;
      labels.push(primary.label);
      if (input.saveContactButton) {
        saveContactButton = input.saveContactButton(
          primary.label,
          primary.phone,
        );
      }
    }
    for (const extra of input.unknown.slice(1)) {
      await input.createInvite({
        userId: input.userId,
        askerEmployeeId: input.askerEmployeeId,
        digitalEmployeeId: input.digitalEmployeeId,
        askerName: input.askerName,
        recipientPhone: extra.phone,
        recipientLabel: extra.label,
        askSummary: extra.body.trim() || extra.label,
        expectsReply: extra.expectsReply,
      });
      labels.push(extra.label);
    }
  }

  if (noticeParts.length === 0) {
    return null;
  }

  return {
    notice: noticeParts.join("\n\n"),
    composeUrl,
    labels,
    saveContactButton,
  };
}
