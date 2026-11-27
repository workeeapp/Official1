/**
 * Fail-closed eventAt extraction from web_search prose.
 *   npm test -- tests/uwm-event-at.offline.test.ts
 */
import { describe, expect, it } from "vitest";
import { JERUSALEM_TIME_ZONE } from "@workee/shared";
import {
  extractEventAtFromRetrievalText,
  inferLocaleTimeZone,
  zonedLocalToUtc,
} from "../src/services/uwm-event-at.js";
import { extractRawCandidates } from "../src/services/uwm-normalize.js";
import {
  formatReminderApplyNotice,
  formatUwmNoticeWall,
  pickUwmNoticeRecipientTimeZone,
} from "../src/services/reminder.service.js";

describe("zonedLocalToUtc", () => {
  it("Madrid winter 21:00 → 20:00Z (CET)", () => {
    const d = zonedLocalToUtc({
      year: 2026,
      month: 11,
      day: 21,
      hour: 21,
      minute: 0,
      timeZone: "Europe/Madrid",
    });
    expect(d?.toISOString()).toBe("2026-11-21T20:00:00.000Z");
  });

  it("Jerusalem 22:00 on same civil day → 20:00Z (IST winter)", () => {
    const d = zonedLocalToUtc({
      year: 2026,
      month: 11,
      day: 21,
      hour: 22,
      minute: 0,
      timeZone: "Asia/Jerusalem",
    });
    expect(d?.toISOString()).toBe("2026-11-21T20:00:00.000Z");
  });
});

