/**
 * Mashov grade rows → shared structured facts → existing expr evaluator.
 * Fixtures only. No Mashov API, no model-authored numbers.
 */
import { describe, expect, it } from "vitest";
import { evaluateComposeCondition } from "../src/services/compose-condition.js";
import { gradeRowsToStructuredFacts } from "../src/services/monitoring-adapters.js";
import { parseComposeCondition } from "@workee/shared";

const OBSERVED = "2026-12-10T12:00:00.000Z";

function grades(rows: Array<{ subject: string; grade: string; date: string; type: string }>) {
  return gradeRowsToStructuredFacts({
    source: "mashov",
    field: "mashov.grade",
    entity: "יואב",
    observedAt: OBSERVED,
    rows,
  });
}

function mathExpr() {
  return parseComposeCondition({
    type: "expr",
    compare: "gt",
    left: { field: "mashov.grade", entity: "יואב", qualifier: "מתמטיקה" },
    right: { const: 84 },
  })!;
}

describe("structured eval facts", () => {
  it("maps a numeric grade with provenance and a stable event id", () => {
    const facts = grades([
      { subject: "מתמטיקה", grade: "90", date: "2026-12-01", type: "מבחן" },
    ]);
    expect(facts).toHaveLength(1);
    expect(facts[0]).toMatchObject({
      source: "mashov",
      field: "mashov.grade",
      entity: "יואב",
      qualifier: "מתמטיקה",
      valueNumber: 90,
      status: "grounded",
      observedAt: OBSERVED,
      provenance: { sourceId: "mashov", kind: "api", fetchedAt: OBSERVED },
    });
    const again = grades([
      { subject: "מתמטיקה", grade: "90", date: "2026-12-01", type: "מבחן" },
    ]);
    expect(again[0]!.eventId).toBe(facts[0]!.eventId);
  });

  it("90 satisfies grade > 84 and 70 does not", () => {
    const condition = mathExpr();
    const high = evaluateComposeCondition({
      condition,
      facts: {
        structuredFacts: grades([
          { subject: "מתמטיקה", grade: "90", date: "2026-12-01", type: "מבחן" },
        ]),
      },
    });
    expect(high.skipSend).toBe(false);
    expect(high.matchedEventIds).toHaveLength(1);

    const low = evaluateComposeCondition({
      condition,
      facts: {
        structuredFacts: grades([
          { subject: "מתמטיקה", grade: "70", date: "2026-12-01", type: "מבחן" },
        ]),
      },
    });
    expect(low.skipSend).toBe(true);
    expect(low.skipReason).toBe("expr_not_holding");
  });

  it("non-numeric פטור does not satisfy the threshold", () => {
    const gate = evaluateComposeCondition({
      condition: mathExpr(),
      facts: {
        structuredFacts: grades([
          { subject: "מתמטיקה", grade: "פטור", date: "2026-12-01", type: "מבחן" },
        ]),
      },
    });
    expect(gate.skipSend).toBe(true);
    expect(grades([
      { subject: "מתמטיקה", grade: "פטור", date: "2026-12-01", type: "מבחן" },
    ])[0]!.status).toBe("non_numeric");
  });

  it("an unrelated subject does not trigger a subject-qualified condition", () => {
    const gate = evaluateComposeCondition({
      condition: mathExpr(),
      facts: {
        structuredFacts: grades([
          { subject: "היסטוריה", grade: "95", date: "2026-12-01", type: "מבחן" },
        ]),
      },
    });
    expect(gate.skipSend).toBe(true);
    expect(gate.skipReason).toBe("expr_fact_missing");
  });

  it("an unchanged grade does not notify again; a new date is a distinct event", () => {
    const condition = mathExpr();
    const firstRows = grades([
      { subject: "מתמטיקה", grade: "90", date: "2026-12-01", type: "מבחן" },
    ]);
    const first = evaluateComposeCondition({
      condition,
      facts: { structuredFacts: firstRows },
    });
    expect(first.skipSend).toBe(false);
    const again = evaluateComposeCondition({
      condition,
      facts: {
        structuredFacts: firstRows,
        satisfiedEventIds: first.matchedEventIds,
      },
    });
    expect(again.skipSend).toBe(true);
    expect(again.skipReason).toBe("expr_events_already_seen");

    const nextRows = grades([
      { subject: "מתמטיקה", grade: "90", date: "2026-12-01", type: "מבחן" },
      { subject: "מתמטיקה", grade: "96", date: "2026-12-08", type: "מבחן" },
    ]);
    expect(nextRows[0]!.eventId).not.toBe(nextRows[1]!.eventId);
    const next = evaluateComposeCondition({
      condition,
      facts: {
        structuredFacts: nextRows,
        satisfiedEventIds: first.matchedEventIds,
      },
    });
    expect(next.skipSend).toBe(false);
    expect(next.matchedEventIds).toEqual([nextRows[1]!.eventId]);
  });

  it("conflicting numbers for the same grade slot fail closed", () => {
    const facts = grades([
      { subject: "מתמטיקה", grade: "90", date: "2026-12-01", type: "מבחן" },
      { subject: "מתמטיקה", grade: "70", date: "2026-12-01", type: "מבחן" },
    ]);
    expect(facts).toHaveLength(1);
    expect(facts[0]!.status).toBe("conflict");
    const gate = evaluateComposeCondition({
      condition: mathExpr(),
      facts: { structuredFacts: facts },
    });
    expect(gate.skipSend).toBe(true);
    expect(gate.skipReason).toBe("expr_fact_unusable");
  });

  it("mashov_new still keys off the body fingerprint only", () => {
    const condition = parseComposeCondition({ type: "mashov_new", child: "יואב" })!;
    const changed = evaluateComposeCondition({
      condition,
      facts: {
        mashovFingerprint: "fp-new",
        structuredFacts: grades([
          { subject: "מתמטיקה", grade: "90", date: "2026-12-01", type: "מבחן" },
        ]),
      },
      lastReportSha: "fp-old",
    });
    expect(changed.skipSend).toBe(false);
    expect(changed.shaAfterSend).toBe("fp-new");
    const same = evaluateComposeCondition({
      condition,
      facts: { mashovFingerprint: "fp-old" },
      lastReportSha: "fp-old",
    });
    expect(same.skipSend).toBe(true);
  });

  it("composite AND requires the mashov expr and a market threshold together", () => {
    const condition = parseComposeCondition({
      type: "composite",
      combinator: "and",
      conditions: [
        {
          type: "expr",
          compare: "gt",
          left: { field: "mashov.grade", entity: "יואב", qualifier: "מתמטיקה" },
          right: { const: 84 },
        },
        { type: "market_price", op: "lt", value: 100, symbol: "SOLT" },
      ],
    })!;
    const both = evaluateComposeCondition({
      condition,
      facts: {
        compositeSubFacts: [
          {
            structuredFacts: grades([
              { subject: "מתמטיקה", grade: "90", date: "2026-12-01", type: "מבחן" },
            ]),
          },
          { marketPrice: 80 },
        ],
      },
    });
    expect(both.skipSend).toBe(false);
    const gradeMiss = evaluateComposeCondition({
      condition,
      facts: {
        compositeSubFacts: [
          {
            structuredFacts: grades([
              { subject: "מתמטיקה", grade: "70", date: "2026-12-01", type: "מבחן" },
            ]),
          },
          { marketPrice: 80 },
        ],
      },
      lastReportSha: "",
    });
    expect(gradeMiss.skipSend).toBe(true);
  });

  it("current behavior: a composite that is already holding does not notify for a new qualifying grade", () => {
    const condition = parseComposeCondition({
      type: "composite",
      combinator: "and",
      conditions: [
        {
          type: "expr",
          compare: "gt",
          left: { field: "mashov.grade", entity: "יואב", qualifier: "מתמטיקה" },
          right: { const: 84 },
        },
        { type: "market_price", op: "lt", value: 100, symbol: "SOLT" },
      ],
    })!;
    const first = evaluateComposeCondition({
      condition,
      facts: {
        compositeSubFacts: [
          {
            structuredFacts: grades([
              { subject: "מתמטיקה", grade: "90", date: "2026-12-01", type: "מבחן" },
            ]),
          },
          { marketPrice: 80 },
        ],
      },
      lastReportSha: "",
    });
    expect(first.skipSend).toBe(false);
    expect(first.immediateSha).toBe("composite:hold");
    expect(first.matchedEventIds).toBeUndefined();

    const laterGrade = evaluateComposeCondition({
      condition,
      facts: {
        compositeSubFacts: [
          {
            structuredFacts: grades([
              { subject: "מתמטיקה", grade: "90", date: "2026-12-01", type: "מבחן" },
              { subject: "מתמטיקה", grade: "96", date: "2026-12-08", type: "מבחן" },
            ]),
            satisfiedEventIds: ["ignored-on-parent-facts-only"],
          },
          { marketPrice: 80 },
        ],
      },
      lastReportSha: "composite:hold",
      alertWhileHolding: false,
    });
    expect(laterGrade.skipSend).toBe(true);
    expect(laterGrade.skipReason).toBe("composite_edge_already_holding");

    const levelWhileHolding = evaluateComposeCondition({
      condition,
      facts: laterGrade && {
        compositeSubFacts: [
          {
            structuredFacts: grades([
              { subject: "מתמטיקה", grade: "96", date: "2026-12-08", type: "מבחן" },
            ]),
          },
          { marketPrice: 80 },
        ],
      },
      lastReportSha: "composite:hold",
      alertWhileHolding: true,
    });
    expect(levelWhileHolding.skipSend).toBe(false);
    expect(levelWhileHolding.immediateSha).toBe("composite:hold");
  });

  it("one evaluation notifies once; the action fingerprint is only the first fresh grade", () => {
    const rows = grades([
      { subject: "מתמטיקה", grade: "90", date: "2026-12-01", type: "מבחן" },
      { subject: "מתמטיקה", grade: "96", date: "2026-12-08", type: "מבחן" },
    ]);
    const gate = evaluateComposeCondition({
      condition: mathExpr(),
      facts: { structuredFacts: rows },
    });
    expect(gate.skipSend).toBe(false);
    expect(gate.matchedEventIds).toEqual(rows.map((row) => row.eventId));
    expect(gate.shaAfterSend).toBe(rows[0]!.eventId.slice(0, 64));
  });
});
