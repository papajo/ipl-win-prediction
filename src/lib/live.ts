import { MODEL, predictProba, toFeatures, type ChaseState } from "./predict";

/**
 * Pure helpers for the Live Check / What-if mode and the optional live API feed.
 * Uses the exact same logistic regression pipeline in `predict.ts`.
 */

export interface LiveEvaluation {
  probability: number; // 0-1
  percent: number; // 0-100 rounded
  runsLeft: number;
  ballsLeft: number;
  wicketsLeft: number;
  crr: number;
  rrr: number;
  status: "in_progress" | "chased" | "fell_short" | "invalid";
  /** Any inputs not seen in the 2008-2019 training set (treated as all-zero one-hot). */
  unseenInputs: string[];
}

export function oversToBalls(overs: number): number {
  const whole = Math.floor(overs);
  const part = Math.round((overs - whole) * 10);
  const balls = Math.max(0, Math.min(5, part));
  return Math.max(0, Math.min(120, whole * 6 + balls));
}

export function ballsToOvers(balls: number): string {
  const clamped = Math.max(0, Math.min(120, Math.round(balls)));
  return `${Math.floor(clamped / 6)}.${clamped % 6}`;
}

export function evaluateLiveChase(state: ChaseState): LiveEvaluation {
  const runsLeft = state.target - state.score;
  const ballsBowled = 120 - state.balls_left;
  const wicketsLeft = 10 - state.wickets_fallen;

  const unseenInputs: string[] = [];
  if (!MODEL.categories.batting_team.includes(state.batting_team)) unseenInputs.push(state.batting_team);
  if (!MODEL.categories.bowling_team.includes(state.bowling_team)) unseenInputs.push(state.bowling_team);
  if (!MODEL.categories.city.includes(state.city)) unseenInputs.push(state.city);

  if (state.target <= 0 || state.score < 0 || state.wickets_fallen < 0 || state.wickets_fallen > 10) {
    return {
      probability: 0,
      percent: 0,
      runsLeft,
      ballsLeft: state.balls_left,
      wicketsLeft,
      crr: 0,
      rrr: 0,
      status: "invalid",
      unseenInputs,
    };
  }

  if (runsLeft <= 0) {
    return {
      probability: 1,
      percent: 100,
      runsLeft: 0,
      ballsLeft: state.balls_left,
      wicketsLeft,
      crr: ballsBowled > 0 ? state.score / (ballsBowled / 6) : 0,
      rrr: 0,
      status: "chased",
      unseenInputs,
    };
  }

  if (state.balls_left <= 0 || wicketsLeft <= 0) {
    return {
      probability: 0,
      percent: 0,
      runsLeft,
      ballsLeft: Math.max(0, state.balls_left),
      wicketsLeft: Math.max(0, wicketsLeft),
      crr: ballsBowled > 0 ? state.score / (ballsBowled / 6) : 0,
      rrr: 0,
      status: "fell_short",
      unseenInputs,
    };
  }

  const features = toFeatures(state);
  const probability = predictProba(features);

  return {
    probability,
    percent: Math.round(probability * 100),
    runsLeft,
    ballsLeft: state.balls_left,
    wicketsLeft,
    crr: ballsBowled > 0 ? features.current_run_rate : 0,
    rrr: features.required_run_rate,
    status: "in_progress",
    unseenInputs,
  };
}