describe("extractEventAtFromRetrievalText", () => {
  it("ISO with explicit Z", () => {
    const hit = extractEventAtFromRetrievalText({
      text: "Kickoff at 2026-11-21T20:00:00.000Z at the Bernabeu.",
      sources: ["https://example.com/match"],
    });
    expect(hit?.eventAtIso).toBe("2026-11-21T20:00:00.000Z");
    expect(hit?.timeZoneSource).toBe("explicit_offset");
  });

  it("ISO with +01:00 offset", () => {
    const hit = extractEventAtFromRetrievalText({
      text: "Starts 2026-11-21T21:00:00+01:00",
      sources: ["https://example.com/a"],
    });
    expect(hit?.eventAtIso).toBe("2026-11-21T20:00:00.000Z");
  });

  it("English date + time + Madrid place", () => {
    const hit = extractEventAtFromRetrievalText({
      text: "Real Madrid vs Celta will be played on November 21, 2026 at 9:00 pm in Madrid.",
      sources: ["https://www.realmadrid.com/news/match"],
    });
    expect(hit?.localWall).toBe("2026-11-21T21:00");
    expect(hit?.timeZone).toBe("Europe/Madrid");
    expect(hit?.eventAtIso).toBe("2026-11-21T20:00:00.000Z");
  });

  it("Hebrew date + שעון מדריד (not Israel wall clock)", () => {
    const text =
      "המשחק הבא של ריאל מדריד הוא מול סלטה ויגו, בשבת, 21 בנובמבר 2026, בשעה 21:00 לפי שעון מדריד — כלומר 22:00 בישראל. המשחק ייערך בסנטיאגו ברנבאו.";
    const hit = extractEventAtFromRetrievalText({
      text,
      sources: [
        "The Real Madrid-Celta match will be played on Saturday, November 21, at 9:00 pm — https://www.realmadrid.com/en-US/news/football/first-team/latest-news/el-real-madrid-celta-se-jugara-el-sabado-21-de-noviembre-a-las-21-00-horas-21-10-2026?utm_source=openai",
      ],
    });
    expect(hit).not.toBeNull();
    expect(hit!.timeZone).toBe("Europe/Madrid");
    expect(hit!.localWall).toBe("2026-11-21T21:00");
    // 21:00 Madrid ≠ 21:00 Israel
    expect(hit!.eventAtIso).toBe("2026-11-21T20:00:00.000Z");
    expect(hit!.snippet).toMatch(/21|נובמבר|21:00/);
  });

  it("inverted Israel/Spain gloss vs English 9pm → fail closed (conflict)", () => {
    // Hosted search sometimes swaps the conversion line; English 9pm Madrid
    // disagrees with the inverted pair → do not invent a kickoff.
    const text =
      "המשחק הבא של ריאל מדריד נגד סלטה ויגו, 21 בנובמבר 2026, בשעה 21:00 לפי שעון ישראל (20:00 בספרד). יתקיים בסנטיאגו ברנבאו.";
    const hit = extractEventAtFromRetrievalText({
      text,
      sources: [
        "The Real Madrid-Celta match will be played on Saturday, November 21, at 9:00 pm — https://www.realmadrid.com/en-US/news/x-21-10-2026",
      ],
    });
    expect(hit).toBeNull();
  });

  it("correct Madrid+Israel conversion pair + English 9pm → 20:00Z", () => {
    const text =
      "ריאל מדריד נגד סלטה, 21 בנובמבר 2026, בשעה 21:00 לפי שעון מדריד (22:00 בישראל), ברנבאו.";
    const hit = extractEventAtFromRetrievalText({
      text,
      sources: [
        "November 21, 2026 at 9:00 pm — https://www.realmadrid.com/news/x",
      ],
    });
    expect(hit?.eventAtIso).toBe("2026-11-21T20:00:00.000Z");
    expect(hit?.timeZone).toBe("Europe/Madrid");
  });

  it("URL publication date DD-MM-YYYY is NOT used as eventAt", () => {
    // Event clearly Nov 21; URL path has 21-10-2026 (publication).
    const hit = extractEventAtFromRetrievalText({
      text: "Match on 21 בנובמבר 2026 בשעה 21:00 לפי שעון מדריד.",
      sources: [
        "https://www.realmadrid.com/news/el-partido-21-10-2026",
      ],
    });
    expect(hit?.localWall).toBe("2026-11-21T21:00");
    expect(hit?.eventAtIso).toBe("2026-11-21T20:00:00.000Z");
  });

  it("URL-only date with no prose event → null (fail closed)", () => {
    const hit = extractEventAtFromRetrievalText({
      text: "See the club site for details.",
      sources: [
        "https://www.realmadrid.com/news/update-21-10-2026",
      ],
    });
    expect(hit).toBeNull();
  });

  it("date without time → null", () => {
    const hit = extractEventAtFromRetrievalText({
      text: "Real Madrid play Celta on November 21, 2026 in Madrid.",
      sources: ["https://www.realmadrid.com/a"],
    });
    expect(hit).toBeNull();
  });

  it("time without timezone/place → null", () => {
    const hit = extractEventAtFromRetrievalText({
      text: "The match is on November 21, 2026 at 21:00.",
      sources: ["https://example.com/sports/match"],
    });
    expect(hit).toBeNull();
  });

  it("English date without year → null", () => {
    const hit = extractEventAtFromRetrievalText({
      text: "Kickoff Saturday, November 21, at 9:00 pm in Madrid.",
      sources: ["https://www.realmadrid.com/a"],
    });
    expect(hit).toBeNull();
  });

  it("conflicting absolute ISOs → null", () => {
    const hit = extractEventAtFromRetrievalText({
      text: "One source 2026-11-21T20:00:00.000Z other 2026-11-22T20:00:00.000Z",
      sources: ["https://example.com/a"],
    });
    expect(hit).toBeNull();
  });
});

