/**
 * Tips-P0a — emitability + entity qty against real SYSTEM_TIP_SEEDS (not fixtures).
 */
import { describe, expect, it } from "vitest";
import {
  tipMayEmitUnderNextStepMode,
  tipTextHasNextStep,
} from "../src/services/pie-arbitration.js";
import { renderStaticTipText } from "../src/services/tip-compose.js";
import { SYSTEM_TIP_SEEDS } from "../src/services/tip-catalog.js";
import { COMPLEMENTARY_TIP_KEYS } from "../src/services/tips.service.js";
import { capabilityIdsForTipKey } from "../src/services/capability-catalog.js";
import { softTryOpportunityCapsForTipKey } from "../src/services/opportunity.service.js";

function seed(key: string) {
  const row = SYSTEM_TIP_SEEDS.find((s) => s.key === key);
  expect(row, key).toBeTruthy();
  return row!;
}

describe("Tips-P0a real seed emitability", () => {
  it("complementary seeds pass requireNextStep mode", () => {
    for (const key of COMPLEMENTARY_TIP_KEYS) {
      const tip = seed(key);
      expect(
        tipMayEmitUnderNextStepMode({ key: tip.key, text: tip.text }),
        key,
      ).toBe(true);
      expect(tipTextHasNextStep(tip.text), key).toBe(true);
    }
  });

  it("shopping_mid_qty is next-step + entity-grounded for different labels", () => {
    const tip = seed("shopping_mid_qty");
    expect(tipMayEmitUnderNextStepMode(tip)).toBe(true);
    expect(tip.text).toContain("{item_label}");
    expect(tip.text).not.toMatch(/עגבניות/);

    const milk = renderStaticTipText(tip.text, { item_label: "חלב" });
    const yogurt = renderStaticTipText(tip.text, { item_label: "יוגורט" });
    expect(milk).toContain("חלב");
    expect(milk).not.toContain("יוגורט");
    expect(yogurt).toContain("יוגורט");
    expect(yogurt).not.toContain("חלב");
    expect(milk).not.toMatch(/עגבניות|2 ק/);
    expect(yogurt).not.toMatch(/עגבניות|2 ק/);
  });

  it("shopping_basic_add is how-to shopping_list; share tip owns Soft Try share", () => {
    const howto = seed("shopping_basic_add");
    expect(tipMayEmitUnderNextStepMode(howto)).toBe(true);
    expect(capabilityIdsForTipKey("shopping_basic_add")).toEqual([
      "shopping_list",
    ]);
    expect(softTryOpportunityCapsForTipKey("shopping_basic_add")).toEqual([]);

    expect(capabilityIdsForTipKey("shopping_adv_share")).toEqual(["list_share"]);
    expect(softTryOpportunityCapsForTipKey("shopping_adv_share")).toEqual([
      "share",
    ]);
  });

  it("general_* and prospect_* stay excluded under next-step without prospect flag", () => {
    expect(
      tipMayEmitUnderNextStepMode(seed("general_weather")),
    ).toBe(false);
    expect(
      tipMayEmitUnderNextStepMode(seed("prospect_onboard_shopping")),
    ).toBe(false);
    expect(
      tipMayEmitUnderNextStepMode(seed("prospect_onboard_shopping"), {
        allowProspectOnboard: true,
      }),
    ).toBe(true);
  });
});
