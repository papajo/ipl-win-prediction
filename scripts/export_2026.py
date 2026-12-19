"""Train and export the 2008-2026 IPL logistic regression model and held-out scenarios.

Usage:
    python scripts/export_2026.py <dataset-dir>

<dataset-dir> holds the unzipped Kaggle IPL dataset (2008-2026, Cricsheet-derived):
    ball_by_ball_data.csv, ipl_matches_data.csv, teams_data.csv

Keep the CSVs OUTSIDE this repo: raw data, pickles and zips are never committed.

Improvements over the 2008-2019 run-kit trainer:
  - 2008-2026 coverage (~1,187 decisive matches, including GT, LSG, PBKS, RCB, DC)
  - Canonical franchise IDs so renamed teams share one history
  - Legal-ball counting (excludes wides and no-balls) so overs/balls_left match the scorecard
  - Strict match-grouped GroupShuffleSplit (seed 42) so the model is never graded on training matches

Writes:
    src/lib/model.json
    src/lib/scenarios.json
    src/lib/sanity-fixtures.json
"""
import json
import math
import sys
from pathlib import Path

import numpy as np
import pandas as pd
from sklearn.compose import ColumnTransformer
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import accuracy_score, log_loss
from sklearn.model_selection import GroupShuffleSplit
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import OneHotEncoder, StandardScaler

REPO = Path(__file__).resolve().parent.parent
LIB = REPO / "src" / "lib"

CAT_COLS = ["batting_team", "bowling_team", "city"]
NUM_COLS = [
    "runs_left",
    "balls_left",
    "wickets_left",
    "target",
    "current_run_rate",
    "required_run_rate",
]
FEATURES = CAT_COLS + NUM_COLS

TARGET_SCENARIOS = 300
OVER_MIN, OVER_MAX = 4, 19

CITY_FIXES = {
    "Bangalore": "Bengaluru",
}


def build_snapshots(dataset_dir: Path):
    matches = pd.read_csv(dataset_dir / "ipl_matches_data.csv")
    balls = pd.read_csv(dataset_dir / "ball_by_ball_data.csv", low_memory=False)
    teams = pd.read_csv(dataset_dir / "teams_data.csv")

    team_map = dict(zip(teams["team_id"], teams["team_name"]))

    # Keep only decisive matches (excludes ties and no-results).
    matches = matches[matches["result"] == "win"].copy()
    matches["city"] = matches["city"].replace(CITY_FIXES)

    # First innings target (exclude super overs).
    first = (
        balls[(balls["innings"] == 1) & (~balls["is_super_over"].astype(bool))]
        .groupby("match_id")["total_runs"]
        .sum()
        .rename("first_innings_total")
    )
    matches = matches.set_index("match_id").join(first)
    matches["target"] = matches["first_innings_total"] + 1
    matches = matches[matches["target"].notna() & matches["match_winner"].notna()]

    chase = balls[(balls["innings"] == 2) & (~balls["is_super_over"].astype(bool))].copy()
    chase = chase[chase["match_id"].isin(matches.index)]
    chase = chase.sort_values(["match_id", "over_number", "ball_number"])

    chase["batting_team"] = chase["team_batting"].map(team_map)
    chase["bowling_team"] = chase["team_bowling"].map(team_map)

    chase["current_runs"] = chase.groupby("match_id")["total_runs"].cumsum()
    chase["wicket_evt"] = chase["is_wicket"].astype(bool) & (
        chase["wicket_kind"].fillna("") != "retired hurt"
    )
    chase["wickets_fallen"] = chase.groupby("match_id")["wicket_evt"].cumsum()

    # Legal deliveries only (exclude wides and no-balls).
    is_legal = (~chase["is_wide_ball"].astype(bool)) & (~chase["is_no_ball"].astype(bool))
    chase["is_legal"] = is_legal.astype(int)
    chase["balls_bowled"] = chase.groupby("match_id")["is_legal"].cumsum()

    meta = matches[["city", "target", "match_winner"]]
    chase = chase.join(meta, on="match_id")

    chase["runs_left"] = chase["target"] - chase["current_runs"]
    chase["balls_left"] = 120 - chase["balls_bowled"]
    chase["wickets_left"] = 10 - chase["wickets_fallen"]
    chase["current_run_rate"] = np.where(
        chase["balls_bowled"] > 0, chase["current_runs"] / (chase["balls_bowled"] / 6), 0.0
    )
    chase["required_run_rate"] = np.where(
        chase["balls_left"] > 0, chase["runs_left"] / (chase["balls_left"] / 6), 0.0
    )
    chase["result"] = (chase["team_batting"] == chase["match_winner"]).astype(int)

    # Drop balls where no legal ball has been bowled yet or the chase is already decided.
    snap = chase[
        (chase["balls_bowled"] > 0)
        & (chase["runs_left"] > 0)
        & (chase["balls_left"] > 0)
        & (chase["wickets_left"] > 0)
        & chase["batting_team"].notna()
        & chase["bowling_team"].notna()
    ].copy()

    return snap, matches