describe("extractRawCandidates wires eventAt + provenance attrs", () => {
  it("attaches eventAt and extraction attributes for Real Madrid prose", () => {
    const text =
      "המשחק הבא של ריאל מדריד הוא מול סלטה ויגו, בשבת, 21 בנובמבר 2026, בשעה 21:00 לפי שעון מדריד — כלומר 22:00 בישראל.\nhttps://www.realmadrid.com/en-US/news/match";
    const rows = extractRawCandidates({
      text,
      sources: [
        "https://www.realmadrid.com/en-US/news/football/first-team/latest-news/el-real-madrid-celta-se-jugara-el-sabado-21-de-noviembre-a-las-21-00-horas-21-10-2026",
      ],
    });
    expect(rows.length).toBeGreaterThan(0);
    expect(rows[0]!.eventAt).toBe("2026-11-21T20:00:00.000Z");
    expect(rows[0]!.attributes?.eventAtTimeZone).toBe("Europe/Madrid");
    expect(rows[0]!.attributes?.eventAtLocal).toBe("2026-11-21T21:00");
    expect(rows[0]!.attributes?.eventAtExtractedFrom).toBe("web_search_prose");
    expect(String(rows[0]!.attributes?.eventAtSnippet ?? "").length).toBeGreaterThan(0);
  });

  it("fixture path still wins (page-path regression)", () => {
    const rows = extractRawCandidates({
      text: `UWM_FIXTURE_ITEMS: ${JSON.stringify([
        {
          title: "Fixture Match",
          url: "https://p.example/m",
          sourceUrls: ["https://p.example/m"],
          eventAt: "2026-06-01T17:00:00.000Z",
          retrievalOk: true,
        },
      ])}\n\n`,
      sources: ["https://p.example/m"],
    });
    expect(rows).toHaveLength(1);
    expect(rows[0]!.eventAt).toBe("2026-06-01T17:00:00.000Z");
    expect(rows[0]!.attributes?.eventAtExtractedFrom).toBeUndefined();
  });
});

