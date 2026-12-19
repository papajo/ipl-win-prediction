import { describe, expect, it } from "vitest";
import { ballsToOvers, evaluateLiveChase, oversToBalls } from "./live";

describe("overs conversion", () => {
  it("converts overs to balls and back", () => {
    expect(oversToBalls(0)).toBe(0);
    expect(oversToBalls(10)).toBe(60);
    expect(oversToBalls(10.3)).toBe(63);
    expect(oversToBalls(19.5)).toBe(119);
    expect(oversToBalls(20)).toBe(120);
    expect(ballsToOvers(63)).toBe("10.3");
    expect(ballsToOvers(120)).toBe("20.0");
  });
});

describe("evaluateLiveChase", () => {
  it("matches the model on an in-progress chase", () => {
    const res = evaluateLiveChase({
      batting_team: "Mumbai Indians",
      bowling_team: "Chennai Super Kings",
      city: "Mumbai",
      target: 180,
      score: 90,
      wickets_fallen: 3,
      balls_left: 60,
    });
    expect(res.status).toBe("in_progress");
    expect(res.percent).toBeGreaterThan(50);
    expect(res.percent).toBeLessThan(100);
    expect(res.runsLeft).toBe(90);
    expect(res.unseenInputs).toEqual([]);
  });

  it("handles already chased and fell short states", () => {
    const won = evaluateLiveChase({
      batting_team: "Mumbai Indians",
      bowling_team: "Chennai Super Kings",
      city: "Mumbai",
      target: 180,
      score: 180,
      wickets_fallen: 4,
      balls_left: 6,
    });
    expect(won.status).toBe("chased");
    expect(won.percent).toBe(100);

    const lost = evaluateLiveChase({
      batting_team: "Mumbai Indians",
      bowling_team: "Chennai Super Kings",
      city: "Mumbai",
      target: 180,
      score: 150,
      wickets_fallen: 10,
      balls_left: 12,
    });
    expect(lost.status).toBe("fell_short");
    expect(lost.percent).toBe(0);
  });

  it("supports modern teams (GT, LSG) directly in the 2008-2026 model", () => {
    const res = evaluateLiveChase({
      batting_team: "Gujarat Titans",
      bowling_team: "Lucknow Super Giants",
      city: "Ahmedabad",
      target: 180,
      score: 90,
      wickets_fallen: 2,
      balls_left: 60,
    });
    expect(res.status).toBe("in_progress");
    expect(res.unseenInputs).toEqual([]);
    expect(res.percent).toBeGreaterThan(0);
    expect(res.percent).toBeLessThan(100);
  });

  it("flags truly unknown inputs without failing", () => {
    const res = evaluateLiveChase({
      batting_team: "Gujarat Titans",
      bowling_team: "Lucknow Super Giants",
      city: "Atlantis",
      target: 180,
      score: 90,
      wickets_fallen: 2,
      balls_left: 60,
    });
    expect(res.status).toBe("in_progress");
    expect(res.unseenInputs).toEqual(["Atlantis"]);
  });
});
