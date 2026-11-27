/**
 * G6 / P2.0 — Ambient filings are speaker-scoped (own + shared-with-me).
 * Owner seeAll still covers lists/tasks/clocks; about-person dump loads the
 * subject's book via getEmployeeRecordSnapshot(aboutPerson.id).
 *
 * Run (cwd backend):
 *   npm run test:eval-db -- tests/filing-ambient-privacy.eval-db.test.ts
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { prisma } from "../src/database/prisma.js";
import { getEmployeeRecordSnapshot } from "../src/services/employee-records.service.js";
import {
  assertEvalDbAndGtfsUntouched,
  cleanupHarnessAccount,
  createHarnessAccount,
  type HarnessAccount,
} from "./helpers/eval-live-provider-harness.js";

const TIMEOUT = 120_000;

describe("filing ambient privacy (eval-db)", () => {
  let account: HarnessAccount;
  let ownerId = "";
  let memberId = "";
  let privateMemberFilingId = "";
  let sharedFilingId = "";
  let ownerFilingId = "";

  beforeAll(async () => {
    await assertEvalDbAndGtfsUntouched();
    account = await createHarnessAccount("טל-g6", { partners: ["מיכל-g6"] });
    ownerId = account.employeeId;
    memberId = account.partners[0]!.id;

    const ownerFiling = await prisma.employeeFiling.create({
      data: {
        employeeId: ownerId,
        itemName: "עיסוק-בעלים",
        itemInfo: "ניהול חשבון",
        itemDescription: "",
        addedById: ownerId,
        scope: "personal",
        visibleTo: [ownerId],
      },
    });
    ownerFilingId = ownerFiling.id;

    const privateMember = await prisma.employeeFiling.create({
      data: {
        employeeId: memberId,
        itemName: "העדפה-פרטית-מיכל",
        itemInfo: "אל תציעי לי שיתוף באופן יזום",
        itemDescription: "",
        addedById: memberId,
        scope: "personal",
        visibleTo: [memberId],
      },
    });
    privateMemberFilingId = privateMember.id;

    const shared = await prisma.employeeFiling.create({
      data: {
        employeeId: memberId,
        itemName: "שגרת-בית-משותפת",
        itemInfo: "מנהלים קניות יחד",
        itemDescription: "",
        addedById: memberId,
        scope: "shared",
        visibleTo: [memberId, ownerId],
      },
    });
    sharedFilingId = shared.id;
  }, TIMEOUT);

  afterAll(async () => {
    await prisma.employeeFiling
      .deleteMany({
        where: {
          id: { in: [ownerFilingId, privateMemberFilingId, sharedFilingId] },
        },
      })
      .catch(() => undefined);
    if (account) await cleanupHarnessAccount(account);
  });

  it(
    "owner ambient snapshot excludes another member's private filing",
    async () => {
      const snap = await getEmployeeRecordSnapshot(ownerId);
      const ids = snap.filing.map((row) => row.filing_id);
      const infos = snap.filing.map((row) => row.item_info);
      expect(ids).toContain(ownerFilingId);
      expect(ids).not.toContain(privateMemberFilingId);
      expect(infos.join("\n")).not.toContain("אל תציעי לי שיתוף באופן יזום");
    },
    TIMEOUT,
  );

  it(
    "owner ambient snapshot includes a filing explicitly shared with them",
    async () => {
      const snap = await getEmployeeRecordSnapshot(ownerId);
      const shared = snap.filing.find((row) => row.filing_id === sharedFilingId);
      expect(shared).toBeTruthy();
      expect(shared?.scope).toBe("shared");
      expect(shared?.item_name).toBe("שגרת-בית-משותפת");
    },
    TIMEOUT,
  );

  it(
    "about-person path: owner loads member book and sees that member's private filing",
    async () => {
      // Production owner dump uses getEmployeeRecordSnapshot(aboutPerson.id).
      const aboutSnap = await getEmployeeRecordSnapshot(memberId);
      const ids = aboutSnap.filing.map((row) => row.filing_id);
      expect(ids).toContain(privateMemberFilingId);
      expect(ids).toContain(sharedFilingId);
      expect(ids).not.toContain(ownerFilingId);
      const privateRow = aboutSnap.filing.find(
        (row) => row.filing_id === privateMemberFilingId,
      );
      expect(privateRow?.item_info).toContain("אל תציעי לי שיתוף");
    },
    TIMEOUT,
  );

  it(
    "non-owner ambient snapshot still excludes the owner's private filing",
    async () => {
      const snap = await getEmployeeRecordSnapshot(memberId);
      const ids = snap.filing.map((row) => row.filing_id);
      expect(ids).toContain(privateMemberFilingId);
      expect(ids).not.toContain(ownerFilingId);
      // Shared row is on member's book — still visible as own shared row.
      expect(ids).toContain(sharedFilingId);
    },
    TIMEOUT,
  );
});