describe("multi-user timezone fallback (T1–T7)", () => {
  it("T1: Israel / Hebrew no zone → Asia/Jerusalem UTC (legacy)", () => {
    const hit = extractEventAtFromRetrievalText({
      text: "ההרשמה נפתחת ב-28 בנובמבר 2026 בשעה 19:00.",
      sources: ["https://example.com/register"],
    });
    expect(hit?.eventAtIso).toBe("2026-11-28T17:00:00.000Z");
    expect(hit?.timeZone).toBe("Asia/Jerusalem");
    expect(hit?.timeZoneSource).toBe("locale_default");
  });

  it("T2: America/New_York user default, English wall, no place cue", () => {
    const hit = extractEventAtFromRetrievalText({
      text: "Registration opens on November 28, 2026 at 19:00.",
      sources: ["https://example.com/register"],
      defaultTimeZone: "America/New_York",
    });
    // EST (Nov) UTC−5 → 19:00 local = 00:00Z next day
    expect(hit?.eventAtIso).toBe("2026-11-29T00:00:00.000Z");
    expect(hit?.timeZone).toBe("America/New_York");
    expect(hit?.timeZoneSource).toBe("user_default");
  });

  it("T3: Europe/London user default, local wall, no place cue", () => {
    const hit = extractEventAtFromRetrievalText({
      text: "Doors open on November 28, 2026 at 19:00.",
      sources: ["https://example.com/doors"],
      defaultTimeZone: "Europe/London",
    });
    // GMT in November → 19:00Z
    expect(hit?.eventAtIso).toBe("2026-11-28T19:00:00.000Z");
    expect(hit?.timeZone).toBe("Europe/London");
    expect(hit?.timeZoneSource).toBe("user_default");
  });

  it("T4: Israeli user + London event cue → London wins over user TZ", () => {
    const hit = extractEventAtFromRetrievalText({
      text: "הקונצרט ב-28 בנובמבר 2026 בשעה 19:00 לפי שעון לונדון.",
      sources: ["https://www.example.co.il/concert"],
      defaultTimeZone: "Asia/Jerusalem",
    });
    expect(hit?.timeZone).toBe("Europe/London");
    expect(hit?.eventAtIso).toBe("2026-11-28T19:00:00.000Z");
    expect(hit?.timeZoneSource).toBe("named_zone");
  });

  it("T5: DST — NY winter vs summer; spring gap fail-closed", () => {
    const winter = zonedLocalToUtc({
      year: 2026,
      month: 1,
      day: 15,
      hour: 12,
      minute: 0,
      timeZone: "America/New_York",
    });
    expect(winter?.toISOString()).toBe("2026-01-15T17:00:00.000Z"); // EST
    const summer = zonedLocalToUtc({
      year: 2026,
      month: 7,
      day: 15,
      hour: 12,
      minute: 0,
      timeZone: "America/New_York",
    });
    expect(summer?.toISOString()).toBe("2026-07-15T16:00:00.000Z"); // EDT
    // 2026-03-08 02:30 does not exist in America/New_York (spring forward).
    expect(
      zonedLocalToUtc({
        year: 2026,
        month: 3,
        day: 8,
        hour: 2,
        minute: 30,
        timeZone: "America/New_York",
      }),
    ).toBeNull();
  });

  it("T6: notice — event in London wall, remind in Jerusalem recipient wall", () => {
    const eventAtIso = "2026-11-28T19:00:00.000Z"; // 19:00 London
    const preciseFireAtIso = "2026-11-28T18:00:00.000Z"; // T−60
    const notice = formatReminderApplyNotice({
      removed: [],
      missed: [],
      saved: [
        {
          item: "קונצרט",
          fireAt: "x",
          uwmBootstrap: {
            armStatus: "armed",
            eventAtIso,
            eventAtTimeZone: "Europe/London",
            recipientTimeZone: JERUSALEM_TIME_ZONE,
            recipientTimeZoneBasis: "single_recipient",
            preciseFireAtIso,
            fireAtIso: preciseFireAtIso,
            itemTitle: null,
          },
        },
      ],
    });
    expect(notice).toContain("האירוע ב־2026-11-28 19:00 (Europe/London)");
    expect(notice).toContain(
      `אזכיר ב־2026-11-28 20:00 (${JERUSALEM_TIME_ZONE})`,
    );
  });

  it("T7: Madrid cue beats user default; Hebrew does not override valid user TZ", () => {
    const madrid = extractEventAtFromRetrievalText({
      text: "המשחק ב-21 בנובמבר 2026 בשעה 21:00 לפי שעון מדריד.",
      sources: ["https://www.example.co.il/x"],
      defaultTimeZone: "America/New_York",
    });
    expect(madrid?.timeZone).toBe("Europe/Madrid");
    expect(madrid?.eventAtIso).toBe("2026-11-21T20:00:00.000Z");

    // Valid user TZ wins over Hebrew/*.il legacy (no event-local zone).
    const userWins = extractEventAtFromRetrievalText({
      text: "ההרשמה נפתחת ב-28 בנובמבר 2026 בשעה 19:00.",
      sources: ["https://www.example.co.il/register"],
      defaultTimeZone: "America/New_York",
    });
    expect(userWins?.timeZone).toBe("America/New_York");
    expect(userWins?.timeZoneSource).toBe("user_default");
    expect(userWins?.eventAtIso).toBe("2026-11-29T00:00:00.000Z");

    expect(
      inferLocaleTimeZone(
        "משחק במדריד בשעה 21:00",
        ["https://www.football.org.il/x"],
        "Asia/Jerusalem",
      ),
    ).toBeNull();
  });
});

