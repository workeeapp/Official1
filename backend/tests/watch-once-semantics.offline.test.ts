/**
 * Documents watch_once (one-shot) vs ongoing watch semantics — no send-path change.
 */
import { describe, expect, it } from "vitest";
import { evaluateComposeCondition } from "../src/services/compose-condition.js";
import {
  defaultWatchOnceForCondition,
  resolveWatchOnceForMarketCondition,
} from "../src/services/reminder.service.js";

describe("watch_once semantics (observability / product contract)", () => {
  it("interval compose watches default to one-shot (watch_once=true)", () => {
    expect(
      defaultWatchOnceForCondition({
        hasComposeCondition: true,
        recurrenceFreq: null,
      }),
    ).toBe(true);
  });

  it("calendar recurrence defaults to ongoing level (watch_once=false)", () => {
    expect(
      defaultWatchOnceForCondition({
        hasComposeCondition: true,
        recurrenceFreq: "daily",
      }),
    ).toBe(false);
  });

  it("market eq forces one-shot even if proposed false", () => {
    expect(
      resolveWatchOnceForMarketCondition({
        condition: { type: "market_price", op: "eq" },
        proposedWatchOnce: false,
      }),
    ).toBe(true);
  });

  it("market lt keeps proposed watch_once (ongoing when false)", () => {
    expect(
      resolveWatchOnceForMarketCondition({
        condition: { type: "market_price", op: "lt" },
        proposedWatchOnce: false,
      }),
    ).toBe(false);
  });

  it("edge (watch_once / !alertWhileHolding): second hold does not re-alert", () => {
    const first = evaluateComposeCondition({
      condition: { type: "market_price", op: "lte", value: 23 },
      facts: { marketPrice: 20 },
      lastReportSha: "market:above",
      alertWhileHolding: false,
    });
    expect(first.skipSend).toBe(false);
    expect(first.immediateSha).toBe("market:below");

    const second = evaluateComposeCondition({
      condition: { type: "market_price", op: "lte", value: 23 },
      facts: { marketPrice: 20 },
      lastReportSha: "market:below",
      alertWhileHolding: false,
    });
    expect(second.skipSend).toBe(true);
    expect(second.skipReason).toBe("market_edge_already_holding");
  });

  it("level (watch_once:false): keeps alerting while holding", () => {
    const gate = evaluateComposeCondition({
      condition: { type: "market_price", op: "lte", value: 23 },
      facts: { marketPrice: 20 },
      lastReportSha: "market:below",
      alertWhileHolding: true,
    });
    expect(gate.skipSend).toBe(false);
  });

  it("mashov unchanged fingerprint skips with explicit reason", () => {
    const gate = evaluateComposeCondition({
      condition: { type: "mashov_new" },
      facts: { mashovFingerprint: "abc" },
      lastReportSha: "abc",
    });
    expect(gate.skipSend).toBe(true);
    expect(gate.skipReason).toBe("mashov_fingerprint_unchanged");
  });
});
