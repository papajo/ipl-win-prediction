import { describe, expect, it } from "vitest";
import { getCoachInsight, winRateText } from "./coach";
import { SCENARIOS, scenarioId } from "./scenarios";

describe("Coach insights", () => {
  it("covers every scenario in scenarios.json without leaking results", () => {
    for (const s of SCENARIOS) {
      const id = scenarioId(s);
      const c = getCoachInsight(id);
      expect(c, `missing coach for ${id}`).not.toBeNull();
      if (!c) continue;
      expect(c.overs.length).toBeGreaterThan(0);
      expect(c.last12.length).toBeGreaterThan(0);
      expect(c.players.length).toBeGreaterThan(0);
      expect("result" in c).toBe(false);
      expect("model_prob" in c).toBe(false);
    }
  });

  it("formats win rates safely", () => {
    expect(winRateText({ won: 0, total: 0 })).toBe("No prior chases");
    expect(winRateText({ won: 11, total: 20 })).toBe("11/20 won (55%)");
  });
});