describe("UWM notice recipient TZ + wall formatting (audit fix)", () => {
  const eventAtIso = "2026-11-28T19:00:00.000Z";
  const preciseFireAtIso = "2026-11-28T18:00:00.000Z";

  function armedNotice(boot: {
    eventAtTimeZone: string | null;
    recipientTimeZone: string | null;
    recipientTimeZoneBasis:
      | "single_recipient"
      | "first_of_many"
      | "owner_fallback"
      | "none";
  }): string {
    return formatReminderApplyNotice({
      removed: [],
      missed: [],
      saved: [
        {
          item: "מעקב",
          fireAt: "x",
          uwmBootstrap: {
            armStatus: "armed",
            eventAtIso,
            preciseFireAtIso,
            fireAtIso: preciseFireAtIso,
            itemTitle: null,
            ...boot,
          },
        },
      ],
    });
  }

  it("Employee recipient TZ differs from Watch owner — uses recipient", () => {
    const picked = pickUwmNoticeRecipientTimeZone({
      destinations: [{ kind: "employee", timeZone: "Europe/London" }],
      ownerTimeZone: "America/New_York",
    });
    expect(picked).toEqual({
      timeZone: "Europe/London",
      basis: "single_recipient",
    });
    const notice = armedNotice({
      eventAtTimeZone: "Europe/London",
      recipientTimeZone: "Europe/London",
      recipientTimeZoneBasis: "single_recipient",
    });
    expect(notice).toContain("אזכיר ב־2026-11-28 18:00 (Europe/London)");
    expect(notice).not.toContain("America/New_York");
    expect(notice).not.toContain("13:00"); // NY wall for same instant
  });

  it("phone/Contact dest — not shown as owner local wall", () => {
    const picked = pickUwmNoticeRecipientTimeZone({
      destinations: [{ kind: "phone" }],
      ownerTimeZone: JERUSALEM_TIME_ZONE,
    });
    expect(picked).toEqual({ timeZone: null, basis: "none" });
    const notice = armedNotice({
      eventAtTimeZone: "Europe/London",
      recipientTimeZone: null,
      recipientTimeZoneBasis: "none",
    });
    // Remind line is UTC-labeled — not Jerusalem 20:00 from owner TZ.
    expect(notice).toContain("אזכיר ב־2026-11-28 18:00 UTC");
    expect(notice).not.toContain("אזכיר ב־2026-11-28 20:00");
  });

  it("multi-ping different TZs — first employee zone + first-recipient note", () => {
    const picked = pickUwmNoticeRecipientTimeZone({
      destinations: [
        { kind: "employee", timeZone: "Europe/London" },
        { kind: "employee", timeZone: "America/New_York" },
      ],
      ownerTimeZone: JERUSALEM_TIME_ZONE,
    });
    expect(picked).toEqual({
      timeZone: "Europe/London",
      basis: "first_of_many",
    });
    const notice = armedNotice({
      eventAtTimeZone: "Europe/London",
      recipientTimeZone: "Europe/London",
      recipientTimeZoneBasis: "first_of_many",
    });
    expect(notice).toContain("אזכיר ב־2026-11-28 18:00 (Europe/London)");
    expect(notice).toContain("(לפי אזור הזמן של הנמען הראשון)");
  });

  it("missing/invalid eventAtTimeZone → UTC labeled event wall", () => {
    expect(formatUwmNoticeWall(eventAtIso, null)).toBe(
      "2026-11-28 19:00 UTC",
    );
    expect(formatUwmNoticeWall(eventAtIso, "Not/AZone")).toBe(
      "2026-11-28 19:00 UTC",
    );
    const notice = armedNotice({
      eventAtTimeZone: null,
      recipientTimeZone: JERUSALEM_TIME_ZONE,
      recipientTimeZoneBasis: "single_recipient",
    });
    expect(notice).toContain("האירוע ב־2026-11-28 19:00 UTC");
    expect(notice).not.toContain("האירוע ב־2026-11-28 21:00"); // no silent IST
  });

  it("missing/invalid recipientTimeZone → UTC labeled remind wall", () => {
    expect(formatUwmNoticeWall(preciseFireAtIso, null)).toBe(
      "2026-11-28 18:00 UTC",
    );
    const notice = armedNotice({
      eventAtTimeZone: "Europe/London",
      recipientTimeZone: null,
      recipientTimeZoneBasis: "none",
    });
    expect(notice).toContain("אזכיר ב־2026-11-28 18:00 UTC");
  });

  it("regression: Israeli single recipient keeps Jerusalem wall with IANA label", () => {
    const picked = pickUwmNoticeRecipientTimeZone({
      destinations: [{ kind: "employee", timeZone: JERUSALEM_TIME_ZONE }],
      ownerTimeZone: JERUSALEM_TIME_ZONE,
    });
    expect(picked.basis).toBe("single_recipient");
    const notice = armedNotice({
      eventAtTimeZone: JERUSALEM_TIME_ZONE,
      recipientTimeZone: JERUSALEM_TIME_ZONE,
      recipientTimeZoneBasis: "single_recipient",
    });
    expect(notice).toContain(
      `האירוע ב־2026-11-28 21:00 (${JERUSALEM_TIME_ZONE})`,
    );
    expect(notice).toContain(
      `אזכיר ב־2026-11-28 20:00 (${JERUSALEM_TIME_ZONE})`,
    );
    expect(notice).not.toContain("UTC");
  });

  it("owner_fallback is explicit when no ping employees", () => {
    const picked = pickUwmNoticeRecipientTimeZone({
      destinations: [],
      ownerTimeZone: "America/New_York",
    });
    expect(picked).toEqual({
      timeZone: "America/New_York",
      basis: "owner_fallback",
    });
    const notice = armedNotice({
      eventAtTimeZone: "Europe/London",
      recipientTimeZone: "America/New_York",
      recipientTimeZoneBasis: "owner_fallback",
    });
    expect(notice).toContain("אזכיר ב־2026-11-28 13:00 (America/New_York)");
    expect(notice).not.toContain("לפי אזור הזמן של הנמען הראשון");
  });
});