def train_and_evaluate(snap: pd.DataFrame):
    X, y = snap[FEATURES], snap["result"]
    gss = GroupShuffleSplit(n_splits=1, test_size=0.2, random_state=42)
    train_idx, test_idx = next(gss.split(X, y, groups=snap["match_id"]))
    X_train, X_test = X.iloc[train_idx], X.iloc[test_idx]
    y_train, y_test = y.iloc[train_idx], y.iloc[test_idx]

    pre = ColumnTransformer([
        ("cat", OneHotEncoder(handle_unknown="ignore"), CAT_COLS),
        ("num", StandardScaler(), NUM_COLS),
    ])
    pipe = Pipeline([("pre", pre), ("clf", LogisticRegression(max_iter=1000))])
    pipe.fit(X_train, y_train)

    pred = pipe.predict(X_test)
    proba = pipe.predict_proba(X_test)[:, 1]

    metrics = {
        "accuracy": round(float(accuracy_score(y_test, pred)), 4),
        "log_loss": round(float(log_loss(y_test, proba)), 4),
        "baseline": round(float(y_test.mean()), 4),
        "matches_used": int(snap["match_id"].nunique()),
        "test_matches": int(snap.iloc[test_idx]["match_id"].nunique()),
        "train_rows": int(len(X_train)),
        "test_rows": int(len(X_test)),
        "dataset": "IPL ball_by_ball_data.csv + ipl_matches_data.csv, 2008-2026 (Cricsheet-derived)",
        "retrained": True,
    }
    test_ids = set(snap.iloc[test_idx]["match_id"].unique().tolist())
    return pipe, metrics, test_ids


def export_model(pipe: Pipeline, metrics: dict):
    pre = pipe.named_steps["pre"]
    clf = pipe.named_steps["clf"]
    cat_enc = pre.named_transformers_["cat"]
    scaler = pre.named_transformers_["num"]

    def clean(v):
        return None if (isinstance(v, float) and math.isnan(v)) else v

    categories = {
        col: [clean(v) for v in cats.tolist()]
        for col, cats in zip(CAT_COLS, cat_enc.categories_)
    }
    coef = clf.coef_[0].tolist()
    assert len(coef) == sum(len(c) for c in categories.values()) + len(NUM_COLS)

    return {
        "model": "logistic_regression",
        "categorical": CAT_COLS,
        "numeric": NUM_COLS,
        "categories": categories,
        "scaler": {
            "mean": dict(zip(NUM_COLS, scaler.mean_.tolist())),
            "scale": dict(zip(NUM_COLS, scaler.scale_.tolist())),
        },
        "coefficients": coef,
        "intercept": float(clf.intercept_[0]),
        "metrics": metrics,
    }


def overs_str(balls_bowled: int) -> str:
    return f"{balls_bowled // 6}.{balls_bowled % 6}"


