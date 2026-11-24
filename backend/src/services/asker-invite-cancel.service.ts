/**
 * Asker cancel of their own pending WhatsApp invites.
 * Facts + structured metadata.cancel_invite (invite_id) — no NL shortcut.
 */
import { prisma } from "../database/prisma.js";
import {
  cancelPendingInviteByAsker,
  type WhatsAppInviteRow,
} from "./whatsapp-invite.service.js";
import { recordAuditEvent } from "./audit.service.js";

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function listPendingInvitesByAsker(input: {
  userId: string;
  askerEmployeeId: string;
}): Promise<WhatsAppInviteRow[]> {
  const rows = await prisma.whatsAppInvite.findMany({
    where: {
      userId: input.userId,
      askerEmployeeId: input.askerEmployeeId,
      status: "pending",
    },
    orderBy: { createdAt: "desc" },
  });
  return rows.map((row) => ({
    id: row.id,
    token: row.token,
    userId: row.userId,
    askerEmployeeId: row.askerEmployeeId,
    digitalEmployeeId: row.digitalEmployeeId,
    recipientPhone: row.recipientPhone,
    recipientLabel: row.recipientLabel,
    askSummary: row.askSummary,
    draftText: row.draftText,
    status: row.status,
    guestEmployeeId: row.guestEmployeeId,
    payload: row.payload ?? null,
    createdAt: row.createdAt,
  }));
}

/**
 * Injected facts for the asker — same invite family as collab_invite /
 * decline_invite (thin raw metadata field cancel_invite = invite_id).
 */
export function formatAskerPendingInvitesContext(
  invites: WhatsAppInviteRow[],
): string {
  if (invites.length === 0) {
    return "";
  }
  const lines = [
    "ASKER_PENDING_INVITES (WhatsApp invites YOU sent that are still pending):",
    "To cancel one: set metadata.cancel_invite to that invite_id (UUID from this block).",
    "Server verifies you are the asker and status=pending. FORBIDDEN inventing invite_id.",
    "Leave cancel_invite unset when not cancelling this turn.",
  ];
  for (const inv of invites) {
    lines.push(
      [
        `invite_id: ${inv.id}`,
        `recipient: ${inv.recipientLabel}`,
        `phone: ${inv.recipientPhone}`,
        `ask_summary: ${inv.askSummary}`,
      ].join("\n"),
    );
  }
  return lines.join("\n");
}

function rawMetadata(reply: string): Record<string, unknown> | null {
  const start = reply.indexOf("{");
  const end = reply.lastIndexOf("}");
  if (start < 0 || end <= start) {
    return null;
  }
  try {
    const parsed = JSON.parse(reply.slice(start, end + 1)) as unknown;
    if (
      !parsed ||
      typeof parsed !== "object" ||
      Array.isArray(parsed) ||
      !("metadata" in parsed)
    ) {
      return null;
    }
    const meta = (parsed as { metadata: unknown }).metadata;
    if (!meta || typeof meta !== "object" || Array.isArray(meta)) {
      return null;
    }
    return meta as Record<string, unknown>;
  } catch {
    return null;
  }
}

/** Explicit asker cancel by invite_id only (extends invite metadata family). */
export function readCancelInviteId(reply: string): string | null {
  const metadata = rawMetadata(reply);
  if (!metadata) {
    return null;
  }
  const raw = metadata.cancel_invite;
  if (typeof raw !== "string") {
    return null;
  }
  const id = raw.trim();
  return UUID_RE.test(id) ? id : null;
}

/**
 * Apply model-emitted cancel_invite after ownership + pending validation.
 * No NL / message text is consulted.
 */
export async function applyAskerCancelInviteFromReply(input: {
  userId: string;
  askerEmployeeId: string;
  reply: string;
}): Promise<{ cancelled: boolean; inviteId: string | null; notice: string }> {
  const inviteId = readCancelInviteId(input.reply);
  if (!inviteId) {
    return { cancelled: false, inviteId: null, notice: "" };
  }
  const pending = await listPendingInvitesByAsker({
    userId: input.userId,
    askerEmployeeId: input.askerEmployeeId,
  });
  const target = pending.find((row) => row.id === inviteId);
  if (!target) {
    // Not owned / not pending / unknown — refuse silently (no forged cancel).
    return { cancelled: false, inviteId, notice: "" };
  }
  const result = await cancelPendingInviteByAsker({
    inviteId: target.id,
    userId: input.userId,
    askerEmployeeId: input.askerEmployeeId,
  });
  if (result !== "cancelled") {
    return { cancelled: false, inviteId: target.id, notice: "" };
  }
  await recordAuditEvent({
    userId: input.userId,
    actorEmployeeId: input.askerEmployeeId,
    action: "invite_asker_cancel",
    entityType: "whatsapp_invite",
    entityId: target.id,
    summary: `Asker cancelled pending invite to ${target.recipientLabel}`,
  });
  return {
    cancelled: true,
    inviteId: target.id,
    notice: `ביטלתי את ההזמנה הממתינה ל«${target.recipientLabel}».`,
  };
}
