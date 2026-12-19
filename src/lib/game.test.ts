import { describe, expect, it } from "vitest";
import { pickRound, scoreChase, shareText, tally } from "./game";

describe("scoring", () => {
  it("gives the point to whoever is closer to what happened", () => {
    expect(scoreChase("a", 82, 76.2, 1).outcome).toBe("you");
    expect(scoreChase("a", 82, 90, 1).outcome).toBe("model");
    expect(scoreChase("a", 30, 40, 0).outcome).toBe("you");
  });

  it("calls a gap within 0.5 a tie", () => {
    expect(scoreChase("a", 80, 80.4, 1).outcome).toBe("tie");
    expect(scoreChase("a", 80, 79.5, 1).outcome).toBe("tie");
    expect(scoreChase("a", 80, 80.6, 1).outcome).toBe("model");
  });

  it("tallies points and average error", () => {
    const t = tally([scoreChase("a", 100, 50, 1), scoreChase("b", 100, 50, 0), scoreChase("c", 50, 50, 1)]);
    expect(t).toMatchObject({ you: 1, model: 1, ties: 1 });
    expect(t.youAvgError).toBeCloseTo(50);
    expect(t.modelAvgError).toBeCloseTo(50);
  });
});

describe("rounds", () => {
  it("picks 10 distinct chases", () => {
    const pool = Array.from({ length: 300 }, (_, i) => i);
    const round = pickRound(pool);
    expect(round).toHaveLength(10);
    expect(new Set(round).size).toBe(10);
  });

  it("builds a share grid", () => {
    const text = shareText(["you", "model", "tie", "you", "you", "model", "you", "tie", "model", "you"], {
      you: 5,
      model: 3,
    });
    expect(text.split("\n")[1]).toBe("🟨⬛⬜🟨🟨");
    expect(text.split("\n")[2]).toBe("⬛🟨⬜⬛🟨");
  });
});
