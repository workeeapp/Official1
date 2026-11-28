/**
 * WA-Invite-P0: known + closed 24h window ≠ acquisition invite.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const recordAuditEvent = vi.fn(async () => undefined);
const claimDeliverySend = vi.fn(async () => ({
  maySend: true,
  attemptId: "att-1",
}));
const completeDeliveryAttempt = vi.fn(async () => undefined);

vi.mock("../src/services/audit.service.js", () => ({
  recordAuditEvent: (...args: unknown[]) => recordAuditEvent(...args),
}));
vi.mock("../src/services/delivery-attempt.service.js", () => ({
  claimDeliverySend: (...args: unknown[]) => claimDeliverySend(...args),
  completeDeliveryAttempt: (...args: unknown[]) =>
    completeDeliveryAttempt(...args),
}));

import {
  applyClosedSessionOutboundRouting,
  formatSessionExpiredKnownNotice,
  isKnownWhatsAppRecipient,
  recordSessionExpiredPendingOutbound,
  resolveOutboundBody,
  WA_SESSION_EXPIRED_PENDING_ACTION,
  WA_TEMPLATE_PENDING_PURPOSE,
} from "../src/services/wa-session-expired-pending.js";
import type { PublicEmployee } from "@workee/shared";

function employee(
  partial: Partial<PublicEmployee> & Pick<PublicEmployee, "id" | "name">,
): PublicEmployee {
  return {
    nickname: null,
    phone: null,
    type: "human",
    isOwner: false,
    isGuest: false,
    addressGender: null,
    ...partial,
  } as PublicEmployee;
}

describe("WA-Invite-P0 session-expired known helpers", () => {
  beforeEach(() => {
    recordAuditEvent.mockClear();
    claimDeliverySend.mockClear();
    completeDeliveryAttempt.mockClear();
  });

  it("classifies Employee / Contact phones as known", () => {
    const employees = [
      employee({ id: "asker", name: "עמית", phone: "972501111111" }),
      employee({ id: "michaela", name: "מיכאלה", phone: "972502222222" }),
    ];
    expect(
      isKnownWhatsAppRecipient({
        phone: "972502222222",
        askerId: "asker",
        employees,
        contacts: [],
      }),
    ).toBe(true);
    expect(
      isKnownWhatsAppRecipient({
        phone: "972503333333",
        askerId: "asker",
        employees: [employees[0]!],
        contacts: [{ name: "דנה", phone: "972503333333" }],
      }),
    ).toBe(true);
  });

  it("classifies unlinked phones as unknown", () => {
    expect(
      isKnownWhatsAppRecipient({
        phone: "972509999999",
        askerId: "asker",
        employees: [
          employee({ id: "asker", name: "עמית", phone: "972501111111" }),
        ],
        contacts: [],
      }),
    ).toBe(false);
  });

  it("resolveOutboundBody prefers real text and skips לעדכן אותי", () => {
    expect(
      resolveOutboundBody({
        askSummary: "לעדכן אותי",
        text: "קניתי חלב?",
      }),
    ).toBe("קניתי חלב?");
    expect(
      resolveOutboundBody({
        askSummary: "",
        text: "",
        fallbackText: "שלום",
      }),
    ).toBe("שלום");
    expect(resolveOutboundBody({ askSummary: "לעדכן אותי" })).toBe("");
  });

  it("session-expired notice keeps body and does not claim never-opened / invite", () => {
    const notice = formatSessionExpiredKnownNotice({
      recipientLabel: "מיכאלה",
      body: "תוסיפי לקניות חלב",
    });
    expect(notice).toContain("מיכאלה");
    expect(notice).toContain("חלון 24");
    expect(notice).toContain("תוסיפי לקניות חלב");
    expect(notice).toContain("תבנית WhatsApp");
    expect(notice).not.toContain("עדיין לא פתח");
    expect(notice).not.toContain("שלח בוואטסאפ");
    expect(notice).toContain("זו לא הזמנה להצטרפות");
    expect(notice).not.toMatch(/^הודעה$/m);
  });

  it("records audit + delivery park without inventing placeholder body", async () => {
    const out = await recordSessionExpiredPendingOutbound({
      userId: "user-1",
      askerEmployeeId: "asker",
      phone: "972502222222",
      label: "מיכאלה",
      body: "מה שלומך?",
      expectsReply: true,
    });
    expect(out.recorded).toBe(true);
    expect(recordAuditEvent).toHaveBeenCalledOnce();
    const auditArg = recordAuditEvent.mock.calls[0]![0] as {
      action: string;
      detail: { body: string; kind: string; delivery: string };
    };
    expect(auditArg.action).toBe(WA_SESSION_EXPIRED_PENDING_ACTION);
    expect(auditArg.detail.body).toBe("מה שלומך?");
    expect(auditArg.detail.kind).toBe("wa_template_pending");
    expect(auditArg.detail.delivery).toBe("awaiting_template");
    expect(claimDeliverySend).toHaveBeenCalledWith(
      expect.objectContaining({
        purpose: WA_TEMPLATE_PENDING_PURPOSE,
        destination: "972502222222",
      }),
    );
    expect(completeDeliveryAttempt).toHaveBeenCalledWith(
      expect.objectContaining({
        status: "failed",
        lastError: "no_session:awaiting_template",
      }),
    );
  });

  it("audit marker is not idempotent — repeat records another audit event", async () => {
    const args = {
      userId: "user-1",
      askerEmployeeId: "asker",
      phone: "972502222222",
      label: "מיכאלה",
      body: "שוב",
      expectsReply: false,
    };
    await recordSessionExpiredPendingOutbound(args);
    await recordSessionExpiredPendingOutbound(args);
    expect(recordAuditEvent).toHaveBeenCalledTimes(2);
  });
});

describe("WA-Invite-P0 closed-session routing apply (chat.service wire)", () => {
  it("known-only → parks pending, zero invites, no composeUrl", async () => {
    const recordPending = vi.fn(async () => ({ recorded: true }));
    const createInvite = vi.fn(async () => ({
      notice: "invite-notice",
      composeUrl: "https://wa.me/invite",
    }));
    const out = await applyClosedSessionOutboundRouting({
      userId: "user-1",
      askerEmployeeId: "asker",
      digitalEmployeeId: "lucy",
      askerName: "עמית",
      known: [
        {
          phone: "972502222222",
          label: "מיכאלה",
          body: "תוסיפי חלב",
          expectsReply: true,
        },
      ],
      unknown: [],
      recordPending,
      createInvite,
    });
    expect(createInvite).not.toHaveBeenCalled();
    expect(recordPending).toHaveBeenCalledOnce();
    expect(out?.composeUrl).toBe("");
    expect(out?.notice).toContain("מיכאלה");
    expect(out?.notice).toContain("תוסיפי חלב");
    expect(out?.notice).toContain("זו לא הזמנה להצטרפות");
    expect(out?.labels).toEqual(["מיכאלה"]);
  });

  it("unknown-only → createInvite, no pending park", async () => {
    const recordPending = vi.fn(async () => ({ recorded: true }));
    const createInvite = vi.fn(async () => ({
      notice: "הזמנה להצטרפות",
      composeUrl: "https://wa.me/972509999999",
    }));
    const out = await applyClosedSessionOutboundRouting({
      userId: "user-1",
      askerEmployeeId: "asker",
      digitalEmployeeId: "lucy",
      askerName: "עמית",
      known: [],
      unknown: [
        {
          phone: "972509999999",
          label: "אורח",
          body: "שלום",
          expectsReply: true,
        },
      ],
      recordPending,
      createInvite,
      saveContactButton: (label, phone) => ({
        label: `שמור ${label}`,
        command: `save:${phone}`,
      }),
    });
    expect(recordPending).not.toHaveBeenCalled();
    expect(createInvite).toHaveBeenCalledOnce();
    expect(createInvite).toHaveBeenCalledWith(
      expect.objectContaining({
        recipientPhone: "972509999999",
        askSummary: "שלום",
      }),
    );
    expect(out?.composeUrl).toBe("https://wa.me/972509999999");
    expect(out?.notice).toContain("הזמנה להצטרפות");
    expect(out?.saveContactButton?.command).toBe("save:972509999999");
  });

  it("mixed known+unknown → park known and invite unknown only", async () => {
    const recordPending = vi.fn(async () => ({ recorded: true }));
    const createInvite = vi.fn(async () => ({
      notice: "invite-ok",
      composeUrl: "https://wa.me/x",
    }));
    const out = await applyClosedSessionOutboundRouting({
      userId: "user-1",
      askerEmployeeId: "asker",
      digitalEmployeeId: "lucy",
      askerName: "עמית",
      known: [
        {
          phone: "972502222222",
          label: "מיכאלה",
          body: "קניות",
          expectsReply: false,
        },
      ],
      unknown: [
        {
          phone: "972509999999",
          label: "חדש",
          body: "היי",
          expectsReply: true,
        },
      ],
      recordPending,
      createInvite,
    });
    expect(recordPending).toHaveBeenCalledOnce();
    expect(createInvite).toHaveBeenCalledOnce();
    expect(out?.labels).toEqual(["מיכאלה", "חדש"]);
    expect(out?.notice).toContain("מיכאלה");
    expect(out?.notice).toContain("invite-ok");
  });
});
