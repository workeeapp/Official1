/**
 * P0 A2: dead stop-series safety-net module must stay gone.
 * RECENT_OUTBOUND + STOP SERIES prompts remain in chat.service.
 */
import { describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));

describe("stop-series-after-ping removed (P0 A2)", () => {
  it("module file is deleted; chat keeps RECENT_OUTBOUND + STOP SERIES prompts only", () => {
    expect(
      existsSync(join(here, "../src/services/stop-series-after-ping.ts")),
    ).toBe(false);
    const chatSrc = readFileSync(
      join(here, "../src/services/chat.service.ts"),
      "utf8",
    );
    expect(chatSrc).not.toContain("stop-series-after-ping");
    expect(chatSrc).not.toContain("applyStopSeriesAfterPingSafetyNet");
    expect(chatSrc).toContain("RECENT_OUTBOUND");
    expect(chatSrc).toContain("STOP SERIES");
  });
});
