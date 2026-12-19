import modelJson from "./model.json";

/**
 * Pure TypeScript copy of the trained sklearn pipeline:
 *   ColumnTransformer[OneHotEncoder(handle_unknown="ignore") on batting_team, bowling_team, city
 *                     + StandardScaler on the 6 numeric features] -> LogisticRegression
 * The weights live in model.json, written by scripts/export.py.
 */

export type CategoricalColumn = "batting_team" | "bowling_team" | "city";
export type NumericColumn =
  | "runs_left"
  | "balls_left"
  | "wickets_left"
  | "target"
  | "current_run_rate"
  | "required_run_rate";

export interface ModelParams {
  categorical: CategoricalColumn[];
  numeric: NumericColumn[];
  categories: Record<CategoricalColumn, (string | null)[]>;
  scaler: { mean: Record<NumericColumn, number>; scale: Record<NumericColumn, number> };
  coefficients: number[];
  intercept: number;
}

export type Features = Record<CategoricalColumn, string> & Record<NumericColumn, number>;

/** The raw chase state, as a scorecard shows it. */
export interface ChaseState {
  batting_team: string;
  bowling_team: string;
  city: string;
  target: number;
  score: number;
  wickets_fallen: number;
  balls_left: number;
}

export const MODEL = modelJson as unknown as ModelParams & {
  model: string;
  metrics: {
    accuracy: number;
    log_loss: number;
    baseline: number;
    matches_used: number;
    test_matches: number;
    dataset: string;
  };
};

const TEAM_ALIASES: Record<string, string> = {
  "Delhi Daredevils": "Delhi Capitals",
  "Kings XI Punjab": "Punjab Kings",
  "Royal Challengers Bengaluru": "Royal Challengers Bangalore",
  "Deccan Chargers": "Sunrisers Hyderabad",
  "Rising Pune Supergiants": "Rising Pune Supergiant",
};

const CITY_ALIASES: Record<string, string> = {
  Bangalore: "Bengaluru",
};

/** Same feature engineering as scripts/export_2026.py (legal deliveries only). */
export function toFeatures(s: ChaseState): Features {
  const ballsBowled = 120 - s.balls_left;
  const runsLeft = s.target - s.score;
  return {
    batting_team: TEAM_ALIASES[s.batting_team] ?? s.batting_team,
    bowling_team: TEAM_ALIASES[s.bowling_team] ?? s.bowling_team,
    city: CITY_ALIASES[s.city] ?? s.city,
    runs_left: runsLeft,
    balls_left: s.balls_left,
    wickets_left: 10 - s.wickets_fallen,
    target: s.target,
    current_run_rate: s.score / (ballsBowled / 6),
    required_run_rate: runsLeft / (s.balls_left / 6),
  };
}

/** Probability (0-1) that the chasing team wins. */
export function predictProba(features: Features, params: ModelParams = MODEL): number {
  let z = params.intercept;
  let i = 0;
  for (const col of params.categorical) {
    const cats = params.categories[col];
    for (const cat of cats) {
      // One-hot; an unseen category matches nothing, so all its columns stay 0.
      if (cat === features[col]) z += params.coefficients[i];
      i++;
    }
  }
  for (const col of params.numeric) {
    const x = (features[col] - params.scaler.mean[col]) / params.scaler.scale[col];
    z += x * params.coefficients[i];
    i++;
  }
  return 1 / (1 + Math.exp(-z));
}

export function winProbability(s: ChaseState): number {
  return predictProba(toFeatures(s));
}

export interface FeatureContribution {
  key: string;
  label: string;
  /** Contribution in log-odds units (> 0 favors chasing team, < 0 favors bowling team). */
  impact: number;
}

const NUMERIC_LABELS: Record<NumericColumn, (s: ChaseState, f: Features) => string> = {
  runs_left: (_, f) => `Runs left (${f.runs_left})`,
  balls_left: (_, f) => `Balls left (${f.balls_left})`,
  wickets_left: (_, f) => `Wickets in hand (${f.wickets_left})`,
  target: (s) => `Target (${s.target})`,
  current_run_rate: (_, f) => `Current run rate (${f.current_run_rate.toFixed(1)})`,
  required_run_rate: (_, f) => `Required rate (${f.required_run_rate.toFixed(1)})`,
};

/** Exact log-odds breakdown of what drove the logistic regression prediction. */
export function explainPrediction(
  s: ChaseState,
  params: ModelParams = MODEL,
): FeatureContribution[] {
  const features = toFeatures(s);
  const out: FeatureContribution[] = [];
  let i = 0;

  for (const col of params.categorical) {
    const cats = params.categories[col];
    let impact = 0;
    for (const cat of cats) {
      if (cat === features[col]) impact = params.coefficients[i];
      i++;
    }
    const label =
      col === "batting_team"
        ? `Chasing team (${features.batting_team})`
        : col === "bowling_team"
          ? `Bowling team (${features.bowling_team})`
          : `City (${features.city})`;
    out.push({ key: col, label, impact });
  }

  for (const col of params.numeric) {
    const x = (features[col] - params.scaler.mean[col]) / params.scaler.scale[col];
    const impact = x * params.coefficients[i];
    out.push({ key: col, label: NUMERIC_LABELS[col](s, features), impact });
    i++;
  }

  return out.sort((a, b) => Math.abs(b.impact) - Math.abs(a.impact));
}
