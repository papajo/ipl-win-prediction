"""One-off export: turn the owner's trained predictor into small JSON files the web game ships.

Usage:
    python scripts/export.py <kit-dir>

<kit-dir> is the unzipped `ipl-win-predictor-run-kit` folder (it holds train.py,
predict_example.py, output/model.pkl, output/metrics.json and data/*.csv).
Keep the kit OUTSIDE this repo: the CSVs, the pickle and the zip are never committed.

Writes:
    src/lib/model.json              one-hot categories, scaler stats, LR coefficients, metrics
    src/lib/scenarios.json          ~300 chase snapshots from the held-out test matches only
    src/lib/sanity-fixtures.json    the 4 predict_example.py chases with Python's probabilities

The feature engineering and filters below are copied from the kit's train.py on purpose,
so the scenarios are exactly the rows the model was (and was not) trained on.
"""
import json
import math
import pickle
import subprocess
import sys
from pathlib import Path

import numpy as np
import pandas as pd
from sklearn.model_selection import GroupShuffleSplit

REPO = Path(__file__).resolve().parent.parent
LIB = REPO / "src" / "lib"

CAT_COLS = ["batting_team", "bowling_team", "city"]
NUM_COLS = ["runs_left", "balls_left", "wickets_left", "target",
            "current_run_rate", "required_run_rate"]
FEATURES = CAT_COLS + NUM_COLS

TARGET_SCENARIOS = 300
OVER_MIN, OVER_MAX = 4, 19  # completed overs at the snapshot


def load_model(kit: Path):
    """Load the shipped pipeline; if this sklearn can't, retrain the kit's deterministic way."""
    pkl = kit / "output" / "model.pkl"
    try:
        with open(pkl, "rb") as f:
            model = pickle.load(f)
        model.predict_proba(pd.DataFrame([{
            "batting_team": "Mumbai Indians", "bowling_team": "Chennai Super Kings",
            "city": "Mumbai", "runs_left": 90, "balls_left": 60, "wickets_left": 7,
            "target": 180, "current_run_rate": 9.0, "required_run_rate": 9.0,
        }]))
        print(f"Loaded shipped model: {pkl}")
        return model, False
    except Exception as exc:  # noqa: BLE001 - any load failure means retrain
        print(f"Shipped model failed to load ({exc!r}); retraining with train.py --no-rf")
        subprocess.run([sys.executable, "train.py", "--no-rf"], cwd=kit, check=True)
        with open(pkl, "rb") as f:
            return pickle.load(f), True


def build_snapshots(kit: Path):
    """Same steps as train.py sections 1-2, plus the match metadata the game shows."""
    matches = pd.read_csv(kit / "data" / "matches.csv")
    deliveries = pd.read_csv(kit / "data" / "deliveries.csv")

    first = (
        deliveries[(deliveries.inning == 1) & (deliveries.is_super_over == 0)]
        .groupby("match_id")["total_runs"].sum().rename("first_innings_total")
    )
    matches = matches.set_index("id").join(first)
    matches["target"] = matches["first_innings_total"] + 1
    matches = matches[matches["winner"].notna() & matches["target"].notna()]

    chase = deliveries[(deliveries.inning == 2) & (deliveries.is_super_over == 0)].copy()
    chase = chase[chase.match_id.isin(matches.index)]
    chase = chase.sort_values(["match_id", "over", "ball"])

    chase["current_runs"] = chase.groupby("match_id")["total_runs"].cumsum()
    chase["is_wicket"] = chase["player_dismissed"].notna() & (chase["dismissal_kind"] != "retired hurt")
    chase["wickets_fallen"] = chase.groupby("match_id")["is_wicket"].cumsum()
    chase["balls_bowled"] = chase.groupby("match_id").cumcount() + 1

    meta = matches[["city", "target", "winner"]]
    chase = chase.join(meta, on="match_id")

    chase["runs_left"] = chase["target"] - chase["current_runs"]
    chase["balls_left"] = 120 - chase["balls_bowled"]
    chase["wickets_left"] = 10 - chase["wickets_fallen"]
    chase["current_run_rate"] = chase["current_runs"] / (chase["balls_bowled"] / 6)
    chase["required_run_rate"] = chase["runs_left"] / (chase["balls_left"] / 6)
    chase["result"] = (chase["batting_team"] == chase["winner"]).astype(int)

    snap = chase[
        (chase["runs_left"] > 0) & (chase["balls_left"] > 0) & (chase["wickets_left"] > 0)
    ].copy()
    return snap, matches