def pick_scenarios(snap: pd.DataFrame, matches: pd.DataFrame, test_ids: set, pipe: Pipeline):
    rng = np.random.default_rng(42)
    # Use the last legal delivery of each completed over.
    cand = snap[
        snap["match_id"].isin(test_ids)
        & snap["city"].notna()
        & (snap["is_legal"] == 1)
        & (snap["balls_bowled"] % 6 == 0)
        & (snap["balls_bowled"] >= OVER_MIN * 6)
        & (snap["balls_bowled"] <= OVER_MAX * 6)
    ].copy()
    cand["over_done"] = cand["balls_bowled"] // 6

    overs = list(range(OVER_MIN, OVER_MAX + 1))
    per_class = TARGET_SCENARIOS // 2
    picked = []
    used = {}
    for result in (1, 0):
        pool = cand[cand["result"] == result]
        quota = {o: per_class // len(overs) for o in overs}
        for o in rng.permutation(overs)[: per_class - sum(quota.values())]:
            quota[int(o)] += 1
        taken = 0
        for o in overs:
            rows = pool[pool["over_done"] == o]
            rows = rows.iloc[rng.permutation(len(rows))]
            rows = rows.assign(_u=rows["match_id"].map(lambda m: used.get(m, 0))).sort_values(
                "_u", kind="stable"
            )
            n = 0
            for idx, row in rows.iterrows():
                if n >= quota[o]:
                    break
                if used.get(row["match_id"], 0) >= 2:
                    continue
                used[row["match_id"]] = used.get(row["match_id"], 0) + 1
                picked.append(idx)
                n += 1
            taken += n
        print(f"result={result}: picked {taken}")

    rows = snap.loc[picked].copy()
    probs = pipe.predict_proba(rows[FEATURES])[:, 1]
    out = []
    for (_, r), p in zip(rows.iterrows(), probs):
        m = matches.loc[r["match_id"]]
        out.append({
            "match_id": int(r["match_id"]),
            "season": int(m["season_id"]),
            "date": str(m["match_date"]),
            "city": str(r["city"]),
            "venue": str(m["venue"]),
            "batting_team": str(r["batting_team"]),
            "bowling_team": str(r["bowling_team"]),
            "target": int(r["target"]),
            "score": int(r["current_runs"]),
            "wickets_fallen": int(r["wickets_fallen"]),
            "overs": overs_str(int(r["balls_bowled"])),
            "balls_left": int(r["balls_left"]),
            "runs_left": int(r["runs_left"]),
            "crr": round(float(r["current_run_rate"]), 2),
            "rrr": round(float(r["required_run_rate"]), 2),
            "result": int(r["result"]),
            "model_prob": round(float(p), 10),
        })
    out.sort(key=lambda s: (s["date"], s["match_id"], -s["balls_left"]))
    return out


def sanity_fixtures(pipe: Pipeline):
    cases = [
        ("Comfortable chase: MI 90/3 after 10 overs, target 180, Mumbai",
         "Mumbai Indians", "Chennai Super Kings", "Mumbai", 180, 90, 60, 3),
        ("Hard chase: MI 60/6 after 10 overs, target 200, Mumbai",
         "Mumbai Indians", "Chennai Super Kings", "Mumbai", 200, 60, 60, 6),
        ("Nearly home: MI 170/4 after 18 overs, target 180, Mumbai",
         "Mumbai Indians", "Chennai Super Kings", "Mumbai", 180, 170, 108, 4),
        ("Modern clash: GT 110/2 after 10 overs, target 210, Ahmedabad",
         "Gujarat Titans", "Lucknow Super Giants", "Ahmedabad", 210, 110, 60, 2),
    ]
    out = []
    for label, bat, bowl, city, target, score, balls_bowled, wk in cases:
        balls_left = 120 - balls_bowled
        runs_left = target - score
        row = pd.DataFrame([{
            "batting_team": bat, "bowling_team": bowl, "city": city,
            "runs_left": runs_left, "balls_left": balls_left,
            "wickets_left": 10 - wk, "target": target,
            "current_run_rate": score / (balls_bowled / 6),
            "required_run_rate": runs_left / (balls_left / 6),
        }])
        out.append({
            "label": label, "batting_team": bat, "bowling_team": bowl, "city": city,
            "target": target, "score": score, "wickets_fallen": wk,
            "balls_left": balls_left, "runs_left": runs_left,
            "model_prob": float(pipe.predict_proba(row)[0][1]),
        })
    return out


def write_json(path: Path, data, indent=None):
    path.parent.mkdir(parents=True, exist_ok=True)
    text = json.dumps(data, indent=indent, separators=None if indent else (",", ":"))
    path.write_text(text + "\n")
    print(f"wrote {path.relative_to(REPO)} ({path.stat().st_size / 1024:.1f} KB)")


def main():
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    dataset_dir = Path(sys.argv[1]).expanduser().resolve()
    if REPO in dataset_dir.parents or dataset_dir == REPO:
        sys.exit("Keep the dataset outside the repo.")

    snap, matches = build_snapshots(dataset_dir)
    pipe, metrics, test_ids = train_and_evaluate(snap)
    print(json.dumps(metrics, indent=2))

    write_json(LIB / "model.json", export_model(pipe, metrics), indent=2)
    scenarios = pick_scenarios(snap, matches, test_ids, pipe)
    chased = sum(s["result"] for s in scenarios)
    print(f"{len(scenarios)} scenarios: {chased} chased it, {len(scenarios) - chased} fell short")
    write_json(LIB / "scenarios.json", scenarios)
    write_json(LIB / "sanity-fixtures.json", sanity_fixtures(pipe), indent=2)


if __name__ == "__main__":
    main()
