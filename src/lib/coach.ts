import data from "./coach.json";

export interface BatNow {
  runs: number;
  balls: number;
  fours: number;
  sixes: number;
  out: string | null;
}

export interface BowlNow {
  overs: string;
  runs: number;
  wickets: number;
}

export interface BatPrior {
  runs: number;
  balls: number;
  innings: number;
  sr: number;
}

export interface BowlPrior {
  wickets: number;
  balls: number;
  runs: number;
  econ: number;
}

export type CoachPlayer =
  | { name: string; role: "batting" | "out"; style: string; now: BatNow; prior: BatPrior | null }
  | { name: string; role: "bowling"; style: string; now: BowlNow; prior: BowlPrior | null };

export interface CoachInsight {
  /** [runs, wickets] per completed over up to the frozen moment. */
  overs: [number, number][];
  /** Last 12 deliveries leading up to the frozen moment. */
  last12: string[];
  /** Prior IPL chases at this city (strictly before match date). */
  venue: { won: number; total: number };
  /** Prior IPL chases with batting_team chasing against bowling_team (strictly before match date). */
  h2h: { won: number; total: number };
  /** Ordered list of players to inspect one by one: batters, bowler, dismissed batters. */
  players: CoachPlayer[];
}

const COACH_MAP = data as unknown as Record<string, CoachInsight>;

export function getCoachInsight(id: string): CoachInsight | null {
  return COACH_MAP[id] ?? null;
}

export function winRateText(stat: { won: number; total: number }): string {
  if (stat.total === 0) return "No prior chases";
  return `${stat.won}/${stat.total} won (${Math.round((stat.won / stat.total) * 100)}%)`;
}