def test_match_ids(snap):
    """Reproduce train.py's split exactly: GroupShuffleSplit by match_id, seed 42."""
    X, y = snap[FEATURES], snap["result"]
    gss = GroupShuffleSplit(n_splits=1, test_size=0.2, random_state=42)
    _, test_idx = next(gss.split(X, y, groups=snap["match_id"]))
    return set(snap.iloc[test_idx]["match_id"].unique().tolist())


def export_model(model, metrics):
    pre = model.named_steps["pre"]
    clf = model.named_steps["clf"]
    cat_enc = pre.named_transformers_["cat"]
    scaler = pre.named_transformers_["num"]

    # Guard the assumptions the TS predictor relies on.
    assert [t[0] for t in pre.transformers_[:2]] == ["cat", "num"], pre.transformers_
    assert list(pre.transformers_[0][2]) == CAT_COLS
    assert list(pre.transformers_[1][2]) == NUM_COLS
    assert cat_enc.drop is None and cat_enc.handle_unknown == "ignore"
    assert clf.coef_.shape[0] == 1

    def clean(v):
        return None if (isinstance(v, float) and math.isnan(v)) else v

    categories = {col: [clean(v) for v in cats.tolist()]
                  for col, cats in zip(CAT_COLS, cat_enc.categories_)}
    n_cat = sum(len(c) for c in categories.values())
    coef = clf.coef_[0].tolist()
    assert len(coef) == n_cat + len(NUM_COLS)
    assert len(pre.get_feature_names_out()) == len(coef)

    shipped = metrics["shipped_model"]
    return {
        "model": shipped["model"],
        "categorical": CAT_COLS,
        "numeric": NUM_COLS,
        "categories": categories,
        "scaler": {
            "mean": dict(zip(NUM_COLS, scaler.mean_.tolist())),
            "scale": dict(zip(NUM_COLS, scaler.scale_.tolist())),
        },
        # Order = ColumnTransformer output: one-hot (batting, bowling, city), then numerics.
        "coefficients": coef,
        "intercept": float(clf.intercept_[0]),
        "metrics": {
            "accuracy": shipped["accuracy"],
            "log_loss": shipped["log_loss"],
            "baseline": metrics["baseline_chasing_team_win_rate_test"],
            "matches_used": metrics["matches_used"],
            "dataset": metrics["dataset"],
        },
    }


def overs_str(balls_bowled: int) -> str:
    return f"{balls_bowled // 6}.{balls_bowled % 6}"


