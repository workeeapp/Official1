/**
 * Proactive WhatsApp session gate: cold free-form must not bypass the 24h window.
 * NODE_ENV=development so fireDueReminders runs the production body.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const env = vi.hoisted(() => ({
  NODE_ENV: "development" as string,
  WHATSAPP_ACCESS_TOKEN: "not-a-real-token",
}));

type LedgerRow = {
  id: string;
  userId: string;
  ledgerKey: string;
  stepKey: string;
  destination: string;
  purpose: string;
  status: string;
  lastError: string | null;
};

const {
  reminderFindMany,
  reminderUpdate,
  reminderUpdateMany,
  reminderFindUnique,
  reminderFindFirst,
  chatConversationFindUnique,
  deliveryAttemptFindUnique,
  deliveryAttemptCreate,
  deliveryAttemptUpdate,
  deliveryAttemptUpdateMany,
  ledger,
  employeeFindUnique,
  chatMessageCreate,
  tipFindFirst,
} = vi.hoisted(() => {
  const ledger = new Map<string, LedgerRow>();
  return {
    ledger,
    reminderFindMany: vi.fn(),
    reminderUpdate: vi.fn(),
    reminderUpdateMany: vi.fn(),
    reminderFindUnique: vi.fn(),
    reminderFindFirst: vi.fn(async () => null),
    chatConversationFindUnique: vi.fn(),
    chatMessageCreate: vi.fn(),
    employeeFindUnique: vi.fn(),
    tipFindFirst: vi.fn(),
    deliveryAttemptFindUnique: vi.fn(
      async (args: { where: { ledgerKey: string } }) =>
        ledger.get(args.where.ledgerKey) ?? null,
    ),
    deliveryAttemptCreate: vi.fn(
      async (args: {
        data: Omit<LedgerRow, "id" | "lastError"> & { lastError?: null };
      }) => {
        if (ledger.has(args.data.ledgerKey)) {
          throw new Error("Unique constraint failed on ledger_key");
        }
        const row: LedgerRow = {
          id: `da-${ledger.size + 1}`,
          lastError: null,
          ...args.data,
        };
        ledger.set(row.ledgerKey, row);
        return row;
      },
    ),
    deliveryAttemptUpdate: vi.fn(
      async (args: { where: { id: string }; data: Partial<LedgerRow> }) => {
        for (const row of ledger.values()) {
          if (row.id === args.where.id) {
            Object.assign(row, args.data);
            return row;
          }
        }
        throw new Error("DeliveryAttempt not found");
      },
    ),
    deliveryAttemptUpdateMany: vi.fn(
      async (args: {
        where: { id: string; status?: { in: string[] } };
        data: Partial<LedgerRow>;
      }) => {
        for (const row of ledger.values()) {
          if (row.id !== args.where.id) continue;
          const allowed = args.where.status?.in;
          if (allowed && !allowed.includes(row.status)) {
            return { count: 0 };
          }
          Object.assign(row, args.data);
          return { count: 1 };
        }
        return { count: 0 };
      },
    ),
  };
});

const sendWhatsAppButtons = vi.hoisted(() => vi.fn());
const sendWhatsAppText = vi.hoisted(() => vi.fn());
const listEmployeesForUser = vi.hoisted(() => vi.fn());
const listReminderAttachments = vi.hoisted(() => vi.fn());

vi.mock("../src/config/env.js", () => ({
  getEnv: () => env,
}));

vi.mock("../src/database/prisma.js", () => ({
  prisma: {
    reminder: {
      findMany: reminderFindMany,
      update: reminderUpdate,
      updateMany: reminderUpdateMany,
      findUnique: reminderFindUnique,
      findFirst: reminderFindFirst,
      create: vi.fn(),
      delete: vi.fn(),
    },
    employeeListItem: {
      updateMany: vi.fn().mockResolvedValue({ count: 0 }),
      update: vi.fn(),
      findMany: vi.fn().mockResolvedValue([]),
      findUnique: vi.fn().mockResolvedValue(null),
    },
    chatConversation: {
      findUnique: chatConversationFindUnique,
    },
    chatMessage: { create: chatMessageCreate },
    employee: { findUnique: employeeFindUnique },
    tip: { findFirst: tipFindFirst },
    deliveryAttempt: {
      findUnique: deliveryAttemptFindUnique,
      create: deliveryAttemptCreate,
      update: deliveryAttemptUpdate,
      updateMany: deliveryAttemptUpdateMany,
    },
  },
}));

vi.mock("../src/services/audit.service.js", () => ({
  recordAuditEvent: vi.fn(),
}));

vi.mock("../src/services/whatsapp-log.js", () => ({
  recordWhatsAppEvent: vi.fn(),
}));

vi.mock("../src/services/chat-events.service.js", () => ({
  publishChatEvent: vi.fn(),
}));

vi.mock("../src/services/whatsapp-send.js", () => ({
  sendWhatsAppButtons,
  sendWhatsAppText,
  WHATSAPP_BUTTON_BODY_MAX: 1024,
}));

vi.mock("../src/services/employee.service.js", () => ({
  listEmployeesForUser,
}));

vi.mock("../src/services/attachment.service.js", () => ({
  listReminderAttachments,
  deliverAttachmentsToPhone: vi.fn(),
  toChatAttachmentRef: vi.fn(),
}));

vi.mock("../src/services/jobs.service.js", () => ({
  activateScheduledJob: vi.fn(async () => false),
  continueJobAfterNudge: vi.fn(),
}));

vi.mock("../src/services/tip-compose.js", () => ({
  composeCatalogTip: vi.fn(),
  renderStaticTipText: vi.fn().mockReturnValue("שלום עמית"),
}));

import {
  ONE_SHOT_DELIVERY_BACKOFF_MS,
  fireDueReminders,
  nudgeSessionDeferredReminders,
} from "../src/services/reminder-fire.js";
import { deliverO11WhatsApp } from "../src/services/o11-whatsapp-delivery.js";
import { pushMissionMessageAsLucy } from "../src/services/mission-push.js";
import { sendTipForUser } from "../src/services/tips.service.js";
import { ValidationError } from "../src/utils/errors.js";

const ACTOR = "11111111-1111-4111-8111-111111111111";
const LUCY = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const USER = "22222222-2222-4222-8222-222222222222";
const DUE = new Date("2026-11-15T10:00:00.000Z");
const PHONE = "0501111111";

type Clock = {
  id: string;
  userId: string;
  actorId: string;
  ownerId: string;
  pingIds: string[];
  messageText: string;
  itemLabel: string;
  composeAtFire: boolean;
  fireAt: Date;
  status: string;
  sendStatus: string;
  sentAt: Date | null;
  repeat: string;
  recurrence: Record<string, unknown> | null;
  occurrencesFired: number;
  workerItemId: string | null;
  highRiskAuthorizedAt: Date | null;
};

let clocks: Clock[];

function clock(partial: Partial<Clock> = {}): Clock {
  return {
    id: "clock-1",
    userId: USER,
    actorId: ACTOR,
    ownerId: ACTOR,
    pingIds: [ACTOR],
    messageText: "לקחת את התיק",
    itemLabel: "לקחת את התיק",
    composeAtFire: false,
    fireAt: DUE,
    status: "active",
    sendStatus: "pending",
    sentAt: null,
    repeat: "once",
    recurrence: null,
    occurrencesFired: 0,
    workerItemId: "task-1",
    highRiskAuthorizedAt: null,
    ...partial,
  };
}

function wireClockStore() {
  reminderFindMany.mockImplementation(
    async (args: {
      where?: {
        fireAt?: { lte?: Date; gt?: Date };
        status?: string;
        sendStatus?: string;
        userId?: string;
      };
    }) => {
      const where = args?.where ?? {};
      return clocks.filter((row) => {
        if (where.userId && row.userId !== where.userId) return false;
        if (where.status && row.status !== where.status) return false;
        if (where.sendStatus && row.sendStatus !== where.sendStatus) return false;
        if (where.fireAt?.lte && row.fireAt.getTime() > where.fireAt.lte.getTime()) {
          return false;
        }
        if (where.fireAt?.gt && row.fireAt.getTime() <= where.fireAt.gt.getTime()) {
          return false;
        }
        return true;
      });
    },
  );
  reminderUpdate.mockImplementation(
    async (args: { where: { id: string }; data: Partial<Clock> }) => {
      const row = clocks.find((item) => item.id === args.where.id);
      if (row) Object.assign(row, args.data);
      return row;
    },
  );
  reminderUpdateMany.mockImplementation(
    async (args: {
      where: {
        id?: string;
        status?: string;
        sendStatus?: string;
        fireAt?: { lte?: Date; gt?: Date };
      };
      data: Partial<Clock>;
    }) => {
      const matches = clocks.filter((item) => {
        if (args.where.id && item.id !== args.where.id) return false;
        if (args.where.status && item.status !== args.where.status) return false;
        if (args.where.sendStatus && item.sendStatus !== args.where.sendStatus) {
          return false;
        }
        if (
          args.where.fireAt?.lte &&
          item.fireAt.getTime() > args.where.fireAt.lte.getTime()
        ) {
          return false;
        }
        if (
          args.where.fireAt?.gt &&
          item.fireAt.getTime() <= args.where.fireAt.gt.getTime()
        ) {
          return false;
        }
        return true;
      });
      if (matches.length === 0) return { count: 0 };
      // claimDueReminder / nudge update one row by id.
      const row = matches[0]!;
      Object.assign(row, args.data);
      return { count: 1 };
    },
  );
}

describe("proactive WhatsApp session gate", () => {
  beforeEach(() => {
    env.NODE_ENV = "development";
    env.WHATSAPP_ACCESS_TOKEN = "not-a-real-token";
    ledger.clear();
    clocks = [clock()];
    wireClockStore();
    reminderFindUnique.mockResolvedValue({ workerItemId: "task-1" });
    chatConversationFindUnique.mockResolvedValue(null);
    listReminderAttachments.mockResolvedValue([]);
    listEmployeesForUser.mockResolvedValue([
      {
        id: ACTOR,
        userId: USER,
        kind: "human",
        isProtected: false,
        isOwner: true,
        name: "עמית",
        surname: "",
        nickname: "עמית",
        email: null,
        phone: PHONE,
        addressGender: null,
      },
      {
        id: LUCY,
        userId: USER,
        kind: "digital",
        isProtected: true,
        isOwner: false,
        name: "לוסי",
        surname: "",
        nickname: "לוסי",
        email: null,
        phone: null,
        addressGender: null,
      },
    ]);
    sendWhatsAppButtons.mockReset();
    sendWhatsAppText.mockReset();
    employeeFindUnique.mockReset();
    chatMessageCreate.mockReset();
    tipFindFirst.mockReset();
  });

  it("cold reminder: no accepted attempt, clock stays active parked", async () => {
    sendWhatsAppButtons.mockResolvedValue("no_session");
    const now = new Date(DUE.getTime() + 60_000);
    await fireDueReminders(now);
    expect(sendWhatsAppButtons).toHaveBeenCalledTimes(1);
    expect(sendWhatsAppButtons.mock.calls[0]?.[3]).toBeUndefined();
    expect(clocks[0]?.status).toBe("active");
    expect(clocks[0]?.sendStatus).toBe("failed");
    expect(clocks[0]?.sentAt).toBeNull();
    expect(clocks[0]?.occurrencesFired).toBe(0);
    expect(clocks[0]?.fireAt.getTime()).toBe(
      now.getTime() + ONE_SHOT_DELIVERY_BACKOFF_MS,
    );
    const attempts = [...ledger.values()];
    expect(attempts).toHaveLength(1);
    expect(attempts[0]?.status).toBe("failed");
    expect(attempts[0]?.lastError).toBe("no_session");
  });

  it("recurring reminder: no_session does not consume the occurrence", async () => {
    clocks = [
      clock({
        recurrence: { freq: "daily", interval: 1 },
        repeat: "custom",
        occurrencesFired: 2,
      }),
    ];
    wireClockStore();
    sendWhatsAppButtons.mockResolvedValue("no_session");
    const now = new Date(DUE.getTime() + 60_000);
    await fireDueReminders(now);
    expect(clocks[0]?.status).toBe("active");
    expect(clocks[0]?.occurrencesFired).toBe(2);
    expect(clocks[0]?.fireAt.getTime()).toBe(
      now.getTime() + ONE_SHOT_DELIVERY_BACKOFF_MS,
    );
  });

  it("open-session reminder still sends and completes", async () => {
    sendWhatsAppButtons.mockResolvedValue("sent");
    await fireDueReminders(new Date(DUE.getTime() + 60_000));
    expect(sendWhatsAppButtons).toHaveBeenCalledTimes(1);
    expect(clocks[0]?.status).toBe("done");
    expect(clocks[0]?.sendStatus).toBe("sent");
    expect([...ledger.values()][0]?.status).toBe("accepted");
  });

  it("inbound nudge re-arms deferred reminder and sends once", async () => {
    // Park in the real future so nudge's `now = new Date()` still sees fireAt > now.
    const parked = new Date(Date.now() + ONE_SHOT_DELIVERY_BACKOFF_MS);
    clocks = [
      clock({
        sendStatus: "failed",
        fireAt: parked,
        occurrencesFired: 0,
      }),
    ];
    wireClockStore();
    sendWhatsAppButtons.mockResolvedValue("sent");

    const nudged = await nudgeSessionDeferredReminders({
      userId: USER,
      employeeId: ACTOR,
      phone: PHONE,
    });
    expect(nudged).toBe(1);
    expect(sendWhatsAppButtons).toHaveBeenCalledTimes(1);
    expect(clocks[0]?.status).toBe("done");
    expect(clocks[0]?.sendStatus).toBe("sent");
    expect([...ledger.values()][0]?.status).toBe("accepted");

    sendWhatsAppButtons.mockClear();
    await fireDueReminders(new Date());
    expect(sendWhatsAppButtons).not.toHaveBeenCalled();
  });

  it("concurrent ticker while claim holds: second fire skips Graph", async () => {
    sendWhatsAppButtons.mockImplementation(async () => {
      await fireDueReminders(new Date(DUE.getTime() + 60_000));
      return "sent";
    });
    await fireDueReminders(new Date(DUE.getTime() + 60_000));
    expect(sendWhatsAppButtons).toHaveBeenCalledTimes(1);
    expect(clocks[0]?.status).toBe("done");
  });

  it("mission push: cold session keeps chat persist; WhatsApp reports no_session", async () => {
    chatConversationFindUnique.mockResolvedValue({
      id: "conv-1",
      openaiConversationId: "oc-1",
    });
    employeeFindUnique
      .mockResolvedValueOnce({
        id: LUCY,
        nickname: "לוסי",
        name: "לוסי",
      })
      .mockResolvedValueOnce({
        id: ACTOR,
        phone: PHONE,
      });
    chatMessageCreate.mockResolvedValue({
      id: "msg-1",
      author: "assistant",
      speaker: "לוסי",
      text: "אשר תכנית",
      createdAt: new Date(),
    });
    sendWhatsAppButtons.mockResolvedValue("no_session");
    await pushMissionMessageAsLucy({
      userId: USER,
      speakerId: ACTOR,
      orchestratorId: LUCY,
      text: "אשר תכנית",
      buttons: [{ label: "אשר", command: "אשר" }],
    });
    expect(chatMessageCreate).toHaveBeenCalled();
    expect(sendWhatsAppButtons).toHaveBeenCalledTimes(1);
    expect(sendWhatsAppButtons.mock.calls[0]?.[3]).toBeUndefined();
  });

  it("O11: cold destination marks attempt failed, never accepted", async () => {
    sendWhatsAppText.mockResolvedValue("no_session");
    await deliverO11WhatsApp({
      userId: USER,
      inviteId: "invite-1",
      destination: PHONE,
      purpose: "o11_guest",
      text: "היי",
    });
    expect(sendWhatsAppText).toHaveBeenCalledTimes(1);
    expect(sendWhatsAppText.mock.calls[0]?.[2]).toBeUndefined();
    const attempts = [...ledger.values()];
    expect(attempts).toHaveLength(1);
    expect(attempts[0]?.status).toBe("failed");
    expect(attempts[0]?.lastError).toBe("no_session");
  });

  it("tip preview: clear ValidationError when preview phone is cold", async () => {
    tipFindFirst.mockResolvedValue({
      id: "tip-1",
      text: "hello",
      outputMode: "static",
    });
    sendWhatsAppText.mockResolvedValue("no_session");
    process.env.TIPS_PREVIEW_PHONE = "0509999999";
    await expect(sendTipForUser(USER, "tip-1")).rejects.toBeInstanceOf(
      ValidationError,
    );
    await expect(sendTipForUser(USER, "tip-1")).rejects.toThrow(
      /no open WhatsApp session/,
    );
  });

});
