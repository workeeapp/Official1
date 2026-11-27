/**
 * Buttons overflow follow-up must pass caller session options (not hardcode ignoreSession).
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const hasWhatsAppSession = vi.hoisted(() => vi.fn());
const fetchMock = vi.hoisted(() => vi.fn());

vi.mock("../src/config/env.js", () => ({
  getEnv: () => ({
    NODE_ENV: "development",
    WHATSAPP_ACCESS_TOKEN: "token",
    WHATSAPP_PHONE_NUMBER_ID: "phone-id",
  }),
}));

vi.mock("../src/services/whatsapp-window.js", () => ({
  hasWhatsAppSession,
}));

vi.mock("../src/services/whatsapp-log.js", () => ({
  recordWhatsAppEvent: vi.fn(),
}));

vi.mock("../src/services/whatsapp-outbound-memory.js", () => ({
  rememberWhatsAppOutbound: vi.fn(),
}));

import {
  sendWhatsAppButtons,
  WHATSAPP_BUTTON_BODY_MAX,
} from "../src/services/whatsapp-send.js";

describe("sendWhatsAppButtons session options", () => {
  beforeEach(() => {
    hasWhatsAppSession.mockReset();
    fetchMock.mockReset();
    vi.stubGlobal("fetch", fetchMock);
  });

  it("overflow follow-up does not bypass session when caller omits ignoreSession", async () => {
    hasWhatsAppSession.mockResolvedValue(false);
    const long = "x".repeat(WHATSAPP_BUTTON_BODY_MAX + 10);
    const result = await sendWhatsAppButtons("0501111111", long, [
      { label: "אשר", command: "אשר" },
    ]);
    expect(result).toBe("no_session");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("interactive ignoreSession still sends when session is closed", async () => {
    hasWhatsAppSession.mockResolvedValue(false);
    fetchMock.mockResolvedValue({
      ok: true,
      json: async () => ({ messages: [{ id: "wamid.1" }] }),
    });
    const result = await sendWhatsAppButtons(
      "0501111111",
      "שלום",
      [{ label: "אשר", command: "אשר" }],
      { ignoreSession: true },
    );
    expect(result).toBe("sent");
    expect(fetchMock).toHaveBeenCalled();
  });
});