def pick_scenarios(snap, matches, test_ids, model):
    rng = np.random.default_rng(42)
    cand = snap[
        snap["match_id"].isin(test_ids)
        & snap["city"].notna()
        & (snap["balls_bowled"] % 6 == 0)
        & (snap["balls_bowled"] >= OVER_MIN * 6)
        & (snap["balls_bowled"] <= OVER_MAX * 6)
    ].copy()
    cand["over_done"] = cand["balls_bowled"] // 6

    overs = list(range(OVER_MIN, OVER_MAX + 1))
    per_class = TARGET_SCENARIOS // 2
    picked = []
    used = {}  # match_id -> number of snapshots taken (cap 3, keeps variety)
    for result in (1, 0):
        pool = cand[cand["result"] == result]
        # Spread evenly over the overs; leftovers go to overs that still have rows.
        quota = {o: per_class // len(overs) for o in overs}
        for o in rng.permutation(overs)[: per_class - sum(quota.values())]:
            quota[int(o)] += 1
        taken = 0
        for o in overs:
            rows = pool[pool["over_done"] == o]
            rows = rows.iloc[rng.permutation(len(rows))]
            # Prefer matches we haven't used yet.
            rows = rows.assign(_u=rows["match_id"].map(lambda m: used.get(m, 0))).sort_values("_u", kind="stable")
            n = 0
            for idx, row in rows.iterrows():
                if n >= quota[o]:
                    break
                if used.get(row["match_id"], 0) >= 3:
                    continue
                used[row["match_id"]] = used.get(row["match_id"], 0) + 1
                picked.append(idx)
                n += 1
            taken += n
        print(f"result={result}: picked {taken}")

    rows = snap.loc[picked].copy()
    probs = model.predict_proba(rows[FEATURES])[:, 1]
    out = []
    for (_, r), p in zip(rows.iterrows(), probs):
        m = matches.loc[r["match_id"]]
        score = int(r["current_runs"])
        out.append({
            "match_id": int(r["match_id"]),
            "season": int(str(m["Season"]).removeprefix("IPL-")),
            "date": pd.to_datetime(m["date"], dayfirst=True, format="mixed").strftime("%Y-%m-%d"),
            "city": str(r["city"]),
            "venue": str(m["venue"]),
            "batting_team": str(r["batting_team"]),
            "bowling_team": str(r["bowling_team"]),
            "target": int(r["target"]),
            "score": score,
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


def sanity_fixtures(model):
    """The 4 chases from the kit's predict_example.py, with Python's probabilities."""
    cases = [
        ("Comfortable chase: MI 90/3 after 10 overs, target 180, Mumbai",
         "Mumbai Indians", "Chennai Super Kings", "Mumbai", 180, 90, 60, 3),
        ("Hard chase: MI 60/6 after 10 overs, target 200, Mumbai",
         "Mumbai Indians", "Chennai Super Kings", "Mumbai", 200, 60, 60, 6),
        ("Nearly home: MI 170/4 after 18 overs, target 180, Mumbai",
         "Mumbai Indians", "Chennai Super Kings", "Mumbai", 180, 170, 108, 4),
        ("Early: MI 10/0 after 1 over, target 180, Mumbai",
         "Mumbai Indians", "Chennai Super Kings", "Mumbai", 180, 10, 6, 0),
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
            "model_prob": float(model.predict_proba(row)[0][1]),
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
    kit = Path(sys.argv[1]).expanduser().resolve()
    if REPO in kit.parents or kit == REPO:
        sys.exit("Keep the run kit outside the repo.")

    model, retrained = load_model(kit)
    metrics = json.loads((kit / "output" / "metrics.json").read_text())
    snap, matches = build_snapshots(kit)
    assert len(snap) == metrics["snapshot_rows"], (len(snap), metrics["snapshot_rows"])
    test_ids = test_match_ids(snap)
    print(f"{len(snap)} snapshots, {snap['match_id'].nunique()} matches, {len(test_ids)} held-out")

    model_json = export_model(model, metrics)
    model_json["metrics"]["retrained"] = retrained
    model_json["metrics"]["test_matches"] = len(test_ids)
    write_json(LIB / "model.json", model_json, indent=2)

    scenarios = pick_scenarios(snap, matches, test_ids, model)
    chased = sum(s["result"] for s in scenarios)
    print(f"{len(scenarios)} scenarios: {chased} chased it, {len(scenarios) - chased} fell short")
    write_json(LIB / "scenarios.json", scenarios)
    write_json(LIB / "sanity-fixtures.json", sanity_fixtures(model), indent=2)


if __name__ == "__main__":
    main()
