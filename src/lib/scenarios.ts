import data from "./scenarios.json";

/** One frozen moment from a held-out IPL chase (see scripts/export.py). */
export interface Scenario {
  match_id: number;
  season: number;
  date: string;
  city: string;
  venue: string;
  batting_team: string;
  bowling_team: string;
  target: number;
  score: number;
  wickets_fallen: number;
  overs: string;
  balls_left: number;
  runs_left: number;
  crr: number;
  rrr: number;
  /** 1 = the batting team chased it, 0 = fell short. */
  result: 0 | 1;
  /** The model's win probability (0-1), computed in Python at export time. */
  model_prob: number;
}

export const SCENARIOS = data as Scenario[];

export function scenarioId(s: Scenario): string {
  return `${s.match_id}-${s.balls_left}`;
}