describe("UWM notice zone labels (final review)", () => {
  const eventAtIso = "2026-11-28T19:00:00.000Z";
  const preciseFireAtIso = "2026-11-28T18:00:00.000Z";

  function armedNotice(boot: {
    eventAtTimeZone: string | null;
    recipientTimeZone: string | null;
    recipientTimeZoneBasis:
      | "single_recipient"
      | "first_of_many"
      | "owner_fallback"
      | "none";
  }): string {
    return formatReminderApplyNotice({
      removed: [],
      missed: [],
      saved: [
        {
          item: "מעקב",
          fireAt: "x",
          uwmBootstrap: {
            armStatus: "armed",
            eventAtIso,
            preciseFireAtIso,
            fireAtIso: preciseFireAtIso,
            itemTitle: null,
            ...boot,
          },
        },
      ],
    });
  }

  it("1: event wall always appends IANA (including single recipient)", () => {
    expect(formatUwmNoticeWall(eventAtIso, "Europe/London")).toBe(
      "2026-11-28 19:00 (Europe/London)",
    );
    const notice = armedNotice({
      eventAtTimeZone: "Europe/London",
      recipientTimeZone: JERUSALEM_TIME_ZONE,
      recipientTimeZoneBasis: "single_recipient",
    });
    expect(notice).toContain("האירוע ב־2026-11-28 19:00 (Europe/London)");
  });

  it("2a: remind wall with known TZ always appends IANA", () => {
    expect(formatUwmNoticeWall(preciseFireAtIso, "Europe/London")).toBe(
      "2026-11-28 18:00 (Europe/London)",
    );
    const notice = armedNotice({
      eventAtTimeZone: "Europe/London",
      recipientTimeZone: "Europe/London",
      recipientTimeZoneBasis: "single_recipient",
    });
    expect(notice).toContain("אזכיר ב־2026-11-28 18:00 (Europe/London)");
  });

  it("2b: remind wall with unknown TZ appends UTC", () => {
    expect(formatUwmNoticeWall(preciseFireAtIso, null)).toBe(
      "2026-11-28 18:00 UTC",
    );
    const notice = armedNotice({
      eventAtTimeZone: "Europe/London",
      recipientTimeZone: null,
      recipientTimeZoneBasis: "none",
    });
    expect(notice).toContain("אזכיר ב־2026-11-28 18:00 UTC");
  });

  it("3: multi-ping clarifies first-recipient timezone basis", () => {
    const notice = armedNotice({
      eventAtTimeZone: "Europe/London",
      recipientTimeZone: "Europe/London",
      recipientTimeZoneBasis: "first_of_many",
    });
    expect(notice).toContain("אזכיר ב־2026-11-28 18:00 (Europe/London)");
    expect(notice).toContain("(לפי אזור הזמן של הנמען הראשון)");
    expect(notice).toMatch(
      /אזכיר ב־2026-11-28 18:00 \(Europe\/London\) \(לפי אזור הזמן של הנמען הראשון\)/,
    );
  });
});
