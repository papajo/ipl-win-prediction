export const ROUND_LENGTH = 10;
/** Distance gaps within this many percentage points are a tie. */
export const TIE_GAP = 0.5;

export type Outcome = "you" | "model" | "tie";

export interface ChaseResult {
  scenarioId: string;
  guess: number; // 0-100
  model: number; // 0-100, unrounded
  truth: 0 | 100;
  youError: number;
  modelError: number;
  outcome: Outcome;
}

/** Truth is 100 (chased it) or 0 (fell short); whoever is closer scores. */
export function scoreChase(
  scenarioId: string,
  guess: number,
  modelPct: number,
  result: 0 | 1,
): ChaseResult {
  const truth = result === 1 ? 100 : 0;
  const youError = Math.abs(guess - truth);
  const modelError = Math.abs(modelPct - truth);
  let outcome: Outcome = "tie";
  if (Math.abs(youError - modelError) > TIE_GAP) {
    outcome = youError < modelError ? "you" : "model";
  }
  return { scenarioId, guess, model: modelPct, truth, youError, modelError, outcome };
}

export interface Tally {
  you: number;
  model: number;
  ties: number;
  youAvgError: number;
  modelAvgError: number;
}

export function tally(results: ChaseResult[]): Tally {
  const n = results.length || 1;
  return {
    you: results.filter((r) => r.outcome === "you").length,
    model: results.filter((r) => r.outcome === "model").length,
    ties: results.filter((r) => r.outcome === "tie").length,
    youAvgError: results.reduce((a, r) => a + r.youError, 0) / n,
    modelAvgError: results.reduce((a, r) => a + r.modelError, 0) / n,
  };
}

/** Pick `n` distinct scenarios (no repeats within a round). */
export function pickRound<T>(pool: readonly T[], n = ROUND_LENGTH, rand: () => number = Math.random): T[] {
  const idx = pool.map((_, i) => i);
  for (let i = idx.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [idx[i], idx[j]] = [idx[j], idx[i]];
  }
  return idx.slice(0, Math.min(n, pool.length)).map((i) => pool[i]);
}

export const SHARE_SQUARES: Record<Outcome, string> = { you: "🟨", model: "⬛", tie: "⬜" };

export function shareText(outcomes: Outcome[], t: Pick<Tally, "you" | "model">, url?: string): string {
  const squares = outcomes.map((o) => SHARE_SQUARES[o]);
  const rows = [squares.slice(0, 5).join(""), squares.slice(5, 10).join("")].filter(Boolean);
  return [
    `beat the model · IPL  ${t.you}–${t.model}`,
    ...rows,
    "🟨 you  ⬛ model  ⬜ tie",
    ...(url ? [url] : []),
  ].join("\n");
}
