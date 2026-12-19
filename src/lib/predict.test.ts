import { describe, expect, it } from "vitest";
import { explainPrediction, MODEL, predictProba, toFeatures, winProbability } from "./predict";
import { SCENARIOS } from "./scenarios";
import fixtures from "./sanity-fixtures.json";
import { TEAM_CODES } from "./teams";

describe("TypeScript predictor matches the Python pipeline", () => {
  it("has ~300 scenarios", () => {
    expect(SCENARIOS.length).toBeGreaterThanOrEqual(250);
  });

  it.each(SCENARIOS.map((s) => [`${s.match_id}@${s.overs}`, s] as const))(
    "scenario %s within 1e-6",
    (_, s) => {
      expect(Math.abs(winProbability(s) - s.model_prob)).toBeLessThan(1e-6);
    },
  );

  it.each(fixtures.map((f) => [f.label, f] as const))("sanity chase: %s", (_, f) => {
    expect(Math.abs(winProbability(f) - f.model_prob)).toBeLessThan(1e-6);
  });

  it("treats an unknown category as all zeros", () => {
    const base = toFeatures({ ...fixtures[0], city: "Mumbai" });
    const unknown = { ...base, city: "Atlantis" };
    const p = predictProba(unknown);
    expect(p).toBeGreaterThan(0);
    expect(p).toBeLessThan(1);
    expect(p).not.toBeCloseTo(predictProba(base), 6);
  });

  it("weights line up with the categories", () => {
    const n =
      MODEL.categorical.reduce((a, c) => a + MODEL.categories[c].length, 0) + MODEL.numeric.length;
    expect(MODEL.coefficients).toHaveLength(n);
  });

  it("every team in the data has a short code", () => {
    for (const t of [...MODEL.categories.batting_team, ...MODEL.categories.bowling_team]) {
      expect(TEAM_CODES[t as string], String(t)).toBeTruthy();
    }
  });

  it("explainPrediction impacts sum back to the exact model probability", () => {
    const s = SCENARIOS[0];
    const contributions = explainPrediction(s);
    const z = MODEL.intercept + contributions.reduce((a, c) => a + c.impact, 0);
    const p = 1 / (1 + Math.exp(-z));
    expect(Math.abs(p - s.model_prob)).toBeLessThan(1e-6);
    expect(contributions.length).toBe(9);
  });
});
